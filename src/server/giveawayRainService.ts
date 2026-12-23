import crypto from "node:crypto";
import { getCharacterById } from "../web/data/characters";
import type { OwnedCard } from "../web/engine/gacha";
import type { KageraDatabase } from "./db";
import {
  EconomyError,
  addItemQty,
  consumeItemQty,
  ensureUserExists,
  getCardByCode,
  isCardInOpenTrade,
} from "./economyService";
import { isCardInActiveAuction } from "./competitiveEconomyService";
import { recordTransferHistory } from "./marketValueService";

// ===========================================================================
// 1. INTERACTIVE GIVEAWAYS (`kgiveaway` / `kgw` / `/giveaway`)
// ===========================================================================

export const MIN_GIVEAWAY_DURATION_MS = 60 * 1000; // 1 minute
export const DEFAULT_GIVEAWAY_DURATION_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_GIVEAWAY_DURATION_MS = 72 * 60 * 60 * 1000; // 72 hours
export const MAX_ACTIVE_GIVEAWAYS_PER_USER = 3;

export type GiveawayPrizeKind = "card" | "gold" | "tickets";
export type GiveawayStatus = "active" | "completed" | "cancelled" | "expired";

export interface GiveawayRecord {
  id: string;
  hostId: string;
  guildId: string | null;
  channelId: string | null;
  messageId: string | null;
  prizeKind: GiveawayPrizeKind;
  cardCode: string | null;
  amount: number;
  status: GiveawayStatus;
  winnerId: string | null;
  entryCount: number;
  createdAt: number;
  endsAt: number;
  resolvedAt: number | null;
  card?: OwnedCard | null;
}

export interface SettledGiveawayReport {
  giveaway: GiveawayRecord;
  prizeLabel: string;
  winnerId: string | null;
  entryCount: number;
  status: "completed" | "expired";
}

interface GiveawayRow {
  id: string;
  host_id: string;
  guild_id: string | null;
  channel_id: string | null;
  message_id: string | null;
  prize_kind: GiveawayPrizeKind;
  card_code: string | null;
  amount: number;
  status: GiveawayStatus;
  winner_id: string | null;
  created_at: number;
  ends_at: number;
  resolved_at: number | null;
}

export function parseGiveawayDurationMs(raw: string | null | undefined): number {
  if (!raw || !raw.trim()) return DEFAULT_GIVEAWAY_DURATION_MS;
  const cleaned = raw.trim().toLowerCase();
  const match = /^(\d+(?:\.\d+)?)\s*(s|sec|secs|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)?$/.exec(
    cleaned
  );
  if (!match) {
    throw new EconomyError(
      400,
      `Invalid duration \`${raw}\`. Use formats like \`5m\`, \`30m\`, \`2h\`, or \`1d\` (1m – 72h).`
    );
  }
  const amount = Number(match[1]);
  const unit = match[2] ?? "m";
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new EconomyError(400, "Giveaway duration must be positive.");
  }
  let ms = amount * 60 * 1000;
  if (unit.startsWith("s")) ms = amount * 1000;
  else if (unit.startsWith("h")) ms = amount * 60 * 60 * 1000;
  else if (unit.startsWith("d")) ms = amount * 24 * 60 * 60 * 1000;
  const rounded = Math.round(ms);
  if (rounded < MIN_GIVEAWAY_DURATION_MS || rounded > MAX_GIVEAWAY_DURATION_MS) {
    throw new EconomyError(400, "Giveaway duration must be between 1 minute (`1m`) and 72 hours (`72h`).");
  }
  return rounded;
}

function hydrateGiveawayRow(db: KageraDatabase, row: GiveawayRow): GiveawayRecord {
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM giveaway_entries WHERE giveaway_id = ?`)
    .get(row.id) as { cnt: number } | undefined;
  const card = row.card_code ? getCardByCode(db, row.card_code)?.card ?? null : null;
  return {
    id: row.id,
    hostId: row.host_id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    messageId: row.message_id,
    prizeKind: row.prize_kind,
    cardCode: row.card_code,
    amount: row.amount,
    status: row.status,
    winnerId: row.winner_id,
    entryCount: countRow?.cnt ?? 0,
    createdAt: row.created_at,
    endsAt: row.ends_at,
    resolvedAt: row.resolved_at,
    card,
  };
}

export function formatGiveawayPrizeLabel(gw: GiveawayRecord): string {
  if (gw.prizeKind === "card") {
    if (gw.card) {
      const ch = getCharacterById(gw.card.characterId);
      return `**${ch.name}** #${gw.card.printNumber} (\`[${gw.card.code}]\`)`;
    }
    return `Card \`[${gw.cardCode ?? "unknown"}]\``;
  }
  if (gw.prizeKind === "tickets") {
    return `**${gw.amount.toLocaleString()} Drop Ticket${gw.amount === 1 ? "" : "s"}**`;
  }
  return `**${gw.amount.toLocaleString()} Gold**`;
}

export function getGiveawayById(db: KageraDatabase, giveawayId: string): GiveawayRecord | null {
  const row = db
    .prepare(`SELECT * FROM giveaways WHERE id = ?`)
    .get(giveawayId) as GiveawayRow | undefined;
  return row ? hydrateGiveawayRow(db, row) : null;
}

export function setGiveawayMessageRef(
  db: KageraDatabase,
  giveawayId: string,
  channelId: string,
  messageId: string
): void {
  db.prepare(`UPDATE giveaways SET channel_id = ?, message_id = ? WHERE id = ?`).run(
    channelId,
    messageId,
    giveawayId
  );
}

function transferGiveawayCardInternal(
  db: KageraDatabase,
  cardCode: string,
  fromUserId: string,
  toUserId: string
): void {
  const row = db
    .prepare(
      `SELECT code, owner_id, frame_instance_id, aura_instance_id
       FROM cards WHERE LOWER(code) = LOWER(?)`
    )
    .get(cardCode) as
    | {
        code: string;
        owner_id: string;
        frame_instance_id: string | null;
        aura_instance_id: string | null;
      }
    | undefined;
  if (!row || row.owner_id !== fromUserId) {
    throw new EconomyError(404, `Escrowed giveaway card [${cardCode}] is no longer owned by host.`);
  }
  db.prepare(`DELETE FROM job_board_slots WHERE card_code = ?`).run(row.code);
  db.prepare(`DELETE FROM user_albums WHERE card_code = ?`).run(row.code);
  if (row.frame_instance_id) {
    db.prepare(`UPDATE cosmetic_instances SET owner_id = ? WHERE id = ?`).run(
      toUserId,
      row.frame_instance_id
    );
  }
  if (row.aura_instance_id) {
    db.prepare(`UPDATE cosmetic_instances SET owner_id = ? WHERE id = ?`).run(
      toUserId,
      row.aura_instance_id
    );
  }
  db.prepare(
    `UPDATE cards SET owner_id = ?, tag = NULL, is_locked = 0 WHERE code = ? AND owner_id = ?`
  ).run(toUserId, row.code, fromUserId);
}

export function createGiveawayTx(
  db: KageraDatabase,
  hostId: string,
  payload: {
    cardCode?: string;
    gold?: number;
    tickets?: number;
    durationMs?: number;
    guildId?: string | null;
    channelId?: string | null;
  },
  now: number = Date.now()
): GiveawayRecord {
  const durationMs = payload.durationMs ?? DEFAULT_GIVEAWAY_DURATION_MS;
  if (durationMs < MIN_GIVEAWAY_DURATION_MS || durationMs > MAX_GIVEAWAY_DURATION_MS) {
    throw new EconomyError(400, "Giveaway duration must be between 1 minute (`1m`) and 72 hours (`72h`).");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, hostId, now);

    const activeRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM giveaways WHERE host_id = ? AND status = 'active'`)
      .get(hostId) as { cnt: number };
    if (activeRow.cnt >= MAX_ACTIVE_GIVEAWAYS_PER_USER) {
      throw new EconomyError(
        400,
        `You already have ${MAX_ACTIVE_GIVEAWAYS_PER_USER} active giveaways. Wait for one to finish first.`
      );
    }

    let prizeKind: GiveawayPrizeKind;
    let cardCode: string | null = null;
    let amount = 0;

    if (payload.cardCode && payload.cardCode.trim().length > 0) {
      const cleaned = payload.cardCode.trim();
      const lookup = getCardByCode(db, cleaned);
      if (!lookup || lookup.ownerId !== hostId) {
        throw new EconomyError(404, `Card [${cleaned}] was not found in your collection.`);
      }
      if (lookup.card.isLocked) {
        throw new EconomyError(400, `Card [${lookup.card.code}] is locked. Unlock it first.`);
      }
      const listed = db
        .prepare(`SELECT 1 FROM market_listings WHERE card_code = ? AND status = 'active'`)
        .get(lookup.card.code);
      if (listed) {
        throw new EconomyError(400, `Card [${lookup.card.code}] is listed on the Marketplace. Cancel it first.`);
      }
      if (isCardInOpenTrade(db, lookup.card.code)) {
        throw new EconomyError(400, `Card [${lookup.card.code}] is offered in an open trade.`);
      }
      if (isCardInActiveAuction(db, lookup.card.code)) {
        throw new EconomyError(400, `Card [${lookup.card.code}] is escrowed in an active Auction.`);
      }
      const inGw = db
        .prepare(`SELECT 1 FROM giveaways WHERE LOWER(card_code) = LOWER(?) AND status = 'active'`)
        .get(lookup.card.code);
      if (inGw) {
        throw new EconomyError(409, `Card [${lookup.card.code}] is already in an active Giveaway.`);
      }

      db.prepare(`DELETE FROM job_board_slots WHERE card_code = ?`).run(lookup.card.code);
      db.prepare(`DELETE FROM user_albums WHERE card_code = ?`).run(lookup.card.code);

      prizeKind = "card";
      cardCode = lookup.card.code;
      amount = 1;
    } else if (typeof payload.gold === "number" && payload.gold > 0) {
      const amt = Math.floor(payload.gold);
      if (!Number.isFinite(amt) || amt < 50 || amt > 5_000_000) {
        throw new EconomyError(400, "Gold giveaway must be between **50** and **5,000,000 Gold**.");
      }
      consumeItemQty(db, hostId, "gold", amt, "Gold");
      prizeKind = "gold";
      amount = amt;
    } else if (typeof payload.tickets === "number" && payload.tickets > 0) {
      const amt = Math.floor(payload.tickets);
      if (!Number.isFinite(amt) || amt < 1 || amt > 500) {
        throw new EconomyError(400, "Ticket giveaway must be between **1** and **500 Drop Tickets**.");
      }
      consumeItemQty(db, hostId, "tickets", amt, "Drop Tickets");
      prizeKind = "tickets";
      amount = amt;
    } else {
      throw new EconomyError(
        400,
        "Specify a card code, Gold amount (e.g. `5000g`), or Drop Tickets (e.g. `5t`)."
      );
    }

    const id = `gw_${crypto.randomBytes(3).toString("hex")}`;
    const endsAt = now + durationMs;
    db.prepare(
      `INSERT INTO giveaways
        (id, host_id, guild_id, channel_id, message_id, prize_kind, card_code, amount, status, created_at, ends_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'active', ?, ?)`
    ).run(
      id,
      hostId,
      payload.guildId ?? null,
      payload.channelId ?? null,
      prizeKind,
      cardCode,
      amount,
      now,
      endsAt
    );

    return getGiveawayById(db, id)!;
  });

  return tx();
}

export function joinGiveawayTx(
  db: KageraDatabase,
  giveawayId: string,
  userId: string,
  now: number = Date.now()
): { giveaway: GiveawayRecord; alreadyEntered: boolean } {
  const tx = db.transaction(() => {
    const gw = getGiveawayById(db, giveawayId);
    if (!gw) {
      throw new EconomyError(404, "Giveaway not found.");
    }
    if (gw.status !== "active" || now >= gw.endsAt) {
      throw new EconomyError(400, "This giveaway has already ended.");
    }
    if (gw.hostId === userId) {
      throw new EconomyError(400, "You can't enter your own giveaway.");
    }

    ensureUserExists(db, userId, now);
    const existing = db
      .prepare(`SELECT 1 FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?`)
      .get(giveawayId, userId);

    if (existing) {
      return { giveaway: gw, alreadyEntered: true };
    }

    db.prepare(
      `INSERT INTO giveaway_entries (giveaway_id, user_id, joined_at) VALUES (?, ?, ?)`
    ).run(giveawayId, userId, now);

    return { giveaway: getGiveawayById(db, giveawayId)!, alreadyEntered: false };
  });

  return tx();
}

export function cancelGiveawayTx(
  db: KageraDatabase,
  giveawayId: string,
  actorId: string,
  now: number = Date.now()
): GiveawayRecord {
  const tx = db.transaction(() => {
    const gw = getGiveawayById(db, giveawayId);
    if (!gw) throw new EconomyError(404, "Giveaway not found.");
    if (gw.hostId !== actorId) {
      throw new EconomyError(403, "Only the giveaway host can cancel it.");
    }
    if (gw.status !== "active") {
      throw new EconomyError(400, `Giveaway \`${gw.id}\` is already ${gw.status}.`);
    }

    // Refund escrowed currency back to host
    if (gw.prizeKind === "gold" && gw.amount > 0) {
      addItemQty(db, gw.hostId, "gold", gw.amount);
    } else if (gw.prizeKind === "tickets" && gw.amount > 0) {
      addItemQty(db, gw.hostId, "tickets", gw.amount);
    }

    db.prepare(`UPDATE giveaways SET status = 'cancelled', resolved_at = ? WHERE id = ?`).run(
      now,
      gw.id
    );
    return getGiveawayById(db, gw.id)!;
  });

  return tx();
}

/**
 * Atomically settles all ended active giveaways:
 * - Picks a random entrant and transfers the card / Gold / Tickets safely.
 * - Refunds host cleanly if 0 entrants joined.
 */
export function settleExpiredGiveawaysTx(
  db: KageraDatabase,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): SettledGiveawayReport[] {
  const tx = db.transaction(() => {
    const expiredRows = db
      .prepare(
        `SELECT * FROM giveaways
         WHERE status = 'active' AND ends_at <= ?
         ORDER BY ends_at ASC`
      )
      .all(now) as GiveawayRow[];

    const settled: SettledGiveawayReport[] = [];

    for (const row of expiredRows) {
      const gwBefore = hydrateGiveawayRow(db, row);
      const prizeLabel = formatGiveawayPrizeLabel(gwBefore);
      const entrants = db
        .prepare(`SELECT user_id FROM giveaway_entries WHERE giveaway_id = ? ORDER BY joined_at ASC`)
        .all(row.id) as { user_id: string }[];

      if (entrants.length === 0) {
        if (row.prize_kind === "gold" && row.amount > 0) {
          addItemQty(db, row.host_id, "gold", row.amount);
        } else if (row.prize_kind === "tickets" && row.amount > 0) {
          addItemQty(db, row.host_id, "tickets", row.amount);
        }
        db.prepare(`UPDATE giveaways SET status = 'expired', resolved_at = ? WHERE id = ?`).run(
          now,
          row.id
        );
        settled.push({
          giveaway: getGiveawayById(db, row.id)!,
          prizeLabel,
          winnerId: null,
          entryCount: 0,
          status: "expired",
        });
        continue;
      }

      const idx = Math.floor(Math.max(0, Math.min(0.9999999, randomFn())) * entrants.length);
      const winnerId = entrants[idx].user_id;
      ensureUserExists(db, winnerId, now);

      if (row.prize_kind === "card" && row.card_code) {
        transferGiveawayCardInternal(db, row.card_code, row.host_id, winnerId);
        const cardInfo = gwBefore.card;
        const chName = cardInfo ? getCharacterById(cardInfo.characterId).name : row.card_code;
        recordTransferHistory(db, {
          id: `tx_gw_${row.id}`,
          kind: "gift_card",
          fromUserId: row.host_id,
          toUserId: winnerId,
          summary: `Giveaway: ${chName}${cardInfo ? ` #${cardInfo.printNumber}` : ""} [${row.card_code}]`,
          createdAt: now,
        });
      } else if (row.prize_kind === "gold" && row.amount > 0) {
        addItemQty(db, winnerId, "gold", row.amount);
        recordTransferHistory(db, {
          id: `tx_gw_${row.id}`,
          kind: "gift_gold",
          fromUserId: row.host_id,
          toUserId: winnerId,
          summary: `Giveaway: ${row.amount.toLocaleString()} Gold`,
          createdAt: now,
        });
      } else if (row.prize_kind === "tickets" && row.amount > 0) {
        addItemQty(db, winnerId, "tickets", row.amount);
        recordTransferHistory(db, {
          id: `tx_gw_${row.id}`,
          kind: "gift_tickets",
          fromUserId: row.host_id,
          toUserId: winnerId,
          summary: `Giveaway: ${row.amount.toLocaleString()} Drop Ticket${row.amount === 1 ? "" : "s"}`,
          createdAt: now,
        });
      }

      db.prepare(
        `UPDATE giveaways SET status = 'completed', winner_id = ?, resolved_at = ? WHERE id = ?`
      ).run(winnerId, now, row.id);

      settled.push({
        giveaway: getGiveawayById(db, row.id)!,
        prizeLabel,
        winnerId,
        entryCount: entrants.length,
        status: "completed",
      });
    }

    return settled;
  });

  return tx();
}

// ===========================================================================
// 2. SERVER RAIN & DROP PARTIES (`krain` / `kparty` / `/rain`)
// ===========================================================================

export const RAIN_ACTIVE_WINDOW_MS = 15 * 60 * 1000; // Last 15 minutes of chatters
export const RAIN_MAX_RECIPIENTS = 10;
export const RAIN_MIN_GOLD = 50;
export const RAIN_MAX_GOLD = 500_000;
export const RAIN_MIN_TICKETS = 1;
export const RAIN_MAX_TICKETS = 200;

export const DROP_PARTY_DURATION_MS = 30 * 60 * 1000; // 30 minutes
export const DROP_PARTY_COST_GOLD = 1000;
export const DROP_PARTY_GOLD_BONUS = 50; // +50 Gold bonus per `kd` during a Drop Party

const MAX_TRACKED_CHANNELS = 400;
const channelChatters = new Map<string, Map<string, number>>();

export function recordChannelChatActivity(
  channelId: string,
  userId: string,
  now: number = Date.now()
): void {
  if (!channelId || !userId) return;
  let bucket = channelChatters.get(channelId);
  if (!bucket) {
    if (channelChatters.size >= MAX_TRACKED_CHANNELS) {
      const oldestKey = channelChatters.keys().next().value;
      if (oldestKey) channelChatters.delete(oldestKey);
    }
    bucket = new Map<string, number>();
    channelChatters.set(channelId, bucket);
  }
  bucket.set(userId, now);
}

export function getRecentChannelChatters(
  channelId: string,
  excludeUserId: string,
  maxCount: number = RAIN_MAX_RECIPIENTS,
  now: number = Date.now()
): string[] {
  const bucket = channelChatters.get(channelId);
  if (!bucket) return [];
  const cutoff = now - RAIN_ACTIVE_WINDOW_MS;
  const recent: Array<{ userId: string; lastAt: number }> = [];
  for (const [uid, ts] of bucket.entries()) {
    if (ts < cutoff) {
      bucket.delete(uid);
      continue;
    }
    if (uid === excludeUserId) continue;
    recent.push({ userId: uid, lastAt: ts });
  }
  recent.sort((a, b) => b.lastAt - a.lastAt);
  return recent.slice(0, maxCount).map((r) => r.userId);
}

export function clearChannelChatActivityForTests(): void {
  channelChatters.clear();
}

export interface RainResult {
  kind: "gold" | "tickets";
  senderId: string;
  recipients: string[];
  perRecipient: number;
  totalDistributed: number;
}

export function executeRainTx(
  db: KageraDatabase,
  senderId: string,
  candidateRecipients: readonly string[],
  payload: { gold?: number; tickets?: number },
  now: number = Date.now()
): RainResult {
  const uniqueRecipients = Array.from(
    new Set(candidateRecipients.filter((id) => id && id !== senderId))
  ).slice(0, RAIN_MAX_RECIPIENTS);

  if (uniqueRecipients.length === 0) {
    throw new EconomyError(
      400,
      "No other active chatters in this channel over the last 15 minutes. Try `kgiveaway` instead!"
    );
  }

  const tx = db.transaction((): RainResult => {
    ensureUserExists(db, senderId, now);

    if (typeof payload.gold === "number" && payload.gold > 0) {
      const total = Math.floor(payload.gold);
      if (!Number.isFinite(total) || total < RAIN_MIN_GOLD || total > RAIN_MAX_GOLD) {
        throw new EconomyError(
          400,
          `Gold rain must be between **${RAIN_MIN_GOLD.toLocaleString()}** and **${RAIN_MAX_GOLD.toLocaleString()} Gold**.`
        );
      }
      const chosen = uniqueRecipients.slice(0, Math.min(uniqueRecipients.length, total));
      const perRecipient = Math.floor(total / chosen.length);
      const totalDistributed = perRecipient * chosen.length;
      consumeItemQty(db, senderId, "gold", totalDistributed, "Gold");

      for (const uid of chosen) {
        ensureUserExists(db, uid, now);
        addItemQty(db, uid, "gold", perRecipient);
        recordTransferHistory(db, {
          kind: "gift_gold",
          fromUserId: senderId,
          toUserId: uid,
          summary: `Rain: ${perRecipient.toLocaleString()} Gold`,
          createdAt: now,
        });
      }
      return {
        kind: "gold",
        senderId,
        recipients: chosen,
        perRecipient,
        totalDistributed,
      };
    }

    if (typeof payload.tickets === "number" && payload.tickets > 0) {
      const total = Math.floor(payload.tickets);
      if (!Number.isFinite(total) || total < RAIN_MIN_TICKETS || total > RAIN_MAX_TICKETS) {
        throw new EconomyError(
          400,
          `Ticket rain must be between **${RAIN_MIN_TICKETS}** and **${RAIN_MAX_TICKETS} Drop Tickets**.`
        );
      }
      const chosen = uniqueRecipients.slice(0, Math.min(uniqueRecipients.length, total));
      const perRecipient = Math.floor(total / chosen.length);
      const totalDistributed = perRecipient * chosen.length;
      consumeItemQty(db, senderId, "tickets", totalDistributed, "Drop Tickets");

      for (const uid of chosen) {
        ensureUserExists(db, uid, now);
        addItemQty(db, uid, "tickets", perRecipient);
        recordTransferHistory(db, {
          kind: "gift_tickets",
          fromUserId: senderId,
          toUserId: uid,
          summary: `Rain: ${perRecipient.toLocaleString()} Drop Ticket${perRecipient === 1 ? "" : "s"}`,
          createdAt: now,
        });
      }
      return {
        kind: "tickets",
        senderId,
        recipients: chosen,
        perRecipient,
        totalDistributed,
      };
    }

    throw new EconomyError(400, "Specify Gold (e.g. `krain 1000g`) or Drop Tickets (e.g. `krain 5t`).");
  });

  return tx();
}

export interface DropPartyRecord {
  id: string;
  guildId: string;
  hostId: string;
  channelId: string | null;
  startedAt: number;
  endsAt: number;
}

export function getActiveDropParty(
  db: KageraDatabase,
  guildId?: string | null,
  now: number = Date.now()
): DropPartyRecord | null {
  const row = guildId
    ? (db
        .prepare(
          `SELECT id, guild_id, host_id, channel_id, started_at, ends_at
           FROM drop_parties
           WHERE guild_id = ? AND ends_at > ?
           ORDER BY ends_at DESC
           LIMIT 1`
        )
        .get(guildId, now) as
        | {
            id: string;
            guild_id: string;
            host_id: string;
            channel_id: string | null;
            started_at: number;
            ends_at: number;
          }
        | undefined)
    : (db
        .prepare(
          `SELECT id, guild_id, host_id, channel_id, started_at, ends_at
           FROM drop_parties
           WHERE ends_at > ?
           ORDER BY ends_at DESC
           LIMIT 1`
        )
        .get(now) as
        | {
            id: string;
            guild_id: string;
            host_id: string;
            channel_id: string | null;
            started_at: number;
            ends_at: number;
          }
        | undefined);

  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    hostId: row.host_id,
    channelId: row.channel_id,
    startedAt: row.started_at,
    endsAt: row.ends_at,
  };
}

export function startDropPartyTx(
  db: KageraDatabase,
  guildId: string,
  hostId: string,
  options: { channelId?: string | null; freeForAdmin?: boolean; now?: number } = {}
): DropPartyRecord {
  const now = options.now ?? Date.now();
  const safeGuild = guildId || "global";

  const tx = db.transaction(() => {
    ensureUserExists(db, hostId, now);
    const existing = getActiveDropParty(db, safeGuild, now);
    if (existing) {
      const minsLeft = Math.max(1, Math.ceil((existing.endsAt - now) / 60_000));
      throw new EconomyError(
        409,
        `A **Drop Party** is already live in this server (**${minsLeft}m** remaining)!`
      );
    }

    if (!options.freeForAdmin) {
      consumeItemQty(db, hostId, "gold", DROP_PARTY_COST_GOLD, "Gold (Drop Party)");
    }

    const id = `pty_${crypto.randomBytes(3).toString("hex")}`;
    const endsAt = now + DROP_PARTY_DURATION_MS;
    db.prepare(
      `INSERT INTO drop_parties (id, guild_id, host_id, channel_id, started_at, ends_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, safeGuild, hostId, options.channelId ?? null, now, endsAt);

    return {
      id,
      guildId: safeGuild,
      hostId,
      channelId: options.channelId ?? null,
      startedAt: now,
      endsAt,
    };
  });

  return tx();
}

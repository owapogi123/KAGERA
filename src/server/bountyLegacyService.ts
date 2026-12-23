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
} from "./economyService";
import { recordCardSaleHistory } from "./marketValueService";

// ===========================================================================
// 1. PLAYER-FUNDED BOUNTY BOARD (kbounty / /bounty) — ESCROW CARD HUNTS
// ===========================================================================

export const BOUNTY_MIN_GOLD = 100;
export const BOUNTY_MAX_GOLD = 500_000;
export const BOUNTY_MAX_OPEN_PER_USER = 5;
export const BOUNTY_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

export interface CardBountyRecord {
  id: string;
  posterId: string;
  characterId: string;
  characterName: string;
  series: string;
  rewardGold: number;
  maxPrint: number | null;
  minStars: number;
  status: "open" | "fulfilled" | "cancelled" | "expired";
  fulfilledBy: string | null;
  fulfilledCardCode: string | null;
  createdAt: number;
  expiresAt: number;
  resolvedAt: number | null;
}

interface RawBountyRow {
  id: string;
  poster_id: string;
  character_id: string;
  reward_gold: number;
  max_print: number | null;
  min_stars: number;
  status: "open" | "fulfilled" | "cancelled" | "expired";
  fulfilled_by: string | null;
  fulfilled_card_code: string | null;
  created_at: number;
  expires_at: number;
  resolved_at: number | null;
}

function mapBountyRow(r: RawBountyRow): CardBountyRecord {
  const ch = getCharacterById(r.character_id);
  return {
    id: r.id,
    posterId: r.poster_id,
    characterId: r.character_id,
    characterName: ch.name,
    series: ch.series,
    rewardGold: r.reward_gold,
    maxPrint: r.max_print,
    minStars: r.min_stars,
    status: r.status,
    fulfilledBy: r.fulfilled_by,
    fulfilledCardCode: r.fulfilled_card_code,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    resolvedAt: r.resolved_at,
  };
}

export function expireAndRefundStaleBountiesTx(
  db: KageraDatabase,
  now: number = Date.now()
): number {
  const tx = db.transaction(() => {
    const stale = db
      .prepare(`SELECT id, poster_id, reward_gold FROM card_bounties WHERE status = 'open' AND expires_at <= ?`)
      .all(now) as Array<{ id: string; poster_id: string; reward_gold: number }>;
    for (const row of stale) {
      db.prepare(`UPDATE card_bounties SET status = 'expired', resolved_at = ? WHERE id = ?`).run(
        now,
        row.id
      );
      ensureUserExists(db, row.poster_id, now);
      addItemQty(db, row.poster_id, "gold", row.reward_gold);
    }
    return stale.length;
  });
  return tx();
}

export function createCardBountyTx(
  db: KageraDatabase,
  posterId: string,
  params: {
    characterId: string;
    rewardGold: number;
    maxPrint?: number | null;
    minStars?: number;
    now?: number;
  }
): CardBountyRecord {
  const now = params.now ?? Date.now();
  const rewardGold = Math.floor(params.rewardGold);
  if (!Number.isFinite(rewardGold) || rewardGold < BOUNTY_MIN_GOLD || rewardGold > BOUNTY_MAX_GOLD) {
    throw new EconomyError(
      400,
      `Bounty reward must be between **${BOUNTY_MIN_GOLD.toLocaleString()}g** and **${BOUNTY_MAX_GOLD.toLocaleString()}g**.`
    );
  }
  const maxPrint =
    params.maxPrint !== undefined && params.maxPrint !== null
      ? Math.max(1, Math.floor(params.maxPrint))
      : null;
  const minStars = Math.max(1, Math.min(5, Math.floor(params.minStars ?? 1)));

  const tx = db.transaction(() => {
    expireAndRefundStaleBountiesTx(db, now);
    ensureUserExists(db, posterId, now);

    const openCount = Number(
      (
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM card_bounties WHERE poster_id = ? AND status = 'open'`)
          .get(posterId) as { cnt: number }
      ).cnt
    );
    if (openCount >= BOUNTY_MAX_OPEN_PER_USER) {
      throw new EconomyError(
        400,
        `You already have **${openCount}/${BOUNTY_MAX_OPEN_PER_USER}** open bounties. Cancel one with \`kbounty cancel <id>\` first.`
      );
    }

    // Lock Gold into scam-proof escrow immediately
    consumeItemQty(db, posterId, "gold", rewardGold, "Gold");

    const id = `bty_${crypto.randomBytes(3).toString("hex")}`;
    const expiresAt = now + BOUNTY_TTL_MS;
    db.prepare(
      `INSERT INTO card_bounties
        (id, poster_id, character_id, reward_gold, max_print, min_stars, status, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).run(id, posterId, params.characterId, rewardGold, maxPrint, minStars, now, expiresAt);

    const row = db.prepare(`SELECT * FROM card_bounties WHERE id = ?`).get(id) as RawBountyRow;
    return mapBountyRow(row);
  });

  return tx();
}

export function listOpenCardBounties(
  db: KageraDatabase,
  options: { characterId?: string; posterId?: string; limit?: number; now?: number } = {}
): CardBountyRecord[] {
  const now = options.now ?? Date.now();
  expireAndRefundStaleBountiesTx(db, now);
  const limit = Math.max(1, Math.min(25, options.limit ?? 12));

  let rows: RawBountyRow[];
  if (options.posterId) {
    rows = db
      .prepare(
        `SELECT * FROM card_bounties
         WHERE status = 'open' AND poster_id = ?
         ORDER BY reward_gold DESC, created_at ASC
         LIMIT ?`
      )
      .all(options.posterId, limit) as RawBountyRow[];
  } else if (options.characterId) {
    rows = db
      .prepare(
        `SELECT * FROM card_bounties
         WHERE status = 'open' AND character_id = ?
         ORDER BY reward_gold DESC, created_at ASC
         LIMIT ?`
      )
      .all(options.characterId, limit) as RawBountyRow[];
  } else {
    rows = db
      .prepare(
        `SELECT * FROM card_bounties
         WHERE status = 'open'
         ORDER BY reward_gold DESC, created_at ASC
         LIMIT ?`
      )
      .all(limit) as RawBountyRow[];
  }

  return rows.map(mapBountyRow);
}

export function findMatchingOpenBountiesForCard(
  db: KageraDatabase,
  card: { characterId: string; printNumber: number; stars: number; ownerId?: string },
  now: number = Date.now()
): CardBountyRecord[] {
  expireAndRefundStaleBountiesTx(db, now);
  const rows = db
    .prepare(
      `SELECT * FROM card_bounties
       WHERE status = 'open'
         AND character_id = ?
         AND (max_print IS NULL OR max_print >= ?)
         AND min_stars <= ?
       ORDER BY reward_gold DESC, created_at ASC
       LIMIT 5`
    )
    .all(card.characterId, card.printNumber, card.stars) as RawBountyRow[];

  return rows
    .filter((r) => !card.ownerId || r.poster_id !== card.ownerId)
    .map(mapBountyRow);
}

export function cancelCardBountyTx(
  db: KageraDatabase,
  userId: string,
  bountyId: string,
  now: number = Date.now()
): CardBountyRecord {
  const cleaned = bountyId.trim().toLowerCase();
  const tx = db.transaction(() => {
    expireAndRefundStaleBountiesTx(db, now);
    const row = db
      .prepare(`SELECT * FROM card_bounties WHERE LOWER(id) = ?`)
      .get(cleaned) as RawBountyRow | undefined;
    if (!row) {
      throw new EconomyError(404, `Bounty \`${bountyId}\` not found.`);
    }
    if (row.poster_id !== userId) {
      throw new EconomyError(403, "Only the player who posted this bounty can cancel it.");
    }
    if (row.status !== "open") {
      throw new EconomyError(400, `Bounty \`${row.id}\` is already **${row.status}**.`);
    }

    db.prepare(`UPDATE card_bounties SET status = 'cancelled', resolved_at = ? WHERE id = ?`).run(
      now,
      row.id
    );
    ensureUserExists(db, userId, now);
    addItemQty(db, userId, "gold", row.reward_gold);

    const updated = db.prepare(`SELECT * FROM card_bounties WHERE id = ?`).get(row.id) as RawBountyRow;
    return mapBountyRow(updated);
  });

  return tx();
}

export interface FulfillBountyResult {
  bounty: CardBountyRecord;
  card: OwnedCard;
  hunterId: string;
  posterId: string;
  rewardGold: number;
}

export function fulfillCardBountyTx(
  db: KageraDatabase,
  hunterId: string,
  bountyId: string,
  rawCardCode: string,
  now: number = Date.now()
): FulfillBountyResult {
  const cleanedId = bountyId.trim().toLowerCase();
  const tx = db.transaction(() => {
    expireAndRefundStaleBountiesTx(db, now);
    ensureUserExists(db, hunterId, now);

    const row = db
      .prepare(`SELECT * FROM card_bounties WHERE LOWER(id) = ?`)
      .get(cleanedId) as RawBountyRow | undefined;
    if (!row) {
      throw new EconomyError(404, `Bounty \`${bountyId}\` not found.`);
    }
    if (row.status !== "open") {
      throw new EconomyError(400, `Bounty \`${row.id}\` is already **${row.status}**.`);
    }
    if (row.poster_id === hunterId) {
      throw new EconomyError(
        400,
        `You cannot claim your own bounty. Cancel it with \`kbounty cancel ${row.id}\` instead.`
      );
    }

    const lookup = getCardByCode(db, rawCardCode);
    if (!lookup) {
      throw new EconomyError(404, `Card \`[${rawCardCode}]\` not found.`);
    }
    if (lookup.ownerId !== hunterId) {
      throw new EconomyError(403, `You do not own card \`[${lookup.card.code}]\`.`);
    }
    if (lookup.card.isLocked) {
      throw new EconomyError(
        400,
        `Card \`[${lookup.card.code}]\` is locked. Unlock it with \`kulock ${lookup.card.code}\` first.`
      );
    }

    // Ensure card is not tied up in active listing, trade, auction, or giveaway
    const activeListing = db
      .prepare(`SELECT id FROM market_listings WHERE card_code = ? AND status = 'active'`)
      .get(lookup.card.code);
    if (activeListing) {
      throw new EconomyError(400, `Card \`[${lookup.card.code}]\` is currently listed on the Marketplace.`);
    }
    const activeAuction = db
      .prepare(`SELECT id FROM card_auctions WHERE card_code = ? AND status = 'active'`)
      .get(lookup.card.code);
    if (activeAuction) {
      throw new EconomyError(400, `Card \`[${lookup.card.code}]\` is currently in an active Auction.`);
    }
    const activeGiveaway = db
      .prepare(`SELECT id FROM giveaways WHERE card_code = ? AND status = 'active'`)
      .get(lookup.card.code);
    if (activeGiveaway) {
      throw new EconomyError(400, `Card \`[${lookup.card.code}]\` is locked in an active Giveaway.`);
    }

    // Strict bounty condition validation
    const ch = getCharacterById(row.character_id);
    if (lookup.card.characterId !== row.character_id) {
      throw new EconomyError(
        400,
        `Bounty \`${row.id}\` requires **${ch.name}** (your card is **${getCharacterById(lookup.card.characterId).name}**).`
      );
    }
    if (row.max_print !== null && lookup.card.printNumber > row.max_print) {
      throw new EconomyError(
        400,
        `Bounty \`${row.id}\` requires Print **#${row.max_print} or lower** (your card is **#${lookup.card.printNumber}**).`
      );
    }
    if (lookup.card.stars < row.min_stars) {
      throw new EconomyError(
        400,
        `Bounty \`${row.id}\` requires at least **${row.min_stars}★** (your card is **${lookup.card.stars}★**).`
      );
    }

    // Cleanly detach card from hunter's job board & album, transfer to poster + cosmetics ownership
    db.prepare(`DELETE FROM job_board_slots WHERE user_id = ? AND card_code = ?`).run(
      hunterId,
      lookup.card.code
    );
    db.prepare(`DELETE FROM user_albums WHERE user_id = ? AND card_code = ?`).run(
      hunterId,
      lookup.card.code
    );
    if (lookup.card.frameInstanceId) {
      db.prepare(`UPDATE cosmetic_instances SET owner_id = ? WHERE id = ?`).run(
        row.poster_id,
        lookup.card.frameInstanceId
      );
    }
    if (lookup.card.auraInstanceId) {
      db.prepare(`UPDATE cosmetic_instances SET owner_id = ? WHERE id = ?`).run(
        row.poster_id,
        lookup.card.auraInstanceId
      );
    }
    db.prepare(`UPDATE cards SET owner_id = ?, tag = NULL WHERE code = ?`).run(
      row.poster_id,
      lookup.card.code
    );

    // Mark bounty fulfilled & pay escrowed Gold to hunter
    db.prepare(
      `UPDATE card_bounties
       SET status = 'fulfilled', fulfilled_by = ?, fulfilled_card_code = ?, resolved_at = ?
       WHERE id = ?`
    ).run(hunterId, lookup.card.code, now, row.id);
    addItemQty(db, hunterId, "gold", row.reward_gold);

    // Log into live market value history + living card provenance!
    recordCardSaleHistory(db, {
      id: `bty_${row.id}`,
      source: "market",
      cardCode: lookup.card.code,
      characterId: lookup.card.characterId,
      printNumber: lookup.card.printNumber,
      stars: lookup.card.stars,
      priceGold: row.reward_gold,
      sellerId: hunterId,
      buyerId: row.poster_id,
      soldAt: now,
    });
    recordCardTransferLegacy(db, lookup.card.code, {
      eventType: "bounty",
      fromUserId: hunterId,
      toUserId: row.poster_id,
      goldAmount: row.reward_gold,
      note: `Bounty ${row.id} fulfilled for ${row.reward_gold.toLocaleString()}g`,
      now,
    });

    const updated = db.prepare(`SELECT * FROM card_bounties WHERE id = ?`).get(row.id) as RawBountyRow;
    return {
      bounty: mapBountyRow(updated),
      card: lookup.card,
      hunterId,
      posterId: row.poster_id,
      rewardGold: row.reward_gold,
    };
  });

  return tx();
}

// ===========================================================================
// 2. LIVING CARD LEGACY & PERMANENT AUTOGRAPHS (klegacy / ksign)
// ===========================================================================

export interface CardProvenanceEvent {
  id: string;
  cardCode: string;
  eventType: string;
  actorId: string | null;
  targetId: string | null;
  goldAmount: number | null;
  note: string | null;
  createdAt: number;
}

export interface CardLegacyProfile {
  cardCode: string;
  duelWins: number;
  duelLosses: number;
  duelKos: number;
  duelDamage: number;
  raidFinishingBlows: number;
  stealsSurvived: number;
  wasStolen: boolean;
  tradeCount: number;
  highestSaleGold: number;
  autographText: string | null;
  autographBy: string | null;
  autographAt: number | null;
  stamps: string[];
  provenanceGrade: "S+" | "S" | "A" | "B";
  events: CardProvenanceEvent[];
}

function ensureLegacyRow(db: KageraDatabase, cardCode: string, now: number): void {
  db.prepare(
    `INSERT OR IGNORE INTO card_legacy (card_code, updated_at) VALUES (?, ?)`
  ).run(cardCode, now);
}

export function appendCardProvenanceEvent(
  db: KageraDatabase,
  cardCode: string,
  params: {
    eventType: string;
    actorId?: string | null;
    targetId?: string | null;
    goldAmount?: number | null;
    note?: string | null;
    now?: number;
  }
): void {
  const now = params.now ?? Date.now();
  // Guard: ignore synthetic AI card codes (ai1, ai2, etc.) that don't exist in `cards`
  const exists = db.prepare(`SELECT 1 FROM cards WHERE code = ?`).get(cardCode);
  if (!exists) return;

  ensureLegacyRow(db, cardCode, now);
  const id = `prv_${crypto.randomBytes(5).toString("hex")}`;
  db.prepare(
    `INSERT INTO card_provenance_events (id, card_code, event_type, actor_id, target_id, gold_amount, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    cardCode,
    params.eventType,
    params.actorId ?? null,
    params.targetId ?? null,
    params.goldAmount ?? null,
    params.note ?? null,
    now
  );
}

export function recordCardDuelLegacy(
  db: KageraDatabase,
  cardCode: string,
  params: {
    won: boolean;
    kos: number;
    damageDealt: number;
    isMvp: boolean;
    ownerId: string;
    now?: number;
  }
): void {
  const now = params.now ?? Date.now();
  const exists = db.prepare(`SELECT 1 FROM cards WHERE code = ?`).get(cardCode);
  if (!exists) return;

  ensureLegacyRow(db, cardCode, now);
  db.prepare(
    `UPDATE card_legacy
     SET duel_wins = duel_wins + ?,
         duel_losses = duel_losses + ?,
         duel_kos = duel_kos + ?,
         duel_damage = duel_damage + ?,
         updated_at = ?
     WHERE card_code = ?`
  ).run(
    params.won ? 1 : 0,
    params.won ? 0 : 1,
    Math.max(0, Math.floor(params.kos)),
    Math.max(0, Math.floor(params.damageDealt)),
    now,
    cardCode
  );

  if (params.isMvp && params.won) {
    appendCardProvenanceEvent(db, cardCode, {
      eventType: "duel_mvp",
      actorId: params.ownerId,
      note: `Arena MVP (${params.damageDealt.toLocaleString()} DMG · ${params.kos} KO${params.kos === 1 ? "" : "s"})`,
      now,
    });
  }
}

export function recordCardDropContestLegacy(
  db: KageraDatabase,
  cardCode: string,
  params: {
    wasStolen: boolean;
    rivalCount: number;
    winnerId: string;
    dropperId: string;
    now?: number;
  }
): void {
  const now = params.now ?? Date.now();
  const exists = db.prepare(`SELECT 1 FROM cards WHERE code = ?`).get(cardCode);
  if (!exists) return;

  ensureLegacyRow(db, cardCode, now);
  db.prepare(
    `UPDATE card_legacy
     SET was_stolen = CASE WHEN ? = 1 THEN 1 ELSE was_stolen END,
         steals_survived = steals_survived + ?,
         updated_at = ?
     WHERE card_code = ?`
  ).run(params.wasStolen ? 1 : 0, params.rivalCount > 0 ? 1 : 0, now, cardCode);

  if (params.wasStolen) {
    appendCardProvenanceEvent(db, cardCode, {
      eventType: "steal",
      actorId: params.winnerId,
      targetId: params.dropperId,
      note: `Stolen in a ${params.rivalCount + 1}-player drop clash`,
      now,
    });
  } else if (params.rivalCount > 0) {
    appendCardProvenanceEvent(db, cardCode, {
      eventType: "contest_win",
      actorId: params.winnerId,
      note: `Won contested drop vs ${params.rivalCount} rival${params.rivalCount === 1 ? "" : "s"}`,
      now,
    });
  }
}

export function recordCardRaidBossKillLegacy(
  db: KageraDatabase,
  cardCode: string,
  params: { bossName: string; userId: string; now?: number }
): void {
  const now = params.now ?? Date.now();
  const exists = db.prepare(`SELECT 1 FROM cards WHERE code = ?`).get(cardCode);
  if (!exists) return;

  ensureLegacyRow(db, cardCode, now);
  db.prepare(
    `UPDATE card_legacy
     SET raid_finishing_blows = raid_finishing_blows + 1,
         updated_at = ?
     WHERE card_code = ?`
  ).run(now, cardCode);

  appendCardProvenanceEvent(db, cardCode, {
    eventType: "boss_slayer",
    actorId: params.userId,
    note: `Finishing blow vs World Boss ${params.bossName}`,
    now,
  });
}

export function recordCardTransferLegacy(
  db: KageraDatabase,
  cardCode: string,
  params: {
    eventType: "trade" | "gift" | "market" | "auction" | "bounty";
    fromUserId: string;
    toUserId: string;
    goldAmount?: number | null;
    note?: string | null;
    now?: number;
  }
): void {
  const now = params.now ?? Date.now();
  const exists = db.prepare(`SELECT 1 FROM cards WHERE code = ?`).get(cardCode);
  if (!exists) return;

  ensureLegacyRow(db, cardCode, now);
  const gold = Math.max(0, Math.floor(params.goldAmount ?? 0));
  db.prepare(
    `UPDATE card_legacy
     SET trade_count = trade_count + 1,
         highest_sale_gold = MAX(highest_sale_gold, ?),
         updated_at = ?
     WHERE card_code = ?`
  ).run(gold, now, cardCode);

  appendCardProvenanceEvent(db, cardCode, {
    eventType: params.eventType,
    actorId: params.fromUserId,
    targetId: params.toUserId,
    goldAmount: gold > 0 ? gold : null,
    note: params.note ?? null,
    now,
  });
}

export function signCardAutographTx(
  db: KageraDatabase,
  userId: string,
  rawCardCode: string,
  rawMessage: string,
  now: number = Date.now()
): CardLegacyProfile {
  const cleaned = rawMessage.trim().replace(/\s+/g, " ");
  if (cleaned.length < 2 || cleaned.length > 48) {
    throw new EconomyError(400, "Autograph message must be between **2** and **48** characters.");
  }
  if (!/^[A-Za-z0-9 .,'"\-!?#★✦&/()]+$/.test(cleaned)) {
    throw new EconomyError(400, "Autograph contains unsupported characters.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const lookup = getCardByCode(db, rawCardCode);
    if (!lookup) {
      throw new EconomyError(404, `Card \`[${rawCardCode}]\` not found.`);
    }
    if (lookup.ownerId !== userId) {
      throw new EconomyError(403, "You must currently own this card to autograph it.");
    }
    const originalDropper = lookup.card.droppedBy;
    if (originalDropper && originalDropper !== userId) {
      throw new EconomyError(
        403,
        "Only the card's **Original Dropper** can permanently autograph it!"
      );
    }

    ensureLegacyRow(db, lookup.card.code, now);
    const cur = db
      .prepare(`SELECT autograph_text FROM card_legacy WHERE card_code = ?`)
      .get(lookup.card.code) as { autograph_text: string | null } | undefined;
    if (cur?.autograph_text) {
      throw new EconomyError(
        400,
        `Card \`[${lookup.card.code}]\` is already permanently autographed ("${cur.autograph_text}"). Autographs cannot be overwritten.`
      );
    }

    db.prepare(
      `UPDATE card_legacy
       SET autograph_text = ?, autograph_by = ?, autograph_at = ?, updated_at = ?
       WHERE card_code = ?`
    ).run(cleaned, userId, now, now, lookup.card.code);

    appendCardProvenanceEvent(db, lookup.card.code, {
      eventType: "autograph",
      actorId: userId,
      note: `Etched autograph: "${cleaned}"`,
      now,
    });

    return getCardLegacyProfile(db, lookup.card.code)!;
  });

  return tx();
}

export function getCardLegacyProfile(
  db: KageraDatabase,
  rawCardCode: string
): CardLegacyProfile | null {
  const lookup = getCardByCode(db, rawCardCode);
  if (!lookup) return null;
  const { card } = lookup;

  const row = db
    .prepare(`SELECT * FROM card_legacy WHERE card_code = ?`)
    .get(card.code) as
    | {
        card_code: string;
        duel_wins: number;
        duel_losses: number;
        duel_kos: number;
        duel_damage: number;
        raid_finishing_blows: number;
        steals_survived: number;
        was_stolen: number;
        trade_count: number;
        highest_sale_gold: number;
        autograph_text: string | null;
        autograph_by: string | null;
        autograph_at: number | null;
      }
    | undefined;

  // Also check historical sale price from card_sale_history if higher
  const histSale = db
    .prepare(`SELECT MAX(price_gold) AS max_g, COUNT(*) AS cnt FROM card_sale_history WHERE card_code = ?`)
    .get(card.code) as { max_g: number | null; cnt: number } | undefined;

  const duelWins = row?.duel_wins ?? 0;
  const duelLosses = row?.duel_losses ?? 0;
  const duelKos = row?.duel_kos ?? 0;
  const duelDamage = row?.duel_damage ?? 0;
  const raidFinishingBlows = row?.raid_finishing_blows ?? 0;
  const stealsSurvived = row?.steals_survived ?? 0;
  const wasStolen = Boolean(row?.was_stolen);
  const tradeCount = Math.max(row?.trade_count ?? 0, histSale?.cnt ?? 0);
  const highestSaleGold = Math.max(row?.highest_sale_gold ?? 0, histSale?.max_g ?? 0);
  const autographText = row?.autograph_text ?? null;
  const autographBy = row?.autograph_by ?? null;
  const autographAt = row?.autograph_at ?? null;

  const stamps: string[] = [];
  if (card.printNumber === 1) stamps.push("GENESIS #1");
  else if (card.printNumber <= 10) stamps.push("LOW PRINT");
  if (card.stars === 5 && card.isNaturalMint) stamps.push("NATURAL MINT");
  if (autographText) stamps.push("SIGNED SLAB");
  if (duelWins >= 5 && duelLosses === 0) stamps.push(`UNDEFEATED · ${duelWins}W`);
  else if (duelWins >= 5) stamps.push(`ARENA VETERAN · ${duelWins}W`);
  if (duelKos >= 5) stamps.push(`REAPER · ${duelKos} KOs`);
  if (wasStolen) stamps.push("HEISTED IN BATTLE");
  else if (stealsSurvived >= 1) stamps.push("CONTEST SURVIVOR");
  if (highestSaleGold >= 5000) stamps.push(`HIGH-ROLLER · ${highestSaleGold.toLocaleString()}G`);
  if (raidFinishingBlows >= 1) stamps.push("BOSS SLAYER");
  if (stamps.length === 0) stamps.push("FRESH ARCHIVE");

  const score =
    (card.printNumber === 1 ? 4 : card.printNumber <= 10 ? 2 : 0) +
    (card.stars === 5 ? 2 : card.stars === 4 ? 1 : 0) +
    (autographText ? 2 : 0) +
    (duelWins >= 5 ? 2 : duelWins >= 1 ? 1 : 0) +
    (duelKos >= 5 ? 1 : 0) +
    (highestSaleGold >= 5000 ? 2 : 0) +
    (wasStolen || stealsSurvived > 0 ? 1 : 0);

  const provenanceGrade: "S+" | "S" | "A" | "B" =
    score >= 7 ? "S+" : score >= 4 ? "S" : score >= 2 ? "A" : "B";

  const eventRows = db
    .prepare(
      `SELECT id, card_code, event_type, actor_id, target_id, gold_amount, note, created_at
       FROM card_provenance_events
       WHERE card_code = ?
       ORDER BY created_at DESC
       LIMIT 6`
    )
    .all(card.code) as Array<{
    id: string;
    card_code: string;
    event_type: string;
    actor_id: string | null;
    target_id: string | null;
    gold_amount: number | null;
    note: string | null;
    created_at: number;
  }>;

  const events: CardProvenanceEvent[] = eventRows.map((e) => ({
    id: e.id,
    cardCode: e.card_code,
    eventType: e.event_type,
    actorId: e.actor_id,
    targetId: e.target_id,
    goldAmount: e.gold_amount,
    note: e.note,
    createdAt: e.created_at,
  }));

  // Also include historical SQL card_sale_history entries if not already present in provenance events
  if (events.length < 6) {
    const existingSaleTimes = new Set(events.map((e) => `${e.eventType}:${e.createdAt}`));
    const historicalSales = db
      .prepare(
        `SELECT id, source, price_gold, seller_id, buyer_id, sold_at
         FROM card_sale_history
         WHERE card_code = ?
         ORDER BY sold_at DESC
         LIMIT 6`
      )
      .all(card.code) as Array<{
      id: string;
      source: string;
      price_gold: number;
      seller_id: string;
      buyer_id: string;
      sold_at: number;
    }>;
    for (const s of historicalSales) {
      if (events.length >= 6) break;
      const key = `${s.source}:${s.sold_at}`;
      if (existingSaleTimes.has(key)) continue;
      events.push({
        id: `hist_${s.id}`,
        cardCode: card.code,
        eventType: s.source,
        actorId: s.seller_id,
        targetId: s.buyer_id,
        goldAmount: s.price_gold,
        note: `Sold on ${s.source} for ${s.price_gold.toLocaleString()}g`,
        createdAt: s.sold_at,
      });
    }
    events.sort((a, b) => b.createdAt - a.createdAt);
  }

  return {
    cardCode: card.code,
    duelWins,
    duelLosses,
    duelKos,
    duelDamage,
    raidFinishingBlows,
    stealsSurvived,
    wasStolen,
    tradeCount,
    highestSaleGold,
    autographText,
    autographBy,
    autographAt,
    stamps,
    provenanceGrade,
    events,
  };
}

// ===========================================================================
// 3. "WANTED: UNDEFEATED" STREAK BOUNTIES (5+ DUEL WIN STREAKS)
// ===========================================================================

export const WANTED_MIN_STREAK = 5;
export const WANTED_BASE_GOLD = 500;
export const WANTED_PER_EXTRA_WIN_GOLD = 250;
export const WANTED_MAX_BOUNTY_GOLD = 5_000;

export interface DuelWantedRecord {
  userId: string;
  streakCount: number;
  bountyGold: number;
  issuedAt: number;
  updatedAt: number;
}

export function computeWantedBountyGold(streak: number): number {
  if (streak < WANTED_MIN_STREAK) return 0;
  return Math.min(
    WANTED_MAX_BOUNTY_GOLD,
    WANTED_BASE_GOLD + (streak - WANTED_MIN_STREAK) * WANTED_PER_EXTRA_WIN_GOLD
  );
}

export function getDuelWantedBounty(
  db: KageraDatabase,
  userId: string
): DuelWantedRecord | null {
  const row = db
    .prepare(
      `SELECT user_id, streak_count, bounty_gold, issued_at, updated_at
       FROM duel_wanted_bounties
       WHERE user_id = ? AND bounty_gold > 0`
    )
    .get(userId) as
    | {
        user_id: string;
        streak_count: number;
        bounty_gold: number;
        issued_at: number;
        updated_at: number;
      }
    | undefined;
  if (!row) return null;
  return {
    userId: row.user_id,
    streakCount: row.streak_count,
    bountyGold: row.bounty_gold,
    issuedAt: row.issued_at,
    updatedAt: row.updated_at,
  };
}

export function listDuelWantedChampions(
  db: KageraDatabase,
  limit = 10
): DuelWantedRecord[] {
  const rows = db
    .prepare(
      `SELECT user_id, streak_count, bounty_gold, issued_at, updated_at
       FROM duel_wanted_bounties
       WHERE bounty_gold > 0
       ORDER BY bounty_gold DESC, streak_count DESC
       LIMIT ?`
    )
    .all(limit) as Array<{
    user_id: string;
    streak_count: number;
    bounty_gold: number;
    issued_at: number;
    updated_at: number;
  }>;
  return rows.map((r) => ({
    userId: r.user_id,
    streakCount: r.streak_count,
    bountyGold: r.bounty_gold,
    issuedAt: r.issued_at,
    updatedAt: r.updated_at,
  }));
}

/**
 * Updates WANTED streak bounties atomically inside a duel resolution transaction.
 * - If loser had an active WANTED bounty and winner is a human player -> winner DETHRONES them & claims the entire Gold bounty!
 * - If winner reaches 5+ consecutive wins -> issues or escalates their WANTED bounty!
 */
export function processDuelWantedUpdateTx(
  db: KageraDatabase,
  params: {
    winnerId: string | null; // null if Archive Champion AI won
    winnerNewStreak: number;
    loserId: string | null; // null if Archive Champion AI lost
    now: number;
  }
): {
  dethronedUserId: string | null;
  dethronedStreak: number;
  claimedWantedGold: number;
  winnerWantedIssued: DuelWantedRecord | null;
  winnerNewlyWanted: boolean;
} {
  let dethronedUserId: string | null = null;
  let dethronedStreak = 0;
  let claimedWantedGold = 0;

  if (params.loserId) {
    const existingLoserWanted = getDuelWantedBounty(db, params.loserId);
    if (existingLoserWanted) {
      db.prepare(`DELETE FROM duel_wanted_bounties WHERE user_id = ?`).run(params.loserId);
      dethronedUserId = params.loserId;
      dethronedStreak = existingLoserWanted.streakCount;
      // Only a human player dethroning the champion claims the server-funded Gold bounty!
      if (params.winnerId) {
        claimedWantedGold = existingLoserWanted.bountyGold;
        ensureUserExists(db, params.winnerId, params.now);
        addItemQty(db, params.winnerId, "gold", claimedWantedGold);
      }
    }
  }

  let winnerWantedIssued: DuelWantedRecord | null = null;
  let winnerNewlyWanted = false;
  if (params.winnerId && params.winnerNewStreak >= WANTED_MIN_STREAK) {
    const prev = getDuelWantedBounty(db, params.winnerId);
    winnerNewlyWanted = !prev;
    const bountyGold = computeWantedBountyGold(params.winnerNewStreak);
    db.prepare(
      `INSERT INTO duel_wanted_bounties (user_id, streak_count, bounty_gold, issued_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         streak_count = excluded.streak_count,
         bounty_gold = excluded.bounty_gold,
         updated_at = excluded.updated_at`
    ).run(params.winnerId, params.winnerNewStreak, bountyGold, prev?.issuedAt ?? params.now, params.now);
    winnerWantedIssued = getDuelWantedBounty(db, params.winnerId);
  }

  return {
    dethronedUserId,
    dethronedStreak,
    claimedWantedGold,
    winnerWantedIssued,
    winnerNewlyWanted,
  };
}

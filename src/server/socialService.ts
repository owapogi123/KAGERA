import crypto from "node:crypto";
import { getCharacterById } from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
import { SEASON_XP_SOURCES, awardSeasonPassXpTx } from "./economyProgressionService";
import {
  ALL_ITEM_SLUGS,
  ITEM_CATALOG_MAP,
  type ItemSlug,
  JOB_BOARD_SLOT_COUNT,
  type WorkPayout,
  calculateWorkPayout,
  computeEffectiveDailyStreak,
} from "../web/engine/economy";
import type { GachaState, OwnedCard } from "../web/engine/gacha";
import { isCardInActiveAuction } from "./competitiveEconomyService";
import type { KageraDatabase } from "./db";
import { recordCardSaleHistory, recordTransferHistory } from "./marketValueService";
import { recordCardTransferLegacy } from "./bountyLegacyService";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  addItemQty,
  consumeItemQty,
  ensureUserExists,
  getCardByCode,
  getFullState,
  getItemQty,
  isCardInOpenTrade,
} from "./economyService";

// ---------------------------------------------------------------------------
// Shared atomic card ownership transfer (used by Give, Trade, and Marketplace)
// ---------------------------------------------------------------------------

function isCardListedOnMarket(db: KageraDatabase, cardCode: string): boolean {
  const row = db
    .prepare(`SELECT 1 FROM market_listings WHERE card_code = ? AND status = 'active'`)
    .get(cardCode);
  return Boolean(row);
}

export function isCardInActiveGiveaway(db: KageraDatabase, cardCode: string): boolean {
  const row = db
    .prepare(`SELECT 1 FROM giveaways WHERE LOWER(card_code) = LOWER(?) AND status = 'active'`)
    .get(cardCode);
  return Boolean(row);
}

export function assertCardTransferable(
  db: KageraDatabase,
  cardCode: string,
  fromUserId: string,
  options: { allowListedMarketTransfer?: boolean; allowActiveTradeTransfer?: boolean } = {}
): {
  code: string;
  owner_id: string;
  frame_instance_id: string | null;
  aura_instance_id: string | null;
  is_locked: number;
} {
  const row = db
    .prepare(
      `SELECT code, owner_id, frame_instance_id, aura_instance_id, is_locked
       FROM cards WHERE LOWER(code) = LOWER(?)`
    )
    .get(cardCode) as
    | {
        code: string;
        owner_id: string;
        frame_instance_id: string | null;
        aura_instance_id: string | null;
        is_locked: number;
      }
    | undefined;

  if (!row || row.owner_id !== fromUserId) {
    throw new EconomyError(404, `Card [${cardCode}] is not owned by the sender.`);
  }
  if (row.is_locked === 1) {
    throw new EconomyError(400, `Card [${row.code}] is locked. Unlock it before transferring.`);
  }
  if (!options.allowListedMarketTransfer && isCardListedOnMarket(db, row.code)) {
    throw new EconomyError(
      400,
      `Card [${row.code}] is currently listed on the Marketplace. Cancel its listing first.`
    );
  }
  if (!options.allowActiveTradeTransfer && isCardInOpenTrade(db, row.code)) {
    throw new EconomyError(
      400,
      `Card [${row.code}] is currently offered in an open trade. Cancel or remove it from the trade first.`
    );
  }
  if (isCardInActiveAuction(db, row.code)) {
    throw new EconomyError(
      400,
      `Card [${row.code}] is currently escrowed in an active Card Auction and cannot be transferred.`
    );
  }
  if (isCardInActiveGiveaway(db, row.code)) {
    throw new EconomyError(
      400,
      `Card [${row.code}] is currently escrowed in an active Giveaway and cannot be transferred.`
    );
  }
  return row;
}

function transferCardOwnershipInternal(
  db: KageraDatabase,
  cardCode: string,
  fromUserId: string,
  toUserId: string,
  options: { allowListedMarketTransfer?: boolean; allowActiveTradeTransfer?: boolean } = {}
): void {
  const row = assertCardTransferable(db, cardCode, fromUserId, options);

  // Remove from previous owner's job board and showcase album, and clear personal tag/lock
  db.prepare(`DELETE FROM job_board_slots WHERE card_code = ?`).run(row.code);
  db.prepare(`DELETE FROM user_albums WHERE card_code = ?`).run(row.code);

  // Transfer any equipped physical cosmetic instances along with the card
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
    `UPDATE cards
     SET owner_id = ?, tag = NULL, is_locked = 0
     WHERE code = ? AND owner_id = ?`
  ).run(toUserId, row.code, fromUserId);
}

// ---------------------------------------------------------------------------
// 1. Card Tags & Burn Lock (k!tag, k!lock, k!unlock)
// ---------------------------------------------------------------------------

export function validateCardTag(rawTag: string | null | undefined): string | null {
  if (rawTag == null) return null;
  const cleaned = rawTag.trim().toLowerCase().replace(/^#+/, "");
  if (!cleaned || cleaned === "none" || cleaned === "clear" || cleaned === "remove") {
    return null;
  }
  if (cleaned.length > 20) {
    throw new EconomyError(400, "Tag must be 20 characters or fewer.");
  }
  if (!/^[a-z0-9_-]+$/.test(cleaned)) {
    throw new EconomyError(
      400,
      "Tag can only contain letters, numbers, dashes (-), and underscores (_)."
    );
  }
  return cleaned;
}

export function setCardLockTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  locked: boolean,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard; locked: boolean } {
  const cleaned = rawCardCode.trim();
  if (!cleaned) {
    throw new EconomyError(400, "Provide a card code.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const row = db
      .prepare(`SELECT code FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(cleaned, userId) as { code: string } | undefined;

    if (!row) {
      throw new EconomyError(404, `Card [${cleaned}] was not found in your collection.`);
    }
    if (locked && isCardListedOnMarket(db, row.code)) {
      throw new EconomyError(
        400,
        `Card [${row.code}] is listed on the Marketplace. Cancel the listing before locking.`
      );
    }
    if (locked && isCardInOpenTrade(db, row.code)) {
      throw new EconomyError(
        400,
        `Card [${row.code}] is currently offered in an open trade. Remove it from the trade before locking.`
      );
    }
    if (locked && isCardInActiveAuction(db, row.code)) {
      throw new EconomyError(
        400,
        `Card [${row.code}] is currently in an active Card Auction and cannot be locked.`
      );
    }
    if (locked && isCardInActiveGiveaway(db, row.code)) {
      throw new EconomyError(
        400,
        `Card [${row.code}] is currently in an active Giveaway and cannot be locked.`
      );
    }

    db.prepare(`UPDATE cards SET is_locked = ? WHERE code = ? AND owner_id = ?`).run(
      locked ? 1 : 0,
      row.code,
      userId
    );
    return row.code;
  });

  const code = tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === code)!;
  return { state, card, locked };
}

export function setCardTagTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  rawTag: string | null | undefined,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard; tag: string | null } {
  const cleaned = rawCardCode.trim();
  if (!cleaned) {
    throw new EconomyError(400, "Provide a card code.");
  }
  const normalizedTag = validateCardTag(rawTag);

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const row = db
      .prepare(`SELECT code FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(cleaned, userId) as { code: string } | undefined;

    if (!row) {
      throw new EconomyError(404, `Card [${cleaned}] was not found in your collection.`);
    }

    db.prepare(`UPDATE cards SET tag = ? WHERE code = ? AND owner_id = ?`).run(
      normalizedTag,
      row.code,
      userId
    );
    return row.code;
  });

  const code = tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === code)!;
  return { state, card, tag: normalizedTag };
}

// ---------------------------------------------------------------------------
// 2. Job Board / Worker Slots (k!jb / k!jobboard)
// ---------------------------------------------------------------------------

export interface JobBoardSlotEntry {
  slotIndex: number;
  card: OwnedCard | null;
  effort: number;
  toughness: number;
  quickness: number;
  style: number;
  grade: string | null;
}

export interface JobBoardSummary {
  slots: JobBoardSlotEntry[];
  assignedCount: number;
  totalEffort: number;
  projectedPayout: WorkPayout;
}

export function getJobBoardSummary(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): JobBoardSummary {
  const state = getFullState(db, userId, now);
  const cardMap = new Map(state.cards.map((c) => [c.code, c]));
  const rawSlots = state.jobBoardSlots ?? Array.from({ length: JOB_BOARD_SLOT_COUNT }, () => null);

  let totalEffort = 0;
  let assignedCount = 0;
  const slots: JobBoardSlotEntry[] = [];

  for (let i = 0; i < JOB_BOARD_SLOT_COUNT; i++) {
    const code = rawSlots[i] ?? null;
    const card = code ? cardMap.get(code) ?? null : null;
    if (card) {
      const stats = computeCardStats(card);
      totalEffort += stats.effort;
      assignedCount += 1;
      slots.push({
        slotIndex: i,
        card,
        effort: stats.effort,
        toughness: stats.toughness,
        quickness: stats.quickness,
        style: stats.style,
        grade: stats.overallGrade,
      });
    } else {
      slots.push({
        slotIndex: i,
        card: null,
        effort: 0,
        toughness: 0,
        quickness: 0,
        style: 0,
        grade: null,
      });
    }
  }

  const fiveStarCount = state.cards.filter((c) => c.stars === 5).length;
  const projectedPayout = calculateWorkPayout(state.cards.length, fiveStarCount, totalEffort);

  return {
    slots,
    assignedCount,
    totalEffort,
    projectedPayout,
  };
}

export function assignJobBoardSlotTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  slotIndex: number,
  rawCardCode: string,
  now: number = Date.now()
): { state: GachaState; jobBoard: JobBoardSummary } {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= JOB_BOARD_SLOT_COUNT) {
    throw new EconomyError(400, `Worker slot must be between 1 and ${JOB_BOARD_SLOT_COUNT}.`);
  }
  const cleaned = rawCardCode.trim();
  if (!cleaned) {
    throw new EconomyError(400, "Provide a card code to assign.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const row = db
      .prepare(`SELECT code FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(cleaned, userId) as { code: string } | undefined;

    if (!row) {
      throw new EconomyError(404, `Card [${cleaned}] was not found in your collection.`);
    }
    if (isCardListedOnMarket(db, row.code)) {
      throw new EconomyError(
        400,
        `Card [${row.code}] is listed on the Marketplace and cannot work on your Job Board.`
      );
    }
    if (isCardInActiveAuction(db, row.code)) {
      throw new EconomyError(
        400,
        `Card [${row.code}] is currently in an active Card Auction and cannot work on your Job Board.`
      );
    }

    // Move card cleanly if already assigned to another slot
    db.prepare(`DELETE FROM job_board_slots WHERE user_id = ? AND card_code = ?`).run(
      userId,
      row.code
    );
    db.prepare(
      `INSERT INTO job_board_slots (user_id, slot_index, card_code, assigned_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, slot_index)
       DO UPDATE SET card_code = excluded.card_code, assigned_at = excluded.assigned_at`
    ).run(userId, slotIndex, row.code, now);
  });

  tx();
  return {
    state: getFullState(db, userId, now),
    jobBoard: getJobBoardSummary(db, userId, now),
  };
}

export function clearJobBoardSlotTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  slotIndex: number,
  now: number = Date.now()
): { state: GachaState; jobBoard: JobBoardSummary } {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= JOB_BOARD_SLOT_COUNT) {
    throw new EconomyError(400, `Worker slot must be between 1 and ${JOB_BOARD_SLOT_COUNT}.`);
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    db.prepare(`DELETE FROM job_board_slots WHERE user_id = ? AND slot_index = ?`).run(
      userId,
      slotIndex
    );
  });

  tx();
  return {
    state: getFullState(db, userId, now),
    jobBoard: getJobBoardSummary(db, userId, now),
  };
}

export function autoFillJobBoardTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): { state: GachaState; jobBoard: JobBoardSummary } {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const state = getFullState(db, userId, now);
    const eligible = state.cards
      .filter((c) => !c.isListedOnMarket)
      .map((card) => ({ card, effort: computeCardStats(card).effort }))
      .sort(
        (a, b) =>
          b.effort - a.effort ||
          b.card.stars - a.card.stars ||
          a.card.printNumber - b.card.printNumber
      )
      .slice(0, JOB_BOARD_SLOT_COUNT);

    db.prepare(`DELETE FROM job_board_slots WHERE user_id = ?`).run(userId);
    const insert = db.prepare(
      `INSERT INTO job_board_slots (user_id, slot_index, card_code, assigned_at)
       VALUES (?, ?, ?, ?)`
    );
    eligible.forEach((entry, idx) => {
      insert.run(userId, idx, entry.card.code, now);
    });
  });

  tx();
  return {
    state: getFullState(db, userId, now),
    jobBoard: getJobBoardSummary(db, userId, now),
  };
}

// ---------------------------------------------------------------------------
// 3. Player Trading & Gifting (k!give, k!trade)
// ---------------------------------------------------------------------------

export interface GiftResult {
  kind: "card" | "gold" | "tickets";
  senderId: string;
  recipientId: string;
  card?: OwnedCard;
  amount?: number;
}

export function giveGiftTx(
  db: KageraDatabase,
  senderId: string,
  recipientId: string,
  payload: { cardCode?: string; gold?: number; tickets?: number },
  now: number = Date.now()
): GiftResult {
  const cleanRecipient = recipientId.trim();
  if (!cleanRecipient) {
    throw new EconomyError(400, "Specify a valid recipient.");
  }
  if (cleanRecipient === senderId) {
    throw new EconomyError(400, "You cannot gift items or cards to yourself.");
  }

  const tx = db.transaction((): GiftResult => {
    ensureUserExists(db, senderId, now);
    ensureUserExists(db, cleanRecipient, now);

    if (payload.cardCode && payload.cardCode.trim().length > 0) {
      const lookup = getCardByCode(db, payload.cardCode.trim());
      if (!lookup || lookup.ownerId !== senderId) {
        throw new EconomyError(404, `Card [${payload.cardCode.trim()}] was not found in your collection.`);
      }
      transferCardOwnershipInternal(db, lookup.card.code, senderId, cleanRecipient);
      const ch = getCharacterById(lookup.card.characterId);
      recordTransferHistory(db, {
        kind: "gift_card",
        fromUserId: senderId,
        toUserId: cleanRecipient,
        summary: `Gifted ${ch.name} #${lookup.card.printNumber} [${lookup.card.code}]`,
        createdAt: now,
      });
      recordCardTransferLegacy(db, lookup.card.code, {
        eventType: "gift",
        fromUserId: senderId,
        toUserId: cleanRecipient,
        note: `Gifted ${ch.name} #${lookup.card.printNumber}`,
        now,
      });
      return {
        kind: "card",
        senderId,
        recipientId: cleanRecipient,
        card: lookup.card,
      };
    }

    if (typeof payload.gold === "number" && payload.gold > 0) {
      const amt = Math.floor(payload.gold);
      if (!Number.isFinite(amt) || amt <= 0 || amt > 10_000_000) {
        throw new EconomyError(400, "Gold gift amount must be a positive whole number.");
      }
      consumeItemQty(db, senderId, "gold", amt, "Gold");
      addItemQty(db, cleanRecipient, "gold", amt);
      recordTransferHistory(db, {
        kind: "gift_gold",
        fromUserId: senderId,
        toUserId: cleanRecipient,
        summary: `Gifted ${amt.toLocaleString()} Gold`,
        createdAt: now,
      });
      return { kind: "gold", senderId, recipientId: cleanRecipient, amount: amt };
    }

    if (typeof payload.tickets === "number" && payload.tickets > 0) {
      const amt = Math.floor(payload.tickets);
      if (!Number.isFinite(amt) || amt <= 0 || amt > 10_000) {
        throw new EconomyError(400, "Ticket gift amount must be a positive whole number.");
      }
      consumeItemQty(db, senderId, "tickets", amt, "Drop Tickets");
      addItemQty(db, cleanRecipient, "tickets", amt);
      recordTransferHistory(db, {
        kind: "gift_tickets",
        fromUserId: senderId,
        toUserId: cleanRecipient,
        summary: `Gifted ${amt.toLocaleString()} Drop Ticket${amt === 1 ? "" : "s"}`,
        createdAt: now,
      });
      return { kind: "tickets", senderId, recipientId: cleanRecipient, amount: amt };
    }

    throw new EconomyError(400, "Specify a card code, Gold amount (e.g. 200g), or Tickets (e.g. 2t).");
  });

  return tx();
}

export type TradeOfferedItems = Partial<Record<ItemSlug, number>>;

export interface TradeRecord {
  id: string;
  initiatorId: string;
  partnerId: string;
  initiatorCards: string[];
  partnerCards: string[];
  initiatorGold: number;
  partnerGold: number;
  initiatorTickets: number;
  partnerTickets: number;
  /** Additional stackable inventory items beyond gold & tickets (gems, ink, star dust, vials, scrolls, boosters) */
  initiatorItems: TradeOfferedItems;
  partnerItems: TradeOfferedItems;
  initiatorConfirmed: boolean;
  partnerConfirmed: boolean;
  channelId: string | null;
  messageId: string | null;
  status: "open" | "completed" | "cancelled";
  createdAt: number;
  updatedAt: number;
}

interface TradeRow {
  id: string;
  initiator_id: string;
  partner_id: string;
  initiator_cards_json: string;
  partner_cards_json: string;
  initiator_gold: number;
  partner_gold: number;
  initiator_tickets: number;
  partner_tickets: number;
  initiator_items_json?: string | null;
  partner_items_json?: string | null;
  initiator_confirmed: number;
  partner_confirmed: number;
  channel_id?: string | null;
  message_id?: string | null;
  status: "open" | "completed" | "cancelled";
  created_at: number;
  updated_at: number;
}

const VALID_ITEM_SLUG_SET = new Set<string>(ALL_ITEM_SLUGS);

function parseOfferedItemsJson(raw: string | null | undefined): TradeOfferedItems {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: TradeOfferedItems = {};
    for (const [slug, val] of Object.entries(parsed)) {
      if (
        VALID_ITEM_SLUG_SET.has(slug) &&
        slug !== "gold" &&
        slug !== "tickets" &&
        typeof val === "number" &&
        Number.isFinite(val) &&
        val > 0
      ) {
        out[slug as ItemSlug] = Math.floor(val);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function mapTradeRow(row: TradeRow): TradeRecord {
  const parseCodes = (raw: string): string[] => {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  };
  return {
    id: row.id,
    initiatorId: row.initiator_id,
    partnerId: row.partner_id,
    initiatorCards: parseCodes(row.initiator_cards_json),
    partnerCards: parseCodes(row.partner_cards_json),
    initiatorGold: row.initiator_gold,
    partnerGold: row.partner_gold,
    initiatorTickets: row.initiator_tickets,
    partnerTickets: row.partner_tickets,
    initiatorItems: parseOfferedItemsJson(row.initiator_items_json),
    partnerItems: parseOfferedItemsJson(row.partner_items_json),
    initiatorConfirmed: row.initiator_confirmed === 1,
    partnerConfirmed: row.partner_confirmed === 1,
    channelId: row.channel_id ?? null,
    messageId: row.message_id ?? null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getTradeById(db: KageraDatabase, tradeId: string): TradeRecord | null {
  const row = db
    .prepare(`SELECT * FROM trades WHERE id = ?`)
    .get(tradeId.trim()) as TradeRow | undefined;
  return row ? mapTradeRow(row) : null;
}

export function getOpenTradeForUser(db: KageraDatabase, userId: string): TradeRecord | null {
  const row = db
    .prepare(
      `SELECT * FROM trades
       WHERE status = 'open' AND (initiator_id = ? OR partner_id = ?)
       ORDER BY updated_at DESC LIMIT 1`
    )
    .get(userId, userId) as TradeRow | undefined;
  return row ? mapTradeRow(row) : null;
}

export function getOpenTradeForUserInChannel(
  db: KageraDatabase,
  userId: string,
  channelId: string
): TradeRecord | null {
  const cleanChannel = channelId.trim();
  if (!cleanChannel) return null;
  const row = db
    .prepare(
      `SELECT * FROM trades
       WHERE status = 'open'
         AND (initiator_id = ? OR partner_id = ?)
         AND (channel_id = ? OR channel_id IS NULL)
       ORDER BY updated_at DESC LIMIT 1`
    )
    .get(userId, userId, cleanChannel) as TradeRow | undefined;
  return row ? mapTradeRow(row) : null;
}

export function setTradeMessageRef(
  db: KageraDatabase,
  tradeId: string,
  channelId: string,
  messageId: string
): void {
  db.prepare(
    `UPDATE trades SET channel_id = ?, message_id = ? WHERE id = ?`
  ).run(channelId.trim(), messageId.trim(), tradeId.trim());
}

export function createTradeTx(
  db: KageraDatabase,
  initiatorId: string,
  partnerId: string,
  now: number = Date.now(),
  options: { channelId?: string | null; messageId?: string | null } = {}
): TradeRecord {
  const cleanPartner = partnerId.trim();
  if (!cleanPartner) {
    throw new EconomyError(400, "Mention a player to start a trade.");
  }
  if (cleanPartner === initiatorId) {
    throw new EconomyError(400, "You cannot trade with yourself.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, initiatorId, now);
    ensureUserExists(db, cleanPartner, now);

    const existingMine = getOpenTradeForUser(db, initiatorId);
    if (existingMine) {
      throw new EconomyError(
        409,
        `You already have an open trade (\`${existingMine.id}\`). Finish or cancel it first.`
      );
    }
    const existingPartner = getOpenTradeForUser(db, cleanPartner);
    if (existingPartner) {
      throw new EconomyError(
        409,
        `That player already has an open trade (\`${existingPartner.id}\`).`
      );
    }

    const id = `tr_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO trades (id, initiator_id, partner_id, channel_id, message_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      initiatorId,
      cleanPartner,
      options.channelId ?? null,
      options.messageId ?? null,
      now,
      now
    );

    return getTradeById(db, id)!;
  });

  return tx();
}

export interface TradeOfferUpdateInput {
  addCardCode?: string;
  addCardCodes?: readonly string[];
  removeCardCode?: string;
  removeCardCodes?: readonly string[];
  gold?: number;
  tickets?: number;
  /** Map of any ItemSlug (including gold, tickets, ink_essence, dust_1..5, vials, scrolls, boosters) to absolute desired quantity (0 removes) */
  items?: Partial<Record<ItemSlug, number>>;
}

export function updateTradeOfferTx(
  db: KageraDatabase,
  tradeId: string,
  actorId: string,
  update: TradeOfferUpdateInput,
  now: number = Date.now()
): TradeRecord {
  const tx = db.transaction(() => {
    const trade = getTradeById(db, tradeId);
    if (!trade) {
      throw new EconomyError(404, "Trade not found.");
    }
    if (trade.status !== "open") {
      throw new EconomyError(400, `Trade \`${trade.id}\` is already ${trade.status}.`);
    }
    const isInitiator = trade.initiatorId === actorId;
    const isPartner = trade.partnerId === actorId;
    if (!isInitiator && !isPartner) {
      throw new EconomyError(403, "Only participants in this trade can modify offers.");
    }

    const myCards = [...(isInitiator ? trade.initiatorCards : trade.partnerCards)];
    let myGold = isInitiator ? trade.initiatorGold : trade.partnerGold;
    let myTickets = isInitiator ? trade.initiatorTickets : trade.partnerTickets;
    const myItems: TradeOfferedItems = {
      ...(isInitiator ? trade.initiatorItems : trade.partnerItems),
    };

    const codesToAdd: string[] = [];
    if (update.addCardCode) codesToAdd.push(update.addCardCode);
    if (update.addCardCodes) codesToAdd.push(...update.addCardCodes);

    for (const rawCode of codesToAdd) {
      const cleaned = rawCode.trim();
      if (!cleaned) continue;
      const lookup = getCardByCode(db, cleaned);
      if (!lookup || lookup.ownerId !== actorId) {
        throw new EconomyError(404, `Card [${cleaned}] was not found in your collection.`);
      }
      if (lookup.card.isLocked) {
        throw new EconomyError(400, `Card [${lookup.card.code}] is locked. Unlock it before trading.`);
      }
      if (lookup.card.isListedOnMarket) {
        throw new EconomyError(
          400,
          `Card [${lookup.card.code}] is listed on the Marketplace. Cancel its listing before trading.`
        );
      }
      if (isCardInActiveAuction(db, lookup.card.code)) {
        throw new EconomyError(
          400,
          `Card [${lookup.card.code}] is escrowed in an active Card Auction and cannot be traded.`
        );
      }
      if (myCards.includes(lookup.card.code)) {
        throw new EconomyError(400, `Card [${lookup.card.code}] is already in your trade offer.`);
      }
      if (myCards.length >= 10) {
        throw new EconomyError(400, "You can offer up to 10 cards per trade.");
      }
      myCards.push(lookup.card.code);
    }

    const codesToRemove: string[] = [];
    if (update.removeCardCode) codesToRemove.push(update.removeCardCode);
    if (update.removeCardCodes) codesToRemove.push(...update.removeCardCodes);

    for (const rawCode of codesToRemove) {
      const target = rawCode.trim().toLowerCase();
      if (!target) continue;
      const idx = myCards.findIndex((c) => c.toLowerCase() === target);
      if (idx === -1) {
        throw new EconomyError(404, `Card [${rawCode.trim()}] is not in your offer.`);
      }
      myCards.splice(idx, 1);
    }

    // Merge explicit gold/tickets with generic items map
    const mergedItemUpdates: Partial<Record<ItemSlug, number>> = { ...(update.items ?? {}) };
    if (typeof update.gold === "number") {
      mergedItemUpdates.gold = update.gold;
    }
    if (typeof update.tickets === "number") {
      mergedItemUpdates.tickets = update.tickets;
    }

    for (const [rawSlug, rawQty] of Object.entries(mergedItemUpdates)) {
      if (typeof rawQty !== "number") continue;
      if (!VALID_ITEM_SLUG_SET.has(rawSlug)) {
        throw new EconomyError(400, `Unknown inventory item \`${rawSlug}\`.`);
      }
      const slug = rawSlug as ItemSlug;
      const meta = ITEM_CATALOG_MAP[slug];
      const maxCap = slug === "gold" ? 10_000_000 : 100_000;
      const amt = Math.floor(rawQty);
      if (!Number.isFinite(amt) || amt < 0 || amt > maxCap) {
        throw new EconomyError(400, `${meta.name} offer must be 0 or a positive whole number.`);
      }
      const owned = getItemQty(db, actorId, slug);
      if (amt > owned) {
        throw new EconomyError(
          400,
          `Insufficient ${meta.name}. Owned: ${owned.toLocaleString()}.`
        );
      }
      if (slug === "gold") {
        myGold = amt;
      } else if (slug === "tickets") {
        myTickets = amt;
      } else if (amt === 0) {
        delete myItems[slug];
      } else {
        myItems[slug] = amt;
      }
    }

    // Security safeguard: any edit resets BOTH confirmations to prevent bait-and-switch
    if (isInitiator) {
      db.prepare(
        `UPDATE trades
         SET initiator_cards_json = ?, initiator_gold = ?, initiator_tickets = ?, initiator_items_json = ?,
             initiator_confirmed = 0, partner_confirmed = 0, updated_at = ?
         WHERE id = ?`
      ).run(JSON.stringify(myCards), myGold, myTickets, JSON.stringify(myItems), now, trade.id);
    } else {
      db.prepare(
        `UPDATE trades
         SET partner_cards_json = ?, partner_gold = ?, partner_tickets = ?, partner_items_json = ?,
             initiator_confirmed = 0, partner_confirmed = 0, updated_at = ?
         WHERE id = ?`
      ).run(JSON.stringify(myCards), myGold, myTickets, JSON.stringify(myItems), now, trade.id);
    }

    return getTradeById(db, trade.id)!;
  });

  return tx();
}

export function confirmTradeTx(
  db: KageraDatabase,
  tradeId: string,
  actorId: string,
  now: number = Date.now()
): { trade: TradeRecord; completed: boolean } {
  const tx = db.transaction(() => {
    const trade = getTradeById(db, tradeId);
    if (!trade) {
      throw new EconomyError(404, "Trade not found.");
    }
    if (trade.status !== "open") {
      throw new EconomyError(400, `Trade \`${trade.id}\` is already ${trade.status}.`);
    }
    const isInitiator = trade.initiatorId === actorId;
    const isPartner = trade.partnerId === actorId;
    if (!isInitiator && !isPartner) {
      throw new EconomyError(403, "Only participants in this trade can confirm it.");
    }

    const nextInitiatorConfirmed = isInitiator ? true : trade.initiatorConfirmed;
    const nextPartnerConfirmed = isPartner ? true : trade.partnerConfirmed;

    const sumMap = (m: TradeOfferedItems) =>
      Object.values(m).reduce((acc, qty) => acc + (qty ?? 0), 0);

    const totalItems =
      trade.initiatorCards.length +
      trade.partnerCards.length +
      trade.initiatorGold +
      trade.partnerGold +
      trade.initiatorTickets +
      trade.partnerTickets +
      sumMap(trade.initiatorItems) +
      sumMap(trade.partnerItems);

    if (totalItems === 0) {
      throw new EconomyError(400, "Add at least one card or inventory item before confirming.");
    }

    if (!nextInitiatorConfirmed || !nextPartnerConfirmed) {
      db.prepare(
        `UPDATE trades
         SET initiator_confirmed = ?, partner_confirmed = ?, updated_at = ?
         WHERE id = ?`
      ).run(nextInitiatorConfirmed ? 1 : 0, nextPartnerConfirmed ? 1 : 0, now, trade.id);
      return { trade: getTradeById(db, trade.id)!, completed: false };
    }

    // Both confirmed — execute atomic swap inside this transaction
    if (trade.initiatorGold > 0) {
      consumeItemQty(db, trade.initiatorId, "gold", trade.initiatorGold, "Gold");
      addItemQty(db, trade.partnerId, "gold", trade.initiatorGold);
    }
    if (trade.partnerGold > 0) {
      consumeItemQty(db, trade.partnerId, "gold", trade.partnerGold, "Gold");
      addItemQty(db, trade.initiatorId, "gold", trade.partnerGold);
    }
    if (trade.initiatorTickets > 0) {
      consumeItemQty(db, trade.initiatorId, "tickets", trade.initiatorTickets, "Drop Tickets");
      addItemQty(db, trade.partnerId, "tickets", trade.initiatorTickets);
    }
    if (trade.partnerTickets > 0) {
      consumeItemQty(db, trade.partnerId, "tickets", trade.partnerTickets, "Drop Tickets");
      addItemQty(db, trade.initiatorId, "tickets", trade.partnerTickets);
    }

    for (const [slug, qty] of Object.entries(trade.initiatorItems) as [ItemSlug, number][]) {
      if (qty > 0) {
        consumeItemQty(db, trade.initiatorId, slug, qty, ITEM_CATALOG_MAP[slug].name);
        addItemQty(db, trade.partnerId, slug, qty);
      }
    }
    for (const [slug, qty] of Object.entries(trade.partnerItems) as [ItemSlug, number][]) {
      if (qty > 0) {
        consumeItemQty(db, trade.partnerId, slug, qty, ITEM_CATALOG_MAP[slug].name);
        addItemQty(db, trade.initiatorId, slug, qty);
      }
    }

    for (const code of trade.initiatorCards) {
      transferCardOwnershipInternal(db, code, trade.initiatorId, trade.partnerId, {
        allowActiveTradeTransfer: true,
      });
      recordCardTransferLegacy(db, code, {
        eventType: "trade",
        fromUserId: trade.initiatorId,
        toUserId: trade.partnerId,
        goldAmount: trade.partnerCards.length === 0 && trade.partnerGold > 0 ? trade.partnerGold : null,
        note:
          trade.partnerGold > 0
            ? `Traded in live deal (${trade.partnerGold.toLocaleString()}g involved)`
            : "Exchanged in live player trade",
        now,
      });
    }
    for (const code of trade.partnerCards) {
      transferCardOwnershipInternal(db, code, trade.partnerId, trade.initiatorId, {
        allowActiveTradeTransfer: true,
      });
      recordCardTransferLegacy(db, code, {
        eventType: "trade",
        fromUserId: trade.partnerId,
        toUserId: trade.initiatorId,
        goldAmount: trade.initiatorCards.length === 0 && trade.initiatorGold > 0 ? trade.initiatorGold : null,
        note:
          trade.initiatorGold > 0
            ? `Traded in live deal (${trade.initiatorGold.toLocaleString()}g involved)`
            : "Exchanged in live player trade",
        now,
      });
    }

    db.prepare(
      `UPDATE trades
       SET initiator_confirmed = 1, partner_confirmed = 1, status = 'completed', updated_at = ?
       WHERE id = ?`
    ).run(now, trade.id);

    const summarizeSide = (cards: string[], gold: number, tickets: number, items: TradeOfferedItems) => {
      const parts: string[] = [];
      if (cards.length > 0) parts.push(`${cards.length} card${cards.length === 1 ? "" : "s"}`);
      if (gold > 0) parts.push(`${gold.toLocaleString()}g`);
      if (tickets > 0) parts.push(`${tickets}t`);
      const itemCount = Object.values(items).reduce((s, q) => s + (q ?? 0), 0);
      if (itemCount > 0) parts.push(`${itemCount} item${itemCount === 1 ? "" : "s"}`);
      return parts.length > 0 ? parts.join(" + ") : "nothing";
    };
    const leftSide = summarizeSide(
      trade.initiatorCards,
      trade.initiatorGold,
      trade.initiatorTickets,
      trade.initiatorItems
    );
    const rightSide = summarizeSide(
      trade.partnerCards,
      trade.partnerGold,
      trade.partnerTickets,
      trade.partnerItems
    );
    recordTransferHistory(db, {
      id: `trd_${trade.id}`,
      kind: "trade",
      fromUserId: trade.initiatorId,
      toUserId: trade.partnerId,
      summary: `Traded (${leftSide}) ⇄ (${rightSide})`,
      createdAt: now,
    });

    return { trade: getTradeById(db, trade.id)!, completed: true };
  });

  return tx();
}

export function cancelTradeTx(
  db: KageraDatabase,
  tradeId: string,
  actorId: string,
  now: number = Date.now()
): TradeRecord {
  const tx = db.transaction(() => {
    const trade = getTradeById(db, tradeId);
    if (!trade) {
      throw new EconomyError(404, "Trade not found.");
    }
    if (trade.status !== "open") {
      throw new EconomyError(400, `Trade \`${trade.id}\` is already ${trade.status}.`);
    }
    if (trade.initiatorId !== actorId && trade.partnerId !== actorId) {
      throw new EconomyError(403, "Only participants in this trade can cancel it.");
    }
    db.prepare(`UPDATE trades SET status = 'cancelled', updated_at = ? WHERE id = ?`).run(
      now,
      trade.id
    );
    return getTradeById(db, trade.id)!;
  });
  return tx();
}

// ---------------------------------------------------------------------------
// 4. Dual-Currency Player Marketplace (kmarket, klist/ksell, kmbuy, kmcancel)
// ---------------------------------------------------------------------------

export type MarketCurrency = "gold" | "tickets";

export const MARKET_GOLD_TAX_RATE = 0.05; // 5% Gold burned on Gold sales
export const MARKET_TICKET_WHALE_THRESHOLD = 20; // 0 fee on 1-19t; 1 Ticket burned on >= 20t
export const MARKET_TICKET_WHALE_FEE = 1;
export const MARKET_MAX_ACTIVE_LISTINGS_PER_SELLER = 12;

export function computeMarketSaleFee(
  currency: MarketCurrency,
  price: number
): { fee: number; sellerNet: number } {
  const safe = Math.max(0, Math.floor(price));
  if (currency === "tickets") {
    const fee = safe >= MARKET_TICKET_WHALE_THRESHOLD ? MARKET_TICKET_WHALE_FEE : 0;
    return { fee, sellerNet: Math.max(0, safe - fee) };
  }
  const fee = safe >= 20 ? Math.floor(safe * MARKET_GOLD_TAX_RATE) : safe >= 10 ? 1 : 0;
  return { fee, sellerNet: Math.max(0, safe - fee) };
}

export function parseMarketPriceSpec(
  raw: string | number
): { currency: MarketCurrency; amount: number } | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return { currency: "gold", amount: Math.floor(raw) };
  }
  const clean = raw.trim().toLowerCase().replace(/,/g, "");
  if (!clean) return null;

  // Ticket formats: 15t, 15ticket, 15tickets
  const ticketMatch = /^(\d+)\s*(t|ticket|tickets)$/i.exec(clean);
  if (ticketMatch) {
    const amount = Number.parseInt(ticketMatch[1], 10);
    return Number.isFinite(amount) && amount > 0 ? { currency: "tickets", amount } : null;
  }

  // Shorthand k/m Gold: 2.5k, 10k, 1.2m (optional trailing g)
  const kmMatch = /^(\d+(?:\.\d+)?)\s*([km])g?$/i.exec(clean);
  if (kmMatch) {
    const base = Number.parseFloat(kmMatch[1]);
    const mult = kmMatch[2].toLowerCase() === "m" ? 1_000_000 : 1_000;
    const amount = Math.floor(base * mult);
    return Number.isFinite(amount) && amount > 0 ? { currency: "gold", amount } : null;
  }

  // Standard Gold: 2500, 2500g, 2500gold
  const goldMatch = /^(\d+)\s*(?:g|gold)?$/i.exec(clean);
  if (goldMatch) {
    const amount = Number.parseInt(goldMatch[1], 10);
    return Number.isFinite(amount) && amount > 0 ? { currency: "gold", amount } : null;
  }

  return null;
}

export interface MarketListingEntry {
  id: string;
  cardCode: string;
  sellerId: string;
  currency: MarketCurrency;
  priceGold: number;
  priceTickets: number;
  feeBurned: number;
  status: "active" | "sold" | "cancelled";
  buyerId: string | null;
  createdAt: number;
  resolvedAt: number | null;
  card: OwnedCard;
  effort: number;
}

export function getActiveMarketListings(
  db: KageraDatabase,
  options: { sellerId?: string; query?: string; limit?: number } = {}
): MarketListingEntry[] {
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  type RawMarketRow = {
    id: string;
    card_code: string;
    seller_id: string;
    currency: MarketCurrency;
    price_gold: number;
    price_tickets: number;
    fee_burned: number;
    status: "active" | "sold" | "cancelled";
    buyer_id: string | null;
    created_at: number;
    resolved_at: number | null;
  };
  const rows = options.sellerId
    ? (db
        .prepare(
          `SELECT id, card_code, seller_id, currency, price_gold, price_tickets, fee_burned, status, buyer_id, created_at, resolved_at
           FROM market_listings
           WHERE status = 'active' AND seller_id = ?
           ORDER BY created_at DESC LIMIT ?`
        )
        .all(options.sellerId, limit) as RawMarketRow[])
    : (db
        .prepare(
          `SELECT id, card_code, seller_id, currency, price_gold, price_tickets, fee_burned, status, buyer_id, created_at, resolved_at
           FROM market_listings
           WHERE status = 'active'
           ORDER BY created_at DESC LIMIT ?`
        )
        .all(limit) as RawMarketRow[]);

  const entries: MarketListingEntry[] = [];
  for (const row of rows) {
    const lookup = getCardByCode(db, row.card_code);
    if (!lookup) continue;
    const stats = computeCardStats(lookup.card);
    entries.push({
      id: row.id,
      cardCode: row.card_code,
      sellerId: row.seller_id,
      currency: row.currency === "tickets" ? "tickets" : "gold",
      priceGold: row.price_gold,
      priceTickets: row.price_tickets ?? 0,
      feeBurned: row.fee_burned ?? 0,
      status: row.status,
      buyerId: row.buyer_id,
      createdAt: row.created_at,
      resolvedAt: row.resolved_at,
      card: lookup.card,
      effort: stats.effort,
    });
  }

  return entries;
}

export function listCardOnMarketTx(
  db: KageraDatabase,
  sellerId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  priceOrSpec: number | { currency: MarketCurrency; amount: number },
  now: number = Date.now()
): { state: GachaState; listing: MarketListingEntry } {
  const cleaned = rawCardCode.trim();
  const currency: MarketCurrency =
    typeof priceOrSpec === "number" ? "gold" : priceOrSpec.currency;
  const safePrice = Math.floor(typeof priceOrSpec === "number" ? priceOrSpec : priceOrSpec.amount);

  if (!cleaned) {
    throw new EconomyError(400, "Specify a card code to list on the Marketplace.");
  }
  if (currency === "gold") {
    if (!Number.isFinite(safePrice) || safePrice < 10 || safePrice > 1_000_000) {
      throw new EconomyError(400, "Gold listing price must be between 10 and 1,000,000 Gold.");
    }
  } else {
    if (!Number.isFinite(safePrice) || safePrice < 1 || safePrice > 5_000) {
      throw new EconomyError(400, "Ticket listing price must be between 1 and 5,000 Tickets.");
    }
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, sellerId, now);
    const activeCountRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM market_listings WHERE seller_id = ? AND status = 'active'`)
      .get(sellerId) as { cnt?: number } | undefined;
    if ((activeCountRow?.cnt ?? 0) >= MARKET_MAX_ACTIVE_LISTINGS_PER_SELLER) {
      throw new EconomyError(
        400,
        `You already have ${MARKET_MAX_ACTIVE_LISTINGS_PER_SELLER} active Marketplace listings. Cancel or sell one before listing another.`
      );
    }

    const lookup = getCardByCode(db, cleaned);
    if (!lookup || lookup.ownerId !== sellerId) {
      throw new EconomyError(404, `Card [${cleaned}] was not found in your collection.`);
    }
    if (lookup.card.isLocked) {
      throw new EconomyError(400, `Card [${lookup.card.code}] is locked. Unlock it before selling.`);
    }
    if (isCardListedOnMarket(db, lookup.card.code)) {
      throw new EconomyError(409, `Card [${lookup.card.code}] is already listed on the Marketplace.`);
    }
    if (isCardInOpenTrade(db, lookup.card.code)) {
      throw new EconomyError(
        400,
        `Card [${lookup.card.code}] is currently offered in an open trade. Remove it from the trade before selling.`
      );
    }
    if (isCardInActiveAuction(db, lookup.card.code)) {
      throw new EconomyError(
        409,
        `Card [${lookup.card.code}] is currently in an active Card Auction. Wait for it to end or cancel it first.`
      );
    }
    if (isCardInActiveGiveaway(db, lookup.card.code)) {
      throw new EconomyError(
        409,
        `Card [${lookup.card.code}] is currently in an active Giveaway. Cancel or wait for the giveaway to end first.`
      );
    }

    // Pull card off job board while listed
    db.prepare(`DELETE FROM job_board_slots WHERE card_code = ?`).run(lookup.card.code);

    const id = `mk_${crypto.randomBytes(4).toString("hex")}`;
    const priceGold = currency === "gold" ? safePrice : 0;
    const priceTickets = currency === "tickets" ? safePrice : 0;
    db.prepare(
      `INSERT INTO market_listings (id, card_code, seller_id, currency, price_gold, price_tickets, fee_burned, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'active', ?)`
    ).run(id, lookup.card.code, sellerId, currency, priceGold, priceTickets, now);

    return id;
  });

  const listingId = tx();
  const listing = getActiveMarketListings(db, { sellerId, limit: 50 }).find((l) => l.id === listingId)!;
  return { state: getFullState(db, sellerId, now), listing };
}

export function buyMarketListingTx(
  db: KageraDatabase,
  buyerId: string = DEFAULT_PLAYER_ID,
  listingIdOrCode: string,
  now: number = Date.now()
): { state: GachaState; listing: MarketListingEntry; feeBurned: number; sellerNet: number } {
  const key = listingIdOrCode.trim();
  if (!key) {
    throw new EconomyError(400, "Specify a listing ID or card code to buy.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, buyerId, now);
    const row = db
      .prepare(
        `SELECT id, card_code, seller_id, currency, price_gold, price_tickets, status, created_at
         FROM market_listings
         WHERE status = 'active' AND (LOWER(id) = LOWER(?) OR LOWER(card_code) = LOWER(?))
         LIMIT 1`
      )
      .get(key, key) as
      | {
          id: string;
          card_code: string;
          seller_id: string;
          currency: MarketCurrency;
          price_gold: number;
          price_tickets: number;
          status: "active";
          created_at: number;
        }
      | undefined;

    if (!row) {
      throw new EconomyError(404, `Active marketplace listing \`${key}\` was not found.`);
    }
    if (row.seller_id === buyerId) {
      throw new EconomyError(400, "You cannot buy your own listing. Cancel it instead.");
    }

    ensureUserExists(db, row.seller_id, now);
    const currency: MarketCurrency = row.currency === "tickets" ? "tickets" : "gold";
    const price = currency === "tickets" ? row.price_tickets : row.price_gold;
    const { fee, sellerNet } = computeMarketSaleFee(currency, price);

    if (currency === "tickets") {
      consumeItemQty(db, buyerId, "tickets", price, "Drop Tickets");
      if (sellerNet > 0) addItemQty(db, row.seller_id, "tickets", sellerNet);
    } else {
      consumeItemQty(db, buyerId, "gold", price, "Gold");
      if (sellerNet > 0) addItemQty(db, row.seller_id, "gold", sellerNet);
    }

    transferCardOwnershipInternal(db, row.card_code, row.seller_id, buyerId, {
      allowListedMarketTransfer: true,
    });

    db.prepare(
      `UPDATE market_listings
       SET status = 'sold', buyer_id = ?, fee_burned = ?, resolved_at = ?
       WHERE id = ? AND status = 'active'`
    ).run(buyerId, fee, now, row.id);

    const lookup = getCardByCode(db, row.card_code)!;
    const ch = getCharacterById(lookup.card.characterId);
    const priceText =
      currency === "tickets"
        ? `${price.toLocaleString()} Ticket${price === 1 ? "" : "s"}`
        : `${price.toLocaleString()} Gold`;

    if (currency === "gold" && price >= 1) {
      recordCardSaleHistory(db, {
        id: `mkt_${row.id}`,
        source: "market",
        cardCode: lookup.card.code,
        characterId: lookup.card.characterId,
        printNumber: lookup.card.printNumber,
        stars: lookup.card.stars,
        priceGold: price,
        sellerId: row.seller_id,
        buyerId,
        soldAt: now,
      });
    }
    recordTransferHistory(db, {
      id: `tx_mkt_${row.id}`,
      kind: "market",
      fromUserId: row.seller_id,
      toUserId: buyerId,
      summary: `Market: ${ch.name} #${lookup.card.printNumber} [${lookup.card.code}] for ${priceText}`,
      createdAt: now,
    });
    recordCardTransferLegacy(db, lookup.card.code, {
      eventType: "market",
      fromUserId: row.seller_id,
      toUserId: buyerId,
      goldAmount: currency === "gold" ? price : 0,
      note: `Sold on Marketplace for ${priceText}`,
      now,
    });
    const stats = computeCardStats(lookup.card);
    awardSeasonPassXpTx(db, buyerId, SEASON_XP_SOURCES.market, now);
    awardSeasonPassXpTx(db, row.seller_id, SEASON_XP_SOURCES.market, now);
    return {
      listing: {
        id: row.id,
        cardCode: row.card_code,
        sellerId: row.seller_id,
        currency,
        priceGold: row.price_gold,
        priceTickets: row.price_tickets,
        feeBurned: fee,
        status: "sold" as const,
        buyerId,
        createdAt: row.created_at,
        resolvedAt: now,
        card: lookup.card,
        effort: stats.effort,
      },
      feeBurned: fee,
      sellerNet,
    };
  });

  const result = tx();
  return { state: getFullState(db, buyerId, now), ...result };
}

export function cancelMarketListingTx(
  db: KageraDatabase,
  sellerId: string = DEFAULT_PLAYER_ID,
  listingIdOrCode: string,
  now: number = Date.now()
): { state: GachaState; cancelledId: string; cardCode: string } {
  const key = listingIdOrCode.trim();
  if (!key) {
    throw new EconomyError(400, "Specify a listing ID or card code to cancel.");
  }

  const tx = db.transaction(() => {
    const row = db
      .prepare(
        `SELECT id, card_code, seller_id
         FROM market_listings
         WHERE status = 'active' AND (LOWER(id) = LOWER(?) OR LOWER(card_code) = LOWER(?))
         LIMIT 1`
      )
      .get(key, key) as { id: string; card_code: string; seller_id: string } | undefined;

    if (!row) {
      throw new EconomyError(404, `Active listing \`${key}\` was not found.`);
    }
    if (row.seller_id !== sellerId) {
      throw new EconomyError(403, "Only the seller can cancel this marketplace listing.");
    }

    db.prepare(
      `UPDATE market_listings SET status = 'cancelled', resolved_at = ? WHERE id = ?`
    ).run(now, row.id);

    return { cancelledId: row.id, cardCode: row.card_code };
  });

  const result = tx();
  return { state: getFullState(db, sellerId, now), ...result };
}

// ---------------------------------------------------------------------------
// 5. Leaderboards & Server Ranks (k!lb / k!top)
// ---------------------------------------------------------------------------

export type LeaderboardCategory = "effort" | "mints" | "gold" | "streak" | "cards";

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  primaryValue: number;
  secondaryValue: number;
  summaryText: string;
}

export function getLeaderboard(
  db: KageraDatabase,
  category: LeaderboardCategory = "effort",
  options: { limit?: number; now?: number } = {}
): LeaderboardEntry[] {
  const limit = Math.min(25, Math.max(1, options.limit ?? 10));
  const now = options.now ?? Date.now();

  const users = db
    .prepare(
      `SELECT user_id, daily_streak, best_daily_streak, last_daily_at FROM users`
    )
    .all() as {
    user_id: string;
    daily_streak: number;
    best_daily_streak: number;
    last_daily_at: number | null;
  }[];

  const entries: Omit<LeaderboardEntry, "rank">[] = [];

  for (const user of users) {
    const state = getFullState(db, user.user_id, now);
    if (category === "gold") {
      const gold = state.inventory.gold;
      const tickets = state.inventory.tickets;
      if (gold <= 0 && state.cards.length === 0) continue;
      entries.push({
        userId: user.user_id,
        primaryValue: gold,
        secondaryValue: tickets,
        summaryText: `${gold.toLocaleString()} Gold · ${tickets} Tickets`,
      });
    } else if (category === "mints") {
      const naturalMints = state.cards.filter((c) => c.stars === 5 && c.isNaturalMint).length;
      const totalFiveStars = state.cards.filter((c) => c.stars === 5).length;
      if (totalFiveStars === 0 && state.cards.length === 0) continue;
      entries.push({
        userId: user.user_id,
        primaryValue: naturalMints,
        secondaryValue: totalFiveStars,
        summaryText: `${naturalMints} Natural 5★ · ${totalFiveStars} Total 5★`,
      });
    } else if (category === "streak") {
      const activeStreak = computeEffectiveDailyStreak(
        user.daily_streak,
        user.last_daily_at,
        now
      );
      const bestStreak = Math.max(user.best_daily_streak, activeStreak);
      if (bestStreak === 0 && activeStreak === 0) continue;
      entries.push({
        userId: user.user_id,
        primaryValue: bestStreak,
        secondaryValue: activeStreak,
        summaryText: `Best ${bestStreak}d · Active ${activeStreak}d`,
      });
    } else if (category === "cards") {
      const totalCards = state.cards.length;
      const lowPrints = state.cards.filter((c) => c.printNumber <= 9).length;
      if (totalCards === 0) continue;
      entries.push({
        userId: user.user_id,
        primaryValue: totalCards,
        secondaryValue: lowPrints,
        summaryText: `${totalCards} Cards · ${lowPrints} Low-Print`,
      });
    } else {
      // effort
      let totalEffort = 0;
      for (const card of state.cards) {
        totalEffort += computeCardStats(card).effort;
      }
      if (totalEffort === 0 && state.cards.length === 0) continue;
      entries.push({
        userId: user.user_id,
        primaryValue: totalEffort,
        secondaryValue: state.cards.length,
        summaryText: `${totalEffort.toLocaleString()} Total Effort · ${state.cards.length} Cards`,
      });
    }
  }

  return entries
    .sort(
      (a, b) =>
        b.primaryValue - a.primaryValue ||
        b.secondaryValue - a.secondaryValue ||
        a.userId.localeCompare(b.userId)
    )
    .slice(0, limit)
    .map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
    }));
}

// ---------------------------------------------------------------------------
// 6. Pending Multi-Burn Batches (Discord k!mb / k!burn dupes confirmation)
// ---------------------------------------------------------------------------

export interface PendingBurnRecord {
  id: string;
  ownerId: string;
  codes: string[];
  mode: "multi" | "dupes";
  createdAt: number;
}

export function createPendingBurnTx(
  db: KageraDatabase,
  ownerId: string,
  codes: readonly string[],
  mode: "multi" | "dupes" = "multi",
  now: number = Date.now()
): PendingBurnRecord {
  const uniqueCodes = Array.from(new Set(codes.map((c) => c.trim()).filter(Boolean)));
  if (uniqueCodes.length === 0) {
    throw new EconomyError(400, "No eligible cards selected for burning.");
  }

  const id = `mb_${crypto.randomBytes(5).toString("hex")}`;
  const tx = db.transaction(() => {
    ensureUserExists(db, ownerId, now);
    // Clean stale pending burns older than 24h
    db.prepare(`DELETE FROM pending_burns WHERE created_at < ?`).run(now - 24 * 60 * 60 * 1000);
    db.prepare(
      `INSERT INTO pending_burns (id, owner_id, codes_json, mode, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, ownerId, JSON.stringify(uniqueCodes), mode, now);
  });
  tx();

  return { id, ownerId, codes: uniqueCodes, mode, createdAt: now };
}

export function getPendingBurn(db: KageraDatabase, burnId: string): PendingBurnRecord | null {
  const row = db
    .prepare(`SELECT id, owner_id, codes_json, mode, created_at FROM pending_burns WHERE id = ?`)
    .get(burnId.trim()) as
    | { id: string; owner_id: string; codes_json: string; mode: string; created_at: number }
    | undefined;
  if (!row) return null;
  let codes: string[] = [];
  try {
    const parsed = JSON.parse(row.codes_json);
    if (Array.isArray(parsed)) {
      codes = parsed.filter((c): c is string => typeof c === "string");
    }
  } catch {
    codes = [];
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    codes,
    mode: row.mode === "dupes" ? "dupes" : "multi",
    createdAt: row.created_at,
  };
}

export function deletePendingBurn(db: KageraDatabase, burnId: string): void {
  db.prepare(`DELETE FROM pending_burns WHERE id = ?`).run(burnId.trim());
}

// ---------------------------------------------------------------------------
// 6. Card Cosmetic Swap / Transfer (`kswap <fromCode> <toCode>`)
// ---------------------------------------------------------------------------

export interface CardCosmeticSwapResult {
  fromCard: OwnedCard;
  toCard: OwnedCard;
  swappedFrame: boolean;
  swappedMorph: boolean;
  swappedAura: boolean;
}

/**
 * Atomically transfers/swaps Frame, Morph, and Glow/Aura between two owned, unlocked,
 * un-escrowed cards for 1× Swap Orb. Zero cosmetics are ever lost or overwritten.
 */
export function swapCardCosmeticsTx(
  db: KageraDatabase,
  userId: string,
  rawFromCode: string,
  rawToCode: string,
  now: number = Date.now()
): CardCosmeticSwapResult {
  const fromClean = rawFromCode.trim();
  const toClean = rawToCode.trim();
  if (!fromClean || !toClean) {
    throw new EconomyError(400, "Specify both card codes: `kswap <fromCode> <toCode>`.");
  }
  if (fromClean.toLowerCase() === toClean.toLowerCase()) {
    throw new EconomyError(400, "Choose two different cards to swap cosmetics between.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const fromRow = assertCardTransferable(db, fromClean, userId);
    const toRow = assertCardTransferable(db, toClean, userId);

    const fromMeta = db
      .prepare(`SELECT morph_preset_id FROM cards WHERE code = ?`)
      .get(fromRow.code) as { morph_preset_id: string };
    const toMeta = db
      .prepare(`SELECT morph_preset_id FROM cards WHERE code = ?`)
      .get(toRow.code) as { morph_preset_id: string };

    const swappedFrame = Boolean(fromRow.frame_instance_id || toRow.frame_instance_id);
    const swappedMorph =
      fromMeta.morph_preset_id !== toMeta.morph_preset_id &&
      (fromMeta.morph_preset_id !== "default_silver" || toMeta.morph_preset_id !== "default_silver");
    const swappedAura = Boolean(fromRow.aura_instance_id || toRow.aura_instance_id);

    if (!swappedFrame && !swappedMorph && !swappedAura) {
      throw new EconomyError(
        400,
        `Neither \`[${fromRow.code}]\` nor \`[${toRow.code}]\` has a custom Frame, Morph, or Glow to swap.`
      );
    }

    consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");

    // Clear UNIQUE cosmetic FK columns on both rows first so 2-way swap never violates UNIQUE constraint
    db.prepare(
      `UPDATE cards SET frame_instance_id = NULL, aura_instance_id = NULL WHERE code IN (?, ?)`
    ).run(fromRow.code, toRow.code);

    db.prepare(
      `UPDATE cards
       SET frame_instance_id = ?, morph_preset_id = ?, aura_instance_id = ?
       WHERE code = ?`
    ).run(toRow.frame_instance_id, toMeta.morph_preset_id, toRow.aura_instance_id, fromRow.code);

    db.prepare(
      `UPDATE cards
       SET frame_instance_id = ?, morph_preset_id = ?, aura_instance_id = ?
       WHERE code = ?`
    ).run(fromRow.frame_instance_id, fromMeta.morph_preset_id, fromRow.aura_instance_id, toRow.code);

    const nextFrom = getCardByCode(db, fromRow.code)!.card;
    const nextTo = getCardByCode(db, toRow.code)!.card;
    return {
      fromCard: nextFrom,
      toCard: nextTo,
      swappedFrame,
      swappedMorph,
      swappedAura,
    };
  });

  return tx();
}

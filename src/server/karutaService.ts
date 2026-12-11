import crypto from "node:crypto";
import { getCharacterById } from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
import { OG_CODE_THRESHOLD, generateUniqueCardCode } from "../web/engine/codes";
import {
  BOND_REQUIRED_AFFECTION,
  DATE_COOLDOWN_MS,
  type DateBoardState,
  type DateDirection,
  applyDateMove,
  generateDateBoard,
} from "../web/engine/dateEngine";
import { type DyeInstance, type DyeTier, rollRandomDye } from "../web/engine/dyeUtils";
import {
  CARD_ALIAS_INK_COST,
  CLAN_CREATE_GOLD_COST,
  CLAN_MAX_PERK_LEVEL,
  CLAN_PERK_BASE_COST,
  GRAB_COOLDOWN_MS,
  formatCountdown,
} from "../web/engine/economy";
import {
  type ActiveDropSlot,
  type AlbumSummary,
  DEFAULT_COSMETICS,
  type GachaState,
  type OwnedCard,
  type StarTier,
  rollStarQuality,
} from "../web/engine/gacha";
import { DEFAULT_ART_FINISH } from "../web/engine/painterlyPost";
import type { KageraDatabase } from "./db";
import {
  DEFAULT_PLAYER_ID,
  type DropWishlistMatch,
  EconomyError,
  addItemQty,
  allocateNextPrintNumber,
  consumeItemQty,
  ensureUserExists,
  getCardByCode,
  getFullState,
  getGlobalDropsIssued,
  getItemQty,
  getUsedCardCodes,
  getWishlistMatchesForDropSlots,
  pickWeightedDistinctCharacters,
  setGlobalDropsIssued,
} from "./economyService";
import { transferCardOwnershipInternal } from "./socialService";

// ---------------------------------------------------------------------------
// 1. ALBUMS (ka / kalbum)
// ---------------------------------------------------------------------------

export const ALBUM_SLOT_COUNT = 8;
export const MAX_ALBUMS_PER_USER = 10;
export const VALID_ALBUM_THEMES = new Set(["obsidian", "crimson", "gold", "jade", "cobalt"]);

export function validateAlbumName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (cleaned.length < 1 || cleaned.length > 32) {
    throw new EconomyError(400, "Album name must be between 1 and 32 characters.");
  }
  return cleaned;
}

function findUserAlbumRow(
  db: KageraDatabase,
  userId: string,
  albumIdOrName: string
): { id: string; owner_id: string; name: string; theme: string; created_at: number; updated_at: number } {
  const q = albumIdOrName.trim();
  if (!q) {
    throw new EconomyError(400, "Provide an album ID or name.");
  }
  const byId = db
    .prepare(
      `SELECT id, owner_id, name, theme, created_at, updated_at
       FROM albums WHERE id = ? AND owner_id = ?`
    )
    .get(q, userId) as
    | { id: string; owner_id: string; name: string; theme: string; created_at: number; updated_at: number }
    | undefined;
  if (byId) return byId;

  const byName = db
    .prepare(
      `SELECT id, owner_id, name, theme, created_at, updated_at
       FROM albums WHERE LOWER(name) = LOWER(?) AND owner_id = ?`
    )
    .get(q, userId) as
    | { id: string; owner_id: string; name: string; theme: string; created_at: number; updated_at: number }
    | undefined;
  if (byName) return byName;

  throw new EconomyError(404, `Album "${q}" was not found.`);
}

export function createAlbumTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawName: string,
  rawTheme: string = "obsidian",
  now: number = Date.now()
): { state: GachaState; album: AlbumSummary } {
  const name = validateAlbumName(rawName);
  const theme = VALID_ALBUM_THEMES.has(rawTheme.trim().toLowerCase())
    ? rawTheme.trim().toLowerCase()
    : "obsidian";

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM albums WHERE owner_id = ?`)
      .get(userId) as { cnt: number };
    if (countRow.cnt >= MAX_ALBUMS_PER_USER) {
      throw new EconomyError(400, `You can own at most ${MAX_ALBUMS_PER_USER} albums.`);
    }

    const dup = db
      .prepare(`SELECT 1 FROM albums WHERE owner_id = ? AND LOWER(name) = LOWER(?)`)
      .get(userId, name);
    if (dup) {
      throw new EconomyError(409, `You already have an album named "${name}".`);
    }

    const id = `alb_${crypto.randomBytes(6).toString("hex")}`;
    db.prepare(
      `INSERT INTO albums (id, owner_id, name, theme, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, userId, name, theme, now, now);
    return id;
  });

  const albumId = tx();
  const state = getFullState(db, userId, now);
  const album = (state.albums ?? []).find((a) => a.id === albumId)!;
  return { state, album };
}

export function setAlbumSlotTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  albumIdOrName: string,
  slotIndex: number,
  rawCardCode: string,
  now: number = Date.now()
): { state: GachaState; album: AlbumSummary } {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= ALBUM_SLOT_COUNT) {
    throw new EconomyError(400, `Album slot must be between 1 and ${ALBUM_SLOT_COUNT}.`);
  }
  const codeInput = rawCardCode.trim();
  if (!codeInput) {
    throw new EconomyError(400, "Provide a card code to place in the album.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const album = findUserAlbumRow(db, userId, albumIdOrName);
    const cardRow = db
      .prepare(`SELECT code FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(codeInput, userId) as { code: string } | undefined;
    if (!cardRow) {
      throw new EconomyError(404, `Card [${codeInput}] was not found in your collection.`);
    }

    // Remove card from any other slot in the same album before placing it here
    db.prepare(`DELETE FROM album_slots WHERE album_id = ? AND card_code = ?`).run(
      album.id,
      cardRow.code
    );
    db.prepare(
      `INSERT INTO album_slots (album_id, slot_index, card_code)
       VALUES (?, ?, ?)
       ON CONFLICT(album_id, slot_index) DO UPDATE SET card_code = excluded.card_code`
    ).run(album.id, slotIndex, cardRow.code);
    db.prepare(`UPDATE albums SET updated_at = ? WHERE id = ?`).run(now, album.id);
    return album.id;
  });

  const albumId = tx();
  const state = getFullState(db, userId, now);
  const album = (state.albums ?? []).find((a) => a.id === albumId)!;
  return { state, album };
}

export function clearAlbumSlotTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  albumIdOrName: string,
  slotIndex: number,
  now: number = Date.now()
): { state: GachaState; album: AlbumSummary } {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= ALBUM_SLOT_COUNT) {
    throw new EconomyError(400, `Album slot must be between 1 and ${ALBUM_SLOT_COUNT}.`);
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const album = findUserAlbumRow(db, userId, albumIdOrName);
    db.prepare(`DELETE FROM album_slots WHERE album_id = ? AND slot_index = ?`).run(
      album.id,
      slotIndex
    );
    db.prepare(`UPDATE albums SET updated_at = ? WHERE id = ?`).run(now, album.id);
    return album.id;
  });

  const albumId = tx();
  const state = getFullState(db, userId, now);
  const album = (state.albums ?? []).find((a) => a.id === albumId)!;
  return { state, album };
}

export function deleteAlbumTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  albumIdOrName: string,
  now: number = Date.now()
): { state: GachaState; deletedName: string } {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const album = findUserAlbumRow(db, userId, albumIdOrName);
    db.prepare(`DELETE FROM albums WHERE id = ? AND owner_id = ?`).run(album.id, userId);
    return album.name;
  });

  const deletedName = tx();
  return { state: getFullState(db, userId, now), deletedName };
}

export function getAlbumCardsForRender(
  db: KageraDatabase,
  userId: string,
  albumIdOrName: string
): { album: AlbumSummary; cards: (OwnedCard | null)[] } {
  const albumRow = findUserAlbumRow(db, userId, albumIdOrName);
  const state = getFullState(db, userId);
  const album = (state.albums ?? []).find((a) => a.id === albumRow.id)!;
  const cardByCode = new Map(state.cards.map((c) => [c.code, c]));
  const cards = album.slots.map((code) => (code ? cardByCode.get(code) ?? null : null));
  return { album, cards };
}

// ---------------------------------------------------------------------------
// 2. RANDOM DYES & MYSTIC DYES (kdye / kdyes / krolldye)
// ---------------------------------------------------------------------------

export function rollDyeBottleTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  tier: DyeTier = "standard",
  options: { now?: number; randomFn?: () => number } = {}
): { state: GachaState; dye: DyeInstance } {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const slug = tier === "mystic" ? "mystic_dye_bottle" : "dye_bottle";
  const label = tier === "mystic" ? "Mystic Dye Bottle" : "Random Dye Bottle";

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    consumeItemQty(db, userId, slug, 1, label);

    const rolled = rollRandomDye(tier, randomFn);
    const id = `dye_${crypto.randomBytes(5).toString("hex")}`;
    db.prepare(
      `INSERT INTO dye_instances (id, owner_id, hex_color, secondary_hex, tier, name, rarity_label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      userId,
      rolled.hexColor,
      rolled.secondaryHex,
      rolled.tier,
      rolled.name,
      rolled.rarityLabel,
      now
    );

    return id;
  });

  const dyeId = tx();
  const state = getFullState(db, userId, now);
  const dye = (state.dyes ?? []).find((d) => d.id === dyeId)!;
  return { state, dye };
}

export function equipDyeOnCardTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  rawDyeId: string,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard; dye: DyeInstance } {
  const cardCode = rawCardCode.trim();
  const dyeId = rawDyeId.trim();

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const card = db
      .prepare(`SELECT code, dye_instance_id FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(cardCode, userId) as { code: string; dye_instance_id: string | null } | undefined;
    if (!card) {
      throw new EconomyError(404, `Card [${cardCode}] was not found in your collection.`);
    }

    const dye = db
      .prepare(
        `SELECT di.id, c.code AS equipped_code
         FROM dye_instances di
         LEFT JOIN cards c ON c.dye_instance_id = di.id
         WHERE LOWER(di.id) = LOWER(?) AND di.owner_id = ?`
      )
      .get(dyeId, userId) as { id: string; equipped_code: string | null } | undefined;
    if (!dye) {
      throw new EconomyError(404, `Dye [${dyeId}] was not found in your dye collection.`);
    }
    if (dye.equipped_code === card.code) {
      throw new EconomyError(400, "That dye is already applied to this card.");
    }
    if (dye.equipped_code !== null) {
      throw new EconomyError(
        409,
        `Dye [${dye.id}] is currently equipped on card [${dye.equipped_code}]. Unbind it first with a Swap Orb.`
      );
    }

    if (card.dye_instance_id !== null) {
      consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");
    }

    db.prepare(`UPDATE cards SET dye_instance_id = ? WHERE code = ? AND owner_id = ?`).run(
      dye.id,
      card.code,
      userId
    );
    return { code: card.code, dyeId: dye.id };
  });

  const res = tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === res.code)!;
  const dye = (state.dyes ?? []).find((d) => d.id === res.dyeId)!;
  return { state, card, dye };
}

export function removeDyeFromCardTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard } {
  const cardCode = rawCardCode.trim();
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const card = db
      .prepare(`SELECT code, dye_instance_id FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(cardCode, userId) as { code: string; dye_instance_id: string | null } | undefined;
    if (!card) {
      throw new EconomyError(404, `Card [${cardCode}] was not found in your collection.`);
    }
    if (!card.dye_instance_id) {
      throw new EconomyError(400, `Card [${card.code}] does not have an equipped dye.`);
    }
    consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");
    db.prepare(`UPDATE cards SET dye_instance_id = NULL WHERE code = ? AND owner_id = ?`).run(
      card.code,
      userId
    );
    return card.code;
  });

  const code = tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === code)!;
  return { state, card };
}

// ---------------------------------------------------------------------------
// 3. CARD ALIASES (kalias)
// ---------------------------------------------------------------------------

export function validateCardAlias(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned || cleaned.toLowerCase() === "clear" || cleaned.toLowerCase() === "none") {
    return null;
  }
  if (cleaned.length > 24) {
    throw new EconomyError(400, "Card alias must be 24 characters or fewer.");
  }
  if (/[\r\n\t\x00-\x1f]/.test(cleaned)) {
    throw new EconomyError(400, "Card alias contains invalid control characters.");
  }
  return cleaned;
}

export function setCardAliasTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  rawAlias: string | null | undefined,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard; alias: string | null; inkSpent: number } {
  const cardCode = rawCardCode.trim();
  const alias = validateCardAlias(rawAlias);

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const card = db
      .prepare(`SELECT code, alias FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(cardCode, userId) as { code: string; alias: string | null } | undefined;
    if (!card) {
      throw new EconomyError(404, `Card [${cardCode}] was not found in your collection.`);
    }
    if (card.alias === alias) {
      throw new EconomyError(400, alias ? "This card already has that alias." : "This card has no alias to clear.");
    }

    let inkSpent = 0;
    if (alias !== null) {
      consumeItemQty(db, userId, "ink_essence", CARD_ALIAS_INK_COST, "Ink / Essence");
      inkSpent = CARD_ALIAS_INK_COST;
    }

    db.prepare(`UPDATE cards SET alias = ? WHERE code = ? AND owner_id = ?`).run(
      alias,
      card.code,
      userId
    );
    return { code: card.code, inkSpent };
  });

  const res = tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === res.code)!;
  return { state, card, alias, inkSpent: res.inkSpent };
}

// ---------------------------------------------------------------------------
// 4. BLACK MARKET AUCTIONS (kbm / kblackmarket) — 100% REAL CARDS & REAL BIDS
// ---------------------------------------------------------------------------

export type BlackMarketCurrency = "gold" | "tickets";

export interface BlackMarketAuctionView {
  id: string;
  cardCode: string;
  characterId: string;
  printNumber: number;
  stars: StarTier;
  isNaturalMint: boolean;
  source: "burned" | "player";
  sellerId: string | null;
  currency: BlackMarketCurrency;
  startingBid: number;
  currentBid: number;
  highestBidderId: string | null;
  bidCount: number;
  endsAt: number;
  status: "active" | "settled" | "expired";
  createdAt: number;
}

export interface BlackMarketOverview {
  activeAuctions: BlackMarketAuctionView[];
  recentSettled: BlackMarketAuctionView[];
  burnedArchiveCount: number;
  serverNow: number;
}

export function settleExpiredBlackMarketAuctionsTx(
  db: KageraDatabase,
  now: number = Date.now()
): { settledIds: string[]; expiredIds: string[] } {
  const tx = db.transaction(() => {
    const due = db
      .prepare(
        `SELECT id, card_code, character_id, print_number, stars, is_natural_mint, source, seller_id, currency, starting_bid, current_bid, highest_bidder_id, ends_at
         FROM black_market_auctions
         WHERE status = 'active' AND ends_at <= ?
         ORDER BY ends_at ASC`
      )
      .all(now) as {
      id: string;
      card_code: string;
      character_id: string;
      print_number: number;
      stars: number;
      is_natural_mint: number;
      source: "burned" | "player";
      seller_id: string | null;
      currency: BlackMarketCurrency;
      starting_bid: number;
      current_bid: number;
      highest_bidder_id: string | null;
      ends_at: number;
    }[];

    const settledIds: string[] = [];
    const expiredIds: string[] = [];

    for (const auc of due) {
      if (!auc.highest_bidder_id || auc.current_bid <= 0) {
        db.prepare(`UPDATE black_market_auctions SET status = 'expired' WHERE id = ?`).run(auc.id);
        expiredIds.push(auc.id);
        continue;
      }

      ensureUserExists(db, auc.highest_bidder_id, now);

      if (auc.source === "player" && auc.seller_id) {
        ensureUserExists(db, auc.seller_id, now);
        transferCardOwnershipInternal(db, auc.card_code, auc.seller_id, auc.highest_bidder_id, {
          allowAuctionTransfer: true,
        });
        addItemQty(db, auc.seller_id, auc.currency, auc.current_bid);
      } else {
        // Burned card recovered from archive -> mint/restore into winner's collection
        const usedCodes = getUsedCardCodes(db);
        const existingCode = db
          .prepare(`SELECT 1 FROM cards WHERE code = ?`)
          .get(auc.card_code);
        const finalCode = existingCode
          ? generateUniqueCardCode(usedCodes, getGlobalDropsIssued(db), Math.random, OG_CODE_THRESHOLD)
          : auc.card_code;

        db.prepare(
          `INSERT INTO cards
             (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, ?, NULL, ?, 'BLACK_MARKET', ?, ?)`
        ).run(
          finalCode,
          auc.highest_bidder_id,
          auc.character_id,
          auc.print_number,
          auc.stars,
          auc.is_natural_mint,
          DEFAULT_ART_FINISH,
          now,
          auc.highest_bidder_id,
          now
        );
      }

      db.prepare(`UPDATE black_market_auctions SET status = 'settled' WHERE id = ?`).run(auc.id);
      settledIds.push(auc.id);
    }

    return { settledIds, expiredIds };
  });

  return tx();
}

export function getBlackMarketOverview(
  db: KageraDatabase,
  now: number = Date.now()
): BlackMarketOverview {
  settleExpiredBlackMarketAuctionsTx(db, now);

  const mapRows = (
    rows: {
      id: string;
      card_code: string;
      character_id: string;
      print_number: number;
      stars: number;
      is_natural_mint: number;
      source: "burned" | "player";
      seller_id: string | null;
      currency: BlackMarketCurrency;
      starting_bid: number;
      current_bid: number;
      highest_bidder_id: string | null;
      bid_count: number;
      ends_at: number;
      status: "active" | "settled" | "expired";
      created_at: number;
    }[]
  ): BlackMarketAuctionView[] =>
    rows.map((r) => ({
      id: r.id,
      cardCode: r.card_code,
      characterId: r.character_id,
      printNumber: r.print_number,
      stars: r.stars as StarTier,
      isNaturalMint: r.is_natural_mint === 1,
      source: r.source,
      sellerId: r.seller_id,
      currency: r.currency,
      startingBid: r.starting_bid,
      currentBid: r.current_bid,
      highestBidderId: r.highest_bidder_id,
      bidCount: r.bid_count,
      endsAt: r.ends_at,
      status: r.status,
      createdAt: r.created_at,
    }));

  const activeRows = db
    .prepare(
      `SELECT a.*, (SELECT COUNT(*) FROM black_market_bids b WHERE b.auction_id = a.id) AS bid_count
       FROM black_market_auctions a
       WHERE a.status = 'active'
       ORDER BY a.ends_at ASC
       LIMIT 30`
    )
    .all() as Parameters<typeof mapRows>[0];

  const recentRows = db
    .prepare(
      `SELECT a.*, (SELECT COUNT(*) FROM black_market_bids b WHERE b.auction_id = a.id) AS bid_count
       FROM black_market_auctions a
       WHERE a.status IN ('settled', 'expired')
       ORDER BY a.ends_at DESC
       LIMIT 10`
    )
    .all() as Parameters<typeof mapRows>[0];

  const archiveRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM burned_card_archive WHERE auctioned_at IS NULL`)
    .get() as { cnt: number };

  return {
    activeAuctions: mapRows(activeRows),
    recentSettled: mapRows(recentRows),
    burnedArchiveCount: archiveRow.cnt,
    serverNow: now,
  };
}

export function listCardOnBlackMarketTx(
  db: KageraDatabase,
  sellerId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  startingBid: number,
  currency: BlackMarketCurrency = "gold",
  durationMinutes: number = 60,
  now: number = Date.now()
): { state: GachaState; auction: BlackMarketAuctionView } {
  const codeInput = rawCardCode.trim();
  if (!Number.isInteger(startingBid) || startingBid < 1 || startingBid > 1_000_000) {
    throw new EconomyError(400, "Starting bid must be a whole number between 1 and 1,000,000.");
  }
  if (currency !== "gold" && currency !== "tickets") {
    throw new EconomyError(400, "Auction currency must be 'gold' or 'tickets'.");
  }
  const safeDurationMin = Math.max(5, Math.min(1440, Math.floor(durationMinutes || 60)));

  const tx = db.transaction(() => {
    ensureUserExists(db, sellerId, now);
    const card = db
      .prepare(
        `SELECT code, character_id, print_number, stars, is_natural_mint, is_locked
         FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`
      )
      .get(codeInput, sellerId) as
      | {
          code: string;
          character_id: string;
          print_number: number;
          stars: number;
          is_natural_mint: number;
          is_locked: number;
        }
      | undefined;

    if (!card) {
      throw new EconomyError(404, `Card [${codeInput}] was not found in your collection.`);
    }
    if (card.is_locked === 1) {
      throw new EconomyError(400, `Card [${card.code}] is locked. Unlock it before auctioning.`);
    }
    const onMarket = db
      .prepare(`SELECT 1 FROM market_listings WHERE card_code = ? AND status = 'active'`)
      .get(card.code);
    if (onMarket) {
      throw new EconomyError(400, `Card [${card.code}] is currently listed on the Marketplace.`);
    }
    const onBm = db
      .prepare(`SELECT 1 FROM black_market_auctions WHERE card_code = ? AND status = 'active'`)
      .get(card.code);
    if (onBm) {
      throw new EconomyError(409, `Card [${card.code}] is already in an active Black Market auction.`);
    }

    const id = `bm_${crypto.randomBytes(5).toString("hex")}`;
    const endsAt = now + safeDurationMin * 60_000;
    db.prepare(
      `INSERT INTO black_market_auctions
         (id, card_code, character_id, print_number, stars, is_natural_mint, source, seller_id, currency, starting_bid, current_bid, highest_bidder_id, ends_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'player', ?, ?, ?, 0, NULL, ?, 'active', ?)`
    ).run(
      id,
      card.code,
      card.character_id,
      card.print_number,
      card.stars,
      card.is_natural_mint,
      sellerId,
      currency,
      startingBid,
      endsAt,
      now
    );

    return id;
  });

  const auctionId = tx();
  const overview = getBlackMarketOverview(db, now);
  const auction = overview.activeAuctions.find((a) => a.id === auctionId)!;
  return { state: getFullState(db, sellerId, now), auction };
}

export function spawnBurnedCardAuctionTx(
  db: KageraDatabase,
  options: { durationMinutes?: number; now?: number } = {}
): { auction: BlackMarketAuctionView } {
  const now = options.now ?? Date.now();
  const safeDurationMin = Math.max(5, Math.min(1440, Math.floor(options.durationMinutes ?? 60)));

  const tx = db.transaction(() => {
    const archived = db
      .prepare(
        `SELECT id, original_code, character_id, print_number, stars, is_natural_mint
         FROM burned_card_archive
         WHERE auctioned_at IS NULL
         ORDER BY stars DESC, print_number ASC, burned_at ASC
         LIMIT 1`
      )
      .get() as
      | {
          id: string;
          original_code: string;
          character_id: string;
          print_number: number;
          stars: number;
          is_natural_mint: number;
        }
      | undefined;

    if (!archived) {
      throw new EconomyError(
        404,
        "No burned cards are waiting in the Black Market vault yet. Burned 3★+ or low-print cards enter the real archive automatically."
      );
    }

    const startingBid =
      archived.stars * 80 + (archived.print_number <= 9 ? 250 : archived.print_number <= 99 ? 100 : 0);
    const id = `bm_${crypto.randomBytes(5).toString("hex")}`;
    const endsAt = now + safeDurationMin * 60_000;

    db.prepare(`UPDATE burned_card_archive SET auctioned_at = ? WHERE id = ?`).run(now, archived.id);
    db.prepare(
      `INSERT INTO black_market_auctions
         (id, card_code, character_id, print_number, stars, is_natural_mint, source, seller_id, currency, starting_bid, current_bid, highest_bidder_id, ends_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'burned', NULL, 'gold', ?, 0, NULL, ?, 'active', ?)`
    ).run(
      id,
      archived.original_code,
      archived.character_id,
      archived.print_number,
      archived.stars,
      archived.is_natural_mint,
      startingBid,
      endsAt,
      now
    );

    return id;
  });

  const auctionId = tx();
  const overview = getBlackMarketOverview(db, now);
  const auction = overview.activeAuctions.find((a) => a.id === auctionId)!;
  return { auction };
}

export function placeBlackMarketBidTx(
  db: KageraDatabase,
  bidderId: string = DEFAULT_PLAYER_ID,
  auctionId: string,
  bidAmount: number,
  now: number = Date.now()
): {
  state: GachaState;
  auction: BlackMarketAuctionView;
  previousBidderId: string | null;
  previousBidRefunded: number;
} {
  if (!Number.isInteger(bidAmount) || bidAmount < 1) {
    throw new EconomyError(400, "Bid amount must be a whole number of at least 1.");
  }

  // First settle any already-expired auctions
  settleExpiredBlackMarketAuctionsTx(db, now);

  const tx = db.transaction(() => {
    ensureUserExists(db, bidderId, now);
    const auc = db
      .prepare(
        `SELECT id, seller_id, currency, starting_bid, current_bid, highest_bidder_id, ends_at, status
         FROM black_market_auctions WHERE LOWER(id) = LOWER(?)`
      )
      .get(auctionId.trim()) as
      | {
          id: string;
          seller_id: string | null;
          currency: BlackMarketCurrency;
          starting_bid: number;
          current_bid: number;
          highest_bidder_id: string | null;
          ends_at: number;
          status: string;
        }
      | undefined;

    if (!auc) {
      throw new EconomyError(404, `Black Market auction [${auctionId}] not found.`);
    }
    if (auc.status !== "active" || auc.ends_at <= now) {
      throw new EconomyError(400, "This Black Market auction has already ended.");
    }
    if (auc.seller_id && auc.seller_id === bidderId) {
      throw new EconomyError(400, "You cannot bid on your own Black Market auction.");
    }
    if (auc.highest_bidder_id === bidderId) {
      throw new EconomyError(400, "You are already the highest bidder on this auction.");
    }

    const minBid =
      auc.current_bid > 0
        ? auc.current_bid + (auc.currency === "tickets" ? 1 : Math.max(10, Math.ceil(auc.current_bid * 0.05)))
        : auc.starting_bid;

    if (bidAmount < minBid) {
      const unit = auc.currency === "tickets" ? "Tickets" : "Gold";
      throw new EconomyError(400, `Bid must be at least ${minBid.toLocaleString()} ${unit}.`);
    }

    const unitLabel = auc.currency === "tickets" ? "Drop Tickets" : "Gold";
    consumeItemQty(db, bidderId, auc.currency, bidAmount, unitLabel);

    // Atomically refund previous highest bidder's escrowed currency
    const prevBidder = auc.highest_bidder_id;
    const prevBid = auc.current_bid;
    if (prevBidder && prevBid > 0) {
      ensureUserExists(db, prevBidder, now);
      addItemQty(db, prevBidder, auc.currency, prevBid);
    }

    // Anti-snipe extension: extend to 60s remaining if bid placed inside final 60s
    const nextEndsAt = Math.max(auc.ends_at, now + 60_000);
    db.prepare(
      `UPDATE black_market_auctions
       SET current_bid = ?, highest_bidder_id = ?, ends_at = ?
       WHERE id = ?`
    ).run(bidAmount, bidderId, nextEndsAt, auc.id);

    const bidId = `bid_${crypto.randomBytes(5).toString("hex")}`;
    db.prepare(
      `INSERT INTO black_market_bids (id, auction_id, bidder_id, amount, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(bidId, auc.id, bidderId, bidAmount, now);

    return { id: auc.id, prevBidder, prevBid };
  });

  const res = tx();
  const overview = getBlackMarketOverview(db, now);
  const auction = overview.activeAuctions.find((a) => a.id === res.id)!;
  return {
    state: getFullState(db, bidderId, now),
    auction,
    previousBidderId: res.prevBidder,
    previousBidRefunded: res.prevBid,
  };
}

// ---------------------------------------------------------------------------
// 5. DATING / VISIT MINIGAME & KOIBITO BOND (kvisit / kbond)
// ---------------------------------------------------------------------------

export function startDateVisitTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  options: { now?: number; randomFn?: () => number } = {}
): { state: GachaState; board: DateBoardState; resumed: boolean } {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const codeInput = rawCardCode.trim();

  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);

    const existing = db
      .prepare(`SELECT card_code, board_json FROM active_dates WHERE user_id = ?`)
      .get(userId) as { card_code: string; board_json: string } | undefined;

    if (existing) {
      const parsed = JSON.parse(existing.board_json) as DateBoardState;
      return { board: parsed, resumed: true };
    }

    if (!codeInput) {
      throw new EconomyError(400, "Provide a card code to visit.");
    }

    if (user.last_date_at !== null) {
      const elapsed = now - user.last_date_at;
      if (elapsed < DATE_COOLDOWN_MS) {
        throw new EconomyError(
          400,
          `Visit is on cooldown (${formatCountdown(DATE_COOLDOWN_MS - elapsed)} left).`
        );
      }
    }

    const card = db
      .prepare(`SELECT code FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(codeInput, userId) as { code: string } | undefined;
    if (!card) {
      throw new EconomyError(404, `Card [${codeInput}] was not found in your collection.`);
    }

    const board = generateDateBoard(card.code, now, randomFn);
    db.prepare(
      `INSERT INTO active_dates (user_id, card_code, board_json, started_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(userId, card.code, JSON.stringify(board), now, now);

    return { board, resumed: false };
  });

  const { board, resumed } = tx();
  return { state: getFullState(db, userId, now), board, resumed };
}

export function moveDateVisitTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  direction: DateDirection,
  now: number = Date.now()
): {
  state: GachaState;
  board: DateBoardState;
  finished: boolean;
  message: string;
  totalCardAffection: number;
} {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const row = db
      .prepare(`SELECT card_code, board_json FROM active_dates WHERE user_id = ?`)
      .get(userId) as { card_code: string; board_json: string } | undefined;
    if (!row) {
      throw new EconomyError(404, "You do not have an active visit. Start one first.");
    }

    const currentBoard = JSON.parse(row.board_json) as DateBoardState;
    const outcome = applyDateMove(currentBoard, direction, now);
    if (!outcome.moved && !outcome.finished) {
      throw new EconomyError(400, outcome.message);
    }

    if (outcome.finished) {
      db.prepare(
        `UPDATE cards SET affection = affection + ?, last_visit_at = ? WHERE code = ? AND owner_id = ?`
      ).run(outcome.board.affectionEarned, now, row.card_code, userId);
      db.prepare(`UPDATE users SET last_date_at = ? WHERE user_id = ?`).run(now, userId);
      db.prepare(`DELETE FROM active_dates WHERE user_id = ?`).run(userId);
    } else {
      db.prepare(`UPDATE active_dates SET board_json = ?, updated_at = ? WHERE user_id = ?`).run(
        JSON.stringify(outcome.board),
        now,
        userId
      );
    }

    const cardRow = db
      .prepare(`SELECT affection FROM cards WHERE code = ? AND owner_id = ?`)
      .get(row.card_code, userId) as { affection: number } | undefined;

    return {
      board: outcome.board,
      finished: outcome.finished,
      message: outcome.message,
      totalCardAffection: cardRow?.affection ?? outcome.board.affectionEarned,
    };
  });

  const res = tx();
  return {
    state: getFullState(db, userId, now),
    ...res,
  };
}

export function finishDateVisitTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): {
  state: GachaState;
  cardCode: string;
  affectionEarned: number;
  totalCardAffection: number;
} {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const row = db
      .prepare(`SELECT card_code, board_json FROM active_dates WHERE user_id = ?`)
      .get(userId) as { card_code: string; board_json: string } | undefined;
    if (!row) {
      throw new EconomyError(404, "You do not have an active visit to finish.");
    }
    const board = JSON.parse(row.board_json) as DateBoardState;
    const earned = Math.max(0, board.affectionEarned);

    db.prepare(
      `UPDATE cards SET affection = affection + ?, last_visit_at = ? WHERE code = ? AND owner_id = ?`
    ).run(earned, now, row.card_code, userId);
    db.prepare(`UPDATE users SET last_date_at = ? WHERE user_id = ?`).run(now, userId);
    db.prepare(`DELETE FROM active_dates WHERE user_id = ?`).run(userId);

    const cardRow = db
      .prepare(`SELECT affection FROM cards WHERE code = ? AND owner_id = ?`)
      .get(row.card_code, userId) as { affection: number } | undefined;

    return {
      cardCode: row.card_code,
      affectionEarned: earned,
      totalCardAffection: cardRow?.affection ?? earned,
    };
  });

  const res = tx();
  return { state: getFullState(db, userId, now), ...res };
}

export function bondCardTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard } {
  const codeInput = rawCardCode.trim();
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const card = db
      .prepare(`SELECT code, affection, is_bonded FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(codeInput, userId) as
      | { code: string; affection: number; is_bonded: number }
      | undefined;
    if (!card) {
      throw new EconomyError(404, `Card [${codeInput}] was not found in your collection.`);
    }
    if (card.is_bonded === 1) {
      throw new EconomyError(400, `Card [${card.code}] is already Bonded.`);
    }
    if (card.affection < BOND_REQUIRED_AFFECTION) {
      throw new EconomyError(
        400,
        `Card [${card.code}] needs ${BOND_REQUIRED_AFFECTION} Affection to Bond (currently ${card.affection}).`
      );
    }
    db.prepare(`UPDATE cards SET is_bonded = 1 WHERE code = ? AND owner_id = ?`).run(
      card.code,
      userId
    );
    return card.code;
  });

  const code = tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === code)!;
  return { state, card };
}

// ---------------------------------------------------------------------------
// 6. CLANS / GUILDS (kclan / kguild) — 100% REAL CLANS & REAL PERKS
// ---------------------------------------------------------------------------

export interface ClanMemberEntry {
  userId: string;
  role: "leader" | "officer" | "member";
  donatedGold: number;
  joinedAt: number;
}

export interface ClanDetailView {
  id: string;
  name: string;
  tag: string;
  leaderId: string;
  treasuryGold: number;
  level: number;
  workBoostLevel: number;
  dropBoostLevel: number;
  memberCount: number;
  totalEffort: number;
  createdAt: number;
  members: ClanMemberEntry[];
}

export interface ClanLeaderboardEntry {
  rank: number;
  clanId: string;
  name: string;
  tag: string;
  level: number;
  treasuryGold: number;
  memberCount: number;
  totalEffort: number;
  workBoostLevel: number;
  dropBoostLevel: number;
}

export function createClanTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawName: string,
  rawTag: string,
  now: number = Date.now()
): { state: GachaState; clan: ClanDetailView } {
  const name = rawName.trim().replace(/\s+/g, " ");
  const tag = rawTag.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

  if (name.length < 3 || name.length > 28) {
    throw new EconomyError(400, "Clan name must be between 3 and 28 characters.");
  }
  if (tag.length < 2 || tag.length > 5) {
    throw new EconomyError(400, "Clan tag must be 2 to 5 letters or numbers.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const existingMember = db
      .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
      .get(userId);
    if (existingMember) {
      throw new EconomyError(400, "You are already in a clan. Leave your current clan first.");
    }

    const dup = db
      .prepare(`SELECT 1 FROM clans WHERE LOWER(name) = LOWER(?) OR UPPER(tag) = UPPER(?)`)
      .get(name, tag);
    if (dup) {
      throw new EconomyError(409, "A clan with that name or tag already exists.");
    }

    consumeItemQty(db, userId, "gold", CLAN_CREATE_GOLD_COST, "Gold");

    const id = `cln_${crypto.randomBytes(5).toString("hex")}`;
    db.prepare(
      `INSERT INTO clans (id, name, tag, leader_id, treasury_gold, level, work_boost_level, drop_boost_level, created_at)
       VALUES (?, ?, ?, ?, 0, 1, 0, 0, ?)`
    ).run(id, name, tag, userId, now);
    db.prepare(
      `INSERT INTO clan_members (user_id, clan_id, role, donated_gold, joined_at)
       VALUES (?, ?, 'leader', 0, ?)`
    ).run(userId, id, now);

    return id;
  });

  const clanId = tx();
  return {
    state: getFullState(db, userId, now),
    clan: getClanDetail(db, clanId)!,
  };
}

export function joinClanTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  clanIdOrTagOrName: string,
  now: number = Date.now()
): { state: GachaState; clan: ClanDetailView } {
  const q = clanIdOrTagOrName.trim();
  if (!q) {
    throw new EconomyError(400, "Provide a clan name, tag, or ID to join.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const existingMember = db
      .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
      .get(userId);
    if (existingMember) {
      throw new EconomyError(400, "You are already in a clan. Leave your current clan first.");
    }

    const clan = db
      .prepare(
        `SELECT id FROM clans WHERE id = ? OR UPPER(tag) = UPPER(?) OR LOWER(name) = LOWER(?)`
      )
      .get(q, q, q) as { id: string } | undefined;
    if (!clan) {
      throw new EconomyError(404, `Clan "${q}" was not found.`);
    }

    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM clan_members WHERE clan_id = ?`)
      .get(clan.id) as { cnt: number };
    if (countRow.cnt >= 30) {
      throw new EconomyError(400, "This clan is full (maximum 30 members).");
    }

    db.prepare(
      `INSERT INTO clan_members (user_id, clan_id, role, donated_gold, joined_at)
       VALUES (?, ?, 'member', 0, ?)`
    ).run(userId, clan.id, now);

    return clan.id;
  });

  const clanId = tx();
  return {
    state: getFullState(db, userId, now),
    clan: getClanDetail(db, clanId)!,
  };
}

export function leaveClanTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): { state: GachaState; disbanded: boolean; clanName: string } {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const mem = db
      .prepare(
        `SELECT cm.clan_id, cm.role, c.name
         FROM clan_members cm
         JOIN clans c ON c.id = cm.clan_id
         WHERE cm.user_id = ?`
      )
      .get(userId) as { clan_id: string; role: string; name: string } | undefined;
    if (!mem) {
      throw new EconomyError(400, "You are not currently in a clan.");
    }

    db.prepare(`DELETE FROM clan_members WHERE user_id = ?`).run(userId);

    const remaining = db
      .prepare(
        `SELECT user_id, role FROM clan_members
         WHERE clan_id = ?
         ORDER BY CASE role WHEN 'officer' THEN 0 ELSE 1 END ASC, joined_at ASC`
      )
      .all(mem.clan_id) as { user_id: string; role: string }[];

    if (remaining.length === 0) {
      db.prepare(`DELETE FROM clans WHERE id = ?`).run(mem.clan_id);
      return { disbanded: true, clanName: mem.name };
    }

    if (mem.role === "leader") {
      const nextLeader = remaining[0].user_id;
      db.prepare(`UPDATE clans SET leader_id = ? WHERE id = ?`).run(nextLeader, mem.clan_id);
      db.prepare(`UPDATE clan_members SET role = 'leader' WHERE user_id = ?`).run(nextLeader);
    }

    return { disbanded: false, clanName: mem.name };
  });

  const res = tx();
  return { state: getFullState(db, userId, now), ...res };
}

export function donateToClanTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  amountGold: number,
  now: number = Date.now()
): { state: GachaState; clan: ClanDetailView; amountDonated: number } {
  if (!Number.isInteger(amountGold) || amountGold < 1 || amountGold > 1_000_000) {
    throw new EconomyError(400, "Donation must be a whole Gold amount of at least 1.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const mem = db
      .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
      .get(userId) as { clan_id: string } | undefined;
    if (!mem) {
      throw new EconomyError(400, "Join or create a clan before donating.");
    }

    consumeItemQty(db, userId, "gold", amountGold, "Gold");
    db.prepare(`UPDATE clan_members SET donated_gold = donated_gold + ? WHERE user_id = ?`).run(
      amountGold,
      userId
    );
    db.prepare(`UPDATE clans SET treasury_gold = treasury_gold + ? WHERE id = ?`).run(
      amountGold,
      mem.clan_id
    );

    const totalDonatedRow = db
      .prepare(`SELECT COALESCE(SUM(donated_gold), 0) AS total FROM clan_members WHERE clan_id = ?`)
      .get(mem.clan_id) as { total: number };
    const nextLevel = 1 + Math.floor(totalDonatedRow.total / 1000);
    db.prepare(`UPDATE clans SET level = ? WHERE id = ?`).run(nextLevel, mem.clan_id);

    return mem.clan_id;
  });

  const clanId = tx();
  return {
    state: getFullState(db, userId, now),
    clan: getClanDetail(db, clanId)!,
    amountDonated: amountGold,
  };
}

export function upgradeClanPerkTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  perk: "work" | "drop",
  now: number = Date.now()
): { state: GachaState; clan: ClanDetailView; newLevel: number; costGold: number } {
  if (perk !== "work" && perk !== "drop") {
    throw new EconomyError(400, "Clan perk must be 'work' or 'drop'.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const mem = db
      .prepare(
        `SELECT cm.clan_id, cm.role, c.treasury_gold, c.work_boost_level, c.drop_boost_level
         FROM clan_members cm
         JOIN clans c ON c.id = cm.clan_id
         WHERE cm.user_id = ?`
      )
      .get(userId) as
      | {
          clan_id: string;
          role: string;
          treasury_gold: number;
          work_boost_level: number;
          drop_boost_level: number;
        }
      | undefined;

    if (!mem) {
      throw new EconomyError(400, "You are not in a clan.");
    }
    if (mem.role !== "leader" && mem.role !== "officer") {
      throw new EconomyError(403, "Only Clan Leaders or Officers can upgrade Clan Perks.");
    }

    const currentLevel = perk === "work" ? mem.work_boost_level : mem.drop_boost_level;
    if (currentLevel >= CLAN_MAX_PERK_LEVEL) {
      throw new EconomyError(400, `That Clan Perk is already at maximum level (${CLAN_MAX_PERK_LEVEL}).`);
    }

    const costGold = CLAN_PERK_BASE_COST * (currentLevel + 1);
    if (mem.treasury_gold < costGold) {
      throw new EconomyError(
        400,
        `Clan treasury needs ${costGold.toLocaleString()} Gold (currently ${mem.treasury_gold.toLocaleString()}).`
      );
    }

    const nextLevel = currentLevel + 1;
    const col = perk === "work" ? "work_boost_level" : "drop_boost_level";
    db.prepare(
      `UPDATE clans SET treasury_gold = treasury_gold - ?, ${col} = ? WHERE id = ?`
    ).run(costGold, nextLevel, mem.clan_id);

    return { clanId: mem.clan_id, newLevel: nextLevel, costGold };
  });

  const res = tx();
  return {
    state: getFullState(db, userId, now),
    clan: getClanDetail(db, res.clanId)!,
    newLevel: res.newLevel,
    costGold: res.costGold,
  };
}

function computeClanTotalEffort(db: KageraDatabase, clanId: string): number {
  const memberRows = db
    .prepare(`SELECT user_id FROM clan_members WHERE clan_id = ?`)
    .all(clanId) as { user_id: string }[];
  let total = 0;
  for (const m of memberRows) {
    const userState = getFullState(db, m.user_id);
    for (const card of userState.cards) {
      total += computeCardStats(card).effort;
    }
  }
  return total;
}

export function getClanDetail(db: KageraDatabase, clanId: string): ClanDetailView | null {
  const clan = db
    .prepare(
      `SELECT id, name, tag, leader_id, treasury_gold, level, work_boost_level, drop_boost_level, created_at
       FROM clans WHERE id = ?`
    )
    .get(clanId) as
    | {
        id: string;
        name: string;
        tag: string;
        leader_id: string;
        treasury_gold: number;
        level: number;
        work_boost_level: number;
        drop_boost_level: number;
        created_at: number;
      }
    | undefined;
  if (!clan) return null;

  const members = db
    .prepare(
      `SELECT user_id, role, donated_gold, joined_at
       FROM clan_members
       WHERE clan_id = ?
       ORDER BY CASE role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END ASC, donated_gold DESC`
    )
    .all(clan.id) as {
    user_id: string;
    role: "leader" | "officer" | "member";
    donated_gold: number;
    joined_at: number;
  }[];

  return {
    id: clan.id,
    name: clan.name,
    tag: clan.tag,
    leaderId: clan.leader_id,
    treasuryGold: clan.treasury_gold,
    level: clan.level,
    workBoostLevel: clan.work_boost_level,
    dropBoostLevel: clan.drop_boost_level,
    memberCount: members.length,
    totalEffort: computeClanTotalEffort(db, clan.id),
    createdAt: clan.created_at,
    members: members.map((m) => ({
      userId: m.user_id,
      role: m.role,
      donatedGold: m.donated_gold,
      joinedAt: m.joined_at,
    })),
  };
}

export function getClanLeaderboard(
  db: KageraDatabase,
  limit: number = 20
): ClanLeaderboardEntry[] {
  const rows = db
    .prepare(
      `SELECT
         c.id,
         c.name,
         c.tag,
         c.level,
         c.treasury_gold,
         c.work_boost_level,
         c.drop_boost_level,
         (SELECT COUNT(*) FROM clan_members cm WHERE cm.clan_id = c.id) AS member_count
       FROM clans c`
    )
    .all() as {
    id: string;
    name: string;
    tag: string;
    level: number;
    treasury_gold: number;
    work_boost_level: number;
    drop_boost_level: number;
    member_count: number;
  }[];

  const scored = rows
    .map((r) => ({
      clanId: r.id,
      name: r.name,
      tag: r.tag,
      level: r.level,
      treasuryGold: r.treasury_gold,
      memberCount: r.member_count,
      totalEffort: computeClanTotalEffort(db, r.id),
      workBoostLevel: r.work_boost_level,
      dropBoostLevel: r.drop_boost_level,
    }))
    .sort(
      (a, b) =>
        b.totalEffort - a.totalEffort ||
        b.level - a.level ||
        b.treasuryGold - a.treasuryGold ||
        a.name.localeCompare(b.name)
    )
    .slice(0, Math.max(1, limit));

  return scored.map((entry, idx) => ({
    rank: idx + 1,
    ...entry,
  }));
}

// ---------------------------------------------------------------------------
// 7. SERVER DROPS (NO DROPPER PRIORITY) + WISHLIST MATCH DETECTION
// ---------------------------------------------------------------------------

export const WEB_SERVER_DROP_CHANNEL_ID = "web_global";
export const SERVER_DROP_MIN_INTERVAL_MINUTES = 5;

export interface ServerDropChannelConfig {
  channelId: string;
  guildId: string | null;
  enabled: boolean;
  intervalMinutes: number;
  lastDropAt: number | null;
  configuredBy: string;
  updatedAt: number;
}

export function configureServerDropChannelTx(
  db: KageraDatabase,
  channelId: string,
  guildId: string | null,
  configuredBy: string,
  enabled: boolean,
  intervalMinutes: number = 15,
  now: number = Date.now()
): ServerDropChannelConfig {
  const safeChannel = channelId.trim();
  if (!safeChannel) {
    throw new EconomyError(400, "Invalid channel ID.");
  }
  const safeInterval = Math.max(
    SERVER_DROP_MIN_INTERVAL_MINUTES,
    Math.min(720, Math.floor(intervalMinutes || 15))
  );

  db.prepare(
    `INSERT INTO server_drop_channels (channel_id, guild_id, enabled, interval_minutes, last_drop_at, configured_by, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?)
     ON CONFLICT(channel_id)
     DO UPDATE SET guild_id = excluded.guild_id, enabled = excluded.enabled, interval_minutes = excluded.interval_minutes, configured_by = excluded.configured_by, updated_at = excluded.updated_at`
  ).run(safeChannel, guildId, enabled ? 1 : 0, safeInterval, configuredBy, now);

  const row = db
    .prepare(`SELECT * FROM server_drop_channels WHERE channel_id = ?`)
    .get(safeChannel) as {
    channel_id: string;
    guild_id: string | null;
    enabled: number;
    interval_minutes: number;
    last_drop_at: number | null;
    configured_by: string;
    updated_at: number;
  };

  return {
    channelId: row.channel_id,
    guildId: row.guild_id,
    enabled: row.enabled === 1,
    intervalMinutes: row.interval_minutes,
    lastDropAt: row.last_drop_at,
    configuredBy: row.configured_by,
    updatedAt: row.updated_at,
  };
}

export function getDueServerDropChannels(
  db: KageraDatabase,
  now: number = Date.now()
): ServerDropChannelConfig[] {
  const rows = db
    .prepare(
      `SELECT * FROM server_drop_channels
       WHERE enabled = 1
         AND (last_drop_at IS NULL OR (? - last_drop_at) >= (interval_minutes * 60000))`
    )
    .all(now) as {
    channel_id: string;
    guild_id: string | null;
    enabled: number;
    interval_minutes: number;
    last_drop_at: number | null;
    configured_by: string;
    updated_at: number;
  }[];

  return rows.map((row) => ({
    channelId: row.channel_id,
    guildId: row.guild_id,
    enabled: row.enabled === 1,
    intervalMinutes: row.interval_minutes,
    lastDropAt: row.last_drop_at,
    configuredBy: row.configured_by,
    updatedAt: row.updated_at,
  }));
}

export function getActiveServerDropSlots(
  db: KageraDatabase,
  channelId: string = WEB_SERVER_DROP_CHANNEL_ID
): ActiveDropSlot[] {
  const rows = db
    .prepare(
      `SELECT slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed, claimed_by, contest_started_at, contest_resolves_at
       FROM server_drop_slots
       WHERE channel_id = ?
       ORDER BY slot_index ASC`
    )
    .all(channelId) as {
    slot_index: number;
    code: string;
    character_id: string;
    print_number: number;
    stars: number;
    is_natural_mint: number;
    dropped_at: number;
    claimed: number;
    claimed_by: string | null;
    contest_started_at: number | null;
    contest_resolves_at: number | null;
  }[];

  if (rows.length === 0) return [];

  const attemptCounts = new Map<string, number>();
  const cntRows = db
    .prepare(
      `SELECT slot_index, card_code, COUNT(*) AS cnt
       FROM server_drop_attempts
       WHERE channel_id = ?
       GROUP BY slot_index, card_code`
    )
    .all(channelId) as { slot_index: number; card_code: string; cnt: number }[];
  for (const r of cntRows) {
    attemptCounts.set(`${r.slot_index}:${r.card_code.toLowerCase()}`, r.cnt);
  }

  return rows.map((slot) => ({
    slotIndex: slot.slot_index,
    claimed: slot.claimed === 1,
    claimedBy: slot.claimed_by,
    attemptCount: attemptCounts.get(`${slot.slot_index}:${slot.code.toLowerCase()}`) ?? 0,
    contestResolvesAt: slot.contest_resolves_at,
    card: {
      code: slot.code,
      characterId: slot.character_id,
      printNumber: slot.print_number,
      stars: slot.stars as StarTier,
      isNaturalMint: slot.is_natural_mint === 1,
      droppedAt: slot.dropped_at,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
  }));
}

export function triggerServerDropTx(
  db: KageraDatabase,
  channelId: string = WEB_SERVER_DROP_CHANNEL_ID,
  options: { now?: number; randomFn?: () => number; enforceCooldown?: boolean } = {}
): {
  channelId: string;
  drop: ActiveDropSlot[];
  wishlistMatches: DropWishlistMatch[];
} {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    if (options.enforceCooldown) {
      const cfg = db
        .prepare(`SELECT interval_minutes, last_drop_at FROM server_drop_channels WHERE channel_id = ?`)
        .get(channelId) as { interval_minutes: number; last_drop_at: number | null } | undefined;
      const minIntervalMs = (cfg?.interval_minutes ?? SERVER_DROP_MIN_INTERVAL_MINUTES) * 60_000;
      if (cfg?.last_drop_at != null && now - cfg.last_drop_at < minIntervalMs) {
        const remaining = minIntervalMs - (now - cfg.last_drop_at);
        throw new EconomyError(
          400,
          `Server Drop is on cooldown (${formatCountdown(remaining)} left).`
        );
      }
    }

    const usedCodes = getUsedCardCodes(db);
    const picked = pickWeightedDistinctCharacters(3, [], false, randomFn);
    let dropCount = getGlobalDropsIssued(db);

    db.prepare(`DELETE FROM server_drop_slots WHERE channel_id = ?`).run(channelId);
    db.prepare(`DELETE FROM server_drop_attempts WHERE channel_id = ?`).run(channelId);

    const insertSlot = db.prepare(
      `INSERT INTO server_drop_slots
         (channel_id, slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    );

    picked.forEach((character, idx) => {
      const nextPrint = allocateNextPrintNumber(db, character.id);
      const code = generateUniqueCardCode(usedCodes, dropCount, randomFn, OG_CODE_THRESHOLD);
      usedCodes.add(code);
      dropCount += 1;
      const stars = rollStarQuality(randomFn);
      const isNaturalMint = stars === 5 ? 1 : 0;

      insertSlot.run(
        channelId,
        idx,
        code,
        character.id,
        nextPrint,
        stars,
        isNaturalMint,
        now + idx
      );
    });

    setGlobalDropsIssued(db, dropCount);
    db.prepare(`UPDATE server_drop_channels SET last_drop_at = ? WHERE channel_id = ?`).run(
      now,
      channelId
    );
  });

  tx();
  const drop = getActiveServerDropSlots(db, channelId);
  const wishlistMatches = getWishlistMatchesForDropSlots(db, drop);
  return { channelId, drop, wishlistMatches };
}

export interface ServerDropAttemptResult {
  status: "contested" | "claimed" | "already_claimed";
  channelId: string;
  slotIndex: number;
  cardCode: string;
  characterId: string;
  printNumber: number;
  stars: StarTier;
  attemptCount: number;
  isNewContest: boolean;
  resolvesAt: number | null;
  claimedBy: string | null;
  claimedCard?: OwnedCard;
  slots: ActiveDropSlot[];
}

export function attemptServerDropSlotTx(
  db: KageraDatabase,
  channelId: string,
  claimerUserId: string,
  slotIndex: number,
  expectedCode: string,
  options: { now?: number; contestWindowMs?: number } = {}
): ServerDropAttemptResult {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 2) {
    throw new EconomyError(400, "Invalid server drop slot.");
  }
  const normalizedExpected = expectedCode.trim().toLowerCase();
  const now = options.now ?? Date.now();
  const contestWindowMs = Math.max(0, options.contestWindowMs ?? 0);

  const tx = db.transaction(() => {
    const claimer = ensureUserExists(db, claimerUserId, now);
    const slot = db
      .prepare(
        `SELECT slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed, claimed_by, contest_started_at, contest_resolves_at
         FROM server_drop_slots WHERE channel_id = ? AND slot_index = ?`
      )
      .get(channelId, slotIndex) as
      | {
          slot_index: number;
          code: string;
          character_id: string;
          print_number: number;
          stars: number;
          is_natural_mint: number;
          dropped_at: number;
          claimed: number;
          claimed_by: string | null;
          contest_started_at: number | null;
          contest_resolves_at: number | null;
        }
      | undefined;

    if (!slot || slot.code.toLowerCase() !== normalizedExpected) {
      throw new EconomyError(404, "This Server Drop has expired or been replaced.");
    }

    const getCount = () => {
      const r = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM server_drop_attempts WHERE channel_id = ? AND slot_index = ? AND card_code = ?`
        )
        .get(channelId, slotIndex, slot.code) as { cnt: number };
      return r.cnt;
    };

    if (slot.claimed === 1) {
      db.prepare(
        `INSERT OR IGNORE INTO server_drop_attempts (channel_id, slot_index, card_code, claimer_user_id, attempted_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(channelId, slotIndex, slot.code, claimerUserId, now);
      return {
        status: "already_claimed" as const,
        slot,
        attemptCount: getCount(),
        isNewContest: false,
        resolvesAt: null,
        claimedBy: slot.claimed_by,
        claimedCode: null as string | null,
      };
    }

    let grabOnCooldown = false;
    if (claimer.last_grab_at !== null && now - claimer.last_grab_at < GRAB_COOLDOWN_MS) {
      grabOnCooldown = true;
      if (getItemQty(db, claimerUserId, "extra_grab") < 1) {
        throw new EconomyError(
          400,
          `Grab is on cooldown (${formatCountdown(GRAB_COOLDOWN_MS - (now - claimer.last_grab_at))} left). Buy an Extra Grab (\`k!buy grab\`) or wait.`
        );
      }
    }

    db.prepare(
      `INSERT OR IGNORE INTO server_drop_attempts (channel_id, slot_index, card_code, claimer_user_id, attempted_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(channelId, slotIndex, slot.code, claimerUserId, now);

    const attemptCount = getCount();

    if (contestWindowMs <= 0) {
      if (grabOnCooldown) {
        consumeItemQty(db, claimerUserId, "extra_grab", 1, "Extra Grab");
      }
      db.prepare(
        `INSERT INTO cards
           (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, ?, NULL, ?, 'SERVER_DROP', ?, ?)`
      ).run(
        slot.code,
        claimerUserId,
        slot.character_id,
        slot.print_number,
        slot.stars,
        slot.is_natural_mint,
        DEFAULT_ART_FINISH,
        slot.dropped_at,
        claimerUserId,
        Math.max(slot.dropped_at, now)
      );

      db.prepare(
        `UPDATE server_drop_slots SET claimed = 1, claimed_by = ?, contest_resolves_at = NULL
         WHERE channel_id = ? AND slot_index = ? AND claimed = 0`
      ).run(claimerUserId, channelId, slotIndex);

      if (grabOnCooldown) {
        db.prepare(`UPDATE users SET grabs_count = grabs_count + 1 WHERE user_id = ?`).run(
          claimerUserId
        );
      } else {
        db.prepare(
          `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
        ).run(now, claimerUserId);
      }

      return {
        status: "claimed" as const,
        slot,
        attemptCount,
        isNewContest: false,
        resolvesAt: null,
        claimedBy: claimerUserId,
        claimedCode: slot.code,
      };
    }

    let isNewContest = false;
    let resolvesAt: number;
    if (slot.contest_started_at == null || slot.contest_resolves_at == null) {
      isNewContest = true;
      resolvesAt = now + contestWindowMs;
      db.prepare(
        `UPDATE server_drop_slots SET contest_started_at = ?, contest_resolves_at = ?
         WHERE channel_id = ? AND slot_index = ? AND claimed = 0`
      ).run(now, resolvesAt, channelId, slotIndex);
    } else {
      resolvesAt = slot.contest_resolves_at;
    }

    return {
      status: "contested" as const,
      slot,
      attemptCount,
      isNewContest,
      resolvesAt,
      claimedBy: null,
      claimedCode: null as string | null,
    };
  });

  const outcome = tx();
  const claimedCard = outcome.claimedCode
    ? getCardByCode(db, outcome.claimedCode)?.card
    : undefined;
  return {
    status: outcome.status,
    channelId,
    slotIndex,
    cardCode: outcome.slot.code,
    characterId: outcome.slot.character_id,
    printNumber: outcome.slot.print_number,
    stars: outcome.slot.stars as StarTier,
    attemptCount: outcome.attemptCount,
    isNewContest: outcome.isNewContest,
    resolvesAt: outcome.resolvesAt,
    claimedBy: outcome.claimedBy,
    claimedCard,
    slots: getActiveServerDropSlots(db, channelId),
  };
}

export function resolveServerDropContestTx(
  db: KageraDatabase,
  channelId: string,
  slotIndex: number,
  expectedCode: string,
  now: number = Date.now()
): {
  resolved: boolean;
  alreadyClaimed: boolean;
  cardCode: string;
  winnerUserId: string | null;
  claimedCard?: OwnedCard;
  attemptCount: number;
  slots: ActiveDropSlot[];
} {
  const normalizedExpected = expectedCode.trim().toLowerCase();

  const tx = db.transaction(() => {
    const slot = db
      .prepare(
        `SELECT slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed, claimed_by
         FROM server_drop_slots WHERE channel_id = ? AND slot_index = ?`
      )
      .get(channelId, slotIndex) as
      | {
          slot_index: number;
          code: string;
          character_id: string;
          print_number: number;
          stars: number;
          is_natural_mint: number;
          dropped_at: number;
          claimed: number;
          claimed_by: string | null;
        }
      | undefined;

    if (!slot || slot.code.toLowerCase() !== normalizedExpected) {
      return {
        resolved: false,
        alreadyClaimed: false,
        cardCode: expectedCode,
        winnerUserId: null,
        attemptCount: 0,
      };
    }

    const attempts = db
      .prepare(
        `SELECT claimer_user_id, attempted_at
         FROM server_drop_attempts
         WHERE channel_id = ? AND slot_index = ? AND card_code = ?
         ORDER BY attempted_at ASC`
      )
      .all(channelId, slotIndex, slot.code) as { claimer_user_id: string; attempted_at: number }[];

    if (slot.claimed === 1) {
      return {
        resolved: false,
        alreadyClaimed: true,
        cardCode: slot.code,
        winnerUserId: slot.claimed_by,
        attemptCount: attempts.length,
      };
    }

    // ZERO dropper priority: pick earliest eligible claimer (off grab cooldown or has Extra Grab)
    let winnerId: string | null = null;
    let winnerUsesExtraGrab = false;
    let winnerAttemptedAt = now;

    for (const attempt of attempts) {
      const u = ensureUserExists(db, attempt.claimer_user_id, now);
      const onCd = u.last_grab_at !== null && now - u.last_grab_at < GRAB_COOLDOWN_MS;
      if (!onCd) {
        winnerId = attempt.claimer_user_id;
        winnerUsesExtraGrab = false;
        winnerAttemptedAt = attempt.attempted_at;
        break;
      }
      if (getItemQty(db, attempt.claimer_user_id, "extra_grab") >= 1) {
        winnerId = attempt.claimer_user_id;
        winnerUsesExtraGrab = true;
        winnerAttemptedAt = attempt.attempted_at;
        break;
      }
    }

    if (!winnerId) {
      db.prepare(
        `UPDATE server_drop_slots SET contest_started_at = NULL, contest_resolves_at = NULL
         WHERE channel_id = ? AND slot_index = ? AND claimed = 0`
      ).run(channelId, slotIndex);
      return {
        resolved: false,
        alreadyClaimed: false,
        cardCode: slot.code,
        winnerUserId: null,
        attemptCount: attempts.length,
      };
    }

    if (winnerUsesExtraGrab) {
      consumeItemQty(db, winnerId, "extra_grab", 1, "Extra Grab");
    }

    db.prepare(
      `INSERT INTO cards
         (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, ?, NULL, ?, 'SERVER_DROP', ?, ?)`
    ).run(
      slot.code,
      winnerId,
      slot.character_id,
      slot.print_number,
      slot.stars,
      slot.is_natural_mint,
      DEFAULT_ART_FINISH,
      slot.dropped_at,
      winnerId,
      Math.max(slot.dropped_at, winnerAttemptedAt)
    );

    db.prepare(
      `UPDATE server_drop_slots SET claimed = 1, claimed_by = ?, contest_resolves_at = NULL
       WHERE channel_id = ? AND slot_index = ? AND claimed = 0`
    ).run(winnerId, channelId, slotIndex);

    if (winnerUsesExtraGrab) {
      db.prepare(`UPDATE users SET grabs_count = grabs_count + 1 WHERE user_id = ?`).run(winnerId);
    } else {
      db.prepare(
        `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
      ).run(now, winnerId);
    }

    return {
      resolved: true,
      alreadyClaimed: false,
      cardCode: slot.code,
      winnerUserId: winnerId,
      attemptCount: attempts.length,
    };
  });

  const outcome = tx();
  const claimedCard = outcome.resolved ? getCardByCode(db, outcome.cardCode)?.card : undefined;
  return {
    ...outcome,
    claimedCard,
    slots: getActiveServerDropSlots(db, channelId),
  };
}

import crypto from "node:crypto";
import { CHARACTERS, type CharacterDef, getCharacterById } from "../web/data/characters";
import {
  type PopularityTier,
  computeCharacterSystemDropRate,
  getCharacterBaseWeight,
} from "../web/engine/dropRates";
import type { KageraDatabase } from "./db";

export type CardSaleSource = "market" | "auction" | "black_market";

export type TransferHistoryKind =
  | "gift_card"
  | "gift_gold"
  | "gift_tickets"
  | "trade"
  | "market"
  | "auction";

export interface CardSaleRecord {
  id: string;
  source: CardSaleSource;
  cardCode: string;
  characterId: string;
  printNumber: number;
  stars: number;
  priceGold: number;
  sellerId: string;
  buyerId: string;
  soldAt: number;
}

export interface TransferHistoryEntry {
  id: string;
  kind: TransferHistoryKind;
  fromUserId: string;
  toUserId: string;
  summary: string;
  createdAt: number;
}

export interface CharacterMarketValueReport {
  character: CharacterDef;
  tierLabel: string;
  wishlistCount: number;
  totalGenerated: number;
  totalClaimed: number;
  dropRatePct: number;
  /** Estimated market values by print band (Gold), blended with real server sales */
  estimatedLowPrintGold: number;
  estimatedMidPrintGold: number;
  estimatedHighPrintGold: number;
  /** Real server completed sales stats (Marketplace + Auctions + Black Market Gold) */
  totalSales: number;
  avgSaleGold: number | null;
  minSaleGold: number | null;
  maxSaleGold: number | null;
  lowPrintAvgGold: number | null;
  midPrintAvgGold: number | null;
  highPrintAvgGold: number | null;
  recentSales: CardSaleRecord[];
  /** Live active supply on Marketplace & Auctions */
  activeMarketCount: number;
  lowestMarketAskGold: number | null;
  activeAuctionCount: number;
  highestAuctionBidGold: number | null;
}

const TIER_BASE_VALUE_GOLD: Readonly<Record<PopularityTier, number>> = {
  ultra_popular: 1800,
  popular: 700,
  moderate: 320,
  unpopular: 150,
  very_unpopular: 85,
};

function roundToNearestTen(val: number): number {
  if (val < 50) return Math.max(10, Math.round(val / 5) * 5);
  if (val < 500) return Math.round(val / 10) * 10;
  if (val < 5000) return Math.round(val / 50) * 50;
  return Math.round(val / 100) * 100;
}

/**
 * Records a completed card sale (Marketplace, Card Auction, or Gold Black Market)
 * so `kvalue <character>` tracks real server economy pricing.
 */
export function recordCardSaleHistory(
  db: KageraDatabase,
  entry: {
    id?: string;
    source: CardSaleSource;
    cardCode: string;
    characterId: string;
    printNumber: number;
    stars: number;
    priceGold: number;
    sellerId: string;
    buyerId: string;
    soldAt: number;
  }
): void {
  const safePrice = Math.floor(entry.priceGold);
  if (!Number.isFinite(safePrice) || safePrice < 1) return;
  const id = entry.id ?? `sale_${crypto.randomBytes(5).toString("hex")}`;
  db.prepare(
    `INSERT OR IGNORE INTO card_sale_history
      (id, source, card_code, character_id, print_number, stars, price_gold, seller_id, buyer_id, sold_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.source,
    entry.cardCode,
    entry.characterId,
    Math.max(1, Math.floor(entry.printNumber)),
    Math.max(1, Math.min(5, Math.floor(entry.stars))),
    safePrice,
    entry.sellerId,
    entry.buyerId,
    entry.soldAt
  );
}

/**
 * Records a completed player-to-player transfer (Gift, Trade, Market buy, or Auction win)
 * for personal history lookup (`khistory`).
 */
export function recordTransferHistory(
  db: KageraDatabase,
  entry: {
    id?: string;
    kind: TransferHistoryKind;
    fromUserId: string;
    toUserId: string;
    summary: string;
    createdAt: number;
  }
): void {
  const id = entry.id ?? `tx_${crypto.randomBytes(5).toString("hex")}`;
  db.prepare(
    `INSERT OR IGNORE INTO transfer_history
      (id, kind, from_user_id, to_user_id, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.kind,
    entry.fromUserId,
    entry.toUserId,
    entry.summary.slice(0, 220),
    entry.createdAt
  );
}

/**
 * Computes real server Marketplace/Auction pricing + smart estimated print-band valuations
 * for a character (`kvalue <character>`).
 */
export function getCharacterMarketValue(
  db: KageraDatabase,
  characterId: string
): CharacterMarketValueReport {
  const character = getCharacterById(characterId);
  const dropInfo = computeCharacterSystemDropRate(character, CHARACTERS);

  const wishlistRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_wishlists WHERE character_id = ?`)
    .get(characterId) as { cnt: number } | undefined;
  const counterRow = db
    .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
    .get(characterId) as { next_print: number } | undefined;
  const claimedRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM cards WHERE character_id = ?`)
    .get(characterId) as { cnt: number } | undefined;

  const wishlistCount = wishlistRow?.cnt ?? 0;
  const totalGenerated = counterRow?.next_print ?? 0;
  const totalClaimed = claimedRow?.cnt ?? 0;

  const aggRow = db
    .prepare(
      `SELECT
         COUNT(*) AS cnt,
         AVG(price_gold) AS avg_price,
         MIN(price_gold) AS min_price,
         MAX(price_gold) AS max_price,
         AVG(CASE WHEN print_number <= 9 THEN price_gold END) AS low_avg,
         AVG(CASE WHEN print_number >= 10 AND print_number <= 99 THEN price_gold END) AS mid_avg,
         AVG(CASE WHEN print_number >= 100 THEN price_gold END) AS high_avg
       FROM card_sale_history
       WHERE character_id = ?`
    )
    .get(characterId) as
    | {
        cnt: number;
        avg_price: number | null;
        min_price: number | null;
        max_price: number | null;
        low_avg: number | null;
        mid_avg: number | null;
        high_avg: number | null;
      }
    | undefined;

  const totalSales = aggRow?.cnt ?? 0;
  const avgSaleGold = aggRow?.avg_price != null ? Math.round(aggRow.avg_price) : null;
  const minSaleGold = aggRow?.min_price != null ? Math.round(aggRow.min_price) : null;
  const maxSaleGold = aggRow?.max_price != null ? Math.round(aggRow.max_price) : null;
  const lowPrintAvgGold = aggRow?.low_avg != null ? Math.round(aggRow.low_avg) : null;
  const midPrintAvgGold = aggRow?.mid_avg != null ? Math.round(aggRow.mid_avg) : null;
  const highPrintAvgGold = aggRow?.high_avg != null ? Math.round(aggRow.high_avg) : null;

  const recentRows = db
    .prepare(
      `SELECT id, source, card_code, character_id, print_number, stars, price_gold, seller_id, buyer_id, sold_at
       FROM card_sale_history
       WHERE character_id = ?
       ORDER BY sold_at DESC
       LIMIT 5`
    )
    .all(characterId) as {
    id: string;
    source: CardSaleSource;
    card_code: string;
    character_id: string;
    print_number: number;
    stars: number;
    price_gold: number;
    seller_id: string;
    buyer_id: string;
    sold_at: number;
  }[];

  const recentSales: CardSaleRecord[] = recentRows.map((r) => ({
    id: r.id,
    source: r.source,
    cardCode: r.card_code,
    characterId: r.character_id,
    printNumber: r.print_number,
    stars: r.stars,
    priceGold: r.price_gold,
    sellerId: r.seller_id,
    buyerId: r.buyer_id,
    soldAt: r.sold_at,
  }));

  const marketRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt, MIN(ml.price_gold) AS min_ask
       FROM market_listings ml
       INNER JOIN cards c ON c.code = ml.card_code
       WHERE ml.status = 'active' AND c.character_id = ?`
    )
    .get(characterId) as { cnt: number; min_ask: number | null } | undefined;

  const auctionRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt, MAX(CASE WHEN ca.current_bid > 0 THEN ca.current_bid ELSE ca.start_price END) AS top_bid
       FROM card_auctions ca
       INNER JOIN cards c ON c.code = ca.card_code
       WHERE ca.status = 'active' AND c.character_id = ?`
    )
    .get(characterId) as { cnt: number; top_bid: number | null } | undefined;

  // Baseline estimated value from popularity tier + character scarcity + wishlist demand
  const tierId: PopularityTier = character.popularityTier ?? "moderate";
  const baseWeight = getCharacterBaseWeight(character.id);
  const scarcityBoost = baseWeight < 1 ? Math.min(5, Math.pow(1 / baseWeight, 0.85)) : 1;
  const tierBase = TIER_BASE_VALUE_GOLD[tierId] * scarcityBoost;
  const wishlistDemandGold = wishlistCount * 160;
  const supplyFactor = totalClaimed <= 3 ? 1.15 : totalClaimed <= 15 ? 1.0 : 0.9;

  const rawHigh = (tierBase + wishlistDemandGold) * supplyFactor;
  const rawMid = rawHigh * 1.45;
  const rawLow = rawHigh * 3.4;

  // Smoothly blend algorithmic baseline with real server sales as history grows
  const blend = (modelVal: number, realAvg: number | null): number => {
    if (realAvg == null) return roundToNearestTen(modelVal);
    const weight = Math.min(0.8, totalSales / (totalSales + 3));
    return roundToNearestTen(modelVal * (1 - weight) + realAvg * weight);
  };

  return {
    character,
    tierLabel: dropInfo.tierSpec.label,
    wishlistCount,
    totalGenerated,
    totalClaimed,
    dropRatePct: dropInfo.perThreeCardDropRate * 100,
    estimatedLowPrintGold: blend(rawLow, lowPrintAvgGold),
    estimatedMidPrintGold: blend(rawMid, midPrintAvgGold),
    estimatedHighPrintGold: blend(rawHigh, highPrintAvgGold),
    totalSales,
    avgSaleGold,
    minSaleGold,
    maxSaleGold,
    lowPrintAvgGold,
    midPrintAvgGold,
    highPrintAvgGold,
    recentSales,
    activeMarketCount: marketRow?.cnt ?? 0,
    lowestMarketAskGold: marketRow?.min_ask ?? null,
    activeAuctionCount: auctionRow?.cnt ?? 0,
    highestAuctionBidGold: auctionRow?.top_bid ?? null,
  };
}

export interface MostWishlistedEntry {
  rank: number;
  character: CharacterDef;
  wishlistCount: number;
  totalClaimed: number;
  estimatedLowPrintGold: number;
  estimatedHighPrintGold: number;
}

export function getMostWishlistedCharacters(
  db: KageraDatabase,
  limit = 15
): MostWishlistedEntry[] {
  const safeLimit = Math.max(1, Math.min(25, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT character_id, COUNT(*) AS wl_count
       FROM user_wishlists
       GROUP BY character_id
       ORDER BY wl_count DESC, character_id ASC
       LIMIT ?`
    )
    .all(safeLimit) as { character_id: string; wl_count: number }[];

  return rows.map((row, idx) => {
    const val = getCharacterMarketValue(db, row.character_id);
    return {
      rank: idx + 1,
      character: val.character,
      wishlistCount: row.wl_count,
      totalClaimed: val.totalClaimed,
      estimatedLowPrintGold: val.estimatedLowPrintGold,
      estimatedHighPrintGold: val.estimatedHighPrintGold,
    };
  });
}

export function getUserTransferHistory(
  db: KageraDatabase,
  userId: string,
  limit = 10
): TransferHistoryEntry[] {
  const safeLimit = Math.max(1, Math.min(25, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT id, kind, from_user_id, to_user_id, summary, created_at
       FROM transfer_history
       WHERE from_user_id = ? OR to_user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(userId, userId, safeLimit) as {
    id: string;
    kind: TransferHistoryKind;
    from_user_id: string;
    to_user_id: string;
    summary: string;
    created_at: number;
  }[];

  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    fromUserId: r.from_user_id,
    toUserId: r.to_user_id,
    summary: r.summary,
    createdAt: r.created_at,
  }));
}

import crypto from "node:crypto";
import {
  CHARACTERS,
  type CharacterDef,
  getCharacterById,
  getReleasedCharacters,
  isCharacterReleased,
} from "../web/data/characters";
import { FRAMES, type FrameId, type AuraId } from "../web/data/cosmetics";
import { CARD_GLOWS } from "../web/engine/cardGlows";
import { computeCardStats } from "../web/engine/cardStats";
import { OG_CODE_THRESHOLD, generateUniqueCardCode } from "../web/engine/codes";
import type { ItemSlug } from "../web/engine/economy";
import type { OwnedCard, StarTier } from "../web/engine/gacha";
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
  isCardInOpenTrade,
} from "./economyService";

// ---------------------------------------------------------------------------
// Constants & Specs
// ---------------------------------------------------------------------------

export const CLAN_CREATION_COST_GOLD = 5_000;
export const CLAN_CREATION_COST_TICKETS = 90;
export const CLAN_CREATION_COST_INK = 0;
export const CLAN_UPKEEP_PERIOD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const CLAN_UPKEEP_MAX_PREPAY_MS = 28 * 24 * 60 * 60 * 1000; // max 4 weeks banked

export const CLAN_CREST_IDS = [
  "kamon_pine",
  "kamon_crane",
  "kamon_eclipse",
  "kamon_katana",
  "kamon_lotus",
  "kamon_star",
] as const;

export type ClanCrestId = (typeof CLAN_CREST_IDS)[number];

export interface ClanLevelSpec {
  level: number;
  title: string;
  maxMembers: number;
  workGoldBonusPct: number;
  workInkBonus: number;
  auctionFeeDiscountPct: number;
  weeklyUpkeepGold: number;
  upgradeCostGold: number | null;
  upgradeCostInk: number | null;
}

export const CLAN_LEVEL_SPECS: readonly ClanLevelSpec[] = [
  {
    level: 1,
    title: "Initiate House",
    maxMembers: 8,
    workGoldBonusPct: 5,
    workInkBonus: 0,
    auctionFeeDiscountPct: 0,
    weeklyUpkeepGold: 300,
    upgradeCostGold: 1200,
    upgradeCostInk: 15,
  },
  {
    level: 2,
    title: "Gilded House",
    maxMembers: 12,
    workGoldBonusPct: 10,
    workInkBonus: 1,
    auctionFeeDiscountPct: 0,
    weeklyUpkeepGold: 600,
    upgradeCostGold: 2800,
    upgradeCostInk: 35,
  },
  {
    level: 3,
    title: "Sovereign Guild",
    maxMembers: 16,
    workGoldBonusPct: 15,
    workInkBonus: 1,
    auctionFeeDiscountPct: 10,
    weeklyUpkeepGold: 1100,
    upgradeCostGold: 5500,
    upgradeCostInk: 75,
  },
  {
    level: 4,
    title: "Imperial Order",
    maxMembers: 20,
    workGoldBonusPct: 20,
    workInkBonus: 2,
    auctionFeeDiscountPct: 15,
    weeklyUpkeepGold: 1900,
    upgradeCostGold: 10000,
    upgradeCostInk: 140,
  },
  {
    level: 5,
    title: "Celestial Dynasty",
    maxMembers: 25,
    workGoldBonusPct: 25,
    workInkBonus: 2,
    auctionFeeDiscountPct: 20,
    weeklyUpkeepGold: 3000,
    upgradeCostGold: null,
    upgradeCostInk: null,
  },
];

export function getClanLevelSpec(level: number): ClanLevelSpec {
  const clamped = Math.max(1, Math.min(CLAN_LEVEL_SPECS.length, Math.floor(level)));
  return CLAN_LEVEL_SPECS[clamped - 1];
}

// Card Auction constants
export const MIN_AUCTION_START_PRICE = 25;
export const MAX_AUCTION_START_PRICE = 5_000_000;
export const MIN_AUCTION_DURATION_MS = 10 * 60 * 1000; // 10 minutes
export const DEFAULT_AUCTION_DURATION_MS = 6 * 60 * 60 * 1000; // 6 hours
export const MAX_AUCTION_DURATION_MS = 72 * 60 * 60 * 1000; // 72 hours
export const MAX_ACTIVE_AUCTIONS_PER_USER = 5;
export const AUCTION_LISTING_FEE_RATE = 0.05; // 5% non-refundable listing fee sink
export const AUCTION_MIN_LISTING_FEE_GOLD = 25;
export const AUCTION_SETTLEMENT_TAX_RATE = 0.05; // 5% settlement tax burn
export const AUCTION_OVERTIME_WINDOW_MS = 2 * 60 * 1000; // 2-minute anti-snipe overtime
export const AUCTION_MIN_BID_INCREMENT_RATE = 0.05;
export const AUCTION_MIN_BID_INCREMENT_FLOOR = 25;

// Black Market constants
export const BLACK_MARKET_CYCLE_MS = 6 * 60 * 60 * 1000; // 6 hours per cycle
export const BLACK_MARKET_OVERTIME_WINDOW_MS = 2 * 60 * 1000; // 2-minute anti-snipe overtime
export const BLACK_MARKET_SLOTS = ["A", "B", "C", "D"] as const;
export type BlackMarketSlotLetter = (typeof BLACK_MARKET_SLOTS)[number];
export type BlackMarketCurrency = "gold" | "gems" | "ink_essence";

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------

export function getIsoWeekKey(now: number = Date.now()): string {
  const d = new Date(now);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function parseDurationMs(raw: string | null | undefined): number {
  if (!raw || !raw.trim()) return DEFAULT_AUCTION_DURATION_MS;
  const cleaned = raw.trim().toLowerCase();
  const match = /^(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)?$/.exec(
    cleaned
  );
  if (!match) {
    throw new EconomyError(
      400,
      `Invalid duration \`${raw}\`. Use formats like \`30m\`, \`6h\`, \`12h\`, or \`2d\` (10m – 72h).`
    );
  }
  const amount = Number(match[1]);
  const unit = match[2] ?? "h";
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new EconomyError(400, "Auction duration must be positive.");
  }
  let ms = amount * 60 * 60 * 1000;
  if (unit.startsWith("m")) ms = amount * 60 * 1000;
  else if (unit.startsWith("d")) ms = amount * 24 * 60 * 60 * 1000;
  const rounded = Math.round(ms);
  if (rounded < MIN_AUCTION_DURATION_MS || rounded > MAX_AUCTION_DURATION_MS) {
    throw new EconomyError(400, "Auction duration must be between 10 minutes (`10m`) and 72 hours (`72h`).");
  }
  return rounded;
}

export function formatShortTimeLeft(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSec = Math.ceil(clamped / 1000);
  if (totalSec <= 0) return "Ended";
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${remHours}h`;
  }
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatCurrencyLabel(currency: BlackMarketCurrency): string {
  if (currency === "gems") return "Gems";
  if (currency === "ink_essence") return "Ink Essence";
  return "Gold";
}

function getAllUsedCardCodes(db: KageraDatabase): Set<string> {
  const used = new Set<string>();
  const cardRows = db.prepare(`SELECT code FROM cards`).all() as { code: string }[];
  for (const r of cardRows) used.add(r.code);
  const dropRows = db.prepare(`SELECT code FROM active_drop_slots`).all() as { code: string }[];
  for (const r of dropRows) used.add(r.code);
  return used;
}

function allocateNextPrintNumberDirect(db: KageraDatabase, characterId: string): number {
  db.prepare(
    `INSERT INTO character_print_counters (character_id, next_print) VALUES (?, 1)
     ON CONFLICT(character_id) DO UPDATE SET next_print = next_print + 1`
  ).run(characterId);

  const row = db
    .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
    .get(characterId) as { next_print: number };
  return row.next_print;
}

function getGlobalDropsCounter(db: KageraDatabase): number {
  const row = db
    .prepare(`SELECT value FROM global_meta WHERE key = 'total_drops_issued'`)
    .get() as { value: number } | undefined;
  return row ? Math.max(0, Number(row.value) || 0) : 0;
}

function setGlobalDropsCounter(db: KageraDatabase, count: number): void {
  db.prepare(
    `INSERT INTO global_meta (key, value) VALUES ('total_drops_issued', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(Math.max(0, Math.floor(count)));
}

function isCardListedOnMarketDirect(db: KageraDatabase, cardCode: string): boolean {
  const row = db
    .prepare(`SELECT 1 FROM market_listings WHERE card_code = ? AND status = 'active'`)
    .get(cardCode);
  return Boolean(row);
}

/**
 * Security Escrow Guard: returns true if a card is locked inside an active player auction.
 * Checked across burn, trade, gift, lock, marketplace listing, and job board assignment.
 */
export function isCardInActiveAuction(db: KageraDatabase, cardCode: string): boolean {
  const row = db
    .prepare(`SELECT 1 FROM card_auctions WHERE LOWER(card_code) = LOWER(?) AND status = 'active'`)
    .get(cardCode);
  return Boolean(row);
}

// ---------------------------------------------------------------------------
// 1. COLLECTOR CLANS (kclan)
// ---------------------------------------------------------------------------

interface ClanRow {
  id: string;
  name: string;
  tag: string;
  crest_emblem: string;
  leader_id: string;
  level: number;
  treasury_gold: number;
  treasury_ink: number;
  weekly_drops: number;
  week_key: string;
  upkeep_paid_until: number;
  created_at: number;
  updated_at: number;
}

interface ClanMemberRow {
  clan_id: string;
  user_id: string;
  role: "leader" | "officer" | "member";
  contributed_gold: number;
  contributed_ink: number;
  total_contrib_pts: number;
  weekly_drops: number;
  week_key: string;
  joined_at: number;
}

export interface ClanMemberSummary {
  userId: string;
  role: "leader" | "officer" | "member";
  contributedGold: number;
  contributedInk: number;
  totalContribPts: number;
  weeklyDrops: number;
  topEffort: number;
  joinedAt: number;
}

export interface ClanActivePerks {
  clanId: string;
  clanName: string;
  clanTag: string;
  crestEmblem: ClanCrestId;
  level: number;
  levelTitle: string;
  upkeepActive: boolean;
  workGoldBonusPct: number;
  workInkBonus: number;
  auctionFeeDiscountPct: number;
}

export interface ClanSummary {
  id: string;
  name: string;
  tag: string;
  crestEmblem: ClanCrestId;
  leaderId: string;
  level: number;
  levelTitle: string;
  maxMembers: number;
  memberCount: number;
  treasuryGold: number;
  treasuryInk: number;
  weeklyDrops: number;
  weekKey: string;
  pooledEffort: number;
  clanScore: number;
  upkeepPaidUntil: number;
  upkeepActive: boolean;
  weeklyUpkeepGold: number;
  upgradeCostGold: number | null;
  upgradeCostInk: number | null;
  perks: ClanActivePerks;
  members: ClanMemberSummary[];
  createdAt: number;
}

export interface ClanLeaderboardEntry {
  rank: number;
  clanId: string;
  name: string;
  tag: string;
  crestEmblem: ClanCrestId;
  level: number;
  memberCount: number;
  maxMembers: number;
  pooledEffort: number;
  weeklyDrops: number;
  clanScore: number;
  upkeepActive: boolean;
}

function normalizeClanName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (cleaned.length < 3 || cleaned.length > 26) {
    throw new EconomyError(400, "Clan name must be between 3 and 26 characters.");
  }
  if (!/^[a-zA-Z0-9 '\-_]+$/.test(cleaned)) {
    throw new EconomyError(
      400,
      "Clan name can only contain letters, numbers, spaces, hyphens, apostrophes, and underscores."
    );
  }
  return cleaned;
}

function normalizeClanTag(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length < 2 || cleaned.length > 5) {
    throw new EconomyError(400, "Clan tag must be 2 to 5 alphanumeric characters (e.g. `KGR`, `VOID`).");
  }
  return cleaned;
}

function computeMemberTopEffort(db: KageraDatabase, userId: string): number {
  const rows = db
    .prepare(
      `SELECT
         c.code,
         c.character_id,
         c.print_number,
         c.stars,
         c.is_natural_mint,
         cf.preset_id AS frame_preset_id,
         c.morph_preset_id,
         ca.preset_id AS aura_preset_id,
         c.art_finish,
         c.dropped_at,
         COALESCE(c.is_awakened, 0) AS is_awakened,
         COALESCE(c.awakened_tier, 0) AS awakened_tier,
         COALESCE(cb.bond_level, 0) AS bond_level
       FROM cards c
       LEFT JOIN cosmetic_instances cf ON cf.id = c.frame_instance_id
       LEFT JOIN cosmetic_instances ca ON ca.id = c.aura_instance_id
       LEFT JOIN card_bonds cb ON cb.card_code = c.code
       WHERE c.owner_id = ?`
    )
    .all(userId) as {
    code: string;
    character_id: string;
    print_number: number;
    stars: number;
    is_natural_mint: number;
    frame_preset_id: string | null;
    morph_preset_id: string | null;
    aura_preset_id: string | null;
    art_finish: string;
    dropped_at: number;
    is_awakened: number;
    awakened_tier: number;
    bond_level: number;
  }[];

  if (rows.length === 0) return 0;

  const efforts = rows.map((r) => {
    const hydratedCard: OwnedCard = {
      code: r.code,
      characterId: r.character_id,
      printNumber: r.print_number,
      stars: r.stars as StarTier,
      isNaturalMint: r.is_natural_mint === 1,
      frameInstanceId: r.frame_preset_id ? `tmp_f_${r.code}` : null,
      auraInstanceId: r.aura_preset_id ? `tmp_a_${r.code}` : null,
      cosmetics: {
        frame: (r.frame_preset_id as FrameId) ?? "common_silver",
        morph: (r.morph_preset_id as OwnedCard["cosmetics"]["morph"]) ?? "default_silver",
        aura: (r.aura_preset_id as AuraId) ?? "none",
        artFinish: r.art_finish as OwnedCard["cosmetics"]["artFinish"],
      },
      droppedAt: r.dropped_at,
      bondLevel: r.bond_level,
      isAwakened: r.is_awakened === 1,
      awakenedTier: r.awakened_tier,
    };
    return computeCardStats(hydratedCard).effort;
  });

  efforts.sort((a, b) => b - a);
  return efforts.slice(0, 5).reduce((sum, e) => sum + e, 0);
}

function buildClanSummary(db: KageraDatabase, row: ClanRow, now: number): ClanSummary {
  const currentWeek = getIsoWeekKey(now);
  const spec = getClanLevelSpec(row.level);
  const upkeepActive = row.upkeep_paid_until > now;
  const effectiveWeeklyDrops = row.week_key === currentWeek ? row.weekly_drops : 0;

  const memberRows = db
    .prepare(
      `SELECT clan_id, user_id, role, contributed_gold, contributed_ink,
              COALESCE(total_contrib_pts, 0) AS total_contrib_pts,
              weekly_drops, week_key, joined_at
       FROM clan_members
       WHERE clan_id = ?
       ORDER BY total_contrib_pts DESC, contributed_gold DESC, joined_at ASC`
    )
    .all(row.id) as ClanMemberRow[];

  let pooledEffort = 0;
  const members: ClanMemberSummary[] = memberRows.map((m) => {
    const topEffort = computeMemberTopEffort(db, m.user_id);
    pooledEffort += topEffort;
    return {
      userId: m.user_id,
      role: m.role,
      contributedGold: m.contributed_gold,
      contributedInk: m.contributed_ink,
      totalContribPts: m.total_contrib_pts ?? 0,
      weeklyDrops: m.week_key === currentWeek ? m.weekly_drops : 0,
      topEffort,
      joinedAt: m.joined_at,
    };
  });

  // Rank Clan Contributors by real ongoing Clan Contributions over time (donations, drops, shifts, crafts & war points)
  members.sort((a, b) => {
    if (b.totalContribPts !== a.totalContribPts) return b.totalContribPts - a.totalContribPts;
    if (b.contributedGold !== a.contributedGold) return b.contributedGold - a.contributedGold;
    if (b.weeklyDrops !== a.weeklyDrops) return b.weeklyDrops - a.weeklyDrops;
    return a.joinedAt - b.joinedAt;
  });

  const clanScore = pooledEffort + effectiveWeeklyDrops * 35 + row.level * 250;
  const crestEmblem = (CLAN_CREST_IDS.includes(row.crest_emblem as ClanCrestId)
    ? row.crest_emblem
    : "kamon_pine") as ClanCrestId;

  const perks: ClanActivePerks = {
    clanId: row.id,
    clanName: row.name,
    clanTag: row.tag,
    crestEmblem,
    level: row.level,
    levelTitle: spec.title,
    upkeepActive,
    workGoldBonusPct: upkeepActive ? spec.workGoldBonusPct : 0,
    workInkBonus: upkeepActive ? spec.workInkBonus : 0,
    auctionFeeDiscountPct: upkeepActive ? spec.auctionFeeDiscountPct : 0,
  };

  return {
    id: row.id,
    name: row.name,
    tag: row.tag,
    crestEmblem,
    leaderId: row.leader_id,
    level: row.level,
    levelTitle: spec.title,
    maxMembers: spec.maxMembers,
    memberCount: members.length,
    treasuryGold: row.treasury_gold,
    treasuryInk: row.treasury_ink,
    weeklyDrops: effectiveWeeklyDrops,
    weekKey: currentWeek,
    pooledEffort,
    clanScore,
    upkeepPaidUntil: row.upkeep_paid_until,
    upkeepActive,
    weeklyUpkeepGold: spec.weeklyUpkeepGold,
    upgradeCostGold: spec.upgradeCostGold,
    upgradeCostInk: spec.upgradeCostInk,
    perks,
    members,
    createdAt: row.created_at,
  };
}

export function getClanActivePerksForUser(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): ClanActivePerks | null {
  const row = db
    .prepare(
      `SELECT c.id, c.name, c.tag, c.crest_emblem, c.level, c.upkeep_paid_until
       FROM clan_members cm
       JOIN clans c ON c.id = cm.clan_id
       WHERE cm.user_id = ?`
    )
    .get(userId) as
    | {
        id: string;
        name: string;
        tag: string;
        crest_emblem: string;
        level: number;
        upkeep_paid_until: number;
      }
    | undefined;

  if (!row) return null;
  const spec = getClanLevelSpec(row.level);
  const upkeepActive = row.upkeep_paid_until > now;
  const crestEmblem = (CLAN_CREST_IDS.includes(row.crest_emblem as ClanCrestId)
    ? row.crest_emblem
    : "kamon_pine") as ClanCrestId;

  return {
    clanId: row.id,
    clanName: row.name,
    clanTag: row.tag,
    crestEmblem,
    level: row.level,
    levelTitle: spec.title,
    upkeepActive,
    workGoldBonusPct: upkeepActive ? spec.workGoldBonusPct : 0,
    workInkBonus: upkeepActive ? spec.workInkBonus : 0,
    auctionFeeDiscountPct: upkeepActive ? spec.auctionFeeDiscountPct : 0,
  };
}

export function getUserClanSummary(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): ClanSummary | null {
  const row = db
    .prepare(
      `SELECT c.*
       FROM clan_members cm
       JOIN clans c ON c.id = cm.clan_id
       WHERE cm.user_id = ?`
    )
    .get(userId) as ClanRow | undefined;

  if (!row) return null;
  return buildClanSummary(db, row, now);
}

export function getClanByQuery(
  db: KageraDatabase,
  query: string,
  now: number = Date.now()
): ClanSummary | null {
  const cleaned = query.trim();
  if (!cleaned) return null;
  const row = db
    .prepare(
      `SELECT * FROM clans
       WHERE LOWER(tag) = LOWER(?) OR LOWER(name) = LOWER(?) OR LOWER(id) = LOWER(?)
       LIMIT 1`
    )
    .get(cleaned, cleaned, cleaned) as ClanRow | undefined;
  if (!row) return null;
  return buildClanSummary(db, row, now);
}

export function createClanTx(
  db: KageraDatabase,
  leaderId: string = DEFAULT_PLAYER_ID,
  rawTag: string,
  rawName: string,
  crestEmblem: ClanCrestId = "kamon_pine",
  now: number = Date.now()
): ClanSummary {
  const tag = normalizeClanTag(rawTag);
  const name = normalizeClanName(rawName);
  const safeCrest: ClanCrestId = CLAN_CREST_IDS.includes(crestEmblem) ? crestEmblem : "kamon_pine";

  const tx = db.transaction(() => {
    ensureUserExists(db, leaderId, now);

    const existingMembership = db
      .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
      .get(leaderId) as { clan_id: string } | undefined;
    if (existingMembership) {
      throw new EconomyError(409, "You already belong to a Clan. Leave your current Clan first (`kclan leave`).");
    }

    const conflict = db
      .prepare(`SELECT tag, name FROM clans WHERE LOWER(tag) = LOWER(?) OR LOWER(name) = LOWER(?)`)
      .get(tag, name) as { tag: string; name: string } | undefined;
    if (conflict) {
      throw new EconomyError(409, `A Clan with tag [${conflict.tag}] or name "${conflict.name}" already exists.`);
    }

    // Anti-inflation sink: founding a Clan burns 5,000 Gold + 90 Drop Tickets
    consumeItemQty(db, leaderId, "gold", CLAN_CREATION_COST_GOLD, "Gold");
    consumeItemQty(db, leaderId, "tickets", CLAN_CREATION_COST_TICKETS, "Drop Tickets");
    if (CLAN_CREATION_COST_INK > 0) {
      consumeItemQty(db, leaderId, "ink_essence", CLAN_CREATION_COST_INK, "Ink Essence");
    }

    const clanId = `cln_${crypto.randomBytes(4).toString("hex")}`;
    const weekKey = getIsoWeekKey(now);
    const upkeepUntil = now + CLAN_UPKEEP_PERIOD_MS;

    db.prepare(
      `INSERT INTO clans (
         id, name, tag, crest_emblem, leader_id, level,
         treasury_gold, treasury_ink, weekly_drops, week_key,
         upkeep_paid_until, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?, ?, ?)`
    ).run(clanId, name, tag, safeCrest, leaderId, weekKey, upkeepUntil, now, now);

    const founderPts = Math.floor(CLAN_CREATION_COST_GOLD / 10);
    db.prepare(
      `INSERT INTO clan_members (
         clan_id, user_id, role, contributed_gold, contributed_ink, total_contrib_pts, weekly_drops, week_key, joined_at
       ) VALUES (?, ?, 'leader', ?, ?, ?, 0, ?, ?)`
    ).run(clanId, leaderId, CLAN_CREATION_COST_GOLD, CLAN_CREATION_COST_INK, founderPts, weekKey, now);

    return clanId;
  });

  const clanId = tx();
  const row = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(clanId) as ClanRow;
  return buildClanSummary(db, row, now);
}

export function joinClanTx(
  db: KageraDatabase,
  userId: string,
  tagOrName: string,
  now: number = Date.now()
): ClanSummary {
  const cleaned = tagOrName.trim();
  if (!cleaned) {
    throw new EconomyError(400, "Specify a Clan tag or name to join (e.g. `kclan join KGR`).");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);

    const existingMembership = db
      .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
      .get(userId) as { clan_id: string } | undefined;
    if (existingMembership) {
      throw new EconomyError(409, "You already belong to a Clan. Leave it first (`kclan leave`).");
    }

    const clan = db
      .prepare(`SELECT * FROM clans WHERE LOWER(tag) = LOWER(?) OR LOWER(name) = LOWER(?) LIMIT 1`)
      .get(cleaned, cleaned) as ClanRow | undefined;
    if (!clan) {
      throw new EconomyError(404, `No Clan found matching \`${cleaned}\`.`);
    }

    const spec = getClanLevelSpec(clan.level);
    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM clan_members WHERE clan_id = ?`)
      .get(clan.id) as { cnt: number };
    if (countRow.cnt >= spec.maxMembers) {
      throw new EconomyError(
        409,
        `Clan **[${clan.tag}] ${clan.name}** is full (${countRow.cnt}/${spec.maxMembers} members).`
      );
    }

    const weekKey = getIsoWeekKey(now);
    db.prepare(
      `INSERT INTO clan_members (
         clan_id, user_id, role, contributed_gold, contributed_ink, weekly_drops, week_key, joined_at
       ) VALUES (?, ?, 'member', 0, 0, 0, ?, ?)`
    ).run(clan.id, userId, weekKey, now);

    db.prepare(`UPDATE clans SET updated_at = ? WHERE id = ?`).run(now, clan.id);
    return clan.id;
  });

  const clanId = tx();
  const row = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(clanId) as ClanRow;
  return buildClanSummary(db, row, now);
}

export function leaveClanTx(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): { clanName: string; clanTag: string; disbanded: boolean; newLeaderId: string | null } {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const membership = db
      .prepare(`SELECT clan_id, role FROM clan_members WHERE user_id = ?`)
      .get(userId) as { clan_id: string; role: string } | undefined;
    if (!membership) {
      throw new EconomyError(404, "You do not belong to any Clan.");
    }

    const clan = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(membership.clan_id) as ClanRow;
    db.prepare(`DELETE FROM clan_members WHERE clan_id = ? AND user_id = ?`).run(clan.id, userId);

    const remaining = db
      .prepare(
        `SELECT user_id FROM clan_members
         WHERE clan_id = ?
         ORDER BY CASE role WHEN 'officer' THEN 0 ELSE 1 END, contributed_gold DESC, joined_at ASC`
      )
      .all(clan.id) as { user_id: string }[];

    if (remaining.length === 0) {
      db.prepare(`DELETE FROM clans WHERE id = ?`).run(clan.id);
      return { clanName: clan.name, clanTag: clan.tag, disbanded: true, newLeaderId: null };
    }

    let newLeaderId: string | null = null;
    if (clan.leader_id === userId) {
      newLeaderId = remaining[0].user_id;
      db.prepare(`UPDATE clan_members SET role = 'leader' WHERE clan_id = ? AND user_id = ?`).run(
        clan.id,
        newLeaderId
      );
      db.prepare(`UPDATE clans SET leader_id = ?, updated_at = ? WHERE id = ?`).run(
        newLeaderId,
        now,
        clan.id
      );
    } else {
      db.prepare(`UPDATE clans SET updated_at = ? WHERE id = ?`).run(now, clan.id);
    }

    return { clanName: clan.name, clanTag: clan.tag, disbanded: false, newLeaderId };
  });

  return tx();
}

export function donateToClanTx(
  db: KageraDatabase,
  userId: string,
  goldAmount: number,
  inkAmount: number = 0,
  now: number = Date.now()
): { clan: ClanSummary; donatedGold: number; donatedInk: number } {
  const safeGold = Math.max(0, Math.floor(goldAmount));
  const safeInk = Math.max(0, Math.floor(inkAmount));
  if (safeGold === 0 && safeInk === 0) {
    throw new EconomyError(400, "Specify a positive amount of Gold or Ink Essence to donate.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const membership = db
      .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
      .get(userId) as { clan_id: string } | undefined;
    if (!membership) {
      throw new EconomyError(404, "You must join or create a Clan before donating.");
    }

    if (safeGold > 0) consumeItemQty(db, userId, "gold", safeGold, "Gold");
    if (safeInk > 0) consumeItemQty(db, userId, "ink_essence", safeInk, "Ink Essence");

    db.prepare(
      `UPDATE clans
       SET treasury_gold = treasury_gold + ?, treasury_ink = treasury_ink + ?, updated_at = ?
       WHERE id = ?`
    ).run(safeGold, safeInk, now, membership.clan_id);

    const donatePts = (safeGold > 0 ? Math.max(1, Math.floor(safeGold / 10)) : 0) + safeInk * 5;
    db.prepare(
      `UPDATE clan_members
       SET contributed_gold = contributed_gold + ?,
           contributed_ink = contributed_ink + ?,
           total_contrib_pts = total_contrib_pts + ?
       WHERE clan_id = ? AND user_id = ?`
    ).run(safeGold, safeInk, donatePts, membership.clan_id, userId);

    return membership.clan_id;
  });

  const clanId = tx();
  const row = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(clanId) as ClanRow;
  return {
    clan: buildClanSummary(db, row, now),
    donatedGold: safeGold,
    donatedInk: safeInk,
  };
}

export function payClanUpkeepTx(
  db: KageraDatabase,
  actorId: string,
  now: number = Date.now()
): { clan: ClanSummary; goldBurned: number } {
  const tx = db.transaction(() => {
    ensureUserExists(db, actorId, now);
    const membership = db
      .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
      .get(actorId) as { clan_id: string } | undefined;
    if (!membership) {
      throw new EconomyError(404, "You are not in a Clan.");
    }

    const clan = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(membership.clan_id) as ClanRow;
    const spec = getClanLevelSpec(clan.level);
    const baseUntil = Math.max(now, clan.upkeep_paid_until);
    if (baseUntil + CLAN_UPKEEP_PERIOD_MS > now + CLAN_UPKEEP_MAX_PREPAY_MS + 1000) {
      throw new EconomyError(400, "Clan upkeep is already prepaid to the maximum 4-week reserve.");
    }
    if (clan.treasury_gold < spec.weeklyUpkeepGold) {
      throw new EconomyError(
        400,
        `Clan Treasury needs **${spec.weeklyUpkeepGold.toLocaleString()} Gold** for weekly upkeep (current: ${clan.treasury_gold.toLocaleString()} Gold). Donate first with \`kclan donate <gold>\`.`
      );
    }

    const nextUntil = baseUntil + CLAN_UPKEEP_PERIOD_MS;
    db.prepare(
      `UPDATE clans
       SET treasury_gold = treasury_gold - ?, upkeep_paid_until = ?, updated_at = ?
       WHERE id = ?`
    ).run(spec.weeklyUpkeepGold, nextUntil, now, clan.id);

    db.prepare(
      `UPDATE clan_members
       SET total_contrib_pts = total_contrib_pts + 25
       WHERE clan_id = ? AND user_id = ?`
    ).run(clan.id, actorId);

    return { clanId: clan.id, goldBurned: spec.weeklyUpkeepGold };
  });

  const { clanId, goldBurned } = tx();
  const row = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(clanId) as ClanRow;
  return { clan: buildClanSummary(db, row, now), goldBurned };
}

export function upgradeClanTx(
  db: KageraDatabase,
  actorId: string,
  now: number = Date.now()
): { clan: ClanSummary; newLevel: number; goldBurned: number; inkBurned: number } {
  const tx = db.transaction(() => {
    ensureUserExists(db, actorId, now);
    const membership = db
      .prepare(`SELECT clan_id, role FROM clan_members WHERE user_id = ?`)
      .get(actorId) as { clan_id: string; role: string } | undefined;
    if (!membership) {
      throw new EconomyError(404, "You are not in a Clan.");
    }
    if (membership.role !== "leader") {
      throw new EconomyError(403, "Only the Clan Leader can upgrade the Clan tier.");
    }

    const clan = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(membership.clan_id) as ClanRow;
    const spec = getClanLevelSpec(clan.level);
    if (spec.upgradeCostGold === null || spec.upgradeCostInk === null) {
      throw new EconomyError(400, `**[${clan.tag}] ${clan.name}** is already at Max Level (Lv.5 Celestial Dynasty).`);
    }

    if (clan.treasury_gold < spec.upgradeCostGold || clan.treasury_ink < spec.upgradeCostInk) {
      throw new EconomyError(
        400,
        `Upgrade to Lv.${clan.level + 1} requires **${spec.upgradeCostGold.toLocaleString()} Gold** and **${spec.upgradeCostInk} Ink Essence** in the Clan Treasury (currently ${clan.treasury_gold.toLocaleString()} Gold · ${clan.treasury_ink} Ink).`
      );
    }

    const nextLevel = clan.level + 1;
    db.prepare(
      `UPDATE clans
       SET level = ?, treasury_gold = treasury_gold - ?, treasury_ink = treasury_ink - ?, updated_at = ?
       WHERE id = ?`
    ).run(nextLevel, spec.upgradeCostGold, spec.upgradeCostInk, now, clan.id);

    db.prepare(
      `UPDATE clan_members
       SET total_contrib_pts = total_contrib_pts + 50
       WHERE clan_id = ? AND user_id = ?`
    ).run(clan.id, actorId);

    return {
      clanId: clan.id,
      newLevel: nextLevel,
      goldBurned: spec.upgradeCostGold,
      inkBurned: spec.upgradeCostInk,
    };
  });

  const { clanId, newLevel, goldBurned, inkBurned } = tx();
  const row = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(clanId) as ClanRow;
  return { clan: buildClanSummary(db, row, now), newLevel, goldBurned, inkBurned };
}

export function setClanCrestTx(
  db: KageraDatabase,
  actorId: string,
  crest: ClanCrestId,
  now: number = Date.now()
): ClanSummary {
  if (!CLAN_CREST_IDS.includes(crest)) {
    throw new EconomyError(
      400,
      `Invalid crest. Choose from: ${CLAN_CREST_IDS.map((c) => `\`${c.replace("kamon_", "")}\``).join(", ")}.`
    );
  }
  const tx = db.transaction(() => {
    const membership = db
      .prepare(`SELECT clan_id, role FROM clan_members WHERE user_id = ?`)
      .get(actorId) as { clan_id: string; role: string } | undefined;
    if (!membership) throw new EconomyError(404, "You are not in a Clan.");
    if (membership.role !== "leader") throw new EconomyError(403, "Only the Clan Leader can change the Clan crest.");
    db.prepare(`UPDATE clans SET crest_emblem = ?, updated_at = ? WHERE id = ?`).run(
      crest,
      now,
      membership.clan_id
    );
    return membership.clan_id;
  });
  const clanId = tx();
  const row = db.prepare(`SELECT * FROM clans WHERE id = ?`).get(clanId) as ClanRow;
  return buildClanSummary(db, row, now);
}

/**
 * Called atomically inside performThreeCardDropTx to credit weekly Clan Drop pooling.
 */
export function recordClanDropActivity(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): void {
  const membership = db
    .prepare(`SELECT clan_id, week_key FROM clan_members WHERE user_id = ?`)
    .get(userId) as { clan_id: string; week_key: string } | undefined;
  if (!membership) return;

  const currentWeek = getIsoWeekKey(now);
  if (membership.week_key === currentWeek) {
    db.prepare(
      `UPDATE clan_members
       SET weekly_drops = weekly_drops + 1,
           total_contrib_pts = total_contrib_pts + 10
       WHERE clan_id = ? AND user_id = ?`
    ).run(membership.clan_id, userId);
  } else {
    db.prepare(
      `UPDATE clan_members
       SET weekly_drops = 1,
           week_key = ?,
           total_contrib_pts = total_contrib_pts + 10
       WHERE clan_id = ? AND user_id = ?`
    ).run(currentWeek, membership.clan_id, userId);
  }

  const clan = db
    .prepare(`SELECT week_key FROM clans WHERE id = ?`)
    .get(membership.clan_id) as { week_key: string } | undefined;
  if (!clan) return;

  if (clan.week_key === currentWeek) {
    db.prepare(`UPDATE clans SET weekly_drops = weekly_drops + 1, updated_at = ? WHERE id = ?`).run(
      now,
      membership.clan_id
    );
  } else {
    db.prepare(`UPDATE clans SET weekly_drops = 1, week_key = ?, updated_at = ? WHERE id = ?`).run(
      currentWeek,
      now,
      membership.clan_id
    );
  }
}

export function getClanLeaderboard(
  db: KageraDatabase,
  limit: number = 10,
  now: number = Date.now()
): ClanLeaderboardEntry[] {
  const rows = db.prepare(`SELECT * FROM clans`).all() as ClanRow[];
  const summaries = rows.map((r) => buildClanSummary(db, r, now));
  summaries.sort((a, b) => b.clanScore - a.clanScore || b.pooledEffort - a.pooledEffort);

  return summaries.slice(0, Math.max(1, limit)).map((c, idx) => ({
    rank: idx + 1,
    clanId: c.id,
    name: c.name,
    tag: c.tag,
    crestEmblem: c.crestEmblem,
    level: c.level,
    memberCount: c.memberCount,
    maxMembers: c.maxMembers,
    pooledEffort: c.pooledEffort,
    weeklyDrops: c.weeklyDrops,
    clanScore: c.clanScore,
    upkeepActive: c.upkeepActive,
  }));
}

// ---------------------------------------------------------------------------
// 2. PLAYER-TO-PLAYER TIMED CARD AUCTIONS (kauction + kbid)
// ---------------------------------------------------------------------------

interface CardAuctionRow {
  id: string;
  card_code: string;
  seller_id: string;
  start_price: number;
  listing_fee_burned: number;
  current_bid: number;
  highest_bidder_id: string | null;
  bid_count: number;
  overtime_count: number;
  status: "active" | "settled" | "expired" | "cancelled";
  created_at: number;
  ends_at: number;
  settled_at: number | null;
}

export interface CardAuctionEntry {
  id: string;
  cardCode: string;
  sellerId: string;
  startPrice: number;
  listingFeeBurned: number;
  currentBid: number;
  minNextBid: number;
  highestBidderId: string | null;
  bidCount: number;
  overtimeCount: number;
  status: "active" | "settled" | "expired" | "cancelled";
  createdAt: number;
  endsAt: number;
  settledAt: number | null;
  card: OwnedCard;
}

export interface SettledAuctionReport {
  auctionId: string;
  cardCode: string;
  sellerId: string;
  winnerId: string | null;
  winningBid: number;
  sellerPayout: number;
  taxBurned: number;
  status: "settled" | "expired";
}

export function computeAuctionMinNextBid(startPrice: number, currentBid: number): number {
  if (currentBid <= 0) return startPrice;
  const increment = Math.max(
    AUCTION_MIN_BID_INCREMENT_FLOOR,
    Math.ceil(currentBid * AUCTION_MIN_BID_INCREMENT_RATE)
  );
  return currentBid + increment;
}

export function computeAuctionListingFee(startPrice: number, clanDiscountPct: number): number {
  const rawFee = Math.max(AUCTION_MIN_LISTING_FEE_GOLD, Math.ceil(startPrice * AUCTION_LISTING_FEE_RATE));
  const multiplier = Math.max(0.5, 1 - Math.max(0, clanDiscountPct) / 100);
  return Math.max(15, Math.ceil(rawFee * multiplier));
}

function hydrateAuctionRow(db: KageraDatabase, row: CardAuctionRow): CardAuctionEntry | null {
  const lookup = getCardByCode(db, row.card_code);
  if (!lookup) return null;
  return {
    id: row.id,
    cardCode: row.card_code,
    sellerId: row.seller_id,
    startPrice: row.start_price,
    listingFeeBurned: row.listing_fee_burned,
    currentBid: row.current_bid,
    minNextBid: computeAuctionMinNextBid(row.start_price, row.current_bid),
    highestBidderId: row.highest_bidder_id,
    bidCount: row.bid_count,
    overtimeCount: row.overtime_count,
    status: row.status,
    createdAt: row.created_at,
    endsAt: row.ends_at,
    settledAt: row.settled_at,
    card: lookup.card,
  };
}

function transferAuctionCardToWinnerInternal(
  db: KageraDatabase,
  cardCode: string,
  fromSellerId: string,
  toWinnerId: string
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

  if (!row || row.owner_id !== fromSellerId) {
    throw new EconomyError(409, `Escrow integrity failure: card [${cardCode}] missing from seller.`);
  }

  db.prepare(`DELETE FROM job_board_slots WHERE card_code = ?`).run(row.code);
  db.prepare(`DELETE FROM user_albums WHERE card_code = ?`).run(row.code);

  if (row.frame_instance_id) {
    db.prepare(`UPDATE cosmetic_instances SET owner_id = ? WHERE id = ?`).run(
      toWinnerId,
      row.frame_instance_id
    );
  }
  if (row.aura_instance_id) {
    db.prepare(`UPDATE cosmetic_instances SET owner_id = ? WHERE id = ?`).run(
      toWinnerId,
      row.aura_instance_id
    );
  }

  db.prepare(
    `UPDATE cards SET owner_id = ?, tag = NULL, is_locked = 0 WHERE code = ? AND owner_id = ?`
  ).run(toWinnerId, row.code, fromSellerId);
}

/**
 * Atomically settles all expired player card auctions:
 * - Winning bidder receives the card + equipped cosmetics; seller receives 95% Gold; 5% Gold is burned.
 * - Zero-bid auctions expire cleanly and release the card escrow lock.
 */
export function settleExpiredAuctionsTx(
  db: KageraDatabase,
  now: number = Date.now()
): SettledAuctionReport[] {
  const tx = db.transaction(() => {
    const expiredRows = db
      .prepare(
        `SELECT * FROM card_auctions
         WHERE status = 'active' AND ends_at <= ?
         ORDER BY ends_at ASC`
      )
      .all(now) as CardAuctionRow[];

    const settled: SettledAuctionReport[] = [];

    for (const row of expiredRows) {
      if (row.highest_bidder_id && row.current_bid > 0) {
        ensureUserExists(db, row.highest_bidder_id, now);
        ensureUserExists(db, row.seller_id, now);

        transferAuctionCardToWinnerInternal(db, row.card_code, row.seller_id, row.highest_bidder_id);

        const taxBurned = Math.floor(row.current_bid * AUCTION_SETTLEMENT_TAX_RATE);
        const sellerPayout = Math.max(1, row.current_bid - taxBurned);
        addItemQty(db, row.seller_id, "gold", sellerPayout);

        db.prepare(
          `UPDATE card_auctions SET status = 'settled', settled_at = ? WHERE id = ?`
        ).run(now, row.id);

        const settledCard = getCardByCode(db, row.card_code);
        if (settledCard) {
          const ch = getCharacterById(settledCard.card.characterId);
          recordCardSaleHistory(db, {
            id: `auc_${row.id}`,
            source: "auction",
            cardCode: settledCard.card.code,
            characterId: settledCard.card.characterId,
            printNumber: settledCard.card.printNumber,
            stars: settledCard.card.stars,
            priceGold: row.current_bid,
            sellerId: row.seller_id,
            buyerId: row.highest_bidder_id,
            soldAt: now,
          });
          recordTransferHistory(db, {
            id: `tx_auc_${row.id}`,
            kind: "auction",
            fromUserId: row.seller_id,
            toUserId: row.highest_bidder_id,
            summary: `Auction: ${ch.name} #${settledCard.card.printNumber} [${settledCard.card.code}] for ${row.current_bid.toLocaleString()} Gold`,
            createdAt: now,
          });
          recordCardTransferLegacy(db, settledCard.card.code, {
            eventType: "auction",
            fromUserId: row.seller_id,
            toUserId: row.highest_bidder_id,
            goldAmount: row.current_bid,
            note: `Won at Card Auction for ${row.current_bid.toLocaleString()}g`,
            now,
          });
        }

        settled.push({
          auctionId: row.id,
          cardCode: row.card_code,
          sellerId: row.seller_id,
          winnerId: row.highest_bidder_id,
          winningBid: row.current_bid,
          sellerPayout,
          taxBurned,
          status: "settled",
        });
      } else {
        db.prepare(
          `UPDATE card_auctions SET status = 'expired', settled_at = ? WHERE id = ?`
        ).run(now, row.id);

        settled.push({
          auctionId: row.id,
          cardCode: row.card_code,
          sellerId: row.seller_id,
          winnerId: null,
          winningBid: 0,
          sellerPayout: 0,
          taxBurned: 0,
          status: "expired",
        });
      }
    }

    return settled;
  });

  return tx();
}

export function createCardAuctionTx(
  db: KageraDatabase,
  sellerId: string = DEFAULT_PLAYER_ID,
  rawCardCode: string,
  startPriceGold: number,
  durationMs: number = DEFAULT_AUCTION_DURATION_MS,
  now: number = Date.now()
): { auction: CardAuctionEntry; listingFeeBurned: number; clanDiscountPct: number } {
  settleExpiredAuctionsTx(db, now);

  const cleanedCode = rawCardCode.trim();
  const safePrice = Math.floor(startPriceGold);
  if (!cleanedCode) {
    throw new EconomyError(400, "Specify a card code to auction.");
  }
  if (!Number.isFinite(safePrice) || safePrice < MIN_AUCTION_START_PRICE || safePrice > MAX_AUCTION_START_PRICE) {
    throw new EconomyError(
      400,
      `Start price must be between ${MIN_AUCTION_START_PRICE.toLocaleString()} and ${MAX_AUCTION_START_PRICE.toLocaleString()} Gold.`
    );
  }
  if (durationMs < MIN_AUCTION_DURATION_MS || durationMs > MAX_AUCTION_DURATION_MS) {
    throw new EconomyError(400, "Duration must be between 10 minutes and 72 hours.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, sellerId, now);

    const activeCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM card_auctions WHERE seller_id = ? AND status = 'active'`)
      .get(sellerId) as { cnt: number };
    if (activeCount.cnt >= MAX_ACTIVE_AUCTIONS_PER_USER) {
      throw new EconomyError(
        400,
        `You already have ${MAX_ACTIVE_AUCTIONS_PER_USER} active card auctions. Wait for one to finish first.`
      );
    }

    const lookup = getCardByCode(db, cleanedCode);
    if (!lookup || lookup.ownerId !== sellerId) {
      throw new EconomyError(404, `Card [${cleanedCode}] was not found in your collection.`);
    }
    if (lookup.card.isLocked) {
      throw new EconomyError(400, `Card [${lookup.card.code}] is locked. Unlock it before auctioning.`);
    }
    if (isCardListedOnMarketDirect(db, lookup.card.code)) {
      throw new EconomyError(409, `Card [${lookup.card.code}] is listed on the Marketplace. Cancel its listing first.`);
    }
    if (isCardInOpenTrade(db, lookup.card.code)) {
      throw new EconomyError(400, `Card [${lookup.card.code}] is offered in an open trade. Remove it first.`);
    }
    if (isCardInActiveAuction(db, lookup.card.code)) {
      throw new EconomyError(409, `Card [${lookup.card.code}] is already on the Auction House.`);
    }
    const inGiveaway = db
      .prepare(`SELECT 1 FROM giveaways WHERE LOWER(card_code) = LOWER(?) AND status = 'active'`)
      .get(lookup.card.code);
    if (inGiveaway) {
      throw new EconomyError(409, `Card [${lookup.card.code}] is currently escrowed in an active Giveaway.`);
    }

    // Apply Clan Lv.3-5 auction listing fee discount if upkeep is active
    const clanPerks = getClanActivePerksForUser(db, sellerId, now);
    const clanDiscountPct = clanPerks?.auctionFeeDiscountPct ?? 0;
    const listingFeeBurned = computeAuctionListingFee(safePrice, clanDiscountPct);

    // Non-refundable listing fee sink burned upfront
    consumeItemQty(db, sellerId, "gold", listingFeeBurned, "Gold (Auction Listing Fee)");

    // Pull card off job board & album while escrowed
    db.prepare(`DELETE FROM job_board_slots WHERE card_code = ?`).run(lookup.card.code);
    db.prepare(`DELETE FROM user_albums WHERE card_code = ?`).run(lookup.card.code);

    const id = `auc_${crypto.randomBytes(3).toString("hex")}`;
    const endsAt = now + durationMs;

    db.prepare(
      `INSERT INTO card_auctions (
         id, card_code, seller_id, start_price, listing_fee_burned,
         current_bid, highest_bidder_id, bid_count, overtime_count,
         status, created_at, ends_at
       ) VALUES (?, ?, ?, ?, ?, 0, NULL, 0, 0, 'active', ?, ?)`
    ).run(id, lookup.card.code, sellerId, safePrice, listingFeeBurned, now, endsAt);

    return { id, listingFeeBurned, clanDiscountPct };
  });

  const { id, listingFeeBurned, clanDiscountPct } = tx();
  const row = db.prepare(`SELECT * FROM card_auctions WHERE id = ?`).get(id) as CardAuctionRow;
  return {
    auction: hydrateAuctionRow(db, row)!,
    listingFeeBurned,
    clanDiscountPct,
  };
}

export function placeCardAuctionBidTx(
  db: KageraDatabase,
  bidderId: string,
  auctionIdOrCode: string,
  bidAmountGold: number,
  now: number = Date.now()
): {
  auction: CardAuctionEntry;
  previousBidderId: string | null;
  refundedAmount: number;
  overtimeTriggered: boolean;
} {
  settleExpiredAuctionsTx(db, now);

  const key = auctionIdOrCode.trim();
  const safeBid = Math.floor(bidAmountGold);
  if (!key) throw new EconomyError(400, "Specify an auction ID or card code to bid on.");
  if (!Number.isFinite(safeBid) || safeBid <= 0) {
    throw new EconomyError(400, "Bid amount must be a positive Gold value.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, bidderId, now);

    const row = db
      .prepare(
        `SELECT * FROM card_auctions
         WHERE status = 'active' AND (LOWER(id) = LOWER(?) OR LOWER(card_code) = LOWER(?))
         LIMIT 1`
      )
      .get(key, key) as CardAuctionRow | undefined;

    if (!row) {
      throw new EconomyError(404, `No active auction found for \`${key}\`.`);
    }
    if (row.ends_at <= now) {
      throw new EconomyError(400, `Auction \`${row.id}\` has already ended.`);
    }
    if (row.seller_id === bidderId) {
      throw new EconomyError(400, "You cannot bid on your own card auction.");
    }
    if (row.highest_bidder_id === bidderId) {
      throw new EconomyError(400, "You are already the highest bidder on this auction.");
    }

    const minNext = computeAuctionMinNextBid(row.start_price, row.current_bid);
    if (safeBid < minNext) {
      throw new EconomyError(
        400,
        `Minimum bid for \`${row.id}\` is **${minNext.toLocaleString()} Gold**.`
      );
    }

    // Atomic escrow deduction from new bidder
    consumeItemQty(db, bidderId, "gold", safeBid, "Gold");

    // Atomic 100% refund to outbid previous highest bidder
    const previousBidderId = row.highest_bidder_id;
    const refundedAmount = previousBidderId ? row.current_bid : 0;
    if (previousBidderId && refundedAmount > 0) {
      ensureUserExists(db, previousBidderId, now);
      addItemQty(db, previousBidderId, "gold", refundedAmount);
    }

    // Anti-snipe 2-minute overtime check
    let nextEndsAt = row.ends_at;
    let nextOvertime = row.overtime_count;
    let overtimeTriggered = false;
    if (row.ends_at - now < AUCTION_OVERTIME_WINDOW_MS) {
      nextEndsAt = now + AUCTION_OVERTIME_WINDOW_MS;
      nextOvertime += 1;
      overtimeTriggered = true;
    }

    db.prepare(
      `UPDATE card_auctions
       SET current_bid = ?, highest_bidder_id = ?, bid_count = bid_count + 1,
           ends_at = ?, overtime_count = ?
       WHERE id = ? AND status = 'active'`
    ).run(safeBid, bidderId, nextEndsAt, nextOvertime, row.id);

    return {
      auctionId: row.id,
      previousBidderId,
      refundedAmount,
      overtimeTriggered,
    };
  });

  const { auctionId, previousBidderId, refundedAmount, overtimeTriggered } = tx();
  const updatedRow = db.prepare(`SELECT * FROM card_auctions WHERE id = ?`).get(auctionId) as CardAuctionRow;
  return {
    auction: hydrateAuctionRow(db, updatedRow)!,
    previousBidderId,
    refundedAmount,
    overtimeTriggered,
  };
}

export function cancelCardAuctionTx(
  db: KageraDatabase,
  sellerId: string,
  auctionIdOrCode: string,
  now: number = Date.now()
): { auctionId: string; cardCode: string } {
  settleExpiredAuctionsTx(db, now);
  const key = auctionIdOrCode.trim();
  if (!key) throw new EconomyError(400, "Specify an auction ID or card code to cancel.");

  const tx = db.transaction(() => {
    const row = db
      .prepare(
        `SELECT * FROM card_auctions
         WHERE status = 'active' AND (LOWER(id) = LOWER(?) OR LOWER(card_code) = LOWER(?))
         LIMIT 1`
      )
      .get(key, key) as CardAuctionRow | undefined;

    if (!row) throw new EconomyError(404, `No active auction found for \`${key}\`.`);
    if (row.seller_id !== sellerId) {
      throw new EconomyError(403, "Only the seller can cancel this auction.");
    }
    if (row.bid_count > 0 || row.highest_bidder_id) {
      throw new EconomyError(
        400,
        `Auction \`${row.id}\` already has active bids and cannot be cancelled.`
      );
    }

    db.prepare(`UPDATE card_auctions SET status = 'cancelled', settled_at = ? WHERE id = ?`).run(
      now,
      row.id
    );
    return { auctionId: row.id, cardCode: row.card_code };
  });

  return tx();
}

export function getActiveCardAuctions(
  db: KageraDatabase,
  now: number = Date.now()
): CardAuctionEntry[] {
  settleExpiredAuctionsTx(db, now);
  const rows = db
    .prepare(
      `SELECT * FROM card_auctions
       WHERE status = 'active'
       ORDER BY ends_at ASC, created_at ASC`
    )
    .all() as CardAuctionRow[];

  const results: CardAuctionEntry[] = [];
  for (const row of rows) {
    const hydrated = hydrateAuctionRow(db, row);
    if (hydrated) results.push(hydrated);
  }
  return results;
}

// ---------------------------------------------------------------------------
// 3. GLOBAL BLACK MARKET (kbm + kbid <A-D> <amount>) — 100% Currency Burn Sink
// ---------------------------------------------------------------------------

interface BlackMarketRow {
  id: string;
  cycle_id: string;
  slot_letter: BlackMarketSlotLetter;
  slot_label: string;
  character_id: string;
  stars: number;
  print_number: number;
  frame_preset_id: string | null;
  aura_preset_id: string | null;
  currency: BlackMarketCurrency;
  min_bid: number;
  current_bid: number;
  highest_bidder_id: string | null;
  bid_count: number;
  overtime_count: number;
  status: "active" | "settled" | "expired";
  minted_card_code: string | null;
  created_at: number;
  ends_at: number;
  settled_at: number | null;
}

export interface BlackMarketSlotEntry {
  id: string;
  cycleId: string;
  slotLetter: BlackMarketSlotLetter;
  slotLabel: string;
  characterId: string;
  character: CharacterDef;
  stars: StarTier;
  printNumber: number;
  framePresetId: FrameId;
  auraPresetId: AuraId;
  currency: BlackMarketCurrency;
  minBid: number;
  currentBid: number;
  minNextBid: number;
  highestBidderId: string | null;
  bidCount: number;
  overtimeCount: number;
  status: "active" | "settled" | "expired";
  mintedCardCode: string | null;
  createdAt: number;
  endsAt: number;
  settledAt: number | null;
}

export interface SettledBlackMarketReport {
  slotId: string;
  slotLetter: BlackMarketSlotLetter;
  characterName: string;
  winnerId: string | null;
  winningBid: number;
  currency: BlackMarketCurrency;
  mintedCardCode: string | null;
  printNumber: number;
}

export function computeBlackMarketMinNextBid(
  currency: BlackMarketCurrency,
  minBid: number,
  currentBid: number
): number {
  if (currentBid <= 0) return minBid;
  const floor = currency === "gold" ? 50 : currency === "gems" ? 10 : 5;
  const increment = Math.max(floor, Math.ceil(currentBid * 0.05));
  return currentBid + increment;
}

function hydrateBlackMarketRow(row: BlackMarketRow): BlackMarketSlotEntry {
  const character = getCharacterById(row.character_id) ?? CHARACTERS[0];
  return {
    id: row.id,
    cycleId: row.cycle_id,
    slotLetter: row.slot_letter,
    slotLabel: row.slot_label,
    characterId: character.id,
    character,
    stars: Math.max(1, Math.min(5, row.stars)) as StarTier,
    printNumber: row.print_number,
    framePresetId: (row.frame_preset_id as FrameId) ?? "common_silver",
    auraPresetId: (row.aura_preset_id as AuraId) ?? "none",
    currency: row.currency,
    minBid: row.min_bid,
    currentBid: row.current_bid,
    minNextBid: computeBlackMarketMinNextBid(row.currency, row.min_bid, row.current_bid),
    highestBidderId: row.highest_bidder_id,
    bidCount: row.bid_count,
    overtimeCount: row.overtime_count,
    status: row.status,
    mintedCardCode: row.minted_card_code,
    createdAt: row.created_at,
    endsAt: row.ends_at,
    settledAt: row.settled_at,
  };
}

function pickFromPool<T>(pool: readonly T[], randomFn: () => number, fallback: T): T {
  if (pool.length === 0) return fallback;
  const idx = Math.floor(randomFn() * pool.length) % pool.length;
  return pool[idx];
}

function pickBlackMarketCuratedCosmetics(
  tier: "mythic" | "legendary" | "classic",
  randomFn: () => number
): { frameId: FrameId; auraId: AuraId } {
  const eligibleFrames = FRAMES.filter((f) => {
    if (f.maxGlobalSupply) return false; // Never duplicate 1-of-1 Sovereign Limited caps
    if (tier === "mythic") return f.id.startsWith("myth_");
    if (tier === "legendary") return f.id.startsWith("leg_") || f.id.startsWith("col_");
    return f.id.startsWith("cls_") || f.id.startsWith("leg_");
  });
  const frame = pickFromPool(eligibleFrames, randomFn, FRAMES[0]);

  const glowTier = tier === "mythic" ? "mythic" : tier === "legendary" ? "legendary" : "common";
  const eligibleGlows = CARD_GLOWS.filter((g) => g.tier === glowTier);
  const glow = pickFromPool(eligibleGlows, randomFn, CARD_GLOWS[0]);

  return {
    frameId: frame.id,
    auraId: glow ? glow.id : "none",
  };
}

function mintBlackMarketWonCardInternal(
  db: KageraDatabase,
  row: BlackMarketRow,
  winnerId: string,
  now: number
): string {
  const usedCodes = getAllUsedCardCodes(db);
  const dropCounter = getGlobalDropsCounter(db);
  const cardCode = generateUniqueCardCode(usedCodes, dropCounter, Math.random, OG_CODE_THRESHOLD);
  setGlobalDropsCounter(db, dropCounter + 1);

  let frameInstanceId: string | null = null;
  if (row.frame_preset_id && row.frame_preset_id !== "common_silver") {
    frameInstanceId = `bmf_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
       VALUES (?, ?, 'frame', ?, ?)`
    ).run(frameInstanceId, winnerId, row.frame_preset_id, now);
  }

  let auraInstanceId: string | null = null;
  if (row.aura_preset_id && row.aura_preset_id !== "none") {
    auraInstanceId = `bma_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
       VALUES (?, ?, 'aura', ?, ?)`
    ).run(auraInstanceId, winnerId, row.aura_preset_id, now);
  }

  db.prepare(
    `INSERT INTO cards (
       code, owner_id, character_id, print_number, stars, is_natural_mint,
       frame_instance_id, morph_preset_id, aura_instance_id, art_finish,
       dropped_at, dropped_by, grabbed_by, grabbed_at, tag, is_locked
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'default_silver', ?, 'natural', ?, 'black_market', ?, ?, 'blackmarket', 0)`
  ).run(
    cardCode,
    winnerId,
    row.character_id,
    row.print_number,
    row.stars,
    row.stars === 5 ? 1 : 0,
    frameInstanceId,
    auraInstanceId,
    now,
    winnerId,
    now
  );

  return cardCode;
}

export function settleExpiredBlackMarketTx(
  db: KageraDatabase,
  now: number = Date.now()
): SettledBlackMarketReport[] {
  const tx = db.transaction(() => {
    const expired = db
      .prepare(
        `SELECT * FROM black_market_slots
         WHERE status = 'active' AND ends_at <= ?
         ORDER BY slot_letter ASC`
      )
      .all(now) as BlackMarketRow[];

    const reports: SettledBlackMarketReport[] = [];

    for (const row of expired) {
      const ch = getCharacterById(row.character_id);
      if (row.highest_bidder_id && row.current_bid > 0) {
        ensureUserExists(db, row.highest_bidder_id, now);
        const cardCode = mintBlackMarketWonCardInternal(db, row, row.highest_bidder_id, now);
        // 100% of escrowed winning currency stays permanently burned (anti-inflation sink)
        db.prepare(
          `UPDATE black_market_slots
           SET status = 'settled', minted_card_code = ?, settled_at = ?
           WHERE id = ?`
        ).run(cardCode, now, row.id);

        if (row.currency === "gold") {
          recordCardSaleHistory(db, {
            id: `bm_${row.id}`,
            source: "black_market",
            cardCode,
            characterId: row.character_id,
            printNumber: row.print_number,
            stars: row.stars,
            priceGold: row.current_bid,
            sellerId: "BLACK_MARKET",
            buyerId: row.highest_bidder_id,
            soldAt: now,
          });
        }

        reports.push({
          slotId: row.id,
          slotLetter: row.slot_letter,
          characterName: ch?.name ?? row.character_id,
          winnerId: row.highest_bidder_id,
          winningBid: row.current_bid,
          currency: row.currency,
          mintedCardCode: cardCode,
          printNumber: row.print_number,
        });
      } else {
        db.prepare(
          `UPDATE black_market_slots SET status = 'expired', settled_at = ? WHERE id = ?`
        ).run(now, row.id);

        reports.push({
          slotId: row.id,
          slotLetter: row.slot_letter,
          characterName: ch?.name ?? row.character_id,
          winnerId: null,
          winningBid: 0,
          currency: row.currency,
          mintedCardCode: null,
          printNumber: row.print_number,
        });
      }
    }

    return reports;
  });

  return tx();
}

function spawnFreshBlackMarketCycleInternal(
  db: KageraDatabase,
  now: number,
  randomFn: () => number
): void {
  const cycleId = `bm_${Math.floor(now / 1000)}_${crypto.randomBytes(2).toString("hex")}`;
  const endsAt = now + BLACK_MARKET_CYCLE_MS;

  const releasedRoster = getReleasedCharacters(now);
  const safeFallbackPool = releasedRoster.length > 0 ? releasedRoster : CHARACTERS;

  const ultraPopularPool = releasedRoster.filter(
    (c) => c.popularityTier === "ultra_popular" || c.popularityTier === "popular"
  );
  const multiversePool = releasedRoster.filter(
    (c) => c.mediaOrigin === "manhwa" || c.mediaOrigin === "comics" || c.mediaOrigin === "manga"
  );
  const obscurePool = releasedRoster.filter(
    (c) => c.popularityTier === "unpopular" || c.popularityTier === "very_unpopular"
  );

  const usedIds = new Set<string>();
  const pickDistinct = (pool: readonly CharacterDef[]): CharacterDef => {
    const filtered = pool.filter((c) => !usedIds.has(c.id));
    const chosen = pickFromPool(
      filtered.length > 0 ? filtered : safeFallbackPool,
      randomFn,
      safeFallbackPool[0]
    );
    usedIds.add(chosen.id);
    return chosen;
  };

  const charA = pickDistinct(ultraPopularPool);
  const charB = pickDistinct(ultraPopularPool);
  const charC = pickDistinct(multiversePool);
  const charD = pickDistinct(obscurePool);

  const cosA = pickBlackMarketCuratedCosmetics("mythic", randomFn);
  const cosB = pickBlackMarketCuratedCosmetics("legendary", randomFn);
  const cosC = pickBlackMarketCuratedCosmetics("legendary", randomFn);
  const cosD = pickBlackMarketCuratedCosmetics("classic", randomFn);

  const specs: {
    letter: BlackMarketSlotLetter;
    label: string;
    character: CharacterDef;
    stars: StarTier;
    frameId: FrameId;
    auraId: AuraId;
    currency: BlackMarketCurrency;
    minBid: number;
  }[] = [
    {
      letter: "A",
      label: "Sovereign Vault · 5★ Mythic",
      character: charA,
      stars: 5,
      frameId: cosA.frameId,
      auraId: cosA.auraId,
      currency: "gems",
      minBid: 120,
    },
    {
      letter: "B",
      label: "Collector Prime · Framed",
      character: charB,
      stars: 5,
      frameId: cosB.frameId,
      auraId: "none",
      currency: "gold",
      minBid: 1500,
    },
    {
      letter: "C",
      label: "Multiverse Atelier · Glowed",
      character: charC,
      stars: 4,
      frameId: cosC.frameId,
      auraId: cosC.auraId,
      currency: "ink_essence",
      minBid: 45,
    },
    {
      letter: "D",
      label: "Hidden Reliquary · Vault Print",
      character: charD,
      stars: 5,
      frameId: cosD.frameId,
      auraId: cosD.auraId,
      currency: "gold",
      minBid: 650,
    },
  ];

  const insert = db.prepare(
    `INSERT INTO black_market_slots (
       id, cycle_id, slot_letter, slot_label, character_id, stars, print_number,
       frame_preset_id, aura_preset_id, currency, min_bid,
       current_bid, highest_bidder_id, bid_count, overtime_count,
       status, created_at, ends_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, 0, 'active', ?, ?)`
  );

  for (const s of specs) {
    const printNumber = allocateNextPrintNumberDirect(db, s.character.id);
    const id = `${cycleId}_${s.letter}`;
    insert.run(
      id,
      cycleId,
      s.letter,
      s.label,
      s.character.id,
      s.stars,
      printNumber,
      s.frameId,
      s.auraId,
      s.currency,
      s.minBid,
      now,
      endsAt
    );
  }
}

export function getOrRefreshBlackMarketTx(
  db: KageraDatabase,
  options: { now?: number; randomFn?: () => number } = {}
): { slots: BlackMarketSlotEntry[]; settledPrevious: SettledBlackMarketReport[] } {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const settledPrevious = settleExpiredBlackMarketTx(db, now);

  const tx = db.transaction(() => {
    let activeRows = db
      .prepare(
        `SELECT * FROM black_market_slots
         WHERE status = 'active'
         ORDER BY slot_letter ASC`
      )
      .all() as BlackMarketRow[];

    if (activeRows.length === 0) {
      spawnFreshBlackMarketCycleInternal(db, now, randomFn);
      activeRows = db
        .prepare(
          `SELECT * FROM black_market_slots
           WHERE status = 'active'
           ORDER BY slot_letter ASC`
        )
        .all() as BlackMarketRow[];
    } else {
      // Auto-sanitize any unbid active slot holding an unreleased #upcoming-cards character
      const unreleasedUnbid = activeRows.filter(
        (r) => r.bid_count === 0 && !isCharacterReleased(r.character_id, now)
      );
      if (unreleasedUnbid.length > 0) {
        const releasedPool = getReleasedCharacters(now).filter(
          (c) => c.popularityTier === "ultra_popular" || c.popularityTier === "popular"
        );
        const usedIds = new Set(activeRows.map((r) => r.character_id));
        const updateSlot = db.prepare(
          `UPDATE black_market_slots SET character_id = ?, print_number = ? WHERE id = ?`
        );
        for (const badRow of unreleasedUnbid) {
          const candidates = releasedPool.filter((c) => !usedIds.has(c.id));
          const replacement = pickFromPool(
            candidates.length > 0 ? candidates : getReleasedCharacters(now),
            randomFn,
            CHARACTERS[0]
          );
          usedIds.add(replacement.id);
          const nextPrint = allocateNextPrintNumberDirect(db, replacement.id);
          updateSlot.run(replacement.id, nextPrint, badRow.id);
        }
        activeRows = db
          .prepare(
            `SELECT * FROM black_market_slots
             WHERE status = 'active'
             ORDER BY slot_letter ASC`
          )
          .all() as BlackMarketRow[];
      }
    }

    return activeRows;
  });

  const rows = tx();
  return {
    slots: rows.map(hydrateBlackMarketRow),
    settledPrevious,
  };
}

export function placeBlackMarketBidTx(
  db: KageraDatabase,
  bidderId: string,
  rawSlotLetter: string,
  bidAmount: number,
  now: number = Date.now()
): {
  slot: BlackMarketSlotEntry;
  previousBidderId: string | null;
  refundedAmount: number;
  overtimeTriggered: boolean;
} {
  // Ensure expired slots settle and active cycle exists
  getOrRefreshBlackMarketTx(db, { now });

  const letter = rawSlotLetter.trim().toUpperCase() as BlackMarketSlotLetter;
  if (!BLACK_MARKET_SLOTS.includes(letter)) {
    throw new EconomyError(400, "Specify a Black Market slot letter: `A`, `B`, `C`, or `D`.");
  }
  const safeBid = Math.floor(bidAmount);
  if (!Number.isFinite(safeBid) || safeBid <= 0) {
    throw new EconomyError(400, "Bid amount must be a positive whole number.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, bidderId, now);

    const row = db
      .prepare(
        `SELECT * FROM black_market_slots
         WHERE status = 'active' AND slot_letter = ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(letter) as BlackMarketRow | undefined;

    if (!row) {
      throw new EconomyError(404, `Black Market Slot **${letter}** is not currently active.`);
    }
    if (row.ends_at <= now) {
      throw new EconomyError(400, `Black Market Slot **${letter}** has already closed.`);
    }
    if (row.highest_bidder_id === bidderId) {
      throw new EconomyError(400, `You are already the highest bidder on Black Market Slot **${letter}**.`);
    }

    const minNext = computeBlackMarketMinNextBid(row.currency, row.min_bid, row.current_bid);
    if (safeBid < minNext) {
      throw new EconomyError(
        400,
        `Minimum bid for Slot **${letter}** is **${minNext.toLocaleString()} ${formatCurrencyLabel(row.currency)}**.`
      );
    }

    // Atomic currency escrow
    consumeItemQty(db, bidderId, row.currency as ItemSlug, safeBid, formatCurrencyLabel(row.currency));

    // Atomic 100% refund to outbid previous highest bidder
    const previousBidderId = row.highest_bidder_id;
    const refundedAmount = previousBidderId ? row.current_bid : 0;
    if (previousBidderId && refundedAmount > 0) {
      ensureUserExists(db, previousBidderId, now);
      addItemQty(db, previousBidderId, row.currency as ItemSlug, refundedAmount);
    }

    // Anti-snipe 2-minute overtime
    let nextEndsAt = row.ends_at;
    let nextOvertime = row.overtime_count;
    let overtimeTriggered = false;
    if (row.ends_at - now < BLACK_MARKET_OVERTIME_WINDOW_MS) {
      nextEndsAt = now + BLACK_MARKET_OVERTIME_WINDOW_MS;
      nextOvertime += 1;
      overtimeTriggered = true;
    }

    db.prepare(
      `UPDATE black_market_slots
       SET current_bid = ?, highest_bidder_id = ?, bid_count = bid_count + 1,
           ends_at = ?, overtime_count = ?
       WHERE id = ? AND status = 'active'`
    ).run(safeBid, bidderId, nextEndsAt, nextOvertime, row.id);

    return {
      slotId: row.id,
      previousBidderId,
      refundedAmount,
      overtimeTriggered,
    };
  });

  const { slotId, previousBidderId, refundedAmount, overtimeTriggered } = tx();
  const updated = db
    .prepare(`SELECT * FROM black_market_slots WHERE id = ?`)
    .get(slotId) as BlackMarketRow;

  return {
    slot: hydrateBlackMarketRow(updated),
    previousBidderId,
    refundedAmount,
    overtimeTriggered,
  };
}

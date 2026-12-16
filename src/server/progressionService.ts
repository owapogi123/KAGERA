import crypto from "node:crypto";
import {
  EVENT_BANNERS,
  type EventBannerDef,
  PITY_HARD_GUARANTEE,
  getEventBannerById,
} from "../web/data/banners";
import { FRAMES, type FrameId, getFrameById } from "../web/data/cosmetics";
import type { ItemSlug } from "../web/engine/economy";
import {
  type ComputedRelicOddsSummary,
  type ComputedRelicPoolEntry,
  type DynamicOddsContext,
  FRAME_RELICS,
  type FrameRarityBand,
  type FrameRelicDef,
  type FrameRelicId,
  computeDynamicRelicOdds,
  getFrameRelicById,
  rollDynamicRelicFrame,
} from "../web/engine/frameGacha";
import type { GachaState, OwnedCard } from "../web/engine/gacha";
import type { KageraDatabase } from "./db";
import { EconomyError, getFullState } from "./economyService";

export type QuestCadence = "daily" | "weekly";
export type QuestEventKind = "drop" | "claim" | "work" | "minigame" | "social";

export interface QuestDef {
  id: string;
  cadence: QuestCadence;
  eventKind: QuestEventKind;
  title: string;
  description: string;
  target: number;
  rewards: Readonly<Partial<Record<ItemSlug, number>>>;
}

export const QUEST_CATALOG: readonly QuestDef[] = [
  {
    id: "daily_drop_3",
    cadence: "daily",
    eventKind: "drop",
    title: "Triple Drop Hunter",
    description: "Run 3 card drops using /drop or k!d.",
    target: 3,
    rewards: { gold: 180, dust_2: 2 },
  },
  {
    id: "daily_claim_2",
    cadence: "daily",
    eventKind: "claim",
    title: "Sharp Reflexes",
    description: "Claim 2 cards from drops.",
    target: 2,
    rewards: { gold: 150, morph_vial_standard: 1 },
  },
  {
    id: "daily_work_1",
    cadence: "daily",
    eventKind: "work",
    title: "Archive Shift",
    description: "Complete 1 collector shift using /work.",
    target: 1,
    rewards: { gold: 120, ink_essence: 5 },
  },
  {
    id: "daily_minigame_1",
    cadence: "daily",
    eventKind: "minigame",
    title: "Lore Master",
    description: "Win 1 anime trivia round using /minigame.",
    target: 1,
    rewards: { gold: 150, drop_pass: 1 },
  },
  {
    id: "weekly_drop_15",
    cadence: "weekly",
    eventKind: "drop",
    title: "Relentless Collector",
    description: "Complete 15 drops this week.",
    target: 15,
    rewards: { gold: 800, ink_essence: 15, drop_pass: 2 },
  },
  {
    id: "weekly_social_5",
    cadence: "weekly",
    eventKind: "social",
    title: "Archive Broker",
    description: "Burn, trade, or list 5 cards this week.",
    target: 5,
    rewards: { gold: 650, aura_scroll: 1, swap_orb: 1 },
  },
];

export function getUtcDailyPeriodKey(now: number = Date.now()): string {
  const d = new Date(now);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `daily:${y}-${m}-${day}`;
}

export function getUtcWeeklyPeriodKey(now: number = Date.now()): string {
  const d = new Date(now);
  // Shift to Monday UTC of current week
  const utcDay = d.getUTCDay();
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + diffToMonday));
  const y = monday.getUTCFullYear();
  const m = String(monday.getUTCMonth() + 1).padStart(2, "0");
  const day = String(monday.getUTCDate()).padStart(2, "0");
  return `weekly:${y}-${m}-${day}`;
}

export function getPeriodKeyForCadence(cadence: QuestCadence, now: number = Date.now()): string {
  return cadence === "daily" ? getUtcDailyPeriodKey(now) : getUtcWeeklyPeriodKey(now);
}

export interface QuestProgressView {
  quest: QuestDef;
  periodKey: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
}

function ensureUserRow(db: KageraDatabase, userId: string, now: number): void {
  db.prepare(`INSERT OR IGNORE INTO users (user_id, created_at) VALUES (?, ?)`).run(userId, now);
}

export function recordQuestEventTx(
  db: KageraDatabase,
  userId: string,
  eventKind: QuestEventKind,
  delta: number = 1,
  now: number = Date.now()
): void {
  if (!Number.isFinite(delta) || delta <= 0) return;
  const safeDelta = Math.floor(delta);
  ensureUserRow(db, userId, now);

  const matching = QUEST_CATALOG.filter((q) => q.eventKind === eventKind);
  if (matching.length === 0) return;

  const stmt = db.prepare(
    `INSERT INTO user_quest_progress (user_id, period_key, quest_id, progress, claimed, updated_at)
     VALUES (?, ?, ?, ?, 0, ?)
     ON CONFLICT(user_id, period_key, quest_id) DO UPDATE SET
       progress = MIN(?, progress + excluded.progress),
       updated_at = excluded.updated_at`
  );

  for (const q of matching) {
    const periodKey = getPeriodKeyForCadence(q.cadence, now);
    const clampedInitial = Math.min(q.target, safeDelta);
    stmt.run(userId, periodKey, q.id, clampedInitial, now, q.target);
  }
}

export function getUserQuestsState(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): QuestProgressView[] {
  const dailyKey = getUtcDailyPeriodKey(now);
  const weeklyKey = getUtcWeeklyPeriodKey(now);

  const rows = db
    .prepare(
      `SELECT period_key, quest_id, progress, claimed
       FROM user_quest_progress
       WHERE user_id = ? AND period_key IN (?, ?)`
    )
    .all(userId, dailyKey, weeklyKey) as Array<{
    period_key: string;
    quest_id: string;
    progress: number;
    claimed: number;
  }>;

  const rowMap = new Map(rows.map((r) => [`${r.period_key}:${r.quest_id}`, r]));

  return QUEST_CATALOG.map((quest) => {
    const periodKey = quest.cadence === "daily" ? dailyKey : weeklyKey;
    const row = rowMap.get(`${periodKey}:${quest.id}`);
    const progress = Math.min(quest.target, row?.progress ?? 0);
    return {
      quest,
      periodKey,
      progress,
      completed: progress >= quest.target,
      claimed: (row?.claimed ?? 0) === 1,
    };
  });
}

export interface ClaimQuestsResult {
  claimedQuests: QuestDef[];
  totalRewards: Partial<Record<ItemSlug, number>>;
  quests: QuestProgressView[];
}

export function claimCompletedQuestsTx(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): ClaimQuestsResult {
  const tx = db.transaction(() => {
    ensureUserRow(db, userId, now);
    const current = getUserQuestsState(db, userId, now);
    const claimable = current.filter((q) => q.completed && !q.claimed);

    const totalRewards: Partial<Record<ItemSlug, number>> = {};
    const markClaimed = db.prepare(
      `UPDATE user_quest_progress
       SET claimed = 1, updated_at = ?
       WHERE user_id = ? AND period_key = ? AND quest_id = ?`
    );
    const grantItem = db.prepare(
      `INSERT INTO user_inventory (user_id, item_slug, quantity)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id, item_slug) DO UPDATE SET
         quantity = quantity + excluded.quantity`
    );

    for (const item of claimable) {
      markClaimed.run(now, userId, item.periodKey, item.quest.id);
      for (const [slug, qty] of Object.entries(item.quest.rewards) as Array<[ItemSlug, number]>) {
        if (!qty || qty <= 0) continue;
        grantItem.run(userId, slug, qty);
        totalRewards[slug] = (totalRewards[slug] ?? 0) + qty;
      }
    }

    return {
      claimedQuests: claimable.map((c) => c.quest),
      totalRewards,
      quests: getUserQuestsState(db, userId, now),
    };
  });

  return tx();
}

// ---------------------------------------------------------------------------
// Live Wishlist Drop Alerts
// ---------------------------------------------------------------------------

export function getWishlistersForCharacters(
  db: KageraDatabase,
  characterIds: readonly string[]
): Map<string, string[]> {
  const uniqueIds = [...new Set(characterIds.filter(Boolean))];
  const result = new Map<string, string[]>();
  if (uniqueIds.length === 0) return result;

  const placeholders = uniqueIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT character_id, user_id
       FROM user_wishlists
       WHERE character_id IN (${placeholders})`
    )
    .all(...uniqueIds) as Array<{ character_id: string; user_id: string }>;

  for (const row of rows) {
    if (!/^\d{15,22}$/.test(row.user_id)) continue;
    const list = result.get(row.character_id) ?? [];
    if (!list.includes(row.user_id)) {
      list.push(row.user_id);
      result.set(row.character_id, list);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Rate-Up Event Banners & 5★ Natural Mint Pity
// ---------------------------------------------------------------------------

export interface UserBannerAndPityState {
  banner: EventBannerDef;
  pityDropsSince5Star: number;
  hardPityTarget: number;
  dropsUntilGuaranteed5Star: number;
}

export function getUserBannerAndPity(
  db: KageraDatabase,
  userId: string
): UserBannerAndPityState {
  const row = db
    .prepare(`SELECT active_banner_id, pity_drops_since_5star FROM users WHERE user_id = ?`)
    .get(userId) as { active_banner_id: string | null; pity_drops_since_5star: number } | undefined;

  const banner = getEventBannerById(row?.active_banner_id);
  const pity = Math.max(0, row?.pity_drops_since_5star ?? 0);
  return {
    banner,
    pityDropsSince5Star: pity,
    hardPityTarget: PITY_HARD_GUARANTEE,
    dropsUntilGuaranteed5Star: Math.max(1, PITY_HARD_GUARANTEE - pity),
  };
}

export function setUserActiveBannerTx(
  db: KageraDatabase,
  userId: string,
  bannerId: string,
  now: number = Date.now()
): UserBannerAndPityState {
  const match = EVENT_BANNERS.find((b) => b.id === bannerId);
  if (!match) {
    throw new EconomyError(400, `Unknown banner "${bannerId}".`);
  }
  ensureUserRow(db, userId, now);
  db.prepare(`UPDATE users SET active_banner_id = ? WHERE user_id = ?`).run(match.id, userId);
  return getUserBannerAndPity(db, userId);
}

// ---------------------------------------------------------------------------
// Collector 3x3 Showcase Albums (/album)
// ---------------------------------------------------------------------------

export interface AlbumSlotView {
  slotIndex: number; // 0..8
  slotNumber: number; // 1..9
  card: OwnedCard | null;
}

export function getUserAlbumSlots(
  db: KageraDatabase,
  userId: string,
  albumName: string = "main",
  now: number = Date.now()
): AlbumSlotView[] {
  const state = getFullState(db, userId, now);
  const ownedMap = new Map(state.cards.map((c) => [c.code.toLowerCase(), c]));

  const rows = db
    .prepare(
      `SELECT slot_index, card_code
       FROM user_albums
       WHERE user_id = ? AND album_name = ?
       ORDER BY slot_index ASC`
    )
    .all(userId, albumName) as Array<{ slot_index: number; card_code: string }>;

  const bySlot = new Map<number, OwnedCard>();
  for (const row of rows) {
    const owned = ownedMap.get(row.card_code.toLowerCase());
    if (owned) {
      bySlot.set(row.slot_index, owned);
    }
  }

  return Array.from({ length: 9 }, (_, idx) => ({
    slotIndex: idx,
    slotNumber: idx + 1,
    card: bySlot.get(idx) ?? null,
  }));
}

export function setAlbumSlotTx(
  db: KageraDatabase,
  userId: string,
  slotNumber: number,
  rawCardCode: string,
  albumName: string = "main",
  now: number = Date.now()
): AlbumSlotView[] {
  if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > 9) {
    throw new EconomyError(400, "Album slot must be between 1 and 9.");
  }
  const slotIndex = slotNumber - 1;
  const cleanCode = rawCardCode.trim().toLowerCase();
  if (!cleanCode) {
    throw new EconomyError(400, "Specify a card code to place in your album.");
  }

  const tx = db.transaction(() => {
    ensureUserRow(db, userId, now);
    const owned = db
      .prepare(`SELECT code FROM cards WHERE owner_id = ? AND LOWER(code) = ?`)
      .get(userId, cleanCode) as { code: string } | undefined;

    if (!owned) {
      throw new EconomyError(404, `Card \`${rawCardCode.trim()}\` was not found in your collection.`);
    }

    // Prevent the same card from appearing twice in the same album
    db.prepare(
      `DELETE FROM user_albums WHERE user_id = ? AND album_name = ? AND LOWER(card_code) = ?`
    ).run(userId, albumName, owned.code.toLowerCase());

    db.prepare(
      `INSERT INTO user_albums (user_id, album_name, slot_index, card_code, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, album_name, slot_index) DO UPDATE SET
         card_code = excluded.card_code,
         updated_at = excluded.updated_at`
    ).run(userId, albumName, slotIndex, owned.code, now);

    return getUserAlbumSlots(db, userId, albumName, now);
  });

  return tx();
}

export function removeAlbumSlotTx(
  db: KageraDatabase,
  userId: string,
  slotNumber: number,
  albumName: string = "main",
  now: number = Date.now()
): AlbumSlotView[] {
  if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > 9) {
    throw new EconomyError(400, "Album slot must be between 1 and 9.");
  }
  db.prepare(
    `DELETE FROM user_albums WHERE user_id = ? AND album_name = ? AND slot_index = ?`
  ).run(userId, albumName, slotNumber - 1);
  return getUserAlbumSlots(db, userId, albumName, now);
}

export function autoFillAlbumTx(
  db: KageraDatabase,
  userId: string,
  albumName: string = "main",
  now: number = Date.now()
): AlbumSlotView[] {
  const tx = db.transaction(() => {
    ensureUserRow(db, userId, now);
    const state = getFullState(db, userId, now);
    if (state.cards.length === 0) {
      throw new EconomyError(400, "You don't own any cards yet — run `/drop` first!");
    }

    const sorted = [...state.cards].sort((a, b) => {
      if (a.isNaturalMint !== b.isNaturalMint) return a.isNaturalMint ? -1 : 1;
      if (b.stars !== a.stars) return b.stars - a.stars;
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      return b.droppedAt - a.droppedAt;
    });

    db.prepare(`DELETE FROM user_albums WHERE user_id = ? AND album_name = ?`).run(
      userId,
      albumName
    );
    const insert = db.prepare(
      `INSERT INTO user_albums (user_id, album_name, slot_index, card_code, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    );

    sorted.slice(0, 9).forEach((card, idx) => {
      insert.run(userId, albumName, idx, card.code, now);
    });

    return getUserAlbumSlots(db, userId, albumName, now);
  });

  return tx();
}

export function clearAlbumTx(
  db: KageraDatabase,
  userId: string,
  albumName: string = "main",
  now: number = Date.now()
): AlbumSlotView[] {
  db.prepare(`DELETE FROM user_albums WHERE user_id = ? AND album_name = ?`).run(
    userId,
    albumName
  );
  return getUserAlbumSlots(db, userId, albumName, now);
}

// ---------------------------------------------------------------------------
// Dynamic Scarcity Frame Relics (Common Astral Orrery, Legendary Higanbana Mirror, Mythic Sovereign Eclipse)
// ---------------------------------------------------------------------------

export function getDynamicOddsContext(
  db: KageraDatabase,
  userId: string
): DynamicOddsContext {
  const globalRows = db
    .prepare(
      `SELECT preset_id, COUNT(*) AS cnt
       FROM cosmetic_instances
       WHERE type = 'frame'
       GROUP BY preset_id`
    )
    .all() as Array<{ preset_id: string; cnt: number }>;

  // Also count historical frame_relic_rolls for 1-of-1 Sovereign Limited Editions so even if a 1/1 is ever removed, a 2nd copy can NEVER be minted!
  const rollRows = db
    .prepare(
      `SELECT frame_id, COUNT(*) AS cnt
       FROM frame_relic_rolls
       WHERE rarity_tier = 'sovereign_1of1'
       GROUP BY frame_id`
    )
    .all() as Array<{ frame_id: string; cnt: number }>;

  const globalCirculation: Record<string, number> = {};
  for (const r of globalRows) {
    globalCirculation[r.preset_id] = r.cnt;
  }
  for (const r of rollRows) {
    globalCirculation[r.frame_id] = Math.max(globalCirculation[r.frame_id] ?? 0, r.cnt);
  }

  const playerRows = db
    .prepare(
      `SELECT preset_id, COUNT(*) AS cnt
       FROM cosmetic_instances
       WHERE type = 'frame' AND owner_id = ?
       GROUP BY preset_id`
    )
    .all(userId) as Array<{ preset_id: string; cnt: number }>;

  const playerOwnedCounts: Record<string, number> = {};
  for (const r of playerRows) {
    playerOwnedCounts[r.preset_id] = r.cnt;
  }

  const recentRolls = db
    .prepare(
      `SELECT relic_id, rarity_tier
       FROM frame_relic_rolls
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 25`
    )
    .all(userId) as Array<{ relic_id: string; rarity_tier: string }>;

  const justHitCrownMythic =
    recentRolls.length > 0 &&
    (recentRolls[0].rarity_tier === "crown_mythic" || recentRolls[0].rarity_tier === "sovereign_1of1");
  let dryPremiumRolls = 0;
  for (const roll of recentRolls) {
    if (roll.relic_id === "relic_common") continue;
    if (roll.rarity_tier === "crown_mythic" || roll.rarity_tier === "sovereign_1of1") break;
    dryPremiumRolls += 1;
  }

  return {
    globalCirculation,
    playerOwnedCounts,
    justHitCrownMythic,
    dryPremiumRolls,
  };
}

export function getAllDynamicRelicOdds(
  db: KageraDatabase,
  userId: string
): ComputedRelicOddsSummary[] {
  const ctx = getDynamicOddsContext(db, userId);
  return FRAME_RELICS.map((relic) => computeDynamicRelicOdds(relic, ctx));
}

export interface InvokeFrameRelicResult {
  relic: FrameRelicDef;
  rolled: ComputedRelicPoolEntry;
  frameName: string;
  createdInstanceId: string;
  rollId: string;
  state: GachaState;
  updatedOdds: ComputedRelicOddsSummary;
}

export function invokeFrameRelicTx(
  db: KageraDatabase,
  userId: string,
  rawRelicId: FrameRelicId | string,
  options: { now?: number; randomFn?: () => number } = {}
): InvokeFrameRelicResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const relic = getFrameRelicById(rawRelicId);
  if (!relic) {
    throw new EconomyError(404, `Unknown frame relic "${rawRelicId}".`);
  }

  const tx = db.transaction(() => {
    ensureUserRow(db, userId, now);

    // Check & deduct cost atomically
    const balRow = db
      .prepare(`SELECT quantity FROM user_inventory WHERE user_id = ? AND item_slug = ?`)
      .get(userId, relic.cost.slug) as { quantity: number } | undefined;
    const available = balRow?.quantity ?? 0;
    if (available < relic.cost.quantity) {
      const currencyLabel = relic.cost.slug === "gold" ? "Gold" : "Gems";
      throw new EconomyError(
        400,
        `Not enough ${currencyLabel} to invoke **${relic.name}** (need **${relic.cost.quantity.toLocaleString("en-US")} ${currencyLabel}**, you have **${available.toLocaleString("en-US")}**).`
      );
    }

    db.prepare(
      `UPDATE user_inventory SET quantity = quantity - ? WHERE user_id = ? AND item_slug = ?`
    ).run(relic.cost.quantity, userId, relic.cost.slug);

    // Compute live dynamic odds right before rolling inside this atomic SQLite transaction
    const ctx = getDynamicOddsContext(db, userId);
    const oddsSummary = computeDynamicRelicOdds(relic, ctx);
    const rolled = rollDynamicRelicFrame(oddsSummary, randomFn);

    // HARD ATOMIC 1/1 SUPPLY ASSERTION: Mathematically impossible to ever mint a 2nd copy of a 1-of-1 Limited Frame
    const frameDef = getFrameById(rolled.frameId);
    const supplyCap = rolled.maxGlobalSupply ?? frameDef.maxGlobalSupply;
    if (typeof supplyCap === "number") {
      const mintedInstances = (
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM cosmetic_instances WHERE type = 'frame' AND preset_id = ?`)
          .get(rolled.frameId) as { cnt: number }
      ).cnt;
      const mintedRolls = (
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM frame_relic_rolls WHERE frame_id = ?`)
          .get(rolled.frameId) as { cnt: number }
      ).cnt;
      if (mintedInstances >= supplyCap || mintedRolls >= supplyCap) {
        throw new EconomyError(
          409,
          `Sovereign Limited frame **${frameDef.name}** has already reached its global ${supplyCap}/${supplyCap} supply cap.`
        );
      }
    }

    // Mint physical frame instance in cosmetic_instances
    const createdInstanceId = `frm_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
       VALUES (?, ?, 'frame', ?, ?)`
    ).run(createdInstanceId, userId, rolled.frameId, now);

    const rollId = `rel_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO frame_relic_rolls (id, user_id, relic_id, frame_id, rarity_tier, effective_chance_pct, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(rollId, userId, relic.id, rolled.frameId, rolled.band, rolled.chancePct, now);

    const updatedOdds = computeDynamicRelicOdds(relic, getDynamicOddsContext(db, userId));
    return { rolled, createdInstanceId, rollId, updatedOdds };
  });

  const { rolled, createdInstanceId, rollId, updatedOdds } = tx();
  return {
    relic,
    rolled,
    frameName: getFrameById(rolled.frameId).name,
    createdInstanceId,
    rollId,
    state: getFullState(db, userId, now),
    updatedOdds,
  };
}

// ---------------------------------------------------------------------------
// Frame Vault Codex & Duplicate Frame Dismantle (kframes)
// ---------------------------------------------------------------------------

export const FRAME_SALVAGE_VALUES: Record<FrameRarityBand, { gold: number; ink: number }> = {
  standard: { gold: 120, ink: 6 },
  refined: { gold: 220, ink: 12 },
  signature: { gold: 450, ink: 25 },
  crown_mythic: { gold: 900, ink: 50 },
  sovereign_1of1: { gold: 0, ink: 0 },
};

export interface LimitedFrameSupplyEntry {
  frameId: FrameId;
  name: string;
  maxGlobalSupply: number;
  mintedCount: number;
  ownerUserId: string | null;
}

export interface LimitedFrameSupplyStatus {
  total: number;
  claimed: number;
  remaining: number;
  entries: LimitedFrameSupplyEntry[];
}

export function getLimitedFrameSupplyStatus(db: KageraDatabase): LimitedFrameSupplyStatus {
  const limitedFrames = FRAMES.filter((f) => typeof f.maxGlobalSupply === "number");
  const entries: LimitedFrameSupplyEntry[] = limitedFrames.map((f) => {
    const ownerRow = db
      .prepare(
        `SELECT owner_id FROM cosmetic_instances
         WHERE type = 'frame' AND preset_id = ?
         ORDER BY created_at ASC LIMIT 1`
      )
      .get(f.id) as { owner_id: string } | undefined;
    const countRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM cosmetic_instances
         WHERE type = 'frame' AND preset_id = ?`
      )
      .get(f.id) as { cnt: number };
    const rollRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM frame_relic_rolls WHERE frame_id = ?`)
      .get(f.id) as { cnt: number };
    const mintedCount = Math.max(countRow.cnt, rollRow.cnt);
    return {
      frameId: f.id,
      name: f.name,
      maxGlobalSupply: f.maxGlobalSupply!,
      mintedCount,
      ownerUserId: ownerRow?.owner_id ?? null,
    };
  });

  const claimed = entries.filter((e) => e.mintedCount >= e.maxGlobalSupply).length;
  return {
    total: entries.length,
    claimed,
    remaining: Math.max(0, entries.length - claimed),
    entries,
  };
}

export function getFrameRarityBandForId(frameId: FrameId | string): FrameRarityBand {
  for (const relic of FRAME_RELICS) {
    const entry = relic.pool.find((p) => p.frameId === frameId);
    if (entry) return entry.band;
  }
  return "standard";
}

export interface FrameVaultEntry {
  frameId: FrameId;
  name: string;
  band: FrameRarityBand;
  totalOwned: number;
  equippedCount: number;
  spareCount: number;
  dismantleableIds: string[];
  dismantleGold: number;
  dismantleInk: number;
}

export interface FrameVaultSummary {
  entries: FrameVaultEntry[];
  ownedDistinctCount: number;
  totalCollectableCount: number;
  totalOwnedInstances: number;
  totalDismantleableCount: number;
  totalDismantleGold: number;
  totalDismantleInk: number;
}

export function getFrameVaultSummary(
  db: KageraDatabase,
  userId: string
): FrameVaultSummary {
  const rows = db
    .prepare(
      `SELECT
         ci.id,
         ci.preset_id,
         CASE WHEN c.frame_instance_id IS NOT NULL THEN 1 ELSE 0 END AS is_equipped
       FROM cosmetic_instances ci
       LEFT JOIN cards c ON c.frame_instance_id = ci.id
       WHERE ci.owner_id = ? AND ci.type = 'frame'
       ORDER BY ci.created_at ASC, ci.id ASC`
    )
    .all(userId) as Array<{ id: string; preset_id: string; is_equipped: number }>;

  const byPreset = new Map<string, Array<{ id: string; isEquipped: boolean }>>();
  for (const r of rows) {
    const list = byPreset.get(r.preset_id) ?? [];
    list.push({ id: r.id, isEquipped: r.is_equipped === 1 });
    byPreset.set(r.preset_id, list);
  }

  const collectableFrames = FRAMES.filter((f) => f.id !== "common_silver");
  const entries: FrameVaultEntry[] = [];
  let ownedDistinctCount = 0;
  let totalOwnedInstances = 0;
  let totalDismantleableCount = 0;
  let totalDismantleGold = 0;
  let totalDismantleInk = 0;

  for (const frame of collectableFrames) {
    const instances = byPreset.get(frame.id) ?? [];
    const totalOwned = instances.length;
    const equippedCount = instances.filter((i) => i.isEquipped).length;
    const unequipped = instances.filter((i) => !i.isEquipped);
    const spareCount = unequipped.length;

    // Always keep at least 1 copy of every frame style — and NEVER dismantle 1-of-1 Sovereign Limited frames!
    const keepUnequipped = equippedCount > 0 ? 0 : 1;
    const dismantleableIds =
      typeof frame.maxGlobalSupply === "number"
        ? []
        : unequipped.length > keepUnequipped
          ? unequipped.slice(keepUnequipped).map((i) => i.id)
          : [];

    const band = getFrameRarityBandForId(frame.id);
    const val = FRAME_SALVAGE_VALUES[band];
    const dismantleGold = dismantleableIds.length * val.gold;
    const dismantleInk = dismantleableIds.length * val.ink;

    if (totalOwned > 0) ownedDistinctCount += 1;
    totalOwnedInstances += totalOwned;
    totalDismantleableCount += dismantleableIds.length;
    totalDismantleGold += dismantleGold;
    totalDismantleInk += dismantleInk;

    entries.push({
      frameId: frame.id,
      name: frame.name,
      band,
      totalOwned,
      equippedCount,
      spareCount,
      dismantleableIds,
      dismantleGold,
      dismantleInk,
    });
  }

  return {
    entries,
    ownedDistinctCount,
    totalCollectableCount: collectableFrames.length,
    totalOwnedInstances,
    totalDismantleableCount,
    totalDismantleGold,
    totalDismantleInk,
  };
}

export interface DismantleDuplicateFramesResult {
  dismantledCount: number;
  goldAwarded: number;
  inkAwarded: number;
  state: GachaState;
  summary: FrameVaultSummary;
}

export function dismantleDuplicateFramesTx(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DismantleDuplicateFramesResult {
  const tx = db.transaction(() => {
    ensureUserRow(db, userId, now);
    const before = getFrameVaultSummary(db, userId);
    const idsToDelete = before.entries.flatMap((e) => e.dismantleableIds);
    if (idsToDelete.length === 0) {
      throw new EconomyError(
        400,
        "No spare duplicate frames to dismantle — we always keep at least 1 copy of every frame style and never touch equipped frames."
      );
    }

    const delStmt = db.prepare(
      `DELETE FROM cosmetic_instances
       WHERE id = ? AND owner_id = ? AND type = 'frame'
         AND NOT EXISTS (SELECT 1 FROM cards WHERE frame_instance_id = ?)`
    );
    let deleted = 0;
    for (const id of idsToDelete) {
      const info = delStmt.run(id, userId, id);
      deleted += info.changes;
    }

    if (deleted === 0) {
      throw new EconomyError(400, "No eligible unequipped spare frames could be dismantled.");
    }

    const goldAwarded = before.totalDismantleGold;
    const inkAwarded = before.totalDismantleInk;

    db.prepare(
      `INSERT INTO user_inventory (user_id, item_slug, quantity)
       VALUES (?, 'gold', ?)
       ON CONFLICT(user_id, item_slug) DO UPDATE SET quantity = quantity + excluded.quantity`
    ).run(userId, goldAwarded);
    db.prepare(
      `INSERT INTO user_inventory (user_id, item_slug, quantity)
       VALUES (?, 'ink_essence', ?)
       ON CONFLICT(user_id, item_slug) DO UPDATE SET quantity = quantity + excluded.quantity`
    ).run(userId, inkAwarded);

    return { dismantledCount: deleted, goldAwarded, inkAwarded };
  });

  const { dismantledCount, goldAwarded, inkAwarded } = tx();
  return {
    dismantledCount,
    goldAwarded,
    inkAwarded,
    state: getFullState(db, userId, now),
    summary: getFrameVaultSummary(db, userId),
  };
}

import {
  EVENT_BANNERS,
  type EventBannerDef,
  PITY_HARD_GUARANTEE,
  getEventBannerById,
} from "../web/data/banners";
import type { ItemSlug } from "../web/engine/economy";
import type { OwnedCard } from "../web/engine/gacha";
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

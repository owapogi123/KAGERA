import crypto from "node:crypto";
import {
  ALL_CHARACTERS,
  CHARACTERS,
  type CharacterDef,
  KAGERA_DEC_2026_ID,
  getCharacterById,
  getLimitedCharacterById,
  getReleasedCharacters,
  isLimitedEditionActive,
} from "../web/data/characters";
import {
  AURAS,
  FRAMES,
  MORPHS,
  type AuraId,
  type FrameId,
  type MorphId,
  type MorphPalette,
  getMorphById,
} from "../web/data/cosmetics";
import { rollRandomColorHuntMorph } from "../web/data/morphColors";
import {
  type ArtCropConfig,
  DEFAULT_ART_CROP,
  normalizeArtCrop,
} from "../web/engine/cardLayout";
import { computeCardStats } from "../web/engine/cardStats";
import {
  type CardGlowPreset,
  isCardGlowAuraId,
  rollRandomMysticDyeGlow,
} from "../web/engine/cardGlows";
import { OG_CODE_THRESHOLD, generateUniqueCardCode } from "../web/engine/codes";
import { pickSystemWeightedDistinctCharacters } from "../web/engine/dropRates";
import {
  ALL_ITEM_SLUGS,
  ALL_REMINDER_KINDS,
  type AggregatedBurnPayout,
  type CosmeticInstance,
  DAILY_COOLDOWN_MS,
  type DailyStipendPayout,
  DROP_COOLDOWN_MS,
  DROP_EXPIRATION_MS,
  type DustSlug,
  GEM_STORE_PACKS_MAP,
  type GemStorePackDef,
  type GlassStarHarvestResult,
  GRAB_COOLDOWN_MS,
  ITEM_CATALOG_MAP,
  type InventoryQuantities,
  type ItemSlug,
  JOB_BOARD_SLOT_COUNT,
  MINIGAME_CONSOLATION_REWARD,
  MINIGAME_COOLDOWN_MS,
  MINIGAME_WIN_REWARD,
  type MonthlyPrizeTierDef,
  REMINDER_CATALOG_MAP,
  type ReminderKind,
  type ReminderPreferences,
  SHOP_CATALOG_MAP,
  SINGLE_PULL_TICKET_COST,
  VOTE_COOLDOWN_MS,
  VOTE_REWARD,
  WISHLIST_CHARM_DURATION_MS,
  WORK_COOLDOWN_MS,
  type WorkPayout,
  calculateDailyStipendPayout,
  calculateMultiBurnPayout,
  calculateWorkPayout,
  computeEffectiveDailyStreak,
  computeEffectiveMonthlyProgress,
  computeNextDailyStreak,
  createEmptyInventory,
  createEmptyReminderPreferences,
  formatCountdown,
  getNewlyUnlockedMonthlyTiers,
  getRequiredGlassStarEntitiesForMorph,
  getStarUpgradeCost,
  parseStoredMonthlyTiers,
  rollGlassStarEntityDrop,
} from "../web/engine/economy";
import {
  type ActiveDropSlot,
  type ActiveMinigameState,
  DEFAULT_COSMETICS,
  type GachaState,
  type OwnedCard,
  type StarTier,
  rollStarQuality,
} from "../web/engine/gacha";
import { ART_FINISHES, type ArtFinishId, DEFAULT_ART_FINISH } from "../web/engine/painterlyPost";
import {
  computeEffectiveFiveStarPityChance,
  getEventBannerById,
} from "../web/data/banners";
import type { KageraDatabase } from "./db";
import {
  WEEKEND_GLASS_STAR_BONUS_CHANCE,
  computeEffectiveWishlistMultiplier,
  recordWeeklyDropScore,
} from "./weeklyEventService";

export const DEFAULT_PLAYER_ID =
  process.env.KAGERA_STUDIO_USER_ID?.trim() || "player_main";

/** Multiplayer grab-fight & dropper priority window in milliseconds (2.5s) */
export const DROP_CONTEST_WINDOW_MS = 2_500;

const VALID_CHARACTER_IDS = new Set(ALL_CHARACTERS.map((c) => c.id));
const VALID_FRAME_IDS = new Set<string>(FRAMES.map((f) => f.id));
const VALID_MORPH_IDS = new Set<string>(MORPHS.map((m) => m.id));
const VALID_AURA_IDS = new Set<string>(AURAS.map((a) => a.id));
const VALID_ART_FINISH_IDS = new Set<string>(ART_FINISHES.map((a) => a.id));
const VALID_ITEM_SLUGS = new Set<string>(ALL_ITEM_SLUGS);

export class EconomyError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "EconomyError";
    this.statusCode = statusCode;
  }
}

export function validateSafeArtUrl(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > 5_500_000) {
    throw new EconomyError(400, "Artwork payload exceeds maximum allowed size.");
  }
  if (trimmed.startsWith("/portraits/")) {
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Fall through to error
  }
  throw new EconomyError(
    400,
    "Artwork URL must be a valid http(s) link or a PNG/JPG/WEBP image upload."
  );
}

interface UserRow {
  user_id: string;
  last_daily_at: number | null;
  daily_streak: number;
  best_daily_streak: number;
  monthly_daily_month: string | null;
  monthly_daily_count: number;
  monthly_claimed_tiers: string;
  last_drop_at: number | null;
  last_grab_at: number | null;
  last_work_at: number | null;
  last_minigame_at: number | null;
  last_vote_at: number | null;
  votes_count: number;
  wishlist_charm_until: number | null;
  pity_drops_since_5star: number;
  active_banner_id: string | null;
}

interface ActiveMinigameRow {
  user_id: string;
  prompt: string;
  character_id: string;
  options_json: string;
  correct_index: number;
  created_at: number;
}

interface InventoryRow {
  item_slug: string;
  quantity: number;
}

interface CosmeticRow {
  id: string;
  owner_id: string;
  type: "frame" | "aura";
  preset_id: string;
  created_at: number;
  equipped_card_code: string | null;
}

interface CardRow {
  code: string;
  owner_id: string;
  character_id: string;
  print_number: number;
  stars: number;
  is_natural_mint: number;
  frame_instance_id: string | null;
  frame_preset_id: string | null;
  morph_preset_id: string;
  aura_instance_id: string | null;
  aura_preset_id: string | null;
  art_finish: string;
  custom_portrait_url: string | null;
  dropped_at: number;
  dropped_by: string | null;
  grabbed_by: string | null;
  grabbed_at: number | null;
  tag: string | null;
  is_locked: number;
  is_listed?: number;
  bond_level?: number;
  bond_title?: string | null;
  is_awakened?: number;
  awakened_tier?: number;
  awakened_title?: string | null;
  awakened_at?: number | null;
}

const ECONOMY_CROWN_GOLD_BONUS_RATE = 0.25; // +25% bonus Gold while holding the Cursed Crown
const ECONOMY_SURGE_DROP_THRESHOLD = 100;

function isUserHoldingActiveCrownInternal(
  db: KageraDatabase,
  userId: string,
  now: number
): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM guild_cursed_crown
       WHERE holder_id = ? AND ends_at > ?
       LIMIT 1`
    )
    .get(userId, now);
  return Boolean(row);
}

function recordGuildSurgeDropInternal(
  db: KageraDatabase,
  guildId: string,
  now: number
): { drops: number; threshold: number; triggered: boolean } {
  db.prepare(
    `INSERT OR IGNORE INTO guild_surge_progress (guild_id, drops_since_surge, total_surges, last_surge_at)
     VALUES (?, 0, 0, 0)`
  ).run(guildId);

  const row = db
    .prepare(
      `SELECT drops_since_surge, total_surges FROM guild_surge_progress WHERE guild_id = ?`
    )
    .get(guildId) as { drops_since_surge: number; total_surges: number };

  const nextCount = row.drops_since_surge + 1;
  const hasActiveSurge = Boolean(
    db
      .prepare(`SELECT 1 FROM active_surge_events WHERE guild_id = ? AND status = 'active' LIMIT 1`)
      .get(guildId)
  );

  if (nextCount >= ECONOMY_SURGE_DROP_THRESHOLD && !hasActiveSurge) {
    db.prepare(
      `UPDATE guild_surge_progress
       SET drops_since_surge = 0, total_surges = total_surges + 1, last_surge_at = ?
       WHERE guild_id = ?`
    ).run(now, guildId);
    return {
      drops: ECONOMY_SURGE_DROP_THRESHOLD,
      threshold: ECONOMY_SURGE_DROP_THRESHOLD,
      triggered: true,
    };
  }

  const clamped = Math.min(ECONOMY_SURGE_DROP_THRESHOLD, nextCount);
  db.prepare(`UPDATE guild_surge_progress SET drops_since_surge = ? WHERE guild_id = ?`).run(
    clamped,
    guildId
  );
  return {
    drops: clamped,
    threshold: ECONOMY_SURGE_DROP_THRESHOLD,
    triggered: false,
  };
}

interface ActiveSlotRow {
  slot_index: number;
  code: string;
  character_id: string;
  print_number: number;
  stars: number;
  is_natural_mint: number;
  dropped_at: number;
  claimed: number;
  claimed_by?: string | null;
  contest_started_at?: number | null;
  contest_resolves_at?: number | null;
}

interface DropAttemptRow {
  claimer_user_id: string;
  is_dropper: number;
  attempted_at: number;
}

function loadActiveDropSlotsWithAttempts(
  db: KageraDatabase,
  dropOwnerId: string,
  ownedByCode?: Map<string, OwnedCard>
): ActiveDropSlot[] {
  const slotRows = db
    .prepare(
      `SELECT slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed, claimed_by, contest_started_at, contest_resolves_at
       FROM active_drop_slots
       WHERE user_id = ?
       ORDER BY slot_index ASC`
    )
    .all(dropOwnerId) as ActiveSlotRow[];

  if (slotRows.length === 0) return [];

  const attemptCounts = new Map<string, number>();
  const countRows = db
    .prepare(
      `SELECT slot_index, card_code, COUNT(*) AS cnt
       FROM active_drop_slot_attempts
       WHERE drop_owner_id = ?
       GROUP BY slot_index, card_code`
    )
    .all(dropOwnerId) as { slot_index: number; card_code: string; cnt: number }[];
  for (const row of countRows) {
    attemptCounts.set(`${row.slot_index}:${row.card_code.toLowerCase()}`, row.cnt);
  }

  return slotRows.map((slot) => {
    const ownedCard = ownedByCode?.get(slot.code);
    const attemptCount =
      attemptCounts.get(`${slot.slot_index}:${slot.code.toLowerCase()}`) ?? 0;
    return {
      slotIndex: slot.slot_index,
      claimed: slot.claimed === 1,
      claimedBy: slot.claimed_by ?? null,
      attemptCount,
      contestResolvesAt: slot.contest_resolves_at ?? null,
      card: ownedCard ?? {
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
    };
  });
}

export function ensureUserExists(db: KageraDatabase, userId: string, now: number): UserRow {
  db.prepare(
    `INSERT OR IGNORE INTO users
       (user_id, last_daily_at, last_drop_at, last_grab_at, last_work_at, last_minigame_at, wishlist_charm_until, created_at)
     VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, ?)`
  ).run(userId, now);

  const row = db
    .prepare(
      `SELECT user_id, last_daily_at, daily_streak, best_daily_streak, monthly_daily_month, monthly_daily_count, monthly_claimed_tiers, last_drop_at, last_grab_at, last_work_at, last_minigame_at, last_vote_at, votes_count, wishlist_charm_until, pity_drops_since_5star, active_banner_id
       FROM users WHERE user_id = ?`
    )
    .get(userId) as UserRow | undefined;

  if (!row) {
    throw new EconomyError(500, "Failed to initialize user profile.");
  }
  return row;
}

export function getItemQty(db: KageraDatabase, userId: string, slug: ItemSlug): number {
  const row = db
    .prepare(`SELECT quantity FROM user_inventory WHERE user_id = ? AND item_slug = ?`)
    .get(userId, slug) as { quantity: number } | undefined;
  return row ? row.quantity : 0;
}

export function addItemQty(db: KageraDatabase, userId: string, slug: ItemSlug, delta: number): void {
  if (delta <= 0) return;
  db.prepare(
    `INSERT INTO user_inventory (user_id, item_slug, quantity)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, item_slug)
     DO UPDATE SET quantity = quantity + excluded.quantity`
  ).run(userId, slug, delta);
}

export function consumeItemQty(
  db: KageraDatabase,
  userId: string,
  slug: ItemSlug,
  amount: number,
  label: string
): void {
  if (amount <= 0) return;
  const current = getItemQty(db, userId, slug);
  if (current < amount) {
    throw new EconomyError(
      400,
      `Insufficient ${label}. Required: ${amount}, owned: ${current}.`
    );
  }
  const result = db
    .prepare(
      `UPDATE user_inventory
       SET quantity = quantity - ?
       WHERE user_id = ? AND item_slug = ? AND quantity >= ?`
    )
    .run(amount, userId, slug, amount);

  if (result.changes !== 1) {
    throw new EconomyError(400, `Insufficient ${label}.`);
  }
}

function getGlobalDropsIssued(db: KageraDatabase): number {
  const row = db
    .prepare(`SELECT value FROM global_meta WHERE key = 'total_drops_issued'`)
    .get() as { value: number } | undefined;
  return row ? row.value : 0;
}

function setGlobalDropsIssued(db: KageraDatabase, value: number): void {
  db.prepare(
    `INSERT INTO global_meta (key, value) VALUES ('total_drops_issued', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(value);
}

function allocateNextPrintNumber(db: KageraDatabase, characterId: string): number {
  db.prepare(
    `INSERT INTO character_print_counters (character_id, next_print) VALUES (?, 1)
     ON CONFLICT(character_id) DO UPDATE SET next_print = next_print + 1`
  ).run(characterId);

  const row = db
    .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
    .get(characterId) as { next_print: number };
  return row.next_print;
}

function getUsedCardCodes(db: KageraDatabase): Set<string> {
  const used = new Set<string>();
  const cardCodes = db.prepare(`SELECT code FROM cards`).all() as { code: string }[];
  for (const row of cardCodes) used.add(row.code);

  const slotCodes = db.prepare(`SELECT code FROM active_drop_slots`).all() as { code: string }[];
  for (const row of slotCodes) used.add(row.code);

  return used;
}

function pickWeightedDistinctCharacters(
  count: number,
  wishlistedIds: readonly string[],
  charmActive: boolean,
  randomFn: () => number,
  bannerFeaturedIds: readonly string[] = [],
  bannerFeaturedRate: number = 0,
  wishlistMultiplierOverride?: number,
  now: number = Date.now()
): CharacterDef[] {
  return pickSystemWeightedDistinctCharacters(
    CHARACTERS,
    count,
    wishlistedIds,
    charmActive,
    randomFn,
    bannerFeaturedIds,
    bannerFeaturedRate,
    wishlistMultiplierOverride,
    now
  );
}

function bumpInternalQuestProgress(
  db: KageraDatabase,
  userId: string,
  eventKind: "drop" | "claim" | "work" | "minigame" | "social",
  delta: number,
  now: number
): void {
  if (delta <= 0) return;
  const d = new Date(now);
  const dailyKey = `daily:${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  const utcDay = d.getUTCDay();
  const monday = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + (utcDay === 0 ? -6 : 1 - utcDay))
  );
  const weeklyKey = `weekly:${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, "0")}-${String(monday.getUTCDate()).padStart(2, "0")}`;

  const specs: Array<{ periodKey: string; questId: string; target: number }> = [];
  if (eventKind === "drop") {
    specs.push({ periodKey: dailyKey, questId: "daily_drop_3", target: 3 });
    specs.push({ periodKey: weeklyKey, questId: "weekly_drop_15", target: 15 });
  } else if (eventKind === "claim") {
    specs.push({ periodKey: dailyKey, questId: "daily_claim_2", target: 2 });
  } else if (eventKind === "work") {
    specs.push({ periodKey: dailyKey, questId: "daily_work_1", target: 1 });
  } else if (eventKind === "minigame") {
    specs.push({ periodKey: dailyKey, questId: "daily_minigame_1", target: 1 });
  } else if (eventKind === "social") {
    specs.push({ periodKey: weeklyKey, questId: "weekly_social_5", target: 5 });
  }

  const stmt = db.prepare(
    `INSERT INTO user_quest_progress (user_id, period_key, quest_id, progress, claimed, updated_at)
     VALUES (?, ?, ?, ?, 0, ?)
     ON CONFLICT(user_id, period_key, quest_id) DO UPDATE SET
       progress = MIN(?, progress + excluded.progress),
       updated_at = excluded.updated_at`
  );
  for (const s of specs) {
    stmt.run(userId, s.periodKey, s.questId, Math.min(s.target, delta), now, s.target);
  }
}

function mapCardRow(row: CardRow): OwnedCard {
  const frame: FrameId =
    row.frame_preset_id && VALID_FRAME_IDS.has(row.frame_preset_id)
      ? (row.frame_preset_id as FrameId)
      : "common_silver";
  const morph: MorphId = VALID_MORPH_IDS.has(row.morph_preset_id)
    ? (row.morph_preset_id as MorphId)
    : "default_silver";
  const aura: AuraId =
    row.aura_preset_id && VALID_AURA_IDS.has(row.aura_preset_id)
      ? (row.aura_preset_id as AuraId)
      : "none";
  const artFinish: ArtFinishId = VALID_ART_FINISH_IDS.has(row.art_finish)
    ? (row.art_finish as ArtFinishId)
    : DEFAULT_ART_FINISH;

  return {
    code: row.code,
    characterId: row.character_id,
    printNumber: row.print_number,
    stars: row.stars as StarTier,
    isNaturalMint: row.is_natural_mint === 1,
    droppedAt: row.dropped_at,
    grabbedAt: row.grabbed_at ?? row.dropped_at,
    droppedBy: row.dropped_by ?? row.owner_id,
    grabbedBy: row.grabbed_by ?? row.owner_id,
    frameInstanceId: row.frame_instance_id,
    auraInstanceId: row.aura_instance_id,
    cosmetics: {
      frame,
      morph,
      aura,
      artFinish,
    },
    customPortraitUrl: row.custom_portrait_url ?? undefined,
    tag: row.tag ?? null,
    isLocked: row.is_locked === 1,
    isListedOnMarket: row.is_listed === 1,
    bondLevel: Math.max(0, Math.min(10, Number(row.bond_level ?? 0))),
    bondTitle: row.bond_title ?? null,
    isAwakened: row.is_awakened === 1 || Number(row.awakened_tier ?? 0) >= 1,
    awakenedTier: Math.max(
      row.is_awakened === 1 ? 1 : 0,
      Math.min(4, Math.floor(Number(row.awakened_tier ?? 0)))
    ),
    awakenedTitle: row.awakened_title ?? null,
    awakenedAt: row.awakened_at ?? null,
  };
}

export function getFullState(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): GachaState {
  const user = ensureUserExists(db, userId, now);

  const inventory = createEmptyInventory();
  const invRows = db
    .prepare(`SELECT item_slug, quantity FROM user_inventory WHERE user_id = ?`)
    .all(userId) as InventoryRow[];
  for (const row of invRows) {
    if (VALID_ITEM_SLUGS.has(row.item_slug)) {
      inventory[row.item_slug as ItemSlug] = row.quantity;
    }
  }

  const cosmeticRows = db
    .prepare(
      `SELECT
         ci.id,
         ci.owner_id,
         ci.type,
         ci.preset_id,
         ci.created_at,
         COALESCE(cf.code, ca.code) AS equipped_card_code
       FROM cosmetic_instances ci
       LEFT JOIN cards cf ON cf.frame_instance_id = ci.id
       LEFT JOIN cards ca ON ca.aura_instance_id = ci.id
       WHERE ci.owner_id = ?
       ORDER BY ci.created_at DESC`
    )
    .all(userId) as CosmeticRow[];

  const cosmeticInstances: CosmeticInstance[] = cosmeticRows.map((row) => ({
    id: row.id,
    ownerId: row.owner_id,
    type: row.type,
    presetId: row.preset_id as FrameId | AuraId,
    equippedCardCode: row.equipped_card_code,
    createdAt: row.created_at,
  }));

  const cardRows = db
    .prepare(
      `SELECT
         c.code,
         c.owner_id,
         c.character_id,
         c.print_number,
         c.stars,
         c.is_natural_mint,
         c.frame_instance_id,
         cf.preset_id AS frame_preset_id,
         c.morph_preset_id,
         c.aura_instance_id,
         ca.preset_id AS aura_preset_id,
         c.art_finish,
         c.custom_portrait_url,
         c.dropped_at,
         c.dropped_by,
         c.grabbed_by,
         c.grabbed_at,
         c.tag,
         c.is_locked,
         EXISTS(
           SELECT 1 FROM market_listings ml
           WHERE ml.card_code = c.code AND ml.status = 'active'
         ) AS is_listed,
         COALESCE(cb.bond_level, 0) AS bond_level,
         cb.custom_title AS bond_title,
         COALESCE(c.is_awakened, 0) AS is_awakened,
         COALESCE(c.awakened_tier, 0) AS awakened_tier,
         c.awakened_title,
         c.awakened_at
       FROM cards c
       LEFT JOIN cosmetic_instances cf ON cf.id = c.frame_instance_id
       LEFT JOIN cosmetic_instances ca ON ca.id = c.aura_instance_id
       LEFT JOIN card_bonds cb ON cb.card_code = c.code
       WHERE c.owner_id = ?
       ORDER BY COALESCE(c.grabbed_at, c.dropped_at) DESC`
    )
    .all(userId) as CardRow[];

  const cards = cardRows.map(mapCardRow);

  const jobBoardSlots: (string | null)[] = Array.from({ length: JOB_BOARD_SLOT_COUNT }, () => null);
  const jobRows = db
    .prepare(
      `SELECT slot_index, card_code FROM job_board_slots WHERE user_id = ? ORDER BY slot_index ASC`
    )
    .all(userId) as { slot_index: number; card_code: string }[];
  for (const row of jobRows) {
    if (row.slot_index >= 0 && row.slot_index < JOB_BOARD_SLOT_COUNT) {
      jobBoardSlots[row.slot_index] = row.card_code;
    }
  }

  const printCounters: Record<string, number> = {};
  for (const ch of CHARACTERS) {
    printCounters[ch.id] = 0;
  }
  const counterRows = db
    .prepare(`SELECT character_id, next_print FROM character_print_counters`)
    .all() as { character_id: string; next_print: number }[];
  for (const row of counterRows) {
    printCounters[row.character_id] = row.next_print;
  }

  const wishRows = db
    .prepare(`SELECT character_id FROM user_wishlists WHERE user_id = ?`)
    .all(userId) as { character_id: string }[];
  const wishlistedCharacterIds = wishRows.map((r) => r.character_id);

  const wishlistCounts: Record<string, number> = {};
  for (const ch of CHARACTERS) {
    wishlistCounts[ch.id] = 0;
  }
  const wishCountRows = db
    .prepare(`SELECT character_id, COUNT(*) AS cnt FROM user_wishlists GROUP BY character_id`)
    .all() as { character_id: string; cnt: number }[];
  for (const row of wishCountRows) {
    wishlistCounts[row.character_id] = row.cnt;
  }

  const ownedByCode = new Map(cards.map((c) => [c.code, c]));
  const loadedSlots = loadActiveDropSlotsWithAttempts(db, userId, ownedByCode);
  const activeDrop: ActiveDropSlot[] | null =
    loadedSlots.length > 0 ? loadedSlots : null;

  const rosterArtUrls: Record<string, string> = {};
  const rosterArtCrops: Record<string, ArtCropConfig> = {};
  const artRows = db
    .prepare(`SELECT character_id, art_url, pan_y, zoom FROM roster_art WHERE user_id = ?`)
    .all(userId) as {
    character_id: string;
    art_url: string | null;
    pan_y: number;
    zoom: number;
  }[];

  for (const row of artRows) {
    if (row.art_url && row.art_url.trim().length > 0) {
      rosterArtUrls[row.character_id] = row.art_url;
    }
    const crop = normalizeArtCrop({ panY: row.pan_y, zoom: row.zoom });
    if (crop.panY !== DEFAULT_ART_CROP.panY || crop.zoom !== DEFAULT_ART_CROP.zoom) {
      rosterArtCrops[row.character_id] = crop;
    }
  }

  const reminders: ReminderPreferences = createEmptyReminderPreferences();
  const reminderRows = db
    .prepare(`SELECT kind, enabled FROM user_reminders WHERE user_id = ?`)
    .all(userId) as { kind: string; enabled: number }[];
  for (const row of reminderRows) {
    if (ALL_REMINDER_KINDS.includes(row.kind as ReminderKind)) {
      reminders[row.kind as ReminderKind] = row.enabled === 1;
    }
  }

  const mgRow = db
    .prepare(
      `SELECT user_id, prompt, character_id, options_json, correct_index, created_at
       FROM active_minigames WHERE user_id = ?`
    )
    .get(userId) as ActiveMinigameRow | undefined;
  let activeMinigame: ActiveMinigameState | null = null;
  if (mgRow) {
    try {
      const parsedOptions = JSON.parse(mgRow.options_json);
      if (Array.isArray(parsedOptions) && parsedOptions.every((o) => typeof o === "string")) {
        activeMinigame = {
          prompt: mgRow.prompt,
          characterId: mgRow.character_id,
          options: parsedOptions,
          createdAt: mgRow.created_at,
        };
      }
    } catch {
      activeMinigame = null;
    }
  }

  const monthly = computeEffectiveMonthlyProgress(
    user.monthly_daily_month,
    user.monthly_daily_count,
    parseStoredMonthlyTiers(user.monthly_claimed_tiers),
    now
  );

  const limitedClaimRows = db
    .prepare(`SELECT event_id FROM limited_claims WHERE user_id = ?`)
    .all(userId) as { event_id: string }[];
  const claimedLimitedIds = limitedClaimRows.map((r) => r.event_id);

  return {
    serverNow: now,
    lastDailyAt: user.last_daily_at,
    dailyStreak: computeEffectiveDailyStreak(user.daily_streak, user.last_daily_at, now),
    bestDailyStreak: user.best_daily_streak,
    monthlyMonthKey: monthly.monthKey,
    monthlyDailyCount: monthly.count,
    monthlyClaimedTiers: monthly.claimedTiers,
    lastDropAt: user.last_drop_at,
    lastGrabAt: user.last_grab_at,
    lastWorkAt: user.last_work_at,
    lastMinigameAt: user.last_minigame_at,
    lastVoteAt: user.last_vote_at,
    votesCount: user.votes_count,
    wishlistCharmUntil: user.wishlist_charm_until,
    reminders,
    activeMinigame,
    inventory,
    cosmeticInstances,
    gems: inventory.gems,
    totalDropsIssued: getGlobalDropsIssued(db),
    printCounters,
    cards,
    wishlistedCharacterIds,
    wishlistCounts,
    activeDrop,
    rosterArtUrls,
    rosterArtCrops,
    jobBoardSlots,
    claimedLimitedIds,
  };
}

export function claimLimitedCardTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  eventId: string = KAGERA_DEC_2026_ID,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): { state: GachaState; card: OwnedCard; character: CharacterDef } {
  const char = getLimitedCharacterById(eventId);
  if (!char || !char.limitedEdition) {
    throw new EconomyError(404, `Unknown limited edition event "${eventId}".`);
  }
  if (!isLimitedEditionActive(char, now)) {
    const label = char.limitedEdition.editionLabel;
    if (now < char.limitedEdition.startsAt) {
      throw new EconomyError(400, `The ${label} Limited Edition card is not open yet.`);
    }
    throw new EconomyError(
      400,
      `The ${label} Limited Edition claim window has ended and is no longer obtainable.`
    );
  }

  let mintedCode = "";

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);

    const existing = db
      .prepare(`SELECT card_code FROM limited_claims WHERE user_id = ? AND event_id = ?`)
      .get(userId, eventId) as { card_code: string } | undefined;
    if (existing) {
      throw new EconomyError(
        400,
        `You already claimed the ${char.limitedEdition!.editionLabel} Limited Edition ${char.name} card ([${existing.card_code}]).`
      );
    }

    const totalDrops = getGlobalDropsIssued(db);
    const usedCodes = getUsedCardCodes(db);
    mintedCode = generateUniqueCardCode(usedCodes, totalDrops, randomFn);
    const nextDrops = totalDrops + 1;
    setGlobalDropsIssued(db, nextDrops);

    // Internal print_number=1 and stars=5 satisfy DB checks; limitedEdition.hideStarsAndPrint
    // hides both stars and print number across card rendering, Discord embeds, and Web UI.
    db.prepare(
      `INSERT INTO cards
         (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
       VALUES (?, ?, ?, 1, 5, 1, NULL, 'default_silver', NULL, ?, NULL, ?, ?, ?, ?)`
    ).run(mintedCode, userId, char.id, DEFAULT_ART_FINISH, now, userId, userId, now);

    db.prepare(
      `INSERT INTO limited_claims (user_id, event_id, card_code, claimed_at)
       VALUES (?, ?, ?, ?)`
    ).run(userId, eventId, mintedCode, now);
  });

  tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === mintedCode);
  if (!card) {
    throw new EconomyError(500, "Failed to read newly claimed limited edition card.");
  }
  return { state, card, character: char };
}

export function claimDailyReward(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): {
  state: GachaState;
  granted: Partial<Record<ItemSlug, number>>;
  streakPayout: DailyStipendPayout;
  unlockedMonthlyTiers: MonthlyPrizeTierDef[];
  crownBonusGold: number;
} {
  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    if (user.last_daily_at !== null) {
      const elapsed = now - user.last_daily_at;
      if (elapsed < DAILY_COOLDOWN_MS) {
        const remainingSec = Math.ceil((DAILY_COOLDOWN_MS - elapsed) / 1000);
        throw new EconomyError(
          400,
          `Daily reward already claimed. Next claim available in ${remainingSec}s.`
        );
      }
    }

    const nextStreak = computeNextDailyStreak(user.daily_streak, user.last_daily_at, now);
    const nextBest = Math.max(user.best_daily_streak, nextStreak);
    const streakPayout = calculateDailyStipendPayout(nextStreak);

    const effectiveMonthly = computeEffectiveMonthlyProgress(
      user.monthly_daily_month,
      user.monthly_daily_count,
      parseStoredMonthlyTiers(user.monthly_claimed_tiers),
      now
    );
    const nextMonthlyCount = effectiveMonthly.count + 1;
    const unlockedMonthlyTiers = getNewlyUnlockedMonthlyTiers(
      nextMonthlyCount,
      effectiveMonthly.claimedTiers
    );
    const nextClaimedTiers = [
      ...effectiveMonthly.claimedTiers,
      ...unlockedMonthlyTiers.map((tier) => tier.id),
    ];

    db.prepare(
      `UPDATE users
       SET last_daily_at = ?,
           daily_streak = ?,
           best_daily_streak = ?,
           monthly_daily_month = ?,
           monthly_daily_count = ?,
           monthly_claimed_tiers = ?
       WHERE user_id = ?`
    ).run(
      now,
      nextStreak,
      nextBest,
      effectiveMonthly.monthKey,
      nextMonthlyCount,
      JSON.stringify(nextClaimedTiers),
      userId
    );

    const granted: Partial<Record<ItemSlug, number>> = {};
    const stipendEntries: [ItemSlug, number][] = [
      ["gold", streakPayout.total.gold],
      ["tickets", streakPayout.total.tickets],
      ["ink_essence", streakPayout.total.ink_essence],
    ];
    for (const [slug, qty] of stipendEntries) {
      if (qty > 0) {
        addItemQty(db, userId, slug, qty);
        granted[slug] = (granted[slug] ?? 0) + qty;
      }
    }

    for (const tier of unlockedMonthlyTiers) {
      for (const [slug, qty] of Object.entries(tier.rewards)) {
        if (qty && qty > 0) {
          addItemQty(db, userId, slug as ItemSlug, qty);
          granted[slug as ItemSlug] = (granted[slug as ItemSlug] ?? 0) + qty;
        }
      }
    }

    let crownBonusGold = 0;
    if (isUserHoldingActiveCrownInternal(db, userId, now) && (granted.gold ?? 0) > 0) {
      crownBonusGold = Math.max(1, Math.round((granted.gold ?? 0) * ECONOMY_CROWN_GOLD_BONUS_RATE));
      addItemQty(db, userId, "gold", crownBonusGold);
      granted.gold = (granted.gold ?? 0) + crownBonusGold;
    }

    return { granted, streakPayout, unlockedMonthlyTiers, crownBonusGold };
  });

  const { granted, streakPayout, unlockedMonthlyTiers, crownBonusGold } = tx();
  return { state: getFullState(db, userId, now), granted, streakPayout, unlockedMonthlyTiers, crownBonusGold };
}

export function claimVoteRewardTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): {
  state: GachaState;
  granted: Partial<Record<ItemSlug, number>>;
  votesCount: number;
} {
  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    if (user.last_vote_at !== null) {
      const elapsed = now - user.last_vote_at;
      if (elapsed < VOTE_COOLDOWN_MS) {
        const remainingMs = VOTE_COOLDOWN_MS - elapsed;
        throw new EconomyError(
          400,
          `Vote reward already claimed. You can vote again in ${formatCountdown(remainingMs)}.`
        );
      }
    }

    const granted: Partial<Record<ItemSlug, number>> = {};
    for (const [slug, qty] of Object.entries(VOTE_REWARD)) {
      if (qty && qty > 0) {
        addItemQty(db, userId, slug as ItemSlug, qty);
        granted[slug as ItemSlug] = qty;
      }
    }

    const nextVotesCount = user.votes_count + 1;
    db.prepare(
      `UPDATE users SET last_vote_at = ?, votes_count = ? WHERE user_id = ?`
    ).run(now, nextVotesCount, userId);

    return { granted, votesCount: nextVotesCount };
  });

  const { granted, votesCount } = tx();
  return { state: getFullState(db, userId, now), granted, votesCount };
}

export function performThreeCardDropTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  options: { useDropPass?: boolean; guildId?: string | null; randomFn?: () => number; now?: number } = {}
): {
  state: GachaState;
  drop: ActiveDropSlot[];
  usedDropPass: boolean;
  weekendBoostActive: boolean;
  bonusGlassStarAwarded: boolean;
  dropPartyActive: boolean;
  dropPartyGoldBonus: number;
  crownLuckActive: boolean;
  surgeProgress: { drops: number; threshold: number; triggered: boolean } | null;
} {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const useDropPass = Boolean(options.useDropPass);

  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    const onCooldown =
      user.last_drop_at !== null && now - user.last_drop_at < DROP_COOLDOWN_MS;

    let consumedPass = false;
    if (onCooldown) {
      if (!useDropPass) {
        const remainingSec = Math.ceil((DROP_COOLDOWN_MS - (now - user.last_drop_at!)) / 1000);
        throw new EconomyError(
          400,
          `3-Card Drop is on cooldown (${remainingSec}s left). Wait or use a Drop Pass.`
        );
      }
      consumeItemQty(db, userId, "drop_pass", 1, "Drop Pass");
      consumedPass = true;
    }

    const charmActive =
      user.wishlist_charm_until !== null && user.wishlist_charm_until > now;
    const { multiplier: baseWishlistMultiplier, weekendActive } =
      computeEffectiveWishlistMultiplier(charmActive, now);

    const dropPartyRow = options.guildId
      ? db
          .prepare(`SELECT 1 FROM drop_parties WHERE guild_id = ? AND ends_at > ? LIMIT 1`)
          .get(options.guildId, now)
      : undefined;
    const dropPartyActive = Boolean(dropPartyRow);
    const wishlistMultiplier = dropPartyActive
      ? Math.min(6.0, baseWishlistMultiplier + 1.0)
      : baseWishlistMultiplier;

    const wishRows = db
      .prepare(`SELECT character_id FROM user_wishlists WHERE user_id = ?`)
      .all(userId) as { character_id: string }[];
    const wishlistedIds = wishRows.map((r) => r.character_id);

    const usedCodes = getUsedCardCodes(db);
    const activeBanner = getEventBannerById(user.active_banner_id);
    const picked = pickWeightedDistinctCharacters(
      3,
      wishlistedIds,
      charmActive,
      randomFn,
      activeBanner.featuredCharacterIds,
      activeBanner.featuredRatePerSlot,
      wishlistMultiplier,
      now
    );
    let dropCount = getGlobalDropsIssued(db);

    db.prepare(`DELETE FROM active_drop_slots WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM active_drop_slot_attempts WHERE drop_owner_id = ?`).run(userId);

    const insertSlot = db.prepare(
      `INSERT INTO active_drop_slots
        (user_id, slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    );

    const pityCheck = computeEffectiveFiveStarPityChance(user.pity_drops_since_5star ?? 0);
    const crownLuckActive = isUserHoldingActiveCrownInternal(db, userId, now);
    const preparedSlots = picked.map((character, idx) => {
      const nextPrint = allocateNextPrintNumber(db, character.id);
      const code = generateUniqueCardCode(usedCodes, dropCount, randomFn, OG_CODE_THRESHOLD);
      usedCodes.add(code);
      dropCount += 1;
      let stars = rollStarQuality(randomFn);
      // Cursed Crown holder receives exact 2x 5★ Natural Mint Drop Luck (10% -> 20% per slot)
      if (stars < 5 && crownLuckActive) {
        if (randomFn() < 1 / 9) {
          stars = 5;
        }
      }
      if (stars < 5 && !pityCheck.guaranteed && pityCheck.extraBonusChance > 0) {
        if (1 - randomFn() < pityCheck.extraBonusChance) {
          stars = 5;
        }
      }
      return {
        idx,
        code,
        characterId: character.id,
        nextPrint,
        stars,
      };
    });

    if (
      pityCheck.guaranteed &&
      !preparedSlots.some((s) => s.stars === 5) &&
      preparedSlots.length > 0
    ) {
      preparedSlots[0].stars = 5;
    }

    const rolledFiveStarMint = preparedSlots.some((s) => s.stars === 5);
    const nextPityCount = rolledFiveStarMint ? 0 : (user.pity_drops_since_5star ?? 0) + 1;

    for (const slot of preparedSlots) {
      insertSlot.run(
        userId,
        slot.idx,
        slot.code,
        slot.characterId,
        slot.nextPrint,
        slot.stars,
        slot.stars === 5 ? 1 : 0,
        now + slot.idx
      );
    }

    setGlobalDropsIssued(db, dropCount);
    db.prepare(
      `UPDATE users
       SET last_drop_at = ?, drops_count = drops_count + 1, pity_drops_since_5star = ?
       WHERE user_id = ?`
    ).run(now, nextPityCount, userId);
    bumpInternalQuestProgress(db, userId, "drop", 1, now);
    bumpClanWeeklyDropsInternal(db, userId, now);
    recordWeeklyDropScore(db, userId, now);

    let bonusGlassStarAwarded = false;
    if (weekendActive && randomFn() < WEEKEND_GLASS_STAR_BONUS_CHANCE) {
      addItemQty(db, userId, "glass_star_entity", 1);
      bonusGlassStarAwarded = true;
    }

    const dropPartyGoldBonus = dropPartyActive ? 50 : 0;
    if (dropPartyGoldBonus > 0) {
      addItemQty(db, userId, "gold", dropPartyGoldBonus);
    }

    const surgeProgress = options.guildId
      ? recordGuildSurgeDropInternal(db, options.guildId, now)
      : null;

    return {
      consumedPass,
      weekendActive,
      bonusGlassStarAwarded,
      dropPartyActive,
      dropPartyGoldBonus,
      crownLuckActive,
      surgeProgress,
    };
  });

  const {
    consumedPass,
    weekendActive,
    bonusGlassStarAwarded,
    dropPartyActive,
    dropPartyGoldBonus,
    crownLuckActive,
    surgeProgress,
  } = tx();
  const state = getFullState(db, userId, now);
  return {
    state,
    drop: state.activeDrop ?? [],
    usedDropPass: consumedPass,
    weekendBoostActive: weekendActive,
    bonusGlassStarAwarded,
    dropPartyActive,
    dropPartyGoldBonus,
    crownLuckActive,
    surgeProgress,
  };
}

export function claimDropSlotTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  slotIndex: number,
  now: number = Date.now()
): { state: GachaState; claimedCard: OwnedCard } {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 2) {
    throw new EconomyError(400, "Invalid drop slot index.");
  }

  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);

    const slot = db
      .prepare(
        `SELECT slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed
         FROM active_drop_slots
         WHERE user_id = ? AND slot_index = ?`
      )
      .get(userId, slotIndex) as ActiveSlotRow | undefined;

    if (!slot) {
      throw new EconomyError(404, "Drop slot not found.");
    }
    if (slot.claimed === 1) {
      throw new EconomyError(409, "This card has already been claimed.");
    }

    if (user.last_grab_at !== null) {
      const elapsed = now - user.last_grab_at;
      if (elapsed < GRAB_COOLDOWN_MS) {
        const remainingMs = GRAB_COOLDOWN_MS - elapsed;
        throw new EconomyError(
          400,
          `Grab is on cooldown (${formatCountdown(remainingMs)} left). Wait before claiming another card.`
        );
      }
    }

    db.prepare(
      `INSERT INTO cards
        (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, ?, NULL, ?, ?, ?, ?)`
    ).run(
      slot.code,
      userId,
      slot.character_id,
      slot.print_number,
      slot.stars,
      slot.is_natural_mint,
      DEFAULT_ART_FINISH,
      slot.dropped_at,
      userId,
      userId,
      now
    );

    db.prepare(
      `UPDATE active_drop_slots SET claimed = 1, claimed_by = ? WHERE user_id = ? AND slot_index = ?`
    ).run(userId, userId, slotIndex);

    db.prepare(
      `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
    ).run(now, userId);

    return slot.code;
  });

  const claimedCode = tx();
  const state = getFullState(db, userId, now);
  const claimedCard = state.cards.find((c) => c.code === claimedCode)!;
  return { state, claimedCard };
}

export function performSinglePullTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  options: { randomFn?: () => number; now?: number } = {}
): { state: GachaState; pulledCard: OwnedCard } {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    consumeItemQty(db, userId, "tickets", SINGLE_PULL_TICKET_COST, "Drop Tickets");

    const charmActive =
      user.wishlist_charm_until !== null && user.wishlist_charm_until > now;

    const wishRows = db
      .prepare(`SELECT character_id FROM user_wishlists WHERE user_id = ?`)
      .all(userId) as { character_id: string }[];
    const wishlistedIds = wishRows.map((r) => r.character_id);

    const usedCodes = getUsedCardCodes(db);
    const [character] = pickWeightedDistinctCharacters(
      1,
      wishlistedIds,
      charmActive,
      randomFn,
      [],
      0,
      undefined,
      now
    );
    const dropCount = getGlobalDropsIssued(db);
    const nextPrint = allocateNextPrintNumber(db, character.id);
    const code = generateUniqueCardCode(usedCodes, dropCount, randomFn, OG_CODE_THRESHOLD);
    const stars = rollStarQuality(randomFn);
    const isNaturalMint = stars === 5 ? 1 : 0;

    db.prepare(
      `INSERT INTO cards
        (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, ?, NULL, ?, ?, ?, ?)`
    ).run(
      code,
      userId,
      character.id,
      nextPrint,
      stars,
      isNaturalMint,
      DEFAULT_ART_FINISH,
      now,
      userId,
      userId,
      now
    );

    db.prepare(`DELETE FROM active_drop_slots WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM active_drop_slot_attempts WHERE drop_owner_id = ?`).run(userId);
    db.prepare(
      `INSERT INTO active_drop_slots
        (user_id, slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed, claimed_by)
       VALUES (?, 0, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(userId, code, character.id, nextPrint, stars, isNaturalMint, now, userId);

    setGlobalDropsIssued(db, dropCount + 1);
    return code;
  });

  const pulledCode = tx();
  const state = getFullState(db, userId, now);
  const pulledCard = state.cards.find((c) => c.code === pulledCode)!;
  return { state, pulledCard };
}

export function activateWishlistCharmTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): { state: GachaState; activeUntil: number } {
  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    consumeItemQty(db, userId, "wishlist_charm", 1, "Wishlist Charm");

    const base =
      user.wishlist_charm_until !== null && user.wishlist_charm_until > now
        ? user.wishlist_charm_until
        : now;
    const activeUntil = base + WISHLIST_CHARM_DURATION_MS;

    db.prepare(`UPDATE users SET wishlist_charm_until = ? WHERE user_id = ?`).run(
      activeUntil,
      userId
    );
    return activeUntil;
  });

  const activeUntil = tx();
  return { state: getFullState(db, userId, now), activeUntil };
}

export function isCardInOpenTrade(db: KageraDatabase, cardCode: string): boolean {
  const clean = cardCode.trim().toLowerCase();
  if (!clean) return false;
  const openTrades = db
    .prepare(
      `SELECT initiator_cards_json, partner_cards_json
       FROM trades WHERE status = 'open'`
    )
    .all() as { initiator_cards_json: string; partner_cards_json: string }[];

  for (const row of openTrades) {
    try {
      const a = JSON.parse(row.initiator_cards_json) as unknown;
      if (Array.isArray(a) && a.some((c) => typeof c === "string" && c.toLowerCase() === clean)) {
        return true;
      }
      const b = JSON.parse(row.partner_cards_json) as unknown;
      if (Array.isArray(b) && b.some((c) => typeof c === "string" && c.toLowerCase() === clean)) {
        return true;
      }
    } catch {
      // Ignore malformed legacy JSON
    }
  }
  return false;
}

export function burnCardsTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  rawCardCodes: readonly string[],
  now: number = Date.now()
): { state: GachaState; burnedCodes: string[]; payout: AggregatedBurnPayout } {
  const uniqueCodes = Array.from(
    new Set(
      rawCardCodes
        .filter((c): c is string => typeof c === "string")
        .map((c) => c.trim())
        .filter((c) => c.length > 0)
    )
  );

  if (uniqueCodes.length === 0) {
    throw new EconomyError(400, "Select at least one card to burn.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);

    const targets: { code: string; stars: StarTier; printNumber: number }[] = [];
    const getCard = db.prepare(
      `SELECT
         c.code,
         c.stars,
         c.print_number,
         c.frame_instance_id,
         c.aura_instance_id,
         c.is_locked,
         EXISTS(
           SELECT 1 FROM market_listings ml
           WHERE ml.card_code = c.code AND ml.status = 'active'
         ) AS is_listed
       FROM cards c WHERE LOWER(c.code) = LOWER(?) AND c.owner_id = ?`
    );

    for (const code of uniqueCodes) {
      const row = getCard.get(code, userId) as
        | {
            code: string;
            stars: number;
            print_number: number;
            frame_instance_id: string | null;
            aura_instance_id: string | null;
            is_locked: number;
            is_listed: number;
          }
        | undefined;

      if (!row) {
        throw new EconomyError(404, `Card [${code}] was not found in your collection.`);
      }
      if (row.is_locked === 1) {
        throw new EconomyError(
          400,
          `Card [${row.code}] is locked. Unlock it first before burning.`
        );
      }
      if (row.is_listed === 1) {
        throw new EconomyError(
          400,
          `Card [${row.code}] is currently listed on the Marketplace. Cancel its listing before burning.`
        );
      }
      if (isCardInOpenTrade(db, row.code)) {
        throw new EconomyError(
          400,
          `Card [${row.code}] is currently offered in an open trade. Cancel or remove it from the trade before burning.`
        );
      }
      const inAuction = db
        .prepare(`SELECT 1 FROM card_auctions WHERE LOWER(card_code) = LOWER(?) AND status = 'active'`)
        .get(row.code);
      if (inAuction) {
        throw new EconomyError(
          400,
          `Card [${row.code}] is currently in an active Card Auction and cannot be burned.`
        );
      }
      const inGiveaway = db
        .prepare(`SELECT 1 FROM giveaways WHERE LOWER(card_code) = LOWER(?) AND status = 'active'`)
        .get(row.code);
      if (inGiveaway) {
        throw new EconomyError(
          400,
          `Card [${row.code}] is currently escrowed in an active Giveaway and cannot be burned.`
        );
      }
      if (row.frame_instance_id || row.aura_instance_id) {
        throw new EconomyError(
          400,
          `Card [${row.code}] has an equipped Frame or Aura. Use a Swap Orb in the Workshop to unbind cosmetics before burning.`
        );
      }
      targets.push({
        code: row.code,
        stars: row.stars as StarTier,
        printNumber: row.print_number,
      });
    }

    const payout = calculateMultiBurnPayout(targets);

    const deleteCard = db.prepare(`DELETE FROM cards WHERE code = ? AND owner_id = ?`);
    const deleteSlot = db.prepare(`DELETE FROM active_drop_slots WHERE code = ?`);
    for (const target of targets) {
      deleteCard.run(target.code, userId);
      deleteSlot.run(target.code);
    }

    addItemQty(db, userId, "gold", payout.gold);
    addItemQty(db, userId, "ink_essence", payout.inkEssence);
    bumpInternalQuestProgress(db, userId, "social", targets.length, now);
    for (const [dustSlug, qty] of Object.entries(payout.dust)) {
      if (qty && qty > 0) {
        addItemQty(db, userId, dustSlug as ItemSlug, qty);
      }
    }

    db.prepare(`UPDATE users SET burns_count = burns_count + ? WHERE user_id = ?`).run(
      targets.length,
      userId
    );

    return { burnedCodes: targets.map((t) => t.code), payout };
  });

  const { burnedCodes, payout } = tx();
  return { state: getFullState(db, userId, now), burnedCodes, payout };
}

export function upgradeCardStarTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  cardCode: string,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard } {
  const code = cardCode.trim();
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const row = db
      .prepare(`SELECT code, character_id, stars, is_natural_mint FROM cards WHERE code = ? AND owner_id = ?`)
      .get(code, userId) as
      | { code: string; character_id: string; stars: number; is_natural_mint: number }
      | undefined;

    if (!row) {
      throw new EconomyError(404, `Card [${code}] not found.`);
    }

    if (getCharacterById(row.character_id).limitedEdition?.hideStarsAndPrint) {
      throw new EconomyError(
        400,
        `Card [${code}] is a Limited Edition card without star tiers and cannot be polished.`
      );
    }

    const cost = getStarUpgradeCost(row.stars as StarTier);
    if (!cost) {
      throw new EconomyError(400, `Card [${code}] is already at 5★ maximum quality.`);
    }

    consumeItemQty(db, userId, "gold", cost.gold, "Gold");
    consumeItemQty(db, userId, cost.dustSlug, cost.dustQty, `${cost.fromStars}★ Star Dust`);
    if (cost.inkEssence > 0) {
      consumeItemQty(db, userId, "ink_essence", cost.inkEssence, "Ink / Essence");
    }

    // Crucially: do NOT modify is_natural_mint; only original 5★ drops keep is_natural_mint = 1
    db.prepare(`UPDATE cards SET stars = ? WHERE code = ? AND owner_id = ?`).run(
      cost.toStars,
      code,
      userId
    );
  });

  tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === code)!;
  return { state, card };
}

export interface MaxUpgradeCardResult {
  state: GachaState;
  card: OwnedCard;
  fromStars: StarTier;
  toStars: StarTier;
  stepsCompleted: number;
  totalGold: number;
  totalInk: number;
  dustSpent: Partial<Record<DustSlug, number>>;
}

export function upgradeCardToMaxTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  cardCode: string,
  now: number = Date.now()
): MaxUpgradeCardResult {
  const code = cardCode.trim();
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const row = db
      .prepare(`SELECT code, character_id, stars FROM cards WHERE LOWER(code) = LOWER(?) AND owner_id = ?`)
      .get(code, userId) as { code: string; character_id: string; stars: number } | undefined;

    if (!row) {
      throw new EconomyError(404, `Card [${code}] not found.`);
    }
    if (getCharacterById(row.character_id).limitedEdition?.hideStarsAndPrint) {
      throw new EconomyError(
        400,
        `Card [${row.code}] is a Limited Edition card without star tiers and cannot be polished.`
      );
    }

    const fromStars = row.stars as StarTier;
    let currentStars = fromStars;
    if (!getStarUpgradeCost(currentStars)) {
      throw new EconomyError(400, `Card [${row.code}] is already at 5★ maximum quality.`);
    }

    let stepsCompleted = 0;
    let totalGold = 0;
    let totalInk = 0;
    const dustSpent: Partial<Record<DustSlug, number>> = {};

    while (currentStars < 5) {
      const cost = getStarUpgradeCost(currentStars);
      if (!cost) break;
      const haveGold = getItemQty(db, userId, "gold");
      const haveDust = getItemQty(db, userId, cost.dustSlug);
      const haveInk = cost.inkEssence > 0 ? getItemQty(db, userId, "ink_essence") : 0;

      if (haveGold < cost.gold || haveDust < cost.dustQty || haveInk < cost.inkEssence) {
        if (stepsCompleted === 0) {
          // Throw the exact helpful shortage message from the first missing material
          if (haveGold < cost.gold) {
            throw new EconomyError(400, `Not enough Gold (need ${cost.gold.toLocaleString()}, have ${haveGold.toLocaleString()}).`);
          }
          if (haveDust < cost.dustQty) {
            throw new EconomyError(
              400,
              `Not enough ${cost.fromStars}★ Star Dust (need ${cost.dustQty}, have ${haveDust}).`
            );
          }
          throw new EconomyError(400, `Not enough Ink Essence (need ${cost.inkEssence}, have ${haveInk}).`);
        }
        break;
      }

      consumeItemQty(db, userId, "gold", cost.gold, "Gold");
      consumeItemQty(db, userId, cost.dustSlug, cost.dustQty, `${cost.fromStars}★ Star Dust`);
      if (cost.inkEssence > 0) {
        consumeItemQty(db, userId, "ink_essence", cost.inkEssence, "Ink / Essence");
      }

      totalGold += cost.gold;
      totalInk += cost.inkEssence;
      dustSpent[cost.dustSlug] = (dustSpent[cost.dustSlug] ?? 0) + cost.dustQty;
      currentStars = cost.toStars;
      stepsCompleted += 1;
    }

    db.prepare(`UPDATE cards SET stars = ? WHERE code = ? AND owner_id = ?`).run(
      currentStars,
      row.code,
      userId
    );

    return {
      actualCode: row.code,
      fromStars,
      toStars: currentStars,
      stepsCompleted,
      totalGold,
      totalInk,
      dustSpent,
    };
  });

  const res = tx();
  const state = getFullState(db, userId, now);
  const card = state.cards.find((c) => c.code === res.actualCode)!;
  return {
    state,
    card,
    fromStars: res.fromStars,
    toStars: res.toStars,
    stepsCompleted: res.stepsCompleted,
    totalGold: res.totalGold,
    totalInk: res.totalInk,
    dustSpent: res.dustSpent,
  };
}

export const MAX_BULK_SHOP_PURCHASE_QTY = 500;

export function purchaseShopItemTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  shopItemId: string,
  now: number = Date.now(),
  quantity: number = 1
): {
  state: GachaState;
  createdInstanceId: string | null;
  createdInstanceIds: string[];
  quantity: number;
} {
  if (shopItemId.trim().toLowerCase().startsWith("craft_frame_")) {
    throw new EconomyError(
      403,
      "Direct frame buying is disabled. Invoke Sumi-e Frame Relics via `k!shop frames` (`k!buy common` / `legendary` / `mythic`)."
    );
  }
  const item = SHOP_CATALOG_MAP[shopItemId];
  if (!item) {
    throw new EconomyError(404, "Shop item not found.");
  }
  if (item.reward.kind === "frame_instance") {
    throw new EconomyError(
      403,
      "Direct frame buying is disabled. Invoke Sumi-e Frame Relics via `k!shop frames`."
    );
  }
  const safeQty = Math.floor(quantity);
  if (!Number.isFinite(quantity) || safeQty < 1) {
    throw new EconomyError(400, "Purchase amount must be at least 1.");
  }
  if (safeQty > MAX_BULK_SHOP_PURCHASE_QTY) {
    throw new EconomyError(
      400,
      `You can buy at most ${MAX_BULK_SHOP_PURCHASE_QTY.toLocaleString()}× in a single transaction.`
    );
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);

    for (const cost of item.costs) {
      const label = ITEM_CATALOG_MAP[cost.slug]?.name ?? cost.slug;
      consumeItemQty(db, userId, cost.slug, cost.quantity * safeQty, label);
    }

    if (item.reward.kind === "frame_instance") {
      const insertCosmetic = db.prepare(
        `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
         VALUES (?, ?, 'frame', ?, ?)`
      );
      const created: string[] = [];
      for (let i = 0; i < safeQty; i++) {
        const instanceId = `frm_${crypto.randomBytes(6).toString("hex")}`;
        insertCosmetic.run(instanceId, userId, item.reward.presetId, now);
        created.push(instanceId);
      }
      return created;
    }

    addItemQty(db, userId, item.reward.slug, item.reward.quantity * safeQty);
    return [] as string[];
  });

  const createdInstanceIds = tx();
  return {
    state: getFullState(db, userId, now),
    createdInstanceId: createdInstanceIds[0] ?? null,
    createdInstanceIds,
    quantity: safeQty,
  };
}

export interface VerifiedPaymentReceipt {
  provider: "stripe" | "paypal" | "tebex" | "admin_grant";
  receiptId: string;
}

export function purchaseGemPackTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  packId: string,
  now: number = Date.now(),
  verifiedReceipt?: VerifiedPaymentReceipt
): { state: GachaState; pack: GemStorePackDef; orderId: string } {
  if (
    !verifiedReceipt ||
    !verifiedReceipt.provider ||
    typeof verifiedReceipt.receiptId !== "string" ||
    !/^[a-zA-Z0-9._-]{6,120}$/.test(verifiedReceipt.receiptId.trim())
  ) {
    throw new EconomyError(
      403,
      "Unverified Gem checkout is disabled. Gems can only be granted through a verified payment provider receipt or earned in-game."
    );
  }
  const pack = GEM_STORE_PACKS_MAP[packId.trim()];
  if (!pack) {
    throw new EconomyError(404, "Gem pack not found.");
  }

  const normalizedOrderId = `${verifiedReceipt.provider}:${verifiedReceipt.receiptId.trim()}`;

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const existing = db
      .prepare(`SELECT id FROM gem_orders WHERE id = ?`)
      .get(normalizedOrderId);
    if (existing) {
      throw new EconomyError(409, "This payment receipt has already been redeemed.");
    }
    db.prepare(
      `INSERT INTO gem_orders (id, user_id, pack_id, gems_granted, amount_usd_cents, currency, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'USD', 'completed', ?)`
    ).run(normalizedOrderId, userId, pack.id, pack.gems, pack.priceUsdCents, now);

    addItemQty(db, userId, "gems", pack.gems);
    return normalizedOrderId;
  });

  const orderId = tx();
  return { state: getFullState(db, userId, now), pack, orderId };
}

export type WorkshopCosmeticAction =
  | { action: "equip_frame"; instanceId: string }
  | { action: "remove_frame" }
  | { action: "apply_morph"; morphId: MorphId }
  | { action: "equip_aura_instance"; instanceId: string }
  | { action: "inscribe_aura"; auraId: Exclude<AuraId, "none"> }
  | { action: "remove_aura" }
  | { action: "set_art_finish"; artFinish: ArtFinishId };

export const MORPH_SESSION_MAX_ROLLS = 10;
export const MORPH_SESSION_TTL_MS = 15 * 60 * 1000;

export interface MorphSessionRecord {
  id: string;
  userId: string;
  cardCode: string;
  currentMorphId: MorphId;
  rollsUsed: number;
  maxRolls: number;
  status: "active" | "kept" | "discarded";
  createdAt: number;
  expiresAt: number;
}

interface RawMorphSessionRow {
  id: string;
  user_id: string;
  card_code: string;
  current_morph_id: string;
  rolls_used: number;
  max_rolls: number;
  status: string;
  created_at: number;
  expires_at: number;
}

function mapMorphSessionRow(row: RawMorphSessionRow): MorphSessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    cardCode: row.card_code,
    currentMorphId: row.current_morph_id as MorphId,
    rollsUsed: row.rolls_used,
    maxRolls: row.max_rolls,
    status: (row.status as MorphSessionRecord["status"]) ?? "active",
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/**
 * Spends 1× Glass Star Entity atomically to start a 10-roll Color Hunt Morph session
 * and immediately generates Roll 1/10 (card is not mutated until Keep is clicked).
 */
export function startMorphSessionTx(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): { session: MorphSessionRecord; morph: MorphPalette; remainingEntities: number } {
  const code = rawCode.trim().toLowerCase();
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const card = db
      .prepare(`SELECT code, owner_id, morph_preset_id FROM cards WHERE code = ? AND owner_id = ?`)
      .get(code, userId) as { code: string; owner_id: string; morph_preset_id: string } | undefined;
    if (!card) {
      throw new EconomyError(404, `Card [${code}] was not found in your collection.`);
    }

    consumeItemQty(
      db,
      userId,
      "glass_star_entity",
      1,
      "Glass Star Entity (earned from Job Board kwork)"
    );

    const rolled = rollRandomColorHuntMorph(card.morph_preset_id, randomFn);
    const sessionId = `ms_${crypto.randomBytes(5).toString("hex")}`;
    const expiresAt = now + MORPH_SESSION_TTL_MS;

    db.prepare(
      `INSERT INTO morph_sessions (id, user_id, card_code, current_morph_id, rolls_used, max_rolls, status, created_at, expires_at)
       VALUES (?, ?, ?, ?, 1, ?, 'active', ?, ?)`
    ).run(sessionId, userId, code, rolled.id, MORPH_SESSION_MAX_ROLLS, now, expiresAt);

    const row = db
      .prepare(`SELECT * FROM morph_sessions WHERE id = ?`)
      .get(sessionId) as RawMorphSessionRow;
    const invRow = db
      .prepare(`SELECT quantity FROM user_inventory WHERE user_id = ? AND item_slug = 'glass_star_entity'`)
      .get(userId) as { quantity: number } | undefined;

    return {
      session: mapMorphSessionRow(row),
      morph: getMorphById(rolled.id),
      remainingEntities: invRow?.quantity ?? 0,
    };
  });
  return tx();
}

/**
 * Consumes 1 free reroll inside an active 10-roll Morph session (up to max_rolls = 10).
 */
export function rerollMorphSessionTx(
  db: KageraDatabase,
  userId: string,
  sessionId: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): { session: MorphSessionRecord; morph: MorphPalette } {
  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT * FROM morph_sessions WHERE id = ?`)
      .get(sessionId) as RawMorphSessionRow | undefined;
    if (!row) {
      throw new EconomyError(404, "Morph session not found or already closed.");
    }
    if (row.user_id !== userId) {
      throw new EconomyError(403, "Only the collector who started this morph session can roll.");
    }
    if (row.status !== "active") {
      throw new EconomyError(400, "This morph session is already finished.");
    }
    if (now > row.expires_at) {
      db.prepare(`UPDATE morph_sessions SET status = 'discarded' WHERE id = ?`).run(sessionId);
      throw new EconomyError(400, "This morph session expired.");
    }
    if (row.rolls_used >= row.max_rolls) {
      throw new EconomyError(400, "All 10 rolls used. Click Keep Morph or Discard.");
    }

    const rolled = rollRandomColorHuntMorph(row.current_morph_id, randomFn);
    const nextRollsUsed = row.rolls_used + 1;
    db.prepare(
      `UPDATE morph_sessions SET current_morph_id = ?, rolls_used = ? WHERE id = ?`
    ).run(rolled.id, nextRollsUsed, sessionId);

    const updated = db
      .prepare(`SELECT * FROM morph_sessions WHERE id = ?`)
      .get(sessionId) as RawMorphSessionRow;
    return {
      session: mapMorphSessionRow(updated),
      morph: getMorphById(rolled.id),
    };
  });
  return tx();
}

/**
 * Locks the currently rolled Color Hunt Morph onto the card and closes the session.
 */
export function keepMorphSessionTx(
  db: KageraDatabase,
  userId: string,
  sessionId: string
): { session: MorphSessionRecord; morph: MorphPalette; card: OwnedCard } {
  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT * FROM morph_sessions WHERE id = ?`)
      .get(sessionId) as RawMorphSessionRow | undefined;
    if (!row) {
      throw new EconomyError(404, "Morph session not found.");
    }
    if (row.user_id !== userId) {
      throw new EconomyError(403, "Only the collector who started this morph session can keep it.");
    }
    if (row.status !== "active") {
      throw new EconomyError(400, "This morph session is already finished.");
    }

    const card = db
      .prepare(`SELECT code FROM cards WHERE code = ? AND owner_id = ?`)
      .get(row.card_code, userId) as { code: string } | undefined;
    if (!card) {
      throw new EconomyError(404, `Card [${row.card_code}] is no longer in your collection.`);
    }

    db.prepare(`UPDATE cards SET morph_preset_id = ? WHERE code = ? AND owner_id = ?`).run(
      row.current_morph_id,
      row.card_code,
      userId
    );
    db.prepare(`UPDATE morph_sessions SET status = 'kept' WHERE id = ?`).run(sessionId);

    const updated = db
      .prepare(`SELECT * FROM morph_sessions WHERE id = ?`)
      .get(sessionId) as RawMorphSessionRow;
    const lookup = getCardByCode(db, row.card_code);
    if (!lookup) {
      throw new EconomyError(404, "Card not found after applying morph.");
    }
    return {
      session: mapMorphSessionRow(updated),
      morph: getMorphById(row.current_morph_id as MorphId),
      card: lookup.card,
    };
  });
  return tx();
}

/**
 * Discards an active Morph session without changing the card's previous morph.
 */
export function discardMorphSessionTx(
  db: KageraDatabase,
  userId: string,
  sessionId: string
): { session: MorphSessionRecord } {
  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT * FROM morph_sessions WHERE id = ?`)
      .get(sessionId) as RawMorphSessionRow | undefined;
    if (!row) {
      throw new EconomyError(404, "Morph session not found.");
    }
    if (row.user_id !== userId) {
      throw new EconomyError(403, "Only the collector who started this morph session can discard it.");
    }
    if (row.status !== "active") {
      throw new EconomyError(400, "This morph session is already finished.");
    }
    db.prepare(`UPDATE morph_sessions SET status = 'discarded' WHERE id = ?`).run(sessionId);
    const updated = db
      .prepare(`SELECT * FROM morph_sessions WHERE id = ?`)
      .get(sessionId) as RawMorphSessionRow;
    return { session: mapMorphSessionRow(updated) };
  });
  return tx();
}

export function applyWorkshopActionTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  cardCode: string,
  payload: WorkshopCosmeticAction,
  now: number = Date.now()
): { state: GachaState; card: OwnedCard } {
  const code = cardCode.trim();

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const card = db
      .prepare(
        `SELECT code, frame_instance_id, morph_preset_id, aura_instance_id, art_finish
         FROM cards WHERE code = ? AND owner_id = ?`
      )
      .get(code, userId) as
      | {
          code: string;
          frame_instance_id: string | null;
          morph_preset_id: string;
          aura_instance_id: string | null;
          art_finish: string;
        }
      | undefined;

    if (!card) {
      throw new EconomyError(404, `Card [${code}] not found.`);
    }

    switch (payload.action) {
      case "equip_frame": {
        const instance = db
          .prepare(
            `SELECT ci.id, ci.type, cf.code AS equipped_code
             FROM cosmetic_instances ci
             LEFT JOIN cards cf ON cf.frame_instance_id = ci.id
             WHERE ci.id = ? AND ci.owner_id = ?`
          )
          .get(payload.instanceId, userId) as
          | { id: string; type: string; equipped_code: string | null }
          | undefined;

        if (!instance || instance.type !== "frame") {
          throw new EconomyError(404, "Owned frame instance not found in your inventory.");
        }
        if (instance.equipped_code === code) {
          throw new EconomyError(400, "That frame is already equipped on this card.");
        }
        if (instance.equipped_code !== null) {
          throw new EconomyError(
            409,
            `That frame is currently equipped on card [${instance.equipped_code}]. Unbind it first with a Swap Orb.`
          );
        }
        if (card.frame_instance_id !== null) {
          consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");
        }
        db.prepare(`UPDATE cards SET frame_instance_id = ? WHERE code = ? AND owner_id = ?`).run(
          instance.id,
          code,
          userId
        );
        break;
      }

      case "remove_frame": {
        if (card.frame_instance_id === null) {
          throw new EconomyError(400, "This card does not have an equipped frame.");
        }
        consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");
        db.prepare(`UPDATE cards SET frame_instance_id = NULL WHERE code = ? AND owner_id = ?`).run(
          code,
          userId
        );
        break;
      }

      case "apply_morph": {
        if (!VALID_MORPH_IDS.has(payload.morphId)) {
          throw new EconomyError(400, "Invalid morph preset.");
        }
        if (card.morph_preset_id === payload.morphId) {
          throw new EconomyError(400, "This card already has that Color Morph applied.");
        }
        const requiredEntities = getRequiredGlassStarEntitiesForMorph(payload.morphId);
        if (requiredEntities > 0) {
          consumeItemQty(
            db,
            userId,
            "glass_star_entity",
            requiredEntities,
            "Glass Star Entity (earned from Job Board kwork)"
          );
        }
        db.prepare(`UPDATE cards SET morph_preset_id = ? WHERE code = ? AND owner_id = ?`).run(
          payload.morphId,
          code,
          userId
        );
        break;
      }

      case "equip_aura_instance": {
        const instance = db
          .prepare(
            `SELECT ci.id, ci.type, ca.code AS equipped_code
             FROM cosmetic_instances ci
             LEFT JOIN cards ca ON ca.aura_instance_id = ci.id
             WHERE ci.id = ? AND ci.owner_id = ?`
          )
          .get(payload.instanceId, userId) as
          | { id: string; type: string; equipped_code: string | null }
          | undefined;

        if (!instance || instance.type !== "aura") {
          throw new EconomyError(404, "Owned aura instance not found in your inventory.");
        }
        if (instance.equipped_code === code) {
          throw new EconomyError(400, "That aura is already equipped on this card.");
        }
        if (instance.equipped_code !== null) {
          throw new EconomyError(
            409,
            `That aura is currently equipped on card [${instance.equipped_code}]. Unbind it first with a Swap Orb.`
          );
        }
        if (card.aura_instance_id !== null) {
          consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");
        }
        db.prepare(`UPDATE cards SET aura_instance_id = ? WHERE code = ? AND owner_id = ?`).run(
          instance.id,
          code,
          userId
        );
        break;
      }

      case "inscribe_aura": {
        const auraId = String(payload.auraId);
        if (!VALID_AURA_IDS.has(auraId) || auraId === "none") {
          throw new EconomyError(400, "Invalid aura preset.");
        }
        // HARD ZERO-BYPASS SECURITY LOCK: Optical Card Glows can ONLY be obtained via Gem-exclusive Mystic Dye!
        if (isCardGlowAuraId(auraId)) {
          throw new EconomyError(
            403,
            "Optical Card Glows can only be obtained using a Mystic Dye (bought exclusively with Gems via k!buy mysticdye, then rolled with k!dye <code>)."
          );
        }
        consumeItemQty(db, userId, "aura_scroll", 1, "Aura Scroll");
        if (card.aura_instance_id !== null) {
          consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");
        }
        const instanceId = `aur_${crypto.randomBytes(6).toString("hex")}`;
        db.prepare(
          `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
           VALUES (?, ?, 'aura', ?, ?)`
        ).run(instanceId, userId, payload.auraId, now);

        db.prepare(`UPDATE cards SET aura_instance_id = ? WHERE code = ? AND owner_id = ?`).run(
          instanceId,
          code,
          userId
        );
        break;
      }

      case "remove_aura": {
        if (card.aura_instance_id === null) {
          throw new EconomyError(400, "This card does not have an equipped aura.");
        }
        consumeItemQty(db, userId, "swap_orb", 1, "Swap Orb");
        db.prepare(`UPDATE cards SET aura_instance_id = NULL WHERE code = ? AND owner_id = ?`).run(
          code,
          userId
        );
        break;
      }

      case "set_art_finish": {
        if (!VALID_ART_FINISH_IDS.has(payload.artFinish)) {
          throw new EconomyError(400, "Invalid art finish.");
        }
        db.prepare(`UPDATE cards SET art_finish = ? WHERE code = ? AND owner_id = ?`).run(
          payload.artFinish,
          code,
          userId
        );
        break;
      }

      default:
        throw new EconomyError(400, "Unsupported workshop action.");
    }
  });

  tx();
  const state = getFullState(db, userId, now);
  const updatedCard = state.cards.find((c) => c.code === code)!;
  return { state, card: updatedCard };
}

export interface RollMysticDyeResult {
  state: GachaState;
  card: OwnedCard;
  rolledGlow: CardGlowPreset;
  createdInstanceId: string;
  remainingDyes: number;
  replacedPreviousGlow: boolean;
  tierChancePct: Record<"common" | "legendary" | "mythic", number>;
}

/**
 * Atomic, zero-bypass Mystic Dye Glow Roll transaction:
 * - Consumes strictly 1x Mystic Dye (obtainable ONLY with Gems)
 * - Rolls a random Common / Legendary / Mythic Optical Card Glow with live global scarcity odds
 * - Mints a permanent cosmetic_instances row and equips it onto the target card (keeping any previous glow safely in vault!)
 */
export function rollMysticDyeTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  cardCode: string,
  options: { now?: number; randomFn?: () => number } = {}
): RollMysticDyeResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const code = cardCode.trim().toLowerCase().replace(/^\[|\]$/g, "");

  let rolledGlow!: CardGlowPreset;
  let createdInstanceId = "";
  let replacedPreviousGlow = false;
  let tierChancePct!: Record<"common" | "legendary" | "mythic", number>;

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);

    const card = db
      .prepare(`SELECT code, owner_id, aura_instance_id FROM cards WHERE code = ?`)
      .get(code) as { code: string; owner_id: string; aura_instance_id: string | null } | undefined;

    if (!card || card.owner_id !== userId) {
      throw new EconomyError(404, `Card [${code}] was not found in your collection.`);
    }

    if (isCardInOpenTrade(db, code)) {
      throw new EconomyError(
        409,
        `Card [${code}] is currently offered in an active trade. Cancel or finish the trade before dyeing it.`
      );
    }

    const dyeRow = db
      .prepare(`SELECT quantity FROM user_inventory WHERE user_id = ? AND item_slug = 'mystic_dye'`)
      .get(userId) as { quantity: number } | undefined;
    if ((dyeRow?.quantity ?? 0) < 1) {
      throw new EconomyError(
        400,
        "You need **1× Mystic Dye** to roll an Optical Card Glow. Buy Mystic Dyes with Gems using `k!buy mysticdye` (65 Gems)."
      );
    }
    consumeItemQty(db, userId, "mystic_dye", 1, "Mystic Dye");

    const circRows = db
      .prepare(
        `SELECT preset_id, COUNT(*) AS cnt
         FROM cosmetic_instances
         WHERE type = 'aura' AND preset_id LIKE 'glow_%'
         GROUP BY preset_id`
      )
      .all() as Array<{ preset_id: string; cnt: number }>;
    const globalCirc: Record<string, number> = {};
    for (const r of circRows) globalCirc[r.preset_id] = r.cnt;

    const roll = rollRandomMysticDyeGlow(globalCirc, randomFn);
    rolledGlow = roll.glow;
    tierChancePct = roll.tierChancePct;
    replacedPreviousGlow = card.aura_instance_id !== null;

    createdInstanceId = `aur_${crypto.randomBytes(6).toString("hex")}`;
    db.prepare(
      `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
       VALUES (?, ?, 'aura', ?, ?)`
    ).run(createdInstanceId, userId, rolledGlow.id, now);

    db.prepare(`UPDATE cards SET aura_instance_id = ? WHERE code = ? AND owner_id = ?`).run(
      createdInstanceId,
      code,
      userId
    );
  });

  tx();
  const state = getFullState(db, userId, now);
  const updatedCard = state.cards.find((c) => c.code === code)!;
  return {
    state,
    card: updatedCard,
    rolledGlow,
    createdInstanceId,
    remainingDyes: state.inventory.mystic_dye,
    replacedPreviousGlow,
    tierChancePct,
  };
}

export function updateCardPortraitTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  cardCode: string,
  customPortraitUrl: string | null | undefined,
  now: number = Date.now()
): GachaState {
  const safeUrl = validateSafeArtUrl(customPortraitUrl);
  const code = cardCode.trim();

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const res = db
      .prepare(`UPDATE cards SET custom_portrait_url = ? WHERE code = ? AND owner_id = ?`)
      .run(safeUrl, code, userId);
    if (res.changes !== 1) {
      throw new EconomyError(404, `Card [${code}] not found.`);
    }
  });

  tx();
  return getFullState(db, userId, now);
}

export function toggleWishlistTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  characterId: string,
  now: number = Date.now()
): GachaState {
  if (!VALID_CHARACTER_IDS.has(characterId)) {
    throw new EconomyError(400, "Invalid character ID.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const existing = db
      .prepare(`SELECT 1 FROM user_wishlists WHERE user_id = ? AND character_id = ?`)
      .get(userId, characterId);
    if (existing) {
      db.prepare(`DELETE FROM user_wishlists WHERE user_id = ? AND character_id = ?`).run(
        userId,
        characterId
      );
    } else {
      db.prepare(`INSERT INTO user_wishlists (user_id, character_id) VALUES (?, ?)`).run(
        userId,
        characterId
      );
    }
  });

  tx();
  return getFullState(db, userId, now);
}

export function addWishlistTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  characterId: string,
  now: number = Date.now()
): { state: GachaState; added: boolean } {
  if (!VALID_CHARACTER_IDS.has(characterId)) {
    throw new EconomyError(400, "Invalid character ID.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const res = db
      .prepare(
        `INSERT OR IGNORE INTO user_wishlists (user_id, character_id) VALUES (?, ?)`
      )
      .run(userId, characterId);
    return res.changes > 0;
  });

  const added = tx();
  return { state: getFullState(db, userId, now), added };
}

export function removeWishlistTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  characterId: string,
  now: number = Date.now()
): { state: GachaState; removed: boolean } {
  if (!VALID_CHARACTER_IDS.has(characterId)) {
    throw new EconomyError(400, "Invalid character ID.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const res = db
      .prepare(`DELETE FROM user_wishlists WHERE user_id = ? AND character_id = ?`)
      .run(userId, characterId);
    return res.changes > 0;
  });

  const removed = tx();
  return { state: getFullState(db, userId, now), removed };
}

export function updateRosterArtTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  characterId: string,
  artUrl: string | null | undefined,
  now: number = Date.now()
): GachaState {
  if (!VALID_CHARACTER_IDS.has(characterId)) {
    throw new EconomyError(400, "Invalid character ID.");
  }
  const safeUrl = validateSafeArtUrl(artUrl);

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    db.prepare(
      `INSERT INTO roster_art (user_id, character_id, art_url, pan_y, zoom)
       VALUES (?, ?, ?, 0, 1)
       ON CONFLICT(user_id, character_id)
       DO UPDATE SET art_url = excluded.art_url`
    ).run(userId, characterId, safeUrl);
  });

  tx();
  return getFullState(db, userId, now);
}

export function batchUpdateRosterArtTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  updates: Readonly<Record<string, string>>,
  now: number = Date.now()
): GachaState {
  const entries = Object.entries(updates).filter(([charId]) => VALID_CHARACTER_IDS.has(charId));
  const validatedEntries = entries
    .map(([charId, url]) => [charId, validateSafeArtUrl(url)] as const)
    .filter((pair): pair is readonly [string, string] => pair[1] !== null);

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const stmt = db.prepare(
      `INSERT INTO roster_art (user_id, character_id, art_url, pan_y, zoom)
       VALUES (?, ?, ?, 0, 1)
       ON CONFLICT(user_id, character_id)
       DO UPDATE SET art_url = excluded.art_url`
    );
    for (const [charId, safeUrl] of validatedEntries) {
      stmt.run(userId, charId, safeUrl);
    }
  });

  tx();
  return getFullState(db, userId, now);
}

export function updateRosterCropTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  characterId: string,
  patch: Partial<ArtCropConfig> | null | undefined,
  now: number = Date.now()
): GachaState {
  if (!VALID_CHARACTER_IDS.has(characterId)) {
    throw new EconomyError(400, "Invalid character ID.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const existing = db
      .prepare(`SELECT pan_y, zoom FROM roster_art WHERE user_id = ? AND character_id = ?`)
      .get(userId, characterId) as { pan_y: number; zoom: number } | undefined;

    const merged = patch
      ? normalizeArtCrop({
          panY: patch.panY ?? existing?.pan_y ?? DEFAULT_ART_CROP.panY,
          zoom: patch.zoom ?? existing?.zoom ?? DEFAULT_ART_CROP.zoom,
        })
      : { ...DEFAULT_ART_CROP };

    db.prepare(
      `INSERT INTO roster_art (user_id, character_id, art_url, pan_y, zoom)
       VALUES (?, ?, NULL, ?, ?)
       ON CONFLICT(user_id, character_id)
       DO UPDATE SET pan_y = excluded.pan_y, zoom = excluded.zoom`
    ).run(userId, characterId, merged.panY, merged.zoom);
  });

  tx();
  return getFullState(db, userId, now);
}

export interface GlobalCardLookup {
  card: OwnedCard;
  ownerId: string;
  droppedBy: string;
  grabbedBy: string;
  grabbedAt: number;
  wishlistCount: number;
  isOwnerWishlisted: boolean;
}

export function getCharacterWishlistCountFromDb(
  db: KageraDatabase,
  characterId: string
): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_wishlists WHERE character_id = ?`)
    .get(characterId) as { cnt: number } | undefined;
  return row ? row.cnt : 0;
}

export function getCardByCode(
  db: KageraDatabase,
  rawCode: string
): GlobalCardLookup | null {
  const trimmed = rawCode.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return null;

  const row = db
    .prepare(
      `SELECT
         c.code,
         c.owner_id,
         c.character_id,
         c.print_number,
         c.stars,
         c.is_natural_mint,
         c.frame_instance_id,
         cf.preset_id AS frame_preset_id,
         c.morph_preset_id,
         c.aura_instance_id,
         ca.preset_id AS aura_preset_id,
         c.art_finish,
         c.custom_portrait_url,
         c.dropped_at,
         c.dropped_by,
         c.grabbed_by,
         c.grabbed_at,
         c.tag,
         c.is_locked,
         EXISTS(
           SELECT 1 FROM market_listings ml
           WHERE ml.card_code = c.code AND ml.status = 'active'
         ) AS is_listed,
         COALESCE(cb.bond_level, 0) AS bond_level,
         cb.custom_title AS bond_title,
         COALESCE(c.is_awakened, 0) AS is_awakened,
         COALESCE(c.awakened_tier, 0) AS awakened_tier,
         c.awakened_title,
         c.awakened_at
       FROM cards c
       LEFT JOIN cosmetic_instances cf ON cf.id = c.frame_instance_id
       LEFT JOIN cosmetic_instances ca ON ca.id = c.aura_instance_id
       LEFT JOIN card_bonds cb ON cb.card_code = c.code
       WHERE LOWER(c.code) = LOWER(?)`
    )
    .get(trimmed) as CardRow | undefined;

  if (!row) return null;

  const card = mapCardRow(row);
  const wishlistCount = getCharacterWishlistCountFromDb(db, card.characterId);
  const ownerWish = db
    .prepare(`SELECT 1 FROM user_wishlists WHERE user_id = ? AND character_id = ?`)
    .get(row.owner_id, card.characterId);

  return {
    card,
    ownerId: row.owner_id,
    droppedBy: row.dropped_by ?? row.owner_id,
    grabbedBy: row.grabbed_by ?? row.owner_id,
    grabbedAt: row.grabbed_at ?? row.dropped_at,
    wishlistCount,
    isOwnerWishlisted: Boolean(ownerWish),
  };
}

export function getLatestCardForUser(
  db: KageraDatabase,
  userId: string
): GlobalCardLookup | null {
  const row = db
    .prepare(
      `SELECT code
       FROM cards
       WHERE owner_id = ?
       ORDER BY COALESCE(grabbed_at, dropped_at) DESC, rowid DESC
       LIMIT 1`
    )
    .get(userId) as { code: string } | undefined;

  if (!row) return null;
  return getCardByCode(db, row.code);
}

export interface DiscordDropContestAttemptResult {
  status: "contested" | "claimed" | "already_claimed";
  dropOwnerId: string;
  slotIndex: number;
  cardCode: string;
  characterId: string;
  printNumber: number;
  stars: StarTier;
  isNaturalMint: boolean;
  attemptCount: number;
  rivalCount: number;
  alreadyTriedByClaimer: boolean;
  isDropper: boolean;
  isNewContest: boolean;
  resolvesAt: number | null;
  claimedBy: string | null;
  claimedCard?: OwnedCard;
  wasStolen?: boolean;
  wonByDropperPriority?: boolean;
  slots: ActiveDropSlot[];
}

export interface DiscordDropContestResolution {
  resolved: boolean;
  alreadyClaimed: boolean;
  dropOwnerId: string;
  slotIndex: number;
  cardCode: string;
  winnerUserId: string | null;
  claimedCard?: OwnedCard;
  attemptCount: number;
  rivalCount: number;
  wasStolen: boolean;
  wonByDropperPriority: boolean;
  slots: ActiveDropSlot[];
}

export function attemptDiscordDropSlotTx(
  db: KageraDatabase,
  dropOwnerId: string,
  claimerUserId: string,
  slotIndex: number,
  expectedCode: string,
  options: { now?: number; contestWindowMs?: number } = {}
): DiscordDropContestAttemptResult {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 2) {
    throw new EconomyError(400, "Invalid drop slot.");
  }
  const normalizedExpected = expectedCode.trim().toLowerCase();
  if (!normalizedExpected || normalizedExpected.length > 32) {
    throw new EconomyError(400, "Invalid card code on drop button.");
  }

  const now = options.now ?? Date.now();
  const contestWindowMs = Math.max(0, options.contestWindowMs ?? 0);

  const tx = db.transaction(() => {
    ensureUserExists(db, dropOwnerId, now);
    const claimer = ensureUserExists(db, claimerUserId, now);

    const slot = db
      .prepare(
        `SELECT slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed, claimed_by, contest_started_at, contest_resolves_at
         FROM active_drop_slots
         WHERE user_id = ? AND slot_index = ?`
      )
      .get(dropOwnerId, slotIndex) as ActiveSlotRow | undefined;

    if (!slot || slot.code.toLowerCase() !== normalizedExpected) {
      throw new EconomyError(404, "This drop has expired or been replaced by a newer drop.");
    }

    const existingCard = db
      .prepare(`SELECT code, owner_id FROM cards WHERE code = ?`)
      .get(slot.code) as { code: string; owner_id: string } | undefined;

    const isDropper = claimerUserId === dropOwnerId;

    const existingAttempt = db
      .prepare(
        `SELECT 1 AS found FROM active_drop_slot_attempts
         WHERE drop_owner_id = ? AND slot_index = ? AND card_code = ? AND claimer_user_id = ?`
      )
      .get(dropOwnerId, slotIndex, slot.code, claimerUserId) as { found: number } | undefined;
    const alreadyTriedByClaimer = Boolean(existingAttempt);

    const getSlotAttemptCount = () => {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM active_drop_slot_attempts
           WHERE drop_owner_id = ? AND slot_index = ? AND card_code = ?`
        )
        .get(dropOwnerId, slotIndex, slot.code) as { cnt: number };
      return row.cnt;
    };

    if (slot.claimed === 1 || existingCard) {
      // Still log late clickers so the reminder reflects everyone who tried to grab the card.
      db.prepare(
        `INSERT OR IGNORE INTO active_drop_slot_attempts
          (drop_owner_id, slot_index, card_code, claimer_user_id, is_dropper, attempted_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(dropOwnerId, slotIndex, slot.code, claimerUserId, isDropper ? 1 : 0, now);

      const attemptCount = getSlotAttemptCount();
      const slots = loadActiveDropSlotsWithAttempts(db, dropOwnerId);
      return {
        status: "already_claimed" as const,
        claimedCode: null as string | null,
        slot,
        attemptCount,
        rivalCount: Math.max(0, attemptCount - 1),
        alreadyTriedByClaimer,
        isDropper,
        isNewContest: false,
        resolvesAt: null as number | null,
        claimedBy: slot.claimed_by ?? existingCard?.owner_id ?? null,
        wasStolen: false,
        wonByDropperPriority: false,
        slots,
      };
    }

    const hasActiveContest =
      slot.contest_resolves_at != null && now <= slot.contest_resolves_at;
    if (!hasActiveContest && now - slot.dropped_at >= DROP_EXPIRATION_MS) {
      throw new EconomyError(410, "This drop has expired (1m grab window closed).");
    }

    if (claimer.last_grab_at !== null) {
      const elapsed = now - claimer.last_grab_at;
      if (elapsed < GRAB_COOLDOWN_MS) {
        const remainingMs = GRAB_COOLDOWN_MS - elapsed;
        throw new EconomyError(
          400,
          `Your Grab is on cooldown (${formatCountdown(remainingMs)} left). Wait until your grab resets!`
        );
      }
    }

    db.prepare(
      `INSERT OR IGNORE INTO active_drop_slot_attempts
        (drop_owner_id, slot_index, card_code, claimer_user_id, is_dropper, attempted_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(dropOwnerId, slotIndex, slot.code, claimerUserId, isDropper ? 1 : 0, now);

    const attemptCount = getSlotAttemptCount();

    if (contestWindowMs <= 0) {
      const grabTimestamp = Math.max(slot.dropped_at, now);
      db.prepare(
        `INSERT INTO cards
          (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, ?, NULL, ?, ?, ?, ?)`
      ).run(
        slot.code,
        claimerUserId,
        slot.character_id,
        slot.print_number,
        slot.stars,
        slot.is_natural_mint,
        DEFAULT_ART_FINISH,
        slot.dropped_at,
        dropOwnerId,
        claimerUserId,
        grabTimestamp
      );

      const updateRes = db
        .prepare(
          `UPDATE active_drop_slots
           SET claimed = 1, claimed_by = ?, contest_resolves_at = NULL
           WHERE user_id = ? AND slot_index = ? AND claimed = 0`
        )
        .run(claimerUserId, dropOwnerId, slotIndex);

      if (updateRes.changes !== 1) {
        throw new EconomyError(409, `Card [${slot.code}] has already been claimed.`);
      }

      db.prepare(
        `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
      ).run(now, claimerUserId);

      const slots = loadActiveDropSlotsWithAttempts(db, dropOwnerId);
      return {
        status: "claimed" as const,
        claimedCode: slot.code,
        slot,
        attemptCount,
        rivalCount: Math.max(0, attemptCount - 1),
        alreadyTriedByClaimer,
        isDropper,
        isNewContest: false,
        resolvesAt: null as number | null,
        claimedBy: claimerUserId,
        wasStolen: !isDropper,
        wonByDropperPriority: isDropper && attemptCount > 1,
        slots,
      };
    }

    let isNewContest = false;
    let resolvesAt: number;
    if (slot.contest_started_at == null || slot.contest_resolves_at == null) {
      isNewContest = true;
      resolvesAt = now + contestWindowMs;
      db.prepare(
        `UPDATE active_drop_slots
         SET contest_started_at = ?, contest_resolves_at = ?
         WHERE user_id = ? AND slot_index = ? AND claimed = 0`
      ).run(now, resolvesAt, dropOwnerId, slotIndex);
    } else {
      resolvesAt = slot.contest_resolves_at;
    }

    const slots = loadActiveDropSlotsWithAttempts(db, dropOwnerId);
    return {
      status: "contested" as const,
      claimedCode: null as string | null,
      slot,
      attemptCount,
      rivalCount: Math.max(0, attemptCount - 1),
      alreadyTriedByClaimer,
      isDropper,
      isNewContest,
      resolvesAt,
      claimedBy: null as string | null,
      wasStolen: false,
      wonByDropperPriority: false,
      slots,
    };
  });

  const outcome = tx();
  let claimedCard: OwnedCard | undefined;
  if (outcome.claimedCode) {
    const lookup = getCardByCode(db, outcome.claimedCode);
    if (!lookup) {
      throw new EconomyError(500, "Failed to load claimed card.");
    }
    claimedCard = lookup.card;
  }

  return {
    status: outcome.status,
    dropOwnerId,
    slotIndex,
    cardCode: outcome.slot.code,
    characterId: outcome.slot.character_id,
    printNumber: outcome.slot.print_number,
    stars: outcome.slot.stars as StarTier,
    isNaturalMint: outcome.slot.is_natural_mint === 1,
    attemptCount: outcome.attemptCount,
    rivalCount: outcome.rivalCount,
    alreadyTriedByClaimer: outcome.alreadyTriedByClaimer,
    isDropper: outcome.isDropper,
    isNewContest: outcome.isNewContest,
    resolvesAt: outcome.resolvesAt,
    claimedBy: outcome.claimedBy,
    claimedCard,
    wasStolen: outcome.wasStolen,
    wonByDropperPriority: outcome.wonByDropperPriority,
    slots: outcome.slots,
  };
}

export function resolveDiscordDropContestTx(
  db: KageraDatabase,
  dropOwnerId: string,
  slotIndex: number,
  expectedCode: string,
  now: number = Date.now()
): DiscordDropContestResolution {
  const normalizedExpected = expectedCode.trim().toLowerCase();

  const tx = db.transaction(() => {
    const slot = db
      .prepare(
        `SELECT slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed, claimed_by, contest_started_at, contest_resolves_at
         FROM active_drop_slots
         WHERE user_id = ? AND slot_index = ?`
      )
      .get(dropOwnerId, slotIndex) as ActiveSlotRow | undefined;

    if (!slot || slot.code.toLowerCase() !== normalizedExpected) {
      return {
        resolved: false,
        alreadyClaimed: false,
        cardCode: expectedCode,
        winnerUserId: null as string | null,
        attemptCount: 0,
        rivalCount: 0,
        wasStolen: false,
        wonByDropperPriority: false,
        slots: loadActiveDropSlotsWithAttempts(db, dropOwnerId),
      };
    }

    const attempts = db
      .prepare(
        `SELECT claimer_user_id, is_dropper, attempted_at
         FROM active_drop_slot_attempts
         WHERE drop_owner_id = ? AND slot_index = ? AND card_code = ?
         ORDER BY is_dropper DESC, attempted_at ASC, rowid ASC`
      )
      .all(dropOwnerId, slotIndex, slot.code) as DropAttemptRow[];
    const attemptCount = attempts.length;

    const existingCard = db
      .prepare(`SELECT code, owner_id FROM cards WHERE code = ?`)
      .get(slot.code) as { code: string; owner_id: string } | undefined;

    if (slot.claimed === 1 || existingCard) {
      return {
        resolved: false,
        alreadyClaimed: true,
        cardCode: slot.code,
        winnerUserId: slot.claimed_by ?? existingCard?.owner_id ?? null,
        attemptCount,
        rivalCount: Math.max(0, attemptCount - 1),
        wasStolen: (slot.claimed_by ?? existingCard?.owner_id ?? dropOwnerId) !== dropOwnerId,
        wonByDropperPriority:
          (slot.claimed_by ?? existingCard?.owner_id) === dropOwnerId && attemptCount > 1,
        slots: loadActiveDropSlotsWithAttempts(db, dropOwnerId),
      };
    }

    // Dropper always wins if they clicked (is_dropper DESC) and are not on grab cooldown;
    // otherwise the fastest eligible stealer (attempted_at ASC) wins the card.
    let winner: DropAttemptRow | null = null;
    for (const candidate of attempts) {
      const user = ensureUserExists(db, candidate.claimer_user_id, now);
      const onCooldown =
        user.last_grab_at !== null && now - user.last_grab_at < GRAB_COOLDOWN_MS;
      if (!onCooldown) {
        winner = candidate;
        break;
      }
    }

    if (!winner) {
      // Everyone who clicked already grabbed another card and went on cooldown; reopen the slot.
      db.prepare(
        `UPDATE active_drop_slots
         SET contest_started_at = NULL, contest_resolves_at = NULL
         WHERE user_id = ? AND slot_index = ? AND claimed = 0`
      ).run(dropOwnerId, slotIndex);
      return {
        resolved: false,
        alreadyClaimed: false,
        cardCode: slot.code,
        winnerUserId: null as string | null,
        attemptCount,
        rivalCount: Math.max(0, attemptCount - 1),
        wasStolen: false,
        wonByDropperPriority: false,
        slots: loadActiveDropSlotsWithAttempts(db, dropOwnerId),
      };
    }

    const winnerId = winner.claimer_user_id;
    const grabTimestamp = Math.max(slot.dropped_at, winner.attempted_at);

    db.prepare(
      `INSERT INTO cards
        (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, ?, NULL, ?, ?, ?, ?)`
    ).run(
      slot.code,
      winnerId,
      slot.character_id,
      slot.print_number,
      slot.stars,
      slot.is_natural_mint,
      DEFAULT_ART_FINISH,
      slot.dropped_at,
      dropOwnerId,
      winnerId,
      grabTimestamp
    );

    db.prepare(
      `UPDATE active_drop_slots
       SET claimed = 1, claimed_by = ?, contest_resolves_at = NULL
       WHERE user_id = ? AND slot_index = ? AND claimed = 0`
    ).run(winnerId, dropOwnerId, slotIndex);

    db.prepare(
      `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
    ).run(now, winnerId);

    const slots = loadActiveDropSlotsWithAttempts(db, dropOwnerId);
    return {
      resolved: true,
      alreadyClaimed: false,
      cardCode: slot.code,
      winnerUserId: winnerId,
      attemptCount,
      rivalCount: Math.max(0, attemptCount - 1),
      wasStolen: winnerId !== dropOwnerId,
      wonByDropperPriority: winnerId === dropOwnerId && attemptCount > 1,
      slots,
    };
  });

  const outcome = tx();
  let claimedCard: OwnedCard | undefined;
  if (outcome.resolved && outcome.cardCode) {
    const lookup = getCardByCode(db, outcome.cardCode);
    if (lookup) claimedCard = lookup.card;
  }

  return {
    resolved: outcome.resolved,
    alreadyClaimed: outcome.alreadyClaimed,
    dropOwnerId,
    slotIndex,
    cardCode: outcome.cardCode,
    winnerUserId: outcome.winnerUserId,
    claimedCard,
    attemptCount: outcome.attemptCount,
    rivalCount: outcome.rivalCount,
    wasStolen: outcome.wasStolen,
    wonByDropperPriority: outcome.wonByDropperPriority,
    slots: outcome.slots,
  };
}

export function claimDiscordDropSlotTx(
  db: KageraDatabase,
  dropOwnerId: string,
  claimerUserId: string,
  slotIndex: number,
  expectedCode: string,
  now: number = Date.now()
): {
  claimedCard: OwnedCard;
  dropOwnerId: string;
  claimerUserId: string;
  slots: ActiveDropSlot[];
} {
  const attempt = attemptDiscordDropSlotTx(
    db,
    dropOwnerId,
    claimerUserId,
    slotIndex,
    expectedCode,
    { now, contestWindowMs: 0 }
  );

  if (attempt.status === "already_claimed" || !attempt.claimedCard) {
    throw new EconomyError(409, `Card [${attempt.cardCode}] has already been claimed.`);
  }

  return {
    claimedCard: attempt.claimedCard,
    dropOwnerId,
    claimerUserId,
    slots: attempt.slots,
  };
}

export function getEffectiveRosterConfig(
  db: KageraDatabase,
  userId: string
): {
  rosterArtUrls: Record<string, string>;
  rosterArtCrops: Record<string, ArtCropConfig>;
} {
  const rosterArtUrls: Record<string, string> = {};
  const rosterArtCrops: Record<string, ArtCropConfig> = {};

  const applyUserRows = (targetUserId: string) => {
    const rows = db
      .prepare(`SELECT character_id, art_url, pan_y, zoom FROM roster_art WHERE user_id = ?`)
      .all(targetUserId) as {
      character_id: string;
      art_url: string | null;
      pan_y: number;
      zoom: number;
    }[];

    for (const row of rows) {
      if (row.art_url && row.art_url.trim().length > 0) {
        rosterArtUrls[row.character_id] = row.art_url;
      }
      const crop = normalizeArtCrop({ panY: row.pan_y, zoom: row.zoom });
      if (crop.panY !== DEFAULT_ART_CROP.panY || crop.zoom !== DEFAULT_ART_CROP.zoom) {
        rosterArtCrops[row.character_id] = crop;
      }
    }
  };

  // Start with the shared Web Studio roster config, then overlay any user-specific overrides
  applyUserRows(DEFAULT_PLAYER_ID);
  if (userId !== DEFAULT_PLAYER_ID) {
    applyUserRows(userId);
  }

  return { rosterArtUrls, rosterArtCrops };
}

// ---------------------------------------------------------------------------
// Work Shift, Anime Trivia Minigame & Cooldown Reminders (k!work, k!mg, k!rm)
// ---------------------------------------------------------------------------

export interface ClanWorkBonusInfo {
  clanTag: string;
  clanName: string;
  level: number;
  bonusPct: number;
  bonusGold: number;
  bonusInk: number;
}

function getIsoWeekKeyInternal(now: number): string {
  const d = new Date(now);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function bumpClanWeeklyDropsInternal(db: KageraDatabase, userId: string, now: number): void {
  const membership = db
    .prepare(`SELECT clan_id, week_key FROM clan_members WHERE user_id = ?`)
    .get(userId) as { clan_id: string; week_key: string } | undefined;
  if (!membership) return;

  const currentWeek = getIsoWeekKeyInternal(now);
  if (membership.week_key === currentWeek) {
    db.prepare(
      `UPDATE clan_members SET weekly_drops = weekly_drops + 1 WHERE clan_id = ? AND user_id = ?`
    ).run(membership.clan_id, userId);
  } else {
    db.prepare(
      `UPDATE clan_members SET weekly_drops = 1, week_key = ? WHERE clan_id = ? AND user_id = ?`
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

export function performWorkTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): {
  state: GachaState;
  payout: WorkPayout;
  ownedCardCount: number;
  fiveStarCount: number;
  workerCount: number;
  clanBonus: ClanWorkBonusInfo | null;
  glassStarHarvest: GlassStarHarvestResult;
  crownBonusGold: number;
} {
  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    if (user.last_work_at !== null) {
      const elapsed = now - user.last_work_at;
      if (elapsed < WORK_COOLDOWN_MS) {
        const remainingMs = WORK_COOLDOWN_MS - elapsed;
        throw new EconomyError(
          400,
          `Work shift is on cooldown (${formatCountdown(remainingMs)} left).`
        );
      }
    }

    const counts = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN stars = 5 THEN 1 ELSE 0 END), 0) AS five_stars
         FROM cards WHERE owner_id = ?`
      )
      .get(userId) as { total: number; five_stars: number };

    const workerRows = db
      .prepare(
        `SELECT
           c.code,
           c.owner_id,
           c.character_id,
           c.print_number,
           c.stars,
           c.is_natural_mint,
           c.frame_instance_id,
           cf.preset_id AS frame_preset_id,
           c.morph_preset_id,
           c.aura_instance_id,
           ca.preset_id AS aura_preset_id,
           c.art_finish,
           c.custom_portrait_url,
           c.dropped_at,
           c.dropped_by,
           c.grabbed_by,
           c.grabbed_at,
           c.tag,
           c.is_locked,
           COALESCE(cb.bond_level, 0) AS bond_level,
           cb.custom_title AS bond_title,
           COALESCE(c.is_awakened, 0) AS is_awakened,
           COALESCE(c.awakened_tier, 0) AS awakened_tier,
           c.awakened_title,
           c.awakened_at
         FROM job_board_slots jb
         JOIN cards c ON c.code = jb.card_code AND c.owner_id = jb.user_id
         LEFT JOIN cosmetic_instances cf ON cf.id = c.frame_instance_id
         LEFT JOIN cosmetic_instances ca ON ca.id = c.aura_instance_id
         LEFT JOIN card_bonds cb ON cb.card_code = c.code
         WHERE jb.user_id = ?`
      )
      .all(userId) as CardRow[];

    if (workerRows.length === 0) {
      throw new EconomyError(
        400,
        "Your Job Board is empty! Assign at least 1 card before working (`kjb auto` or `kjb set 1 <code>`). Higher Job Board Power raises your Glass Star Entity drop chance and unlocks Bulk yields."
      );
    }

    let workerEffortTotal = 0;
    for (const workerRow of workerRows) {
      const card = mapCardRow(workerRow);
      workerEffortTotal += computeCardStats(card).effort;
    }

    const basePayout = calculateWorkPayout(counts.total, counts.five_stars, workerEffortTotal);
    const glassStarHarvest = rollGlassStarEntityDrop(workerEffortTotal, randomFn);

    // Apply active Collector Clan work perk when weekly upkeep is paid
    let clanBonus: ClanWorkBonusInfo | null = null;
    const clanRow = db
      .prepare(
        `SELECT c.tag, c.name, c.level, c.upkeep_paid_until
         FROM clan_members cm
         JOIN clans c ON c.id = cm.clan_id
         WHERE cm.user_id = ?`
      )
      .get(userId) as
      | { tag: string; name: string; level: number; upkeep_paid_until: number }
      | undefined;

    let finalGold = basePayout.gold;
    let finalInk = basePayout.inkEssence;

    if (clanRow && clanRow.upkeep_paid_until > now) {
      const clampedLv = Math.max(1, Math.min(5, clanRow.level));
      const bonusPct = clampedLv * 5; // Lv.1 = +5%, ..., Lv.5 = +25%
      const bonusInk = clampedLv >= 4 ? 2 : clampedLv >= 2 ? 1 : 0;
      const bonusGold = Math.max(1, Math.round((basePayout.gold * bonusPct) / 100));
      finalGold += bonusGold;
      finalInk += bonusInk;
      clanBonus = {
        clanTag: clanRow.tag,
        clanName: clanRow.name,
        level: clampedLv,
        bonusPct,
        bonusGold,
        bonusInk,
      };
    }

    let crownBonusGold = 0;
    if (isUserHoldingActiveCrownInternal(db, userId, now) && finalGold > 0) {
      crownBonusGold = Math.max(1, Math.round(finalGold * ECONOMY_CROWN_GOLD_BONUS_RATE));
      finalGold += crownBonusGold;
    }

    const payout: WorkPayout = {
      ...basePayout,
      gold: finalGold,
      inkEssence: finalInk,
    };

    addItemQty(db, userId, "gold", payout.gold);
    addItemQty(db, userId, "ink_essence", payout.inkEssence);
    if (glassStarHarvest.quantity > 0) {
      addItemQty(db, userId, "glass_star_entity", glassStarHarvest.quantity);
    }
    db.prepare(
      `UPDATE users SET last_work_at = ?, works_count = works_count + 1 WHERE user_id = ?`
    ).run(now, userId);
    bumpInternalQuestProgress(db, userId, "work", 1, now);

    return {
      payout,
      ownedCardCount: counts.total,
      fiveStarCount: counts.five_stars,
      workerCount: workerRows.length,
      clanBonus,
      glassStarHarvest,
      crownBonusGold,
    };
  });

  const { payout, ownedCardCount, fiveStarCount, workerCount, clanBonus, glassStarHarvest, crownBonusGold } = tx();
  return {
    state: getFullState(db, userId, now),
    payout,
    ownedCardCount,
    fiveStarCount,
    workerCount,
    clanBonus,
    glassStarHarvest,
    crownBonusGold,
  };
}

function buildMinigameChallenge(
  randomFn: () => number,
  now: number = Date.now()
): {
  prompt: string;
  characterId: string;
  options: string[];
  correctIndex: number;
} {
  const released = getReleasedCharacters(now);
  const roster = released.length > 0 ? released : CHARACTERS;
  const target = roster[Math.floor(randomFn() * roster.length) % roster.length];
  const uniqueSeries = Array.from(new Set(roster.map((c) => c.series)));
  const askSeries = randomFn() < 0.5 && uniqueSeries.length >= 4;

  if (askSeries) {
    const distractors = uniqueSeries.filter((s) => s !== target.series);
    const chosen: string[] = [target.series];
    while (chosen.length < 4 && distractors.length > 0) {
      const idx = Math.floor(randomFn() * distractors.length) % distractors.length;
      chosen.push(distractors.splice(idx, 1)[0]);
    }
    // Fisher-Yates shuffle
    for (let i = chosen.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1)) % (i + 1);
      [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
    }
    return {
      prompt: `Which anime series is **${target.name}** from?`,
      characterId: target.id,
      options: chosen,
      correctIndex: chosen.indexOf(target.series),
    };
  }

  const distractors = roster.filter((c) => c.series !== target.series).map((c) => c.name);
  const chosen: string[] = [target.name];
  while (chosen.length < 4 && distractors.length > 0) {
    const idx = Math.floor(randomFn() * distractors.length) % distractors.length;
    chosen.push(distractors.splice(idx, 1)[0]);
  }
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1)) % (i + 1);
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return {
    prompt: `Which KAGERA character belongs to **${target.series}**?`,
    characterId: target.id,
    options: chosen,
    correctIndex: chosen.indexOf(target.name),
  };
}

export function startMinigameTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  options: { now?: number; randomFn?: () => number } = {}
): { state: GachaState; challenge: ActiveMinigameState; resumed: boolean } {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);

    const existing = db
      .prepare(
        `SELECT user_id, prompt, character_id, options_json, correct_index, created_at
         FROM active_minigames WHERE user_id = ?`
      )
      .get(userId) as ActiveMinigameRow | undefined;

    if (existing) {
      return {
        resumed: true,
        challenge: {
          prompt: existing.prompt,
          characterId: existing.character_id,
          options: JSON.parse(existing.options_json) as string[],
          createdAt: existing.created_at,
        },
      };
    }

    if (user.last_minigame_at !== null) {
      const elapsed = now - user.last_minigame_at;
      if (elapsed < MINIGAME_COOLDOWN_MS) {
        const remainingMs = MINIGAME_COOLDOWN_MS - elapsed;
        throw new EconomyError(
          400,
          `Minigame is on cooldown (${formatCountdown(remainingMs)} left).`
        );
      }
    }

    const built = buildMinigameChallenge(randomFn, now);
    db.prepare(
      `INSERT INTO active_minigames (user_id, prompt, character_id, options_json, correct_index, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      built.prompt,
      built.characterId,
      JSON.stringify(built.options),
      built.correctIndex,
      now
    );

    return {
      resumed: false,
      challenge: {
        prompt: built.prompt,
        characterId: built.characterId,
        options: built.options,
        createdAt: now,
      },
    };
  });

  const { challenge, resumed } = tx();
  return { state: getFullState(db, userId, now), challenge, resumed };
}

export interface MinigameAnswerResult {
  state: GachaState;
  correct: boolean;
  selectedOption: string;
  correctOption: string;
  prompt: string;
  granted: Partial<Record<ItemSlug, number>>;
  crownBonusGold: number;
}

export function answerMinigameTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  choiceIndex: number,
  now: number = Date.now()
): MinigameAnswerResult {
  if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) {
    throw new EconomyError(400, "Invalid minigame answer option.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const active = db
      .prepare(
        `SELECT user_id, prompt, character_id, options_json, correct_index, created_at
         FROM active_minigames WHERE user_id = ?`
      )
      .get(userId) as ActiveMinigameRow | undefined;

    if (!active) {
      throw new EconomyError(404, "No active minigame found. Start a new minigame first!");
    }

    const options = JSON.parse(active.options_json) as string[];
    const selectedOption = options[choiceIndex] ?? "";
    const correctOption = options[active.correct_index] ?? "";
    const correct = choiceIndex === active.correct_index;

    const rewardMap = correct ? MINIGAME_WIN_REWARD : MINIGAME_CONSOLATION_REWARD;
    const granted: Partial<Record<ItemSlug, number>> = {};
    for (const [slug, qty] of Object.entries(rewardMap)) {
      if (qty && qty > 0) {
        addItemQty(db, userId, slug as ItemSlug, qty);
        granted[slug as ItemSlug] = qty;
      }
    }

    let crownBonusGold = 0;
    if (isUserHoldingActiveCrownInternal(db, userId, now) && (granted.gold ?? 0) > 0) {
      crownBonusGold = Math.max(1, Math.round((granted.gold ?? 0) * ECONOMY_CROWN_GOLD_BONUS_RATE));
      addItemQty(db, userId, "gold", crownBonusGold);
      granted.gold = (granted.gold ?? 0) + crownBonusGold;
    }

    db.prepare(`DELETE FROM active_minigames WHERE user_id = ?`).run(userId);
    db.prepare(
      `UPDATE users
       SET last_minigame_at = ?,
           minigames_won = minigames_won + ?
       WHERE user_id = ?`
    ).run(now, correct ? 1 : 0, userId);
    if (correct) {
      bumpInternalQuestProgress(db, userId, "minigame", 1, now);
    }

    return {
      correct,
      selectedOption,
      correctOption,
      prompt: active.prompt,
      granted,
      crownBonusGold,
    };
  });

  const result = tx();
  return {
    state: getFullState(db, userId, now),
    ...result,
  };
}

function getLastTimestampForKind(user: UserRow, kind: ReminderKind): number | null {
  switch (kind) {
    case "drop":
      return user.last_drop_at;
    case "grab":
      return user.last_grab_at;
    case "work":
      return user.last_work_at;
    case "minigame":
      return user.last_minigame_at;
    case "daily":
      return user.last_daily_at;
  }
}

export function toggleReminderTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  kind: ReminderKind,
  options: { enabled?: boolean; channelId?: string | null; now?: number } = {}
): { state: GachaState; kind: ReminderKind; enabled: boolean } {
  if (!ALL_REMINDER_KINDS.includes(kind)) {
    throw new EconomyError(400, "Unknown reminder category.");
  }
  const now = options.now ?? Date.now();

  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    const existing = db
      .prepare(`SELECT enabled, channel_id, last_notified_for FROM user_reminders WHERE user_id = ? AND kind = ?`)
      .get(userId, kind) as
      | { enabled: number; channel_id: string | null; last_notified_for: number | null }
      | undefined;

    const nextEnabled =
      typeof options.enabled === "boolean" ? options.enabled : !(existing?.enabled === 1);
    const nextChannel =
      options.channelId !== undefined ? options.channelId : (existing?.channel_id ?? null);

    // If enabling when the timer is already ready (cooldown already elapsed), mark this past timestamp as notified
    // so the scheduler waits for the next active cooldown instead of pinging retroactively.
    let nextNotified = existing?.last_notified_for ?? null;
    if (nextEnabled) {
      const lastAt = getLastTimestampForKind(user, kind);
      const cooldownMs = REMINDER_CATALOG_MAP[kind].cooldownMs;
      if (lastAt !== null && lastAt + cooldownMs <= now) {
        nextNotified = lastAt;
      }
    }

    db.prepare(
      `INSERT INTO user_reminders (user_id, kind, enabled, channel_id, last_notified_for)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, kind)
       DO UPDATE SET enabled = excluded.enabled, channel_id = excluded.channel_id, last_notified_for = excluded.last_notified_for`
    ).run(userId, kind, nextEnabled ? 1 : 0, nextChannel, nextNotified);

    return nextEnabled;
  });

  const enabled = tx();
  return { state: getFullState(db, userId, now), kind, enabled };
}

export function setAllRemindersTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  enabled: boolean,
  options: { channelId?: string | null; now?: number } = {}
): { state: GachaState; enabled: boolean } {
  const now = options.now ?? Date.now();
  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    for (const kind of ALL_REMINDER_KINDS) {
      const existing = db
        .prepare(`SELECT channel_id, last_notified_for FROM user_reminders WHERE user_id = ? AND kind = ?`)
        .get(userId, kind) as
        | { channel_id: string | null; last_notified_for: number | null }
        | undefined;
      const nextChannel =
        options.channelId !== undefined ? options.channelId : (existing?.channel_id ?? null);
      let nextNotified = existing?.last_notified_for ?? null;
      if (enabled) {
        const lastAt = getLastTimestampForKind(user, kind);
        const cooldownMs = REMINDER_CATALOG_MAP[kind].cooldownMs;
        if (lastAt !== null && lastAt + cooldownMs <= now) {
          nextNotified = lastAt;
        }
      }
      db.prepare(
        `INSERT INTO user_reminders (user_id, kind, enabled, channel_id, last_notified_for)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, kind)
         DO UPDATE SET enabled = excluded.enabled, channel_id = excluded.channel_id, last_notified_for = excluded.last_notified_for`
      ).run(userId, kind, enabled ? 1 : 0, nextChannel, nextNotified);
    }
  });

  tx();
  return { state: getFullState(db, userId, now), enabled };
}

export function recordReminderChannel(
  db: KageraDatabase,
  userId: string,
  channelId: string | null | undefined
): void {
  if (!channelId || !channelId.trim()) return;
  db.prepare(`UPDATE user_reminders SET channel_id = ? WHERE user_id = ? AND enabled = 1`).run(
    channelId.trim(),
    userId
  );
}

export interface DueReminder {
  userId: string;
  kind: ReminderKind;
  channelId: string | null;
  readyAt: number;
}

export function collectDueRemindersTx(
  db: KageraDatabase,
  now: number = Date.now()
): DueReminder[] {
  const tx = db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT
           r.user_id,
           r.kind,
           r.channel_id,
           r.last_notified_for,
           u.last_drop_at,
           u.last_grab_at,
           u.last_work_at,
           u.last_minigame_at,
           u.last_daily_at
         FROM user_reminders r
         JOIN users u ON u.user_id = r.user_id
         WHERE r.enabled = 1`
      )
      .all() as {
      user_id: string;
      kind: ReminderKind;
      channel_id: string | null;
      last_notified_for: number | null;
      last_drop_at: number | null;
      last_grab_at: number | null;
      last_work_at: number | null;
      last_minigame_at: number | null;
      last_daily_at: number | null;
    }[];

    const due: DueReminder[] = [];
    const markNotified = db.prepare(
      `UPDATE user_reminders SET last_notified_for = ? WHERE user_id = ? AND kind = ?`
    );

    for (const row of rows) {
      if (!ALL_REMINDER_KINDS.includes(row.kind)) continue;
      const lastAt = getLastTimestampForKind(
        {
          user_id: row.user_id,
          last_daily_at: row.last_daily_at,
          daily_streak: 0,
          best_daily_streak: 0,
          monthly_daily_month: null,
          monthly_daily_count: 0,
          monthly_claimed_tiers: "[]",
          last_drop_at: row.last_drop_at,
          last_grab_at: row.last_grab_at,
          last_work_at: row.last_work_at,
          last_minigame_at: row.last_minigame_at,
          last_vote_at: null,
          votes_count: 0,
          wishlist_charm_until: null,
          pity_drops_since_5star: 0,
          active_banner_id: null,
        },
        row.kind
      );
      if (lastAt === null) continue;

      const cooldownMs = REMINDER_CATALOG_MAP[row.kind].cooldownMs;
      const readyAt = lastAt + cooldownMs;
      if (readyAt <= now && (row.last_notified_for === null || row.last_notified_for < lastAt)) {
        markNotified.run(lastAt, row.user_id, row.kind);
        due.push({
          userId: row.user_id,
          kind: row.kind,
          channelId: row.channel_id,
          readyAt,
        });
      }
    }

    return due;
  });

  return tx();
}

export interface UserProfileSummary {
  userId: string;
  createdAt: number;
  wallet: {
    gold: number;
    tickets: number;
    gems: number;
  };
  collection: {
    totalCards: number;
    uniqueCharacters: number;
    rosterSize: number;
    lowPrintCount: number;
    fiveStarCount: number;
    naturalMintCount: number;
    wishlistCount: number;
    cosmeticCount: number;
  };
  lifetime: {
    dropsCount: number;
    grabsCount: number;
    burnsCount: number;
    worksCount: number;
    minigamesWon: number;
  };
  cooldowns: {
    dropRemainingMs: number;
    grabRemainingMs: number;
  };
  topCard: OwnedCard | null;
}

export function getUserProfileSummary(
  db: KageraDatabase,
  userId: string,
  options: { createIfMissing?: boolean; now?: number } = {}
): UserProfileSummary | null {
  const now = options.now ?? Date.now();
  const createIfMissing = options.createIfMissing ?? true;

  if (createIfMissing) {
    ensureUserExists(db, userId, now);
  }

  const userRow = db
    .prepare(
      `SELECT
         user_id,
         created_at,
         last_drop_at,
         last_grab_at,
         drops_count,
         grabs_count,
         burns_count,
         works_count,
         minigames_won
       FROM users
       WHERE user_id = ?`
    )
    .get(userId) as
    | {
        user_id: string;
        created_at: number;
        last_drop_at: number | null;
        last_grab_at: number | null;
        drops_count: number;
        grabs_count: number;
        burns_count: number;
        works_count: number;
        minigames_won: number;
      }
    | undefined;

  if (!userRow) {
    return null;
  }

  const state = getFullState(db, userId, now);
  const uniqueCharacters = new Set(state.cards.map((c) => c.characterId)).size;
  const lowPrintCount = state.cards.filter((c) => c.printNumber <= 9).length;
  const fiveStarCount = state.cards.filter((c) => c.stars === 5).length;
  const naturalMintCount = state.cards.filter((c) => c.stars === 5 && c.isNaturalMint).length;

  let topCard: OwnedCard | null = null;
  if (state.cards.length > 0) {
    topCard = [...state.cards].sort((a, b) => {
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      if (b.stars !== a.stars) return b.stars - a.stars;
      if (a.isNaturalMint !== b.isNaturalMint) return a.isNaturalMint ? -1 : 1;
      return a.droppedAt - b.droppedAt;
    })[0];
  }

  const dropRemainingMs =
    userRow.last_drop_at !== null
      ? Math.max(0, userRow.last_drop_at + DROP_COOLDOWN_MS - now)
      : 0;
  const grabRemainingMs =
    userRow.last_grab_at !== null
      ? Math.max(0, userRow.last_grab_at + GRAB_COOLDOWN_MS - now)
      : 0;

  return {
    userId: userRow.user_id,
    createdAt: userRow.created_at,
    wallet: {
      gold: state.inventory.gold,
      tickets: state.inventory.tickets,
      gems: state.inventory.gems,
    },
    collection: {
      totalCards: state.cards.length,
      uniqueCharacters,
      rosterSize: CHARACTERS.length,
      lowPrintCount,
      fiveStarCount,
      naturalMintCount,
      wishlistCount: state.wishlistedCharacterIds.length,
      cosmeticCount: state.cosmeticInstances.length,
    },
    lifetime: {
      dropsCount: userRow.drops_count,
      grabsCount: userRow.grabs_count,
      burnsCount: userRow.burns_count,
      worksCount: userRow.works_count,
      minigamesWon: userRow.minigames_won,
    },
    cooldowns: {
      dropRemainingMs,
      grabRemainingMs,
    },
    topCard,
  };
}

export const MAX_CUSTOM_PREFIX_LENGTH = 8;

export function validateCustomPrefix(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new EconomyError(400, "Prefix cannot be empty.");
  }
  if (trimmed.length > MAX_CUSTOM_PREFIX_LENGTH) {
    throw new EconomyError(
      400,
      `Prefix must be between 1 and ${MAX_CUSTOM_PREFIX_LENGTH} characters.`
    );
  }
  if (/[\s@`<>\\]/.test(trimmed)) {
    throw new EconomyError(
      400,
      "Prefix cannot contain spaces, mentions (@), backticks (`), or angle brackets."
    );
  }
  return trimmed;
}

export function getUserCustomPrefix(db: KageraDatabase, userId: string): string | null {
  const row = db
    .prepare(`SELECT custom_prefix FROM users WHERE user_id = ?`)
    .get(userId) as { custom_prefix: string | null } | undefined;
  const val = row?.custom_prefix?.trim();
  return val && val.length > 0 ? val : null;
}

export function setUserCustomPrefixTx(
  db: KageraDatabase,
  userId: string,
  rawPrefix: string | null,
  now: number = Date.now()
): { customPrefix: string | null } {
  const normalized = rawPrefix === null ? null : validateCustomPrefix(rawPrefix);
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    db.prepare(`UPDATE users SET custom_prefix = ? WHERE user_id = ?`).run(normalized, userId);
  });
  tx();
  return { customPrefix: normalized };
}

export interface CharacterLookupStats {
  characterId: string;
  wishlistCount: number;
  totalGenerated: number;
  totalClaimed: number;
  byStars: Record<StarTier, number>;
  naturalMintCount: number;
}

export function getCharacterLookupStats(
  db: KageraDatabase,
  characterId: string
): CharacterLookupStats {
  const wishlistRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_wishlists WHERE character_id = ?`)
    .get(characterId) as { cnt: number } | undefined;

  const counterRow = db
    .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
    .get(characterId) as { next_print: number } | undefined;

  const starRows = db
    .prepare(
      `SELECT
         stars,
         COUNT(*) AS cnt,
         COALESCE(SUM(CASE WHEN is_natural_mint = 1 THEN 1 ELSE 0 END), 0) AS natural_cnt
       FROM cards
       WHERE character_id = ?
       GROUP BY stars`
    )
    .all(characterId) as { stars: number; cnt: number; natural_cnt: number }[];

  const byStars: Record<StarTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalClaimed = 0;
  let naturalMintCount = 0;
  for (const row of starRows) {
    if (row.stars >= 1 && row.stars <= 5) {
      byStars[row.stars as StarTier] = row.cnt;
      totalClaimed += row.cnt;
      if (row.stars === 5) {
        naturalMintCount = row.natural_cnt;
      }
    }
  }

  return {
    characterId,
    wishlistCount: wishlistRow?.cnt ?? 0,
    totalGenerated: counterRow?.next_print ?? 0,
    totalClaimed,
    byStars,
    naturalMintCount,
  };
}






import crypto from "node:crypto";
import {
  ALL_CHARACTERS,
  CHARACTERS,
  type CharacterDef,
  KAGERA_DEC_2026_ID,
  getCharacterById,
  getLimitedCharacterById,
  isLimitedEditionActive,
} from "../web/data/characters";
import {
  AURAS,
  FRAMES,
  MORPHS,
  type AuraId,
  type FrameId,
  type MorphId,
} from "../web/data/cosmetics";
import {
  type ArtCropConfig,
  DEFAULT_ART_CROP,
  normalizeArtCrop,
} from "../web/engine/cardLayout";
import { computeCardStats } from "../web/engine/cardStats";
import { OG_CODE_THRESHOLD, generateUniqueCardCode } from "../web/engine/codes";
import {
  ALL_ITEM_SLUGS,
  ALL_REMINDER_KINDS,
  type AggregatedBurnPayout,
  type CosmeticInstance,
  DAILY_COOLDOWN_MS,
  type DailyStipendPayout,
  DROP_COOLDOWN_MS,
  GEM_STORE_PACKS_MAP,
  type GemStorePackDef,
  GRAB_COOLDOWN_MS,
  ITEM_CATALOG_MAP,
  type InventoryQuantities,
  type ItemSlug,
  JOB_BOARD_SLOT_COUNT,
  MAX_SHOP_BUY_QUANTITY,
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
  getRequiredMorphVial,
  getStarUpgradeCost,
  parseStoredMonthlyTiers,
} from "../web/engine/economy";
import { type DateBoardState } from "../web/engine/dateEngine";
import { type DyeInstance, type DyeTier } from "../web/engine/dyeUtils";
import {
  type ActiveDropSlot,
  type ActiveMinigameState,
  type AlbumSummary,
  type ClanMembershipInfo,
  DEFAULT_COSMETICS,
  type GachaState,
  type OwnedCard,
  type StarTier,
  rollStarQuality,
} from "../web/engine/gacha";
import { ART_FINISHES, type ArtFinishId, DEFAULT_ART_FINISH } from "../web/engine/painterlyPost";
import type { KageraDatabase } from "./db";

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
  last_date_at: number | null;
  votes_count: number;
  wishlist_charm_until: number | null;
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
  dye_instance_id?: string | null;
  dye_hex?: string | null;
  dye_secondary_hex?: string | null;
  dye_tier?: string | null;
  alias?: string | null;
  affection?: number;
  is_bonded?: number;
  last_visit_at?: number | null;
  art_finish: string;
  custom_portrait_url: string | null;
  dropped_at: number;
  dropped_by: string | null;
  grabbed_by: string | null;
  grabbed_at: number | null;
  tag: string | null;
  is_locked: number;
  is_listed?: number;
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

export function ensureUserExists(db: KageraDatabase, userId: string, now: number = Date.now()): UserRow {
  db.prepare(
    `INSERT OR IGNORE INTO users
       (user_id, last_daily_at, last_drop_at, last_grab_at, last_work_at, last_minigame_at, wishlist_charm_until, created_at)
     VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, ?)`
  ).run(userId, now);

  const row = db
    .prepare(
      `SELECT user_id, last_daily_at, daily_streak, best_daily_streak, monthly_daily_month, monthly_daily_count, monthly_claimed_tiers, last_drop_at, last_grab_at, last_work_at, last_minigame_at, last_vote_at, last_date_at, votes_count, wishlist_charm_until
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

export function getGlobalDropsIssued(db: KageraDatabase): number {
  const row = db
    .prepare(`SELECT value FROM global_meta WHERE key = 'total_drops_issued'`)
    .get() as { value: number } | undefined;
  return row ? row.value : 0;
}

export function setGlobalDropsIssued(db: KageraDatabase, value: number): void {
  db.prepare(
    `INSERT INTO global_meta (key, value) VALUES ('total_drops_issued', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(value);
}

export function allocateNextPrintNumber(db: KageraDatabase, characterId: string): number {
  db.prepare(
    `INSERT INTO character_print_counters (character_id, next_print) VALUES (?, 1)
     ON CONFLICT(character_id) DO UPDATE SET next_print = next_print + 1`
  ).run(characterId);

  const row = db
    .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
    .get(characterId) as { next_print: number };
  return row.next_print;
}

export function getUsedCardCodes(db: KageraDatabase): Set<string> {
  const used = new Set<string>();
  const cardCodes = db.prepare(`SELECT code FROM cards`).all() as { code: string }[];
  for (const row of cardCodes) used.add(row.code);

  const slotCodes = db.prepare(`SELECT code FROM active_drop_slots`).all() as { code: string }[];
  for (const row of slotCodes) used.add(row.code);

  const serverSlotCodes = db
    .prepare(`SELECT code FROM server_drop_slots`)
    .all() as { code: string }[];
  for (const row of serverSlotCodes) used.add(row.code);

  const bmCodes = db
    .prepare(`SELECT card_code AS code FROM black_market_auctions WHERE status = 'active'`)
    .all() as { code: string }[];
  for (const row of bmCodes) used.add(row.code);

  return used;
}

export function pickWeightedDistinctCharacters(
  count: number,
  wishlistedIds: readonly string[],
  charmActive: boolean,
  randomFn: () => number
): CharacterDef[] {
  const pool = [...CHARACTERS];
  const wishlistSet = new Set(wishlistedIds);
  const picked: CharacterDef[] = [];

  while (picked.length < count && pool.length > 0) {
    const weights = pool.map((ch) => (charmActive && wishlistSet.has(ch.id) ? 3 : 1));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let roll = randomFn() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= weights[i];
      if (roll <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(pool.splice(chosenIdx, 1)[0]);
  }
  return picked;
}

export function getClanBoostLevelsForUser(
  db: KageraDatabase,
  userId: string
): { workBoostLevel: number; dropBoostLevel: number } {
  const row = db
    .prepare(
      `SELECT c.work_boost_level, c.drop_boost_level
       FROM clan_members cm
       JOIN clans c ON c.id = cm.clan_id
       WHERE cm.user_id = ?`
    )
    .get(userId) as { work_boost_level: number; drop_boost_level: number } | undefined;
  return {
    workBoostLevel: row?.work_boost_level ?? 0,
    dropBoostLevel: row?.drop_boost_level ?? 0,
  };
}

export function getEffectiveDropCooldownMs(db: KageraDatabase, userId: string): number {
  const { dropBoostLevel } = getClanBoostLevelsForUser(db, userId);
  const reductionMs = Math.min(75_000, Math.max(0, dropBoostLevel) * 15_000);
  return Math.max(60_000, DROP_COOLDOWN_MS - reductionMs);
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
    dyeInstanceId: row.dye_instance_id ?? null,
    dyeHex: row.dye_hex ?? null,
    dyeSecondaryHex: row.dye_secondary_hex ?? null,
    dyeTier:
      row.dye_tier === "mystic" || row.dye_tier === "standard"
        ? (row.dye_tier as DyeTier)
        : null,
    alias: row.alias ?? null,
    affection: typeof row.affection === "number" ? row.affection : 0,
    isBonded: row.is_bonded === 1,
    lastVisitAt: row.last_visit_at ?? null,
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
         c.dye_instance_id,
         di.hex_color AS dye_hex,
         di.secondary_hex AS dye_secondary_hex,
         di.tier AS dye_tier,
         c.alias,
         c.affection,
         c.is_bonded,
         c.last_visit_at,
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
         ) AS is_listed
       FROM cards c
       LEFT JOIN cosmetic_instances cf ON cf.id = c.frame_instance_id
       LEFT JOIN cosmetic_instances ca ON ca.id = c.aura_instance_id
       LEFT JOIN dye_instances di ON di.id = c.dye_instance_id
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

  // Owned dyes
  const dyeRows = db
    .prepare(
      `SELECT
         di.id,
         di.owner_id,
         di.hex_color,
         di.secondary_hex,
         di.tier,
         di.name,
         di.rarity_label,
         di.created_at,
         c.code AS equipped_card_code
       FROM dye_instances di
       LEFT JOIN cards c ON c.dye_instance_id = di.id
       WHERE di.owner_id = ?
       ORDER BY di.created_at DESC`
    )
    .all(userId) as {
    id: string;
    owner_id: string;
    hex_color: string;
    secondary_hex: string | null;
    tier: DyeTier;
    name: string;
    rarity_label: string;
    created_at: number;
    equipped_card_code: string | null;
  }[];

  const dyes: DyeInstance[] = dyeRows.map((d) => ({
    id: d.id,
    ownerId: d.owner_id,
    hexColor: d.hex_color,
    secondaryHex: d.secondary_hex,
    tier: d.tier,
    name: d.name,
    rarityLabel: d.rarity_label,
    equippedCardCode: d.equipped_card_code,
    createdAt: d.created_at,
  }));

  // Owned albums
  const albumRows = db
    .prepare(
      `SELECT id, owner_id, name, theme, created_at, updated_at
       FROM albums WHERE owner_id = ? ORDER BY updated_at DESC`
    )
    .all(userId) as {
    id: string;
    owner_id: string;
    name: string;
    theme: string;
    created_at: number;
    updated_at: number;
  }[];

  const albumSlotStmt = db.prepare(
    `SELECT slot_index, card_code FROM album_slots WHERE album_id = ? ORDER BY slot_index ASC`
  );
  const albums: AlbumSummary[] = albumRows.map((a) => {
    const slots: (string | null)[] = Array.from({ length: 8 }, () => null);
    const sRows = albumSlotStmt.all(a.id) as { slot_index: number; card_code: string }[];
    for (const s of sRows) {
      if (s.slot_index >= 0 && s.slot_index < 8) {
        slots[s.slot_index] = s.card_code;
      }
    }
    return {
      id: a.id,
      ownerId: a.owner_id,
      name: a.name,
      theme: a.theme,
      slots,
      createdAt: a.created_at,
      updatedAt: a.updated_at,
    };
  });

  // Active Date board
  const activeDateRow = db
    .prepare(`SELECT board_json FROM active_dates WHERE user_id = ?`)
    .get(userId) as { board_json: string } | undefined;
  let activeDate: DateBoardState | null = null;
  if (activeDateRow) {
    try {
      activeDate = JSON.parse(activeDateRow.board_json) as DateBoardState;
    } catch {
      activeDate = null;
    }
  }

  // Clan membership summary
  const clanRow = db
    .prepare(
      `SELECT
         c.id,
         c.name,
         c.tag,
         c.level,
         c.treasury_gold,
         c.work_boost_level,
         c.drop_boost_level,
         cm.role,
         cm.donated_gold,
         (SELECT COUNT(*) FROM clan_members cm2 WHERE cm2.clan_id = c.id) AS member_count
       FROM clan_members cm
       JOIN clans c ON c.id = cm.clan_id
       WHERE cm.user_id = ?`
    )
    .get(userId) as
    | {
        id: string;
        name: string;
        tag: string;
        level: number;
        treasury_gold: number;
        work_boost_level: number;
        drop_boost_level: number;
        role: "leader" | "officer" | "member";
        donated_gold: number;
        member_count: number;
      }
    | undefined;

  const clan: ClanMembershipInfo | null = clanRow
    ? {
        clanId: clanRow.id,
        name: clanRow.name,
        tag: clanRow.tag,
        role: clanRow.role,
        level: clanRow.level,
        treasuryGold: clanRow.treasury_gold,
        workBoostLevel: clanRow.work_boost_level,
        dropBoostLevel: clanRow.drop_boost_level,
        memberCount: clanRow.member_count,
        donatedGold: clanRow.donated_gold,
      }
    : null;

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
    lastDateAt: user.last_date_at,
    votesCount: user.votes_count,
    wishlistCharmUntil: user.wishlist_charm_until,
    reminders,
    activeMinigame,
    activeDate,
    inventory,
    cosmeticInstances,
    dyes,
    albums,
    clan,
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

    return { granted, streakPayout, unlockedMonthlyTiers };
  });

  const { granted, streakPayout, unlockedMonthlyTiers } = tx();
  return { state: getFullState(db, userId, now), granted, streakPayout, unlockedMonthlyTiers };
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

export interface DropWishlistMatch {
  slotIndex: number;
  cardCode: string;
  characterId: string;
  userIds: string[];
}

export function getWishlistMatchesForDropSlots(
  db: KageraDatabase,
  slots: readonly ActiveDropSlot[]
): DropWishlistMatch[] {
  const matches: DropWishlistMatch[] = [];
  const stmt = db.prepare(`SELECT user_id FROM user_wishlists WHERE character_id = ?`);
  for (const slot of slots) {
    const rows = stmt.all(slot.card.characterId) as { user_id: string }[];
    if (rows.length > 0) {
      matches.push({
        slotIndex: slot.slotIndex,
        cardCode: slot.card.code,
        characterId: slot.card.characterId,
        userIds: rows.map((r) => r.user_id),
      });
    }
  }
  return matches;
}

export function performThreeCardDropTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  options: { useDropPass?: boolean; randomFn?: () => number; now?: number } = {}
): {
  state: GachaState;
  drop: ActiveDropSlot[];
  usedDropPass: boolean;
  usedExtraDrop: boolean;
  wishlistMatches: DropWishlistMatch[];
} {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const useDropPass = Boolean(options.useDropPass);

  const tx = db.transaction(() => {
    const user = ensureUserExists(db, userId, now);
    const effectiveCooldownMs = getEffectiveDropCooldownMs(db, userId);
    const onCooldown =
      user.last_drop_at !== null && now - user.last_drop_at < effectiveCooldownMs;

    let consumedPass = false;
    let consumedExtraDrop = false;
    if (onCooldown) {
      if (useDropPass) {
        consumeItemQty(db, userId, "drop_pass", 1, "Drop Pass");
        consumedPass = true;
      } else if (getItemQty(db, userId, "extra_drop") >= 1) {
        consumeItemQty(db, userId, "extra_drop", 1, "Extra Drop");
        consumedExtraDrop = true;
      } else {
        const remainingSec = Math.ceil((effectiveCooldownMs - (now - user.last_drop_at!)) / 1000);
        throw new EconomyError(
          400,
          `Drop is on cooldown (${remainingSec}s left). Wait, buy an Extra Drop with 1 Ticket (\`k!buy drop\`), or use a Drop Pass.`
        );
      }
    }

    const charmActive =
      user.wishlist_charm_until !== null && user.wishlist_charm_until > now;

    const wishRows = db
      .prepare(`SELECT character_id FROM user_wishlists WHERE user_id = ?`)
      .all(userId) as { character_id: string }[];
    const wishlistedIds = wishRows.map((r) => r.character_id);

    const usedCodes = getUsedCardCodes(db);
    const picked = pickWeightedDistinctCharacters(3, wishlistedIds, charmActive, randomFn);
    let dropCount = getGlobalDropsIssued(db);

    db.prepare(`DELETE FROM active_drop_slots WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM active_drop_slot_attempts WHERE drop_owner_id = ?`).run(userId);

    const insertSlot = db.prepare(
      `INSERT INTO active_drop_slots
        (user_id, slot_index, code, character_id, print_number, stars, is_natural_mint, dropped_at, claimed)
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
        userId,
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
    if (consumedExtraDrop) {
      // Extra Drops do not reset your regular Drop cooldown timer
      db.prepare(`UPDATE users SET drops_count = drops_count + 1 WHERE user_id = ?`).run(userId);
    } else {
      db.prepare(
        `UPDATE users SET last_drop_at = ?, drops_count = drops_count + 1 WHERE user_id = ?`
      ).run(now, userId);
    }

    return { consumedPass, consumedExtraDrop };
  });

  const { consumedPass, consumedExtraDrop } = tx();
  const state = getFullState(db, userId, now);
  const drop = state.activeDrop ?? [];
  const wishlistMatches = getWishlistMatchesForDropSlots(db, drop);
  return {
    state,
    drop,
    usedDropPass: consumedPass,
    usedExtraDrop: consumedExtraDrop,
    wishlistMatches,
  };
}

export function claimDropSlotTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  slotIndex: number,
  now: number = Date.now()
): { state: GachaState; claimedCard: OwnedCard; usedExtraGrab: boolean } {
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

    let consumedExtraGrab = false;
    if (user.last_grab_at !== null) {
      const elapsed = now - user.last_grab_at;
      if (elapsed < GRAB_COOLDOWN_MS) {
        if (getItemQty(db, userId, "extra_grab") >= 1) {
          consumeItemQty(db, userId, "extra_grab", 1, "Extra Grab");
          consumedExtraGrab = true;
        } else {
          const remainingMs = GRAB_COOLDOWN_MS - elapsed;
          throw new EconomyError(
            400,
            `Grab is on cooldown (${formatCountdown(remainingMs)} left). Wait or buy an Extra Grab with 1 Ticket (\`k!buy grab\`).`
          );
        }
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

    if (consumedExtraGrab) {
      // Extra Grabs do not reset your regular Grab cooldown timer
      db.prepare(`UPDATE users SET grabs_count = grabs_count + 1 WHERE user_id = ?`).run(userId);
    } else {
      db.prepare(
        `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
      ).run(now, userId);
    }

    return { code: slot.code, consumedExtraGrab };
  });

  const { code: claimedCode, consumedExtraGrab } = tx();
  const state = getFullState(db, userId, now);
  const claimedCard = state.cards.find((c) => c.code === claimedCode)!;
  return { state, claimedCard, usedExtraGrab: consumedExtraGrab };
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
    const [character] = pickWeightedDistinctCharacters(1, wishlistedIds, charmActive, randomFn);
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

    const targets: {
      code: string;
      characterId: string;
      stars: StarTier;
      printNumber: number;
      isNaturalMint: number;
    }[] = [];
    const getCard = db.prepare(
      `SELECT
         c.code,
         c.character_id,
         c.stars,
         c.print_number,
         c.is_natural_mint,
         c.frame_instance_id,
         c.aura_instance_id,
         c.dye_instance_id,
         c.is_locked,
         EXISTS(
           SELECT 1 FROM market_listings ml
           WHERE ml.card_code = c.code AND ml.status = 'active'
         ) AS is_listed,
         EXISTS(
           SELECT 1 FROM black_market_auctions bm
           WHERE bm.card_code = c.code AND bm.status = 'active'
         ) AS is_auctioned
       FROM cards c WHERE LOWER(c.code) = LOWER(?) AND c.owner_id = ?`
    );

    for (const code of uniqueCodes) {
      const row = getCard.get(code, userId) as
        | {
            code: string;
            character_id: string;
            stars: number;
            print_number: number;
            is_natural_mint: number;
            frame_instance_id: string | null;
            aura_instance_id: string | null;
            dye_instance_id: string | null;
            is_locked: number;
            is_listed: number;
            is_auctioned: number;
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
      if (row.is_auctioned === 1) {
        throw new EconomyError(
          400,
          `Card [${row.code}] is currently in a live Black Market auction.`
        );
      }
      if (row.frame_instance_id || row.aura_instance_id || row.dye_instance_id) {
        throw new EconomyError(
          400,
          `Card [${row.code}] has an equipped Frame, Aura, or Dye. Use a Swap Orb in the Workshop to unbind cosmetics before burning.`
        );
      }
      targets.push({
        code: row.code,
        characterId: row.character_id,
        stars: row.stars as StarTier,
        printNumber: row.print_number,
        isNaturalMint: row.is_natural_mint,
      });
    }

    const payout = calculateMultiBurnPayout(targets);

    const deleteCard = db.prepare(`DELETE FROM cards WHERE code = ? AND owner_id = ?`);
    const deleteSlot = db.prepare(`DELETE FROM active_drop_slots WHERE code = ?`);
    const archiveBurned = db.prepare(
      `INSERT INTO burned_card_archive
         (id, original_code, character_id, print_number, stars, is_natural_mint, burned_by, burned_at, auctioned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    );

    for (const target of targets) {
      // Archive real burned cards (3★+ or low/mid print <= 99, non-limited) so Black Market can auction real burned cards
      const charDef = getCharacterById(target.characterId);
      if (!charDef.limitedEdition && (target.stars >= 3 || target.printNumber <= 99)) {
        const archiveId = `arc_${crypto.randomBytes(6).toString("hex")}`;
        archiveBurned.run(
          archiveId,
          target.code,
          target.characterId,
          target.printNumber,
          target.stars,
          target.isNaturalMint,
          userId,
          now
        );
      }
      deleteCard.run(target.code, userId);
      deleteSlot.run(target.code);
    }

    addItemQty(db, userId, "gold", payout.gold);
    addItemQty(db, userId, "ink_essence", payout.inkEssence);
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

export function purchaseShopItemTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  shopItemId: string,
  now: number = Date.now(),
  quantity: number = 1
): { state: GachaState; createdInstanceId: string | null; quantity: number } {
  const item = SHOP_CATALOG_MAP[shopItemId];
  if (!item) {
    throw new EconomyError(404, "Shop item not found.");
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_SHOP_BUY_QUANTITY) {
    throw new EconomyError(
      400,
      `Purchase amount must be a whole number between 1 and ${MAX_SHOP_BUY_QUANTITY.toLocaleString()}.`
    );
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);

    for (const cost of item.costs) {
      const label = ITEM_CATALOG_MAP[cost.slug]?.name ?? cost.slug;
      consumeItemQty(db, userId, cost.slug, cost.quantity * quantity, label);
    }

    if (item.reward.kind === "frame_instance") {
      let lastInstanceId: string | null = null;
      const insertStmt = db.prepare(
        `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
         VALUES (?, ?, 'frame', ?, ?)`
      );
      for (let i = 0; i < quantity; i += 1) {
        const instanceId = `frm_${crypto.randomBytes(6).toString("hex")}`;
        insertStmt.run(instanceId, userId, item.reward.presetId, now + i);
        lastInstanceId = instanceId;
      }
      return lastInstanceId;
    }

    addItemQty(db, userId, item.reward.slug, item.reward.quantity * quantity);
    return null;
  });

  const createdInstanceId = tx();
  return { state: getFullState(db, userId, now), createdInstanceId, quantity };
}

export function purchaseGemPackTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  packId: string,
  now: number = Date.now()
): { state: GachaState; pack: GemStorePackDef; orderId: string } {
  const pack = GEM_STORE_PACKS_MAP[packId.trim()];
  if (!pack) {
    throw new EconomyError(404, "Gem pack not found.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const orderId = `gem_${crypto.randomBytes(6).toString("hex")}`;
    db.prepare(
      `INSERT INTO gem_orders (id, user_id, pack_id, gems_granted, amount_usd_cents, currency, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'USD', 'completed', ?)`
    ).run(orderId, userId, pack.id, pack.gems, pack.priceUsdCents, now);

    addItemQty(db, userId, "gems", pack.gems);
    return orderId;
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
        const vialSlug = getRequiredMorphVial(payload.morphId);
        const vialLabel =
          vialSlug === "morph_vial_mystic" ? "Mystic Morph Vial" : "Standard Morph Vial";
        consumeItemQty(db, userId, vialSlug, 1, vialLabel);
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
         c.dye_instance_id,
         di.hex_color AS dye_hex,
         di.secondary_hex AS dye_secondary_hex,
         di.tier AS dye_tier,
         c.alias,
         c.affection,
         c.is_bonded,
         c.last_visit_at,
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
         ) AS is_listed
       FROM cards c
       LEFT JOIN cosmetic_instances cf ON cf.id = c.frame_instance_id
       LEFT JOIN cosmetic_instances ca ON ca.id = c.aura_instance_id
       LEFT JOIN dye_instances di ON di.id = c.dye_instance_id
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

    let grabOnCooldown = false;
    if (claimer.last_grab_at !== null) {
      const elapsed = now - claimer.last_grab_at;
      if (elapsed < GRAB_COOLDOWN_MS) {
        grabOnCooldown = true;
        if (getItemQty(db, claimerUserId, "extra_grab") < 1) {
          const remainingMs = GRAB_COOLDOWN_MS - elapsed;
          throw new EconomyError(
            400,
            `Grab is on cooldown (${formatCountdown(remainingMs)} left). Buy an Extra Grab with 1 Ticket (\`k!buy grab\`) or wait.`
          );
        }
      }
    }

    db.prepare(
      `INSERT OR IGNORE INTO active_drop_slot_attempts
        (drop_owner_id, slot_index, card_code, claimer_user_id, is_dropper, attempted_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(dropOwnerId, slotIndex, slot.code, claimerUserId, isDropper ? 1 : 0, now);

    const attemptCount = getSlotAttemptCount();

    if (contestWindowMs <= 0) {
      if (grabOnCooldown) {
        consumeItemQty(db, claimerUserId, "extra_grab", 1, "Extra Grab");
      }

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

      if (grabOnCooldown) {
        db.prepare(`UPDATE users SET grabs_count = grabs_count + 1 WHERE user_id = ?`).run(
          claimerUserId
        );
      } else {
        db.prepare(
          `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
        ).run(now, claimerUserId);
      }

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

    // Dropper always wins if they clicked (is_dropper DESC) and are off cooldown or own an Extra Grab;
    // otherwise the fastest eligible stealer (attempted_at ASC) wins the card.
    let winner: DropAttemptRow | null = null;
    let winnerUsesExtraGrab = false;
    for (const candidate of attempts) {
      const user = ensureUserExists(db, candidate.claimer_user_id, now);
      const onCooldown =
        user.last_grab_at !== null && now - user.last_grab_at < GRAB_COOLDOWN_MS;
      if (!onCooldown) {
        winner = candidate;
        winnerUsesExtraGrab = false;
        break;
      }
      if (getItemQty(db, candidate.claimer_user_id, "extra_grab") >= 1) {
        winner = candidate;
        winnerUsesExtraGrab = true;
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
    if (winnerUsesExtraGrab) {
      consumeItemQty(db, winnerId, "extra_grab", 1, "Extra Grab");
    }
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

    if (winnerUsesExtraGrab) {
      db.prepare(`UPDATE users SET grabs_count = grabs_count + 1 WHERE user_id = ?`).run(winnerId);
    } else {
      db.prepare(
        `UPDATE users SET last_grab_at = ?, grabs_count = grabs_count + 1 WHERE user_id = ?`
      ).run(now, winnerId);
    }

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

export function performWorkTx(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  now: number = Date.now()
): {
  state: GachaState;
  payout: WorkPayout;
  ownedCardCount: number;
  fiveStarCount: number;
  workerCount: number;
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
           c.dye_instance_id,
           di.hex_color AS dye_hex,
           di.secondary_hex AS dye_secondary_hex,
           di.tier AS dye_tier,
           c.alias,
           c.affection,
           c.is_bonded,
           c.last_visit_at,
           c.art_finish,
           c.custom_portrait_url,
           c.dropped_at,
           c.dropped_by,
           c.grabbed_by,
           c.grabbed_at,
           c.tag,
           c.is_locked
         FROM job_board_slots jb
         JOIN cards c ON c.code = jb.card_code AND c.owner_id = jb.user_id
         LEFT JOIN cosmetic_instances cf ON cf.id = c.frame_instance_id
         LEFT JOIN cosmetic_instances ca ON ca.id = c.aura_instance_id
         LEFT JOIN dye_instances di ON di.id = c.dye_instance_id
         WHERE jb.user_id = ?`
      )
      .all(userId) as CardRow[];

    let workerEffortTotal = 0;
    for (const workerRow of workerRows) {
      const card = mapCardRow(workerRow);
      workerEffortTotal += computeCardStats(card).effort;
    }

    const basePayout = calculateWorkPayout(counts.total, counts.five_stars, workerEffortTotal);
    const { workBoostLevel } = getClanBoostLevelsForUser(db, userId);
    const clanBonusGold =
      workBoostLevel > 0 ? Math.round(basePayout.gold * (workBoostLevel * 0.05)) : 0;
    const payout: WorkPayout = {
      ...basePayout,
      gold: basePayout.gold + clanBonusGold,
    };

    addItemQty(db, userId, "gold", payout.gold);
    addItemQty(db, userId, "ink_essence", payout.inkEssence);
    db.prepare(
      `UPDATE users SET last_work_at = ?, works_count = works_count + 1 WHERE user_id = ?`
    ).run(now, userId);

    return {
      payout,
      ownedCardCount: counts.total,
      fiveStarCount: counts.five_stars,
      workerCount: workerRows.length,
    };
  });

  const { payout, ownedCardCount, fiveStarCount, workerCount } = tx();
  return {
    state: getFullState(db, userId, now),
    payout,
    ownedCardCount,
    fiveStarCount,
    workerCount,
  };
}

function buildMinigameChallenge(randomFn: () => number): {
  prompt: string;
  characterId: string;
  options: string[];
  correctIndex: number;
} {
  const target = CHARACTERS[Math.floor(randomFn() * CHARACTERS.length) % CHARACTERS.length];
  const uniqueSeries = Array.from(new Set(CHARACTERS.map((c) => c.series)));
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

  const distractors = CHARACTERS.filter((c) => c.series !== target.series).map((c) => c.name);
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

    const built = buildMinigameChallenge(randomFn);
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

    db.prepare(`DELETE FROM active_minigames WHERE user_id = ?`).run(userId);
    db.prepare(
      `UPDATE users
       SET last_minigame_at = ?,
           minigames_won = minigames_won + ?
       WHERE user_id = ?`
    ).run(now, correct ? 1 : 0, userId);

    return {
      correct,
      selectedOption,
      correctOption,
      prompt: active.prompt,
      granted,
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
          last_date_at: null,
          votes_count: 0,
          wishlist_charm_until: null,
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






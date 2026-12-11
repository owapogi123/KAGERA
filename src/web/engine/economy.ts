import type { AuraId, FrameId, MorphId } from "../data/cosmetics";
import type { StarTier } from "./gacha";

export type CurrencySlug = "gold" | "tickets" | "gems";
export type DustSlug = "dust_1" | "dust_2" | "dust_3" | "dust_4" | "dust_5";
export type MaterialSlug = DustSlug | "ink_essence";
export type ConsumableSlug =
  | "morph_vial_standard"
  | "morph_vial_mystic"
  | "aura_scroll"
  | "swap_orb"
  | "dye_bottle"
  | "mystic_dye_bottle";
export type BoosterSlug = "drop_pass" | "wishlist_charm" | "extra_drop" | "extra_grab";

export type ItemSlug = CurrencySlug | MaterialSlug | ConsumableSlug | BoosterSlug;

export type InventoryCategory = "currency" | "material" | "consumable" | "booster";

export interface ItemCatalogEntry {
  slug: ItemSlug;
  name: string;
  shortName: string;
  category: InventoryCategory;
  description: string;
  accentHex: string;
}

export type CosmeticInstanceType = "frame" | "aura";

export interface CosmeticInstance {
  id: string;
  ownerId: string;
  type: CosmeticInstanceType;
  presetId: FrameId | AuraId;
  equippedCardCode: string | null;
  createdAt: number;
}

export type InventoryQuantities = Record<ItemSlug, number>;

export const ALL_ITEM_SLUGS: readonly ItemSlug[] = [
  "gold",
  "tickets",
  "gems",
  "dust_1",
  "dust_2",
  "dust_3",
  "dust_4",
  "dust_5",
  "ink_essence",
  "morph_vial_standard",
  "morph_vial_mystic",
  "aura_scroll",
  "swap_orb",
  "dye_bottle",
  "mystic_dye_bottle",
  "drop_pass",
  "wishlist_charm",
  "extra_drop",
  "extra_grab",
];

export const ITEM_CATALOG: readonly ItemCatalogEntry[] = [
  // Currencies
  {
    slug: "gold",
    name: "Gold",
    shortName: "Gold",
    category: "currency",
    description: "Core currency earned from Daily claims, Work shifts, Minigames, and burning cards. Used for crafting, boosters, and star polishing.",
    accentHex: "#E8C568",
  },
  {
    slug: "tickets",
    name: "Drop Tickets",
    shortName: "Tickets",
    category: "currency",
    description: "Scarce pull currency earned exclusively by Voting (every 12h) or buying with Gems in the Shop. Spend 1 Ticket for an instant 1x Card Pull.",
    accentHex: "#62C8F5",
  },
  {
    slug: "gems",
    name: "Gems",
    shortName: "Gems",
    category: "currency",
    description: "Premium real-money currency (USD) purchased in the Shop (k!shop gems). Used exclusively to buy Collector Frames, Ink Essence, and Drop Tickets.",
    accentHex: "#E06D94",
  },

  // Upgrade Materials
  {
    slug: "dust_1",
    name: "1★ Star Dust",
    shortName: "1★ Dust",
    category: "material",
    description: "Extracted by burning 1★ Worn cards. Required to polish a 1★ card up to 2★.",
    accentHex: "#9BA3B5",
  },
  {
    slug: "dust_2",
    name: "2★ Star Dust",
    shortName: "2★ Dust",
    category: "material",
    description: "Extracted by burning 2★ Weathered cards. Required to polish a 2★ card up to 3★.",
    accentHex: "#B5C3DA",
  },
  {
    slug: "dust_3",
    name: "3★ Star Dust",
    shortName: "3★ Dust",
    category: "material",
    description: "Extracted by burning 3★ Clean cards. Required to polish a 3★ card up to 4★.",
    accentHex: "#8ED4B8",
  },
  {
    slug: "dust_4",
    name: "4★ Star Dust",
    shortName: "4★ Dust",
    category: "material",
    description: "Extracted by burning 4★ Near Mint cards. Required to polish a 4★ card up to 5★.",
    accentHex: "#D2B5F5",
  },
  {
    slug: "dust_5",
    name: "5★ Star Dust",
    shortName: "5★ Dust",
    category: "material",
    description: "Rare luminous residue from burning 5★ Mint cards. Used in prestige crafting.",
    accentHex: "#FFE27A",
  },
  {
    slug: "ink_essence",
    name: "Ink / Essence",
    shortName: "Ink Essence",
    category: "material",
    description: "Rare distilled pigment obtainable exclusively by spending Gems in the Shop. Used for Mystic Vials, Aura Scrolls, Swap Orbs, and Star Polishing.",
    accentHex: "#A499F0",
  },

  // Cosmetic Consumables
  {
    slug: "morph_vial_standard",
    name: "Standard Morph Vial",
    shortName: "Std Morph Vial",
    category: "consumable",
    description: "Consumed in the Workshop to apply Champagne Foil, Cobalt Cyan, Crimson Ink, or Silver Matte morph trims.",
    accentHex: "#4ED8F5",
  },
  {
    slug: "morph_vial_mystic",
    name: "Mystic Morph Vial",
    shortName: "Mystic Vial",
    category: "consumable",
    description: "Consumed in the Workshop to apply rare Blush Sakura or Jade Celadon color morph grades.",
    accentHex: "#F0A1C8",
  },
  {
    slug: "aura_scroll",
    name: "Aura Scroll",
    shortName: "Aura Scroll",
    category: "consumable",
    description: "Inscribes and equips a permanent Subtle Aura instance onto a card in the Workshop.",
    accentHex: "#E8C568",
  },
  {
    slug: "swap_orb",
    name: "Swap Orb",
    shortName: "Swap Orb",
    category: "consumable",
    description: "Safely unbinds or swaps an equipped Frame, Aura, or Dye back into your Inventory without destroying it.",
    accentHex: "#7CE0A6",
  },
  {
    slug: "dye_bottle",
    name: "Random Dye Bottle",
    shortName: "Dye Bottle",
    category: "consumable",
    description: "Uncork to roll a unique random RGB hex Dye (#RRGGBB) that tints any card's border and frame trim.",
    accentHex: "#62C8F5",
  },
  {
    slug: "mystic_dye_bottle",
    name: "Mystic Dye Bottle",
    shortName: "Mystic Dye",
    category: "consumable",
    description: "Uncork to roll a luminous dual-hex Mystic Dye with glowing prismatic rim tinting.",
    accentHex: "#E06D94",
  },

  // Drop & Wishlist Boosters
  {
    slug: "drop_pass",
    name: "Drop Pass",
    shortName: "Drop Pass",
    category: "booster",
    description: "Bypasses the 3-Card Drop cooldown immediately so you can run another triple drop on demand.",
    accentHex: "#E04F5F",
  },
  {
    slug: "wishlist_charm",
    name: "Wishlist Charm",
    shortName: "Wishlist Charm",
    category: "booster",
    description: "Activates a 30-minute blessing that triples spawn weight for your wishlisted characters in drops.",
    accentHex: "#F05A76",
  },
  {
    slug: "extra_drop",
    name: "Extra Drop",
    shortName: "Extra Drop",
    category: "booster",
    description: "Bought with 1 Drop Ticket (k!buy drop [amount]). Automatically lets you drop 3 cards while your Drop cooldown is active without resetting your timer.",
    accentHex: "#62C8F5",
  },
  {
    slug: "extra_grab",
    name: "Extra Grab",
    shortName: "Extra Grab",
    category: "booster",
    description: "Bought with 1 Drop Ticket (k!buy grab [amount]). Automatically lets you grab a card while your Grab cooldown is active without resetting your timer.",
    accentHex: "#7CE0A6",
  },
];

export const ITEM_CATALOG_MAP: Record<ItemSlug, ItemCatalogEntry> = Object.fromEntries(
  ITEM_CATALOG.map((entry) => [entry.slug, entry])
) as Record<ItemSlug, ItemCatalogEntry>;

export function createEmptyInventory(): InventoryQuantities {
  return {
    gold: 0,
    tickets: 0,
    gems: 0,
    dust_1: 0,
    dust_2: 0,
    dust_3: 0,
    dust_4: 0,
    dust_5: 0,
    ink_essence: 0,
    morph_vial_standard: 0,
    morph_vial_mystic: 0,
    aura_scroll: 0,
    swap_orb: 0,
    dye_bottle: 0,
    mystic_dye_bottle: 0,
    drop_pass: 0,
    wishlist_charm: 0,
    extra_drop: 0,
    extra_grab: 0,
  };
}

export const CARD_ALIAS_INK_COST = 10;
export const CLAN_CREATE_GOLD_COST = 500;
export const CLAN_MAX_PERK_LEVEL = 5;
export const CLAN_PERK_BASE_COST = 400;

export const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const DAILY_STREAK_GRACE_MS = 48 * 60 * 60 * 1000;
export const DAILY_STREAK_CYCLE_DAYS = 7;
export const DROP_COOLDOWN_MS = 5 * 60 * 1000;
export const GRAB_COOLDOWN_MS = 3 * 60 * 1000;
export const WORK_COOLDOWN_MS = 60 * 60 * 1000;
export const MINIGAME_COOLDOWN_MS = 10 * 60 * 1000;
export const WISHLIST_CHARM_DURATION_MS = 30 * 60 * 1000;
export const VOTE_COOLDOWN_MS = 12 * 60 * 60 * 1000;
export const SINGLE_PULL_TICKET_COST = 1;

export const DAILY_REWARD: Readonly<Partial<Record<ItemSlug, number>>> = {
  gold: 250,
};

export const VOTE_REWARD: Readonly<Partial<Record<ItemSlug, number>>> = {
  tickets: 1,
};

export function computeEffectiveDailyStreak(
  storedStreak: number,
  lastDailyAt: number | null,
  now: number
): number {
  if (lastDailyAt === null || !Number.isFinite(storedStreak) || storedStreak <= 0) {
    return 0;
  }
  if (now - lastDailyAt > DAILY_STREAK_GRACE_MS) {
    return 0;
  }
  return Math.floor(storedStreak);
}

export function computeNextDailyStreak(
  storedStreak: number,
  lastDailyAt: number | null,
  now: number
): number {
  const effective = computeEffectiveDailyStreak(storedStreak, lastDailyAt, now);
  return effective > 0 ? effective + 1 : 1;
}

export function getDailyStreakWindowRemainingMs(
  storedStreak: number,
  lastDailyAt: number | null,
  now: number
): number {
  if (computeEffectiveDailyStreak(storedStreak, lastDailyAt, now) <= 0 || lastDailyAt === null) {
    return 0;
  }
  return Math.max(0, lastDailyAt + DAILY_STREAK_GRACE_MS - now);
}

export function getDailyStreakCycleProgress(effectiveStreak: number): number {
  if (!Number.isFinite(effectiveStreak) || effectiveStreak <= 0) {
    return 0;
  }
  return ((Math.floor(effectiveStreak) - 1) % DAILY_STREAK_CYCLE_DAYS) + 1;
}

export interface DailyStreakBonusTier {
  day: number;
  label: string;
  multiplier: number;
  bonusPercent: number;
  isCap: boolean;
}

export const DAILY_STREAK_BONUS_TIERS: readonly DailyStreakBonusTier[] = [
  { day: 1, label: "Day 1", multiplier: 1.0, bonusPercent: 0, isCap: false },
  { day: 2, label: "Day 2", multiplier: 1.2, bonusPercent: 20, isCap: false },
  { day: 3, label: "Day 3", multiplier: 1.4, bonusPercent: 40, isCap: false },
  { day: 4, label: "Day 4", multiplier: 1.6, bonusPercent: 60, isCap: false },
  { day: 5, label: "Day 5", multiplier: 1.8, bonusPercent: 80, isCap: false },
  { day: 6, label: "Day 6", multiplier: 2.0, bonusPercent: 100, isCap: false },
  { day: 7, label: "Day 7+", multiplier: 2.5, bonusPercent: 150, isCap: true },
];

export interface DailyStipendPayout {
  streakDay: number;
  multiplier: number;
  bonusPercent: number;
  isMaxMultiplier: boolean;
  base: {
    gold: number;
    tickets: number;
    ink_essence: number;
  };
  bonus: {
    gold: number;
    tickets: number;
    ink_essence: number;
  };
  total: {
    gold: number;
    tickets: number;
    ink_essence: number;
  };
}

export function getDailyStreakBonusTier(streakDay: number): DailyStreakBonusTier {
  const normalized = Number.isFinite(streakDay) ? Math.floor(streakDay) : 1;
  if (normalized <= 1) {
    return DAILY_STREAK_BONUS_TIERS[0];
  }
  if (normalized >= DAILY_STREAK_BONUS_TIERS.length) {
    return DAILY_STREAK_BONUS_TIERS[DAILY_STREAK_BONUS_TIERS.length - 1];
  }
  return DAILY_STREAK_BONUS_TIERS[normalized - 1];
}

export function getDailyStreakMultiplier(streakDay: number): number {
  return getDailyStreakBonusTier(streakDay).multiplier;
}

export function formatStreakMultiplier(multiplier: number): string {
  return `${multiplier.toFixed(1)}×`;
}

export function calculateDailyStipendPayout(streakDay: number): DailyStipendPayout {
  const normalizedDay = Number.isFinite(streakDay) && streakDay >= 1 ? Math.floor(streakDay) : 1;
  const tier = getDailyStreakBonusTier(normalizedDay);

  const baseGold = DAILY_REWARD.gold ?? 0;
  const baseTickets = DAILY_REWARD.tickets ?? 0;
  const baseInk = DAILY_REWARD.ink_essence ?? 0;

  const totalGold = Math.round(baseGold * tier.multiplier);
  const totalTickets = Math.round(baseTickets * tier.multiplier);
  const totalInk = Math.round(baseInk * tier.multiplier);

  return {
    streakDay: normalizedDay,
    multiplier: tier.multiplier,
    bonusPercent: tier.bonusPercent,
    isMaxMultiplier: tier.isCap,
    base: {
      gold: baseGold,
      tickets: baseTickets,
      ink_essence: baseInk,
    },
    bonus: {
      gold: Math.max(0, totalGold - baseGold),
      tickets: Math.max(0, totalTickets - baseTickets),
      ink_essence: Math.max(0, totalInk - baseInk),
    },
    total: {
      gold: totalGold,
      tickets: totalTickets,
      ink_essence: totalInk,
    },
  };
}

export type MonthlyPrizeTierId = "master" | "supreme" | "extra_supreme";

export interface MonthlyBadgeSpriteCrop {
  imagePath: string;
  imageWidth: number;
  imageHeight: number;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

export interface MonthlyPrizeTierDef {
  id: MonthlyPrizeTierId;
  name: string;
  requiredDays: 10 | 20 | 30;
  accentHex: string;
  borderHex: string;
  bgTintHex: string;
  rewards: Readonly<Partial<Record<ItemSlug, number>>>;
  badgeSprite: MonthlyBadgeSpriteCrop;
}

export const MONTHLY_BADGE_SHEET_PATH = "/assets/aistudio/image_8565ff36.png";
export const MONTHLY_MAX_MILESTONE_DAYS = 30;

export const MONTHLY_PRIZE_TIERS: readonly MonthlyPrizeTierDef[] = [
  {
    id: "master",
    name: "Master",
    requiredDays: 10,
    accentHex: "#C084FC",
    borderHex: "#4B3572",
    bgTintHex: "#1E1630",
    rewards: {
      gold: 1000,
      wishlist_charm: 1,
      morph_vial_standard: 1,
    },
    badgeSprite: {
      imagePath: MONTHLY_BADGE_SHEET_PATH,
      imageWidth: 1199,
      imageHeight: 610,
      cropX: 321,
      cropY: 335,
      cropW: 260,
      cropH: 224,
    },
  },
  {
    id: "supreme",
    name: "Supreme",
    requiredDays: 20,
    accentHex: "#F59E6C",
    borderHex: "#6E3538",
    bgTintHex: "#2A171B",
    rewards: {
      gold: 2500,
      drop_pass: 1,
      swap_orb: 1,
      wishlist_charm: 2,
    },
    badgeSprite: {
      imagePath: MONTHLY_BADGE_SHEET_PATH,
      imageWidth: 1199,
      imageHeight: 610,
      cropX: 602,
      cropY: 326,
      cropW: 280,
      cropH: 236,
    },
  },
  {
    id: "extra_supreme",
    name: "Extra Supreme",
    requiredDays: 30,
    accentHex: "#F5D378",
    borderHex: "#7A5B2C",
    bgTintHex: "#2B1F16",
    rewards: {
      gold: 5000,
      drop_pass: 2,
      aura_scroll: 1,
      morph_vial_mystic: 1,
    },
    badgeSprite: {
      imagePath: MONTHLY_BADGE_SHEET_PATH,
      imageWidth: 1199,
      imageHeight: 610,
      cropX: 878,
      cropY: 318,
      cropW: 304,
      cropH: 250,
    },
  },
];

export const VALID_MONTHLY_TIER_IDS = new Set<string>(
  MONTHLY_PRIZE_TIERS.map((tier) => tier.id)
);

export function getUtcMonthKey(now: number): string {
  const d = new Date(now);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getMonthEndTimestampMs(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0);
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const year = match[1];
  const idx = Number(match[2]) - 1;
  const monthName = MONTH_NAMES[idx] ?? match[2];
  return `${monthName} ${year}`;
}

export function parseStoredMonthlyTiers(rawJson: string | null | undefined): MonthlyPrizeTierId[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const unique: MonthlyPrizeTierId[] = [];
    for (const item of parsed) {
      if (
        typeof item === "string" &&
        VALID_MONTHLY_TIER_IDS.has(item) &&
        !unique.includes(item as MonthlyPrizeTierId)
      ) {
        unique.push(item as MonthlyPrizeTierId);
      }
    }
    return unique;
  } catch {
    return [];
  }
}

export function computeEffectiveMonthlyProgress(
  storedMonthKey: string | null,
  storedCount: number,
  storedClaimedTiers: readonly MonthlyPrizeTierId[],
  now: number
): { monthKey: string; count: number; claimedTiers: MonthlyPrizeTierId[] } {
  const currentMonthKey = getUtcMonthKey(now);
  if (!storedMonthKey || storedMonthKey !== currentMonthKey) {
    return { monthKey: currentMonthKey, count: 0, claimedTiers: [] };
  }
  const safeCount = Number.isFinite(storedCount) && storedCount > 0 ? Math.floor(storedCount) : 0;
  return {
    monthKey: currentMonthKey,
    count: safeCount,
    claimedTiers: [...storedClaimedTiers],
  };
}

export function getNewlyUnlockedMonthlyTiers(
  nextMonthlyCount: number,
  alreadyClaimed: readonly MonthlyPrizeTierId[]
): MonthlyPrizeTierDef[] {
  return MONTHLY_PRIZE_TIERS.filter(
    (tier) => nextMonthlyCount >= tier.requiredDays && !alreadyClaimed.includes(tier.id)
  );
}

export function getNextMonthlyMilestone(monthlyCount: number): MonthlyPrizeTierDef | null {
  return MONTHLY_PRIZE_TIERS.find((tier) => monthlyCount < tier.requiredDays) ?? null;
}

export function formatMonthlyRewardSummary(
  rewards: Readonly<Partial<Record<ItemSlug, number>>>
): string {
  const parts: string[] = [];
  for (const entry of ITEM_CATALOG) {
    const qty = rewards[entry.slug];
    if (qty && qty > 0) {
      parts.push(`+${qty.toLocaleString()} ${entry.shortName}`);
    }
  }
  return parts.join(" · ");
}

export function formatMonthResetCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  const minutes = Math.floor((clamped % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

export type ReminderKind = "drop" | "grab" | "work" | "minigame" | "daily";

export const ALL_REMINDER_KINDS: readonly ReminderKind[] = [
  "drop",
  "grab",
  "work",
  "minigame",
  "daily",
];

export interface ReminderMeta {
  kind: ReminderKind;
  label: string;
  emoji: string;
  cooldownMs: number;
  commandHint: string;
  description: string;
}

export const REMINDER_CATALOG: readonly ReminderMeta[] = [
  {
    kind: "drop",
    label: "Drop",
    emoji: "🃏",
    cooldownMs: DROP_COOLDOWN_MS,
    commandHint: "drop",
    description: "3-Card full-art drop timer (5m)",
  },
  {
    kind: "grab",
    label: "Grab",
    emoji: "✊",
    cooldownMs: GRAB_COOLDOWN_MS,
    commandHint: "claim",
    description: "Card claim / grab cooldown (3m)",
  },
  {
    kind: "work",
    label: "Work",
    emoji: "💼",
    cooldownMs: WORK_COOLDOWN_MS,
    commandHint: "work",
    description: "Collector work shift for Gold (1h)",
  },
  {
    kind: "minigame",
    label: "Minigame",
    emoji: "🎮",
    cooldownMs: MINIGAME_COOLDOWN_MS,
    commandHint: "mg",
    description: "Anime trivia minigame for Gold (10m)",
  },
  {
    kind: "daily",
    label: "Daily",
    emoji: "🎁",
    cooldownMs: DAILY_COOLDOWN_MS,
    commandHint: "daily",
    description: "24-hour Gold stipend with progressive streak multiplier (24h)",
  },
];

export const REMINDER_CATALOG_MAP: Record<ReminderKind, ReminderMeta> = Object.fromEntries(
  REMINDER_CATALOG.map((entry) => [entry.kind, entry])
) as Record<ReminderKind, ReminderMeta>;

export type ReminderPreferences = Record<ReminderKind, boolean>;

export function createEmptyReminderPreferences(): ReminderPreferences {
  return {
    drop: false,
    grab: false,
    work: false,
    minigame: false,
    daily: false,
  };
}

export const JOB_BOARD_SLOT_COUNT = 5;

export interface WorkPayout {
  gold: number;
  inkEssence: number;
  cardBonusGold: number;
  mintBonusInk: number;
  workerBonusGold: number;
  workerBonusInk: number;
  workerEffortTotal: number;
}

export function calculateWorkPayout(
  ownedCardCount: number,
  _fiveStarCount: number,
  workerEffortTotal: number = 0
): WorkPayout {
  const safeCards = Math.max(0, Math.floor(ownedCardCount));
  const safeEffort = Math.max(0, Math.floor(workerEffortTotal));
  const cardBonusGold = Math.min(160, safeCards * 8);
  const workerBonusGold = Math.min(260, Math.round(safeEffort * 0.12));
  return {
    gold: 60 + cardBonusGold + workerBonusGold,
    inkEssence: 0,
    cardBonusGold,
    mintBonusInk: 0,
    workerBonusGold,
    workerBonusInk: 0,
    workerEffortTotal: safeEffort,
  };
}

export const MINIGAME_WIN_REWARD: Readonly<Partial<Record<ItemSlug, number>>> = {
  gold: 120,
};

export const MINIGAME_CONSOLATION_REWARD: Readonly<Partial<Record<ItemSlug, number>>> = {
  gold: 25,
};

export interface BurnPayout {
  gold: number;
  dustSlug: DustSlug;
  dustQty: number;
  inkEssence: number;
}

export interface AggregatedBurnPayout {
  gold: number;
  inkEssence: number;
  dust: Partial<Record<DustSlug, number>>;
}

export function getDustSlugForStar(stars: StarTier): DustSlug {
  return `dust_${stars}` as DustSlug;
}

export function calculateBurnPayout(stars: StarTier, printNumber: number): BurnPayout {
  const baseGoldByStar: Record<StarTier, number> = {
    1: 35,
    2: 65,
    3: 110,
    4: 190,
    5: 340,
  };

  const printGoldBonus = printNumber <= 9 ? 120 : printNumber <= 99 ? 45 : 0;
  const dustQty = printNumber <= 9 ? 2 : 1;

  return {
    gold: baseGoldByStar[stars] + printGoldBonus,
    dustSlug: getDustSlugForStar(stars),
    dustQty,
    inkEssence: 0,
  };
}

export function calculateMultiBurnPayout(
  cards: readonly { stars: StarTier; printNumber: number }[]
): AggregatedBurnPayout {
  let gold = 0;
  let inkEssence = 0;
  const dust: Partial<Record<DustSlug, number>> = {};

  for (const card of cards) {
    const single = calculateBurnPayout(card.stars, card.printNumber);
    gold += single.gold;
    inkEssence += single.inkEssence;
    dust[single.dustSlug] = (dust[single.dustSlug] ?? 0) + single.dustQty;
  }

  return { gold, inkEssence, dust };
}

export interface StarUpgradeCost {
  fromStars: 1 | 2 | 3 | 4;
  toStars: StarTier;
  gold: number;
  dustSlug: DustSlug;
  dustQty: number;
  inkEssence: number;
}

export const STAR_UPGRADE_COSTS: Readonly<Record<1 | 2 | 3 | 4, StarUpgradeCost>> = {
  1: { fromStars: 1, toStars: 2, gold: 80, dustSlug: "dust_1", dustQty: 1, inkEssence: 0 },
  2: { fromStars: 2, toStars: 3, gold: 150, dustSlug: "dust_2", dustQty: 2, inkEssence: 5 },
  3: { fromStars: 3, toStars: 4, gold: 260, dustSlug: "dust_3", dustQty: 2, inkEssence: 12 },
  4: { fromStars: 4, toStars: 5, gold: 450, dustSlug: "dust_4", dustQty: 3, inkEssence: 25 },
};

export function getStarUpgradeCost(stars: StarTier): StarUpgradeCost | null {
  if (stars === 5) return null;
  return STAR_UPGRADE_COSTS[stars];
}

export function getRequiredMorphVial(morphId: MorphId): "morph_vial_standard" | "morph_vial_mystic" {
  if (morphId === "pastel_sakura" || morphId === "gameboy_classic") {
    return "morph_vial_mystic";
  }
  return "morph_vial_standard";
}

export interface ShopCostItem {
  slug: ItemSlug;
  quantity: number;
}

export interface GemStorePackDef {
  id: string;
  name: string;
  gems: number;
  priceUsdCents: number;
  priceUsdLabel: string;
  bonusLabel: string | null;
  description: string;
}

export const GEM_STORE_PACKS: readonly GemStorePackDef[] = [
  {
    id: "gem_pack_starter",
    name: "Starter Gem Pouch",
    gems: 100,
    priceUsdCents: 199,
    priceUsdLabel: "$1.99",
    bonusLabel: null,
    description: "Entry real-money Gem pack — enough for 40 Ink Essence or 2 Drop Tickets.",
  },
  {
    id: "gem_pack_collector",
    name: "Collector Gem Cache",
    gems: 300,
    priceUsdCents: 499,
    priceUsdLabel: "$4.99",
    bonusLabel: "+20% Value",
    description: "Collector pack for buying Collector Frames, Ink Essence, and Drop Ticket bundles.",
  },
  {
    id: "gem_pack_vault",
    name: "Arcane Gem Vault",
    gems: 700,
    priceUsdCents: 999,
    priceUsdLabel: "$9.99",
    bonusLabel: "Most Popular",
    description: "High-value Gem stash to stock up on Ink Essence bundles and Drop Tickets.",
  },
  {
    id: "gem_pack_imperial",
    name: "Imperial Treasury",
    gems: 1600,
    priceUsdCents: 1999,
    priceUsdLabel: "$19.99",
    bonusLabel: "+60% Value",
    description: "Serious collector treasury for polishing 5★ cards and prestige cosmetics.",
  },
  {
    id: "gem_pack_sovereign",
    name: "Sovereign Gem Hoard",
    gems: 4500,
    priceUsdCents: 4999,
    priceUsdLabel: "$49.99",
    bonusLabel: "Best Value",
    description: "Maximum-tier real-money Gem hoard with the best Gems-per-dollar rate.",
  },
];

export const GEM_STORE_PACKS_MAP: Record<string, GemStorePackDef> = Object.fromEntries(
  GEM_STORE_PACKS.map((pack) => [pack.id, pack])
);

export interface ShopItemDef {
  id: string;
  name: string;
  section: "gem_shop" | "frames" | "consumables" | "boosters";
  description: string;
  costs: readonly ShopCostItem[];
  reward:
    | { kind: "frame_instance"; presetId: Exclude<FrameId, "common_silver"> }
    | { kind: "stackable"; slug: ItemSlug; quantity: number };
}

export const SHOP_CATALOG: readonly ShopItemDef[] = [
  // Gem Exchange (Ink Essence & Drop Tickets — Gems ONLY)
  {
    id: "buy_ink_small",
    name: "Ink Essence (10×)",
    section: "gem_shop",
    description: "Purchase 10 Ink Essence with Gems. Ink Essence can only be bought using Gems.",
    costs: [{ slug: "gems", quantity: 25 }],
    reward: { kind: "stackable", slug: "ink_essence", quantity: 10 },
  },
  {
    id: "buy_ink_bundle",
    name: "Ink Essence Bundle (50×)",
    section: "gem_shop",
    description: "Bulk bundle of 50 Ink Essence for Mystic Vials, Aura Scrolls & Star Polishing (Save 12%).",
    costs: [{ slug: "gems", quantity: 110 }],
    reward: { kind: "stackable", slug: "ink_essence", quantity: 50 },
  },
  {
    id: "buy_ink_vault",
    name: "Ink Essence Vault (150×)",
    section: "gem_shop",
    description: "Large vault of 150 Ink Essence for high-tier crafting & upgrades (Save 20%).",
    costs: [{ slug: "gems", quantity: 300 }],
    reward: { kind: "stackable", slug: "ink_essence", quantity: 150 },
  },
  {
    id: "buy_ticket_single",
    name: "Drop Ticket (1×)",
    section: "gem_shop",
    description: "Purchase 1 Drop Ticket with Gems (or earn 1 free every 12h by Voting).",
    costs: [{ slug: "gems", quantity: 40 }],
    reward: { kind: "stackable", slug: "tickets", quantity: 1 },
  },
  {
    id: "buy_ticket_bundle",
    name: "Drop Ticket Bundle (5×)",
    section: "gem_shop",
    description: "Bundle of 5 Drop Tickets for instant 1x Pulls (Save 10% in Gems).",
    costs: [{ slug: "gems", quantity: 180 }],
    reward: { kind: "stackable", slug: "tickets", quantity: 5 },
  },

  // Physical Frames (mints unique cosmetic_instances rows — Gems ONLY)
  {
    id: "craft_frame_glitch_crt",
    name: "Minimalist Obsidian Border",
    section: "frames",
    description: "Purchases 1 physical Obsidian Border frame instance using Gems for your Inventory.",
    costs: [{ slug: "gems", quantity: 60 }],
    reward: { kind: "frame_instance", presetId: "glitch_crt" },
  },
  {
    id: "craft_frame_arcade_cabinet",
    name: "Corner Bracket Collector Slab",
    section: "frames",
    description: "Purchases 1 physical Collector Slab bracket frame instance using Gems for your Inventory.",
    costs: [{ slug: "gems", quantity: 80 }],
    reward: { kind: "frame_instance", presetId: "arcade_cabinet" },
  },
  {
    id: "craft_frame_retro_rpg",
    name: "Thin Gold Foil Pinstripe",
    section: "frames",
    description: "Purchases 1 physical Gold Foil Pinstripe frame instance using Gems for your Inventory.",
    costs: [{ slug: "gems", quantity: 100 }],
    reward: { kind: "frame_instance", presetId: "retro_rpg" },
  },
  {
    id: "craft_frame_pixel_shrine",
    name: "Subtle Shrine Seal",
    section: "frames",
    description: "Purchases 1 physical Shrine Seal torii crest frame instance using Gems for your Inventory.",
    costs: [{ slug: "gems", quantity: 120 }],
    reward: { kind: "frame_instance", presetId: "pixel_shrine" },
  },

  // Cosmetic Consumables
  {
    id: "buy_morph_vial_standard",
    name: "Standard Morph Vial",
    section: "consumables",
    description: "Applies Champagne Foil, Cobalt Cyan, Crimson Ink, or Silver Matte morphs in Workshop.",
    costs: [{ slug: "gold", quantity: 75 }],
    reward: { kind: "stackable", slug: "morph_vial_standard", quantity: 1 },
  },
  {
    id: "buy_morph_vial_mystic",
    name: "Mystic Morph Vial",
    section: "consumables",
    description: "Applies rare Blush Sakura or Jade Celadon color morphs in Workshop.",
    costs: [
      { slug: "gold", quantity: 140 },
      { slug: "ink_essence", quantity: 10 },
    ],
    reward: { kind: "stackable", slug: "morph_vial_mystic", quantity: 1 },
  },
  {
    id: "buy_aura_scroll",
    name: "Aura Scroll",
    section: "consumables",
    description: "Inscribes and equips a permanent Subtle Aura instance onto a card in Workshop.",
    costs: [
      { slug: "gold", quantity: 180 },
      { slug: "ink_essence", quantity: 12 },
    ],
    reward: { kind: "stackable", slug: "aura_scroll", quantity: 1 },
  },
  {
    id: "buy_swap_orb",
    name: "Swap Orb",
    section: "consumables",
    description: "Unbinds or swaps an equipped Frame, Aura, or Dye back into your Inventory.",
    costs: [
      { slug: "gold", quantity: 90 },
      { slug: "ink_essence", quantity: 5 },
    ],
    reward: { kind: "stackable", slug: "swap_orb", quantity: 1 },
  },
  {
    id: "buy_dye_bottle",
    name: "Random Dye Bottle",
    section: "consumables",
    description: "Uncork to mint a random #RRGGBB hex Dye for custom card tinting in Workshop.",
    costs: [{ slug: "gold", quantity: 160 }],
    reward: { kind: "stackable", slug: "dye_bottle", quantity: 1 },
  },
  {
    id: "buy_mystic_dye_bottle",
    name: "Mystic Dye Bottle",
    section: "consumables",
    description: "Uncork to mint a rare dual-hex glowing Mystic Dye for Workshop card tinting.",
    costs: [
      { slug: "gold", quantity: 220 },
      { slug: "ink_essence", quantity: 15 },
    ],
    reward: { kind: "stackable", slug: "mystic_dye_bottle", quantity: 1 },
  },

  // Ticket Cooldown Boosters (1 Ticket = 1 Extra Drop or 1 Extra Grab)
  {
    id: "buy_extra_drop",
    name: "Extra Drop",
    section: "boosters",
    description: "Costs 1 Drop Ticket. Automatically lets you run a 3-Card Drop while on Drop cooldown without resetting your timer.",
    costs: [{ slug: "tickets", quantity: 1 }],
    reward: { kind: "stackable", slug: "extra_drop", quantity: 1 },
  },
  {
    id: "buy_extra_grab",
    name: "Extra Grab",
    section: "boosters",
    description: "Costs 1 Drop Ticket. Automatically lets you claim a card while on Grab cooldown without resetting your timer.",
    costs: [{ slug: "tickets", quantity: 1 }],
    reward: { kind: "stackable", slug: "extra_grab", quantity: 1 },
  },

  // Drop & Wishlist Boosters
  {
    id: "buy_drop_pass",
    name: "Drop Pass",
    section: "boosters",
    description: "Bypasses the 3-Card Drop cooldown immediately for another triple drop.",
    costs: [{ slug: "gold", quantity: 100 }],
    reward: { kind: "stackable", slug: "drop_pass", quantity: 1 },
  },
  {
    id: "buy_wishlist_charm",
    name: "Wishlist Charm",
    section: "boosters",
    description: "Boosts wishlisted character drop rates 3x for 30 minutes once activated.",
    costs: [{ slug: "gold", quantity: 120 }],
    reward: { kind: "stackable", slug: "wishlist_charm", quantity: 1 },
  },
];

export const SHOP_CATALOG_MAP: Record<string, ShopItemDef> = Object.fromEntries(
  SHOP_CATALOG.map((item) => [item.id, item])
);

export function formatCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

export const MAX_SHOP_BUY_QUANTITY = 1000;

export function canAffordCosts(
  inventory: Readonly<InventoryQuantities>,
  costs: readonly ShopCostItem[],
  quantity: number = 1
): boolean {
  const safeQty = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  return costs.every((c) => (inventory[c.slug] ?? 0) >= c.quantity * safeQty);
}

export interface ParsedBuyQuery {
  itemQuery: string;
  quantity: number;
  error?: string;
}

const EXTRA_DROP_ALIASES = new Set([
  "drop",
  "drops",
  "extra drop",
  "extra drops",
  "extradrop",
  "extradrops",
  "extra_drop",
  "buy_extra_drop",
  "ed",
]);

const EXTRA_GRAB_ALIASES = new Set([
  "grab",
  "grabs",
  "extra grab",
  "extra grabs",
  "extragrab",
  "extragrabs",
  "extra_grab",
  "buy_extra_grab",
  "eg",
]);

function normalizeBuyAlias(raw: string): string {
  const lowered = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (EXTRA_DROP_ALIASES.has(lowered)) return "buy_extra_drop";
  if (EXTRA_GRAB_ALIASES.has(lowered)) return "buy_extra_grab";
  return lowered;
}

function validateBuyQuantity(rawToken: string): { quantity?: number; error?: string } {
  const cleaned = rawToken.trim().replace(/^x/i, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return {};
  }
  const num = Number(cleaned);
  if (!Number.isInteger(num) || num < 1) {
    return { error: "Amount must be a whole number of at least 1." };
  }
  if (num > MAX_SHOP_BUY_QUANTITY) {
    return { error: `Amount cannot exceed ${MAX_SHOP_BUY_QUANTITY.toLocaleString()} at once.` };
  }
  return { quantity: num };
}

/**
 * Parses `k!buy <item> [amount]` (and `<amount> drop|grab`) into a canonical shop query + quantity.
 * Examples:
 *  - "drop" -> { itemQuery: "buy_extra_drop", quantity: 1 }
 *  - "drop 5" -> { itemQuery: "buy_extra_drop", quantity: 5 }
 *  - "grab 3" -> { itemQuery: "buy_extra_grab", quantity: 3 }
 *  - "5 drop" -> { itemQuery: "buy_extra_drop", quantity: 5 }
 *  - "drop_pass" -> { itemQuery: "drop_pass", quantity: 1 }
 */
export function parseBuyQueryAndQuantity(
  rawQuery: string,
  explicitAmount?: number | null
): ParsedBuyQuery {
  const trimmed = rawQuery.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    return { itemQuery: "", quantity: 1 };
  }

  if (explicitAmount !== undefined && explicitAmount !== null) {
    if (!Number.isInteger(explicitAmount) || explicitAmount < 1) {
      return {
        itemQuery: normalizeBuyAlias(trimmed),
        quantity: 1,
        error: "Amount must be a whole number of at least 1.",
      };
    }
    if (explicitAmount > MAX_SHOP_BUY_QUANTITY) {
      return {
        itemQuery: normalizeBuyAlias(trimmed),
        quantity: 1,
        error: `Amount cannot exceed ${MAX_SHOP_BUY_QUANTITY.toLocaleString()} at once.`,
      };
    }
    return {
      itemQuery: normalizeBuyAlias(trimmed),
      quantity: explicitAmount,
    };
  }

  const parts = trimmed.split(" ");

  if (parts.length >= 2) {
    // Support trailing amount: e.g. "drop 5", "extra grab 3", "drop_pass 2"
    const lastToken = parts[parts.length - 1];
    const headStr = parts.slice(0, -1).join(" ");
    const trailingCheck = validateBuyQuantity(lastToken);
    if (trailingCheck.error) {
      return { itemQuery: normalizeBuyAlias(headStr), quantity: 1, error: trailingCheck.error };
    }
    if (trailingCheck.quantity !== undefined) {
      return {
        itemQuery: normalizeBuyAlias(headStr),
        quantity: trailingCheck.quantity,
      };
    }

    // Support leading amount specifically for drop/grab aliases (e.g. "5 drop", "3 extra grab")
    // without interfering with Gem Pack queries like "100 gems".
    const firstToken = parts[0];
    const tailStr = parts.slice(1).join(" ");
    const normalizedTail = normalizeBuyAlias(tailStr);
    if (normalizedTail === "buy_extra_drop" || normalizedTail === "buy_extra_grab") {
      const leadingCheck = validateBuyQuantity(firstToken);
      if (leadingCheck.error) {
        return { itemQuery: normalizedTail, quantity: 1, error: leadingCheck.error };
      }
      if (leadingCheck.quantity !== undefined) {
        return { itemQuery: normalizedTail, quantity: leadingCheck.quantity };
      }
    }

    // Catch non-numeric garbage after "drop"/"grab" (e.g. "drop abc")
    const normalizedHead = normalizeBuyAlias(headStr);
    if (
      (normalizedHead === "buy_extra_drop" || normalizedHead === "buy_extra_grab") &&
      !EXTRA_DROP_ALIASES.has(trimmed.toLowerCase()) &&
      !EXTRA_GRAB_ALIASES.has(trimmed.toLowerCase()) &&
      trimmed.toLowerCase() !== "drop pass" &&
      trimmed.toLowerCase() !== "drop ticket"
    ) {
      return {
        itemQuery: normalizedHead,
        quantity: 1,
        error: `Invalid amount \`${lastToken}\`. Use a whole number like \`k!buy ${normalizedHead === "buy_extra_drop" ? "drop" : "grab"} 3\`.`,
      };
    }
  }

  return {
    itemQuery: normalizeBuyAlias(trimmed),
    quantity: 1,
  };
}

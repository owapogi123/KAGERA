import { CHARACTERS, getCharacterById } from "../data/characters";
import type { AuraId, FrameId, MorphId } from "../data/cosmetics";
import { type ArtCropConfig, DEFAULT_ART_CROP, normalizeArtCrop } from "./cardLayout";
import { isOgCode } from "./codes";
import {
  type CosmeticInstance,
  type InventoryQuantities,
  type MonthlyPrizeTierId,
  type ReminderPreferences,
  createEmptyInventory,
  createEmptyReminderPreferences,
  getUtcMonthKey,
} from "./economy";
import { type ArtFinishId, DEFAULT_ART_FINISH } from "./painterlyPost";

export type StarTier = 1 | 2 | 3 | 4 | 5;
export type PrintTier = "gold" | "silver" | "standard";
export type LockStatusFilter = "all" | "locked" | "unlocked";
export type SortMode =
  | "newest"
  | "oldest"
  | "print_asc"
  | "print_desc"
  | "stars_desc"
  | "stars_asc"
  | "locked_first"
  | "unlocked_first"
  | "tag_asc"
  | "tag_desc"
  | "series_asc"
  | "series_desc"
  | "code_asc"
  | "wishlist_desc";
export type CollectionFilter =
  | "all"
  | "og"
  | "low_print"
  | "mint"
  | "natural_mint"
  | "wishlisted"
  | "locked";
export type GrabDateRangeFilter = "all" | "today" | "7d" | "30d";

export interface CollectionAdvancedFilters {
  series?: string | null;
  starTier?: StarTier | null;
  starTiers?: readonly StarTier[] | null;
  lockStatus?: LockStatusFilter;
  grabDateRange?: GrabDateRangeFilter;
  tag?: string | null;
  tags?: readonly string[] | null;
  now?: number;
}

export interface SeriesOptionCount {
  series: string;
  count: number;
}

export interface TagOptionCount {
  tag: string;
  count: number;
}

export interface CollectionFilterCounts {
  total: number;
  byStar: Record<StarTier, number>;
  locked: number;
  unlocked: number;
  tagged: number;
  untagged: number;
  tags: TagOptionCount[];
}

export interface CardCosmetics {
  frame: FrameId;
  morph: MorphId;
  aura: AuraId;
  artFinish?: ArtFinishId;
}

export interface OwnedCard {
  code: string;
  characterId: string;
  printNumber: number;
  stars: StarTier;
  isNaturalMint: boolean;
  droppedAt: number;
  grabbedAt?: number;
  droppedBy?: string;
  grabbedBy?: string;
  frameInstanceId: string | null;
  auraInstanceId: string | null;
  cosmetics: CardCosmetics;
  customPortraitUrl?: string;
  tag?: string | null;
  isLocked?: boolean;
  isListedOnMarket?: boolean;
  bondLevel?: number;
  bondTitle?: string | null;
  isAwakened?: boolean;
  awakenedTier?: number;
  awakenedTitle?: string | null;
  awakenedAt?: number | null;
}

export interface ActiveDropSlot {
  slotIndex: number;
  card: OwnedCard;
  claimed: boolean;
  claimedBy?: string | null;
  attemptCount?: number;
  contestResolvesAt?: number | null;
}

export interface ActiveMinigameState {
  prompt: string;
  characterId: string;
  options: string[];
  createdAt: number;
}

export interface GachaState {
  serverNow: number;
  lastDailyAt: number | null;
  dailyStreak: number;
  bestDailyStreak: number;
  monthlyMonthKey: string;
  monthlyDailyCount: number;
  monthlyClaimedTiers: MonthlyPrizeTierId[];
  lastDropAt: number | null;
  lastGrabAt: number | null;
  lastWorkAt: number | null;
  lastMinigameAt: number | null;
  lastVoteAt: number | null;
  votesCount: number;
  wishlistCharmUntil: number | null;
  reminders: ReminderPreferences;
  activeMinigame: ActiveMinigameState | null;
  inventory: InventoryQuantities;
  cosmeticInstances: CosmeticInstance[];
  gems: number;
  totalDropsIssued: number;
  printCounters: Record<string, number>;
  cards: OwnedCard[];
  wishlistedCharacterIds: string[];
  wishlistCounts: Record<string, number>;
  activeDrop: ActiveDropSlot[] | null;
  rosterArtUrls: Record<string, string>;
  rosterArtCrops: Record<string, ArtCropConfig>;
  jobBoardSlots?: (string | null)[];
  claimedLimitedIds?: string[];
}

export const DEFAULT_COSMETICS: CardCosmetics = {
  frame: "common_silver",
  morph: "default_silver",
  aura: "none",
  artFinish: DEFAULT_ART_FINISH,
};

export function createEmptyState(now: number = Date.now()): GachaState {
  const printCounters: Record<string, number> = {};
  const wishlistCounts: Record<string, number> = {};
  for (const ch of CHARACTERS) {
    printCounters[ch.id] = 0;
    wishlistCounts[ch.id] = 0;
  }
  return {
    serverNow: now,
    lastDailyAt: null,
    dailyStreak: 0,
    bestDailyStreak: 0,
    monthlyMonthKey: getUtcMonthKey(now),
    monthlyDailyCount: 0,
    monthlyClaimedTiers: [],
    lastDropAt: null,
    lastGrabAt: null,
    lastWorkAt: null,
    lastMinigameAt: null,
    lastVoteAt: null,
    votesCount: 0,
    wishlistCharmUntil: null,
    reminders: createEmptyReminderPreferences(),
    activeMinigame: null,
    inventory: createEmptyInventory(),
    cosmeticInstances: [],
    gems: 0,
    totalDropsIssued: 0,
    printCounters,
    cards: [],
    wishlistedCharacterIds: [],
    wishlistCounts,
    activeDrop: null,
    rosterArtUrls: {},
    rosterArtCrops: {},
    jobBoardSlots: [null, null, null, null, null],
    claimedLimitedIds: [],
  };
}

export function resolveCharacterArtUrl(
  characterId: string,
  rosterArtUrls?: Readonly<Record<string, string>>,
  customPortraitUrl?: string
): string {
  if (customPortraitUrl && customPortraitUrl.trim().length > 0) {
    return customPortraitUrl;
  }
  const rosterUrl = rosterArtUrls?.[characterId];
  if (rosterUrl && rosterUrl.trim().length > 0) {
    return rosterUrl;
  }
  return getCharacterById(characterId).portraitUrl;
}

export function resolveCharacterArtCrop(
  characterId: string,
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>
): ArtCropConfig {
  const saved = rosterArtCrops?.[characterId];
  return saved ? normalizeArtCrop(saved) : { ...DEFAULT_ART_CROP };
}

export function getPrintTier(printNumber: number): PrintTier {
  if (printNumber <= 9) return "gold";
  if (printNumber <= 99) return "silver";
  return "standard";
}

export function getStarLabel(stars: StarTier, isNaturalMint?: boolean): string {
  switch (stars) {
    case 1:
      return "Worn";
    case 2:
      return "Weathered";
    case 3:
      return "Clean";
    case 4:
      return "Near Mint";
    case 5:
      if (isNaturalMint === true) return "Natural Mint";
      if (isNaturalMint === false) return "Polished Mint";
      return "Mint";
  }
}

export function rollStarQuality(randomFn: () => number = Math.random): StarTier {
  const r = randomFn();
  if (r < 0.12) return 1;
  if (r < 0.34) return 2;
  if (r < 0.68) return 3;
  if (r < 0.90) return 4;
  return 5;
}

export function getWishlistCount(
  characterId: string,
  wishlistCounts?: Readonly<Record<string, number>>
): number {
  const count = wishlistCounts?.[characterId];
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

export function getCardGrabTimestamp(card: OwnedCard): number {
  return typeof card.grabbedAt === "number" && Number.isFinite(card.grabbedAt)
    ? card.grabbedAt
    : card.droppedAt;
}

export function getAvailableSeries(cards: readonly OwnedCard[]): SeriesOptionCount[] {
  const counts = new Map<string, number>();
  for (const ch of CHARACTERS) {
    if (!counts.has(ch.series)) {
      counts.set(ch.series, 0);
    }
  }
  for (const card of cards) {
    const series = getCharacterById(card.characterId).series;
    counts.set(series, (counts.get(series) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([series, count]) => ({ series, count }))
    .sort((a, b) => a.series.localeCompare(b.series));
}

export function getAvailableTags(cards: readonly OwnedCard[]): TagOptionCount[] {
  const counts = new Map<string, number>();
  for (const card of cards) {
    const t = card.tag?.trim().toLowerCase();
    if (!t) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function getCollectionFilterCounts(cards: readonly OwnedCard[]): CollectionFilterCounts {
  const byStar: Record<StarTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let locked = 0;
  let unlocked = 0;
  let tagged = 0;
  let untagged = 0;
  const tagMap = new Map<string, number>();

  for (const card of cards) {
    byStar[card.stars] += 1;
    if (card.isLocked) {
      locked += 1;
    } else {
      unlocked += 1;
    }
    const normTag = card.tag?.trim().toLowerCase();
    if (normTag) {
      tagged += 1;
      tagMap.set(normTag, (tagMap.get(normTag) ?? 0) + 1);
    } else {
      untagged += 1;
    }
  }

  const tags: TagOptionCount[] = Array.from(tagMap.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  return {
    total: cards.length,
    byStar,
    locked,
    unlocked,
    tagged,
    untagged,
    tags,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function matchesGrabDateRange(
  card: OwnedCard,
  range: GrabDateRangeFilter | undefined,
  now: number
): boolean {
  if (!range || range === "all") return true;
  const grabbedAt = getCardGrabTimestamp(card);
  const ageMs = Math.max(0, now - grabbedAt);
  if (range === "today") return ageMs <= DAY_MS;
  if (range === "7d") return ageMs <= 7 * DAY_MS;
  if (range === "30d") return ageMs <= 30 * DAY_MS;
  return true;
}

export function filterAndSortCards(
  cards: readonly OwnedCard[],
  filter: CollectionFilter,
  sort: SortMode,
  wishlistedIds: readonly string[],
  wishlistCounts?: Readonly<Record<string, number>>,
  advanced?: CollectionAdvancedFilters
): OwnedCard[] {
  const now = advanced?.now ?? Date.now();
  const targetSeries = advanced?.series && advanced.series !== "all" ? advanced.series : null;
  const targetStarTiers =
    advanced?.starTiers && advanced.starTiers.length > 0 ? advanced.starTiers : null;
  const targetStar = advanced?.starTier ?? null;
  const lockStatus = advanced?.lockStatus ?? "all";
  const targetTag =
    advanced?.tag && advanced.tag !== "all" ? advanced.tag.trim().toLowerCase() : null;
  const targetTags =
    advanced?.tags && advanced.tags.length > 0
      ? advanced.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)
      : null;
  const grabDateRange = advanced?.grabDateRange ?? "all";

  const filtered = cards.filter((card) => {
    if (filter === "og" && !isOgCode(card.code)) return false;
    if (filter === "low_print" && card.printNumber > 9) return false;
    if (filter === "mint" && card.stars !== 5) return false;
    if (filter === "natural_mint" && !(card.stars === 5 && card.isNaturalMint)) return false;
    if (filter === "wishlisted" && !wishlistedIds.includes(card.characterId)) return false;
    if (filter === "locked" && !card.isLocked) return false;

    if (targetStarTiers !== null) {
      if (!targetStarTiers.includes(card.stars)) return false;
    } else if (targetStar !== null && card.stars !== targetStar) {
      return false;
    }

    if (lockStatus === "locked" && !card.isLocked) return false;
    if (lockStatus === "unlocked" && card.isLocked) return false;

    if (targetSeries !== null && getCharacterById(card.characterId).series !== targetSeries) {
      return false;
    }

    const cardTag = (card.tag ?? "").trim().toLowerCase();
    if (targetTag === "__untagged__") {
      if (cardTag.length > 0) return false;
    } else if (targetTag === "__tagged__") {
      if (cardTag.length === 0) return false;
      if (targetTags !== null && !targetTags.includes(cardTag)) return false;
    } else if (targetTags !== null) {
      if (!cardTag || !targetTags.includes(cardTag)) return false;
    } else if (targetTag !== null) {
      if (cardTag !== targetTag) return false;
    }

    if (!matchesGrabDateRange(card, grabDateRange, now)) return false;

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (sort) {
      case "print_asc":
        return a.printNumber - b.printNumber || b.stars - a.stars;
      case "print_desc":
        return b.printNumber - a.printNumber || b.stars - a.stars;
      case "stars_desc":
        return (
          b.stars - a.stars ||
          Number(b.isNaturalMint) - Number(a.isNaturalMint) ||
          a.printNumber - b.printNumber
        );
      case "stars_asc":
        return (
          a.stars - b.stars ||
          Number(a.isNaturalMint) - Number(b.isNaturalMint) ||
          a.printNumber - b.printNumber
        );
      case "locked_first":
        return (
          Number(Boolean(b.isLocked)) - Number(Boolean(a.isLocked)) ||
          b.stars - a.stars ||
          a.printNumber - b.printNumber
        );
      case "unlocked_first":
        return (
          Number(Boolean(a.isLocked)) - Number(Boolean(b.isLocked)) ||
          b.stars - a.stars ||
          a.printNumber - b.printNumber
        );
      case "tag_asc": {
        const tagA = (a.tag ?? "").trim().toLowerCase();
        const tagB = (b.tag ?? "").trim().toLowerCase();
        if (Boolean(tagA) !== Boolean(tagB)) return tagA ? -1 : 1;
        return tagA.localeCompare(tagB) || b.stars - a.stars || a.printNumber - b.printNumber;
      }
      case "tag_desc": {
        const tagA = (a.tag ?? "").trim().toLowerCase();
        const tagB = (b.tag ?? "").trim().toLowerCase();
        if (Boolean(tagA) !== Boolean(tagB)) return tagA ? -1 : 1;
        return tagB.localeCompare(tagA) || b.stars - a.stars || a.printNumber - b.printNumber;
      }
      case "series_asc": {
        const chA = getCharacterById(a.characterId);
        const chB = getCharacterById(b.characterId);
        return (
          chA.series.localeCompare(chB.series) ||
          chA.name.localeCompare(chB.name) ||
          a.printNumber - b.printNumber
        );
      }
      case "series_desc": {
        const chA = getCharacterById(a.characterId);
        const chB = getCharacterById(b.characterId);
        return (
          chB.series.localeCompare(chA.series) ||
          chA.name.localeCompare(chB.name) ||
          a.printNumber - b.printNumber
        );
      }
      case "code_asc":
        return a.code.length - b.code.length || a.code.localeCompare(b.code);
      case "wishlist_desc": {
        const wlA = getWishlistCount(a.characterId, wishlistCounts);
        const wlB = getWishlistCount(b.characterId, wishlistCounts);
        return wlB - wlA || a.printNumber - b.printNumber;
      }
      case "oldest":
        return getCardGrabTimestamp(a) - getCardGrabTimestamp(b) || a.printNumber - b.printNumber;
      case "newest":
      default:
        return getCardGrabTimestamp(b) - getCardGrabTimestamp(a) || a.printNumber - b.printNumber;
    }
  });
}

export interface LowStarDuplicateSelection {
  targets: OwnedCard[];
  codes: string[];
  skippedEquippedCount: number;
}

/**
 * Selects all unequipped 1★ and 2★ duplicate cards across a player's collection.
 * Always keeps at least the single best copy of each character (prioritizing equipped,
 * highest star tier, Natural Mint, and lowest print number).
 */
export function selectLowStarDuplicateBurnTargets(
  cards: readonly OwnedCard[]
): LowStarDuplicateSelection {
  const byCharacter = new Map<string, OwnedCard[]>();
  for (const card of cards) {
    if (getCharacterById(card.characterId).limitedEdition) continue;
    const bucket = byCharacter.get(card.characterId);
    if (bucket) {
      bucket.push(card);
    } else {
      byCharacter.set(card.characterId, [card]);
    }
  }

  const targets: OwnedCard[] = [];
  let skippedEquippedCount = 0;

  for (const group of byCharacter.values()) {
    if (group.length <= 1) continue;

    const ranked = [...group].sort((a, b) => {
      if (b.stars !== a.stars) return b.stars - a.stars;
      if (Number(b.isNaturalMint) !== Number(a.isNaturalMint)) {
        return Number(b.isNaturalMint) - Number(a.isNaturalMint);
      }
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      const aEquipped = Number(Boolean(a.frameInstanceId || a.auraInstanceId));
      const bEquipped = Number(Boolean(b.frameInstanceId || b.auraInstanceId));
      if (bEquipped !== aEquipped) return bEquipped - aEquipped;
      return a.droppedAt - b.droppedAt || a.code.localeCompare(b.code);
    });

    // Keep index 0 as the primary copy of this character; evaluate all extras
    for (let i = 1; i < ranked.length; i++) {
      const extra = ranked[i];
      if (extra.stars > 2) continue;
      if (extra.frameInstanceId || extra.auraInstanceId || extra.isLocked || extra.isListedOnMarket) {
        skippedEquippedCount += 1;
        continue;
      }
      targets.push(extra);
    }
  }

  return {
    targets,
    codes: targets.map((c) => c.code),
    skippedEquippedCount,
  };
}

export interface SafeDuplicateBurnSelection {
  targets: OwnedCard[];
  codes: string[];
  protectedCounts: {
    bestCopies: number;
    locked: number;
    lowPrint: number;
    fiveStar: number;
    wishlisted: number;
    cosmetics: number;
    marketOrEscrow: number;
    limited: number;
  };
}

/**
 * Smart Safe Multi-Burn Dupes selector (`kmb dupes`):
 * Automatically protects:
 *  - Player's best copy of every character (highest stars -> Natural Mint -> lowest print)
 *  - Locked cards
 *  - Low Prints (#1–#25) & OG 3-char codes
 *  - 5★ cards
 *  - Wishlisted characters
 *  - Framed, Morphed, or Aura/Glow'd cards
 *  - Listed / escrowed / limited edition cards
 */
export function selectSafeDuplicateBurnTargets(
  cards: readonly OwnedCard[],
  options: {
    wishlistedCharacterIds?: ReadonlySet<string>;
    escrowedCardCodes?: ReadonlySet<string>;
    maxLowPrintProtect?: number;
    maxStarToBurn?: StarTier;
  } = {}
): SafeDuplicateBurnSelection {
  const wishlisted = options.wishlistedCharacterIds ?? new Set<string>();
  const escrowed = options.escrowedCardCodes ?? new Set<string>();
  const maxLowPrint = options.maxLowPrintProtect ?? 25;
  const maxStarToBurn = options.maxStarToBurn ?? 4;

  const protectedCounts = {
    bestCopies: 0,
    locked: 0,
    lowPrint: 0,
    fiveStar: 0,
    wishlisted: 0,
    cosmetics: 0,
    marketOrEscrow: 0,
    limited: 0,
  };

  const byCharacter = new Map<string, OwnedCard[]>();
  for (const card of cards) {
    if (getCharacterById(card.characterId).limitedEdition) {
      protectedCounts.limited += 1;
      continue;
    }
    const bucket = byCharacter.get(card.characterId);
    if (bucket) bucket.push(card);
    else byCharacter.set(card.characterId, [card]);
  }

  const targets: OwnedCard[] = [];

  for (const group of byCharacter.values()) {
    if (group.length <= 1) continue;

    const ranked = [...group].sort((a, b) => {
      if (b.stars !== a.stars) return b.stars - a.stars;
      if (Number(b.isNaturalMint) !== Number(a.isNaturalMint)) {
        return Number(b.isNaturalMint) - Number(a.isNaturalMint);
      }
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      const aCosm = Number(
        Boolean(
          a.frameInstanceId ||
            a.auraInstanceId ||
            (a.cosmetics.morph && a.cosmetics.morph !== "default_silver")
        )
      );
      const bCosm = Number(
        Boolean(
          b.frameInstanceId ||
            b.auraInstanceId ||
            (b.cosmetics.morph && b.cosmetics.morph !== "default_silver")
        )
      );
      if (bCosm !== aCosm) return bCosm - aCosm;
      return a.droppedAt - b.droppedAt || a.code.localeCompare(b.code);
    });

    // Always protect index 0 (best copy of this character)
    protectedCounts.bestCopies += 1;

    for (let i = 1; i < ranked.length; i++) {
      const extra = ranked[i];
      if (extra.isLocked) {
        protectedCounts.locked += 1;
        continue;
      }
      if (extra.isListedOnMarket || escrowed.has(extra.code.toLowerCase())) {
        protectedCounts.marketOrEscrow += 1;
        continue;
      }
      if (extra.stars >= 5 || extra.stars > maxStarToBurn) {
        protectedCounts.fiveStar += 1;
        continue;
      }
      if (extra.printNumber <= maxLowPrint || isOgCode(extra.code)) {
        protectedCounts.lowPrint += 1;
        continue;
      }
      if (wishlisted.has(extra.characterId)) {
        protectedCounts.wishlisted += 1;
        continue;
      }
      const hasMorph = Boolean(extra.cosmetics.morph && extra.cosmetics.morph !== "default_silver");
      if (extra.frameInstanceId || extra.auraInstanceId || hasMorph) {
        protectedCounts.cosmetics += 1;
        continue;
      }
      targets.push(extra);
    }
  }

  return {
    targets,
    codes: targets.map((c) => c.code),
    protectedCounts,
  };
}

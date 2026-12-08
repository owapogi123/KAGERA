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
export type SortMode = "newest" | "print_asc" | "stars_desc" | "code_asc" | "wishlist_desc";
export type CollectionFilter = "all" | "og" | "low_print" | "mint" | "natural_mint" | "wishlisted";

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
}

export interface ActiveDropSlot {
  slotIndex: number;
  card: OwnedCard;
  claimed: boolean;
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

export function filterAndSortCards(
  cards: readonly OwnedCard[],
  filter: CollectionFilter,
  sort: SortMode,
  wishlistedIds: readonly string[],
  wishlistCounts?: Readonly<Record<string, number>>
): OwnedCard[] {
  const filtered = cards.filter((card) => {
    if (filter === "og") return isOgCode(card.code);
    if (filter === "low_print") return card.printNumber <= 9;
    if (filter === "mint") return card.stars === 5;
    if (filter === "natural_mint") return card.stars === 5 && card.isNaturalMint;
    if (filter === "wishlisted") return wishlistedIds.includes(card.characterId);
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (sort) {
      case "print_asc":
        return a.printNumber - b.printNumber || b.stars - a.stars;
      case "stars_desc":
        return (
          b.stars - a.stars ||
          Number(b.isNaturalMint) - Number(a.isNaturalMint) ||
          a.printNumber - b.printNumber
        );
      case "code_asc":
        return a.code.length - b.code.length || a.code.localeCompare(b.code);
      case "wishlist_desc": {
        const wlA = getWishlistCount(a.characterId, wishlistCounts);
        const wlB = getWishlistCount(b.characterId, wishlistCounts);
        return wlB - wlA || a.printNumber - b.printNumber;
      }
      case "newest":
      default:
        return b.droppedAt - a.droppedAt;
    }
  });
}

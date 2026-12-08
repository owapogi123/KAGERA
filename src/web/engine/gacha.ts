import { CHARACTERS, type CharacterDef, getCharacterById } from "../data/characters";
import type { AuraId, FrameId, MorphId } from "../data/cosmetics";
import { OG_CODE_THRESHOLD, generateUniqueCardCode, isOgCode } from "./codes";
import { DEFAULT_PIXELIZER, type PixelizerConfig } from "./pixelizer";

export type StarTier = 1 | 2 | 3 | 4 | 5;
export type PrintTier = "gold" | "silver" | "standard";
export type SortMode = "newest" | "print_asc" | "stars_desc" | "code_asc" | "wishlist_desc";
export type CollectionFilter = "all" | "og" | "low_print" | "mint" | "wishlisted";

export interface CardCosmetics {
  frame: FrameId;
  morph: MorphId;
  aura: AuraId;
  pixelizer?: PixelizerConfig;
}

export interface OwnedCard {
  code: string;
  characterId: string;
  printNumber: number;
  stars: StarTier;
  droppedAt: number;
  cosmetics: CardCosmetics;
  customPortraitUrl?: string;
}

export interface ActiveDropSlot {
  slotIndex: number;
  card: OwnedCard;
  claimed: boolean;
}

export interface GachaState {
  gems: number;
  totalDropsIssued: number;
  printCounters: Record<string, number>;
  cards: OwnedCard[];
  wishlistedCharacterIds: string[];
  activeDrop: ActiveDropSlot[] | null;
}

export const SINGLE_PULL_COST = 50;
export const TRIPLE_DROP_COST = 100;
export const CLAIM_GEMS_AMOUNT = 500;
export const DEFAULT_COSMETICS: CardCosmetics = {
  frame: "common_silver",
  morph: "default_silver",
  aura: "none",
  pixelizer: { ...DEFAULT_PIXELIZER },
};

export function getPrintTier(printNumber: number): PrintTier {
  if (printNumber <= 9) return "gold";
  if (printNumber <= 99) return "silver";
  return "standard";
}

export function getStarLabel(stars: StarTier): string {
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
  character: CharacterDef,
  wishlistedIds: readonly string[]
): number {
  return character.baseWishlists + (wishlistedIds.includes(character.id) ? 1 : 0);
}

export function createInitialState(): GachaState {
  const starterCounters: Record<string, number> = {};
  for (const ch of CHARACTERS) {
    starterCounters[ch.id] = 0;
  }
  starterCounters.gojo = 1;
  starterCounters.frieren = 2;
  starterCounters.levi = 12;

  const now = Date.now();
  const starterCards: OwnedCard[] = [
    {
      code: "k7m",
      characterId: "gojo",
      printNumber: 1,
      stars: 5,
      droppedAt: now - 120_000,
      cosmetics: {
        frame: "pixel_shrine",
        morph: "cyber_neon",
        aura: "holographic_glint",
      },
    },
    {
      code: "f4r",
      characterId: "frieren",
      printNumber: 2,
      stars: 4,
      droppedAt: now - 60_000,
      cosmetics: {
        frame: "retro_rpg",
        morph: "void_gold",
        aura: "none",
      },
    },
    {
      code: "v9x",
      characterId: "levi",
      printNumber: 12,
      stars: 3,
      droppedAt: now - 30_000,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
  ];

  return {
    gems: 600,
    totalDropsIssued: starterCards.length,
    printCounters: starterCounters,
    cards: starterCards,
    wishlistedCharacterIds: ["gojo", "frieren"],
    activeDrop: null,
  };
}

function getAllUsedCodes(state: GachaState): Set<string> {
  const used = new Set<string>();
  for (const card of state.cards) {
    used.add(card.code);
  }
  if (state.activeDrop) {
    for (const slot of state.activeDrop) {
      used.add(slot.card.code);
    }
  }
  return used;
}

function pickDistinctCharacters(count: number, randomFn: () => number): CharacterDef[] {
  const pool = [...CHARACTERS];
  const picked: CharacterDef[] = [];
  while (picked.length < count && pool.length > 0) {
    const idx = Math.floor(randomFn() * pool.length);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

export function performSinglePull(
  state: GachaState,
  randomFn: () => number = Math.random,
  now: number = Date.now()
): { state: GachaState; pulledCard: OwnedCard } | { error: string } {
  if (state.gems < SINGLE_PULL_COST) {
    return { error: "Not enough gems. Click Claim 500 Gems to continue testing." };
  }

  const usedCodes = getAllUsedCodes(state);
  const [character] = pickDistinctCharacters(1, randomFn);
  const nextPrint = (state.printCounters[character.id] ?? 0) + 1;
  const code = generateUniqueCardCode(usedCodes, state.totalDropsIssued, randomFn, OG_CODE_THRESHOLD);

  const pulledCard: OwnedCard = {
    code,
    characterId: character.id,
    printNumber: nextPrint,
    stars: rollStarQuality(randomFn),
    droppedAt: now,
    cosmetics: { ...DEFAULT_COSMETICS },
  };

  return {
    pulledCard,
    state: {
      ...state,
      gems: state.gems - SINGLE_PULL_COST,
      totalDropsIssued: state.totalDropsIssued + 1,
      printCounters: {
        ...state.printCounters,
        [character.id]: nextPrint,
      },
      cards: [pulledCard, ...state.cards],
      activeDrop: [{ slotIndex: 0, card: pulledCard, claimed: true }],
    },
  };
}

export function performThreeCardDrop(
  state: GachaState,
  randomFn: () => number = Math.random,
  now: number = Date.now()
): { state: GachaState; drop: ActiveDropSlot[] } | { error: string } {
  if (state.gems < TRIPLE_DROP_COST) {
    return { error: "Not enough gems. Click Claim 500 Gems to continue testing." };
  }

  const usedCodes = getAllUsedCodes(state);
  const picked = pickDistinctCharacters(3, randomFn);
  const nextCounters = { ...state.printCounters };
  let dropCount = state.totalDropsIssued;

  const drop: ActiveDropSlot[] = picked.map((character, idx) => {
    const nextPrint = (nextCounters[character.id] ?? 0) + 1;
    nextCounters[character.id] = nextPrint;
    const code = generateUniqueCardCode(usedCodes, dropCount, randomFn, OG_CODE_THRESHOLD);
    usedCodes.add(code);
    dropCount += 1;

    return {
      slotIndex: idx,
      claimed: false,
      card: {
        code,
        characterId: character.id,
        printNumber: nextPrint,
        stars: rollStarQuality(randomFn),
        droppedAt: now + idx,
        cosmetics: { ...DEFAULT_COSMETICS },
      },
    };
  });

  return {
    drop,
    state: {
      ...state,
      gems: state.gems - TRIPLE_DROP_COST,
      totalDropsIssued: dropCount,
      printCounters: nextCounters,
      activeDrop: drop,
    },
  };
}

export function claimDropSlot(state: GachaState, slotIndex: number): GachaState {
  if (!state.activeDrop) return state;
  const target = state.activeDrop.find((s) => s.slotIndex === slotIndex);
  if (!target || target.claimed) return state;

  const updatedDrop = state.activeDrop.map((slot) =>
    slot.slotIndex === slotIndex ? { ...slot, claimed: true } : slot
  );

  return {
    ...state,
    cards: [target.card, ...state.cards],
    activeDrop: updatedDrop,
  };
}

export function updateCardCosmetics(
  state: GachaState,
  cardCode: string,
  patch: Partial<CardCosmetics>
): GachaState {
  const updateCard = (card: OwnedCard): OwnedCard =>
    card.code === cardCode
      ? {
          ...card,
          cosmetics: {
            ...card.cosmetics,
            ...patch,
            pixelizer: patch.pixelizer
              ? { ...(card.cosmetics.pixelizer ?? DEFAULT_PIXELIZER), ...patch.pixelizer }
              : card.cosmetics.pixelizer ?? { ...DEFAULT_PIXELIZER },
          },
        }
      : card;

  return {
    ...state,
    cards: state.cards.map(updateCard),
    activeDrop: state.activeDrop
      ? state.activeDrop.map((slot) => ({ ...slot, card: updateCard(slot.card) }))
      : null,
  };
}

export function updateCardPortrait(
  state: GachaState,
  cardCode: string,
  customPortraitUrl: string | undefined
): GachaState {
  const updateCard = (card: OwnedCard): OwnedCard =>
    card.code === cardCode ? { ...card, customPortraitUrl } : card;

  return {
    ...state,
    cards: state.cards.map(updateCard),
    activeDrop: state.activeDrop
      ? state.activeDrop.map((slot) => ({ ...slot, card: updateCard(slot.card) }))
      : null,
  };
}

export function toggleCharacterWishlist(state: GachaState, characterId: string): GachaState {
  const exists = state.wishlistedCharacterIds.includes(characterId);
  return {
    ...state,
    wishlistedCharacterIds: exists
      ? state.wishlistedCharacterIds.filter((id) => id !== characterId)
      : [...state.wishlistedCharacterIds, characterId],
  };
}

export function boostPrintCounters(state: GachaState, delta: number): GachaState {
  const next: Record<string, number> = { ...state.printCounters };
  for (const ch of CHARACTERS) {
    next[ch.id] = (next[ch.id] ?? 0) + delta;
  }
  return {
    ...state,
    printCounters: next,
  };
}

export function filterAndSortCards(
  cards: readonly OwnedCard[],
  filter: CollectionFilter,
  sort: SortMode,
  wishlistedIds: readonly string[]
): OwnedCard[] {
  const filtered = cards.filter((card) => {
    if (filter === "og") return isOgCode(card.code);
    if (filter === "low_print") return card.printNumber <= 9;
    if (filter === "mint") return card.stars === 5;
    if (filter === "wishlisted") return wishlistedIds.includes(card.characterId);
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (sort) {
      case "print_asc":
        return a.printNumber - b.printNumber || b.stars - a.stars;
      case "stars_desc":
        return b.stars - a.stars || a.printNumber - b.printNumber;
      case "code_asc":
        return a.code.length - b.code.length || a.code.localeCompare(b.code);
      case "wishlist_desc": {
        const wlA = getWishlistCount(getCharacterById(a.characterId), wishlistedIds);
        const wlB = getWishlistCount(getCharacterById(b.characterId), wishlistedIds);
        return wlB - wlA || a.printNumber - b.printNumber;
      }
      case "newest":
      default:
        return b.droppedAt - a.droppedAt;
    }
  });
}

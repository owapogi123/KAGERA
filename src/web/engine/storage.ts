import { DEFAULT_PIXELIZER } from "./pixelizer";
import { type GachaState, type OwnedCard, createInitialState } from "./gacha";

const STORAGE_KEY = "kagera_pixel_gacha_v1";

function normalizeCard(card: OwnedCard): OwnedCard {
  return {
    ...card,
    cosmetics: {
      ...card.cosmetics,
      pixelizer: card.cosmetics?.pixelizer
        ? { ...DEFAULT_PIXELIZER, ...card.cosmetics.pixelizer }
        : { ...DEFAULT_PIXELIZER },
    },
  };
}

export function loadGachaState(): GachaState {
  if (typeof window === "undefined") return createInitialState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<GachaState>;
    if (
      typeof parsed.gems !== "number" ||
      typeof parsed.totalDropsIssued !== "number" ||
      !Array.isArray(parsed.cards) ||
      typeof parsed.printCounters !== "object" ||
      parsed.printCounters === null
    ) {
      return createInitialState();
    }
    return {
      gems: parsed.gems,
      totalDropsIssued: parsed.totalDropsIssued,
      printCounters: parsed.printCounters,
      cards: parsed.cards.map(normalizeCard),
      wishlistedCharacterIds: Array.isArray(parsed.wishlistedCharacterIds)
        ? parsed.wishlistedCharacterIds
        : [],
      activeDrop: Array.isArray(parsed.activeDrop)
        ? parsed.activeDrop.map((slot) => ({ ...slot, card: normalizeCard(slot.card) }))
        : null,
    };
  } catch {
    return createInitialState();
  }
}

export function saveGachaState(state: GachaState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearGachaState(): GachaState {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return createInitialState();
}

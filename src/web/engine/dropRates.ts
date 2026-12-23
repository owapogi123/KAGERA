export type PopularityTier =
  | "ultra_popular"
  | "popular"
  | "moderate"
  | "unpopular"
  | "very_unpopular";

export type MediaOrigin =
  | "anime"
  | "manga"
  | "manhwa"
  | "manhua"
  | "comics"
  | "ghibli";

export interface PopularityTierSpec {
  id: PopularityTier;
  label: string;
  shortLabel: string;
  /** Exact system-enforced single-slot drop share (sum across all 5 tiers = 1.00) */
  slotRate: number;
  accentHex: string;
  description: string;
}

/**
 * System-governed 5-tier popularity drop schedule.
 * Ordered Ultra Popular -> Very Unpopular so deterministic roll 0.0 selects flagship chase icons.
 */
export const POPULARITY_TIERS: readonly PopularityTierSpec[] = [
  {
    id: "ultra_popular",
    label: "Ultra Popular",
    shortLabel: "CHASE ICON",
    slotRate: 0.05, // 5% per slot (~14.3% per 3-card drop)
    accentHex: "#F5C84C",
    description: "Legendary icons across Anime, Manga, Manhwa, Ghibli & Comics",
  },
  {
    id: "popular",
    label: "Popular",
    shortLabel: "POPULAR",
    slotRate: 0.11, // 11% per slot
    accentHex: "#E879F9",
    description: "Mainstream fan-favorites & signature series leads",
  },
  {
    id: "moderate",
    label: "Moderate",
    shortLabel: "MODERATE",
    slotRate: 0.20, // 20% per slot
    accentHex: "#60A5FA",
    description: "Recognized supporting cast & cult classics",
  },
  {
    id: "unpopular",
    label: "Unpopular",
    shortLabel: "UNPOPULAR",
    slotRate: 0.28, // 28% per slot
    accentHex: "#9CA3AF",
    description: "Niche titles, indie comics & deep-roster characters",
  },
  {
    id: "very_unpopular",
    label: "Very Unpopular",
    shortLabel: "OBSCURE",
    slotRate: 0.36, // 36% per slot
    accentHex: "#78716C",
    description: "Ultra-obscure hidden gems & deep-cut archive pulls",
  },
] as const;

export const POPULARITY_TIER_MAP: Readonly<Record<PopularityTier, PopularityTierSpec>> =
  Object.fromEntries(POPULARITY_TIERS.map((t) => [t.id, t])) as Record<
    PopularityTier,
    PopularityTierSpec
  >;

export const MEDIA_ORIGIN_LABELS: Readonly<Record<MediaOrigin, string>> = {
  anime: "Anime",
  manga: "Manga",
  manhwa: "Manhwa",
  manhua: "Manhua",
  comics: "Comics",
  ghibli: "Studio Ghibli",
};

export interface PopularityWeightedCandidate {
  id: string;
  popularityTier?: PopularityTier;
  /** Optional future UTC timestamp (ms); unreleased cards stay out of live drops until releaseAt */
  releaseAt?: number;
}

export const WISHLIST_CHARM_WEIGHT_MULTIPLIER = 3.5;
export const WEEKEND_WISHLIST_WEIGHT_MULTIPLIER = 2.0;
export const WEEKEND_CHARM_STACKED_MULTIPLIER = 5.0;

/**
 * Per-character scarcity multipliers inside their popularity tier.
 * Lower values make flagship chase grails dramatically harder to pull (e.g. hunting Gojo #1!).
 */
export const CHARACTER_SCARCITY_MULTIPLIERS: Readonly<Record<string, number>> = {
  gojo: 0.2, // 5x rarer than normal Ultra Popular cards (~0.0074%/slot -> ~1 in 4,500 drops!)
};

export function getCharacterBaseWeight(characterId: string): number {
  return CHARACTER_SCARCITY_MULTIPLIERS[characterId] ?? 1;
}

export function getPopularityTierSpec(tier: PopularityTier | undefined): PopularityTierSpec {
  return POPULARITY_TIER_MAP[tier ?? "moderate"] ?? POPULARITY_TIER_MAP.moderate;
}

/**
 * Computes the exact live per-slot system drop probability (0..1) for a specific character
 * under the 5-tier Popularity Drop Rate System (not default equal weight!).
 */
export function computeCharacterSystemDropRate(
  target: PopularityWeightedCandidate,
  roster: readonly PopularityWeightedCandidate[]
): {
  tierSpec: PopularityTierSpec;
  tierPoolCount: number;
  perSlotRate: number;
  perThreeCardDropRate: number;
} {
  const tierId: PopularityTier = target.popularityTier ?? "moderate";
  const tierSpec = POPULARITY_TIER_MAP[tierId];
  let tierPoolCount = 0;
  let tierWeightSum = 0;
  let activeTierRateSum = 0;
  const presentTiers = new Set<PopularityTier>();

  for (const ch of roster) {
    const t = ch.popularityTier ?? "moderate";
    presentTiers.add(t);
    if (t === tierId) {
      tierPoolCount += 1;
      tierWeightSum += getCharacterBaseWeight(ch.id);
    }
  }
  for (const spec of POPULARITY_TIERS) {
    if (presentTiers.has(spec.id)) activeTierRateSum += spec.slotRate;
  }

  const effectiveTierRate =
    activeTierRateSum > 0 ? tierSpec.slotRate / activeTierRateSum : 0;
  const targetWeight = getCharacterBaseWeight(target.id);
  const perSlotRate = tierWeightSum > 0 ? effectiveTierRate * (targetWeight / tierWeightSum) : 0;
  const perThreeCardDropRate = 1 - Math.pow(1 - perSlotRate, 3);

  return {
    tierSpec,
    tierPoolCount,
    perSlotRate,
    perThreeCardDropRate,
  };
}

/**
 * Hierarchical System Drop Rate Sampler:
 * 1) If an active Event Banner triggers on this slot (`randomFn() < bannerFeaturedRate`),
 *    picks from the remaining featured banner pool (respecting Wishlist Charm).
 * 2) Otherwise, follows the 5-tier Popularity Drop Rate System:
 *    - Stage 1 selects a popularity tier according to exact system probabilities
 *      (Ultra Popular 5% · Popular 11% · Moderate 20% · Unpopular 28% · Very Unpopular 36%),
 *      smoothly boosted when Wishlist Charm hits wishlisted characters in that tier.
 *    - Stage 2 picks a character inside the chosen tier (with 3.5x weight for active Wishlist Charm).
 */
export function pickSystemWeightedDistinctCharacters<T extends PopularityWeightedCandidate>(
  roster: readonly T[],
  count: number,
  wishlistedIds: readonly string[],
  charmActive: boolean,
  randomFn: () => number,
  bannerFeaturedIds: readonly string[] = [],
  bannerFeaturedRate: number = 0,
  wishlistMultiplierOverride?: number,
  now: number = Date.now()
): T[] {
  const pool = roster.filter((ch) => !ch.releaseAt || ch.releaseAt <= now);
  const wishlistSet = new Set(wishlistedIds);
  const featuredSet = new Set(bannerFeaturedIds);
  const picked: T[] = [];
  const effectiveWishlistMult =
    typeof wishlistMultiplierOverride === "number" && Number.isFinite(wishlistMultiplierOverride)
      ? Math.max(1, wishlistMultiplierOverride)
      : charmActive
        ? WISHLIST_CHARM_WEIGHT_MULTIPLIER
        : 1;
  const hasWishlistBoost = effectiveWishlistMult > 1 && wishlistSet.size > 0;

  const pickOneFromList = (candidates: readonly T[]): T => {
    const weights = candidates.map((ch) => {
      const base = getCharacterBaseWeight(ch.id);
      return hasWishlistBoost && wishlistSet.has(ch.id)
        ? base * effectiveWishlistMult
        : base;
    });
    const totalW = weights.reduce((s, w) => s + w, 0);
    let roll = randomFn() * totalW;
    for (let i = 0; i < candidates.length; i += 1) {
      roll -= weights[i];
      if (roll <= 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  };

  while (picked.length < count && pool.length > 0) {
    let chosen: T | null = null;

    // 1. Optional Event Banner Featured Rate-Up Gate
    if (featuredSet.size > 0 && bannerFeaturedRate > 0) {
      const featuredRemaining = pool.filter((ch) => featuredSet.has(ch.id));
      if (featuredRemaining.length > 0 && randomFn() < bannerFeaturedRate) {
        chosen = pickOneFromList(featuredRemaining);
      }
    }

    // 2. System 5-Tier Popularity Drop Rate Engine
    if (!chosen) {
      const buckets: Array<{ spec: PopularityTierSpec; items: T[]; tierWeight: number }> = [];
      for (const spec of POPULARITY_TIERS) {
        const items = pool.filter((ch) => (ch.popularityTier ?? "moderate") === spec.id);
        if (items.length === 0) continue;

        // Preserve exact system tier rate; when Wishlist Charm or Weekend 2x Boost is active,
        // scale tier weight proportionally so chasing wishlisted characters genuinely helps!
        let charmBoostRatio = 1;
        if (hasWishlistBoost) {
          let baseSum = 0;
          let boostedSum = 0;
          for (const ch of items) {
            const base = getCharacterBaseWeight(ch.id);
            baseSum += base;
            boostedSum += wishlistSet.has(ch.id)
              ? base * effectiveWishlistMult
              : base;
          }
          if (baseSum > 0 && boostedSum > baseSum) {
            charmBoostRatio = boostedSum / baseSum;
          }
        }
        buckets.push({
          spec,
          items,
          tierWeight: spec.slotRate * charmBoostRatio,
        });
      }

      const totalTierW = buckets.reduce((sum, b) => sum + b.tierWeight, 0);
      let tierRoll = randomFn() * totalTierW;
      let chosenBucket = buckets[buckets.length - 1];
      for (const b of buckets) {
        tierRoll -= b.tierWeight;
        if (tierRoll <= 0) {
          chosenBucket = b;
          break;
        }
      }
      chosen = pickOneFromList(chosenBucket.items);
    }

    picked.push(chosen);
    const poolIdx = pool.findIndex((c) => c.id === chosen!.id);
    if (poolIdx >= 0) pool.splice(poolIdx, 1);
  }

  return picked;
}

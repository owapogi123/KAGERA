import type { OwnedCard, StarTier } from "./gacha";

export interface StarBucket {
  stars: StarTier;
  label: string;
  tierName: string;
  count: number;
  naturalMintCount: number;
  percentage: number;
  accentHex: string;
}

export interface StarDistributionSummary {
  buckets: StarBucket[];
  totalCards: number;
  averageStars: number;
  maxCount: number;
  dominantStar: StarTier | null;
}

const STAR_TIER_META: readonly {
  stars: StarTier;
  label: string;
  tierName: string;
  accentHex: string;
}[] = [
  { stars: 1, label: "1★", tierName: "Worn", accentHex: "#9BA3B5" },
  { stars: 2, label: "2★", tierName: "Weathered", accentHex: "#B5C3DA" },
  { stars: 3, label: "3★", tierName: "Clean", accentHex: "#8ED4B8" },
  { stars: 4, label: "4★", tierName: "Near Mint", accentHex: "#D2B5F5" },
  { stars: 5, label: "5★", tierName: "Mint", accentHex: "#F5D378" },
];

export function computeStarDistribution(
  cards: readonly OwnedCard[]
): StarDistributionSummary {
  const counts: Record<StarTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let naturalMintCount = 0;
  let starSum = 0;

  for (const card of cards) {
    counts[card.stars] += 1;
    starSum += card.stars;
    if (card.stars === 5 && card.isNaturalMint) {
      naturalMintCount += 1;
    }
  }

  const totalCards = cards.length;
  const buckets: StarBucket[] = STAR_TIER_META.map((meta) => {
    const count = counts[meta.stars];
    const percentage =
      totalCards > 0 ? Math.round((count / totalCards) * 1000) / 10 : 0;
    return {
      stars: meta.stars,
      label: meta.label,
      tierName: meta.tierName,
      count,
      naturalMintCount: meta.stars === 5 ? naturalMintCount : 0,
      percentage,
      accentHex: meta.accentHex,
    };
  });

  let maxCount = 0;
  let dominantStar: StarTier | null = null;
  for (const bucket of buckets) {
    if (bucket.count > maxCount) {
      maxCount = bucket.count;
      dominantStar = bucket.stars;
    }
  }

  const averageStars =
    totalCards > 0 ? Math.round((starSum / totalCards) * 100) / 100 : 0;

  return {
    buckets,
    totalCards,
    averageStars,
    maxCount,
    dominantStar,
  };
}

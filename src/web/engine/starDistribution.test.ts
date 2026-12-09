import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_COSMETICS, type OwnedCard, type StarTier } from "./gacha";
import { computeStarDistribution } from "./starDistribution";

function makeCard(code: string, stars: StarTier, isNaturalMint = false): OwnedCard {
  return {
    code,
    characterId: "gojo",
    printNumber: 12,
    stars,
    isNaturalMint,
    droppedAt: 1_700_000_000_000,
    frameInstanceId: null,
    auraInstanceId: null,
    cosmetics: { ...DEFAULT_COSMETICS },
  };
}

test("computeStarDistribution handles empty collection cleanly with all 5 star tiers at zero", () => {
  const summary = computeStarDistribution([]);
  assert.equal(summary.totalCards, 0);
  assert.equal(summary.averageStars, 0);
  assert.equal(summary.maxCount, 0);
  assert.equal(summary.dominantStar, null);
  assert.equal(summary.buckets.length, 5);
  assert.deepEqual(
    summary.buckets.map((b) => b.count),
    [0, 0, 0, 0, 0]
  );
});

test("computeStarDistribution accurately aggregates counts, percentages, Natural Mint count, and average stars", () => {
  const cards: OwnedCard[] = [
    makeCard("aaa", 1),
    makeCard("bbb", 3),
    makeCard("ccc", 3),
    makeCard("ddd", 4),
    makeCard("eee", 5, true),
    makeCard("fff", 5, false),
  ];

  const summary = computeStarDistribution(cards);
  assert.equal(summary.totalCards, 6);
  assert.equal(summary.averageStars, 3.5);
  assert.equal(summary.maxCount, 2);
  assert.equal(summary.dominantStar, 3);

  assert.deepEqual(
    summary.buckets.map((b) => ({
      stars: b.stars,
      count: b.count,
      naturalMintCount: b.naturalMintCount,
      percentage: b.percentage,
    })),
    [
      { stars: 1, count: 1, naturalMintCount: 0, percentage: 16.7 },
      { stars: 2, count: 0, naturalMintCount: 0, percentage: 0 },
      { stars: 3, count: 2, naturalMintCount: 0, percentage: 33.3 },
      { stars: 4, count: 1, naturalMintCount: 0, percentage: 16.7 },
      { stars: 5, count: 2, naturalMintCount: 1, percentage: 33.3 },
    ]
  );
});

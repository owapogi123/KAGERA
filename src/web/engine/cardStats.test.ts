import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCardStats,
  formatGrabSpeedText,
  getGrabSpeedTier,
  gradeForEffort,
  gradeForScore100,
} from "./cardStats";
import { DEFAULT_COSMETICS, type OwnedCard, type StarTier } from "./gacha";

function makeCard(overrides: Partial<OwnedCard> = {}): OwnedCard {
  const droppedAt = overrides.droppedAt ?? 1_700_000_000_000;
  return {
    code: "k7m",
    characterId: "gojo",
    printNumber: 150,
    stars: 3,
    isNaturalMint: false,
    droppedAt,
    grabbedAt: droppedAt + 5_000,
    frameInstanceId: null,
    auraInstanceId: null,
    cosmetics: { ...DEFAULT_COSMETICS },
    ...overrides,
  };
}

test("grab speed tiers reward faster grabs monotonically across all brackets", () => {
  const s = getGrabSpeedTier(0);
  const sEdge = getGrabSpeedTier(1_500);
  const a = getGrabSpeedTier(2_400);
  const b = getGrabSpeedTier(6_000);
  const c = getGrabSpeedTier(12_000);
  const d = getGrabSpeedTier(25_000);

  assert.equal(s.grade, "S");
  assert.equal(sEdge.grade, "S");
  assert.equal(a.grade, "A");
  assert.equal(b.grade, "B");
  assert.equal(c.grade, "C");
  assert.equal(d.grade, "D");

  assert.ok(s.multiplier > a.multiplier);
  assert.ok(a.multiplier > b.multiplier);
  assert.ok(b.multiplier > c.multiplier);
  assert.ok(c.multiplier > d.multiplier);

  assert.equal(formatGrabSpeedText(0), "Instant");
  assert.equal(formatGrabSpeedText(1_250), "1.3s");
  assert.equal(formatGrabSpeedText(65_000), "1m 5s");
});

test("star quality strictly scales Toughness, Style, and Effort with Natural Mint highest", () => {
  const tiers: { stars: StarTier; isNaturalMint: boolean }[] = [
    { stars: 1, isNaturalMint: false },
    { stars: 2, isNaturalMint: false },
    { stars: 3, isNaturalMint: false },
    { stars: 4, isNaturalMint: false },
    { stars: 5, isNaturalMint: false },
    { stars: 5, isNaturalMint: true },
  ];

  const results = tiers.map((t) =>
    computeCardStats(
      makeCard({
        stars: t.stars,
        isNaturalMint: t.isNaturalMint,
        grabbedAt: 1_700_000_002_500, // 2.5s Swift grab
      })
    )
  );

  for (let i = 1; i < results.length; i++) {
    assert.ok(
      results[i].toughness > results[i - 1].toughness,
      `tier ${i} toughness should exceed tier ${i - 1}`
    );
    assert.ok(
      results[i].effort > results[i - 1].effort,
      `tier ${i} effort should exceed tier ${i - 1}`
    );
    assert.ok(
      results[i].style > results[i - 1].style,
      `tier ${i} style should exceed tier ${i - 1}`
    );
  }

  // 5★ Natural Mint has tough S+ Toughness and elite Effort
  const naturalMint = results[results.length - 1];
  assert.equal(naturalMint.toughnessGrade, "S+");
  assert.ok(naturalMint.toughness >= 96);
  assert.ok(naturalMint.effort >= 165);

  // 1★ Worn stays cleanly balanced at entry-level stats
  const worn = results[0];
  assert.equal(worn.toughness, 20);
  assert.equal(worn.overallGrade, "D");
});

test("faster grabs increase Quickness and Effort without letting 1-star beat 5-star Mint", () => {
  const fast1Star = computeCardStats(
    makeCard({
      stars: 1,
      printNumber: 1,
      grabbedAt: 1_700_000_000_500, // 0.5s Lightning
    })
  );
  const slow5StarMint = computeCardStats(
    makeCard({
      stars: 5,
      isNaturalMint: true,
      printNumber: 500,
      grabbedAt: 1_700_000_030_000, // 30s Late
    })
  );
  const fast5StarMint = computeCardStats(
    makeCard({
      stars: 5,
      isNaturalMint: true,
      printNumber: 1,
      grabbedAt: 1_700_000_000_800, // 0.8s Lightning
    })
  );

  // Fast 1★ has great Quickness, but 5★ Natural Mint dominates Toughness & Effort
  assert.ok(fast1Star.quickness > slow5StarMint.quickness);
  assert.ok(slow5StarMint.toughness > fast1Star.toughness * 3);
  assert.ok(slow5StarMint.effort > fast1Star.effort * 3);

  // Fast Low-Print 5★ Natural Mint reaches S+ ceiling
  assert.equal(fast5StarMint.overallGrade, "S+");
  assert.equal(fast5StarMint.toughness, 100);
  assert.equal(fast5StarMint.quickness, 100);
  assert.equal(gradeForScore100(100), "S+");
  assert.equal(gradeForEffort(fast5StarMint.effort), "S+");
});

test("cosmetics provide a modest Style and Effort polish bonus", () => {
  const plain = computeCardStats(makeCard({ stars: 4, printNumber: 50 }));
  const dressed = computeCardStats(
    makeCard({
      stars: 4,
      printNumber: 50,
      cosmetics: {
        frame: "pixel_shrine",
        morph: "void_gold",
        aura: "holographic_glint",
      },
    })
  );

  assert.equal(dressed.cosmeticEffortBonus, 12);
  assert.equal(dressed.effort, plain.effort + 12);
  assert.equal(dressed.style, plain.style + 8);
});

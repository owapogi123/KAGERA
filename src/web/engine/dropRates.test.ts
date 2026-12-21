import assert from "node:assert/strict";
import test from "node:test";
import {
  CHARACTERS,
  getCharacterById,
  getRosterBreakdownByMedia,
  getRosterBreakdownByTier,
} from "../data/characters";
import {
  POPULARITY_TIERS,
  type PopularityTier,
  computeCharacterSystemDropRate,
  pickSystemWeightedDistinctCharacters,
} from "./dropRates";

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test("1,000+ character archive spans all 5 popularity tiers & all 6 media origins with zero duplicates", () => {
  assert.ok(
    CHARACTERS.length >= 1000,
    `Expected at least 1,000 characters, got ${CHARACTERS.length}`
  );

  const idSet = new Set<string>();
  let withArt = 0;
  for (const ch of CHARACTERS) {
    assert.ok(ch.id.length > 0);
    assert.ok(!idSet.has(ch.id), `Duplicate character ID detected: ${ch.id}`);
    idSet.add(ch.id);
    assert.ok(ch.name.trim().length > 0, `Empty name for ${ch.id}`);
    assert.ok(ch.series.trim().length > 0, `Empty series for ${ch.id}`);
    assert.ok(ch.popularityTier, `Missing popularityTier for ${ch.id}`);
    assert.ok(ch.mediaOrigin, `Missing mediaOrigin for ${ch.id}`);
    if (ch.portraitUrl) withArt += 1;
    assert.equal(getCharacterById(ch.id).id, ch.id);
  }

  assert.ok(
    withArt / CHARACTERS.length > 0.98,
    `Expected >98% portrait coverage, got ${withArt}/${CHARACTERS.length}`
  );

  const byTier = getRosterBreakdownByTier();
  assert.ok(byTier.ultra_popular >= 80, `Expected >=80 ultra_popular, got ${byTier.ultra_popular}`);
  assert.ok(byTier.popular >= 150, `Expected >=150 popular, got ${byTier.popular}`);
  assert.ok(byTier.moderate >= 250, `Expected >=250 moderate, got ${byTier.moderate}`);
  assert.ok(byTier.unpopular >= 300, `Expected >=300 unpopular, got ${byTier.unpopular}`);
  assert.ok(byTier.very_unpopular >= 400, `Expected >=400 very_unpopular, got ${byTier.very_unpopular}`);

  const byMedia = getRosterBreakdownByMedia();
  assert.ok(byMedia.anime >= 400);
  assert.ok(byMedia.manga >= 250);
  assert.ok(byMedia.manhwa >= 250);
  assert.ok(byMedia.manhua >= 80);
  assert.ok(byMedia.comics >= 200);
  assert.ok(byMedia.ghibli >= 6);
});

test("System drop-rate engine enforces exact 5-tier popularity probabilities (NOT flat default equal weights)", () => {
  const totalRate = POPULARITY_TIERS.reduce((sum, t) => sum + t.slotRate, 0);
  assert.ok(Math.abs(totalRate - 1) < 1e-9, "Tier slot rates must sum exactly to 1.00");

  // Monte Carlo check across 6,000 3-card drops (18,000 slots)
  const rng = makeSeededRng(20261220);
  const hits: Record<PopularityTier, number> = {
    ultra_popular: 0,
    popular: 0,
    moderate: 0,
    unpopular: 0,
    very_unpopular: 0,
  };
  const drops = 6_000;
  for (let i = 0; i < drops; i += 1) {
    const picked = pickSystemWeightedDistinctCharacters(CHARACTERS, 3, [], false, rng);
    assert.equal(picked.length, 3);
    assert.equal(new Set(picked.map((c) => c.id)).size, 3, "Every 3-card drop must have 3 distinct cards");
    for (const ch of picked) {
      hits[ch.popularityTier ?? "moderate"] += 1;
    }
  }

  const totalSlots = drops * 3;
  for (const spec of POPULARITY_TIERS) {
    const empirical = hits[spec.id] / totalSlots;
    assert.ok(
      Math.abs(empirical - spec.slotRate) < 0.012,
      `Tier ${spec.id} expected ~${(spec.slotRate * 100).toFixed(1)}%, got ${(empirical * 100).toFixed(2)}%`
    );
  }

  // Verify individual character drop-rate computation sums to 100% across the entire archive
  let sumAll = 0;
  for (const ch of CHARACTERS) {
    sumAll += computeCharacterSystemDropRate(ch, CHARACTERS).perSlotRate;
  }
  assert.ok(Math.abs(sumAll - 1) < 1e-6, `Sum of all individual character drop rates must be 1.0, got ${sumAll}`);

  // Verify deterministic 0.0 roll still hits index 0 flagship Gojo
  const det = pickSystemWeightedDistinctCharacters(CHARACTERS, 3, [], false, () => 0.0);
  assert.equal(det[0].id, "gojo");
});

test("Wishlist Charm measurably boosts target character drop odds within the popularity system", () => {
  const targetId = "gojo";
  const rngPlain = makeSeededRng(991122);
  const rngCharm = makeSeededRng(991122);

  let plainHits = 0;
  let charmHits = 0;
  const trials = 12_000;
  for (let i = 0; i < trials; i += 1) {
    if (pickSystemWeightedDistinctCharacters(CHARACTERS, 3, [targetId], false, rngPlain).some((c) => c.id === targetId)) {
      plainHits += 1;
    }
    if (pickSystemWeightedDistinctCharacters(CHARACTERS, 3, [targetId], true, rngCharm).some((c) => c.id === targetId)) {
      charmHits += 1;
    }
  }
  assert.ok(
    charmHits >= plainHits * 2,
    `Expected Wishlist Charm to boost chase character rate substantially (plain=${plainHits}, charm=${charmHits})`
  );
});

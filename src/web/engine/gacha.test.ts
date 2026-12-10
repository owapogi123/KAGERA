import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_COSMETICS,
  type OwnedCard,
  createEmptyState,
  filterAndSortCards,
  getAvailableSeries,
  getCollectionFilterCounts,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
  resolveCharacterArtCrop,
  resolveCharacterArtUrl,
  rollStarQuality,
  selectLowStarDuplicateBurnTargets,
} from "./gacha";

test("print tiers classify #1-#9 gold, #10-#99 silver, and #100+ standard", () => {
  assert.equal(getPrintTier(1), "gold");
  assert.equal(getPrintTier(9), "gold");
  assert.equal(getPrintTier(10), "silver");
  assert.equal(getPrintTier(99), "silver");
  assert.equal(getPrintTier(100), "standard");
  assert.equal(getPrintTier(450), "standard");
});

test("rollStarQuality returns bounded 1 to 5 star values across distribution", () => {
  assert.equal(rollStarQuality(() => 0.01), 1);
  assert.equal(rollStarQuality(() => 0.2), 2);
  assert.equal(rollStarQuality(() => 0.5), 3);
  assert.equal(rollStarQuality(() => 0.8), 4);
  assert.equal(rollStarQuality(() => 0.99), 5);
});

test("getStarLabel distinguishes Natural Mint from Polished Mint for 5-star cards", () => {
  assert.equal(getStarLabel(5, true), "Natural Mint");
  assert.equal(getStarLabel(5, false), "Polished Mint");
  assert.equal(getStarLabel(4, false), "Near Mint");
  assert.equal(getStarLabel(1, false), "Worn");
});

test("createEmptyState starts cleanly with zero cards and zero inventory balances", () => {
  const empty = createEmptyState(1000);
  assert.equal(empty.cards.length, 0);
  assert.equal(empty.inventory.gold, 0);
  assert.equal(empty.inventory.tickets, 0);
  assert.equal(empty.inventory.gems, 0);
  assert.equal(empty.cosmeticInstances.length, 0);
  assert.equal(empty.totalDropsIssued, 0);
  for (const count of Object.values(empty.wishlistCounts)) {
    assert.equal(count, 0);
  }
  assert.equal(getWishlistCount("gojo"), 0);
  assert.equal(getWishlistCount("gojo", empty.wishlistCounts), 0);
  assert.equal(getWishlistCount("gojo", { gojo: 3 }), 3);
});

test("filterAndSortCards filters OG, low print, natural mint, and sorts deterministically", () => {
  const cards: OwnedCard[] = [
    {
      code: "k7m",
      characterId: "gojo",
      printNumber: 1,
      stars: 5,
      isNaturalMint: true,
      droppedAt: 100,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
    {
      code: "f4r",
      characterId: "frieren",
      printNumber: 15,
      stars: 5,
      isNaturalMint: false,
      droppedAt: 200,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
    {
      code: "abcd",
      characterId: "levi",
      printNumber: 120,
      stars: 2,
      isNaturalMint: false,
      droppedAt: 300,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
  ];

  const byPrint = filterAndSortCards(cards, "all", "print_asc", ["levi"]);
  assert.deepEqual(
    byPrint.map((c) => c.code),
    ["k7m", "f4r", "abcd"]
  );

  const naturalOnly = filterAndSortCards(cards, "natural_mint", "newest", []);
  assert.deepEqual(
    naturalOnly.map((c) => c.code),
    ["k7m"]
  );

  const allMint = filterAndSortCards(cards, "mint", "stars_desc", []);
  assert.deepEqual(
    allMint.map((c) => c.code),
    ["k7m", "f4r"]
  );

  const ogOnly = filterAndSortCards(cards, "og", "code_asc", []);
  assert.deepEqual(
    ogOnly.map((c) => c.code),
    ["f4r", "k7m"]
  );

  const byWishlist = filterAndSortCards(cards, "all", "wishlist_desc", [], {
    levi: 4,
    frieren: 2,
    gojo: 0,
  });
  assert.deepEqual(
    byWishlist.map((c) => c.code),
    ["abcd", "f4r", "k7m"]
  );
});

test("resolveCharacterArtUrl and resolveCharacterArtCrop follow custom > roster > default priority", () => {
  assert.equal(resolveCharacterArtUrl("guts", {}), "/portraits/guts.png");
  assert.equal(resolveCharacterArtUrl("gojo", {}), "/portraits/gojo.png");

  const roster = { guts: "https://example.com/guts-2d.png" };
  assert.equal(resolveCharacterArtUrl("guts", roster), "https://example.com/guts-2d.png");
  assert.equal(
    resolveCharacterArtUrl("guts", roster, "data:image/png;base64,abc"),
    "data:image/png;base64,abc"
  );

  assert.deepEqual(resolveCharacterArtCrop("guts", {}), { panY: 0, zoom: 1 });
  assert.deepEqual(resolveCharacterArtCrop("guts", { guts: { panY: 200, zoom: 4 } }), {
    panY: 100,
    zoom: 2.2,
  });
});

test("filterAndSortCards supports series, starTier, and grabDateRange filters plus series/star/date sorting", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = 1_750_000_000_000;

  const cards: OwnedCard[] = [
    {
      code: "aaa",
      characterId: "gojo", // Jujutsu Kaisen
      printNumber: 4,
      stars: 5,
      isNaturalMint: true,
      droppedAt: now - 40 * DAY,
      grabbedAt: now - 40 * DAY + 1500,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
    {
      code: "bbb",
      characterId: "levi", // Attack on Titan
      printNumber: 12,
      stars: 2,
      isNaturalMint: false,
      droppedAt: now - 3 * DAY,
      grabbedAt: now - 3 * DAY + 2000,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
    {
      code: "ccc",
      characterId: "denji", // Chainsaw Man
      printNumber: 20,
      stars: 4,
      isNaturalMint: false,
      droppedAt: now - 2 * 60 * 60 * 1000,
      grabbedAt: now - 2 * 60 * 60 * 1000 + 1000,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
  ];

  // Series filter
  const jjkOnly = filterAndSortCards(cards, "all", "newest", [], undefined, {
    series: "Jujutsu Kaisen",
    now,
  });
  assert.deepEqual(
    jjkOnly.map((c) => c.code),
    ["aaa"]
  );

  // Star tier filter
  const fourStarOnly = filterAndSortCards(cards, "all", "newest", [], undefined, {
    starTier: 4,
    now,
  });
  assert.deepEqual(
    fourStarOnly.map((c) => c.code),
    ["ccc"]
  );

  // Grab date range filters
  const todayOnly = filterAndSortCards(cards, "all", "newest", [], undefined, {
    grabDateRange: "today",
    now,
  });
  assert.deepEqual(
    todayOnly.map((c) => c.code),
    ["ccc"]
  );

  const last7Days = filterAndSortCards(cards, "all", "newest", [], undefined, {
    grabDateRange: "7d",
    now,
  });
  assert.deepEqual(
    last7Days.map((c) => c.code),
    ["ccc", "bbb"]
  );

  // Sort by Grab Date Oldest
  const oldestFirst = filterAndSortCards(cards, "all", "oldest", [], undefined, { now });
  assert.deepEqual(
    oldestFirst.map((c) => c.code),
    ["aaa", "bbb", "ccc"]
  );

  // Sort by Star Tier Lowest -> Highest
  const starsAsc = filterAndSortCards(cards, "all", "stars_asc", [], undefined, { now });
  assert.deepEqual(
    starsAsc.map((c) => c.code),
    ["bbb", "ccc", "aaa"]
  );

  // Sort by Series A -> Z and Z -> A
  const seriesAsc = filterAndSortCards(cards, "all", "series_asc", [], undefined, { now });
  assert.deepEqual(
    seriesAsc.map((c) => c.code),
    ["bbb", "ccc", "aaa"] // Attack on Titan, Chainsaw Man, Jujutsu Kaisen
  );
  const seriesDesc = filterAndSortCards(cards, "all", "series_desc", [], undefined, { now });
  assert.deepEqual(
    seriesDesc.map((c) => c.code),
    ["aaa", "ccc", "bbb"]
  );

  // Available series counts
  const seriesList = getAvailableSeries(cards);
  const jjkCount = seriesList.find((s) => s.series === "Jujutsu Kaisen")?.count;
  const aotCount = seriesList.find((s) => s.series === "Attack on Titan")?.count;
  assert.equal(jjkCount, 1);
  assert.equal(aotCount, 1);
});

test("selectLowStarDuplicateBurnTargets selects only unequipped 1★ and 2★ duplicates while protecting the best copy", () => {
  const mk = (
    code: string,
    characterId: string,
    stars: 1 | 2 | 3 | 4 | 5,
    printNumber: number,
    equipped = false
  ): OwnedCard => ({
    code,
    characterId,
    printNumber,
    stars,
    isNaturalMint: stars === 5,
    droppedAt: 1000,
    frameInstanceId: equipped ? "frm_1" : null,
    auraInstanceId: null,
    cosmetics: { ...DEFAULT_COSMETICS },
  });

  const cards: OwnedCard[] = [
    // Unique 1★ character — NOT a duplicate, must be kept
    mk("u1", "levi", 1, 50),
    // Gojo group: 5★ best copy + 3★ extra (too high) + 2★ dupe + 1★ dupe + 1★ equipped dupe
    mk("g5", "gojo", 5, 3),
    mk("g3", "gojo", 3, 12),
    mk("g2", "gojo", 2, 20),
    mk("g1", "gojo", 1, 45),
    mk("g1eq", "gojo", 1, 60, true),
    // Denji group: two 2★ cards — keep lower print #4, burn #18
    mk("d2a", "denji", 2, 4),
    mk("d2b", "denji", 2, 18),
  ];

  const selection = selectLowStarDuplicateBurnTargets(cards);
  assert.deepEqual(selection.codes.sort(), ["d2b", "g1", "g2"]);
  assert.equal(selection.skippedEquippedCount, 1);
});

test("filterAndSortCards supports multi-star, lockStatus, tag modes, new sorts, and getCollectionFilterCounts", () => {
  const now = 1_760_000_000_000;
  const mk = (
    code: string,
    characterId: string,
    stars: 1 | 2 | 3 | 4 | 5,
    printNumber: number,
    opts: { isLocked?: boolean; tag?: string | null } = {}
  ): OwnedCard => ({
    code,
    characterId,
    printNumber,
    stars,
    isNaturalMint: stars === 5,
    droppedAt: now,
    grabbedAt: now,
    frameInstanceId: null,
    auraInstanceId: null,
    cosmetics: { ...DEFAULT_COSMETICS },
    isLocked: opts.isLocked ?? false,
    tag: opts.tag ?? null,
  });

  const cards: OwnedCard[] = [
    mk("c5l", "gojo", 5, 2, { isLocked: true, tag: "fav" }),
    mk("c4u", "frieren", 4, 15, { isLocked: false, tag: "work" }),
    mk("c3l", "levi", 3, 40, { isLocked: true, tag: null }),
    mk("c1u", "denji", 1, 90, { isLocked: false, tag: "fs" }),
  ];

  // Counts
  const counts = getCollectionFilterCounts(cards);
  assert.equal(counts.total, 4);
  assert.deepEqual(counts.byStar, { 1: 1, 2: 0, 3: 1, 4: 1, 5: 1 });
  assert.equal(counts.locked, 2);
  assert.equal(counts.unlocked, 2);
  assert.equal(counts.tagged, 3);
  assert.equal(counts.untagged, 1);
  assert.deepEqual(
    counts.tags.map((t) => t.tag),
    ["fav", "fs", "work"]
  );

  // Multi-star filter
  const highStars = filterAndSortCards(cards, "all", "stars_desc", [], undefined, {
    starTiers: [4, 5],
    now,
  });
  assert.deepEqual(
    highStars.map((c) => c.code),
    ["c5l", "c4u"]
  );

  // Lock status filters
  const lockedOnly = filterAndSortCards(cards, "all", "stars_desc", [], undefined, {
    lockStatus: "locked",
    now,
  });
  assert.deepEqual(
    lockedOnly.map((c) => c.code),
    ["c5l", "c3l"]
  );

  const unlockedOnly = filterAndSortCards(cards, "all", "stars_desc", [], undefined, {
    lockStatus: "unlocked",
    now,
  });
  assert.deepEqual(
    unlockedOnly.map((c) => c.code),
    ["c4u", "c1u"]
  );

  // Tag modes: __tagged__, __untagged__, and multi-tag selection
  const taggedOnly = filterAndSortCards(cards, "all", "tag_asc", [], undefined, {
    tag: "__tagged__",
    now,
  });
  assert.deepEqual(
    taggedOnly.map((c) => c.code),
    ["c5l", "c1u", "c4u"] // fav, fs, work
  );

  const untaggedOnly = filterAndSortCards(cards, "all", "stars_desc", [], undefined, {
    tag: "__untagged__",
    now,
  });
  assert.deepEqual(
    untaggedOnly.map((c) => c.code),
    ["c3l"]
  );

  const multiTags = filterAndSortCards(cards, "all", "stars_desc", [], undefined, {
    tags: ["fav", "work"],
    now,
  });
  assert.deepEqual(
    multiTags.map((c) => c.code),
    ["c5l", "c4u"]
  );

  // Combined: starTiers + lockStatus + tags
  const combined = filterAndSortCards(cards, "all", "stars_desc", [], undefined, {
    starTiers: [4, 5],
    lockStatus: "unlocked",
    tags: ["fav", "work"],
    now,
  });
  assert.deepEqual(
    combined.map((c) => c.code),
    ["c4u"]
  );

  // Sort modes: locked_first, unlocked_first, tag_asc, tag_desc, print_desc
  const lockedFirst = filterAndSortCards(cards, "all", "locked_first", [], undefined, { now });
  assert.deepEqual(
    lockedFirst.map((c) => c.code),
    ["c5l", "c3l", "c4u", "c1u"]
  );

  const unlockedFirst = filterAndSortCards(cards, "all", "unlocked_first", [], undefined, { now });
  assert.deepEqual(
    unlockedFirst.map((c) => c.code),
    ["c4u", "c1u", "c5l", "c3l"]
  );

  const tagAsc = filterAndSortCards(cards, "all", "tag_asc", [], undefined, { now });
  assert.deepEqual(
    tagAsc.map((c) => c.code),
    ["c5l", "c1u", "c4u", "c3l"] // fav, fs, work, then untagged last
  );

  const tagDesc = filterAndSortCards(cards, "all", "tag_desc", [], undefined, { now });
  assert.deepEqual(
    tagDesc.map((c) => c.code),
    ["c4u", "c1u", "c5l", "c3l"] // work, fs, fav, then untagged last
  );

  const printDesc = filterAndSortCards(cards, "all", "print_desc", [], undefined, { now });
  assert.deepEqual(
    printDesc.map((c) => c.code),
    ["c1u", "c3l", "c4u", "c5l"]
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_COSMETICS,
  type OwnedCard,
  createEmptyState,
  filterAndSortCards,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
  resolveCharacterArtCrop,
  resolveCharacterArtUrl,
  rollStarQuality,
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

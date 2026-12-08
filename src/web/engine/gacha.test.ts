import test from "node:test";
import assert from "node:assert/strict";
import {
  claimDropSlot,
  createInitialState,
  filterAndSortCards,
  getPrintTier,
  performSinglePull,
  performThreeCardDrop,
  rollStarQuality,
  toggleCharacterWishlist,
  updateCardCosmetics,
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

test("performThreeCardDrop creates 3 distinct characters, increments print counters, and claims cleanly", () => {
  const initial = createInitialState();
  const result = performThreeCardDrop(initial);
  assert.ok("drop" in result);
  assert.equal(result.drop.length, 3);

  const charIds = new Set(result.drop.map((s) => s.card.characterId));
  assert.equal(charIds.size, 3);
  assert.equal(result.state.cards.length, initial.cards.length);

  const afterClaim = claimDropSlot(result.state, 1);
  assert.equal(afterClaim.cards.length, initial.cards.length + 1);
  assert.equal(afterClaim.cards[0].code, result.drop[1].card.code);

  // Double claim is a no-op
  const afterSecondClaim = claimDropSlot(afterClaim, 1);
  assert.equal(afterSecondClaim.cards.length, afterClaim.cards.length);
});

test("performSinglePull increments per-character sequential print numbers", () => {
  let state = createInitialState();
  const first = performSinglePull(state, () => 0);
  assert.ok("pulledCard" in first);
  const targetChar = first.pulledCard.characterId;
  const firstPrint = first.pulledCard.printNumber;

  const second = performSinglePull(first.state, () => 0);
  assert.ok("pulledCard" in second);
  assert.equal(second.pulledCard.characterId, targetChar);
  assert.equal(second.pulledCard.printNumber, firstPrint + 1);
});

test("updateCardCosmetics, toggleCharacterWishlist, and filterAndSortCards work deterministically", () => {
  let state = createInitialState();
  const targetCode = state.cards[2].code;

  state = updateCardCosmetics(state, targetCode, {
    frame: "glitch_crt",
    morph: "crimson_blood",
    aura: "crackling_lightning",
  });

  const updated = state.cards.find((c) => c.code === targetCode);
  assert.ok(updated);
  assert.equal(updated.cosmetics.frame, "glitch_crt");
  assert.equal(updated.cosmetics.morph, "crimson_blood");
  assert.equal(updated.cosmetics.aura, "crackling_lightning");

  state = toggleCharacterWishlist(state, "levi");
  assert.equal(state.wishlistedCharacterIds.includes("levi"), true);

  const byPrint = filterAndSortCards(state.cards, "all", "print_asc", state.wishlistedCharacterIds);
  assert.equal(byPrint[0].printNumber, 1);
  assert.equal(byPrint[byPrint.length - 1].printNumber, 12);

  const mintOnly = filterAndSortCards(state.cards, "mint", "newest", state.wishlistedCharacterIds);
  assert.equal(mintOnly.length, 1);
  assert.equal(mintOnly[0].stars, 5);
});

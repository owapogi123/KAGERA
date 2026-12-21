import assert from "node:assert/strict";
import test from "node:test";
import { parseTradeChatInput, resolveTradeItemSlug } from "./tradeChatParser";

test("resolveTradeItemSlug maps currencies, materials, consumables, and boosters cleanly", () => {
  assert.equal(resolveTradeItemSlug("gold"), "gold");
  assert.equal(resolveTradeItemSlug("g"), "gold");
  assert.equal(resolveTradeItemSlug("tickets"), "tickets");
  assert.equal(resolveTradeItemSlug("t"), "tickets");
  assert.equal(resolveTradeItemSlug("gems"), "gems");
  assert.equal(resolveTradeItemSlug("ink"), "ink_essence");
  assert.equal(resolveTradeItemSlug("ink essence"), "ink_essence");
  assert.equal(resolveTradeItemSlug("4* dust"), "dust_4");
  assert.equal(resolveTradeItemSlug("5★ dust"), "dust_5");
  assert.equal(resolveTradeItemSlug("dust_2"), "dust_2");
  assert.equal(resolveTradeItemSlug("drop pass"), "drop_pass");
  assert.equal(resolveTradeItemSlug("swap orb"), "swap_orb");
  assert.equal(resolveTradeItemSlug("aura scroll"), "aura_scroll");
  assert.equal(resolveTradeItemSlug("glass star"), "glass_star_entity");
  assert.equal(resolveTradeItemSlug("glass star entity"), "glass_star_entity");
  assert.equal(resolveTradeItemSlug("gse"), "glass_star_entity");
  assert.equal(resolveTradeItemSlug("mystic vial"), "morph_vial_mystic");
  assert.equal(resolveTradeItemSlug("std vial"), "morph_vial_standard");
  assert.equal(resolveTradeItemSlug("wishlist charm"), "wishlist_charm");
  assert.equal(resolveTradeItemSlug("unknown thing"), null);
});

test("parseTradeChatInput matches bare card codes, bracketed codes, and multi-code messages", () => {
  const ctx = {
    ownedCardCodes: new Set(["xtg2", "f97", "3kh"]),
    offeredCardCodes: new Set(["3kh"]),
  };

  // Single bare card code
  const single = parseTradeChatInput("xtg2", ctx);
  assert.equal(single.matched, true);
  assert.deepEqual(single.actions, [{ kind: "add_card", code: "xtg2" }]);

  // Bracketed & uppercase card code
  const bracketed = parseTradeChatInput("[XTG2]", ctx);
  assert.equal(bracketed.matched, true);
  assert.deepEqual(bracketed.actions, [{ kind: "add_card", code: "xtg2" }]);

  // Space-separated multiple codes
  const spaced = parseTradeChatInput("xtg2 f97", ctx);
  assert.equal(spaced.matched, true);
  assert.deepEqual(spaced.actions, [
    { kind: "add_card", code: "xtg2" },
    { kind: "add_card", code: "f97" },
  ]);

  // Comma-separated mixed cards + inventory items + removal
  const mixed = parseTradeChatInput("xtg2, 250 gold, 2 drop pass, -3kh", ctx);
  assert.equal(mixed.matched, true);
  assert.deepEqual(mixed.actions, [
    { kind: "add_card", code: "xtg2" },
    { kind: "set_item", slug: "gold", quantity: 250 },
    { kind: "set_item", slug: "drop_pass", quantity: 2 },
    { kind: "remove_card", code: "3kh" },
  ]);
});

test("parseTradeChatInput prioritizes owned card codes over compact 52g/35t shorthands", () => {
  const ctx = {
    ownedCardCodes: new Set(["52g"]),
    offeredCardCodes: new Set<string>(),
  };

  // Exact owned card code "52g" is treated as adding that card
  const cardRes = parseTradeChatInput("52g", ctx);
  assert.equal(cardRes.matched, true);
  assert.deepEqual(cardRes.actions, [{ kind: "add_card", code: "52g" }]);

  // Explicit "52 gold" still sets gold
  const goldRes = parseTradeChatInput("52 gold", ctx);
  assert.equal(goldRes.matched, true);
  assert.deepEqual(goldRes.actions, [{ kind: "set_item", slug: "gold", quantity: 52 }]);
});

test("parseTradeChatInput handles inventory items, relative +/- deltas, and removals", () => {
  const ctx = {
    ownedCardCodes: new Set(["xtg2"]),
    offeredCardCodes: new Set(["xtg2"]),
  };

  assert.deepEqual(parseTradeChatInput("gold 400", ctx).actions, [
    { kind: "set_item", slug: "gold", quantity: 400 },
  ]);
  assert.deepEqual(parseTradeChatInput("3t", ctx).actions, [
    { kind: "set_item", slug: "tickets", quantity: 3 },
  ]);
  assert.deepEqual(parseTradeChatInput("drop pass", ctx).actions, [
    { kind: "set_item", slug: "drop_pass", quantity: 1 },
  ]);
  assert.deepEqual(parseTradeChatInput("5 4* dust", ctx).actions, [
    { kind: "set_item", slug: "dust_4", quantity: 5 },
  ]);
  assert.deepEqual(parseTradeChatInput("+100 gold", ctx).actions, [
    { kind: "delta_item", slug: "gold", delta: 100 },
  ]);
  assert.deepEqual(parseTradeChatInput("-50g", ctx).actions, [
    { kind: "delta_item", slug: "gold", delta: -50 },
  ]);
  assert.deepEqual(parseTradeChatInput("remove xtg2", ctx).actions, [
    { kind: "remove_card", code: "xtg2" },
  ]);
  assert.deepEqual(parseTradeChatInput("-gold", ctx).actions, [
    { kind: "set_item", slug: "gold", quantity: 0 },
  ]);
});

test("parseTradeChatInput silently ignores normal chat conversation", () => {
  const ctx = {
    ownedCardCodes: new Set(["xtg2"]),
    offeredCardCodes: new Set<string>(),
  };

  for (const msg of [
    "hey what do you want for gojo?",
    "wait a second",
    "pass",
    "ok deal",
    "gold?",
    "nice card!",
    "randomword",
  ]) {
    const res = parseTradeChatInput(msg, ctx);
    assert.equal(res.matched, false, `Expected "${msg}" to be ignored`);
    assert.equal(res.actions.length, 0);
  }
});

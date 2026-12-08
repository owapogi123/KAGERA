import test from "node:test";
import assert from "node:assert/strict";
import { createDb } from "./db";
import {
  CODE_CHARS,
  DropSessionStore,
  addToWishlist,
  claimDropCard,
  createDrop,
  formatCollectionLines,
  formatWishlistLines,
  generateCode,
  getUserCollection,
  getUserWishlist,
  removeFromWishlist,
} from "./game";
import { getPrintTierLabel, renderDropImage } from "./render";
import { createWebServer } from "./server";

test("generateCode creates 6-character codes from the allowed character set", () => {
  const code = generateCode(() => 0);
  assert.equal(code.length, 6);
  assert.equal(code, CODE_CHARS[0].repeat(6));

  const randomCode = generateCode();
  assert.equal(randomCode.length, 6);
  for (const ch of randomCode) {
    assert.ok(CODE_CHARS.includes(ch), `Unexpected char ${ch}`);
  }
});

test("getPrintTierLabel classifies low, mid, and standard prints", () => {
  assert.equal(getPrintTierLabel(1), "LOW PRINT");
  assert.equal(getPrintTierLabel(9), "LOW PRINT");
  assert.equal(getPrintTierLabel(10), "MID PRINT");
  assert.equal(getPrintTierLabel(99), "MID PRINT");
  assert.equal(getPrintTierLabel(100), "PRINT");
});

test("createDrop picks 3 cards with live wishlist counts and increments total_prints", () => {
  const db = createDb(":memory:");
  const drop = createDrop(db, "user-1");

  assert.equal(drop.length, 3);
  const ids = new Set(drop.map((c) => c.characterId));
  assert.equal(ids.size, 3);

  for (const card of drop) {
    assert.equal(card.printNumber, 1);
    assert.ok(card.condition >= 0 && card.condition <= 4);
    assert.ok(card.wishlistCount > 0);
    assert.equal(card.isWishlisted, false);
    const row = db
      .prepare("SELECT total_prints FROM characters WHERE id = ?")
      .get(card.characterId) as { total_prints: number };
    assert.equal(row.total_prints, 1);
  }
});

test("wishlist add, list, duplicate check, and remove persist accurately", () => {
  const db = createDb(":memory:");
  assert.equal(getUserWishlist(db, "user-1").length, 0);

  const added = addToWishlist(db, "user-1", "gojo", 1000);
  assert.equal(added.ok, true);
  if (added.ok) {
    assert.equal(added.character.name, "Satoru Gojo");
    assert.equal(added.alreadyPresent, false);
    assert.equal(added.wishlistCount, 25); // 24 seeded + 1
  }

  const duplicate = addToWishlist(db, "user-1", "Satoru Gojo", 2000);
  assert.equal(duplicate.ok, true);
  if (duplicate.ok) {
    assert.equal(duplicate.alreadyPresent, true);
    assert.equal(duplicate.wishlistCount, 25);
  }

  const list = getUserWishlist(db, "user-1");
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Satoru Gojo");
  assert.equal(list[0].wishlist_count, 25);
  assert.ok(formatWishlistLines(list)[0].includes("Satoru Gojo"));

  const removed = removeFromWishlist(db, "user-1", "gojo");
  assert.equal(removed.ok, true);
  if (removed.ok) {
    assert.equal(removed.wishlistCount, 24);
  }
  assert.equal(getUserWishlist(db, "user-1").length, 0);

  const missing = addToWishlist(db, "user-1", "Nonexistent Character");
  assert.deepEqual(missing, { ok: false, reason: "not_found" });
});

test("claimDropCard persists to SQLite and getUserCollection returns newest first", () => {
  const db = createDb(":memory:");
  const drop = createDrop(db, "user-1");

  claimDropCard(db, "user-1", drop[0], 1000);
  claimDropCard(db, "user-1", drop[1], 2000);

  const collection = getUserCollection(db, "user-1");
  assert.equal(collection.length, 2);
  assert.equal(collection[0].code, drop[1].code);
  assert.equal(collection[1].code, drop[0].code);
  assert.ok(collection[0].wishlist_count > 0);

  const lines = formatCollectionLines(collection);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes(drop[1].name));
});

test("DropSessionStore prevents double claims and enforces expiry", () => {
  const db = createDb(":memory:");
  const store = new DropSessionStore(1000);
  const drop = createDrop(db, "user-1");
  const session = store.create(drop, Buffer.from("png"), 10_000, "drop-1");

  const first = store.claim(db, session.id, 0, "user-1", 10_500);
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.deepEqual(first.claimedSlots, [0]);
  }

  const duplicate = store.claim(db, session.id, 0, "user-1", 10_600);
  assert.deepEqual(duplicate, { ok: false, reason: "already_claimed" });

  const invalid = store.claim(db, session.id, 5, "user-1", 10_600);
  assert.deepEqual(invalid, { ok: false, reason: "invalid_slot" });

  const expired = store.claim(db, session.id, 1, "user-1", 11_500);
  assert.deepEqual(expired, { ok: false, reason: "expired" });
});

test("renderDropImage outputs a valid PNG buffer with print and wishlist data", async () => {
  const db = createDb(":memory:");
  addToWishlist(db, "user-1", "gojo");
  const drop = createDrop(db, "user-1");
  const png = await renderDropImage(drop);

  assert.ok(Buffer.isBuffer(png));
  assert.ok(png.length > 1000);
  assert.equal(png[0], 0x89);
  assert.equal(png[1], 0x50);
  assert.equal(png[2], 0x4e);
  assert.equal(png[3], 0x47);
});

test("web server responds 200 to GET/HEAD readiness checks and wishlist APIs", async () => {
  const db = createDb(":memory:");
  const server = createWebServer(db);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));

  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const headRoot = await fetch(`${baseUrl}/`, { method: "HEAD" });
    assert.equal(headRoot.status, 200);

    const getRoot = await fetch(`${baseUrl}/`);
    assert.equal(getRoot.status, 200);
    const html = await getRoot.text();
    assert.ok(html.includes("KAGERA"));

    const headHealth = await fetch(`${baseUrl}/health`, { method: "HEAD" });
    assert.equal(headHealth.status, 200);

    const wlAdd = await fetch(`${baseUrl}/api/wishlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "frieren" }),
    });
    assert.equal(wlAdd.status, 200);
    const wlAddData = (await wlAdd.json()) as { character: { name: string }; wishlistCount: number };
    assert.equal(wlAddData.character.name, "Frieren");
    assert.equal(wlAddData.wishlistCount, 22);

    const wlGet = await fetch(`${baseUrl}/api/wishlist`);
    assert.equal(wlGet.status, 200);
    const wlData = (await wlGet.json()) as { items: { name: string }[] };
    assert.equal(wlData.items.length, 1);
    assert.equal(wlData.items[0].name, "Frieren");
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

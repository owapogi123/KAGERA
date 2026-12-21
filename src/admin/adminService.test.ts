import assert from "node:assert/strict";
import test from "node:test";
import { CARD_GLOWS } from "../web/engine/cardGlows";
import { openKageraDatabase } from "../server/db";
import { getCardByCode, getItemQty, performThreeCardDropTx } from "../server/economyService";
import { getVisitEnergyState } from "../server/gameplayService";
import {
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGrantCosmeticTx,
  adminListUsers,
  adminMintCardTx,
  adminResetCooldownsTx,
  validateAdminSecret,
  verifyAdminSecretTimingSafe,
} from "./adminService";

test("Founder Admin secret validation fails closed on weak/missing secrets and verifies timing-safely", () => {
  assert.throws(() => validateAdminSecret(""), /at least 12 characters/i);
  assert.throws(() => validateAdminSecret("short123"), /at least 12 characters/i);
  assert.equal(validateAdminSecret("  kagera-founder-secret-99  "), "kagera-founder-secret-99");

  assert.equal(verifyAdminSecretTimingSafe("kagera-founder-secret-99", "kagera-founder-secret-99"), true);
  assert.equal(verifyAdminSecretTimingSafe("kagera-founder-secret-98", "kagera-founder-secret-99"), false);
  assert.equal(verifyAdminSecretTimingSafe("short", "kagera-founder-secret-99"), false);
});

test("Separated Founder Admin grants items, mints cards, grants cosmetics, resets cooldowns & logs every action", () => {
  const db = openKageraDatabase(":memory:");
  const uid = "123456789012345678";
  const now = 1_760_500_000_000;

  // 1. Add, Set, and Remove currencies/items
  const gAdd = adminAdjustItemTx(db, {
    targetUserId: uid,
    itemSlug: "gold",
    mode: "add",
    amount: 50_000,
    reason: "founder test",
    now,
  });
  assert.equal(gAdd.before, 0);
  assert.equal(gAdd.after, 50_000);
  assert.equal(getItemQty(db, uid, "gold"), 50_000);

  adminAdjustItemTx(db, { targetUserId: uid, itemSlug: "gems", mode: "add", amount: 2500, now: now + 10 });
  adminAdjustItemTx(db, { targetUserId: uid, itemSlug: "tickets", mode: "add", amount: 100, now: now + 20 });
  adminAdjustItemTx(db, { targetUserId: uid, itemSlug: "glass_star", mode: "add", amount: 25, now: now + 30 });
  assert.equal(getItemQty(db, uid, "gems"), 2500);
  assert.equal(getItemQty(db, uid, "tickets"), 100);
  assert.equal(getItemQty(db, uid, "glass_star_entity"), 25);

  const gRem = adminAdjustItemTx(db, {
    targetUserId: uid,
    itemSlug: "gold",
    mode: "remove",
    amount: 10_000,
    now: now + 40,
  });
  assert.equal(gRem.after, 40_000);

  // 2. Mint any card from 1,682 roster
  const minted = adminMintCardTx(db, {
    targetUserId: uid,
    characterQuery: "Satoru Gojo",
    stars: 5,
    now: now + 50,
  });
  assert.equal(minted.character.id, "gojo");
  assert.equal(minted.stars, 5);
  const fetched = getCardByCode(db, minted.code);
  assert.equal(fetched?.ownerId, uid);
  assert.equal(fetched?.card.isNaturalMint, true);

  // 3. Grant Frame & Optical Glow + enforce 1/1 Sovereign cap
  const frameGrant = adminGrantCosmeticTx(db, {
    targetUserId: uid,
    type: "frame",
    presetQuery: "myth_bloodmoon_wisteria",
    now: now + 60,
  });
  assert.equal(frameGrant.presetId, "myth_bloodmoon_wisteria");

  const sampleGlowId = CARD_GLOWS[0].id;
  const glowGrant = adminGrantCosmeticTx(db, {
    targetUserId: uid,
    type: "aura",
    presetQuery: sampleGlowId,
    now: now + 70,
  });
  assert.equal(glowGrant.presetId, sampleGlowId);

  // 1/1 Sovereign cap cannot be duplicated even via admin
  adminGrantCosmeticTx(db, {
    targetUserId: uid,
    type: "frame",
    presetQuery: "exp_void_cathedral_1of1",
    now: now + 80,
  });
  assert.throws(
    () =>
      adminGrantCosmeticTx(db, {
        targetUserId: uid,
        type: "frame",
        presetQuery: "exp_void_cathedral_1of1",
        now: now + 90,
      }),
    /global supply cap/i
  );

  // 4. Reset cooldowns & Visit Energy
  performThreeCardDropTx(db, uid, { now: now + 100 });
  assert.throws(() => performThreeCardDropTx(db, uid, { now: now + 200 }), /cooldown/i);
  adminResetCooldownsTx(db, { targetUserId: uid, now: now + 300 });
  const afterReset = performThreeCardDropTx(db, uid, { now: now + 400 });
  assert.equal(afterReset.drop.length, 3);
  assert.equal(getVisitEnergyState(db, uid, now + 400).energy, 3);

  // 5. Users list & Audit Log record everything cleanly
  const users = adminListUsers(db, uid);
  assert.equal(users.length, 1);
  assert.equal(users[0].gold, 40_000);
  assert.equal(users[0].glassStarEntities, 25);

  const audit = adminGetAuditLog(db, 20);
  assert.ok(audit.length >= 9);
  assert.equal(audit[0].action, "reset_cooldowns");

  db.close();
});

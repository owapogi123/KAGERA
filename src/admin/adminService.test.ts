import assert from "node:assert/strict";
import test from "node:test";
import { CARD_GLOWS } from "../web/engine/cardGlows";
import { openKageraDatabase } from "../server/db";
import { getCardByCode, getItemQty, performThreeCardDropTx } from "../server/economyService";
import { getVisitEnergyState } from "../server/gameplayService";
import {
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGetGlobeMembers,
  adminGetTelemetryOverview,
  adminGrantCosmeticTx,
  adminListUsers,
  adminMintCardTx,
  adminRecordBotRuntimeStats,
  adminResetCooldownsTx,
  markMemberLeftGuild,
  resolveDiscordLocaleGeo,
  upsertMemberTelemetry,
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

test("Member join telemetry, Discord locale geo-mapping, globe feed, and host runtime metrics sync via SQLite", () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_760_600_000_000;

  assert.equal(resolveDiscordLocaleGeo("fil").regionLabel, "Philippines (fil)");
  assert.equal(resolveDiscordLocaleGeo(null).regionLabel, "Discord Privacy (Locale Pending)");
  assert.equal(resolveDiscordLocaleGeo(null).lat, null);

  upsertMemberTelemetry(db, {
    userId: "1353346349680300032",
    guildId: "1579637612216590439",
    username: "owa",
    displayName: "Owa",
    avatarUrl: "https://cdn.discordapp.com/avatars/1353346349680300032/abc.png",
    locale: "fil",
    joinedAt: now - 50_000,
    now,
  });

  upsertMemberTelemetry(db, {
    userId: "222333444555666777",
    guildId: "1579637612216590439",
    username: "collector2",
    displayName: "Gojo Hunter",
    avatarUrl: null,
    locale: null,
    joinedAt: now - 10_000,
    now,
  });

  // Synthetic local/studio IDs must NOT pollute real Discord member counts or globe beacons
  adminAdjustItemTx(db, { targetUserId: "default_player", itemSlug: "gold", mode: "set", amount: 999_999, now });
  adminMintCardTx(db, { targetUserId: "default_player", characterQuery: "gojo", stars: 5, now });

  adminRecordBotRuntimeStats(db, {
    startedAt: now - 634_000,
    cpuPct: 0.7,
    rssMb: 196,
    memLimitMb: 512,
    pingMs: 42,
    guildCount: 1,
    memberCount: 28,
    hostNode: "FREE-EU-RO-13",
    cpuHistory: [0.5, 0.7],
    pingHistory: [40, 42],
    updatedAt: now - 5_000,
  });

  const globe = adminGetGlobeMembers(db, "", 50);
  assert.equal(globe.length, 2);
  assert.equal(globe.some((m) => m.userId === "default_player"), false);
  const owa = globe.find((m) => m.userId === "1353346349680300032")!;
  assert.equal(owa.displayName, "Owa");
  assert.equal(owa.regionLabel, "Philippines (fil)");
  assert.equal(typeof owa.lat, "number");
  assert.equal(owa.avatarUrl, "https://cdn.discordapp.com/avatars/1353346349680300032/abc.png");

  const overview = adminGetTelemetryOverview(db, now);
  assert.equal(overview.economy.totalMembersTracked, 2);
  assert.equal(overview.economy.totalCards, 0, "default_player test cards must be excluded from Discord vault totals");
  assert.equal(overview.economy.totalGold, 0, "default_player test gold must be excluded from Discord vault totals");
  assert.equal(overview.dailySeries.length, 10);
  assert.equal(overview.regionBreakdown.length, 2);
  assert.equal(overview.host.online, true);
  assert.equal(overview.host.memLimitMb, 512);
  assert.equal(overview.host.pingMs, 42);
  assert.equal(overview.host.hostNode, "FREE-EU-RO-13");
  assert.deepEqual(overview.host.cpuHistory, [0.5, 0.7]);
  assert.deepEqual(overview.host.pingHistory, [40, 42]);

  // Live guild leave updates active globe & member count immediately
  markMemberLeftGuild(db, "222333444555666777", "1579637612216590439");
  assert.equal(adminGetGlobeMembers(db, "", 50, "1579637612216590439").length, 1);
  assert.equal(adminGetTelemetryOverview(db, now, "1579637612216590439").economy.totalMembersTracked, 1);

  // Per-guild isolation: a member from another Discord server does NOT inflate Kagera's count
  upsertMemberTelemetry(db, {
    userId: "999888777666555444",
    guildId: "888888888888888888",
    username: "outsider",
    displayName: "Outsider",
    locale: "en-US",
    joinedAt: now,
    now,
  });
  adminMintCardTx(db, { targetUserId: "999888777666555444", characterQuery: "sukuna", stars: 4, now });
  assert.equal(adminGetGlobeMembers(db, "", 50, "1579637612216590439").length, 1);
  assert.equal(adminGetTelemetryOverview(db, now, "1579637612216590439").economy.totalCards, 0);
  assert.equal(adminGetGlobeMembers(db, "", 50, "all").length, 2);
  assert.equal(adminGetTelemetryOverview(db, now, "all").economy.totalCards, 1);

  db.close();
});

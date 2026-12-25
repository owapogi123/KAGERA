import assert from "node:assert/strict";
import test from "node:test";
import { CARD_GLOWS } from "../web/engine/cardGlows";
import { openKageraDatabase } from "../server/db";
import { getCardByCode, getItemQty, performThreeCardDropTx } from "../server/economyService";
import { getVisitEnergyState } from "../server/gameplayService";
import {
  FounderSessionManager,
  SecurityRateFirewall,
  clearTotpReplayCacheForTest,
  detectSuspiciousRequest,
  extractClientIp,
  generateTotpCode,
  normalizeStealthPath,
  verifyTotpCode,
} from "./adminSecurity";
import { extractTryCloudflareUrl, resolveCloudflaredDownloadAsset } from "./cloudflareTunnel";
import {
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGetGlobeMembers,
  adminGetGlobeTelemetry,
  adminGetTelemetryOverview,
  adminGrantCosmeticTx,
  adminListUsers,
  adminMintCardTx,
  adminRecordBotRuntimeStats,
  adminRecordSecurityAudit,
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
  assert.equal(owa.geoVerified, true);
  assert.equal(typeof owa.lat, "number");
  assert.equal(owa.avatarUrl, "https://cdn.discordapp.com/avatars/1353346349680300032/abc.png");

  // Add 2 real en-US members (one invited by Owa) to verify region deduplication + real SQL invite arc!
  upsertMemberTelemetry(db, {
    userId: "333444555666777888",
    guildId: "1579637612216590439",
    username: "us_one",
    displayName: "US One",
    locale: "en-US",
    inviterId: "1353346349680300032",
    joinedAt: now - 3_000,
    now,
  });
  upsertMemberTelemetry(db, {
    userId: "333444555666777889",
    guildId: "1579637612216590439",
    username: "us_two",
    displayName: "US Two",
    locale: "en-US",
    joinedAt: now - 2_000,
    now,
  });

  const globeTelemetry = adminGetGlobeTelemetry(db, "", 50, "1579637612216590439", now);
  assert.equal(globeTelemetry.serverHub?.countryCode, "RO");
  assert.equal(globeTelemetry.stats.totalCount, 4);
  assert.equal(globeTelemetry.stats.geoVerifiedCount, 3);
  assert.equal(globeTelemetry.stats.localePendingCount, 1);
  // 2 unique verified regions (Philippines + United States) -> 2 deduplicated uplinks (NOT 3 stacked!) + 1 real invite route
  const uplinks = globeTelemetry.links.filter((l) => l.kind === "region_uplink");
  assert.equal(uplinks.length, 2);
  const usUplink = uplinks.find((l) => l.fromLabel === "United States (en-US)")!;
  assert.equal(usUplink.memberCount, 2);
  const inviteRoutes = globeTelemetry.links.filter((l) => l.kind === "invite");
  assert.equal(inviteRoutes.length, 1);
  assert.equal(inviteRoutes[0].eventCount, 1);

  // Clean up test en-US helpers before legacy count assertions below
  markMemberLeftGuild(db, "333444555666777888", "1579637612216590439");
  markMemberLeftGuild(db, "333444555666777889", "1579637612216590439");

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

test("Stealth security fortress blocks SQLi/XSS/scanners, enforces UA-bound revocable sessions & anti-replay TOTP 2FA", () => {
  // 1. Stealth path validation
  assert.equal(normalizeStealthPath(""), null);
  assert.throws(() => normalizeStealthPath("short"), /at least 12/i);
  assert.equal(normalizeStealthPath("/kgr-vault-9942a1/"), "/kgr-vault-9942a1");

  // 2. Injection, scanner recon & prototype pollution detector
  assert.equal(detectSuspiciousRequest("/.env", "/.env").blocked, true);
  assert.equal(detectSuspiciousRequest("/wp-login.php", "/wp-login.php").blocked, true);
  assert.equal(detectSuspiciousRequest("/api/admin/users", "/api/admin/users?q=' OR 1=1--").blocked, true);
  assert.equal(detectSuspiciousRequest("/api/admin/item", "/api/admin/item", { reason: "<script>alert(1)</script>" }).blocked, true);
  assert.equal(
    detectSuspiciousRequest("/api/admin/item", "/api/admin/item", JSON.parse('{"__proto__":{"admin":true}}')).blocked,
    true
  );
  assert.equal(detectSuspiciousRequest("/api/admin/telemetry", "/api/admin/telemetry?guildId=1579637612216590439").blocked, false);

  // 3. Per-IP exponential lockout & scanner auto-ban
  const fw = new SecurityRateFirewall({ maxReqPerMinute: 100, maxAuthFailures: 3 });
  assert.equal(fw.recordAuthFailure("1.2.3.4", 1000).locked, false);
  assert.equal(fw.recordAuthFailure("1.2.3.4", 2000).locked, false);
  assert.equal(fw.recordAuthFailure("1.2.3.4", 3000).locked, true);
  assert.equal(fw.isBanned("1.2.3.4", 4000).banned, true);
  assert.equal(fw.isBanned("5.6.7.8", 4000).banned, false);
  fw.recordProbeStrike("5.6.7.8", 4000);
  assert.equal(fw.isBanned("5.6.7.8", 5000).banned, true);

  // 4. Stateful revocable sessions with User-Agent binding & idle expiry
  const sm = new FounderSessionManager({ maxLifetimeMs: 60_000, idleTimeoutMs: 10_000 });
  const issued = sm.issue("founder:passphrase", "Mozilla/5.0 Chrome/130", "iphash1", 10_000);
  const cookieHeader = `__kgr_sid=${encodeURIComponent(issued.token)}`;
  assert.ok(sm.verify(cookieHeader, "__kgr_sid", "Mozilla/5.0 Chrome/130", 12_000));
  // Different browser UA (stolen cookie replay) is rejected!
  assert.equal(sm.verify(cookieHeader, "__kgr_sid", "curl/8.0 Attacker", 12_000), null);
  // Idle timeout expires session
  assert.equal(sm.verify(cookieHeader, "__kgr_sid", "Mozilla/5.0 Chrome/130", 25_000), null);
  // Explicit server-side revocation kills token immediately
  const issued2 = sm.issue("founder:github:owa", "Mozilla/5.0", "iphash2", 30_000);
  const cookieHeader2 = `__kgr_sid=${encodeURIComponent(issued2.token)}`;
  assert.ok(sm.verify(cookieHeader2, "__kgr_sid", "Mozilla/5.0", 31_000));
  sm.revoke(issued2.session.sessionId);
  assert.equal(sm.verify(cookieHeader2, "__kgr_sid", "Mozilla/5.0", 32_000), null);

  // 5. RFC 6238 TOTP 2FA with strict single-use anti-replay
  clearTotpReplayCacheForTest();
  const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const nowMs = 1_760_700_000_000;
  const code = generateTotpCode(secret, nowMs);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code, nowMs), true);
  // Replaying the exact same 6-digit code MUST fail!
  assert.equal(verifyTotpCode(secret, code, nowMs + 1000), false);
  assert.equal(verifyTotpCode(secret, "000000", nowMs), false);

  // 6. SQLi guildId filter rejection & security audit logging
  const db = openKageraDatabase(":memory:");
  assert.throws(() => adminGetTelemetryOverview(db, nowMs, "123 OR 1=1"), /Invalid guildId/i);
  adminRecordSecurityAudit(db, { actor: "firewall", action: "security_blocked_probe", details: { reason: "sqli" }, now: nowMs });
  const logs = adminGetAuditLog(db, 5);
  assert.equal(logs[0].action, "security_blocked_probe");
  db.close();

  // 7. Zero-port Cloudflare HTTPS Tunnel asset & real visitor IP extraction
  assert.equal(resolveCloudflaredDownloadAsset("linux", "x64").assetName, "cloudflared-linux-amd64");
  assert.equal(resolveCloudflaredDownloadAsset("linux", "arm64").assetName, "cloudflared-linux-arm64");
  assert.equal(resolveCloudflaredDownloadAsset("win32", "x64").assetName, "cloudflared-windows-amd64.exe");
  assert.equal(
    extractTryCloudflareUrl("2026-12-24 INF |  https://silent-obsidian-vault.trycloudflare.com  |"),
    "https://silent-obsidian-vault.trycloudflare.com"
  );
  assert.equal(extractClientIp("127.0.0.1", "10.0.0.1", true, "203.0.113.42"), "203.0.113.42");
});

import assert from "node:assert/strict";
import test from "node:test";
import { CHARACTERS, isCharacterReleased } from "../web/data/characters";
import { getOrRefreshBlackMarketTx } from "./competitiveEconomyService";
import { openKageraDatabase } from "./db";
import {
  addItemQty,
  burnCardsTx,
  ensureUserExists,
  getCardByCode,
  getItemQty,
} from "./economyService";
import {
  GIVEAWAY_BUTTON_PREFIX,
  PRIVACY_BUTTON_PREFIX,
  SWAP_BUTTON_PREFIX,
  USEFRAME_SELECT_PREFIX,
  handleCollectionNavButton,
  handleGiveawayButton,
  handleInventoryTabButton,
  handleLeaderboardCommand,
  handlePrefixMessage,
  handlePrivacyButton,
  handleProfileThemeSelectMenu,
  handleSwapButton,
  handleTitleSelectMenu,
  handleUseFrameSelectMenu,
  parsePrefixCommand,
} from "./discordHandlers";
import { addWishlistTx } from "./economyService";
import {
  DROP_PARTY_COST_GOLD,
  DROP_PARTY_GOLD_BONUS,
  clearChannelChatActivityForTests,
  recordChannelChatActivity,
  settleExpiredGiveawaysTx,
} from "./giveawayRainService";
import {
  getUserCodexOverview,
  getUserPrivacySettings,
  getUserProfileCustomization,
} from "./codexProfileService";
import {
  buildInviteLogEmbed,
  diffInviteSnapshots,
  recordGuildInviteJoinTx,
} from "./inviteTrackerService";
import { PROFILE_CARD_H, PROFILE_CARD_W } from "./profileCardRenderer";

function seedCard(
  db: ReturnType<typeof openKageraDatabase>,
  ownerId: string,
  code: string,
  characterId: string,
  printNumber: number,
  stars: number,
  now: number
): void {
  ensureUserExists(db, ownerId, now);
  db.prepare(
    `INSERT INTO cards (code, owner_id, character_id, print_number, stars, is_natural_mint, dropped_at, grabbed_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(code, ownerId, characterId, printNumber, stars, now, now);
}

test("Interactive Giveaways (kgiveaway): card & Gold escrow, Join button, host block, cancel refund & auto winner settlement", async () => {
  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const host = "500000000000000001";
  const entrant1 = "500000000000000002";
  const entrant2 = "500000000000000003";

  assert.deepEqual(parsePrefixCommand("kgw k7m 10m", "k"), {
    command: "giveaway",
    args: "k7m 10m",
  });

  seedCard(db, host, "gwc1", "gojo", 3, 5, now);
  addItemQty(db, host, "gold", 3000);

  // 1. Host creates a card giveaway -> escrowed against burning
  const cardGw = await handlePrefixMessage(db, host, "kgiveaway gwc1 5m", {
    guildId: "g1",
    channelId: "ch1",
    now,
  });
  assert.ok(cardGw?.giveawayId);
  assert.throws(() => burnCardsTx(db, host, ["gwc1"], now), /Giveaway/i);

  // Host cannot enter own giveaway
  const hostJoin = handleGiveawayButton(
    db,
    host,
    `${GIVEAWAY_BUTTON_PREFIX}:join:${cardGw.giveawayId}`,
    now + 1000
  );
  assert.equal(hostJoin.ok, false);

  // Entrants join
  const j1 = handleGiveawayButton(
    db,
    entrant1,
    `${GIVEAWAY_BUTTON_PREFIX}:join:${cardGw.giveawayId}`,
    now + 2000
  );
  assert.equal(j1.ok, true);
  const j2 = handleGiveawayButton(
    db,
    entrant2,
    `${GIVEAWAY_BUTTON_PREFIX}:join:${cardGw.giveawayId}`,
    now + 3000
  );
  assert.equal(j2.ok, true);

  // Settle after 5m -> entrant2 wins when randomFn returns 0.75
  const settled = settleExpiredGiveawaysTx(db, now + 6 * 60_000, () => 0.75);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].status, "completed");
  assert.equal(settled[0].winnerId, entrant2);
  assert.equal(getCardByCode(db, "gwc1")?.ownerId, entrant2);

  // 2. Gold giveaway cancelled by host refunds Gold atomically
  const goldGw = await handlePrefixMessage(db, host, "kgw 1000g 10m", {
    guildId: "g1",
    channelId: "ch1",
    now: now + 7 * 60_000,
  });
  assert.ok(goldGw?.giveawayId);
  assert.equal(getItemQty(db, host, "gold"), 2000);

  const cancelled = handleGiveawayButton(
    db,
    host,
    `${GIVEAWAY_BUTTON_PREFIX}:cancel:${goldGw.giveawayId}`,
    now + 7 * 60_000 + 500
  );
  assert.equal(cancelled.ok, true);
  assert.equal(getItemQty(db, host, "gold"), 3000);

  db.close();
});

test("Series Completion Codex (kcodex): tracks progress, completes series, awards Gold/Tickets & Series Master title", async () => {
  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const user = "600000000000000001";

  // Pick a compact non-limited series from CHARACTERS (2-4 characters) to complete deterministically
  const bySeries = new Map<string, string[]>();
  for (const ch of CHARACTERS) {
    if (ch.limitedEdition) continue;
    const list = bySeries.get(ch.series) ?? [];
    list.push(ch.id);
    bySeries.set(ch.series, list);
  }
  const targetEntry = Array.from(bySeries.entries()).find(([, ids]) => ids.length >= 2 && ids.length <= 4);
  assert.ok(targetEntry, "Expected a 2-4 character series in roster");
  const [seriesName, charIds] = targetEntry;

  // Own all but 1 -> shows in progress
  for (let i = 0; i < charIds.length - 1; i++) {
    seedCard(db, user, `cdx${i}`, charIds[i], i + 1, 4, now);
  }
  const midOverview = getUserCodexOverview(db, user);
  assert.equal(midOverview.completedSeries, 0);
  assert.ok(midOverview.inProgress.some((s) => s.series === seriesName));

  // Own the final character -> completed & ready to claim
  seedCard(db, user, `cdxlast`, charIds[charIds.length - 1], 9, 5, now);
  const doneOverview = getUserCodexOverview(db, user);
  assert.equal(doneOverview.completedSeries, 1);
  assert.equal(doneOverview.unclaimedCompleted.length, 1);

  const claimReply = await handlePrefixMessage(db, user, "kcodex claim", { now });
  assert.ok(claimReply);
  assert.match(claimReply.embed.toJSON().description ?? "", /Master/i);
  assert.ok(getItemQty(db, user, "gold") >= 200);
  // Strict Ticket Law: Codex pays Ink Essence & 4★ Dust (0 Tickets!)
  assert.equal(getItemQty(db, user, "tickets"), 0);
  assert.ok(getItemQty(db, user, "ink_essence") >= 20);
  assert.ok(getItemQty(db, user, "dust_4") >= 10);

  // Double-claim is rejected cleanly
  const dupClaim = await handlePrefixMessage(db, user, "kcodex claim", { now: now + 1000 });
  assert.equal(dupClaim?.ephemeral, true);

  db.close();
});

test("Profile Customization (ktitle, kbio, ktheme / kprofile theme): unlocks, equips & renders all heirloom backdrops", async () => {
  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const user = "700000000000000001";
  ensureUserExists(db, user, now);
  addItemQty(db, user, "gold", 10000);

  // Server Booster auto-unlocks Server Booster title on ktitle
  const titleMenu = await handlePrefixMessage(db, user, "ktitle", {
    isServerBooster: true,
    now,
  });
  assert.ok(titleMenu?.selectMenu);
  const equipped = handleTitleSelectMenu(
    db,
    user,
    titleMenu.selectMenu.customId,
    "Server Booster",
    { isServerBooster: true, now }
  );
  assert.equal(equipped.ok, true);

  // Set bio
  const bioReply = await handlePrefixMessage(db, user, "kbio Chasing Gojo #1", { now });
  assert.ok(bioReply);
  assert.match(bioReply.embed.toJSON().description ?? "", /Chasing Gojo #1/);

  // Buy & equip Obsidian Wax via kprofile theme menu
  const themeMenu = await handlePrefixMessage(db, user, "kprofile theme", { now });
  assert.ok(themeMenu?.selectMenu);
  const bought = handleProfileThemeSelectMenu(
    db,
    user,
    themeMenu.selectMenu.customId,
    "obsidian_wax",
    now
  );
  assert.equal(bought.ok, true);
  assert.equal(getItemQty(db, user, "gold"), 8500);

  const custom = getUserProfileCustomization(db, user);
  assert.equal(custom.activeTitle, "Server Booster");
  assert.equal(custom.bio, "Chasing Gojo #1");
  assert.equal(custom.activeTheme.id, "obsidian_wax");

  // Render kprofile PNG with new theme + title + bio
  const profReply = await handlePrefixMessage(db, user, "kprofile", {
    targetDisplayName: "owa",
    allowRemoteAutoFetch: false,
    now,
  });
  assert.ok(profReply?.attachment);
  const buf = profReply.attachment.buffer;
  assert.equal(buf.readUInt32BE(16), PROFILE_CARD_W);
  assert.equal(buf.readUInt32BE(20), PROFILE_CARD_H);

  db.close();
});

test("Server Rain (krain) & Drop Party (krain party): splits Gold across active chatters and boosts guild drops", async () => {
  const db = openKageraDatabase(":memory:");
  clearChannelChatActivityForTests();
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const host = "800000000000000001";
  const chatterA = "800000000000000002";
  const chatterB = "800000000000000003";
  const channelId = "ch_rain_1";
  const guildId = "guild_rain_1";

  ensureUserExists(db, host, now);
  addItemQty(db, host, "gold", 3000);

  recordChannelChatActivity(channelId, chatterA, now - 60_000);
  recordChannelChatActivity(channelId, chatterB, now - 30_000);

  // Rain 500g across 2 active chatters -> 250g each
  const rainReply = await handlePrefixMessage(db, host, "krain 500g", {
    guildId,
    channelId,
    now,
  });
  assert.ok(rainReply);
  assert.match(rainReply.embed.toJSON().description ?? "", /\+250 Gold/);
  assert.equal(getItemQty(db, chatterA, "gold"), 250);
  assert.equal(getItemQty(db, chatterB, "gold"), 250);
  assert.equal(getItemQty(db, host, "gold"), 2500);

  // Start a 30m Server Drop Party
  const partyReply = await handlePrefixMessage(db, host, "krain party", {
    guildId,
    channelId,
    now,
  });
  assert.ok(partyReply);
  assert.match(partyReply.embed.toJSON().title ?? "", /Drop Party/i);
  assert.equal(getItemQty(db, host, "gold"), 2500 - DROP_PARTY_COST_GOLD);

  // Dropping during a Drop Party awards +50 Bonus Gold & shows Drop Party modifier
  const dropReply = await handlePrefixMessage(db, chatterA, "kd", {
    guildId,
    channelId,
    now: now + 5000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropReply);
  const dropDesc = dropReply.embed.toJSON().description ?? "";
  assert.match(dropDesc, /Drop Party/);
  assert.equal(getItemQty(db, chatterA, "gold"), 250 + DROP_PARTY_GOLD_BONUS);

  clearChannelChatActivityForTests();
  db.close();
});

test("Invite Tracker: diffs invite snapshots, deduplicates rejoins, flags <7d accounts & powers kinvites leaderboard", async () => {
  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const guildId = "g_inv_1";
  const inviter = "900000000000000001";
  const joinedValid = "900000000000000002";
  const joinedAlt = "900000000000000003";

  const before = new Map([
    ["abc123", { code: "abc123", inviterId: inviter, uses: 2 }],
  ]);
  const after = new Map([
    ["abc123", { code: "abc123", inviterId: inviter, uses: 3 }],
  ]);
  const matched = diffInviteSnapshots(before, after);
  assert.equal(matched?.code, "abc123");
  assert.equal(matched?.inviterId, inviter);

  // Record a valid invite (account > 7 days old)
  const r1 = recordGuildInviteJoinTx(db, {
    guildId,
    joinedUserId: joinedValid,
    inviterUserId: inviter,
    inviteCode: "abc123",
    accountCreatedAt: now - 90 * 24 * 60 * 60 * 1000,
    joinedAt: now,
  });
  assert.equal(r1.inserted, true);
  assert.equal(r1.isSuspiciousAlt, false);
  assert.equal(r1.inviterValidTotal, 1);

  // Rejoin by same user is deduplicated (does NOT increment count)
  const dup = recordGuildInviteJoinTx(db, {
    guildId,
    joinedUserId: joinedValid,
    inviterUserId: inviter,
    inviteCode: "abc123",
    accountCreatedAt: now - 90 * 24 * 60 * 60 * 1000,
    joinedAt: now + 60_000,
  });
  assert.equal(dup.inserted, false);
  assert.equal(dup.inviterValidTotal, 1);

  // Brand-new account (<7d) is flagged as suspicious alt
  const r2 = recordGuildInviteJoinTx(db, {
    guildId,
    joinedUserId: joinedAlt,
    inviterUserId: inviter,
    inviteCode: "abc123",
    accountCreatedAt: now - 2 * 24 * 60 * 60 * 1000,
    joinedAt: now + 120_000,
  });
  assert.equal(r2.isSuspiciousAlt, true);
  assert.equal(r2.inviterValidTotal, 1);
  assert.equal(r2.inviterSuspiciousTotal, 1);

  const logEmbed = buildInviteLogEmbed({
    joinedUserId: joinedAlt,
    joinedUsername: "freshalt",
    inviterUserId: inviter,
    inviteCode: "abc123",
    accountCreatedAt: now - 2 * 24 * 60 * 60 * 1000,
    isSuspiciousAlt: true,
    alreadyTracked: false,
    inviterValidTotal: 1,
  });
  assert.match(logEmbed.toJSON().description ?? "", /New Account/);

  // kinvites shows leaderboard cleanly (and kinv remains inventory!)
  assert.deepEqual(parsePrefixCommand("kinvites", "k"), { command: "invites" });
  assert.equal(parsePrefixCommand("kinv", "k")?.command, "inventory");

  const lbReply = await handlePrefixMessage(db, inviter, "kinvites", { guildId, now });
  assert.ok(lbReply);
  assert.match(lbReply.embed.toJSON().description ?? "", new RegExp(inviter));

  db.close();
});

test("Smart frame order (kframe/kuseframe), 1-click frame picker dropdown, kswap cosmetic transfer & kmostwished", async () => {
  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const user = "950000000000000001";
  const user2 = "950000000000000002";

  seedCard(db, user, "zx2qh", "gojo", 45, 4, now);
  seedCard(db, user, "low2", "gojo", 2, 5, now + 1000);
  addItemQty(db, user, "swap_orb", 2);

  // Give user 2 distinct unequipped frames
  db.prepare(
    `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at) VALUES (?, ?, 'frame', ?, ?)`
  ).run("frm_t1", user, "myth_qilin_azure_spirit", now);
  db.prepare(
    `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at) VALUES (?, ?, 'frame', ?, ?)`
  ).run("frm_t2", user, "myth_bloodmoon_wisteria", now);

  // 1. Reversed order `kframe Abyssal Azure Spirit zx2qh` works seamlessly!
  const reversedPreview = await handlePrefixMessage(db, user, "kframe Abyssal Azure Spirit zx2qh", {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.ok(reversedPreview);
  assert.notEqual(reversedPreview.ephemeral, true);
  assert.match(reversedPreview.embed.toJSON().title ?? "", /Abyssal Azure Spirit/i);

  // 2. Reversed order `kuseframe Abyssal Azure Spirit zx2qh` works seamlessly!
  const reversedUse = await handlePrefixMessage(db, user, "kuseframe Abyssal Azure Spirit zx2qh", {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.ok(reversedUse);
  assert.notEqual(reversedUse.ephemeral, true);
  assert.match(reversedUse.embed.toJSON().title ?? "", /Confirm Apply Frame/i);

  // 3. Running `kuseframe zx2qh` with 2+ unequipped frames opens 1-click dropdown picker!
  const pickerReply = await handlePrefixMessage(db, user, "kuseframe zx2qh", {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.ok(pickerReply?.selectMenu);
  assert.ok(pickerReply.selectMenu.customId.startsWith(`${USEFRAME_SELECT_PREFIX}:`));
  const picked = await handleUseFrameSelectMenu(
    db,
    user,
    pickerReply.selectMenu.customId,
    "frm_t1",
    { now, allowRemoteAutoFetch: false }
  );
  assert.equal(picked.ok, true);
  assert.match(picked.reply?.embed.toJSON().title ?? "", /Confirm Apply Frame/i);

  // 4. Equip frame + morph on zx2qh, then transfer cleanly to low2 via `kswap zx2qh low2`!
  db.prepare(`UPDATE cards SET frame_instance_id = 'frm_t1', morph_preset_id = 'pure_black' WHERE code = 'zx2qh'`).run();
  const swapPreview = await handlePrefixMessage(db, user, "kswap zx2qh low2", {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.ok(swapPreview?.buttons && swapPreview.buttons.length === 2);
  assert.ok(swapPreview.buttons[0].customId.startsWith(`${SWAP_BUTTON_PREFIX}:confirm:`));

  const swapped = await handleSwapButton(db, user, swapPreview.buttons[0].customId, {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.equal(swapped.ok, true);
  assert.equal(getItemQty(db, user, "swap_orb"), 1);
  assert.equal(getCardByCode(db, "low2")?.card.frameInstanceId, "frm_t1");
  assert.equal(getCardByCode(db, "low2")?.card.cosmetics.morph, "pure_black");
  assert.equal(getCardByCode(db, "zx2qh")?.card.frameInstanceId, null);

  // 5. Most-Wishlisted rankings (`kmostwished` / `kmw` / `kwl top`)
  addWishlistTx(db, user, "gojo", now);
  addWishlistTx(db, user2, "gojo", now);
  addWishlistTx(db, user, "sukuna", now);

  assert.deepEqual(parsePrefixCommand("kmw", "k"), { command: "mostwished" });
  assert.deepEqual(parsePrefixCommand("kwl top", "k"), { command: "mostwished" });

  const mwReply = await handlePrefixMessage(db, user, "kmostwished", { now });
  assert.ok(mwReply);
  const mwDesc = mwReply.embed.toJSON().description ?? "";
  assert.match(mwDesc, /Satoru Gojo/);
  assert.match(mwDesc, /♥ \*\*2\*\*/);

  db.close();
});

test("Advance Christmas Tester Exclusive: kevent 🎄 tab locks until exact 12:00 AM midnight, grants Arcane Jinx frame + Tester title & auto-grants midnight titles", async () => {
  const { FRAME_RELICS } = await import("../web/engine/frameGacha");
  const {
    TESTER_XMAS_EXPIRES_AT,
    TESTER_XMAS_SNAPSHOT_IDS,
    TESTER_XMAS_UNLOCK_AT,
    grantTesterMidnightTitlesBatchTx,
    hasDispatchedTesterMidnightRoles,
    markTesterMidnightRolesDispatched,
  } = await import("./codexProfileService");
  const { handleWeeklyEventTabButton } = await import("./discordEventValueHandlers");

  assert.equal(TESTER_XMAS_SNAPSHOT_IDS.length, 38);
  assert.equal(new Set(TESTER_XMAS_SNAPSHOT_IDS).size, 38);

  for (const relic of FRAME_RELICS) {
    assert.equal(
      relic.pool.some((entry) => entry.frameId === "lim_arcane_jinx"),
      false,
      `lim_arcane_jinx must NEVER be in ${relic.id}`
    );
  }

  const db = openKageraDatabase(":memory:");
  const beforeMidnight = TESTER_XMAS_UNLOCK_AT - 60_000; // 11:59 PM Dec 24
  const atMidnight = TESTER_XMAS_UNLOCK_AT; // Exact 12:00:00 AM Dec 25 (UTC+8)
  const testerUser = "960000000000000001";
  const regularUser = "960000000000000002";

  // 1. kevent shows 🎄 button, and clicking 🎄 before midnight shows heartfelt message + locked claim button!
  const ev = await handlePrefixMessage(db, testerUser, "kevent", { now: beforeMidnight });
  assert.ok(ev?.buttons?.some((b) => b.label === "🎄"));
  const xmasBtn = ev!.buttons!.find((b) => b.label === "🎄")!;
  const xmasBefore = handleWeeklyEventTabButton(db, testerUser, xmasBtn.customId, { now: beforeMidnight });
  assert.equal(xmasBefore.ok, true);
  assert.match(xmasBefore.reply?.embed.toJSON().description ?? "", /dedicating this limited Jinx frame/i);
  assert.match(xmasBefore.reply?.embed.toJSON().description ?? "", /Unlocks at/i);
  const claimBtnBefore = xmasBefore.reply?.buttons?.find((b) => b.customId.endsWith(":claim_xmas"));
  assert.equal(claimBtnBefore?.disabled, true);

  // Early claim attempt before 12:00 AM is blocked even for testers!
  const earlyClaim = await handlePrefixMessage(db, testerUser, "ktester", { isTesterRole: true, now: beforeMidnight });
  assert.ok(earlyClaim);
  assert.match(earlyClaim.embed.toJSON().description ?? "", /unlocks at \*\*12:00 AM\*\*/i);

  // 2. At exact 12:00 AM midnight: auto-title batch grants "Tester" to role holders once!
  const batch1 = grantTesterMidnightTitlesBatchTx(db, [testerUser], atMidnight);
  assert.equal(batch1.alreadyDispatched, false);
  assert.equal(batch1.grantedCount, 1);
  const batch2 = grantTesterMidnightTitlesBatchTx(db, [testerUser], atMidnight + 1000);
  assert.equal(batch2.alreadyDispatched, true);

  // 3. At 12:00 AM: 🎄 tab unlocks Claim button!
  const xmasAtMidnight = handleWeeklyEventTabButton(db, testerUser, xmasBtn.customId, { now: atMidnight });
  const claimBtnAtMidnight = xmasAtMidnight.reply?.buttons?.find((b) => b.customId.endsWith(":claim_xmas"));
  assert.equal(claimBtnAtMidnight?.disabled, false);

  // Non-tester is still rejected at midnight
  const denied = await handlePrefixMessage(db, regularUser, "ktester", { isTesterRole: false, now: atMidnight });
  assert.ok(denied);
  assert.match(denied.embed.toJSON().title ?? "", /Tester Exclusive/i);

  // Tester role holder claims 1x Arcane Jinx frame + Tester title
  const claimed = await handlePrefixMessage(db, testerUser, "ktester", { isTesterRole: true, now: atMidnight });
  assert.ok(claimed);
  assert.match(claimed.embed.toJSON().title ?? "", /Advance Christmas Gift Claimed/i);
  assert.match(claimed.embed.toJSON().description ?? "", /Arcane · Jinx/);
  assert.match(claimed.embed.toJSON().description ?? "", /✦ Tester/);
  assert.ok(claimed.attachment?.buffer && claimed.attachment.buffer.byteLength > 10_000);

  const countAfterFirst = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM cosmetic_instances WHERE owner_id = ? AND preset_id = 'lim_arcane_jinx'`)
      .get(testerUser) as { c: number }
  ).c;
  assert.equal(countAfterFirst, 1);

  // Second claim is idempotent (never duplicates frame!)
  const second = await handlePrefixMessage(db, testerUser, "ktester", { isTesterRole: true, now: atMidnight + 5000 });
  assert.ok(second);
  assert.match(second.embed.toJSON().description ?? "", /already claimed/i);

  // Title visible in ktitle as "Tester"
  const titleReply = await handlePrefixMessage(db, testerUser, "ktitle", { isTesterRole: true, now: atMidnight + 6000 });
  assert.ok(titleReply);
  assert.match(titleReply.embed.toJSON().description ?? "", /\*\*Tester\*\*/);

  // 4. At exact Jan 2, 2027 12:00 AM (UTC+8): unclaimed testers are blocked, button locks & hides from kevent!
  const lateTester = "960000000000000003";
  const expiredClaim = await handlePrefixMessage(db, lateTester, "ktester", {
    isTesterRole: true,
    now: TESTER_XMAS_EXPIRES_AT,
  });
  assert.ok(expiredClaim);
  assert.match(expiredClaim.embed.toJSON().description ?? "", /expired/i);

  const xmasExpired = await handlePrefixMessage(db, lateTester, "kevent xmas", {
    now: TESTER_XMAS_EXPIRES_AT,
  });
  const expiredBtn = xmasExpired?.buttons?.find((b) => b.customId.endsWith(":claim_xmas"));
  assert.equal(expiredBtn?.disabled, true);
  assert.match(expiredBtn?.label ?? "", /Expired/i);

  const evAfterExpiry = await handlePrefixMessage(db, lateTester, "kevent", {
    now: TESTER_XMAS_EXPIRES_AT,
  });
  assert.equal(evAfterExpiry?.buttons?.some((b) => b.label === "🎄"), false);

  // Already-claimed tester still gets clean idempotent status after expiry
  const alreadyAfterExpiry = await handlePrefixMessage(db, testerUser, "ktester", {
    isTesterRole: true,
    now: TESTER_XMAS_EXPIRES_AT + 1000,
  });
  assert.match(alreadyAfterExpiry?.embed.toJSON().description ?? "", /already claimed/i);

  // 5. Locked 38-member snapshot member can claim at exact 12:00 AM immediately even before Discord finishes role add
  const snapMember = TESTER_XMAS_SNAPSHOT_IDS[0];
  const snapClaim = await handlePrefixMessage(db, snapMember, "ktester", {
    isTesterRole: false,
    now: atMidnight,
  });
  assert.match(snapClaim?.embed.toJSON().title ?? "", /Advance Christmas Gift Claimed/i);

  // Midnight role dispatch guard is idempotent
  assert.equal(hasDispatchedTesterMidnightRoles(db), false);
  markTesterMidnightRolesDispatched(db, atMidnight);
  assert.equal(hasDispatchedTesterMidnightRoles(db), true);

  db.close();
});

test("Power Filters for kc, Smart Safe Multi-Burn (kmb dupes), Saved Duel Loadouts (kteam) & 1-Click Rematch", async () => {
  const {
    DUEL_REMATCH_BUTTON_PREFIX,
    TEAM_ACTION_BUTTON_PREFIX,
    handleDuelActionButton,
    handleDuelRematchButton,
    handleMultiBurnButton,
    handleTeamActionButton,
  } = await import("./discordHandlers");
  const { draftDuelSquad, getSavedDuelTeam } = await import("./gameplayService");

  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 25, 13, 30, 0);
  const p1 = "970000000000000001";
  const p2 = "970000000000000002";

  // Seed diverse cards for p1
  // Gojo: best copy (#50 5★), low-print (#18 3★), locked (#60 2★), morphed (#70 2★), OG 3-char (#75 1★), and 2 normal unsafe junk dupes (#80 2★, #90 3★)
  seedCard(db, p1, "goj5s", "gojo", 50, 5, now);
  seedCard(db, p1, "gojlp", "gojo", 18, 3, now + 100);
  seedCard(db, p1, "gojlk", "gojo", 60, 2, now + 200);
  db.prepare(`UPDATE cards SET is_locked = 1 WHERE code = 'gojlk'`).run();
  seedCard(db, p1, "gojmp", "gojo", 70, 2, now + 300);
  db.prepare(`UPDATE cards SET morph_preset_id = 'pure_black' WHERE code = 'gojmp'`).run();
  seedCard(db, p1, "og1", "gojo", 75, 1, now + 350);
  seedCard(db, p1, "goj01", "gojo", 80, 2, now + 400);
  seedCard(db, p1, "goj02", "gojo", 90, 3, now + 500);

  // Sukuna: wishlisted character with 2 copies (both MUST be protected by wishlisted shield!)
  addWishlistTx(db, p1, "sukuna", now);
  seedCard(db, p1, "suk01", "sukuna", 40, 4, now + 600);
  seedCard(db, p1, "suk02", "sukuna", 120, 1, now + 700);

  // Igris: 2 copies, second one framed (MUST be protected!) + third one junk dupe (#200 1★)
  seedCard(db, p1, "igr01", "igris", 5, 5, now + 800);
  seedCard(db, p1, "igr02", "igris", 95, 2, now + 900);
  db.prepare(
    `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at) VALUES ('frm_ig', ?, 'frame', 'lim_arcane_jinx', ?)`
  ).run(p1, now);
  db.prepare(`UPDATE cards SET frame_instance_id = 'frm_ig' WHERE code = 'igr02'`).run();
  seedCard(db, p1, "igr03", "igris", 200, 1, now + 1000);

  // Unique single card (not a dupe)
  seedCard(db, p1, "nar01", "naruto", 300, 1, now + 1100);

  // 1. Power filters on `kc`: s:5, p<20, dupes, framed, morphed, wl, sort:effort
  const s5 = await handlePrefixMessage(db, p1, "kc s:5", { now });
  assert.match(s5?.embed.toJSON().title ?? "", /5★ · 2/);

  const p20 = await handlePrefixMessage(db, p1, "kc p<20", { now });
  assert.match(p20?.embed.toJSON().title ?? "", /p<20 · 2/);

  const framed = await handlePrefixMessage(db, p1, "kc framed", { now });
  assert.match(framed?.embed.toJSON().description ?? "", /\[igr02\]/);
  assert.match(framed?.embed.toJSON().title ?? "", /Framed · 1/);

  const morphed = await handlePrefixMessage(db, p1, "kc morphed", { now });
  assert.match(morphed?.embed.toJSON().description ?? "", /\[gojmp\]/);

  const wlCol = await handlePrefixMessage(db, p1, "kc wl", { now });
  assert.match(wlCol?.embed.toJSON().title ?? "", /Wishlisted · 2/);

  const dupesCol = await handlePrefixMessage(db, p1, "kc dupes sort:effort", { now });
  assert.match(dupesCol?.embed.toJSON().title ?? "", /Dupes · 12/);
  assert.match(dupesCol?.embed.toJSON().description ?? "", /Eff\*\*/);
  assert.doesNotMatch(dupesCol?.embed.toJSON().description ?? "", /\[nar01\]/);

  // 2. Smart Safe Multi-Burn (`kmb dupes`): ONLY melts goj01, goj02, igr03 (3 cards)! Protects everything else (incl. 3-char OG)!
  const mbReply = await handlePrefixMessage(db, p1, "kmb dupes", { now });
  assert.ok(mbReply?.buttons && mbReply.buttons.length === 2);
  assert.match(mbReply.embed.toJSON().title ?? "", /Safe Burn · 3 Dupes/);
  const mbDesc = mbReply.embed.toJSON().description ?? "";
  assert.match(mbDesc, /\[goj01\]/);
  assert.match(mbDesc, /\[goj02\]/);
  assert.match(mbDesc, /\[igr03\]/);
  // Auto-protected cards MUST NOT appear in burn list:
  for (const safeCode of ["goj5s", "gojlp", "gojlk", "gojmp", "og1", "suk01", "suk02", "igr01", "igr02", "nar01"]) {
    assert.doesNotMatch(mbDesc, new RegExp(`\\[${safeCode}\\]`), `Safe card [${safeCode}] must be protected!`);
  }

  // Confirm burn executes cleanly and removes ONLY those 3 dupes
  const confirmed = handleMultiBurnButton(db, p1, mbReply.buttons[0].customId, now + 2000);
  assert.equal(confirmed.ok, true);
  assert.equal(getCardByCode(db, "goj01"), null);
  assert.equal(getCardByCode(db, "goj02"), null);
  assert.equal(getCardByCode(db, "igr03"), null);
  assert.ok(getCardByCode(db, "gojlp"));
  assert.ok(getCardByCode(db, "gojmp"));
  assert.ok(getCardByCode(db, "og1"));
  assert.ok(getCardByCode(db, "suk02"));
  assert.ok(getCardByCode(db, "igr02"));

  // 3. Saved Duel Loadouts (`kteam`) + SQLite persistence + draftDuelSquad priority
  assert.deepEqual(parsePrefixCommand("kteam set nar01 gojlk suk01", "k"), {
    command: "team",
    args: "set nar01 gojlk suk01",
  });
  const saveTeam = await handlePrefixMessage(db, p1, "kteam set nar01 gojlk suk01", { now });
  assert.ok(saveTeam);
  assert.match(saveTeam.embed.toJSON().title ?? "", /Saved Duel Loadout · 3\/3/);
  assert.ok(saveTeam.buttons?.some((b) => b.customId.startsWith(`${TEAM_ACTION_BUTTON_PREFIX}:`)));

  const loadedTeam = getSavedDuelTeam(db, p1, now);
  assert.deepEqual(loadedTeam.savedCodes, ["nar01", "gojlk", "suk01"]);

  // Even though igr01 (#5 5★) has much higher Effort, draftDuelSquad MUST use saved kteam Slot 1 (nar01) for 1v1 and [nar01, gojlk, suk01] for 3v3!
  const squad1v1 = draftDuelSquad(db, p1, "1v1", now);
  assert.equal(squad1v1[0].code, "nar01");
  const squad3v3 = draftDuelSquad(db, p1, "3v3", now);
  assert.deepEqual(
    squad3v3.map((c) => c.code),
    ["nar01", "gojlk", "suk01"]
  );

  // 4. 1-Click [Rematch] button on kduel Victory/Defeat result screen (PvP + escrow wager preserved!)
  seedCard(db, p2, "p2a", "gojo", 10, 4, now);
  seedCard(db, p2, "p2b", "sukuna", 11, 4, now);
  seedCard(db, p2, "p2c", "igris", 12, 4, now);
  addItemQty(db, p1, "gold", 5000);
  addItemQty(db, p2, "gold", 5000);

  const duelChallenge = await handlePrefixMessage(db, p1, `kduel <@${p2}> 1v1 500g`, {
    now: now + 5000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(duelChallenge?.buttons);
  const acceptBtn = duelChallenge.buttons.find((b) => b.customId.endsWith(":accept"))!;
  const resolved = await handleDuelActionButton(db, p2, acceptBtn.customId, {
    now: now + 6000,
    allowRemoteAutoFetch: false,
    randomFn: () => 0.42,
  });
  assert.equal(resolved.ok, true);
  const rematchBtn = resolved.reply?.delayedFinalReply?.buttons?.find((b) =>
    b.customId.startsWith(`${DUEL_REMATCH_BUTTON_PREFIX}:`)
  );
  assert.ok(rematchBtn, "Final Victory/Defeat embed must attach a 1-click Rematch button!");
  assert.match(rematchBtn.label, /Rematch.*500g/i);

  // Outsider cannot click Rematch
  const outsiderAttempt = await handleDuelRematchButton(db, "999999999999999999", rematchBtn.customId, {
    now: now + 60_000,
    allowRemoteAutoFetch: false,
  });
  assert.equal(outsiderAttempt.ok, false);

  // p2 clicks Rematch (after cooldown) -> immediately creates a fresh 1v1 500g challenge back to p1!
  const rematchStarted = await handleDuelRematchButton(db, p2, rematchBtn.customId, {
    now: now + 60_000,
    allowRemoteAutoFetch: false,
  });
  assert.equal(rematchStarted.ok, true);
  assert.match(rematchStarted.reply?.embed.toJSON().title ?? "", /Wager Duel Challenge · 1V1 \(500g\)/i);
  assert.ok(rematchStarted.reply?.buttons?.some((b) => b.customId.endsWith(":accept")));

  // Clear Loadout button resets back to auto-strongest
  const clearBtn = saveTeam.buttons!.find((b) => b.customId.endsWith(":clear"))!;
  const cleared = handleTeamActionButton(db, p1, clearBtn.customId, now + 65_000);
  assert.equal(cleared.ok, true);
  assert.equal(getSavedDuelTeam(db, p1, now + 65_000).savedCodes.length, 0);

  db.close();
});

test("Player Privacy System (kprivate): toggles, @user blocks, granular kui masking, anonymous klb & live button guards", async () => {
  const db = openKageraDatabase(":memory:");
  const owner = "444444444444444444";
  const viewer = "555555555555555555";
  const now = 1_767_800_000_000;

  ensureUserExists(db, owner, now);
  ensureUserExists(db, viewer, now);
  addItemQty(db, owner, "gold", 88_888);
  seedCard(db, owner, "prv01", "gojo", 3, 5, now);
  seedCard(db, owner, "prv02", "igris", 7, 5, now + 100);
  addWishlistTx(db, owner, "gojo", now);
  await handlePrefixMessage(db, owner, "kalbum auto", { now, allowRemoteAutoFetch: false });

  // 1. Default is Public: viewer can inspect owner's inventory, collection, wishlist, userinfo, profile, album, rank
  const pubInv = await handlePrefixMessage(db, viewer, `kinv <@${owner}>`, { now });
  assert.ok(pubInv);
  assert.match(pubInv.embed.toJSON().description ?? "", /88,888/);
  const pubInvMaterialsBtn = pubInv.buttons!.find((b) => b.label === "Materials")!;

  const pubCol = await handlePrefixMessage(db, viewer, `kc <@${owner}>`, { now });
  assert.ok(pubCol);
  assert.match(pubCol.embed.toJSON().description ?? "", /prv01/);
  const pubColSortBtn = pubCol.buttonRows![0].find((b) => b.label === "Sort: Stars")!;

  const pubWl = await handlePrefixMessage(db, viewer, `kwl <@${owner}>`, { now });
  assert.ok(pubWl);
  assert.match(pubWl.embed.toJSON().description ?? "", /Satoru Gojo/i);

  // 2. Open kprivate panel & click Inventory + Collection toggle buttons (1-click)
  const panel = await handlePrefixMessage(db, owner, "kprivate", { now });
  assert.ok(panel?.buttonRows);
  assert.equal(panel.ephemeral, true);
  assert.equal(panel.buttonRows.length, 2);

  const invBtn = panel.buttonRows[0].find((b) => b.customId === `${PRIVACY_BUTTON_PREFIX}:${owner}:inventory`)!;
  const colBtn = panel.buttonRows[0].find((b) => b.customId === `${PRIVACY_BUTTON_PREFIX}:${owner}:collection`)!;
  const allPrivBtn = panel.buttonRows[1].find((b) => b.customId === `${PRIVACY_BUTTON_PREFIX}:${owner}:all_private`)!;
  const allPubBtn = panel.buttonRows[1].find((b) => b.customId === `${PRIVACY_BUTTON_PREFIX}:${owner}:all_public`)!;

  // Outsider cannot click owner's privacy toggles
  const outsiderClick = handlePrivacyButton(db, viewer, invBtn.customId, now);
  assert.equal(outsiderClick.ok, false);

  const toggledInv = handlePrivacyButton(db, owner, invBtn.customId, now);
  assert.equal(toggledInv.ok, true);
  const toggledCol = handlePrivacyButton(db, owner, colBtn.customId, now);
  assert.equal(toggledCol.ok, true);

  const privState = getUserPrivacySettings(db, owner);
  assert.equal(privState.hideInventory, true);
  assert.equal(privState.hideCollection, true);
  assert.equal(privState.hideProfile, false);

  // 3. Viewer is now blocked on kinv @owner, kc @owner, AND even stale tab/sort buttons from earlier!
  const blockedInv = await handlePrefixMessage(db, viewer, `kinv <@${owner}>`, { now });
  assert.match(blockedInv?.embed.toJSON().title ?? "", /Private Inventory/);
  assert.doesNotMatch(blockedInv?.embed.toJSON().description ?? "", /88,888/);

  const staleInvTab = handleInventoryTabButton(db, viewer, pubInvMaterialsBtn.customId, now);
  assert.equal(staleInvTab.ok, true);
  assert.match(staleInvTab.reply?.embed.toJSON().title ?? "", /Private Inventory/);

  const blockedCol = await handlePrefixMessage(db, viewer, `kc <@${owner}>`, { now });
  assert.match(blockedCol?.embed.toJSON().title ?? "", /Private Collection/);
  assert.doesNotMatch(blockedCol?.embed.toJSON().description ?? "", /prv01/);

  const staleColSort = handleCollectionNavButton(db, viewer, pubColSortBtn.customId, now);
  assert.equal(staleColSort.ok, true);
  assert.match(staleColSort.reply?.embed.toJSON().title ?? "", /Private Collection/);

  // 4. Granular kui masking: Profile is still Public, so kui @owner opens, but masks Cards & Wallet as Private!
  const maskedUi = await handlePrefixMessage(db, viewer, `kui <@${owner}>`, { now });
  assert.ok(maskedUi);
  assert.match(maskedUi.embed.toJSON().title ?? "", /User Info/);
  assert.match(maskedUi.embed.toJSON().description ?? "", /Cards: \*\*Private\*\*/);
  assert.match(maskedUi.embed.toJSON().description ?? "", /Wallet: \*\*Private\*\*/);
  assert.doesNotMatch(maskedUi.embed.toJSON().description ?? "", /88,888/);

  // Owner can still inspect their own inventory & collection, marked ephemeral for slash commands
  const selfInv = await handlePrefixMessage(db, owner, "kinv", { now });
  assert.equal(selfInv?.ephemeral, true);
  assert.match(selfInv?.embed.toJSON().description ?? "", /88,888/);
  assert.match(selfInv?.embed.toJSON().footer?.text ?? "", /Private/);

  const selfCol = await handlePrefixMessage(db, owner, "kc", { now });
  assert.equal(selfCol?.ephemeral, true);
  assert.match(selfCol?.embed.toJSON().description ?? "", /prv01/);

  // 5. Private All locks Profile, Wishlist, Album, Rank, and hides owner on klb as Anonymous Collector
  const setAllPriv = handlePrivacyButton(db, owner, allPrivBtn.customId, now);
  assert.equal(setAllPriv.ok, true);

  const blockedWl = await handlePrefixMessage(db, viewer, `kwl <@${owner}>`, { now });
  assert.match(blockedWl?.embed.toJSON().title ?? "", /Private Wishlist/);

  const blockedUi = await handlePrefixMessage(db, viewer, `kui <@${owner}>`, { now });
  assert.match(blockedUi?.embed.toJSON().title ?? "", /Private Profile/);

  const blockedProf = await handlePrefixMessage(db, viewer, `kprofile <@${owner}>`, {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.match(blockedProf?.embed.toJSON().title ?? "", /Private Profile/);
  assert.equal(blockedProf?.attachment, undefined);

  const blockedAlb = await handlePrefixMessage(db, viewer, `kalbum <@${owner}>`, {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.match(blockedAlb?.embed.toJSON().title ?? "", /Private Album/);
  assert.equal(blockedAlb?.attachment, undefined);

  const blockedRank = await handlePrefixMessage(db, viewer, `krank <@${owner}>`, {
    now,
    guildId: "g1",
    allowRemoteAutoFetch: false,
  });
  assert.match(blockedRank?.embed.toJSON().title ?? "", /Private Profile/);
  assert.equal(blockedRank?.attachment, undefined);

  // Leaderboard masks owner as Anonymous Collector for other viewers, and shows (You) for owner
  const lbForViewer = handleLeaderboardCommand(db, viewer, "gold", now);
  assert.match(lbForViewer.embed.toJSON().description ?? "", /Anonymous Collector/);
  assert.doesNotMatch(lbForViewer.embed.toJSON().description ?? "", new RegExp(owner));

  const lbForOwner = handleLeaderboardCommand(db, owner, "gold", now);
  assert.match(lbForOwner.embed.toJSON().description ?? "", /Anonymous Collector\* \(You\)/);

  // 6. Public All restores full visibility
  const setAllPub = handlePrivacyButton(db, owner, allPubBtn.customId, now);
  assert.equal(setAllPub.ok, true);
  const restoredInv = await handlePrefixMessage(db, viewer, `kinv <@${owner}>`, { now });
  assert.match(restoredInv?.embed.toJSON().description ?? "", /88,888/);

  db.close();
});

test("Unreleased #upcoming-cards (rias_gremory, senju_kawarasagi, hakari, etc.) never spawn in Black Market & auto-sanitize stale slots", () => {
  const db = openKageraDatabase(":memory:");
  const beforeRelease = Date.UTC(2026, 11, 26, 6, 30, 0); // Dec 26, 2026 (all 7 upcoming cards are locked!)
  const lockedUpcoming = [
    "rias_gremory",
    "senju_kawarasagi",
    "kinji_hakari",
    "yoruichi_shihouin",
    "michael_kaiser",
    "esdeath",
    "pain_nagato",
    "secre_swallowtail",
    "taro_sakamoto",
    "yoichi_nagumo",
    "rion_akao",
    "osaragi",
  ];
  for (const id of lockedUpcoming) {
    assert.equal(isCharacterReleased(id, beforeRelease), false, `${id} must be locked on Dec 26, 2026`);
  }

  // 1. Seed a stale unbid Black Market slot holding Rias Gremory -> getOrRefreshBlackMarketTx auto-sanitizes it!
  db.prepare(
    `INSERT INTO black_market_slots (
       id, cycle_id, slot_letter, slot_label, character_id, stars, print_number,
       frame_preset_id, aura_preset_id, currency, min_bid,
       current_bid, highest_bidder_id, bid_count, overtime_count,
       status, created_at, ends_at
     ) VALUES ('bm_stale_A', 'bm_stale', 'A', 'Sovereign Vault', 'rias_gremory', 5, 1,
               'azure_spirit', 'none', 'gems', 120, 0, NULL, 0, 0, 'active', ?, ?)`
  ).run(beforeRelease, beforeRelease + 3_600_000);

  const sanitized = getOrRefreshBlackMarketTx(db, { now: beforeRelease });
  assert.equal(sanitized.slots.length, 1);
  assert.notEqual(sanitized.slots[0].characterId, "rias_gremory");
  assert.equal(isCharacterReleased(sanitized.slots[0].characterId, beforeRelease), true);

  // 2. Fresh Black Market cycles across 30 deterministic spawns NEVER include any unreleased upcoming card
  for (let i = 0; i < 30; i++) {
    db.prepare(`DELETE FROM black_market_slots`).run();
    let seed = 1001 + i * 7919;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const cycle = getOrRefreshBlackMarketTx(db, { now: beforeRelease, randomFn: rng });
    assert.equal(cycle.slots.length, 4);
    for (const slot of cycle.slots) {
      assert.equal(
        isCharacterReleased(slot.characterId, beforeRelease),
        true,
        `Black Market leaked unreleased card ${slot.characterId}`
      );
    }
  }

  db.close();
});

test("Hype Events Suite: The Cursed Crown (kcrown), 100-Drop Server Surge (ksurge), and Mythic Card Awakening (kawaken)", async () => {
  const {
    AWAKENING_TIERS,
    CROWN_CHAMPION_TITLE,
    CROWN_DEFENSE_BOUNTY_GOLD,
    CROWN_JACKPOT_GLASS_STARS,
    CROWN_JACKPOT_GOLD,
    CROWN_JACKPOT_TICKETS,
    CROWN_REIGN_DURATION_MS,
    SURGE_DROP_THRESHOLD,
    claimOrStealCursedCrownTx,
    getGuildCursedCrown,
    isActiveCursedCrownHolder,
    resolveSurgeEventTx,
    settleExpiredCursedCrownsTx,
    snatchSurgeCardTx,
    spawnSurgeEventTx,
  } = await import("./hypeEventsService");
  const {
    AWAKEN_BUTTON_PREFIX,
    CROWN_BUTTON_PREFIX,
    SURGE_SNATCH_BUTTON_PREFIX,
    buildReplyComponents,
    handleAwakenConfirmButton,
    handleCrownActionButton,
    handleSurgeSnatchButton,
  } = await import("./discordHandlers");
  const { computeCardStats } = await import("../web/engine/cardStats");
  const { claimDailyReward, performThreeCardDropTx, performWorkTx } = await import("./economyService");

  const db = openKageraDatabase(":memory:");
  const guildId = "1579637612216590439";
  const channelId = "1579637612216590999";
  const alice = "990000000000000001";
  const bob = "990000000000000002";
  const now = Date.UTC(2026, 11, 28, 10, 0, 0);

  // Seed cards so Alice & Bob can contest Crown & awaken Gojo
  seedCard(db, alice, "gojo1", "gojo", 1, 5, now - 10_000);
  seedCard(db, alice, "jin2", "jinwoo", 2, 5, now - 9_000);
  seedCard(db, alice, "suk3", "sukuna", 3, 5, now - 8_000);
  seedCard(db, bob, "weak1", "naruto_uzumaki", 400, 1, now - 7_000);

  // =========================================================================
  // 1. THE CURSED CROWN (kcrown)
  // =========================================================================
  const emptyCrownView = await handlePrefixMessage(db, alice, "kcrown", {
    guildId,
    guildName: "Kagera",
    channelId,
    now,
    allowRemoteAutoFetch: false,
  });
  assert.ok(emptyCrownView?.attachment?.buffer);
  assert.equal(emptyCrownView.attachment.buffer[0], 0x89); // valid PNG
  assert.ok(emptyCrownView.buttons && emptyCrownView.buttons.length > 0);
  assert.ok(emptyCrownView.buttons[0].customId.startsWith(`${CROWN_BUTTON_PREFIX}:steal:`));

  // Alice claims empty Throne via 1-click button
  const claimedBtn = await handleCrownActionButton(
    db,
    alice,
    emptyCrownView.buttons[0].customId,
    { guildId, guildName: "Kagera", channelId, now, allowRemoteAutoFetch: false }
  );
  assert.equal(claimedBtn.ok, true);
  assert.equal(isActiveCursedCrownHolder(db, alice, now), true);
  assert.equal(getGuildCursedCrown(db, guildId, now).holderId, alice);

  // Alice receives REAL +25% Gold bonus on Daily & Work while wearing Crown!
  const dailyWithCrown = claimDailyReward(db, alice, now);
  assert.ok(dailyWithCrown.crownBonusGold > 0, "Crown holder must earn +25% Daily Gold");

  // Assign Gojo to Job Board slot 1 and verify Work +25% Crown Gold
  db.prepare(
    `INSERT INTO job_board_slots (user_id, slot_index, card_code, assigned_at) VALUES (?, 0, 'gojo1', ?)`
  ).run(alice, now);
  const workWithCrown = performWorkTx(db, alice, now + 5000);
  assert.ok(workWithCrown.crownBonusGold > 0, "Crown holder must earn +25% Work Gold");

  // Alice's kd drop activates Crown 2× 5★ Luck!
  const dropWithCrown = performThreeCardDropTx(db, alice, {
    guildId,
    now: now + 10_000,
    randomFn: () => 0.05, // triggers 1/9 crown 5★ upgrade!
  });
  assert.equal(dropWithCrown.crownLuckActive, true);
  assert.equal(
    dropWithCrown.drop.every((slot) => slot.card.stars === 5),
    true,
    "Crown 2× 5★ luck must upgrade slots cleanly"
  );

  // Weak Bob challenges Alice -> Alice defends & wins +150g Defense Bounty!
  const goldBeforeDefense = getItemQty(db, alice, "gold");
  const defenseRes = claimOrStealCursedCrownTx(db, {
    guildId,
    challengerId: bob,
    channelId,
    now: now + 120_000,
    randomFn: () => 0.5,
  });
  assert.equal(defenseRes.kind, "defended");
  assert.equal(defenseRes.crown.holderId, alice);
  assert.equal(defenseRes.crown.defensesCount, 1);
  assert.equal(getItemQty(db, alice, "gold"), goldBeforeDefense + CROWN_DEFENSE_BOUNTY_GOLD);

  // After 24 hours, settleExpiredCursedCrownsTx pays 5,000g + 5 Tickets + 3 Glass Stars + Cursed Sovereign title!
  const goldBeforeJackpot = getItemQty(db, alice, "gold");
  const ticketsBeforeJackpot = getItemQty(db, alice, "tickets");
  const starsBeforeJackpot = getItemQty(db, alice, "glass_star_entity");
  const settled = settleExpiredCursedCrownsTx(db, now + CROWN_REIGN_DURATION_MS + 1000);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].winnerId, alice);
  assert.equal(settled[0].titleAwarded, CROWN_CHAMPION_TITLE);
  assert.equal(getItemQty(db, alice, "gold"), goldBeforeJackpot + CROWN_JACKPOT_GOLD);
  assert.equal(getItemQty(db, alice, "tickets"), ticketsBeforeJackpot + CROWN_JACKPOT_TICKETS);
  assert.equal(getItemQty(db, alice, "glass_star_entity"), starsBeforeJackpot + CROWN_JACKPOT_GLASS_STARS);
  const titleRow = db
    .prepare(`SELECT 1 FROM user_titles WHERE user_id = ? AND title = ?`)
    .get(alice, CROWN_CHAMPION_TITLE);
  assert.ok(titleRow, "Cursed Sovereign permanent title must be stored in SQLite");
  assert.equal(getGuildCursedCrown(db, guildId, now + CROWN_REIGN_DURATION_MS + 2000).reignNumber, 2);

  // =========================================================================
  // 2. 100-DROP SERVER SURGE ("HOT-POTATO SNATCH" BOSS DROP)
  // =========================================================================
  // Set guild progress to 99/100 so next kd drop hits exact 100/100 trigger!
  db.prepare(
    `INSERT INTO guild_surge_progress (guild_id, drops_since_surge, total_surges, last_surge_at)
     VALUES (?, ?, 0, 0)
     ON CONFLICT(guild_id) DO UPDATE SET drops_since_surge = excluded.drops_since_surge`
  ).run(guildId, SURGE_DROP_THRESHOLD - 1);

  const drop100 = await handlePrefixMessage(db, bob, "kd", {
    guildId,
    channelId,
    now: now + 200_000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(drop100);
  assert.equal(drop100.surgeTriggered, true, "Drop #100 must set surgeTriggered = true");

  // Spawn Surge -> strictly released character (NEVER leaks unreleased #upcoming-cards!)
  const surge = spawnSurgeEventTx(db, {
    guildId,
    channelId,
    now: now + 200_100,
    fuseDurationMs: 25_000,
  });
  assert.equal(surge.stars, 5);
  assert.equal(isCharacterReleased(surge.characterId, now + 200_100), true);

  // Alice snatches first, then Bob snatches it right out of her hands!
  const s1 = handleSurgeSnatchButton(
    db,
    alice,
    `${SURGE_SNATCH_BUTTON_PREFIX}:snatch:${surge.id}`,
    now + 202_000
  );
  assert.equal(s1.updatedSurge?.holderId, alice);
  assert.equal(s1.updatedSurge?.snatchCount, 1);

  // Alice cannot self-snatch
  assert.throws(() => snatchSurgeCardTx(db, surge.id, alice, now + 203_000));

  // Bob snatches it!
  const s2 = handleSurgeSnatchButton(
    db,
    bob,
    `${SURGE_SNATCH_BUTTON_PREFIX}:snatch:${surge.id}`,
    now + 204_000
  );
  assert.equal(s2.updatedSurge?.holderId, bob);
  assert.equal(s2.updatedSurge?.snatchCount, 2);

  // Fuse blows -> Bob atomically mints & owns the 5★ Natural Mint low-print Surge card!
  const resolvedSurge = resolveSurgeEventTx(db, surge.id, now + 250_000);
  assert.ok(resolvedSurge?.mintedCard);
  assert.equal(resolvedSurge.winnerId, bob);
  assert.equal(resolvedSurge.mintedCard.stars, 5);
  assert.equal(resolvedSurge.mintedCard.isNaturalMint, true);
  assert.equal(getCardByCode(db, resolvedSurge.mintedCard.code)?.ownerId, bob);

  // =========================================================================
  // 3. MYTHIC CARD AWAKENING (kawaken) — 4-TIER (5 -> 10 -> 15 -> 25 Tickets, ZERO PITY)
  // =========================================================================
  assert.deepEqual(
    AWAKENING_TIERS.map((t) => [t.ticketCost, t.successRate, t.effortBonusPct]),
    [
      [5, 1.0, 8],
      [10, 0.65, 15],
      [15, 0.4, 22],
      [25, 0.2, 30],
    ]
  );

  // Validate kcrown buttons serialize cleanly for Discord API
  assert.equal(buildReplyComponents(emptyCrownView).length, 1);

  // Before meeting KOs & Bond Lv.3, kawaken shows checklist WITHOUT confirm button
  const preCheck = await handlePrefixMessage(db, alice, "kawaken gojo1", {
    now: now + 300_000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(preCheck);
  assert.equal(preCheck.buttons, undefined, "Must block awakening before 5 KOs & Bond Lv.3");

  const effortBeforeAwaken = computeCardStats(getCardByCode(db, "gojo1")!.card).effort;

  // Fulfill 5 Duel KOs + Bond Lv.3 + give exact Drop Tickets for full climb + 1 failed Tier II attempt (5 + 10 + 10 + 15 + 25 = 65)
  db.prepare(
    `INSERT INTO card_legacy (card_code, duel_kos, updated_at) VALUES ('gojo1', 5, ?)
     ON CONFLICT(card_code) DO UPDATE SET duel_kos = 5`
  ).run(now + 300_000);
  db.prepare(
    `INSERT INTO card_bonds (card_code, bond_xp, bond_level, visits_count) VALUES ('gojo1', 500, 3, 5)
     ON CONFLICT(card_code) DO UPDATE SET bond_level = 3`
  ).run();
  db.prepare(
    `INSERT INTO user_inventory (user_id, item_slug, quantity) VALUES (?, 'tickets', 65)
     ON CONFLICT(user_id, item_slug) DO UPDATE SET quantity = 65`
  ).run(alice);

  const readyCheck = await handlePrefixMessage(db, alice, "kawaken gojo1", {
    now: now + 301_000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(readyCheck?.buttons && readyCheck.buttons.length === 2);
  assert.ok(readyCheck.buttons[0].customId.startsWith(`${AWAKEN_BUTTON_PREFIX}:confirm:`));
  assert.equal(buildReplyComponents(readyCheck).length, 1);

  // Tier I (5 Tickets · 100% Guaranteed) -> unlocks AWAKENED I (+8% Effort) & THE HONORED ONE!
  const tier1Res = await handleAwakenConfirmButton(db, alice, readyCheck.buttons[0].customId, {
    now: now + 302_000,
    allowRemoteAutoFetch: false,
    randomFn: () => 0.99, // still 100% guaranteed!
  });
  assert.equal(tier1Res.ok, true);
  assert.ok(tier1Res.publicAnnouncement?.includes("THE HONORED ONE"));
  assert.equal(getCardByCode(db, "gojo1")!.card.awakenedTier, 1);
  assert.equal(getItemQty(db, alice, "tickets"), 60);
  const effortTier1 = computeCardStats(getCardByCode(db, "gojo1")!.card).effort;
  assert.ok(effortTier1 > effortBeforeAwaken);

  // Tier II FAIL (10 Tickets · 65% Pure RNG -> roll 0.80 fails!) -> Tickets spent, ZERO downgrade!
  const tier2Fail = await handleAwakenConfirmButton(db, alice, readyCheck.buttons[0].customId, {
    now: now + 303_000,
    allowRemoteAutoFetch: false,
    randomFn: () => 0.8,
  });
  assert.equal(tier2Fail.ok, true);
  assert.match(tier2Fail.reply?.embed.toJSON().title ?? "", /ENHANCEMENT FAILED/i);
  assert.equal(getCardByCode(db, "gojo1")!.card.awakenedTier, 1, "Failed roll must NEVER downgrade card!");
  assert.equal(getItemQty(db, alice, "tickets"), 50);

  // Tier II SUCCESS (10 Tickets · roll 0.50 < 0.65) -> AWAKENED II (+15% Effort)
  const tier2Pass = await handleAwakenConfirmButton(db, alice, readyCheck.buttons[0].customId, {
    now: now + 304_000,
    allowRemoteAutoFetch: false,
    randomFn: () => 0.5,
  });
  assert.equal(tier2Pass.ok, true);
  assert.equal(getCardByCode(db, "gojo1")!.card.awakenedTier, 2);
  assert.equal(getItemQty(db, alice, "tickets"), 40);

  // Tier III SUCCESS (15 Tickets · roll 0.30 < 0.40) -> AWAKENED III (+22% Effort)
  const tier3Pass = await handleAwakenConfirmButton(db, alice, readyCheck.buttons[0].customId, {
    now: now + 305_000,
    allowRemoteAutoFetch: false,
    randomFn: () => 0.3,
  });
  assert.equal(tier3Pass.ok, true);
  assert.equal(getCardByCode(db, "gojo1")!.card.awakenedTier, 3);
  assert.equal(getItemQty(db, alice, "tickets"), 25);

  // Tier IV MAX SUCCESS (25 Tickets · roll 0.15 < 0.20) -> MYTHIC IV (+30% Effort) + Server Legend Broadcast!
  const tier4Pass = await handleAwakenConfirmButton(db, alice, readyCheck.buttons[0].customId, {
    now: now + 306_000,
    allowRemoteAutoFetch: false,
    randomFn: () => 0.15,
  });
  assert.equal(tier4Pass.ok, true);
  assert.ok(tier4Pass.publicAnnouncement?.includes("MYTHIC IV"));
  assert.ok(tier4Pass.reply?.attachment?.buffer);
  assert.equal(tier4Pass.reply.attachment.buffer[0], 0x89); // valid 600x840 MYTHIC IV PNG
  assert.equal(getItemQty(db, alice, "tickets"), 0);

  const mythicGojo = getCardByCode(db, "gojo1")!.card;
  assert.equal(mythicGojo.isAwakened, true);
  assert.equal(mythicGojo.awakenedTier, 4);
  assert.equal(mythicGojo.awakenedTitle, "THE HONORED ONE");
  const statsMax = computeCardStats(mythicGojo);
  assert.ok(
    statsMax.effort > effortTier1 && statsMax.awakenedEffortBonus > 0,
    `Mythic IV must boost Effort further (${effortBeforeAwaken} -> ${effortTier1} -> ${statsMax.effort})`
  );

  // `kc awakened` power filter finds ONLY Awakened cards & shows `✦IV` badge!
  const kcAwakened = await handlePrefixMessage(db, alice, "kc awakened", { now: now + 307_000 });
  assert.ok(kcAwakened);
  assert.match(kcAwakened.embed.toJSON().title ?? "", /Awakened/i);
  assert.match(kcAwakened.embed.toJSON().description ?? "", /gojo1/);
  assert.match(kcAwakened.embed.toJSON().description ?? "", /✦IV/);
  assert.doesNotMatch(kcAwakened.embed.toJSON().description ?? "", /jin2/);

  db.close();
});

test("Professional Economy Suite: Global kcrown (10T/1,000g + 24h anti-monopoly), Unlocked kbm, Dual-Currency kmarket, kforge, 4-step kstart, 30-Tier kpass & kclan war", async () => {
  const {
    CROWN_JACKPOT_GOLD,
    CROWN_JACKPOT_TICKETS,
    CROWN_REIGN_DURATION_MS,
    GLOBAL_CROWN_ID,
    claimOrStealCursedCrownTx,
    getGuildCursedCrown,
    settleExpiredCursedCrownsTx,
  } = await import("./hypeEventsService");
  const { isBlackMarketLocked } = await import("./discordCompetitiveHandlers");
  const {
    awardSeasonPassXpTx,
    claimSeasonPassRewardsTx,
    getClanWarSnapshot,
    getUserSeasonPassSnapshot,
    recordClanWarPointsTx,
    settleExpiredClanWarsTx,
  } = await import("./economyProgressionService");
  const {
    handleForgeActionButton,
    handleForgeCommand,
    handleSeasonPassButton,
    handleSeasonPassCommand,
  } = await import("./discordEconomyProgressionHandlers");
  const {
    STARTER_REWARD_GOLD,
    STARTER_REWARD_INK,
    STARTER_REWARD_TICKETS,
    handleMarketBuyButton,
    handleMarketCommand,
    handleMarketPickSelect,
    handleSellCommand,
    handleStarterClaimButton,
  } = await import("./discordSocialHandlers");
  const { createClanTx } = await import("./competitiveEconomyService");
  const { addItemQty, ensureUserExists } = await import("./economyService");

  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 29, 12, 0, 0); // Tue Dec 29, 2026
  const alice = "950000000000000001";
  const bob = "950000000000000002";

  ensureUserExists(db, alice, now);
  ensureUserExists(db, bob, now);
  seedCard(db, alice, "fg1", "gojo", 1, 4, now);
  seedCard(db, alice, "mk1", "sukuna", 2, 5, now);
  seedCard(db, alice, "mk2", "jinwoo", 3, 5, now);
  seedCard(db, bob, "bb1", "luffy", 4, 5, now);

  // 1. Unlocked Black Market (`kbm`) & Global Cursed Crown (`10 Tickets + 1,000g` + 24h anti-monopoly!)
  assert.equal(isBlackMarketLocked(), false);
  assert.equal(CROWN_JACKPOT_TICKETS, 10);
  assert.equal(CROWN_JACKPOT_GOLD, 1_000);

  const claimGlobal = claimOrStealCursedCrownTx(db, {
    guildId: "server_alpha",
    challengerId: alice,
    now,
  });
  assert.equal(claimGlobal.crown.guildId, GLOBAL_CROWN_ID);
  // A completely different Discord server sees the EXACT same Global Crown holder!
  const otherServerView = getGuildCursedCrown(db, "server_beta", now + 1000);
  assert.equal(otherServerView.holderId, alice);

  // Settle after 24h -> Alice wins 10 Tickets + 1,000 Gold and hits 24h anti-monopoly cooldown!
  const after24h = now + CROWN_REIGN_DURATION_MS + 1000;
  const settled = settleExpiredCursedCrownsTx(db, after24h);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].ticketsAwarded, 10);
  assert.equal(settled[0].goldAwarded, 1_000);
  assert.equal(getItemQty(db, alice, "tickets"), 10);
  assert.equal(getItemQty(db, alice, "gold"), 1_000);

  // Alice cannot immediately monopolize the next reign!
  assert.throws(
    () =>
      claimOrStealCursedCrownTx(db, {
        guildId: "server_alpha",
        challengerId: alice,
        now: after24h + 60_000,
      }),
    /cooldown/i
  );
  // Fresh challenger Bob CAN claim immediately!
  const bobClaim = claimOrStealCursedCrownTx(db, {
    guildId: "server_beta",
    challengerId: bob,
    now: after24h + 60_000,
  });
  assert.equal(bobClaim.crown.holderId, bob);

  // 2. Dual-Currency Offline Card Market (klist / kmarket / 1-click buy / 0% small ticket & 1t whale tax)
  addItemQty(db, bob, "tickets", 40);
  const smallList = handleSellCommand(db, alice, "mk1", "15t", now);
  assert.match(smallList.embed.toJSON().description ?? "", /15 Tickets/i);
  const whaleList = handleSellCommand(db, alice, "mk2", "25t", now);
  assert.match(whaleList.embed.toJSON().description ?? "", /1 Ticket burned/i);

  const mktView = handleMarketCommand(db, bob, "tickets");
  assert.ok(mktView.selectMenu, "Market browse must include Quick-Buy select menu");
  assert.equal(mktView.selectMenu!.options.length, 2);

  // Quick-buy small 15t listing -> 0% fee (Alice gets full 15t)
  const smallListingId = mktView.selectMenu!.options.find((o) => o.label.includes("mk1"))!.value;
  const pickSmall = handleMarketPickSelect(db, bob, mktView.selectMenu!.customId, smallListingId);
  assert.equal(pickSmall.ok, true);
  const confirmSmall = handleMarketBuyButton(db, bob, pickSmall.reply!.buttons![0].customId, now);
  assert.equal(confirmSmall.ok, true);
  assert.equal(getCardByCode(db, "mk1")?.ownerId, bob);
  assert.equal(getItemQty(db, bob, "tickets"), 25);
  assert.equal(getItemQty(db, alice, "tickets"), 25); // 10 from Crown + 15 net (0% fee)

  // Quick-buy whale 25t listing -> 1 Ticket burned (Bob pays 25t, Alice nets 24t!)
  const whaleListingId = mktView.selectMenu!.options.find((o) => o.label.includes("mk2"))!.value;
  const pickWhale = handleMarketPickSelect(db, bob, mktView.selectMenu!.customId, whaleListingId);
  const confirmWhale = handleMarketBuyButton(db, bob, pickWhale.reply!.buttons![0].customId, now);
  assert.equal(confirmWhale.ok, true);
  assert.equal(getCardByCode(db, "mk2")?.ownerId, bob);
  assert.equal(getItemQty(db, bob, "tickets"), 0);
  assert.equal(getItemQty(db, alice, "tickets"), 49); // 25 + 24 net (1 Ticket burned!)

  // 3. All-in-One Card Forge (kforge) + 4-Step Ticket-Free Onboarding (kstart)
  addItemQty(db, alice, "gold", 2_000);
  addItemQty(db, alice, "dust_4", 20);
  addItemQty(db, alice, "ink_essence", 100);

  const forgePanel = await handleForgeCommand(db, alice, "fg1", {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.ok(forgePanel.attachment?.buffer);
  assert.equal(forgePanel.attachment.buffer[0], 0x89); // valid 600x840 PNG
  assert.ok((forgePanel.buttons?.length ?? 0) >= 4);

  // 1-click Polish 4★ -> 5★ from inside Forge!
  const polishBtn = forgePanel.buttons!.find((b) => b.label.includes("Polish"))!;
  const polished = await handleForgeActionButton(db, alice, polishBtn.customId, {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.equal(polished.ok, true);
  assert.equal(getCardByCode(db, "fg1")?.card.stars, 5);

  // 1-click Lock toggle from inside Forge!
  const lockBtn = polished.reply!.buttons!.find((b) => b.label === "Lock Card")!;
  const locked = await handleForgeActionButton(db, alice, lockBtn.customId, {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.equal(locked.ok, true);
  assert.equal(getCardByCode(db, "fg1")?.card.isLocked, true);

  // Complete remaining kstart steps for Alice (wishlist + work) & verify ZERO Tickets in Starter Reward!
  assert.equal(STARTER_REWARD_TICKETS, 0);
  db.prepare(`INSERT OR IGNORE INTO user_wishlists (user_id, character_id) VALUES (?, 'gojo')`).run(alice);
  db.prepare(`UPDATE users SET works_count = 1 WHERE user_id = ?`).run(alice);
  const startReply = await handlePrefixMessage(db, alice, "kstart", { now });
  assert.ok(startReply?.buttons?.[0]);
  const aliceTicketsBeforeStart = getItemQty(db, alice, "tickets");
  const aliceInkBeforeStart = getItemQty(db, alice, "ink_essence");
  const aliceGoldBeforeStart = getItemQty(db, alice, "gold");
  const claimedStart = handleStarterClaimButton(db, alice, startReply!.buttons![0].customId, now);
  assert.equal(claimedStart.ok, true);
  assert.equal(getItemQty(db, alice, "tickets"), aliceTicketsBeforeStart); // STRICT ZERO TICKETS!
  assert.equal(getItemQty(db, alice, "gold"), aliceGoldBeforeStart + STARTER_REWARD_GOLD);
  assert.equal(getItemQty(db, alice, "ink_essence"), aliceInkBeforeStart + STARTER_REWARD_INK);

  // 4. 30-Tier Collector Season Pass (kpass) — Zero Tickets, Real Tier-30 Mythic Frame Drop!
  awardSeasonPassXpTx(db, bob, 3_000, now); // Reaches Tier 30 MAX
  const passSnap = getUserSeasonPassSnapshot(db, bob, now);
  assert.equal(passSnap.currentTier, 30);
  assert.equal(passSnap.claimableTiers.length, 30);

  const passView = handleSeasonPassCommand(db, bob, { now });
  assert.ok(passView.buttons?.[0]);
  const bobTicketsBeforePass = getItemQty(db, bob, "tickets");
  const passClaimBtn = handleSeasonPassButton(db, bob, passView.buttons![0].customId, now);
  assert.equal(passClaimBtn.ok, true);
  assert.equal(getItemQty(db, bob, "tickets"), bobTicketsBeforePass); // ZERO TICKETS!
  assert.ok(getItemQty(db, bob, "ink_essence") > 500);
  assert.ok(getItemQty(db, bob, "glass_star_entity") >= 5);
  // Tier-30 Crown Mythic Frame minted directly into Bob's cosmetic_instances!
  const bobFrames = db
    .prepare(`SELECT preset_id FROM cosmetic_instances WHERE owner_id = ? AND type = 'frame'`)
    .all(bob) as { preset_id: string }[];
  assert.ok(bobFrames.some((f) => f.preset_id.startsWith("myth_")));

  // Verify double-claim grants nothing
  const reClaim = claimSeasonPassRewardsTx(db, bob, { now });
  assert.equal(reClaim.claimedTiers.length, 0);

  // 5. Effort-Driven Weekly Clan Wars (kclan war) — Auto-Settles with Treasury Gold, Ink, Glass Stars & 0 Tickets!
  addItemQty(db, alice, "gold", 6_000);
  addItemQty(db, alice, "tickets", 90);
  addItemQty(db, alice, "ink_essence", 100);
  const clan = createClanTx(db, alice, "OBS", "Obsidian House", "kamon_pine", now);
  recordClanWarPointsTx(db, alice, "effort", 120, now);
  recordClanWarPointsTx(db, alice, "craft", 60, now);

  const warView = await handlePrefixMessage(db, alice, "kclan war", { now });
  assert.ok(warView);
  assert.match(warView.embed.toJSON().description ?? "", /OBS/);

  // Roll forward +7 days to next ISO week -> auto-settlement pays #1 House (0 Tickets!)
  const nextWeekNow = now + 7 * 24 * 60 * 60 * 1000;
  const aliceTicketsBeforeWar = getItemQty(db, alice, "tickets");
  const aliceInkBeforeWar = getItemQty(db, alice, "ink_essence");
  const warReports = settleExpiredClanWarsTx(db, nextWeekNow);
  assert.equal(warReports.length, 1);
  assert.equal(warReports[0].clanId, clan.id);
  assert.equal(warReports[0].rank, 1);
  assert.equal(getItemQty(db, alice, "tickets"), aliceTicketsBeforeWar); // ZERO TICKETS!
  assert.equal(getItemQty(db, alice, "ink_essence"), aliceInkBeforeWar + 80);

  const settledSnap = getClanWarSnapshot(db, alice, nextWeekNow);
  assert.equal(settledSnap.lastSettledPodium.length, 1);
  assert.equal(settledSnap.lastSettledPodium[0].clanTag, "OBS");

  db.close();
});



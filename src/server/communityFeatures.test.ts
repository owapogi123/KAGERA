import assert from "node:assert/strict";
import test from "node:test";
import { CHARACTERS } from "../web/data/characters";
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
  SWAP_BUTTON_PREFIX,
  USEFRAME_SELECT_PREFIX,
  handleGiveawayButton,
  handlePrefixMessage,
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
  assert.ok(getItemQty(db, user, "tickets") >= 1);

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

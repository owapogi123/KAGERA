import assert from "node:assert/strict";
import test from "node:test";
import { openKageraDatabase } from "./db";
import { handlePrefixMessage, parsePrefixCommand } from "./discordHandlers";
import {
  buildLevelUpAnnouncementPayload,
  handleLevelsCommand,
  handleRankCommand,
} from "./discordLevelHandlers";
import {
  LEVELUP_CARD_H,
  LEVELUP_CARD_W,
  RANK_CARD_H,
  RANK_CARD_W,
  TIERS_SHOWCASE_H,
  TIERS_SHOWCASE_W,
} from "./levelCardRenderer";
import {
  CHAT_XP_COOLDOWN_MS,
  LEVEL_MILESTONES,
  VOICE_XP_GROUP_PER_MIN,
  VOICE_XP_SOLO_PER_MIN,
  awardChatXpTx,
  awardVoiceXpTx,
  computeLevelProgress,
  getGuildXpLeaderboard,
  getMemberXpProfile,
  totalXpForLevel,
  upsertGuildLevelRole,
} from "./levelService";

function readPngDims(buf: Buffer): { width: number; height: number } {
  assert.equal(buf[0], 0x89);
  assert.equal(buf[1], 0x50);
  assert.equal(buf[2], 0x4e);
  assert.equal(buf[3], 0x47);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("LEVEL_MILESTONES covers exact requested ladder 5 > 10 > 15 > 30 > 45 > 50", () => {
  assert.deepEqual(
    LEVEL_MILESTONES.map((m) => m.level),
    [5, 10, 15, 30, 45, 50]
  );

  for (const milestone of LEVEL_MILESTONES) {
    const prog = computeLevelProgress(totalXpForLevel(milestone.level));
    assert.equal(prog.level, milestone.level);
    assert.equal(prog.tier.id, milestone.id);
  }
});

test("Chat XP enforces 60s anti-spam cooldown, Voice XP scales solo vs group calls, and unlocks milestones", () => {
  const db = openKageraDatabase(":memory:");
  const guildId = "1579637612216590439";
  const alice = "111222333444555666";
  const bob = "777888999000111222";
  const t0 = 1_750_000_000_000;

  // 1-char spam is ignored
  const spam = awardChatXpTx(db, guildId, alice, { content: "a", now: t0 });
  assert.equal(spam.awarded, false);
  assert.equal(spam.reason, "too_short");

  // Real chat message grants XP
  const c1 = awardChatXpTx(db, guildId, alice, { content: "hello kagera!", now: t0, xpOverride: 25 });
  assert.equal(c1.awarded, true);
  assert.equal(c1.xpGained, 25);

  // Immediate follow-up within 60s is blocked by cooldown
  const c2 = awardChatXpTx(db, guildId, alice, { content: "second message", now: t0 + 15_000, xpOverride: 25 });
  assert.equal(c2.awarded, false);
  assert.equal(c2.reason, "cooldown");

  // After cooldown, chat XP works again and crossing Lv.5 unlocks Initiate milestone!
  const neededForLv5 = totalXpForLevel(5) - 25;
  const c3 = awardChatXpTx(db, guildId, alice, {
    content: "reaching level 5!",
    now: t0 + CHAT_XP_COOLDOWN_MS + 1000,
    xpOverride: neededForLv5,
  });
  assert.equal(c3.awarded, true);
  assert.equal(c3.leveledUp, true);
  assert.equal(c3.newLevel, 5);
  assert.equal(c3.newlyUnlockedMilestone?.level, 5);
  assert.equal(c3.newlyUnlockedMilestone?.title, "Initiate");

  // Solo voice call grants 10 XP/min, group call (2+ humans) grants 15 XP/min
  const vSolo = awardVoiceXpTx(db, guildId, bob, { minutes: 1, activeHumansInChannel: 1, now: t0 });
  assert.equal(vSolo.awarded, true);
  assert.equal(vSolo.xpGained, VOICE_XP_SOLO_PER_MIN);

  // Too-fast voice tick is rejected
  const vTooFast = awardVoiceXpTx(db, guildId, bob, { minutes: 1, activeHumansInChannel: 2, now: t0 + 10_000 });
  assert.equal(vTooFast.awarded, false);

  // Group voice call after 60s grants 15 XP/min
  const vGroup = awardVoiceXpTx(db, guildId, bob, { minutes: 1, activeHumansInChannel: 3, now: t0 + 61_000 });
  assert.equal(vGroup.awarded, true);
  assert.equal(vGroup.xpGained, VOICE_XP_GROUP_PER_MIN);

  const bobProfile = getMemberXpProfile(db, guildId, bob);
  assert.equal(bobProfile.voiceXp, VOICE_XP_SOLO_PER_MIN + VOICE_XP_GROUP_PER_MIN);
  assert.equal(bobProfile.voiceMinutes, 2);

  const lb = getGuildXpLeaderboard(db, guildId, 10);
  assert.equal(lb.length, 2);
  assert.equal(lb[0].userId, alice);
  assert.equal(lb[0].rank, 1);
  assert.equal(lb[1].userId, bob);
  assert.equal(lb[1].rank, 2);

  db.close();
});

test("Rank Card, Level-Up Banner, and 6-Tier Showcase render exact PNG dimensions and wire prefix commands", async () => {
  const db = openKageraDatabase(":memory:");
  const guildId = "1579637612216590439";
  const uid = "1353346349680300032";
  const t0 = 1_750_000_000_000;

  assert.deepEqual(parsePrefixCommand("k!rank"), { command: "rank", targetUserId: null });
  assert.deepEqual(parsePrefixCommand("kr", "k"), { command: "rank", targetUserId: null });
  assert.deepEqual(parsePrefixCommand("klevels", "k"), { command: "levels" });

  // Seed user to Level 15 via chat + voice
  awardChatXpTx(db, guildId, uid, {
    content: "grinding xp",
    now: t0,
    xpOverride: totalXpForLevel(15),
  });
  awardVoiceXpTx(db, guildId, uid, {
    minutes: 5,
    activeHumansInChannel: 2,
    now: t0 + 1000,
  });
  upsertGuildLevelRole(db, guildId, 15, "999000111222333444", t0);

  const rankReply = await handleRankCommand(db, {
    guildId,
    guildName: "Kagera",
    userId: uid,
    displayName: "owa",
    username: "owa",
    allowRemoteAvatar: false,
  });
  assert.ok(rankReply.attachment);
  const rankDims = readPngDims(rankReply.attachment.buffer);
  assert.equal(rankDims.width, RANK_CARD_W);
  assert.equal(rankDims.height, RANK_CARD_H);
  assert.match(rankReply.embed.toJSON().title ?? "", /Level 15 \(Artisan\)/);

  const levelsReply = await handleLevelsCommand(db, {
    guildId,
    guildName: "Kagera",
    viewerUserId: uid,
  });
  assert.ok(levelsReply.attachment);
  const tiersDims = readPngDims(levelsReply.attachment.buffer);
  assert.equal(tiersDims.width, TIERS_SHOWCASE_W);
  assert.equal(tiersDims.height, TIERS_SHOWCASE_H);
  assert.match(levelsReply.embed.toJSON().description ?? "", /<@&999000111222333444>/);

  const lvUpPayload = await buildLevelUpAnnouncementPayload({
    userId: uid,
    displayName: "owa",
    username: "owa",
    previousLevel: 49,
    newLevel: 50,
    unlockedMilestone: LEVEL_MILESTONES[5],
    source: "voice",
    allowRemoteAvatar: false,
  });
  const lvUpDims = readPngDims(lvUpPayload.attachment.buffer);
  assert.equal(lvUpDims.width, LEVELUP_CARD_W);
  assert.equal(lvUpDims.height, LEVELUP_CARD_H);
  assert.match(lvUpPayload.content, /覇｜Lv\.50 Sovereign/);

  const prefixRank = await handlePrefixMessage(db, uid, "k!r", {
    guildId,
    guildName: "Kagera",
    targetDisplayName: "owa",
    targetUsername: "owa",
    allowRemoteAutoFetch: false,
  });
  assert.ok(prefixRank?.attachment);
  assert.equal(readPngDims(prefixRank.attachment.buffer).width, RANK_CARD_W);

  db.close();
});

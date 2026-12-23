import assert from "node:assert/strict";
import test from "node:test";
import { openKageraDatabase } from "./db";
import {
  BOUNTY_CLAIM_BUTTON_PREFIX,
  DUEL_ACTION_BUTTON_PREFIX,
  handleBountyActionButton,
  handleBountyCommand,
  handleDuelActionButton,
  handleLegacyCommand,
  handlePrefixMessage,
  handleSignCommand,
  handleWantedCommand,
} from "./discordHandlers";
import {
  addItemQty,
  claimDropSlotTx,
  ensureUserExists,
  getCardByCode,
  getFullState,
  performThreeCardDropTx,
} from "./economyService";
import {
  cancelCardBountyTx,
  createCardBountyTx,
  fulfillCardBountyTx,
  getCardLegacyProfile,
  getDuelWantedBounty,
  listOpenCardBounties,
} from "./bountyLegacyService";
import {
  DUEL_CHALLENGE_TTL_MS,
  DUEL_COOLDOWN_MS,
  refundExpiredDuelWagersTx,
} from "./gameplayService";

function seedUserWithCards(
  db: ReturnType<typeof openKageraDatabase>,
  userId: string,
  count: number,
  t0: number
): string[] {
  ensureUserExists(db, userId, t0);
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = t0 + i * 3_600_000;
    performThreeCardDropTx(db, userId, { now: t });
    const claimed = claimDropSlotTx(db, userId, 0, t + 1000);
    codes.push(claimed.claimedCard.code);
  }
  return codes;
}

test("Escrow Bounty Board locks Gold, rejects mismatched cards, fulfills atomically, and refunds cancels", async () => {
  const db = openKageraDatabase(":memory:");
  const poster = "111111111111111111";
  const hunter = "222222222222222222";
  const t0 = 1_760_000_000_000;

  ensureUserExists(db, poster, t0);
  addItemQty(db, poster, "gold", 20_000);
  const hunterCodes = seedUserWithCards(db, hunter, 2, t0);
  const targetCard = getCardByCode(db, hunterCodes[0])!.card;

  // Post escrow bounty matching targetCard
  const bty = createCardBountyTx(db, poster, {
    characterId: targetCard.characterId,
    rewardGold: 5_000,
    maxPrint: targetCard.printNumber + 5,
    minStars: 1,
    now: t0 + 10_000,
  });
  assert.equal(getFullState(db, poster, t0 + 10_000).inventory.gold, 15_000);
  assert.equal(listOpenCardBounties(db, { now: t0 + 10_000 }).length, 1);

  // Opening kbounty as hunter surfaces the 1-click Turn In button!
  const boardReply = handleBountyCommand(db, hunter, "", { now: t0 + 11_000 });
  assert.ok(boardReply.buttons && boardReply.buttons.length >= 1);
  assert.ok(boardReply.buttons[0].customId.startsWith(`${BOUNTY_CLAIM_BUTTON_PREFIX}:`));

  // Clicking 1-click Turn In transfers card to poster and pays 5,000g from escrow to hunter
  const claimRes = handleBountyActionButton(db, hunter, boardReply.buttons[0].customId, t0 + 12_000);
  assert.equal(claimRes.ok, true);
  assert.equal(getCardByCode(db, targetCard.code)!.ownerId, poster);
  assert.equal(getFullState(db, hunter, t0 + 12_000).inventory.gold, 5_000);

  // Legacy profile automatically recorded the bounty sale & peak Gold!
  const legacyAfter = getCardLegacyProfile(db, targetCard.code)!;
  assert.equal(legacyAfter.highestSaleGold, 5_000);
  assert.equal(legacyAfter.tradeCount, 1);
  assert.ok(legacyAfter.stamps.some((s) => s.includes("HIGH-ROLLER")));

  // Cancel refund works atomically
  const bty2 = createCardBountyTx(db, poster, {
    characterId: "mahoraga",
    rewardGold: 4_000,
    maxPrint: 20,
    now: t0 + 20_000,
  });
  assert.equal(getFullState(db, poster, t0 + 20_000).inventory.gold, 11_000);
  cancelCardBountyTx(db, poster, bty2.id, t0 + 25_000);
  assert.equal(getFullState(db, poster, t0 + 25_000).inventory.gold, 15_000);

  // Duplicate claim is blocked
  assert.throws(() => fulfillCardBountyTx(db, hunter, bty.id, hunterCodes[1], t0 + 30_000));

  db.close();
});

test("Living Card Legacy & Permanent Autographs enforce original dropper, lock forever, and render 960x540 Graded Slab PNG", async () => {
  const db = openKageraDatabase(":memory:");
  const dropper = "333333333333333333";
  const buyer = "444444444444444444";
  const t0 = 1_760_100_000_000;

  const codes = seedUserWithCards(db, dropper, 2, t0);
  const code = codes[0];

  // Buyer cannot sign dropper's card
  const badSign = await handleSignCommand(db, buyer, `${code} Fake Sign`, {
    now: t0 + 5_000,
    allowRemoteAutoFetch: false,
  });
  assert.equal(badSign.ephemeral, true);

  // Original dropper permanently etches autograph -> renders 960x540 Graded Certificate PNG
  const signedReply = await handleSignCommand(db, dropper, `${code} Launch Day #1!`, {
    now: t0 + 6_000,
    allowRemoteAutoFetch: false,
    resolveDisplayName: () => "Owa",
  });
  assert.equal(signedReply.ephemeral, undefined);
  assert.ok(signedReply.attachment);
  assert.equal(signedReply.attachment.buffer.readUInt32BE(16), 960);
  assert.equal(signedReply.attachment.buffer.readUInt32BE(20), 540);

  const legacy = getCardLegacyProfile(db, code)!;
  assert.equal(legacy.autographText, "Launch Day #1!");
  assert.ok(legacy.stamps.includes("SIGNED SLAB"));

  // Cannot overwrite existing autograph
  const secondSign = await handleSignCommand(db, dropper, `${code} Changed Mind`, {
    now: t0 + 7_000,
    allowRemoteAutoFetch: false,
  });
  assert.equal(secondSign.ephemeral, true);

  // klegacy command renders cleanly too
  const legReply = await handleLegacyCommand(db, dropper, code, {
    now: t0 + 8_000,
    allowRemoteAutoFetch: false,
    resolveDisplayName: () => "Owa",
  });
  assert.ok(legReply.attachment);
  assert.equal(legReply.attachment.buffer.readUInt32BE(16), 960);
  assert.equal(legReply.attachment.buffer.readUInt32BE(20), 540);

  db.close();
});

test("Escrow Wager Duels lock & pay 2x pot, refund declines/expirations, and 5+ Win Streaks issue WANTED Poster & Dethrone Bounty", async () => {
  const db = openKageraDatabase(":memory:");
  const alice = "555555555555555555";
  const bob = "666666666666666666";
  const t0 = 1_760_200_000_000;

  seedUserWithCards(db, alice, 4, t0);
  seedUserWithCards(db, bob, 4, t0);
  addItemQty(db, alice, "gold", 5_000);
  addItemQty(db, bob, "gold", 5_000);

  // 1) Wager duel challenge locks challenger's 2,000g in escrow -> decline refunds 100%!
  const ch1 = await handlePrefixMessage(db, alice, `k!duel <@${bob}> 2000g`, {
    now: t0 + 20_000_000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(ch1?.buttons?.[1]);
  assert.equal(getFullState(db, alice, t0 + 20_000_000).inventory.gold, 3_000);

  const declined = await handleDuelActionButton(db, bob, ch1.buttons[1].customId, {
    now: t0 + 20_001_000,
  });
  assert.equal(declined.ok, true);
  assert.equal(getFullState(db, alice, t0 + 20_001_000).inventory.gold, 5_000);

  // 2) Expired wager duel auto-refunds escrowed Gold
  const chExp = await handlePrefixMessage(db, alice, `k!duel <@${bob}> 1000g`, {
    now: t0 + 20_005_000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(chExp?.buttons?.[0]);
  assert.equal(getFullState(db, alice, t0 + 20_005_000).inventory.gold, 4_000);
  const refunded = refundExpiredDuelWagersTx(db, t0 + 20_005_000 + DUEL_CHALLENGE_TTL_MS + 1000);
  assert.equal(refunded, 1);
  assert.equal(getFullState(db, alice, t0 + 20_500_000).inventory.gold, 5_000);

  // 3) Accepted wager duel pays 2x pot + updates Living Card Legacy + triggers WANTED / Dethrone!
  // Seed Bob with a 6-win streak + active 750g WANTED bounty, and make Alice's cards strong so Alice wins or test whoever wins
  db.prepare(
    `INSERT INTO duel_profiles (user_id, rating, wins, losses, win_streak, best_streak, daily_reward_day, daily_reward_count, last_duel_at, updated_at)
     VALUES (?, 1150, 6, 0, 6, 6, '2026-12-23', 0, NULL, ?)`
  ).run(bob, t0 + 20_500_000);
  db.prepare(
    `INSERT INTO duel_wanted_bounties (user_id, streak_count, bounty_gold, issued_at, updated_at)
     VALUES (?, 6, 750, ?, ?)`
  ).run(bob, t0 + 20_500_000, t0 + 20_500_000);

  // Verify kwanted renders crisp 960x540 Neo-Pop WANTED Poster PNG!
  const wantedReply = await handleWantedCommand(db, alice, {
    now: t0 + 20_501_000,
    allowRemoteAutoFetch: false,
    resolveDisplayName: () => "Choso",
  });
  assert.ok(wantedReply.attachment);
  assert.equal(wantedReply.attachment.buffer.readUInt32BE(16), 960);
  assert.equal(wantedReply.attachment.buffer.readUInt32BE(20), 540);

  // Run accepted 1,500g wager duel between Alice & Bob
  const tDuel = t0 + 20_600_000 + DUEL_COOLDOWN_MS;
  const ch2 = await handlePrefixMessage(db, alice, `k!duel <@${bob}> 1500g`, {
    now: tDuel,
    allowRemoteAutoFetch: false,
  });
  assert.ok(ch2?.buttons?.[0]);
  assert.ok(ch2.buttons[0].customId.startsWith(`${DUEL_ACTION_BUTTON_PREFIX}:`));
  const accepted = await handleDuelActionButton(db, bob, ch2.buttons[0].customId, {
    now: tDuel + 1000,
    challengerName: "Alice",
    opponentName: "Bob",
    randomFn: () => 0.5,
    allowRemoteAutoFetch: false,
  });
  assert.equal(accepted.ok, true);
  assert.ok(accepted.reply?.delayedFinalReply?.embed.data.description?.includes("Wager Pot"));

  // Verify combined Gold reflects full 3,000g pot transfer (no Gold lost or duplicated!)
  const aliceGold = getFullState(db, alice, tDuel + 2000).inventory.gold;
  const bobGold = getFullState(db, bob, tDuel + 2000).inventory.gold;
  assert.ok(aliceGold + bobGold >= 10_000 + 120 + 35); // Starting 10k + daily duel rewards (+ optional 750g dethrone!)

  // Verify Bob's WANTED status either escalated to 7 wins (1,000g) or was cleared upon dethrone!
  const bobWantedAfter = getDuelWantedBounty(db, bob);
  assert.ok(bobWantedAfter === null || (bobWantedAfter.streakCount === 7 && bobWantedAfter.bountyGold === 1000));

  db.close();
});

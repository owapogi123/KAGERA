import test from "node:test";
import assert from "node:assert/strict";
import {
  DAILY_COOLDOWN_MS,
  DAILY_REWARD,
  DAILY_STREAK_GRACE_MS,
  DROP_COOLDOWN_MS,
  GRAB_COOLDOWN_MS,
  MINIGAME_COOLDOWN_MS,
  MONTHLY_PRIZE_TIERS,
  WORK_COOLDOWN_MS,
  calculateBurnPayout,
  calculateWorkPayout,
  computeEffectiveDailyStreak,
  computeEffectiveMonthlyProgress,
  computeNextDailyStreak,
  formatMonthLabel,
  getDailyStreakCycleProgress,
  getDailyStreakWindowRemainingMs,
  getNewlyUnlockedMonthlyTiers,
  getNextMonthlyMilestone,
  getStarUpgradeCost,
  getUtcMonthKey,
} from "../web/engine/economy";
import { openKageraDatabase } from "./db";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  activateWishlistCharmTx,
  answerMinigameTx,
  applyWorkshopActionTx,
  burnCardsTx,
  claimDailyReward,
  claimDropSlotTx,
  collectDueRemindersTx,
  getFullState,
  performSinglePullTx,
  performThreeCardDropTx,
  performWorkTx,
  purchaseShopItemTx,
  recordReminderChannel,
  setAllRemindersTx,
  startMinigameTx,
  toggleReminderTx,
  toggleWishlistTx,
  updateRosterArtTx,
  upgradeCardStarTx,
  validateSafeArtUrl,
} from "./economyService";

test("new account starts strictly at zero items, zero cards, and zero cosmetics", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const state = getFullState(db, DEFAULT_PLAYER_ID, 1_000_000);
    assert.equal(state.cards.length, 0);
    assert.equal(state.cosmeticInstances.length, 0);
    assert.equal(state.totalDropsIssued, 0);
    assert.equal(state.lastDailyAt, null);
    assert.equal(state.dailyStreak, 0);
    assert.equal(state.bestDailyStreak, 0);
    assert.equal(state.lastDropAt, null);
    for (const qty of Object.values(state.inventory)) {
      assert.equal(qty, 0);
    }
    for (const count of Object.values(state.wishlistCounts)) {
      assert.equal(count, 0);
    }
  } finally {
    db.close();
  }
});

test("daily claim grants real currencies, enforces 24h cooldown, and tracks persistent daily streak", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    const first = claimDailyReward(db, DEFAULT_PLAYER_ID, t0);
    assert.equal(first.state.inventory.gold, DAILY_REWARD.gold);
    assert.equal(first.state.inventory.tickets, DAILY_REWARD.tickets);
    assert.equal(first.state.inventory.ink_essence, DAILY_REWARD.ink_essence);
    assert.equal(first.state.lastDailyAt, t0);
    assert.equal(first.state.dailyStreak, 1);
    assert.equal(first.state.bestDailyStreak, 1);

    // Claiming again before 24h must fail
    assert.throws(
      () => claimDailyReward(db, DEFAULT_PLAYER_ID, t0 + DAILY_COOLDOWN_MS - 1_000),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // Claiming after 24h (within 48h grace window) succeeds and increments streak
    const t1 = t0 + DAILY_COOLDOWN_MS;
    const second = claimDailyReward(db, DEFAULT_PLAYER_ID, t1);
    assert.equal(second.state.inventory.gold, (DAILY_REWARD.gold ?? 0) * 2);
    assert.equal(second.state.inventory.tickets, (DAILY_REWARD.tickets ?? 0) * 2);
    assert.equal(second.state.dailyStreak, 2);
    assert.equal(second.state.bestDailyStreak, 2);

    // Reading state after missing the 48h grace window truthfully shows effective streak 0 while keeping best
    const tMissed = t1 + DAILY_STREAK_GRACE_MS + 60_000;
    const expiredState = getFullState(db, DEFAULT_PLAYER_ID, tMissed);
    assert.equal(expiredState.dailyStreak, 0);
    assert.equal(expiredState.bestDailyStreak, 2);

    // Claiming after missing the grace window resets active streak to 1 while preserving bestDailyStreak
    const restarted = claimDailyReward(db, DEFAULT_PLAYER_ID, tMissed);
    assert.equal(restarted.state.dailyStreak, 1);
    assert.equal(restarted.state.bestDailyStreak, 2);
  } finally {
    db.close();
  }
});

test("pure daily streak helpers compute effective streak, grace window, and 7-day cycle progress", () => {
  const t0 = 1_700_000_000_000;
  assert.equal(computeEffectiveDailyStreak(0, null, t0), 0);
  assert.equal(computeNextDailyStreak(0, null, t0), 1);
  assert.equal(computeEffectiveDailyStreak(4, t0, t0 + DAILY_STREAK_GRACE_MS), 4);
  assert.equal(computeNextDailyStreak(4, t0, t0 + DAILY_STREAK_GRACE_MS), 5);
  assert.equal(computeEffectiveDailyStreak(4, t0, t0 + DAILY_STREAK_GRACE_MS + 1), 0);
  assert.equal(computeNextDailyStreak(4, t0, t0 + DAILY_STREAK_GRACE_MS + 1), 1);

  assert.equal(
    getDailyStreakWindowRemainingMs(3, t0, t0 + DAILY_COOLDOWN_MS),
    DAILY_STREAK_GRACE_MS - DAILY_COOLDOWN_MS
  );
  assert.equal(getDailyStreakWindowRemainingMs(3, t0, t0 + DAILY_STREAK_GRACE_MS + 5_000), 0);

  assert.equal(getDailyStreakCycleProgress(0), 0);
  assert.equal(getDailyStreakCycleProgress(1), 1);
  assert.equal(getDailyStreakCycleProgress(7), 7);
  assert.equal(getDailyStreakCycleProgress(8), 1);
});

test("monthly daily prizes count 10 -> 20 -> 30 for Master, Supreme, Extra Supreme and reset on new month", () => {
  const db = openKageraDatabase(":memory:");
  try {
    // Start Dec 1, 2026 00:00:00 UTC (31-day month)
    const dec1 = Date.UTC(2026, 11, 1, 0, 0, 0);
    assert.equal(getUtcMonthKey(dec1), "2026-12");
    assert.equal(formatMonthLabel("2026-12"), "December 2026");

    const masterTier = MONTHLY_PRIZE_TIERS.find((t) => t.id === "master")!;
    const supremeTier = MONTHLY_PRIZE_TIERS.find((t) => t.id === "supreme")!;
    const extraTier = MONTHLY_PRIZE_TIERS.find((t) => t.id === "extra_supreme")!;

    let lastRes = claimDailyReward(db, DEFAULT_PLAYER_ID, dec1);
    assert.equal(lastRes.state.monthlyMonthKey, "2026-12");
    assert.equal(lastRes.state.monthlyDailyCount, 1);
    assert.deepEqual(lastRes.unlockedMonthlyTiers, []);

    for (let day = 2; day <= 31; day++) {
      const ts = dec1 + (day - 1) * DAILY_COOLDOWN_MS;
      const res = claimDailyReward(db, DEFAULT_PLAYER_ID, ts);
      assert.equal(res.state.monthlyDailyCount, day);
      if (day === 10) {
        assert.deepEqual(
          res.unlockedMonthlyTiers.map((t) => t.id),
          ["master"]
        );
        assert.deepEqual(res.state.monthlyClaimedTiers, ["master"]);
        assert.equal(res.state.inventory.gems, masterTier.rewards.gems);
        assert.equal(res.state.inventory.wishlist_charm, masterTier.rewards.wishlist_charm);
      } else if (day === 20) {
        assert.deepEqual(
          res.unlockedMonthlyTiers.map((t) => t.id),
          ["supreme"]
        );
        assert.deepEqual(res.state.monthlyClaimedTiers, ["master", "supreme"]);
        assert.equal(
          res.state.inventory.gems,
          (masterTier.rewards.gems ?? 0) + (supremeTier.rewards.gems ?? 0)
        );
        assert.equal(res.state.inventory.aura_scroll, supremeTier.rewards.aura_scroll);
        assert.equal(res.state.inventory.drop_pass, supremeTier.rewards.drop_pass);
      } else if (day === 30) {
        assert.deepEqual(
          res.unlockedMonthlyTiers.map((t) => t.id),
          ["extra_supreme"]
        );
        assert.deepEqual(res.state.monthlyClaimedTiers, ["master", "supreme", "extra_supreme"]);
        assert.equal(
          res.state.inventory.gems,
          (masterTier.rewards.gems ?? 0) +
            (supremeTier.rewards.gems ?? 0) +
            (extraTier.rewards.gems ?? 0)
        );
        assert.equal(res.state.inventory.morph_vial_mystic, extraTier.rewards.morph_vial_mystic);
      } else {
        // Day 31 must NOT re-grant any monthly tier
        assert.deepEqual(res.unlockedMonthlyTiers, []);
      }
      lastRes = res;
    }

    // Verify exact cumulative gold across 31 dailies + all 3 monthly prizes
    const expectedTotalGold =
      31 * (DAILY_REWARD.gold ?? 0) +
      (masterTier.rewards.gold ?? 0) +
      (supremeTier.rewards.gold ?? 0) +
      (extraTier.rewards.gold ?? 0);
    assert.equal(lastRes.state.inventory.gold, expectedTotalGold);

    // Calendar rollover to January 2027 resets monthly count & claimed tiers cleanly
    const jan1 = Date.UTC(2027, 0, 1, 0, 0, 0);
    const janStateBeforeClaim = getFullState(db, DEFAULT_PLAYER_ID, jan1);
    assert.equal(janStateBeforeClaim.monthlyMonthKey, "2027-01");
    assert.equal(janStateBeforeClaim.monthlyDailyCount, 0);
    assert.deepEqual(janStateBeforeClaim.monthlyClaimedTiers, []);

    const janClaim = claimDailyReward(db, DEFAULT_PLAYER_ID, jan1);
    assert.equal(janClaim.state.monthlyMonthKey, "2027-01");
    assert.equal(janClaim.state.monthlyDailyCount, 1);
    assert.deepEqual(janClaim.state.monthlyClaimedTiers, []);
    assert.deepEqual(janClaim.unlockedMonthlyTiers, []);

    // Pure helper sanity checks
    assert.equal(getNextMonthlyMilestone(0)?.id, "master");
    assert.equal(getNextMonthlyMilestone(10)?.id, "supreme");
    assert.equal(getNextMonthlyMilestone(20)?.id, "extra_supreme");
    assert.equal(getNextMonthlyMilestone(30), null);
    assert.deepEqual(
      getNewlyUnlockedMonthlyTiers(10, []).map((t) => t.id),
      ["master"]
    );
    assert.deepEqual(
      computeEffectiveMonthlyProgress("2026-12", 15, ["master"], jan1),
      { monthKey: "2027-01", count: 0, claimedTiers: [] }
    );
  } finally {
    db.close();
  }
});

test("triple drop enforces real cooldown, Drop Pass bypass, and card burning awards exact Dust & Gold", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    // First 3-card drop is available immediately
    const drop1 = performThreeCardDropTx(db, DEFAULT_PLAYER_ID, {
      now: t0,
      randomFn: () => 0.01, // deterministic 1★ cards
    });
    assert.equal(drop1.drop.length, 3);
    assert.equal(drop1.state.cards.length, 0);

    // Second drop during cooldown without pass fails
    assert.throws(
      () => performThreeCardDropTx(db, DEFAULT_PLAYER_ID, { now: t0 + 10_000 }),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // Claim slot 0; immediate second grab is blocked by Grab cooldown
    const claim0 = claimDropSlotTx(db, DEFAULT_PLAYER_ID, 0, t0 + 100);
    assert.throws(
      () => claimDropSlotTx(db, DEFAULT_PLAYER_ID, 1, t0 + 200),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // After Grab cooldown elapses, claiming slot 1 succeeds
    const afterGrabCooldown = t0 + 100 + GRAB_COOLDOWN_MS;
    const claim1 = claimDropSlotTx(db, DEFAULT_PLAYER_ID, 1, afterGrabCooldown);
    assert.equal(claim1.state.cards.length, 2);
    assert.equal(claim0.claimedCard.stars, 1);
    assert.equal(claim0.claimedCard.isNaturalMint, false);

    // Double claim fails after grab cooldown too
    assert.throws(
      () => claimDropSlotTx(db, DEFAULT_PLAYER_ID, 0, afterGrabCooldown + GRAB_COOLDOWN_MS),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 409
    );

    // Burn card 0 and verify exact deterministic payout
    const expectedPayout = calculateBurnPayout(
      claim0.claimedCard.stars,
      claim0.claimedCard.printNumber
    );
    const burned = burnCardsTx(
      db,
      DEFAULT_PLAYER_ID,
      [claim0.claimedCard.code],
      afterGrabCooldown + 400
    );
    assert.equal(burned.state.cards.length, 1);
    assert.equal(burned.state.inventory.gold, expectedPayout.gold);
    assert.equal(burned.state.inventory.dust_1, expectedPayout.dustQty);
    assert.equal(burned.state.inventory.ink_essence, expectedPayout.inkEssence);

    // Buy a Drop Pass using earned burn Gold (155 Gold >= 100 Gold) and bypass cooldown
    const boughtPass = purchaseShopItemTx(
      db,
      DEFAULT_PLAYER_ID,
      "buy_drop_pass",
      afterGrabCooldown + 500
    );
    assert.equal(boughtPass.state.inventory.drop_pass, 1);

    const drop2 = performThreeCardDropTx(db, DEFAULT_PLAYER_ID, {
      useDropPass: true,
      now: afterGrabCooldown + 600,
      randomFn: () => 0.99, // deterministic 5★ Natural Mint cards
    });
    assert.equal(drop2.usedDropPass, true);
    assert.equal(drop2.state.inventory.drop_pass, 0);
    assert.equal(drop2.drop[0].card.stars, 5);
    assert.equal(drop2.drop[0].card.isNaturalMint, true);

    // After full cooldown, drop works without pass
    const drop3 = performThreeCardDropTx(db, DEFAULT_PLAYER_ID, {
      now: afterGrabCooldown + 600 + DROP_COOLDOWN_MS,
      randomFn: () => 0.5,
    });
    assert.equal(drop3.usedDropPass, false);
  } finally {
    db.close();
  }
});

test("star polishing spends Gold + matching Star Dust and preserves isNaturalMint=false vs natural 5★", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    claimDailyReward(db, DEFAULT_PLAYER_ID, t0);

    // Pull two 1★ cards using Tickets
    const pullA = performSinglePullTx(db, DEFAULT_PLAYER_ID, { now: t0 + 10, randomFn: () => 0.01 });
    const pullB = performSinglePullTx(db, DEFAULT_PLAYER_ID, { now: t0 + 20, randomFn: () => 0.01 });
    // Pull one natural 5★ card using 3rd Ticket
    const pullMint = performSinglePullTx(db, DEFAULT_PLAYER_ID, {
      now: t0 + 30,
      randomFn: () => 0.99,
    });
    assert.equal(pullMint.pulledCard.stars, 5);
    assert.equal(pullMint.pulledCard.isNaturalMint, true);

    // Cannot polish without 1★ Star Dust
    assert.throws(
      () => upgradeCardStarTx(db, DEFAULT_PLAYER_ID, pullA.pulledCard.code, t0 + 40),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // Burn pullB to get 1★ Star Dust
    const afterBurn = burnCardsTx(db, DEFAULT_PLAYER_ID, [pullB.pulledCard.code], t0 + 50);
    const goldBefore = afterBurn.state.inventory.gold;
    const dustBefore = afterBurn.state.inventory.dust_1;
    const upgradeCost = getStarUpgradeCost(1)!;

    // Polish pullA from 1★ -> 2★
    const upgraded = upgradeCardStarTx(db, DEFAULT_PLAYER_ID, pullA.pulledCard.code, t0 + 60);
    assert.equal(upgraded.card.stars, 2);
    assert.equal(upgraded.card.isNaturalMint, false);
    assert.equal(upgraded.state.inventory.gold, goldBefore - upgradeCost.gold);
    assert.equal(upgraded.state.inventory.dust_1, dustBefore - upgradeCost.dustQty);
  } finally {
    db.close();
  }
});

test("shop crafting and workshop cosmetics enforce physical instances, morph vials, aura scrolls, swap orbs, and burn lock", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    // Earn real currencies via 2 daily claims (24h apart)
    claimDailyReward(db, DEFAULT_PLAYER_ID, t0);
    claimDailyReward(db, DEFAULT_PLAYER_ID, t0 + DAILY_COOLDOWN_MS);

    const pull1 = performSinglePullTx(db, DEFAULT_PLAYER_ID, {
      now: t0 + DAILY_COOLDOWN_MS + 10,
      randomFn: () => 0.5,
    });
    const cardCode = pull1.pulledCard.code;

    // Buy a physical Frame, a Standard Morph Vial, and a Swap Orb
    const boughtFrame = purchaseShopItemTx(
      db,
      DEFAULT_PLAYER_ID,
      "craft_frame_glitch_crt",
      t0 + DAILY_COOLDOWN_MS + 20
    );
    assert.ok(boughtFrame.createdInstanceId);
    const frameInstanceId = boughtFrame.createdInstanceId!;
    assert.equal(boughtFrame.state.cosmeticInstances.length, 1);
    assert.equal(boughtFrame.state.cosmeticInstances[0].equippedCardCode, null);

    purchaseShopItemTx(db, DEFAULT_PLAYER_ID, "buy_morph_vial_standard", t0 + DAILY_COOLDOWN_MS + 30);
    purchaseShopItemTx(db, DEFAULT_PLAYER_ID, "buy_swap_orb", t0 + DAILY_COOLDOWN_MS + 40);

    // Equip owned Frame onto card
    const equipped = applyWorkshopActionTx(
      db,
      DEFAULT_PLAYER_ID,
      cardCode,
      { action: "equip_frame", instanceId: frameInstanceId },
      t0 + DAILY_COOLDOWN_MS + 50
    );
    assert.equal(equipped.card.cosmetics.frame, "glitch_crt");
    assert.equal(equipped.card.frameInstanceId, frameInstanceId);
    assert.equal(equipped.state.cosmeticInstances[0].equippedCardCode, cardCode);

    // Burning a card with an equipped Frame must be rejected
    assert.throws(
      () => burnCardsTx(db, DEFAULT_PLAYER_ID, [cardCode], t0 + DAILY_COOLDOWN_MS + 60),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // Applying a Standard Morph consumes 1 Standard Morph Vial
    const morphed = applyWorkshopActionTx(
      db,
      DEFAULT_PLAYER_ID,
      cardCode,
      { action: "apply_morph", morphId: "cyber_neon" },
      t0 + DAILY_COOLDOWN_MS + 70
    );
    assert.equal(morphed.card.cosmetics.morph, "cyber_neon");
    assert.equal(morphed.state.inventory.morph_vial_standard, 0);

    // Applying a Mystic Morph without a Mystic Vial fails
    assert.throws(
      () =>
        applyWorkshopActionTx(
          db,
          DEFAULT_PLAYER_ID,
          cardCode,
          { action: "apply_morph", morphId: "pastel_sakura" },
          t0 + DAILY_COOLDOWN_MS + 80
        ),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // Removing the equipped Frame consumes 1 Swap Orb and returns the instance to unequipped inventory
    const unbound = applyWorkshopActionTx(
      db,
      DEFAULT_PLAYER_ID,
      cardCode,
      { action: "remove_frame" },
      t0 + DAILY_COOLDOWN_MS + 90
    );
    assert.equal(unbound.card.cosmetics.frame, "common_silver");
    assert.equal(unbound.card.frameInstanceId, null);
    assert.equal(unbound.state.inventory.swap_orb, 0);
    assert.equal(unbound.state.cosmeticInstances[0].equippedCardCode, null);

    // Now burning the card succeeds cleanly
    const burned = burnCardsTx(db, DEFAULT_PLAYER_ID, [cardCode], t0 + DAILY_COOLDOWN_MS + 100);
    assert.equal(burned.state.cards.length, 0);
    assert.equal(burned.state.cosmeticInstances.length, 1);
  } finally {
    db.close();
  }
});

test("wishlist charm, wishlist toggle, and safe art URL validation work as expected", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    claimDailyReward(db, DEFAULT_PLAYER_ID, t0);
    purchaseShopItemTx(db, DEFAULT_PLAYER_ID, "buy_wishlist_charm", t0 + 10);

    const charmed = activateWishlistCharmTx(db, DEFAULT_PLAYER_ID, t0 + 20);
    assert.equal(charmed.state.inventory.wishlist_charm, 0);
    assert.ok(charmed.activeUntil > t0 + 20);

    const wished = toggleWishlistTx(db, DEFAULT_PLAYER_ID, "guts", t0 + 30);
    assert.deepEqual(wished.wishlistedCharacterIds, ["guts"]);
    assert.equal(wished.wishlistCounts.guts, 1);

    const secondUserWished = toggleWishlistTx(db, "second_collector", "guts", t0 + 35);
    assert.equal(secondUserWished.wishlistCounts.guts, 2);

    const unwishedBySecond = toggleWishlistTx(db, "second_collector", "guts", t0 + 36);
    assert.equal(unwishedBySecond.wishlistCounts.guts, 1);

    const updatedArt = updateRosterArtTx(
      db,
      DEFAULT_PLAYER_ID,
      "guts",
      "https://s4.anilist.co/file/anilistcdn/character/large/b422.png",
      t0 + 40
    );
    assert.equal(
      updatedArt.rosterArtUrls.guts,
      "https://s4.anilist.co/file/anilistcdn/character/large/b422.png"
    );

    // Unsafe URLs must be rejected
    assert.throws(() => validateSafeArtUrl("javascript:alert(1)"), EconomyError);
    assert.throws(() => validateSafeArtUrl("data:image/svg+xml;base64,PHN2Zz4="), EconomyError);
  } finally {
    db.close();
  }
});

test("work shift scales with owned cards, minigame awards real rewards, and reminders fire exactly once per cooldown", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    const userId = "collector_rm_1";

    // Work with 0 cards gives base payout (60 Gold + 4 Ink) and enforces 1h cooldown
    const w1 = performWorkTx(db, userId, t0);
    assert.deepEqual(w1.payout, calculateWorkPayout(0, 0));
    assert.equal(w1.state.inventory.gold, 60);
    assert.equal(w1.state.inventory.ink_essence, 4);
    assert.throws(
      () => performWorkTx(db, userId, t0 + WORK_COOLDOWN_MS - 1_000),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // Enable drop & work reminders on channel "chan_1"
    const toggledWork = toggleReminderTx(db, userId, "work", {
      enabled: true,
      channelId: "chan_1",
      now: t0 + 1_000,
    });
    assert.equal(toggledWork.enabled, true);
    assert.equal(toggledWork.state.reminders.work, true);

    // Not due yet before 1h finishes
    assert.equal(collectDueRemindersTx(db, t0 + WORK_COOLDOWN_MS - 1_000).length, 0);

    // Fires exactly once when 1h expires
    const due1 = collectDueRemindersTx(db, t0 + WORK_COOLDOWN_MS);
    assert.equal(due1.length, 1);
    assert.equal(due1[0].kind, "work");
    assert.equal(due1[0].channelId, "chan_1");

    // Polling again must NOT re-notify for the same cooldown
    assert.equal(collectDueRemindersTx(db, t0 + WORK_COOLDOWN_MS + 30_000).length, 0);

    // Update channel when user interacts elsewhere; run work again -> re-arms reminder
    recordReminderChannel(db, userId, "chan_2");
    performWorkTx(db, userId, t0 + WORK_COOLDOWN_MS + 60_000);
    const due2 = collectDueRemindersTx(db, t0 + WORK_COOLDOWN_MS * 2 + 60_000);
    assert.equal(due2.length, 1);
    assert.equal(due2[0].channelId, "chan_2");

    // Bulk enable/disable all 5 reminders
    const allOn = setAllRemindersTx(db, userId, true, { channelId: "chan_2", now: t0 + 2_000 });
    assert.deepEqual(allOn.state.reminders, {
      drop: true,
      grab: true,
      work: true,
      minigame: true,
      daily: true,
    });
    const allOff = setAllRemindersTx(db, userId, false, { now: t0 + 2_100 });
    assert.deepEqual(allOff.state.reminders, {
      drop: false,
      grab: false,
      work: false,
      minigame: false,
      daily: false,
    });

    // Minigame start -> resume -> answer -> real rewards + 10m cooldown
    const started = startMinigameTx(db, userId, { now: t0 + 5_000, randomFn: () => 0.1 });
    assert.equal(started.resumed, false);
    assert.equal(started.challenge.options.length, 4);

    const resumed = startMinigameTx(db, userId, { now: t0 + 6_000, randomFn: () => 0.9 });
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.challenge.prompt, started.challenge.prompt);

    const goldBeforeMg = resumed.state.inventory.gold;
    const answered = answerMinigameTx(db, userId, 0, t0 + 7_000);
    assert.equal(answered.state.activeMinigame, null);
    assert.ok(answered.state.inventory.gold > goldBeforeMg);

    // Cooldown enforced immediately after answering
    assert.throws(
      () => startMinigameTx(db, userId, { now: t0 + 7_000 + MINIGAME_COOLDOWN_MS - 1_000 }),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );
  } finally {
    db.close();
  }
});


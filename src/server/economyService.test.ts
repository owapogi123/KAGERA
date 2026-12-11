import test from "node:test";
import assert from "node:assert/strict";
import {
  DAILY_COOLDOWN_MS,
  DAILY_REWARD,
  DAILY_STREAK_BONUS_TIERS,
  DAILY_STREAK_GRACE_MS,
  DROP_COOLDOWN_MS,
  GRAB_COOLDOWN_MS,
  MINIGAME_COOLDOWN_MS,
  MONTHLY_PRIZE_TIERS,
  SHOP_CATALOG,
  VOTE_COOLDOWN_MS,
  WORK_COOLDOWN_MS,
  calculateBurnPayout,
  calculateDailyStipendPayout,
  calculateWorkPayout,
  computeEffectiveDailyStreak,
  computeEffectiveMonthlyProgress,
  computeNextDailyStreak,
  formatMonthLabel,
  formatStreakMultiplier,
  getDailyStreakBonusTier,
  getDailyStreakCycleProgress,
  getDailyStreakMultiplier,
  getDailyStreakWindowRemainingMs,
  getNewlyUnlockedMonthlyTiers,
  getNextMonthlyMilestone,
  getStarUpgradeCost,
  getUtcMonthKey,
  parseBuyQueryAndQuantity,
} from "../web/engine/economy";
import { KAGERA_DEC_2026_ID } from "../web/data/characters";
import { selectLowStarDuplicateBurnTargets } from "../web/engine/gacha";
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
  claimLimitedCardTx,
  claimVoteRewardTx,
  collectDueRemindersTx,
  getFullState,
  performSinglePullTx,
  performThreeCardDropTx,
  performWorkTx,
  purchaseGemPackTx,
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

test("daily claim grants progressive streak multiplier rewards, enforces 24h cooldown, and resets cleanly after 48h grace", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    const first = claimDailyReward(db, DEFAULT_PLAYER_ID, t0);
    assert.equal(first.streakPayout.streakDay, 1);
    assert.equal(first.streakPayout.multiplier, 1.0);
    assert.equal(first.state.inventory.gold, DAILY_REWARD.gold);
    assert.equal(first.state.inventory.tickets, 0);
    assert.equal(first.state.inventory.ink_essence, 0);
    assert.equal(first.state.inventory.gems, 0);
    assert.equal(first.state.lastDailyAt, t0);
    assert.equal(first.state.dailyStreak, 1);
    assert.equal(first.state.bestDailyStreak, 1);

    // Claiming again before 24h must fail
    assert.throws(
      () => claimDailyReward(db, DEFAULT_PLAYER_ID, t0 + DAILY_COOLDOWN_MS - 1_000),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    // Claiming after 24h (within 48h grace window) succeeds with Day 2 (1.2x) bonus multiplier
    const t1 = t0 + DAILY_COOLDOWN_MS;
    const second = claimDailyReward(db, DEFAULT_PLAYER_ID, t1);
    const day2Payout = calculateDailyStipendPayout(2);
    assert.equal(second.streakPayout.multiplier, 1.2);
    assert.equal(second.streakPayout.bonus.gold, 50);
    assert.equal(second.state.inventory.gold, (DAILY_REWARD.gold ?? 0) + day2Payout.total.gold);
    assert.equal(second.state.inventory.tickets, 0);
    assert.equal(second.state.inventory.ink_essence, 0);
    assert.equal(second.state.dailyStreak, 2);
    assert.equal(second.state.bestDailyStreak, 2);

    // Reading state after missing the 48h grace window truthfully shows effective streak 0 while keeping best
    const tMissed = t1 + DAILY_STREAK_GRACE_MS + 60_000;
    const expiredState = getFullState(db, DEFAULT_PLAYER_ID, tMissed);
    assert.equal(expiredState.dailyStreak, 0);
    assert.equal(expiredState.bestDailyStreak, 2);

    // Claiming after missing the grace window resets active streak & multiplier back to Day 1 (1.0x)
    const restarted = claimDailyReward(db, DEFAULT_PLAYER_ID, tMissed);
    assert.equal(restarted.state.dailyStreak, 1);
    assert.equal(restarted.state.bestDailyStreak, 2);
    assert.equal(restarted.streakPayout.multiplier, 1.0);
    assert.equal(restarted.streakPayout.total.gold, DAILY_REWARD.gold);
  } finally {
    db.close();
  }
});

test("pure daily streak helpers compute effective streak, progressive multipliers, cap at Day 7+, and grace window", () => {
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

  // Verify progressive 7-day multiplier ladder and Day 7+ cap
  assert.equal(DAILY_STREAK_BONUS_TIERS.length, 7);
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 30].map((d) => getDailyStreakMultiplier(d)),
    [1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.5, 2.5, 2.5]
  );
  assert.equal(getDailyStreakBonusTier(0).multiplier, 1.0);
  assert.equal(getDailyStreakBonusTier(9).isCap, true);
  assert.equal(formatStreakMultiplier(2.5), "2.5×");

  const day7 = calculateDailyStipendPayout(7);
  assert.equal(day7.total.gold, 625);
  assert.equal(day7.bonus.gold, 375);
  assert.equal(day7.total.tickets, 0);
  assert.equal(day7.bonus.tickets, 0);
  assert.equal(day7.total.ink_essence, 0);
  assert.equal(day7.bonus.ink_essence, 0);
  assert.equal(day7.isMaxMultiplier, true);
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
        assert.equal(res.state.inventory.gems, 0);
        assert.equal(res.state.inventory.tickets, 0);
        assert.equal(res.state.inventory.ink_essence, 0);
        assert.equal(res.state.inventory.wishlist_charm, masterTier.rewards.wishlist_charm);
        assert.equal(
          res.state.inventory.morph_vial_standard,
          masterTier.rewards.morph_vial_standard
        );
      } else if (day === 20) {
        assert.deepEqual(
          res.unlockedMonthlyTiers.map((t) => t.id),
          ["supreme"]
        );
        assert.deepEqual(res.state.monthlyClaimedTiers, ["master", "supreme"]);
        assert.equal(res.state.inventory.gems, 0);
        assert.equal(res.state.inventory.swap_orb, supremeTier.rewards.swap_orb);
        assert.equal(res.state.inventory.drop_pass, supremeTier.rewards.drop_pass);
      } else if (day === 30) {
        assert.deepEqual(
          res.unlockedMonthlyTiers.map((t) => t.id),
          ["extra_supreme"]
        );
        assert.deepEqual(res.state.monthlyClaimedTiers, ["master", "supreme", "extra_supreme"]);
        assert.equal(res.state.inventory.gems, 0);
        assert.equal(res.state.inventory.tickets, 0);
        assert.equal(res.state.inventory.ink_essence, 0);
        assert.equal(res.state.inventory.aura_scroll, extraTier.rewards.aura_scroll);
        assert.equal(res.state.inventory.morph_vial_mystic, extraTier.rewards.morph_vial_mystic);
      } else {
        // Day 31 must NOT re-grant any monthly tier
        assert.deepEqual(res.unlockedMonthlyTiers, []);
      }
      lastRes = res;
    }

    // Verify exact cumulative gold across 31 consecutive multiplied dailies + all 3 monthly prizes
    let expectedStipendGold = 0;
    for (let day = 1; day <= 31; day++) {
      expectedStipendGold += calculateDailyStipendPayout(day).total.gold;
    }
    const expectedTotalGold =
      expectedStipendGold +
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
    // Earn 3 Drop Tickets via 3 genuine 12h votes
    claimVoteRewardTx(db, DEFAULT_PLAYER_ID, t0);
    claimVoteRewardTx(db, DEFAULT_PLAYER_ID, t0 + VOTE_COOLDOWN_MS);
    claimVoteRewardTx(db, DEFAULT_PLAYER_ID, t0 + VOTE_COOLDOWN_MS * 2);

    const pullBase = t0 + VOTE_COOLDOWN_MS * 2 + 10;
    // Pull two 1★ cards using Tickets
    const pullA = performSinglePullTx(db, DEFAULT_PLAYER_ID, { now: pullBase, randomFn: () => 0.01 });
    const pullB = performSinglePullTx(db, DEFAULT_PLAYER_ID, { now: pullBase + 10, randomFn: () => 0.01 });
    // Pull one natural 5★ card using 3rd Ticket
    const pullMint = performSinglePullTx(db, DEFAULT_PLAYER_ID, {
      now: pullBase + 20,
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
    // Earn real currencies via 2 daily claims (Gold), 1 vote (Ticket), and Gem Store (Gems -> Frame & Ink)
    claimDailyReward(db, DEFAULT_PLAYER_ID, t0);
    claimDailyReward(db, DEFAULT_PLAYER_ID, t0 + DAILY_COOLDOWN_MS);
    claimVoteRewardTx(db, DEFAULT_PLAYER_ID, t0);
    purchaseGemPackTx(db, DEFAULT_PLAYER_ID, "gem_pack_collector", t0 + 5);
    purchaseShopItemTx(db, DEFAULT_PLAYER_ID, "buy_ink_small", t0 + 6);
    purchaseShopItemTx(db, DEFAULT_PLAYER_ID, "buy_ink_small", t0 + 7);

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

    // Work with 0 cards gives base payout (60 Gold, 0 Ink) and enforces 1h cooldown
    const w1 = performWorkTx(db, userId, t0);
    assert.deepEqual(w1.payout, calculateWorkPayout(0, 0));
    assert.equal(w1.state.inventory.gold, 60);
    assert.equal(w1.state.inventory.ink_essence, 0);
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
    // Minigame never grants free Tickets, Ink Essence, or Gems
    assert.equal(answered.state.inventory.tickets, 0);
    assert.equal(answered.state.inventory.ink_essence, 0);
    assert.equal(answered.state.inventory.gems, 0);
  } finally {
    db.close();
  }
});

test("real-money Gem Store, Gem-only Ink & Ticket Exchange, and 12h Vote rewards enforce strict scarcity", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_000_000_000;
    const userId = "collector_scarce_1";

    // Catalog invariants: Ink & Tickets are ONLY sold in gem_shop for Gems (never Gold)
    const inkItems = SHOP_CATALOG.filter(
      (i) => i.reward.kind === "stackable" && i.reward.slug === "ink_essence"
    );
    assert.ok(inkItems.length >= 3);
    for (const item of inkItems) {
      assert.equal(item.section, "gem_shop");
      assert.ok(item.costs.every((c) => c.slug === "gems"));
    }

    const ticketItems = SHOP_CATALOG.filter(
      (i) => i.reward.kind === "stackable" && i.reward.slug === "tickets"
    );
    assert.ok(ticketItems.length >= 2);
    for (const item of ticketItems) {
      assert.equal(item.section, "gem_shop");
      assert.ok(item.costs.every((c) => c.slug === "gems"));
    }

    const frameItems = SHOP_CATALOG.filter((i) => i.reward.kind === "frame_instance");
    assert.ok(frameItems.length >= 4);
    for (const item of frameItems) {
      assert.equal(item.section, "frames");
      assert.equal(item.costs.length, 1);
      assert.equal(item.costs[0].slug, "gems");
      assert.ok(item.costs[0].quantity > 0);
    }

    // Cannot buy Ink, Tickets, or Frames with 0 Gems (even with lots of Gold)
    claimDailyReward(db, userId, t0);
    assert.throws(
      () => purchaseShopItemTx(db, userId, "buy_ink_small", t0 + 10),
      (err: unknown) => err instanceof EconomyError && /Gems/i.test(err.message)
    );
    assert.throws(
      () => purchaseShopItemTx(db, userId, "buy_ticket_single", t0 + 20),
      (err: unknown) => err instanceof EconomyError && /Gems/i.test(err.message)
    );
    assert.throws(
      () => purchaseShopItemTx(db, userId, "craft_frame_glitch_crt", t0 + 25),
      (err: unknown) => err instanceof EconomyError && /Gems/i.test(err.message)
    );

    // Vote grants +1 Drop Ticket and enforces 12-hour cooldown
    const v1 = claimVoteRewardTx(db, userId, t0 + 30);
    assert.equal(v1.granted.tickets, 1);
    assert.equal(v1.votesCount, 1);
    assert.equal(v1.state.inventory.tickets, 1);
    assert.equal(v1.state.votesCount, 1);
    assert.equal(v1.state.lastVoteAt, t0 + 30);

    assert.throws(
      () => claimVoteRewardTx(db, userId, t0 + 30 + VOTE_COOLDOWN_MS - 1_000),
      (err: unknown) => err instanceof EconomyError && err.statusCode === 400
    );

    const v2 = claimVoteRewardTx(db, userId, t0 + 30 + VOTE_COOLDOWN_MS);
    assert.equal(v2.votesCount, 2);
    assert.equal(v2.state.inventory.tickets, 2);

    // Purchase real-money USD Gem pack -> records SQLite order and credits Gems
    const order = purchaseGemPackTx(db, userId, "gem_pack_starter", t0 + 100);
    assert.equal(typeof order.orderId, "string");
    assert.ok(order.orderId.startsWith("gem_"));
    assert.equal(order.pack.priceUsdCents, 199);
    assert.equal(order.state.inventory.gems, 100);

    const orderRow = db
      .prepare(`SELECT pack_id, gems_granted, amount_usd_cents, currency, status FROM gem_orders WHERE id = ?`)
      .get(order.orderId) as {
      pack_id: string;
      gems_granted: number;
      amount_usd_cents: number;
      currency: string;
      status: string;
    };
    assert.deepEqual(orderRow, {
      pack_id: "gem_pack_starter",
      gems_granted: 100,
      amount_usd_cents: 199,
      currency: "USD",
      status: "completed",
    });

    // Spend Gems for Ink Essence (25 Gems -> +10 Ink) and Drop Ticket (40 Gems -> +1 Ticket)
    const inkBuy = purchaseShopItemTx(db, userId, "buy_ink_small", t0 + 110);
    assert.equal(inkBuy.state.inventory.gems, 75);
    assert.equal(inkBuy.state.inventory.ink_essence, 10);

    const ticketBuy = purchaseShopItemTx(db, userId, "buy_ticket_single", t0 + 120);
    assert.equal(ticketBuy.state.inventory.gems, 35);
    assert.equal(ticketBuy.state.inventory.tickets, 3);

    // Still cannot afford 60-Gem Obsidian Border frame with 35 Gems (even with Gold & 10 Ink)
    assert.throws(
      () => purchaseShopItemTx(db, userId, "craft_frame_glitch_crt", t0 + 125),
      (err: unknown) => err instanceof EconomyError && /Gems/i.test(err.message)
    );

    // Top up Gems and buy Minimalist Obsidian Border (60 Gems only — 0 Gold, 0 Ink spent)
    purchaseGemPackTx(db, userId, "gem_pack_starter", t0 + 130); // 35 + 100 = 135 Gems
    const goldBeforeFrame = getFullState(db, userId, t0 + 135).inventory.gold;
    const inkBeforeFrame = getFullState(db, userId, t0 + 135).inventory.ink_essence;
    const frameBuy = purchaseShopItemTx(db, userId, "craft_frame_glitch_crt", t0 + 140);
    assert.ok(frameBuy.createdInstanceId);
    assert.equal(frameBuy.state.inventory.gems, 75);
    assert.equal(frameBuy.state.inventory.gold, goldBeforeFrame);
    assert.equal(frameBuy.state.inventory.ink_essence, inkBeforeFrame);
    assert.equal(frameBuy.state.cosmeticInstances.length, 1);
  } finally {
    db.close();
  }
});

test("December 2026 limited card enforces Dec 2026 window, 1 claim per collector, no star polish, and quick-burn protection", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const userId = "dec2026_player";
    const beforeWindow = Date.UTC(2026, 10, 30, 23, 59, 59); // Nov 30, 2026
    const inWindow = Date.UTC(2026, 11, 10, 12, 0, 0); // Dec 10, 2026
    const afterWindow = Date.UTC(2027, 0, 1, 0, 0, 0); // Jan 1, 2027

    assert.throws(
      () => claimLimitedCardTx(db, userId, KAGERA_DEC_2026_ID, beforeWindow),
      (err: unknown) => err instanceof EconomyError && /December 2026/i.test(err.message)
    );

    assert.throws(
      () => claimLimitedCardTx(db, userId, KAGERA_DEC_2026_ID, afterWindow),
      (err: unknown) => err instanceof EconomyError && /December 2026/i.test(err.message)
    );

    const claimed = claimLimitedCardTx(db, userId, KAGERA_DEC_2026_ID, inWindow);
    assert.equal(claimed.card.characterId, KAGERA_DEC_2026_ID);
    assert.ok(claimed.card.code.length >= 3);
    assert.deepEqual(claimed.state.claimedLimitedIds, [KAGERA_DEC_2026_ID]);
    assert.equal(claimed.state.cards.length, 1);

    // Second claim by same user must fail
    assert.throws(
      () => claimLimitedCardTx(db, userId, KAGERA_DEC_2026_ID, inWindow + 60_000),
      (err: unknown) => err instanceof EconomyError && /already claimed/i.test(err.message)
    );

    // Star polish must be blocked for limited-edition cards
    assert.throws(
      () => upgradeCardStarTx(db, userId, claimed.card.code, inWindow + 120_000),
      (err: unknown) => err instanceof EconomyError && /cannot be polished/i.test(err.message)
    );

    // Quick-burn duplicate selector must never target limited-edition cards even if stars were low
    const syntheticLowStarLimited = [
      { ...claimed.card, code: "aa1", stars: 1 as const, isNaturalMint: false },
      { ...claimed.card, code: "aa2", stars: 1 as const, isNaturalMint: false },
    ];
    assert.deepEqual(selectLowStarDuplicateBurnTargets(syntheticLowStarLimited).codes, []);
  } finally {
    db.close();
  }
});

test("parseBuyQueryAndQuantity parses drop/grab aliases, quantities, and rejects invalid amounts", () => {
  assert.deepEqual(parseBuyQueryAndQuantity("drop"), { itemQuery: "buy_extra_drop", quantity: 1 });
  assert.deepEqual(parseBuyQueryAndQuantity("drop 5"), { itemQuery: "buy_extra_drop", quantity: 5 });
  assert.deepEqual(parseBuyQueryAndQuantity("drops 3"), { itemQuery: "buy_extra_drop", quantity: 3 });
  assert.deepEqual(parseBuyQueryAndQuantity("extra drop 4"), { itemQuery: "buy_extra_drop", quantity: 4 });
  assert.deepEqual(parseBuyQueryAndQuantity("ed 2"), { itemQuery: "buy_extra_drop", quantity: 2 });
  assert.deepEqual(parseBuyQueryAndQuantity("5 drop"), { itemQuery: "buy_extra_drop", quantity: 5 });

  assert.deepEqual(parseBuyQueryAndQuantity("grab"), { itemQuery: "buy_extra_grab", quantity: 1 });
  assert.deepEqual(parseBuyQueryAndQuantity("grab 4"), { itemQuery: "buy_extra_grab", quantity: 4 });
  assert.deepEqual(parseBuyQueryAndQuantity("extra grabs 2"), { itemQuery: "buy_extra_grab", quantity: 2 });
  assert.deepEqual(parseBuyQueryAndQuantity("eg 3"), { itemQuery: "buy_extra_grab", quantity: 3 });
  assert.deepEqual(parseBuyQueryAndQuantity("3 grab"), { itemQuery: "buy_extra_grab", quantity: 3 });

  // Preserves Drop Pass and Gem Pack lookups cleanly
  assert.deepEqual(parseBuyQueryAndQuantity("drop_pass"), { itemQuery: "drop_pass", quantity: 1 });
  assert.deepEqual(parseBuyQueryAndQuantity("drop pass"), { itemQuery: "drop pass", quantity: 1 });
  assert.deepEqual(parseBuyQueryAndQuantity("drop_pass 2"), { itemQuery: "drop_pass", quantity: 2 });

  // Explicit slash command amount works and overrides default
  assert.deepEqual(parseBuyQueryAndQuantity("drop", 6), { itemQuery: "buy_extra_drop", quantity: 6 });

  // Rejects zero, negative, decimal, huge, and non-numeric amounts
  assert.ok(parseBuyQueryAndQuantity("drop 0").error);
  assert.ok(parseBuyQueryAndQuantity("grab -2").error);
  assert.ok(parseBuyQueryAndQuantity("drop 1.5").error);
  assert.ok(parseBuyQueryAndQuantity("grab 5000").error);
  assert.ok(parseBuyQueryAndQuantity("drop abc").error);
});

test("buying Extra Drops and Extra Grabs with Tickets bypasses Drop & Grab cooldowns without resetting normal timers", () => {
  const db = openKageraDatabase(":memory:");
  try {
    const t0 = 1_700_200_000_000;
    const userId = "ticket_buyer_1";

    // Earn 5 Tickets via 5 votes (spaced by 12h)
    for (let i = 0; i < 5; i += 1) {
      claimVoteRewardTx(db, userId, t0 + i * VOTE_COOLDOWN_MS);
    }
    const afterVotes = t0 + 5 * VOTE_COOLDOWN_MS;
    assert.equal(getFullState(db, userId, afterVotes).inventory.tickets, 5);

    // Spend 3 Tickets -> 3 Extra Drops, and 2 Tickets -> 2 Extra Grabs
    const buyDrops = purchaseShopItemTx(db, userId, "buy_extra_drop", afterVotes, 3);
    assert.equal(buyDrops.quantity, 3);
    assert.equal(buyDrops.state.inventory.tickets, 2);
    assert.equal(buyDrops.state.inventory.extra_drop, 3);

    const buyGrabs = purchaseShopItemTx(db, userId, "buy_extra_grab", afterVotes + 100, 2);
    assert.equal(buyGrabs.quantity, 2);
    assert.equal(buyGrabs.state.inventory.tickets, 0);
    assert.equal(buyGrabs.state.inventory.extra_grab, 2);

    // Buying with 0 Tickets fails cleanly
    assert.throws(
      () => purchaseShopItemTx(db, userId, "buy_extra_drop", afterVotes + 200, 1),
      (err: unknown) => err instanceof EconomyError && /Drop Tickets/i.test(err.message)
    );

    // Normal drop uses regular cooldown and preserves all 3 Extra Drops
    const d1 = performThreeCardDropTx(db, userId, { now: afterVotes + 1_000, randomFn: () => 0.2 });
    assert.equal(d1.usedExtraDrop, false);
    assert.equal(d1.state.inventory.extra_drop, 3);
    assert.equal(d1.state.lastDropAt, afterVotes + 1_000);

    // Second drop 10s later (while on 5m cooldown) automatically consumes 1 Extra Drop and keeps lastDropAt unchanged
    const d2 = performThreeCardDropTx(db, userId, { now: afterVotes + 11_000, randomFn: () => 0.4 });
    assert.equal(d2.usedExtraDrop, true);
    assert.equal(d2.state.inventory.extra_drop, 2);
    assert.equal(d2.state.lastDropAt, afterVotes + 1_000);

    // Normal claim uses regular grab cooldown and preserves both Extra Grabs
    const g1 = claimDropSlotTx(db, userId, 0, afterVotes + 12_000);
    assert.equal(g1.usedExtraGrab, false);
    assert.equal(g1.state.inventory.extra_grab, 2);
    assert.equal(g1.state.lastGrabAt, afterVotes + 12_000);

    // Second claim 1s later (while on 3m grab cooldown) automatically consumes 1 Extra Grab and keeps lastGrabAt unchanged
    const g2 = claimDropSlotTx(db, userId, 1, afterVotes + 13_000);
    assert.equal(g2.usedExtraGrab, true);
    assert.equal(g2.state.inventory.extra_grab, 1);
    assert.equal(g2.state.lastGrabAt, afterVotes + 12_000);

    // Third claim 1s later consumes final Extra Grab
    const g3 = claimDropSlotTx(db, userId, 2, afterVotes + 14_000);
    assert.equal(g3.usedExtraGrab, true);
    assert.equal(g3.state.inventory.extra_grab, 0);

    // Drop again via Extra Drop, then try claiming while on cooldown with 0 Extra Grabs -> blocked cleanly
    performThreeCardDropTx(db, userId, { now: afterVotes + 15_000, randomFn: () => 0.6 });
    assert.throws(
      () => claimDropSlotTx(db, userId, 0, afterVotes + 16_000),
      (err: unknown) => err instanceof EconomyError && /cooldown/i.test(err.message)
    );
  } finally {
    db.close();
  }
});




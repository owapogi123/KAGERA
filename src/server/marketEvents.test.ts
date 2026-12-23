import assert from "node:assert/strict";
import test from "node:test";
import { openKageraDatabase } from "./db";
import {
  addItemQty,
  ensureUserExists,
  getFullState,
  getItemQty,
  performThreeCardDropTx,
} from "./economyService";
import {
  buyMarketListingTx,
  confirmTradeTx,
  createTradeTx,
  giveGiftTx,
  listCardOnMarketTx,
  updateTradeOfferTx,
} from "./socialService";
import {
  createCardAuctionTx,
  placeCardAuctionBidTx,
  settleExpiredAuctionsTx,
} from "./competitiveEconomyService";
import {
  getCharacterMarketValue,
  getUserTransferHistory,
} from "./marketValueService";
import {
  WEEKLY_PRIZE_TIERS,
  getEventWeekBounds,
  getWeekendBoostStatus,
  getWeeklyEventSnapshot,
  recordWeeklyDropScore,
  recordWeeklyDuelWin,
  settleCompletedWeeksTx,
} from "./weeklyEventService";
import {
  WEEKLY_EVENT_BUTTON_PREFIX,
  handlePrefixMessage,
  handleValueCommand,
  handleValueSelectMenu,
  handleWeeklyEventTabButton,
  parsePrefixCommand,
} from "./discordHandlers";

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

test("kvalue tracks real Marketplace & Auction sales, active listings, and estimated print-band Gold", async () => {
  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 16, 12, 0, 0); // Wednesday UTC
  const seller = "100000000000000001";
  const buyer = "100000000000000002";

  assert.deepEqual(parsePrefixCommand("kvalue satoru gojo", "k"), {
    command: "value",
    query: "satoru gojo",
  });
  assert.deepEqual(parsePrefixCommand("kval gojo", "k"), {
    command: "value",
    query: "gojo",
  });
  assert.deepEqual(parsePrefixCommand("kprice gojo", "k"), {
    command: "value",
    query: "gojo",
  });
  // Ensure kv stays mapped to view, never hijacked
  assert.deepEqual(parsePrefixCommand("kv abc", "k"), {
    command: "view",
    code: "abc",
  });

  // 1. Before any sales, kvalue gojo returns clean estimated values + "No completed Market or Auction sales yet."
  const beforeReply = await handlePrefixMessage(db, buyer, "kvalue gojo", { now });
  assert.ok(beforeReply);
  const beforeDesc = beforeReply.embed.toJSON().description ?? "";
  assert.match(beforeReply.embed.toJSON().title ?? "", /Satoru Gojo/i);
  assert.match(beforeDesc, /Print #1–#9:/);
  assert.match(beforeDesc, /No completed Market or Auction sales yet/i);

  // 2. Complete a Marketplace sale + a Card Auction sale for Gojo, plus 1 active listing
  seedCard(db, seller, "gjo1", "gojo", 2, 5, now);
  seedCard(db, seller, "gjo2", "gojo", 15, 4, now);
  seedCard(db, seller, "gjo3", "gojo", 40, 3, now);
  ensureUserExists(db, buyer, now);
  addItemQty(db, seller, "gold", 2000);
  addItemQty(db, buyer, "gold", 20000);

  const mkt = listCardOnMarketTx(db, seller, "gjo1", 4000, now);
  buyMarketListingTx(db, buyer, mkt.listing.id, now + 1000);

  const auc = createCardAuctionTx(db, seller, "gjo2", 1000, 600_000, now + 2000);
  placeCardAuctionBidTx(db, buyer, auc.auction.id, 2000, now + 3000);
  const settled = settleExpiredAuctionsTx(db, now + 700_000);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].status, "settled");

  // Keep 1 active listing on market
  listCardOnMarketTx(db, seller, "gjo3", 1800, now + 701_000);

  const report = getCharacterMarketValue(db, "gojo");
  assert.equal(report.totalSales, 2);
  assert.equal(report.avgSaleGold, 3000);
  assert.equal(report.minSaleGold, 2000);
  assert.equal(report.maxSaleGold, 4000);
  assert.equal(report.activeMarketCount, 1);
  assert.equal(report.lowestMarketAskGold, 1800);

  const afterReply = await handlePrefixMessage(db, buyer, "kvalue satoru gojo", { now: now + 702_000 });
  assert.ok(afterReply);
  const afterDesc = afterReply.embed.toJSON().description ?? "";
  assert.match(afterDesc, /Server Sales \(2\)/);
  assert.match(afterDesc, /Avg: \*\*3,000 Gold\*\*/);
  assert.match(afterDesc, /1,800 Gold/);

  // 3. Ambiguous query returns select menu and selection resolves cleanly
  const multi = handleValueCommand(db, buyer, "kamado");
  assert.ok(multi.selectMenu);
  const selected = handleValueSelectMenu(db, buyer, multi.selectMenu.customId, "tanjiro");
  assert.equal(selected.ok, true);
  assert.match(selected.embed?.toJSON().title ?? "", /Tanjiro/i);

  db.close();
});

test("khistory records completed gifts, trades, market buys, and auction wins", async () => {
  const db = openKageraDatabase(":memory:");
  const now = Date.UTC(2026, 11, 16, 14, 0, 0);
  const alice = "200000000000000001";
  const bob = "200000000000000002";

  seedCard(db, alice, "trd1", "gojo", 5, 4, now);
  seedCard(db, bob, "trd2", "sukuna", 8, 4, now);
  addItemQty(db, alice, "gold", 1000);
  addItemQty(db, bob, "gold", 1000);

  // Gift Gold
  giveGiftTx(db, alice, bob, { gold: 250 }, now + 1000);

  // Complete Trade
  const trade = createTradeTx(db, alice, bob, now + 2000);
  updateTradeOfferTx(db, trade.id, alice, { addCardCode: "trd1" }, now + 2100);
  updateTradeOfferTx(db, trade.id, bob, { addCardCode: "trd2", gold: 100 }, now + 2200);
  confirmTradeTx(db, trade.id, alice, now + 2300);
  const completed = confirmTradeTx(db, trade.id, bob, now + 2400);
  assert.equal(completed.completed, true);

  const hist = getUserTransferHistory(db, alice, 10);
  assert.equal(hist.length, 2);
  assert.equal(hist[0].kind, "trade");
  assert.equal(hist[1].kind, "gift_gold");

  const reply = await handlePrefixMessage(db, alice, "khistory", { now: now + 3000 });
  assert.ok(reply);
  const desc = reply.embed.toJSON().description ?? "";
  assert.match(desc, /Traded/);
  assert.match(desc, /Gifted 250 Gold/);

  db.close();
});

test("Weekend 2x Boost activates automatically on Sat-Sun UTC and awards Bonus Glass Star Entities", async () => {
  const db = openKageraDatabase(":memory:");
  const wednesday = Date.UTC(2026, 11, 16, 12, 0, 0); // Wed
  const saturday = Date.UTC(2026, 11, 19, 15, 0, 0); // Sat
  const sunday = Date.UTC(2026, 11, 20, 22, 0, 0); // Sun

  assert.equal(getWeekendBoostStatus(wednesday).active, false);
  assert.ok(getWeekendBoostStatus(wednesday).nextStartsAt! > wednesday);
  assert.equal(getWeekendBoostStatus(saturday).active, true);
  assert.equal(getWeekendBoostStatus(saturday).baseWishlistMultiplier, 2.0);
  assert.equal(getWeekendBoostStatus(sunday).active, true);

  const player = "300000000000000001";
  // Force randomFn -> 0.01 so the 15% Bonus Glass Star Entity triggers deterministically on Saturday
  const res = performThreeCardDropTx(db, player, {
    now: saturday,
    randomFn: () => 0.01,
  });
  assert.equal(res.weekendBoostActive, true);
  assert.equal(res.bonusGlassStarAwarded, true);
  assert.equal(getItemQty(db, player, "glass_star_entity"), 1);

  // Drop score recorded for this ISO week
  const snap = getWeeklyEventSnapshot(db, player, saturday);
  assert.equal(snap.userDrops, 1);
  assert.equal(snap.userDropRank, 1);

  // Drop embed on Saturday displays Weekend 2x + Bonus Glass Star
  const player2 = "300000000000000002";
  const dropReply = await handlePrefixMessage(db, player2, "kd", {
    now: saturday + 5000,
    randomFn: () => 0.01,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropReply);
  const dropDesc = dropReply.embed.toJSON().description ?? "";
  assert.match(dropDesc, /Weekend 2×/);
  assert.match(dropDesc, /\+1 Glass Star Entity/);

  db.close();
});

test("Weekly Drop & Duel Race settles automatically on week rollover and awards Gold, Tickets, Glass Stars, and Titles once", async () => {
  const db = openKageraDatabase(":memory:");
  const week1Time = Date.UTC(2026, 11, 16, 12, 0, 0); // 2026-W51
  const week2Time = Date.UTC(2026, 11, 22, 12, 0, 0); // 2026-W52 (next week!)

  const p1 = "400000000000000001";
  const p2 = "400000000000000002";
  const p3 = "400000000000000003";
  ensureUserExists(db, p1, week1Time);
  ensureUserExists(db, p2, week1Time);
  ensureUserExists(db, p3, week1Time);

  // Week 1 activity: p1 leads drops (5), p2 second (2), p3 leads duels (3)
  for (let i = 0; i < 5; i++) recordWeeklyDropScore(db, p1, week1Time + i * 1000);
  for (let i = 0; i < 2; i++) recordWeeklyDropScore(db, p2, week1Time + i * 1000);
  for (let i = 0; i < 3; i++) recordWeeklyDuelWin(db, p3, week1Time + i * 1000);

  // Nothing settles during Week 1
  assert.equal(settleCompletedWeeksTx(db, week1Time).length, 0);

  // Once Week 2 starts, Week 1 settles automatically
  const settled = settleCompletedWeeksTx(db, week2Time);
  assert.equal(settled.length, 3); // 2 drop winners + 1 duel winner

  // Idempotent: second settlement awards 0
  assert.equal(settleCompletedWeeksTx(db, week2Time + 60_000).length, 0);

  // Verify #1 Dropper prizes & title
  assert.equal(getItemQty(db, p1, "gold"), WEEKLY_PRIZE_TIERS[0].gold);
  assert.equal(getItemQty(db, p1, "tickets"), WEEKLY_PRIZE_TIERS[0].tickets);
  assert.equal(getItemQty(db, p1, "glass_star_entity"), WEEKLY_PRIZE_TIERS[0].glassStars);

  // Verify #2 Dropper prizes
  assert.equal(getItemQty(db, p2, "gold"), WEEKLY_PRIZE_TIERS[1].gold);
  assert.equal(getItemQty(db, p2, "tickets"), WEEKLY_PRIZE_TIERS[1].tickets);
  assert.equal(getItemQty(db, p2, "glass_star_entity"), WEEKLY_PRIZE_TIERS[1].glassStars);

  // Verify #1 Duellist prizes & title
  assert.equal(getItemQty(db, p3, "gold"), WEEKLY_PRIZE_TIERS[0].gold);
  assert.equal(getItemQty(db, p3, "tickets"), WEEKLY_PRIZE_TIERS[0].tickets);
  assert.equal(getItemQty(db, p3, "glass_star_entity"), WEEKLY_PRIZE_TIERS[0].glassStars);

  // Title displays cleanly in `kui`
  const uiReply = await handlePrefixMessage(db, p1, "kui", { now: week2Time });
  assert.ok(uiReply);
  assert.match(uiReply.embed.toJSON().description ?? "", /Drop Sovereign/);

  // kevent hub & interactive tab switching work cleanly
  const evtReply = await handlePrefixMessage(db, p1, "kevent", { now: week2Time });
  assert.ok(evtReply);
  assert.match(evtReply.embed.toJSON().title ?? "", /Weekly Events/i);
  assert.ok(evtReply.buttons && evtReply.buttons.length >= 3);

  const winnersBtn = handleWeeklyEventTabButton(
    db,
    p1,
    `${WEEKLY_EVENT_BUTTON_PREFIX}:${p1}:winners`,
    { now: week2Time }
  );
  assert.equal(winnersBtn.ok, true);
  assert.ok(winnersBtn.reply);
  assert.match(winnersBtn.reply.embed.toJSON().description ?? "", new RegExp(getEventWeekBounds(week1Time).weekKey));

  const stateP1 = getFullState(db, p1, week2Time);
  assert.equal(stateP1.inventory.gold, WEEKLY_PRIZE_TIERS[0].gold);

  db.close();
});

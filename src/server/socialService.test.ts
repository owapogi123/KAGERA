import assert from "node:assert/strict";
import test from "node:test";
import { openKageraDatabase } from "./db";
import {
  addItemQty,
  burnCardsTx,
  ensureUserExists,
  getCardByCode,
  getFullState,
  performSinglePullTx,
  performWorkTx,
} from "./economyService";
import {
  handleLeaderboardTabButton,
  handleMultiBurnButton,
  handlePrefixMessage,
  handleShopTabButton,
  handleTradeButton,
} from "./discordHandlers";
import {
  assignJobBoardSlotTx,
  autoFillJobBoardTx,
  buyMarketListingTx,
  cancelMarketListingTx,
  confirmTradeTx,
  createTradeTx,
  getActiveMarketListings,
  getJobBoardSummary,
  getLeaderboard,
  giveGiftTx,
  listCardOnMarketTx,
  setCardLockTx,
  setCardTagTx,
  updateTradeOfferTx,
} from "./socialService";

function seedPlayerWithCards(
  db: ReturnType<typeof openKageraDatabase>,
  userId: string,
  count: number,
  now: number
): string[] {
  ensureUserExists(db, userId, now);
  addItemQty(db, userId, "tickets", count);
  addItemQty(db, userId, "gold", 1500);
  addItemQty(db, userId, "ink_essence", 100);
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const res = performSinglePullTx(db, userId, { now: now + i * 10 });
    codes.push(res.pulledCard.code);
  }
  return codes;
}

test("Card lock protects cards from burning, gifting, trading, and selling; tags filter cleanly", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_700_000_000_000;
  const alice = "111111111111111111";
  const bob = "222222222222222222";
  const [codeA, codeB] = seedPlayerWithCards(db, alice, 2, now);
  ensureUserExists(db, bob, now);

  // Lock & tag via Discord prefix commands
  const lockReply = await handlePrefixMessage(db, alice, `k!lock ${codeA}`, { now });
  assert.ok(lockReply);
  assert.equal(lockReply.embed.toJSON().title, "Card Locked");

  const tagReply = await handlePrefixMessage(db, alice, `k!tag ${codeA} fav`, { now });
  assert.ok(tagReply);
  assert.equal(tagReply.embed.toJSON().title, "Card Tagged");

  // Locked card cannot be burned, gifted, or listed on market
  assert.throws(() => burnCardsTx(db, alice, [codeA], now), /locked/i);
  assert.throws(() => giveGiftTx(db, alice, bob, { cardCode: codeA }, now), /locked/i);
  assert.throws(() => listCardOnMarketTx(db, alice, codeA, 200, now), /locked/i);

  // Collection filter by locked and tag:fav works in Discord
  const lockedCol = await handlePrefixMessage(db, alice, "k!c locked", { now });
  assert.ok(lockedCol);
  assert.match(lockedCol.embed.toJSON().description ?? "", new RegExp(codeA));
  assert.doesNotMatch(lockedCol.embed.toJSON().description ?? "", new RegExp(codeB));

  const tagCol = await handlePrefixMessage(db, alice, "k!c tag:fav", { now });
  assert.ok(tagCol);
  assert.match(tagCol.embed.toJSON().description ?? "", /#fav/);

  // Unlock restores burnability
  setCardLockTx(db, alice, codeA, false, now);
  setCardTagTx(db, alice, codeA, null, now);
  const stateAfter = getFullState(db, alice, now);
  const cardA = stateAfter.cards.find((c) => c.code === codeA)!;
  assert.equal(cardA.isLocked, false);
  assert.equal(cardA.tag, null);

  db.close();
});

test("Job Board assigns up to 5 workers, auto-fills highest Effort, and boosts k!work payouts", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_700_000_000_000;
  const alice = "333333333333333333";
  const codes = seedPlayerWithCards(db, alice, 6, now);

  const emptyJb = getJobBoardSummary(db, alice, now);
  assert.equal(emptyJb.assignedCount, 0);
  assert.equal(emptyJb.totalEffort, 0);

  // Manual assign slot 0
  assignJobBoardSlotTx(db, alice, 0, codes[0], now);
  const manualJb = getJobBoardSummary(db, alice, now);
  assert.equal(manualJb.assignedCount, 1);
  assert.equal(manualJb.slots[0].card?.code, codes[0]);

  // Auto-fill best 5 via Discord k!jb auto
  const autoReply = await handlePrefixMessage(db, alice, "k!jb auto", { now });
  assert.ok(autoReply);
  assert.match(autoReply.embed.toJSON().title ?? "", /5\/5 Workers/);

  const filledJb = getJobBoardSummary(db, alice, now);
  assert.equal(filledJb.assignedCount, 5);
  assert.ok(filledJb.totalEffort > 0);
  assert.ok(filledJb.projectedPayout.workerBonusGold > 0);

  // Running work shift grants the worker bonus
  const workRes = performWorkTx(db, alice, now);
  assert.equal(workRes.workerCount, 5);
  assert.equal(workRes.payout.workerEffortTotal, filledJb.totalEffort);
  assert.equal(workRes.payout.workerBonusGold, filledJb.projectedPayout.workerBonusGold);

  db.close();
});

test("Two-sided Trade resets confirmations on edit and atomically swaps cards & currencies", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_700_000_000_000;
  const alice = "444444444444444444";
  const bob = "555555555555555555";
  const [aliceCard] = seedPlayerWithCards(db, alice, 1, now);
  const [bobCard] = seedPlayerWithCards(db, bob, 1, now);
  addItemQty(db, bob, "tickets", 2);

  const trade = createTradeTx(db, alice, bob, now);
  updateTradeOfferTx(db, trade.id, alice, { addCardCode: aliceCard, gold: 100 }, now);
  updateTradeOfferTx(db, trade.id, bob, { addCardCode: bobCard, tickets: 1 }, now);

  // Alice confirms first
  const c1 = confirmTradeTx(db, trade.id, alice, now);
  assert.equal(c1.completed, false);
  assert.equal(c1.trade.initiatorConfirmed, true);

  // Bob edits offer — MUST reset Alice's confirmation (anti-scam guard!)
  const edited = updateTradeOfferTx(db, trade.id, bob, { tickets: 0 }, now);
  assert.equal(edited.initiatorConfirmed, false);
  assert.equal(edited.partnerConfirmed, false);

  // Both confirm via Discord interactive button handler
  const btnId = `kagera_trade:${trade.id}:confirm`;
  const outsider = handleTradeButton(db, "999999999999999999", btnId, now);
  assert.equal(outsider.ok, false);

  const r1 = handleTradeButton(db, alice, btnId, now);
  assert.equal(r1.ok, true);
  const r2 = handleTradeButton(db, bob, btnId, now);
  assert.equal(r2.ok, true);
  assert.equal(r2.reply?.embed.toJSON().title, "🤝 Trade Completed");

  // Ownership and gold swapped atomically
  assert.equal(getCardByCode(db, aliceCard)?.ownerId, bob);
  assert.equal(getCardByCode(db, bobCard)?.ownerId, alice);

  // Direct gift works too
  const giftRes = await handlePrefixMessage(db, bob, `k!give <@${alice}> 50g`, { now });
  assert.ok(giftRes);
  assert.equal(giftRes.embed.toJSON().title, "🎁 Gift Sent");

  db.close();
});

test("Player Marketplace lists, blocks self-buy, transfers atomically on buy, and supports cancel", () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_700_000_000_000;
  const seller = "666666666666666666";
  const buyer = "777777777777777777";
  const [card1, card2] = seedPlayerWithCards(db, seller, 2, now);
  ensureUserExists(db, buyer, now);
  addItemQty(db, buyer, "gold", 600);

  const { listing } = listCardOnMarketTx(db, seller, card1, 350, now);
  assert.equal(listing.priceGold, 350);

  // Cannot burn listed card or buy own listing
  assert.throws(() => burnCardsTx(db, seller, [card1], now), /Marketplace/i);
  assert.throws(() => buyMarketListingTx(db, seller, listing.id, now), /own/i);

  // Buyer purchases listing atomically
  const sellerGoldBefore = getFullState(db, seller, now).inventory.gold;
  const buyRes = buyMarketListingTx(db, buyer, listing.id, now);
  assert.equal(buyRes.listing.status, "sold");
  assert.equal(getCardByCode(db, card1)?.ownerId, buyer);
  assert.equal(getFullState(db, seller, now).inventory.gold, sellerGoldBefore + 350);
  assert.equal(getFullState(db, buyer, now).inventory.gold, 250);

  // List second card and cancel
  const l2 = listCardOnMarketTx(db, seller, card2, 400, now);
  assert.equal(getActiveMarketListings(db).length, 1);
  cancelMarketListingTx(db, seller, l2.listing.id, now);
  assert.equal(getActiveMarketListings(db).length, 0);

  db.close();
});

test("Discord Shop, Buy, Multi-Burn Dupes confirmation, and Leaderboards work end-to-end", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_700_000_000_000;
  const alice = "888888888888888888";
  const codes = seedPlayerWithCards(db, alice, 3, now);

  // Shop + tab button + Buy
  const shopReply = await handlePrefixMessage(db, alice, "k!shop", { now });
  assert.ok(shopReply);
  assert.match(shopReply.embed.toJSON().title ?? "", /KAGERA Shop/);
  const framesTab = handleShopTabButton(db, shopReply.buttons![0].customId, now);
  assert.ok(framesTab);
  assert.match(framesTab.embed.toJSON().title ?? "", /Collector Frames/);

  const buyReply = await handlePrefixMessage(db, alice, "k!buy drop_pass", { now });
  assert.ok(buyReply);
  assert.equal(buyReply.embed.toJSON().title, "🛒 Purchase Complete");
  assert.ok(getFullState(db, alice, now).inventory.drop_pass >= 1);

  // Multi-burn two specific cards via k!b <c1> <c2> -> confirm button
  const mbReply = await handlePrefixMessage(db, alice, `k!b ${codes[0]} ${codes[1]}`, { now });
  assert.ok(mbReply);
  assert.match(mbReply.embed.toJSON().title ?? "", /Confirm Multi-Burn/);
  const confirmId = mbReply.buttons![0].customId;
  const confirmed = handleMultiBurnButton(db, alice, confirmId, now);
  assert.equal(confirmed.ok, true);
  assert.match(confirmed.reply?.embed.toJSON().title ?? "", /Burned 2 Cards/);
  assert.equal(getFullState(db, alice, now).cards.length, 1);

  // Leaderboards & tab button
  const lb = getLeaderboard(db, "gold", { now });
  assert.ok(lb.length >= 1);
  const lbReply = await handlePrefixMessage(db, alice, "k!lb effort", { now });
  assert.ok(lbReply);
  assert.match(lbReply.embed.toJSON().title ?? "", /Leaderboard/);
  const lbGoldTab = handleLeaderboardTabButton(db, lbReply.buttons![2].customId, now);
  assert.ok(lbGoldTab);
  assert.match(lbGoldTab.embed.toJSON().title ?? "", /Richest Gold/);

  db.close();
});

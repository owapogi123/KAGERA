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
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { getCharacterById } from "../web/data/characters";
import { createCompressedDatabaseBackup, getLastBackupTimestamp } from "./dbBackupService";
import {
  handleGiveButton,
  handleLeaderboardTabButton,
  handleLiveTradeChatMessage,
  handleMorphButton,
  handleMultiBurnButton,
  handlePrefixMessage,
  handleShopTabButton,
  handleStarterClaimButton,
  handleTradeButton,
} from "./discordHandlers";
import {
  assignJobBoardSlotTx,
  autoFillJobBoardTx,
  buyMarketListingTx,
  cancelMarketListingTx,
  cancelTradeTx,
  confirmTradeTx,
  createTradeTx,
  getActiveMarketListings,
  getJobBoardSummary,
  getLeaderboard,
  giveGiftTx,
  listCardOnMarketTx,
  setCardLockTx,
  setCardTagTx,
  setTradeMessageRef,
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
  const autoReply = await handlePrefixMessage(db, alice, "k!jb auto", {
    now,
    allowRemoteAutoFetch: false,
  });
  assert.ok(autoReply);
  assert.match(autoReply.embed.toJSON().title ?? "", /Job Board · 5\/5/);
  assert.ok(autoReply.attachment && autoReply.attachment.buffer.length > 50_000);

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
  assert.equal(r2.reply?.embed.toJSON().title, "Trade Completed");

  // Ownership and gold swapped atomically
  assert.equal(getCardByCode(db, aliceCard)?.ownerId, bob);
  assert.equal(getCardByCode(db, bobCard)?.ownerId, alice);

  // Direct gift works too
  const giftRes = await handlePrefixMessage(db, bob, `k!give <@${alice}> 50g`, { now });
  assert.ok(giftRes);
  assert.equal(giftRes.embed.toJSON().title, "Gift Sent");

  db.close();
});

test("Karuta-style live trade chat accepts direct card codes and inventory items and swaps atomically", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_700_000_000_000;
  const alice = "411111111111111111";
  const bob = "522222222222222222";
  const channelId = "chan_trade_live_1";
  const [aliceCard1, aliceCard2] = seedPlayerWithCards(db, alice, 2, now);
  const [bobCard1] = seedPlayerWithCards(db, bob, 1, now);

  addItemQty(db, alice, "drop_pass", 2);
  addItemQty(db, alice, "dust_4", 5);
  addItemQty(db, bob, "swap_orb", 3);
  setCardLockTx(db, alice, aliceCard2, true, now);

  // Open trade via k!trade @bob in channelId
  const openReply = await handlePrefixMessage(db, alice, `k!trade <@${bob}>`, {
    channelId,
    now,
  });
  assert.ok(openReply?.tradeId);
  setTradeMessageRef(db, openReply.tradeId, channelId, "msg_trade_101");

  // Normal conversation in channel is silently ignored
  const chatIgnore = handleLiveTradeChatMessage(
    db,
    alice,
    channelId,
    "hey what do you want for that?",
    now
  );
  assert.equal(chatIgnore.handled, false);

  // Typing card code in a different channel is ignored
  const wrongChan = handleLiveTradeChatMessage(db, alice, "chan_other", aliceCard1, now);
  assert.equal(wrongChan.handled, false);

  // Alice types bare card code directly -> added live to trade!
  const addCardRes = handleLiveTradeChatMessage(db, alice, channelId, aliceCard1, now);
  assert.equal(addCardRes.handled, true);
  assert.equal(addCardRes.updated, true);
  assert.deepEqual(addCardRes.trade?.initiatorCards, [aliceCard1]);
  assert.equal(addCardRes.trade?.messageId, "msg_trade_101");

  // Alice types locked card code -> handled with clear error message
  const lockedRes = handleLiveTradeChatMessage(db, alice, channelId, aliceCard2, now);
  assert.equal(lockedRes.handled, true);
  assert.equal(lockedRes.updated, false);
  assert.match(lockedRes.errorMessage ?? "", /locked/i);

  // Alice types inventory items directly: "2 drop pass, 3 4* dust, 25 ink"
  const addInvRes = handleLiveTradeChatMessage(
    db,
    alice,
    channelId,
    "2 drop pass, 3 4* dust, 25 ink",
    now
  );
  assert.equal(addInvRes.handled, true);
  assert.equal(addInvRes.updated, true);
  assert.equal(addInvRes.trade?.initiatorItems.drop_pass, 2);
  assert.equal(addInvRes.trade?.initiatorItems.dust_4, 3);
  assert.equal(addInvRes.trade?.initiatorItems.ink_essence, 25);

  // Bob types his card code + 200 gold + 1 swap orb
  const bobOffer = handleLiveTradeChatMessage(
    db,
    bob,
    channelId,
    `${bobCard1}, 200 gold, 1 swap orb`,
    now
  );
  assert.equal(bobOffer.handled, true);
  assert.equal(bobOffer.updated, true);
  assert.deepEqual(bobOffer.trade?.partnerCards, [bobCard1]);
  assert.equal(bobOffer.trade?.partnerGold, 200);
  assert.equal(bobOffer.trade?.partnerItems.swap_orb, 1);

  // Verify embed renders both cards and inventory items
  const fieldsText = JSON.stringify(bobOffer.reply?.embed.toJSON().fields ?? []);
  assert.match(fieldsText, /Drop Pass/);
  assert.match(fieldsText, /4★ Star Dust/);
  assert.match(fieldsText, /Swap Orb/);

  // Both confirm -> cards + Gold + Drop Passes + 4* Dust + Ink + Swap Orb swap atomically
  const btnId = `kagera_trade:${openReply.tradeId}:confirm`;
  assert.equal(handleTradeButton(db, alice, btnId, now).ok, true);
  const done = handleTradeButton(db, bob, btnId, now);
  assert.equal(done.ok, true);
  assert.equal(done.reply?.embed.toJSON().title, "Trade Completed");

  assert.equal(getCardByCode(db, aliceCard1)?.ownerId, bob);
  assert.equal(getCardByCode(db, bobCard1)?.ownerId, alice);

  const aliceState = getFullState(db, alice, now);
  const bobState = getFullState(db, bob, now);
  assert.equal(aliceState.inventory.drop_pass, 0);
  assert.equal(bobState.inventory.drop_pass, 2);
  assert.equal(aliceState.inventory.dust_4, 2);
  assert.equal(bobState.inventory.dust_4, 3);
  assert.equal(aliceState.inventory.swap_orb, 1);
  assert.equal(bobState.inventory.swap_orb, 2);
  assert.equal(aliceState.inventory.ink_essence, 75);
  assert.equal(bobState.inventory.ink_essence, 125);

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

  // Buyer purchases listing atomically (5% Gold tax burned: floor(350 * 0.05) = 17g -> seller nets 333g!)
  const sellerGoldBefore = getFullState(db, seller, now).inventory.gold;
  const buyRes = buyMarketListingTx(db, buyer, listing.id, now);
  assert.equal(buyRes.listing.status, "sold");
  assert.equal(buyRes.feeBurned, 17);
  assert.equal(buyRes.sellerNet, 333);
  assert.equal(getCardByCode(db, card1)?.ownerId, buyer);
  assert.equal(getFullState(db, seller, now).inventory.gold, sellerGoldBefore + 333);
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

  // Shop defaults to Gem Store, with 6 owner-locked tabs across 2 clean 3-button rows:
  // Row 1: Gems ($), Ink & Tickets, Frames (Gems) | Row 2: Glows (Gems), Vials & Orbs, Boosters
  const shopReply = await handlePrefixMessage(db, alice, "k!shop", { now });
  assert.ok(shopReply);
  assert.match(shopReply.embed.toJSON().title ?? "", /Shop · Gem Store/);
  const allShopTabs = shopReply.buttonRows?.flat() ?? [];
  assert.equal(allShopTabs.length, 6);

  // Security: stranger cannot switch alice's Shop tabs
  const strangerShop = handleShopTabButton(db, "777777777777777777", allShopTabs[1].customId, now);
  assert.equal(strangerShop.ok, false);

  const gemShopTabRes = handleShopTabButton(db, alice, allShopTabs[1].customId, now);
  assert.equal(gemShopTabRes.ok, true);
  assert.match(gemShopTabRes.reply!.embed.toJSON().title ?? "", /Ink & Tickets/);

  const framesTabRes = handleShopTabButton(db, alice, allShopTabs[2].customId, now);
  assert.equal(framesTabRes.ok, true);
  assert.match(framesTabRes.reply!.embed.toJSON().title ?? "", /Celestial Frame Relics/);
  assert.match(framesTabRes.reply!.embed.toJSON().description ?? "", /450 Gold/);
  assert.match(framesTabRes.reply!.embed.toJSON().description ?? "", /150 Gems/);
  assert.match(framesTabRes.reply!.embed.toJSON().description ?? "", /290 Gems/);

  const glowsTabRes = handleShopTabButton(db, alice, allShopTabs[3].customId, now);
  assert.equal(glowsTabRes.ok, true);
  assert.match(glowsTabRes.reply!.embed.toJSON().title ?? "", /Card Glows & Mystic Dye/);
  assert.match(glowsTabRes.reply!.embed.toJSON().description ?? "", /65 Gems/);
  assert.match(glowsTabRes.reply!.embed.toJSON().description ?? "", /290 Gems/);

  // Buying a Gem Pack in Discord never credits free Gems
  const gemBuyReply = await handlePrefixMessage(db, alice, "k!buy gem_pack_starter", { now });
  assert.ok(gemBuyReply);
  assert.match(gemBuyReply.embed.toJSON().title ?? "", /Gem Store/);
  assert.equal(getFullState(db, alice, now).inventory.gems, 0);

  // Buying Ink Essence without Gems fails cleanly; direct frame bypass is strictly blocked!
  const inkNoGems = await handlePrefixMessage(db, alice, "k!buy ink", { now });
  assert.ok(inkNoGems);
  assert.equal(inkNoGems.ephemeral, true);
  assert.match(inkNoGems.embed.toJSON().description ?? "", /Gems/i);

  const frameDirectBypass = await handlePrefixMessage(db, alice, "k!buy craft_frame_sig_toji", { now });
  assert.ok(frameDirectBypass);
  assert.equal(frameDirectBypass.ephemeral, true);
  assert.match(frameDirectBypass.embed.toJSON().title ?? "", /Relics Required/);

  const frameNameBypass = await handlePrefixMessage(db, alice, "k!buy obsidian", { now });
  assert.ok(frameNameBypass);
  assert.equal(frameNameBypass.ephemeral, true);
  assert.match(frameNameBypass.embed.toJSON().title ?? "", /Relics Required/);

  // Buying Drop Pass with earned Gold succeeds
  const buyReply = await handlePrefixMessage(db, alice, "k!buy drop_pass", { now });
  assert.ok(buyReply);
  assert.equal(buyReply.embed.toJSON().title, "Purchase Complete");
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

  // Leaderboards & owner-locked tab button
  const lb = getLeaderboard(db, "gold", { now });
  assert.ok(lb.length >= 1);
  const lbReply = await handlePrefixMessage(db, alice, "k!lb effort", { now });
  assert.ok(lbReply);
  assert.match(lbReply.embed.toJSON().title ?? "", /Leaderboard/);
  assert.equal(handleLeaderboardTabButton(db, "777777777777777777", lbReply.buttons![2].customId, now).ok, false);
  const lbGoldTabRes = handleLeaderboardTabButton(db, alice, lbReply.buttons![2].customId, now);
  assert.equal(lbGoldTabRes.ok, true);
  assert.match(lbGoldTabRes.reply!.embed.toJSON().title ?? "", /Richest Gold/);

  db.close();
});

test("Security: cards offered in an open trade cannot be burned, listed on Market, gifted, or locked", () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_760_000_000_000;
  const alice = "111222333444555666";
  const bob = "666555444333222111";
  const charlie = "555444333222111000";
  const aliceCodes = seedPlayerWithCards(db, alice, 2, now);
  seedPlayerWithCards(db, bob, 1, now);

  const trade = createTradeTx(db, alice, bob, now);
  updateTradeOfferTx(db, trade.id, alice, { addCardCode: aliceCodes[0] }, now + 10);

  // Burning, listing on Market, gifting, or locking an escrowed trade card must all throw!
  assert.throws(() => burnCardsTx(db, alice, [aliceCodes[0]], now + 15), /open trade/i);
  assert.throws(() => listCardOnMarketTx(db, alice, aliceCodes[0], 500, now + 20), /open trade/i);
  assert.throws(() => giveGiftTx(db, alice, charlie, { cardCode: aliceCodes[0] }, now + 30), /open trade/i);
  assert.throws(() => setCardLockTx(db, alice, aliceCodes[0], true, now + 40), /open trade/i);

  // Removing card from trade (or cancelling trade) restores normal operations
  cancelTradeTx(db, trade.id, alice, now + 50);
  const listed = listCardOnMarketTx(db, alice, aliceCodes[0], 500, now + 60);
  assert.equal(listed.listing.cardCode, aliceCodes[0]);

  db.close();
});

test("Universal bulk kbuy supports trailing/leading amounts, max keyword, atomic rollback, and multi-invoke Relics", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_750_000_000_000;
  const buyer = "999111222333444555";
  ensureUserExists(db, buyer, now);
  await handlePrefixMessage(db, buyer, "k!prefix k", { now });

  // Give Gold & Gems to test 100x Drop Pass (10k Gold), 50x + 25x Ticket, 500x rollback (needs 50k), 3x Common Relic (1350 Gold), & max
  addItemQty(db, buyer, "gold", 20_000);
  addItemQty(db, buyer, "gems", 3_000);

  // 1) "kbuy drop pass 100" -> buys 100 Drop Passes atomically!
  const bulkPass = await handlePrefixMessage(db, buyer, "kbuy drop pass 100", { now });
  assert.ok(bulkPass);
  assert.equal(bulkPass.ephemeral, undefined);
  assert.match(bulkPass.embed.toJSON().title ?? "", /Bulk Purchase Complete \(100×\)/);
  assert.equal(getFullState(db, buyer, now).inventory.drop_pass, 100);

  // 2) "kbuy ticket 50" & leading "kbuy 25 ticket" -> buys 75 Drop Tickets total
  const bulkTickets = await handlePrefixMessage(db, buyer, "kbuy ticket 50", { now });
  assert.ok(bulkTickets);
  assert.match(bulkTickets.embed.toJSON().title ?? "", /Bulk Purchase Complete \(50×\)/);
  const leadingTickets = await handlePrefixMessage(db, buyer, "kbuy 25 ticket", { now });
  assert.ok(leadingTickets);
  assert.equal(getFullState(db, buyer, now).inventory.tickets, 75);

  // 3) Insufficient funds for 500x -> rolls back cleanly without partial deduction
  const goldBefore = getFullState(db, buyer, now).inventory.gold;
  const tooExpensive = await handlePrefixMessage(db, buyer, "kbuy drop pass 500", { now });
  assert.ok(tooExpensive);
  assert.equal(tooExpensive.ephemeral, true);
  assert.equal(getFullState(db, buyer, now).inventory.gold, goldBefore);

  // 4) Multi-invoke Sumi-e Frame Relics: "kbuy common 3" -> mints 3 frame instances + highlight GIF
  const multiRelic = await handlePrefixMessage(db, buyer, "kbuy common 3", { now });
  assert.ok(multiRelic);
  assert.equal(multiRelic.ephemeral, undefined);
  assert.match(multiRelic.embed.toJSON().title ?? "", /Pulled 3 Frames/);
  assert.equal(getFullState(db, buyer, now).cosmeticInstances.length, 3);
  assert.equal(multiRelic.attachment?.buffer.subarray(0, 6).toString("ascii"), "GIF89a");

  // 5) "kbuy drop pass max" spends remaining gold on max affordable drop passes
  const maxBuy = await handlePrefixMessage(db, buyer, "kbuy drop pass max", { now });
  assert.ok(maxBuy);
  assert.equal(maxBuy.ephemeral, undefined);
  assert.ok(getFullState(db, buyer, now).inventory.drop_pass > 100);

  db.close();
});

test("kmorph runs 10-roll Color Hunt session with upfront confirm, super-rare Pure Black/White, Keep, Discard, and free reset", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_760_000_000_000;
  const owner = "888222333444555666";
  const intruder = "888222333444555777";
  const [cardCode] = seedPlayerWithCards(db, owner, 1, now);
  ensureUserExists(db, intruder, now);
  addItemQty(db, owner, "glass_star_entity", 3);

  // 1. Running `kmorph <code>` shows confirmation prompt BEFORE spending any Glass Star Entity
  const prompt = await handlePrefixMessage(db, owner, `kmorph ${cardCode}`, { now });
  assert.ok(prompt);
  assert.equal(prompt.ephemeral, undefined);
  assert.match(prompt.embed.toJSON().title ?? "", /Start Morph Session/);
  assert.equal(prompt.buttons?.length, 2);
  assert.equal(getFullState(db, owner, now).inventory.glass_star_entity, 3);

  const startBtnId = prompt.buttons![0].customId;
  const cancelBtnId = prompt.buttons![1].customId;

  // 2. Another player cannot click the owner's morph buttons
  const denied = await handleMorphButton(db, intruder, startBtnId, { now });
  assert.equal(denied.ok, false);
  assert.match(denied.ephemeralMessage ?? "", /Only the collector/i);

  // 3. Clicking Cancel aborts cleanly with 0 entities spent
  const cancelled = await handleMorphButton(db, owner, cancelBtnId, { now });
  assert.equal(cancelled.ok, true);
  assert.match(cancelled.reply?.embed.toJSON().title ?? "", /Morph Cancelled/);
  assert.equal(getFullState(db, owner, now).inventory.glass_star_entity, 3);

  // 4. Clicking Start spends 1 Glass Star Entity and shows Roll 1/10 with live PNG preview (card NOT mutated yet!)
  const roll1 = await handleMorphButton(db, owner, startBtnId, { now, randomFn: () => 0.5 });
  assert.equal(roll1.ok, true);
  assert.match(roll1.reply?.embed.toJSON().title ?? "", /Morph Roll 1\/10/);
  assert.ok(roll1.reply?.attachment?.buffer && roll1.reply.attachment.buffer.length > 500);
  assert.equal(roll1.reply?.buttons?.length, 3);
  assert.equal(roll1.reply?.buttons?.[0].label, "Roll Again (9 left)");
  assert.equal(getFullState(db, owner, now).inventory.glass_star_entity, 2);
  assert.equal(getCardByCode(db, cardCode)?.card.cosmetics.morph, "default_silver");

  const rollBtnId = roll1.reply!.buttons![0].customId;
  const keepBtnId = roll1.reply!.buttons![1].customId;

  // 5. Rolling again consumes free rerolls (0 extra entities spent!) and can hit Super Rare Pure Black/White
  const superRareRoll = await handleMorphButton(db, owner, rollBtnId, {
    now,
    randomFn: () => 0.0005, // < 0.002 -> Super Rare pool (Pure Solid Black / Pure Solid White)
  });
  assert.equal(superRareRoll.ok, true);
  assert.match(superRareRoll.reply?.embed.toJSON().title ?? "", /SUPER RARE · Pure Solid (Black|White) \(2\/10\)/);
  assert.equal(superRareRoll.reply?.buttons?.[0].label, "Roll Again (8 left)");
  assert.equal(getFullState(db, owner, now).inventory.glass_star_entity, 2);

  // 6. Clicking Keep Morph locks Pure Solid Black/White onto the card permanently!
  const kept = await handleMorphButton(db, owner, keepBtnId, { now });
  assert.equal(kept.ok, true);
  assert.match(kept.reply?.embed.toJSON().title ?? "", /SUPER RARE Morph Kept/);
  const appliedMorph = getCardByCode(db, cardCode)?.card.cosmetics.morph;
  assert.ok(appliedMorph === "pure_black" || appliedMorph === "pure_white");

  // 7. Start a 2nd session and exhaust all 10 rolls -> 10th roll disables Roll Again, 11th roll rejected, Discard preserves previous morph
  const s2Start = await handleMorphButton(db, owner, startBtnId, { now, randomFn: () => 0.4 });
  assert.equal(s2Start.ok, true);
  const s2RollBtn = s2Start.reply!.buttons![0].customId;
  const s2DiscardBtn = s2Start.reply!.buttons![2].customId;
  let lastRes = s2Start;
  for (let i = 2; i <= 10; i++) {
    lastRes = await handleMorphButton(db, owner, s2RollBtn, { now, randomFn: () => 0.4 });
    assert.equal(lastRes.ok, true);
  }
  assert.equal(lastRes.reply?.buttons?.[0].disabled, true);
  assert.equal(lastRes.reply?.buttons?.[0].label, "No Rolls Left");
  const overLimit = await handleMorphButton(db, owner, s2RollBtn, { now });
  assert.equal(overLimit.ok, false);
  assert.match(overLimit.ephemeralMessage ?? "", /All 10 rolls/i);

  const discarded = await handleMorphButton(db, owner, s2DiscardBtn, { now });
  assert.equal(discarded.ok, true);
  assert.equal(getCardByCode(db, cardCode)?.card.cosmetics.morph, appliedMorph);

  // 8. `kmorph <code> clear` resets cleanly for Free
  const resetPrompt = await handlePrefixMessage(db, owner, `kmorph ${cardCode} clear`, { now });
  assert.ok(resetPrompt);
  assert.match(resetPrompt.embed.toJSON().title ?? "", /Confirm Reset Morph/);
  const resetDone = await handleMorphButton(db, owner, resetPrompt.buttons![0].customId, { now });
  assert.equal(resetDone.ok, true);
  assert.equal(getCardByCode(db, cardCode)?.card.cosmetics.morph, "default_silver");

  db.close();
});

test("kgive requires Confirm Give / Cancel button before transferring cards and blocks non-senders", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_765_000_000_000;
  const sender = "111222333444555666";
  const recipient = "222333444555666777";
  const [card1, card2] = seedPlayerWithCards(db, sender, 2, now);
  ensureUserExists(db, recipient, now);

  // Locked card is rejected immediately without showing confirmation buttons
  setCardLockTx(db, sender, card2, true, now);
  const lockedReply = await handlePrefixMessage(db, sender, `kgive <@${recipient}> ${card2}`, { now });
  assert.ok(lockedReply);
  assert.equal(lockedReply.ephemeral, true);
  assert.equal(lockedReply.buttons, undefined);

  // Unlocked card returns Confirm Give + Cancel buttons WITHOUT transferring yet
  const prompt = await handlePrefixMessage(db, sender, `kgive <@${recipient}> ${card1}`, { now });
  assert.ok(prompt);
  assert.equal(prompt.ephemeral, undefined);
  assert.match(prompt.embed.toJSON().title ?? "", /Confirm Card Gift/);
  assert.equal(prompt.buttons?.length, 2);
  assert.equal(getCardByCode(db, card1)?.ownerId, sender);

  const confirmBtn = prompt.buttons![0].customId;
  const cancelBtn = prompt.buttons![1].customId;

  // Recipient cannot click Confirm Give to steal the card
  const stealAttempt = handleGiveButton(db, recipient, confirmBtn, now);
  assert.equal(stealAttempt.ok, false);
  assert.match(stealAttempt.ephemeralMessage ?? "", /Only the sender/i);
  assert.equal(getCardByCode(db, card1)?.ownerId, sender);

  // Clicking Cancel keeps ownership with sender
  const cancelled = handleGiveButton(db, sender, cancelBtn, now);
  assert.equal(cancelled.ok, true);
  assert.match(cancelled.reply?.embed.toJSON().title ?? "", /Card Gift Cancelled/);
  assert.equal(getCardByCode(db, card1)?.ownerId, sender);

  // Clicking Confirm Give transfers card atomically to recipient
  const confirmed = handleGiveButton(db, sender, confirmBtn, now);
  assert.equal(confirmed.ok, true);
  assert.match(confirmed.reply?.embed.toJSON().title ?? "", /Card Gifted/);
  assert.equal(getCardByCode(db, card1)?.ownerId, recipient);

  db.close();
});

test("kstart tracks 4-step collector onboarding checklist, awards Starter Craft Kit once (0 Tickets), and db backup produces valid gzipped SQLite snapshot", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_766_000_000_000;
  const newbie = "333444555666777888";
  ensureUserExists(db, newbie, now);

  // Unknown character IDs must NEVER impersonate Satoru Gojo
  const unknown = getCharacterById("nonexistent_character_xyz");
  assert.notEqual(unknown.id, "gojo");
  assert.equal(unknown.name, "Unknown Character");

  // 0/4 steps done -> button disabled & direct click blocked
  const step0 = await handlePrefixMessage(db, newbie, "kstart", { now });
  assert.ok(step0);
  assert.match(step0.embed.toJSON().title ?? "", /Collector Starter Guide \(0\/4\)/);
  assert.equal(step0.buttons?.[0].disabled, true);
  const earlyClaim = handleStarterClaimButton(db, newbie, step0.buttons![0].customId, now);
  assert.equal(earlyClaim.ok, false);

  // Complete all 4 steps: own card -> wishlist -> Job Board & work -> open kforge/kframe
  seedPlayerWithCards(db, newbie, 1, now);
  db.prepare(`INSERT OR IGNORE INTO user_wishlists (user_id, character_id) VALUES (?, 'gojo')`).run(newbie);
  autoFillJobBoardTx(db, newbie, now + 10);
  performWorkTx(db, newbie, now + 20);
  await handlePrefixMessage(db, newbie, "kforge", { now: now + 25, allowRemoteAutoFetch: false });

  const step4 = await handlePrefixMessage(db, newbie, "kstart", { now: now + 30 });
  assert.ok(step4);
  assert.match(step4.embed.toJSON().title ?? "", /Collector Starter Guide \(4\/4\)/);
  assert.equal(step4.buttons?.[0].disabled, false);

  const before = getFullState(db, newbie, now + 30).inventory;
  const claimed = handleStarterClaimButton(db, newbie, step4.buttons![0].customId, now + 40);
  assert.equal(claimed.ok, true);
  const after = getFullState(db, newbie, now + 40).inventory;
  assert.equal(after.gold, before.gold + 250);
  assert.equal(after.ink_essence, before.ink_essence + 40);
  assert.equal(after.tickets, before.tickets); // Strict Ticket Law: 0 Tickets in starter kit!
  assert.equal(after.glass_star_entity, before.glass_star_entity + 1);

  // Double-claim strictly rejected
  const dup = handleStarterClaimButton(db, newbie, step4.buttons![0].customId, now + 50);
  assert.equal(dup.ok, false);

  // Automated SQLite online backup produces a valid gzip-compressed SQLite file & records last_backup_at
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kagera-bkp-test-"));
  try {
    const bkp = await createCompressedDatabaseBackup(db, { backupDir: tmpDir, now: now + 100 });
    assert.ok(bkp.compressedBytes > 100);
    assert.equal(bkp.cardCount, 1);
    assert.equal(getLastBackupTimestamp(db), now + 100);
    const unzipped = zlib.gunzipSync(bkp.buffer);
    assert.equal(unzipped.subarray(0, 15).toString("ascii"), "SQLite format 3");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  db.close();
});

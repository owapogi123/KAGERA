import assert from "node:assert/strict";
import test from "node:test";
import { openKageraDatabase } from "./db";
import {
  addItemQty,
  burnCardsTx,
  claimDropSlotTx,
  ensureUserExists,
  getCardByCode,
  getItemQty,
  performThreeCardDropTx,
  performWorkTx,
} from "./economyService";
import {
  CLAN_CREATION_COST_GOLD,
  CLAN_CREATION_COST_TICKETS,
  CLAN_UPKEEP_PERIOD_MS,
  AUCTION_OVERTIME_WINDOW_MS,
  BLACK_MARKET_CYCLE_MS,
  cancelCardAuctionTx,
  createCardAuctionTx,
  createClanTx,
  donateToClanTx,
  getActiveCardAuctions,
  getClanActivePerksForUser,
  getClanLeaderboard,
  getOrRefreshBlackMarketTx,
  isCardInActiveAuction,
  joinClanTx,
  leaveClanTx,
  parseDurationMs,
  payClanUpkeepTx,
  placeBlackMarketBidTx,
  placeCardAuctionBidTx,
  setClanCrestTx,
  settleExpiredAuctionsTx,
  settleExpiredBlackMarketTx,
  upgradeClanTx,
} from "./competitiveEconomyService";
import {
  BLACK_MARKET_H,
  BLACK_MARKET_W,
  CLAN_DOSSIER_H,
  CLAN_DOSSIER_W,
  renderBlackMarketShowcasePng,
  renderClanDossierPng,
} from "./competitiveEconomyRenderer";
import {
  handleBidCommand,
  handleBlackMarketCommand,
  handleClanCommand,
} from "./discordCompetitiveHandlers";
import { handlePrefixMessage, handleUserInfoCommand } from "./discordHandlers";
import {
  autoFillJobBoardTx,
  giveGiftTx,
  listCardOnMarketTx,
  setCardLockTx,
} from "./socialService";

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "valid PNG header");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function seedCardForUser(db: ReturnType<typeof openKageraDatabase>, userId: string, now: number): string {
  ensureUserExists(db, userId, now);
  const dropped = performThreeCardDropTx(db, userId, { now, randomFn: () => 0.12 });
  const claimed = claimDropSlotTx(db, userId, 0, now + 500);
  return claimed.claimedCard.code;
}

test("Collector Clans: founding sink, weekly drop pooling, work Gold/Ink perks, upkeep dormancy, upgrade & leaderboard", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_760_000_000_000;
  ensureUserExists(db, "leader1", now);
  ensureUserExists(db, "member2", now);

  addItemQty(db, "leader1", "gold", 8000);
  addItemQty(db, "leader1", "tickets", 100);
  addItemQty(db, "leader1", "ink_essence", 50);

  const goldBefore = getItemQty(db, "leader1", "gold");
  const ticketsBefore = getItemQty(db, "leader1", "tickets");

  const clan = createClanTx(db, "leader1", "KGR", "Crimson Pine", "kamon_eclipse", now);
  assert.equal(clan.tag, "KGR");
  assert.equal(clan.level, 1);
  assert.equal(clan.upkeepActive, true);
  assert.equal(getItemQty(db, "leader1", "gold"), goldBefore - CLAN_CREATION_COST_GOLD);
  assert.equal(getItemQty(db, "leader1", "tickets"), ticketsBefore - CLAN_CREATION_COST_TICKETS);

  // Member joins, drops a card & assigns it to Job Board -> weekly drops increment & pooled Effort rises
  joinClanTx(db, "member2", "kgr", now + 1000);
  seedCardForUser(db, "member2", now + 2000);
  autoFillJobBoardTx(db, "member2", now + 2500);

  const lb = getClanLeaderboard(db, 10, now + 3000);
  assert.equal(lb.length, 1);
  assert.equal(lb[0].tag, "KGR");
  assert.equal(lb[0].weeklyDrops, 1);
  assert.ok(lb[0].pooledEffort > 0);

  // Donate & upgrade Clan to Lv.2 (+10% Work Gold, +1 Work Ink)
  donateToClanTx(db, "leader1", 1500, 20, now + 4000);
  const up = upgradeClanTx(db, "leader1", now + 5000);
  assert.equal(up.newLevel, 2);
  assert.equal(up.clan.perks.workGoldBonusPct, 10);
  assert.equal(up.clan.perks.workInkBonus, 1);

  // Perform work with active Lv.2 Clan perk
  const workRes = performWorkTx(db, "member2", now + 6000);
  assert.ok(workRes.clanBonus);
  assert.equal(workRes.clanBonus!.clanTag, "KGR");
  assert.equal(workRes.clanBonus!.bonusPct, 10);
  assert.equal(workRes.clanBonus!.bonusInk, 1);
  assert.ok(workRes.payout.inkEssence >= 1);

  // Profile crest appears in kui (clean text-only)
  const uiReply = handleUserInfoCommand(db, "member2", { now: now + 6000 });
  assert.ok((uiReply.embed.data.title ?? "").includes("[KGR]"));
  assert.ok((uiReply.embed.data.description ?? "").includes("Crimson Pine"));
  assert.equal(uiReply.attachment, undefined);

  // After 8 days without upkeep payment, perks go dormant
  const expiredTime = now + CLAN_UPKEEP_PERIOD_MS + 86_400_000;
  const dormantPerks = getClanActivePerksForUser(db, "member2", expiredTime);
  assert.ok(dormantPerks);
  assert.equal(dormantPerks!.upkeepActive, false);
  assert.equal(dormantPerks!.workGoldBonusPct, 0);
  assert.equal(dormantPerks!.workInkBonus, 0);

  // Paying upkeep restores perks cleanly (burns 600g for Lv.2)
  donateToClanTx(db, "leader1", 600, 0, expiredTime);
  const paid = payClanUpkeepTx(db, "member2", expiredTime);
  assert.equal(paid.goldBurned, 600);
  assert.equal(paid.clan.upkeepActive, true);
  assert.equal(paid.clan.perks.workGoldBonusPct, 10);

  // Crest change & leadership handoff when leader leaves
  const crested = setClanCrestTx(db, "leader1", "kamon_katana", expiredTime + 1000);
  assert.equal(crested.crestEmblem, "kamon_katana");
  const left = leaveClanTx(db, "leader1", expiredTime + 2000);
  assert.equal(left.disbanded, false);
  assert.equal(left.newLeaderId, "member2");

  db.close();
});

test("Player Card Auctions: strict escrow security lock, instant outbid refund, 2m anti-snipe overtime & 5% tax burn", () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_760_100_000_000;
  ensureUserExists(db, "seller", now);
  ensureUserExists(db, "bidderA", now);
  ensureUserExists(db, "bidderB", now);

  addItemQty(db, "seller", "gold", 500);
  addItemQty(db, "bidderA", "gold", 2000);
  addItemQty(db, "bidderB", "gold", 3000);

  const code = seedCardForUser(db, "seller", now);
  const sellerGoldBeforeList = getItemQty(db, "seller", "gold");

  // List card for 1000g for 1h -> 5% listing fee = 50g burned upfront
  const created = createCardAuctionTx(db, "seller", code, 1000, parseDurationMs("1h"), now + 1000);
  assert.equal(created.listingFeeBurned, 50);
  assert.equal(getItemQty(db, "seller", "gold"), sellerGoldBeforeList - 50);
  assert.equal(isCardInActiveAuction(db, code), true);

  // SECURITY: Escrowed card CANNOT be burned, locked, gifted, or listed on marketplace!
  assert.throws(() => burnCardsTx(db, "seller", [code], now + 2000), /active Card Auction/i);
  assert.throws(() => setCardLockTx(db, "seller", code, true, now + 2000), /active Card Auction/i);
  assert.throws(
    () => giveGiftTx(db, "seller", "bidderA", { cardCode: code }, now + 2000),
    /active Card Auction/i
  );
  assert.throws(
    () => listCardOnMarketTx(db, "seller", code, 1200, now + 2000),
    /active Card Auction/i
  );

  // Self-bidding rejected
  assert.throws(() => placeCardAuctionBidTx(db, "seller", created.auction.id, 1000, now + 3000), /own card/i);

  // Bidder A bids 1000g -> escrowed immediately
  const bAStartGold = getItemQty(db, "bidderA", "gold");
  const bid1 = placeCardAuctionBidTx(db, "bidderA", created.auction.id, 1000, now + 5000);
  assert.equal(bid1.overtimeTriggered, false);
  assert.equal(getItemQty(db, "bidderA", "gold"), bAStartGold - 1000);

  // Cannot cancel once bids exist
  assert.throws(() => cancelCardAuctionTx(db, "seller", created.auction.id, now + 6000), /active bids/i);

  // Bidder B snipes with 30 seconds left -> triggers +2m anti-snipe overtime & instantly refunds Bidder A 100%!
  const snipeTime = created.auction.endsAt - 30_000;
  const bid2 = placeCardAuctionBidTx(db, "bidderB", created.auction.id, 1200, snipeTime);
  assert.equal(bid2.overtimeTriggered, true);
  assert.equal(bid2.previousBidderId, "bidderA");
  assert.equal(bid2.refundedAmount, 1000);
  assert.equal(bid2.auction.overtimeCount, 1);
  assert.equal(bid2.auction.endsAt, snipeTime + AUCTION_OVERTIME_WINDOW_MS);
  assert.equal(getItemQty(db, "bidderA", "gold"), bAStartGold, "Bidder A 100% refunded atomically");

  // Settle after extended end time -> card moves to Bidder B, seller gets 95% (1140g), 5% (60g) burned!
  const sellerGoldBeforeSettle = getItemQty(db, "seller", "gold");
  const settled = settleExpiredAuctionsTx(db, bid2.auction.endsAt + 1000);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].status, "settled");
  assert.equal(settled[0].winnerId, "bidderB");
  assert.equal(settled[0].taxBurned, 60);
  assert.equal(settled[0].sellerPayout, 1140);
  assert.equal(getItemQty(db, "seller", "gold"), sellerGoldBeforeSettle + 1140);

  const afterCard = getCardByCode(db, code);
  assert.equal(afterCard?.ownerId, "bidderB");
  assert.equal(isCardInActiveAuction(db, code), false);
  assert.equal(getActiveCardAuctions(db, bid2.auction.endsAt + 2000).length, 0);

  db.close();
});

test("Global Black Market: 4 curated slots (A-D), atomic refund, overtime, 100% burn sink & authentic card mint delivery", () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_760_200_000_000;
  ensureUserExists(db, "whale1", now);
  ensureUserExists(db, "whale2", now);

  addItemQty(db, "whale1", "gems", 500);
  addItemQty(db, "whale2", "gems", 500);

  const cycle = getOrRefreshBlackMarketTx(db, { now, randomFn: () => 0.25 });
  assert.equal(cycle.slots.length, 4);
  assert.deepEqual(
    cycle.slots.map((s) => s.slotLetter),
    ["A", "B", "C", "D"]
  );
  assert.equal(cycle.slots[0].currency, "gems");
  assert.equal(cycle.slots[1].currency, "gold");
  assert.equal(cycle.slots[2].currency, "ink_essence");
  assert.equal(cycle.slots[3].currency, "gold");

  // Whale 1 bids 150 Gems on Slot A
  const w1GemsBefore = getItemQty(db, "whale1", "gems");
  const bmBid1 = placeBlackMarketBidTx(db, "whale1", "A", 150, now + 10_000);
  assert.equal(bmBid1.slot.currentBid, 150);
  assert.equal(getItemQty(db, "whale1", "gems"), w1GemsBefore - 150);

  // Whale 2 snipes Slot A with 45s left -> refunds Whale 1 and extends by +2m
  const snipeNow = bmBid1.slot.endsAt - 45_000;
  const w2GemsBefore = getItemQty(db, "whale2", "gems");
  const bmBid2 = placeBlackMarketBidTx(db, "whale2", "A", 200, snipeNow);
  assert.equal(bmBid2.overtimeTriggered, true);
  assert.equal(getItemQty(db, "whale1", "gems"), w1GemsBefore, "Whale 1 refunded 150 Gems");
  assert.equal(getItemQty(db, "whale2", "gems"), w2GemsBefore - 200, "Whale 2 200 Gems escrowed");

  // Settle after rotation closes -> Whale 2 receives minted card with equipped Mythic frame + glow!
  const reports = settleExpiredBlackMarketTx(db, bmBid2.slot.endsAt + 1000);
  const slotAReport = reports.find((r) => r.slotLetter === "A");
  assert.ok(slotAReport?.mintedCardCode);
  assert.equal(slotAReport!.winnerId, "whale2");

  const minted = getCardByCode(db, slotAReport!.mintedCardCode!);
  assert.ok(minted);
  assert.equal(minted!.ownerId, "whale2");
  assert.equal(minted!.card.stars, 5);
  assert.equal(minted!.card.printNumber, bmBid2.slot.printNumber);
  assert.ok(minted!.card.frameInstanceId, "Mythic frame physically minted onto won card");

  // Next cycle spawns cleanly 4 fresh active slots
  const nextCycle = getOrRefreshBlackMarketTx(db, {
    now: now + BLACK_MARKET_CYCLE_MS + 300_000,
    randomFn: () => 0.65,
  });
  assert.equal(nextCycle.slots.length, 4);

  db.close();
});

test("Art-Book Renderers & Prefix Routing: Clan Dossier (960x440), Black Market Showcase (1280x540) & kbid smart routing", async () => {
  const db = openKageraDatabase(":memory:");
  const now = 1_760_300_000_000;
  ensureUserExists(db, "u1", now);
  addItemQty(db, "u1", "gold", 9000);
  addItemQty(db, "u1", "tickets", 100);
  addItemQty(db, "u1", "ink_essence", 100);
  addItemQty(db, "u1", "gems", 500);

  const clan = createClanTx(db, "u1", "PINE", "Sumi Dynasty", "kamon_pine", now);
  const dossierPng = await renderClanDossierPng({
    clan,
    memberNames: { u1: "Owa" },
    rank: 1,
    now,
  });
  assert.deepEqual(readPngDimensions(dossierPng), { width: CLAN_DOSSIER_W, height: CLAN_DOSSIER_H });

  const bmReply = await handleBlackMarketCommand(db, "u1", {
    now,
    allowRemoteAutoFetch: false,
    randomFn: () => 0.35,
  });
  assert.notEqual(bmReply.ephemeral, true);
  assert.ok(bmReply.attachment);
  assert.deepEqual(readPngDimensions(bmReply.attachment!.buffer), {
    width: BLACK_MARKET_W,
    height: BLACK_MARKET_H,
  });

  // Verify direct renderer export too
  const cycle = getOrRefreshBlackMarketTx(db, { now });
  const bmDirectPng = await renderBlackMarketShowcasePng({
    items: cycle.slots.map((slot) => ({
      slot,
      artwork: null,
      wishlistCount: 4,
      highestBidderName: null,
    })),
    now,
  });
  assert.deepEqual(readPngDimensions(bmDirectPng), {
    width: BLACK_MARKET_W,
    height: BLACK_MARKET_H,
  });

  // Smart kbid routes directly to unlocked Black Market slots A-D!
  const bidReply = handleBidCommand(db, "u1", ["A", "150"], { now: now + 1000 });
  assert.notEqual(bidReply.ephemeral, true);
  assert.match(bidReply.embed.data.title ?? "", /Black Market Bid/i);

  // Prefix commands k!clan, k!bm (unlocked), k!auction parse cleanly
  const prefixClan = await handlePrefixMessage(db, "u1", "k!clan", { now: now + 2000 });
  assert.ok(prefixClan?.attachment);
  const prefixBm = await handlePrefixMessage(db, "u1", "k!bm", {
    now: now + 2000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(prefixBm?.attachment);
  const prefixAuc = await handlePrefixMessage(db, "u1", "k!auction", { now: now + 2000 });
  assert.ok((prefixAuc?.embed.data.title ?? "").includes("Auction House"));

  const clanCmdTop = await handleClanCommand(db, "u1", ["top"], { now: now + 2000 });
  assert.ok((clanCmdTop.embed.data.description ?? "").includes("Sumi Dynasty"));

  db.close();
});

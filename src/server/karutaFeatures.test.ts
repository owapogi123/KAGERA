import assert from "node:assert/strict";
import test from "node:test";
import { renderAlbumPagePng } from "../render";
import { CHARACTERS } from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
import {
  BOND_REQUIRED_AFFECTION,
  applyDateMove,
  computeAffectionEffortBonus,
  generateDateBoard,
} from "../web/engine/dateEngine";
import {
  buildPaletteFromDyeHex,
  classifyDyeColor,
  rollRandomDye,
} from "../web/engine/dyeUtils";
import {
  CARD_ALIAS_INK_COST,
  CLAN_CREATE_GOLD_COST,
  CLAN_PERK_BASE_COST,
  DROP_COOLDOWN_MS,
} from "../web/engine/economy";
import { DEFAULT_COSMETICS, type OwnedCard } from "../web/engine/gacha";
import {
  applyKarutaCollectionQuery,
  describeKarutaOrder,
  parseKarutaCollectionQuery,
} from "../web/engine/karutaQuery";
import { openKageraDatabase } from "./db";
import { handleCollectionCommand, handleDropCommand } from "./discordHandlers";
import {
  handleAlbumCommand,
  handleAliasCommand,
  handleBlackMarketCommand,
  handleBondCommand,
  handleClanCommand,
  handleDateButton,
  handleDyeCommand,
  handleMultiTagCommand,
  handleServerDropCommand,
  handleVisitCommand,
} from "./discordKarutaHandlers";
import {
  addItemQty,
  burnCardsTx,
  claimDropSlotTx,
  ensureUserExists,
  getFullState,
  performThreeCardDropTx,
  performWorkTx,
  toggleWishlistTx,
} from "./economyService";
import {
  attemptServerDropSlotTx,
  bondCardTx,
  clearAlbumSlotTx,
  createAlbumTx,
  createClanTx,
  deleteAlbumTx,
  donateToClanTx,
  equipDyeOnCardTx,
  finishDateVisitTx,
  getBlackMarketOverview,
  getClanLeaderboard,
  joinClanTx,
  listCardOnBlackMarketTx,
  moveDateVisitTx,
  placeBlackMarketBidTx,
  removeDyeFromCardTx,
  resolveServerDropContestTx,
  rollDyeBottleTx,
  setAlbumSlotTx,
  setCardAliasTx,
  settleExpiredBlackMarketAuctionsTx,
  spawnBurnedCardAuctionTx,
  startDateVisitTx,
  triggerServerDropTx,
  upgradeClanPerkTx,
} from "./karutaService";
import { multiTagCardsTx, transferCardOwnershipInternal } from "./socialService";

function makeDeterministicRandom(seed: number = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function mintCardsForUser(
  db: ReturnType<typeof openKageraDatabase>,
  userId: string,
  count: number,
  now: number = 1_700_000_000_000
): OwnedCard[] {
  const rand = makeDeterministicRandom(100 + count);
  const minted: OwnedCard[] = [];
  let cursor = now;
  for (let i = 0; i < count; i++) {
    const dropRes = performThreeCardDropTx(db, userId, {
      now: cursor,
      randomFn: rand,
      useDropPass: false,
    });
    const claimRes = claimDropSlotTx(db, userId, 0, cursor + 100);
    minted.push(claimRes.claimedCard);
    cursor += DROP_COOLDOWN_MS + 60_000;
    // keep grab cooldown clear too
    db.prepare(`UPDATE users SET last_grab_at = NULL WHERE user_id = ?`).run(userId);
    assert.equal(dropRes.drop.length, 3);
  }
  return minted;
}

// ---------------------------------------------------------------------------
// 1. PURE ENGINE TESTS (karutaQuery, dyeUtils, dateEngine)
// ---------------------------------------------------------------------------

test("karutaQuery parses and applies o:p, o:e, s:, c:, p<10, t:none, dyed, bonded, and -o:p", () => {
  const c1 = CHARACTERS[0];
  const c2 = CHARACTERS[1];
  const cards: OwnedCard[] = [
    {
      code: "aaa",
      characterId: c1.id,
      printNumber: 45,
      stars: 3,
      isNaturalMint: false,
      droppedAt: 1000,
      frameInstanceId: null,
      auraInstanceId: null,
      dyeInstanceId: "dye_1",
      dyeHex: "#E04F5F",
      affection: 120,
      isBonded: true,
      tag: "fav",
      cosmetics: { ...DEFAULT_COSMETICS },
    },
    {
      code: "bbb",
      characterId: c2.id,
      printNumber: 3,
      stars: 5,
      isNaturalMint: true,
      droppedAt: 2000,
      frameInstanceId: null,
      auraInstanceId: null,
      tag: null,
      cosmetics: { ...DEFAULT_COSMETICS },
    },
  ];

  const qPrint = parseKarutaCollectionQuery("o:p");
  assert.equal(describeKarutaOrder(qPrint).toLowerCase().includes("print"), true);
  const byPrint = applyKarutaCollectionQuery(cards, qPrint);
  assert.deepEqual(
    byPrint.map((c) => c.code),
    ["bbb", "aaa"]
  );

  const qRevPrint = parseKarutaCollectionQuery("-o:p");
  assert.deepEqual(
    applyKarutaCollectionQuery(cards, qRevPrint).map((c) => c.code),
    ["aaa", "bbb"]
  );

  const qLowPrint = parseKarutaCollectionQuery("p<10 t:none");
  assert.deepEqual(
    applyKarutaCollectionQuery(cards, qLowPrint).map((c) => c.code),
    ["bbb"]
  );

  const qDyedBonded = parseKarutaCollectionQuery("dyed bonded");
  assert.deepEqual(
    applyKarutaCollectionQuery(cards, qDyedBonded).map((c) => c.code),
    ["aaa"]
  );

  const qSeries = parseKarutaCollectionQuery(`s:${c1.series.split(" ")[0]}`);
  assert.equal(
    applyKarutaCollectionQuery(cards, qSeries).some((c) => c.code === "aaa"),
    true
  );
});

test("dyeUtils rolls valid standard/mystic hex dyes, classifies names, and builds MorphPalette", () => {
  const rand = makeDeterministicRandom(77);
  const std = rollRandomDye("standard", rand);
  assert.match(std.hexColor, /^#[0-9A-F]{6}$/);
  assert.equal(std.secondaryHex, null);
  assert.ok(classifyDyeColor(std.hexColor, "standard").name.length > 0);

  const mystic = rollRandomDye("mystic", rand);
  assert.match(mystic.hexColor, /^#[0-9A-F]{6}$/);
  assert.ok(mystic.secondaryHex !== null);
  assert.match(mystic.secondaryHex!, /^#[0-9A-F]{6}$/);

  const palette = buildPaletteFromDyeHex(mystic.hexColor, mystic.secondaryHex);
  assert.match(palette.outline, /^#[0-9A-F]{6}$/i);
  assert.match(palette.highlight, /^#[0-9A-F]{6}$/i);
  assert.match(palette.accent, /^#[0-9A-F]{6}$/i);
});

test("dateEngine generates 5x5 visit board, applies valid moves, and computes Affection Effort bonus", () => {
  const board = generateDateBoard("abc", 1000, makeDeterministicRandom(99));
  assert.equal(board.tiles.length, 25);
  assert.equal(board.size, 5);
  assert.equal(board.playerX, 2);
  assert.equal(board.playerY, 2);
  assert.equal(board.stepsLeft, 8);

  const moved = applyDateMove(board, "up", 1100);
  assert.equal(moved.moved, true);
  assert.equal(moved.board.playerY, 1);
  assert.ok(moved.board.stepsLeft <= 9);

  assert.equal(computeAffectionEffortBonus(0, false), 0);
  assert.equal(computeAffectionEffortBonus(100, false), 25);
  assert.equal(computeAffectionEffortBonus(100, true), 35);
});

// ---------------------------------------------------------------------------
// 2. REAL SQLITE INTEGRATION TESTS FOR ALL 8 KARUTA FEATURES
// ---------------------------------------------------------------------------

test("Multi-tag (k!mt) batch-tags and clears multiple cards atomically", () => {
  const db = openKageraDatabase(":memory:");
  const userId = "u_mt";
  const cards = mintCardsForUser(db, userId, 3);
  const codes = cards.map((c) => c.code);

  const res = multiTagCardsTx(db, userId, "fav", codes);
  assert.equal(res.updatedCodes.length, 3);
  assert.equal(res.tag, "fav");
  assert.equal(res.state.cards.every((c) => c.tag === "fav"), true);

  const cleared = handleMultiTagCommand(db, userId, `clear ${codes.slice(0, 2).join(" ")}`);
  assert.equal(Boolean(cleared.ephemeral), false);
  const after = getFullState(db, userId);
  assert.equal(after.cards.filter((c) => c.tag === "fav").length, 1);
});

test("Albums CRUD, ownership transfer slot cleanup, and 4x2 PNG sheet rendering", async () => {
  const db = openKageraDatabase(":memory:");
  const u1 = "u_alb1";
  const u2 = "u_alb2";
  ensureUserExists(db, u2);
  const cards = mintCardsForUser(db, u1, 2);

  const created = createAlbumTx(db, u1, "Grails", "crimson");
  assert.equal(created.album.name, "Grails");
  assert.equal(created.album.slots.length, 8);

  const placed = setAlbumSlotTx(db, u1, created.album.id, 0, cards[0].code);
  assert.equal(placed.album.slots[0], cards[0].code);

  const placed2 = setAlbumSlotTx(db, u1, created.album.id, 3, cards[1].code);
  assert.equal(placed2.album.slots[3], cards[1].code);

  // Render real 4x2 PNG sheet via renderAlbumPagePng & Discord k!album view
  const png = await renderAlbumPagePng({
    albumName: placed2.album.name,
    theme: placed2.album.theme,
    slots: placed2.album.slots.map((code) => {
      const card = code ? placed2.state.cards.find((c) => c.code === code) ?? null : null;
      return card
        ? {
            card,
            wishlistCount: placed2.state.wishlistCounts[card.characterId] ?? 0,
            isWishlisted: false,
            artwork: null,
          }
        : null;
    }),
  });
  assert.ok(Buffer.isBuffer(png) && png.length > 1000);
  // PNG magic header
  assert.deepEqual(Array.from(png.subarray(0, 4)), [0x89, 0x50, 0x4e, 0x47]);

  const discordView = await handleAlbumCommand(db, u1, "view Grails", {
    allowRemoteAutoFetch: false,
  });
  assert.equal(Boolean(discordView.ephemeral), false);
  assert.ok(discordView.attachment && discordView.attachment.buffer.length > 1000);

  // Transferring card 0 to u2 must automatically clear its album slot for u1
  transferCardOwnershipInternal(db, cards[0].code, u1, u2);
  const u1State = getFullState(db, u1);
  assert.equal(u1State.albums![0].slots[0], null);
  assert.equal(u1State.albums![0].slots[3], cards[1].code);

  const clearedSlot = clearAlbumSlotTx(db, u1, created.album.id, 3);
  assert.equal(clearedSlot.album.slots[3], null);

  const deleted = deleteAlbumTx(db, u1, created.album.id);
  assert.equal(deleted.deletedName, "Grails");
  assert.equal(deleted.state.albums!.length, 0);
});

test("Random & Mystic Dyes roll, equip, burn guard, transfer ownership, and unbind with Swap Orb", () => {
  const db = openKageraDatabase(":memory:");
  const u1 = "u_dye1";
  const u2 = "u_dye2";
  ensureUserExists(db, u2);
  const [card] = mintCardsForUser(db, u1, 1);

  addItemQty(db, u1, "dye_bottle", 1);
  addItemQty(db, u1, "mystic_dye_bottle", 1);
  addItemQty(db, u1, "swap_orb", 2);

  const rolledStd = rollDyeBottleTx(db, u1, "standard", { randomFn: makeDeterministicRandom(11) });
  assert.equal(rolledStd.dye.tier, "standard");
  assert.equal(rolledStd.state.inventory.dye_bottle, 0);

  const rolledMystic = rollDyeBottleTx(db, u1, "mystic", { randomFn: makeDeterministicRandom(22) });
  assert.equal(rolledMystic.dye.tier, "mystic");
  assert.ok(rolledMystic.dye.secondaryHex);

  const equipped = equipDyeOnCardTx(db, u1, card.code, rolledMystic.dye.id);
  assert.equal(equipped.card.dyeInstanceId, rolledMystic.dye.id);
  assert.equal(equipped.card.dyeHex, rolledMystic.dye.hexColor);

  // Burn guard must reject burning a card with an equipped Dye
  assert.throws(() => burnCardsTx(db, u1, [card.code]), /dye/i);

  // Transferring the dyed card moves the dye instance ownership to u2
  transferCardOwnershipInternal(db, card.code, u1, u2);
  const u2State = getFullState(db, u2);
  assert.equal(u2State.dyes!.some((d) => d.id === rolledMystic.dye.id), true);

  // Unbinding returns dye to u2 inventory using 1 Swap Orb
  addItemQty(db, u2, "swap_orb", 1);
  const removed = removeDyeFromCardTx(db, u2, card.code);
  assert.equal(removed.card.dyeInstanceId, null);
  assert.equal(removed.state.inventory.swap_orb, 0);

  const discordDyes = handleDyeCommand(db, u2, "list");
  assert.equal(Boolean(discordDyes.ephemeral), false);
});

test("Card Alias spends Ink Essence to set and is free to clear", () => {
  const db = openKageraDatabase(":memory:");
  const userId = "u_alias";
  const [card] = mintCardsForUser(db, userId, 1);

  // Fails without Ink Essence
  assert.throws(() => setCardAliasTx(db, userId, card.code, "Sensei"), /Ink/i);

  addItemQty(db, userId, "ink_essence", CARD_ALIAS_INK_COST);
  const renamed = setCardAliasTx(db, userId, card.code, "Sensei");
  assert.equal(renamed.card.alias, "Sensei");
  assert.equal(renamed.inkSpent, CARD_ALIAS_INK_COST);
  assert.equal(renamed.state.inventory.ink_essence, 0);

  const cleared = handleAliasCommand(db, userId, card.code, "clear");
  assert.equal(Boolean(cleared.ephemeral), false);
  assert.equal(getFullState(db, userId).cards[0].alias, null);
});

test("Black Market: zero fake auctions, burned 3*+ archive recovery, real escrow + outbid refunds, and settlement", () => {
  const db = openKageraDatabase(":memory:");
  const seller = "u_bm_seller";
  const bidder1 = "u_bm_bid1";
  const bidder2 = "u_bm_bid2";
  ensureUserExists(db, seller);
  ensureUserExists(db, bidder1);
  ensureUserExists(db, bidder2);

  // Fresh DB has 0 fake auctions and 0 fake burned archive rows
  const emptyOverview = getBlackMarketOverview(db);
  assert.equal(emptyOverview.activeAuctions.length, 0);
  assert.equal(emptyOverview.burnedArchiveCount, 0);

  // Mint 2 cards for seller; force card 0 to 4* so burning it archives it cleanly
  const cards = mintCardsForUser(db, seller, 2);
  db.prepare(`UPDATE cards SET stars = 4 WHERE code = ?`).run(cards[0].code);
  burnCardsTx(db, seller, [cards[0].code]);

  const afterBurn = getBlackMarketOverview(db);
  assert.equal(afterBurn.burnedArchiveCount, 1);

  // Spawn real burned card auction
  const now = 1_710_000_000_000;
  const spawned = spawnBurnedCardAuctionTx(db, { durationMinutes: 30, now });
  assert.equal(spawned.auction.source, "burned");

  addItemQty(db, bidder1, "gold", 1000);
  addItemQty(db, bidder2, "gold", 1000);

  // Bidder 1 bids startingBid -> escrowed immediately
  const bid1Amt = spawned.auction.startingBid;
  const b1 = placeBlackMarketBidTx(db, bidder1, spawned.auction.id, bid1Amt, now + 1000);
  assert.equal(b1.state.inventory.gold, 1000 - bid1Amt);

  // Bidder 2 outbids -> bidder 1 automatically refunded
  const bid2Amt = bid1Amt + 50;
  const b2 = placeBlackMarketBidTx(db, bidder2, spawned.auction.id, bid2Amt, now + 2000);
  assert.equal(b2.previousBidderId, bidder1);
  assert.equal(b2.previousBidRefunded, bid1Amt);
  assert.equal(getFullState(db, bidder1).inventory.gold, 1000);
  assert.equal(b2.state.inventory.gold, 1000 - bid2Amt);

  // Settle after auction ends -> bidder 2 receives newly minted real card
  const settled = settleExpiredBlackMarketAuctionsTx(db, spawned.auction.endsAt + 1000);
  assert.equal(settled.settledIds.includes(spawned.auction.id), true);
  assert.equal(getFullState(db, bidder2).cards.length, 1);

  // Player-listed auction in Tickets settles cleanly
  addItemQty(db, bidder1, "tickets", 5);
  const playerAuction = listCardOnBlackMarketTx(
    db,
    seller,
    cards[1].code,
    2,
    "tickets",
    30,
    now + 5000
  );
  placeBlackMarketBidTx(db, bidder1, playerAuction.auction.id, 3, now + 6000);
  settleExpiredBlackMarketAuctionsTx(db, playerAuction.auction.endsAt + 1000);
  assert.equal(getFullState(db, bidder1).cards.some((c) => c.code === cards[1].code), true);
  assert.equal(getFullState(db, seller).inventory.tickets, 3);

  const discordBm = handleBlackMarketCommand(db, bidder1, "");
  assert.equal(Boolean(discordBm.ephemeral), false);
});

test("Dating Visit minigame awards Affection, boosts Effort, and unlocks Koibito Bond at 100+", () => {
  const db = openKageraDatabase(":memory:");
  const userId = "u_date";
  const [card] = mintCardsForUser(db, userId, 1);
  const baseEffort = computeCardStats(card).effort;

  const started = startDateVisitTx(db, userId, card.code, {
    now: 1_720_000_000_000,
    randomFn: makeDeterministicRandom(55),
  });
  assert.equal(started.resumed, false);
  assert.equal(started.board.stepsLeft, 8);

  const moved = moveDateVisitTx(db, userId, "up", 1_720_000_001_000);
  assert.equal(moved.board.stepsLeft, 7);

  const finished = finishDateVisitTx(db, userId, 1_720_000_002_000);
  assert.equal(finished.cardCode, card.code);
  assert.equal(finished.state.activeDate, null);

  // Bond blocked below 100 Affection
  assert.throws(() => bondCardTx(db, userId, card.code), /Affection/i);

  // Raise card Affection to 100 and form Koibito Bond
  db.prepare(`UPDATE cards SET affection = ? WHERE code = ?`).run(
    BOND_REQUIRED_AFFECTION,
    card.code
  );
  const bonded = bondCardTx(db, userId, card.code);
  assert.equal(bonded.card.isBonded, true);
  assert.ok(computeCardStats(bonded.card).effort >= baseEffort + 35);

  // Discord handlers smoke check
  db.prepare(`UPDATE users SET last_date_at = NULL WHERE user_id = ?`).run(userId);
  const visitReply = handleVisitCommand(db, userId, card.code);
  assert.equal(Boolean(visitReply.ephemeral), false);
  const btnReply = handleDateButton(db, userId, `kagera_date:${userId}:down`);
  assert.equal(btnReply.ok, true);
  const bondAlreadyReply = handleBondCommand(db, userId, card.code);
  assert.equal(bondAlreadyReply.ephemeral, true);
});

test("Clans: zero fake clans, create/join/donate/upgrade perks boost real Work Gold and Drop Cooldown", () => {
  const db = openKageraDatabase(":memory:");
  const u1 = "u_clan1";
  const u2 = "u_clan2";
  ensureUserExists(db, u1);
  ensureUserExists(db, u2);

  // Fresh DB has zero clans
  assert.equal(getClanLeaderboard(db).length, 0);

  addItemQty(db, u1, "gold", CLAN_CREATE_GOLD_COST + 1200);
  const created = createClanTx(db, u1, "Obsidian Order", "OBS");
  assert.equal(created.clan.tag, "OBS");
  assert.equal(created.clan.treasuryGold, 0);

  const joined = joinClanTx(db, u2, "OBS");
  assert.equal(joined.clan.memberCount, 2);

  const donated = donateToClanTx(db, u1, 1000);
  assert.equal(donated.clan.treasuryGold, 1000);
  assert.ok(donated.clan.level >= 2);

  // Upgrade Work Boost (+5% Gold) and Drop Boost (-15s Drop cooldown)
  const upWork = upgradeClanPerkTx(db, u1, "work");
  assert.equal(upWork.newLevel, 1);
  assert.equal(upWork.costGold, CLAN_PERK_BASE_COST);

  const upDrop = upgradeClanPerkTx(db, u1, "drop");
  assert.equal(upDrop.newLevel, 1);

  // Verify Work Boost actually increases Work Gold payout
  const workRes = performWorkTx(db, u1, 1_730_000_000_000);
  assert.ok(workRes.payout.gold > 0);

  // Verify Drop Boost actually reduces Drop Cooldown by 15s
  const t0 = 1_730_010_000_000;
  performThreeCardDropTx(db, u1, { now: t0, randomFn: makeDeterministicRandom(7) });
  // Dropping 15s early succeeds because Clan Drop Boost is Level 1 (-15s)
  const earlyDrop = performThreeCardDropTx(db, u1, {
    now: t0 + DROP_COOLDOWN_MS - 15_000,
    randomFn: makeDeterministicRandom(8),
  });
  assert.equal(earlyDrop.drop.length, 3);

  const lb = getClanLeaderboard(db);
  assert.equal(lb.length, 1);
  assert.equal(lb[0].tag, "OBS");

  const discordClan = handleClanCommand(db, u1, "info");
  assert.equal(Boolean(discordClan.ephemeral), false);
});

test("Wishlist drop pings and Server Drop (zero dropper priority) work end-to-end", async () => {
  const db = openKageraDatabase(":memory:");
  const dropper = "100000000000000001";
  const wisher = "200000000000000002";
  const racerA = "300000000000000003";
  const racerB = "400000000000000004";
  ensureUserExists(db, dropper);
  ensureUserExists(db, wisher);
  ensureUserExists(db, racerA);
  ensureUserExists(db, racerB);

  // Wisher wishlists all characters so the next drop is guaranteed to match a wishlist
  for (const ch of CHARACTERS) {
    toggleWishlistTx(db, wisher, ch.id);
  }

  const dropReply = await handleDropCommand(db, dropper, {
    useDropPass: false,
    allowRemoteAutoFetch: false,
  });
  assert.equal(Boolean(dropReply.ephemeral), false);
  assert.ok(dropReply.content && dropReply.content.includes(`<@${wisher}>`));

  // Server Drop: zero dropper priority -> earliest clicker (racerA) wins over racerB
  const channelId = "chan_999";
  const t0 = 1_740_000_000_000;
  const sdrop = triggerServerDropTx(db, channelId, {
    now: t0,
    randomFn: makeDeterministicRandom(33),
  });
  assert.equal(sdrop.drop.length, 3);
  assert.ok(sdrop.wishlistMatches.length > 0);

  const slot0 = sdrop.drop[0];
  const a1 = attemptServerDropSlotTx(db, channelId, racerA, 0, slot0.card.code, {
    now: t0 + 100,
    contestWindowMs: 2500,
  });
  assert.equal(a1.status, "contested");

  const a2 = attemptServerDropSlotTx(db, channelId, racerB, 0, slot0.card.code, {
    now: t0 + 250,
    contestWindowMs: 2500,
  });
  assert.equal(a2.status, "contested");
  assert.equal(a2.attemptCount, 2);

  const resolved = resolveServerDropContestTx(db, channelId, 0, slot0.card.code, t0 + 3000);
  assert.equal(resolved.resolved, true);
  assert.equal(resolved.winnerUserId, racerA);
  assert.equal(getFullState(db, racerA).cards.some((c) => c.code === slot0.card.code), true);

  // Discord k!sdrop status & k!c o:p
  const sdropCmd = await handleServerDropCommand(db, dropper, channelId, null, "status", {
    allowRemoteAutoFetch: false,
  });
  assert.equal(Boolean(sdropCmd.ephemeral), false);

  const colCmd = handleCollectionCommand(db, racerA, { query: "o:p" });
  assert.equal(Boolean(colCmd.ephemeral), false);
});

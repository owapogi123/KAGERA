import assert from "node:assert/strict";
import test from "node:test";
import {
  CARD_H,
  CARD_W,
  FRAME_GIF_H,
  FRAME_GIF_W,
  renderSingleCardPng,
  renderTripleDropSpreadPng,
} from "../render";
import { CHARACTERS, KAGERA_DEC_2026_ID } from "../web/data/characters";
import { DAILY_COOLDOWN_MS, VOTE_COOLDOWN_MS } from "../web/engine/economy";
import { openKageraDatabase } from "./db";
import {
  DROP_CONTEST_WINDOW_MS,
  GRAB_COOLDOWN_MS,
  SLASH_COMMANDS,
  buildClaimCustomId,
  buildDueReminderMessage,
  formatGrabDelta,
  handleBurnButton,
  handleBurnCommand,
  handleCharInfoCommand,
  handleClaimButton,
  handleCollectionCommand,
  handleDailyCommand,
  handleDropCommand,
  handleHelpCommand,
  handleHelpTabButton,
  handleInventoryCommand,
  handleInventoryTabButton,
  handleLookupSelectMenu,
  handleMinigameButton,
  handlePrefixMessage,
  handleReminderButton,
  handleResolveDropContest,
  handleUseFrameButton,
  handleViewCommand,
  handleVoteButton,
  handleVoteCommand,
  handleWishlistSelectMenu,
  handleWorkerInfoCommand,
  matchFrameOption,
  parseClaimCustomId,
  parsePrefixCommand,
} from "./discordHandlers";
import {
  DEFAULT_PLAYER_ID,
  applyWorkshopActionTx,
  collectDueRemindersTx,
  getCardByCode,
  getCharacterWishlistCountFromDb,
  getFullState,
  purchaseGemPackTx,
  purchaseShopItemTx,
  updateRosterArtTx,
  updateRosterCropTx,
  upgradeCardStarTx,
} from "./economyService";
import { loadSafeNodeImage } from "./serverArtResolver";

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf[0], 0x89);
  assert.equal(buf[1], 0x50);
  assert.equal(buf[2], 0x4e);
  assert.equal(buf[3], 0x47);
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("registers all 44 required KAGERA slash commands", () => {
  const names = SLASH_COMMANDS.map((c) => c.name).sort();
  assert.deepEqual(names, [
    "album",
    "alias",
    "aura",
    "blackmarket",
    "bond",
    "burn",
    "buy",
    "charinfo",
    "clan",
    "collection",
    "cooldown",
    "daily",
    "drop",
    "dye",
    "event",
    "frame",
    "give",
    "help",
    "inventory",
    "jobboard",
    "leaderboard",
    "lock",
    "lookup",
    "market",
    "minigame",
    "morph",
    "multiburn",
    "multitag",
    "prefix",
    "reminders",
    "sell",
    "serverdrop",
    "shop",
    "tag",
    "trade",
    "upgrade",
    "useframe",
    "userinfo",
    "view",
    "visit",
    "vote",
    "wishlist",
    "work",
    "workerinfo",
  ]);
});

test("parseClaimCustomId validates strict button format and rejects tampered payloads", () => {
  const valid = buildClaimCustomId("123456789012345678", 1, "k7m");
  assert.deepEqual(parseClaimCustomId(valid), {
    dropOwnerId: "123456789012345678",
    slotIndex: 1,
    cardCode: "k7m",
  });
  const hyphenated = buildClaimCustomId("123456789012345678", 2, "k-7");
  assert.deepEqual(parseClaimCustomId(hyphenated), {
    dropOwnerId: "123456789012345678",
    slotIndex: 2,
    cardCode: "k-7",
  });
  assert.equal(parseClaimCustomId("kagera_claim:123:9:k7m"), null);
  assert.equal(parseClaimCustomId("other_prefix:123:0:k7m"), null);
  assert.equal(parseClaimCustomId("kagera_claim:123:0:bad;sql"), null);
});

test("new Discord user starts cleanly with 0 items and 0 cards on /inventory and /collection", () => {
  const db = openKageraDatabase(":memory:");
  const userId = "999888777666555444";

  const invReply = handleInventoryCommand(db, userId, 1_700_000_000_000);
  const invJson = invReply.embed.toJSON();
  assert.equal(invJson.title, "Inventory");
  assert.match(invJson.description ?? "", /\*\*0\*\* Cards/);
  assert.match(invJson.description ?? "", /\*\*Gold\*\* — `0`/);
  assert.match(invJson.description ?? "", /\*\*Tickets\*\* — `0`/);
  assert.match(invJson.description ?? "", /\*\*Gems\*\* — `0`/);
  assert.doesNotMatch(invJson.description ?? "", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  assert.equal(invJson.fields, undefined);
  assert.equal(invReply.buttons?.length, 4);
  assert.deepEqual(
    invReply.buttons?.map((b) => b.label),
    ["Wallet", "Materials", "Items", "Cosmetics"]
  );
  assert.equal(invReply.buttons?.[0].disabled, true);

  const colReply = handleCollectionCommand(db, userId, { now: 1_700_000_000_000 });
  assert.match(colReply.embed.toJSON().title ?? "", /0 Cards/);

  db.close();
});

test("/daily awards real Gold with streak multiplier, zero free Tickets/Ink/Gems, and enforces 24-hour cooldown", () => {
  const db = openKageraDatabase(":memory:");
  const userId = "111222333444555666";
  const t0 = 1_700_000_000_000;

  const first = handleDailyCommand(db, userId, t0);
  assert.equal(first.ephemeral, undefined);
  assert.equal(first.embed.toJSON().title, "Daily Claimed");

  const state = getFullState(db, userId, t0);
  assert.equal(state.inventory.gold, 250);
  assert.equal(state.inventory.tickets, 0);
  assert.equal(state.inventory.ink_essence, 0);
  assert.equal(state.inventory.gems, 0);

  const second = handleDailyCommand(db, userId, t0 + 60_000);
  assert.equal(second.ephemeral, true);
  assert.equal(second.embed.toJSON().title, "Daily On Cooldown");
  assert.match(second.embed.toJSON().description ?? "", /23h 59m/);

  // Consecutive Day 2 claim grants 1.2x progressive streak multiplier (+300g, 0 tickets, 0 ink)
  const day2 = handleDailyCommand(db, userId, t0 + DAILY_COOLDOWN_MS);
  assert.equal(day2.ephemeral, undefined);
  assert.match(day2.embed.toJSON().description ?? "", /1\.2×/);
  const day2State = getFullState(db, userId, t0 + DAILY_COOLDOWN_MS);
  assert.equal(day2State.inventory.gold, 250 + 300);
  assert.equal(day2State.inventory.tickets, 0);
  assert.equal(day2State.inventory.ink_essence, 0);

  db.close();
});

test("/vote and k!vote award +1 Drop Ticket via Vote Claim button and enforce 12h cooldown", async () => {
  const db = openKageraDatabase(":memory:");
  const userId = "111222333444555777";
  const strangerId = "111222333444555888";
  const t0 = 1_700_000_000_000;

  assert.deepEqual(parsePrefixCommand("k!vote"), { command: "vote" });
  assert.deepEqual(parsePrefixCommand("k!vt"), { command: "vote" });

  const votePrompt = handleVoteCommand(db, userId, t0);
  assert.equal(votePrompt.embed.toJSON().title, "Vote");
  assert.equal(votePrompt.buttons?.length, 1);

  // Stranger cannot claim another user's vote button
  const strangerRes = handleVoteButton(db, strangerId, votePrompt.buttons![0].customId, t0 + 100);
  assert.equal(strangerRes.ok, false);

  // Owner claims +1 Drop Ticket
  const claimRes = handleVoteButton(db, userId, votePrompt.buttons![0].customId, t0 + 200);
  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.reply?.embed.toJSON().title, "Vote Claimed");
  assert.equal(getFullState(db, userId, t0 + 200).inventory.tickets, 1);
  assert.equal(getFullState(db, userId, t0 + 200).votesCount, 1);

  // Re-running k!vote during 12h cooldown shows countdown with no active claim button
  const cooldownReply = await handlePrefixMessage(db, userId, "k!vt", { now: t0 + 60_000 });
  assert.ok(cooldownReply);
  assert.equal(cooldownReply.buttons, undefined);
  assert.match(cooldownReply.embed.toJSON().description ?? "", /11h 59m/);

  // After 12h, voting succeeds again
  const readyPrompt = handleVoteCommand(db, userId, t0 + 200 + VOTE_COOLDOWN_MS);
  const claimRes2 = handleVoteButton(db, userId, readyPrompt.buttons![0].customId, t0 + 200 + VOTE_COOLDOWN_MS);
  assert.equal(claimRes2.ok, true);
  assert.equal(getFullState(db, userId, t0 + 200 + VOTE_COOLDOWN_MS).inventory.tickets, 2);

  db.close();
});

test("/drop renders 3-card PNG spread, enforces cooldown + Drop Pass, and handles multi-user Claim buttons", async () => {
  const db = openKageraDatabase(":memory:");
  const dropperId = "222333444555666777";
  const otherPlayerId = "333444555666777888";
  const t0 = 1_700_000_000_000;

  // Assign real bundled portraits to shared Web Studio roster so Discord renders them cleanly
  updateRosterArtTx(db, DEFAULT_PLAYER_ID, "gojo", "/portraits/gojo.png", t0);
  updateRosterCropTx(db, DEFAULT_PLAYER_ID, "gojo", { panY: -0.1, zoom: 1.1 }, t0);

  const dropReply = await handleDropCommand(db, dropperId, {
    now: t0,
    randomFn: () => 0.15,
    allowRemoteAutoFetch: false,
  });

  assert.equal(dropReply.ephemeral, undefined);
  assert.ok(dropReply.attachment, "expected 3-card spread PNG attachment");
  const spreadDims = readPngDimensions(dropReply.attachment.buffer);
  assert.ok(spreadDims.width > 1000 && spreadDims.height > 600);
  assert.equal(dropReply.buttons?.length, 3);
  assert.deepEqual(
    dropReply.buttons?.map((b) => b.label),
    ["Claim #1", "Claim #2", "Claim #3"]
  );

  // Cooldown blocks immediate second drop without Drop Pass
  const blocked = await handleDropCommand(db, dropperId, {
    now: t0 + 5_000,
    allowRemoteAutoFetch: false,
  });
  assert.equal(blocked.ephemeral, true);
  assert.equal(blocked.embed.toJSON().title, "Drop Unavailable");

  // Another Discord user clicks Claim #2
  const claim2Btn = dropReply.buttons![1];
  const claimRes = handleClaimButton(db, otherPlayerId, claim2Btn.customId, t0 + 1_000);
  assert.equal(claimRes.ok, true);
  assert.ok(claimRes.claimedCard);
  assert.equal(claimRes.updatedButtons?.[1].disabled, true);
  assert.equal(claimRes.updatedButtons?.[1].label, "Claimed #2");
  assert.equal(claimRes.updatedButtons?.[0].disabled, false);

  // Double-clicking Claim #2 fails cleanly with ephemeral error
  const duplicateClaim = handleClaimButton(db, dropperId, claim2Btn.customId, t0 + 2_000);
  assert.equal(duplicateClaim.ok, false);
  assert.match(duplicateClaim.ephemeralMessage ?? "", /already claimed/i);

  // Card is genuinely owned by otherPlayerId in SQLite
  const lookup = getCardByCode(db, claimRes.claimedCard!.code.toUpperCase());
  assert.ok(lookup);
  assert.equal(lookup.ownerId, otherPlayerId);

  // Dropper claims daily, buys a Drop Pass from shop, and bypasses cooldown
  handleDailyCommand(db, dropperId, t0);
  purchaseShopItemTx(db, dropperId, "buy_drop_pass", t0 + 3_000);
  const bypassReply = await handleDropCommand(db, dropperId, {
    useDropPass: true,
    now: t0 + 4_000,
    randomFn: () => 0.55,
    allowRemoteAutoFetch: false,
  });
  assert.equal(bypassReply.ephemeral, undefined);
  assert.ok(bypassReply.attachment);
  assert.equal(getFullState(db, dropperId, t0 + 4_000).inventory.drop_pass, 0);

  // Old button from previous drop is rejected as stale/expired
  const staleClaim = handleClaimButton(db, otherPlayerId, dropReply.buttons![0].customId, t0 + 5_000);
  assert.equal(staleClaim.ok, false);
  assert.match(staleClaim.ephemeralMessage ?? "", /expired|replaced/i);

  db.close();
});

test("/view renders exact 600x840 PNG with cosmetics & /burn enforces ownership and awards real Dust/Gold", async () => {
  const db = openKageraDatabase(":memory:");
  const ownerId = "444555666777888999";
  const strangerId = "555666777888999000";
  const t0 = 1_700_000_000_000;

  // Drop and claim 2 cards for ownerId (spaced past Grab cooldown)
  const drop = await handleDropCommand(db, ownerId, {
    now: t0,
    randomFn: () => 0.1,
    allowRemoteAutoFetch: false,
  });
  const c1 = handleClaimButton(db, ownerId, drop.buttons![0].customId, t0 + 100);
  const c2 = handleClaimButton(
    db,
    ownerId,
    drop.buttons![1].customId,
    t0 + 100 + GRAB_COOLDOWN_MS
  );
  assert.equal(c1.ok, true);
  assert.equal(c2.ok, true);
  const cardCode1 = c1.claimedCard!.code;
  const cardCode2 = c2.claimedCard!.code;

  // Stranger cannot burn owner's card
  const strangerBurn = handleBurnCommand(db, strangerId, cardCode1, t0 + 300);
  assert.equal(strangerBurn.ephemeral, true);
  assert.match(strangerBurn.embed.toJSON().description ?? "", /not found in your collection/i);

  // Give owner earned daily gold (2 days) + Gems to purchase a Collector Frame and equip it on card 1
  handleDailyCommand(db, ownerId, t0);
  handleDailyCommand(db, ownerId, t0 + 86_400_000 + 1000);
  purchaseGemPackTx(db, ownerId, "gem_pack_collector", t0 + 86_400_000 + 1200);
  const shopFrame = purchaseShopItemTx(
    db,
    ownerId,
    "craft_frame_pixel_shrine",
    t0 + 86_400_000 + 2000
  );
  assert.ok(shopFrame.createdInstanceId);
  applyWorkshopActionTx(
    db,
    ownerId,
    cardCode1,
    { action: "equip_frame", instanceId: shopFrame.createdInstanceId },
    t0 + 86_400_000 + 3000
  );

  // /burn blocks burning card 1 while frame is equipped
  const equippedBurn = handleBurnCommand(db, ownerId, cardCode1, t0 + 86_400_000 + 4000);
  assert.equal(equippedBurn.ephemeral, true);
  assert.match(equippedBurn.embed.toJSON().description ?? "", /Swap Orb/i);

  // /view works case-insensitively and returns exact 600x840 PNG with Frame + Owner details
  const viewReply = await handleViewCommand(db, strangerId, cardCode1.toUpperCase(), {
    allowRemoteAutoFetch: false,
  });
  assert.equal(viewReply.ephemeral, undefined);
  assert.ok(viewReply.attachment);
  const cardDims = readPngDimensions(viewReply.attachment.buffer);
  assert.equal(cardDims.width, CARD_W);
  assert.equal(cardDims.height, CARD_H);
  const viewJson = viewReply.embed.toJSON();
  assert.match(viewJson.description ?? "", new RegExp(`<@${ownerId}>`));
  const cosField = viewJson.fields?.find((f) => f.name === "Cosmetics");
  assert.match(cosField?.value ?? "", /Shrine Seal/i);

  // /inventory Wallet stays clean & Cosmetics tab shows the physical Frame equipped on [cardCode1]
  const invReply = handleInventoryCommand(db, ownerId, t0 + 86_400_000 + 4500);
  assert.match(invReply.embed.toJSON().description ?? "", /1 Cosmetic/);
  const cosmeticsBtn = invReply.buttons!.find((b) => b.label === "Cosmetics")!;
  const cosmeticsTab = handleInventoryTabButton(db, cosmeticsBtn.customId, t0 + 86_400_000 + 4500);
  assert.ok(cosmeticsTab);
  assert.match(
    cosmeticsTab.embed.toJSON().description ?? "",
    new RegExp(`Equipped on \`\\[${cardCode1}\\]\``)
  );

  // /burn shows Burn/Cancel confirmation first, blocks strangers, supports Cancel, and burns on Confirm
  const goldBefore = getFullState(db, ownerId, t0 + 86_400_000 + 5000).inventory.gold;
  const burnPrompt = handleBurnCommand(db, ownerId, cardCode2.toUpperCase(), t0 + 86_400_000 + 5000);
  assert.equal(burnPrompt.ephemeral, undefined);
  assert.equal(burnPrompt.embed.toJSON().title, "Confirm Card Burn");
  assert.deepEqual(
    burnPrompt.buttons?.map((b) => b.label),
    ["Burn", "Cancel"]
  );
  // Card is STILL owned until owner clicks Burn
  assert.ok(getCardByCode(db, cardCode2));

  // Stranger cannot click Burn or Cancel
  const strangerClick = handleBurnButton(
    db,
    strangerId,
    burnPrompt.buttons![0].customId,
    t0 + 86_400_000 + 5050
  );
  assert.equal(strangerClick.ok, false);
  assert.ok(getCardByCode(db, cardCode2));

  // Owner clicking Cancel keeps the card safe
  const cancelRes = handleBurnButton(
    db,
    ownerId,
    burnPrompt.buttons![1].customId,
    t0 + 86_400_000 + 5100
  );
  assert.equal(cancelRes.ok, true);
  assert.equal(cancelRes.reply?.embed.toJSON().title, "Burn Cancelled");
  assert.ok(getCardByCode(db, cardCode2));

  // Owner clicking Burn permanently melts the card and awards Star Dust, Gold & Ink
  const confirmRes = handleBurnButton(
    db,
    ownerId,
    burnPrompt.buttons![0].customId,
    t0 + 86_400_000 + 5200
  );
  assert.equal(confirmRes.ok, true);
  assert.equal(confirmRes.reply?.embed.toJSON().title, "Card Burned");
  assert.equal(getCardByCode(db, cardCode2), null);
  const stateAfterBurn = getFullState(db, ownerId, t0 + 86_400_000 + 5200);
  assert.ok(stateAfterBurn.inventory.gold > goldBefore);
  assert.equal(stateAfterBurn.cards.length, 1);

  // /collection lists remaining card sorted cleanly
  const colReply = handleCollectionCommand(db, ownerId, { sort: "stars", now: t0 + 86_400_000 + 6000 });
  assert.match(colReply.embed.toJSON().description ?? "", new RegExp(`\\[${cardCode1}\\]`));

  db.close();
});

test("server-side renderer produces crisp 600x840 single PNG and 3-card spread PNG with bundled art and cosmetics", async () => {
  const gojoArt = await loadSafeNodeImage("/portraits/gojo.png");
  const frierenArt = await loadSafeNodeImage("/portraits/frieren.png");
  const leviArt = await loadSafeNodeImage("/portraits/levi.webp");
  assert.ok(gojoArt && frierenArt && leviArt, "expected bundled local portraits to load");

  const singlePng = await renderSingleCardPng({
    card: {
      code: "k7m",
      characterId: "gojo",
      printNumber: 3,
      stars: 5,
      isNaturalMint: true,
      droppedAt: 1_700_000_000_000,
      frameInstanceId: "frm_test",
      auraInstanceId: "aur_test",
      cosmetics: {
        frame: "pixel_shrine",
        morph: "cyber_neon",
        aura: "holographic_glint",
        artFinish: "painterly_matte",
      },
    },
    wishlistCount: 4128,
    isWishlisted: true,
    artwork: gojoArt,
    crop: { panY: -0.08, zoom: 1.08 },
    timeSec: 1.2,
  });

  const singleDims = readPngDimensions(singlePng);
  assert.equal(singleDims.width, 600);
  assert.equal(singleDims.height, 840);
  assert.ok(singlePng.byteLength > 20_000);

  const spreadPng = await renderTripleDropSpreadPng([
    {
      card: {
        code: "k7m",
        characterId: "gojo",
        printNumber: 1,
        stars: 5,
        isNaturalMint: true,
        droppedAt: 1_700_000_000_000,
        frameInstanceId: null,
        auraInstanceId: null,
        cosmetics: {
          frame: "common_silver",
          morph: "default_silver",
          aura: "none",
          artFinish: "painterly_matte",
        },
      },
      wishlistCount: 4128,
      isWishlisted: true,
      artwork: gojoArt,
    },
    {
      card: {
        code: "q9x",
        characterId: "frieren",
        printNumber: 14,
        stars: 4,
        isNaturalMint: false,
        droppedAt: 1_700_000_000_000,
        frameInstanceId: null,
        auraInstanceId: null,
        cosmetics: {
          frame: "common_silver",
          morph: "default_silver",
          aura: "none",
          artFinish: "painterly_matte",
        },
      },
      wishlistCount: 3610,
      isWishlisted: false,
      artwork: frierenArt,
    },
    {
      card: {
        code: "b4r",
        characterId: "levi",
        printNumber: 128,
        stars: 3,
        isNaturalMint: false,
        droppedAt: 1_700_000_000_000,
        frameInstanceId: null,
        auraInstanceId: null,
        cosmetics: {
          frame: "common_silver",
          morph: "default_silver",
          aura: "none",
          artFinish: "painterly_matte",
        },
      },
      wishlistCount: 2890,
      isWishlisted: false,
      artwork: leviArt,
    },
  ]);

  const spreadDims = readPngDimensions(spreadPng);
  assert.ok(spreadDims.width >= 1300 && spreadDims.height >= 640);
  assert.ok(spreadPng.byteLength > 40_000);
});

test("/view accurately distinguishes 5★ Polished Mint from 5★ Natural Mint after star upgrade", async () => {
  const db = openKageraDatabase(":memory:");
  const userId = "666777888999000111";
  const t0 = 1_700_000_000_000;

  // Deterministic roll producing a 4★ card on slot 0 (0.8 -> 4★)
  const drop = await handleDropCommand(db, userId, {
    now: t0,
    randomFn: () => 0.8,
    allowRemoteAutoFetch: false,
  });
  const claim = handleClaimButton(db, userId, drop.buttons![0].customId, t0 + 100);
  assert.equal(claim.ok, true);
  assert.equal(claim.claimedCard!.stars, 4);
  assert.equal(claim.claimedCard!.isNaturalMint, false);

  // Burn enough 4★ cards + claim dailies (Gold) + buy Gems->Ink for 4★ -> 5★ upgrade
  for (let d = 0; d < 4; d++) {
    handleDailyCommand(db, userId, t0 + d * 86_400_000);
  }
  purchaseGemPackTx(db, userId, "gem_pack_collector", t0 + 500);
  purchaseShopItemTx(db, userId, "buy_ink_bundle", t0 + 600);
  for (let i = 1; i <= 5; i++) {
    const extraDrop = await handleDropCommand(db, userId, {
      now: t0 + i * 3_600_000,
      randomFn: () => 0.8,
      allowRemoteAutoFetch: false,
    });
    const extraClaim = handleClaimButton(
      db,
      userId,
      extraDrop.buttons![0].customId,
      t0 + i * 3_600_000 + 100
    );
    assert.equal(extraClaim.ok, true);
    const extraBurnPrompt = handleBurnCommand(
      db,
      userId,
      extraClaim.claimedCard!.code,
      t0 + i * 3_600_000 + 200
    );
    handleBurnButton(
      db,
      userId,
      extraBurnPrompt.buttons![0].customId,
      t0 + i * 3_600_000 + 250
    );
  }

  upgradeCardStarTx(db, userId, claim.claimedCard!.code, t0 + 5 * 86_400_000);

  const view = await handleViewCommand(db, userId, claim.claimedCard!.code, {
    allowRemoteAutoFetch: false,
  });
  const qualityField = view.embed.toJSON().fields?.find((f) => f.name === "Quality");
  assert.match(qualityField?.value ?? "", /Polished Mint/i);

  db.close();
});

test("parsePrefixCommand parses all k! short and full aliases case-insensitively and ignores unrelated messages", () => {
  assert.deepEqual(parsePrefixCommand("k!d"), { command: "drop", useDropPass: false });
  assert.deepEqual(parsePrefixCommand("K!DROP"), { command: "drop", useDropPass: false });
  assert.deepEqual(parsePrefixCommand("k!d pass"), { command: "drop", useDropPass: true });
  assert.deepEqual(parsePrefixCommand("k!c"), {
    command: "collection",
    sort: "print",
    filter: "",
    query: "",
  });
  assert.deepEqual(parsePrefixCommand("K!Collection stars"), {
    command: "collection",
    sort: "stars",
    filter: "",
    query: "stars",
  });
  assert.deepEqual(parsePrefixCommand("k!v K7M"), { command: "view", code: "K7M" });
  assert.deepEqual(parsePrefixCommand("K!view q9x"), { command: "view", code: "q9x" });
  assert.deepEqual(parsePrefixCommand("k!b k7m"), { command: "burn", code: "k7m" });
  assert.deepEqual(parsePrefixCommand("K!BURN b4r"), { command: "burn", code: "b4r" });
  assert.deepEqual(parsePrefixCommand("k!i"), { command: "inventory", tab: "wallet" });
  assert.deepEqual(parsePrefixCommand("k!inv"), { command: "inventory", tab: "wallet" });
  assert.deepEqual(parsePrefixCommand("K!INV materials"), {
    command: "inventory",
    tab: "materials",
  });
  assert.deepEqual(parsePrefixCommand("k!col"), {
    command: "collection",
    sort: "print",
    filter: "",
    query: "",
  });
  assert.deepEqual(parsePrefixCommand("K!Inventory"), { command: "inventory", tab: "wallet" });
  assert.deepEqual(parsePrefixCommand("k!i materials"), { command: "inventory", tab: "materials" });
  assert.deepEqual(parsePrefixCommand("k!i cosmetics"), { command: "inventory", tab: "cosmetics" });
  assert.deepEqual(parsePrefixCommand("K!DAILY"), { command: "daily" });

  assert.equal(parsePrefixCommand("hello world"), null);
  assert.equal(parsePrefixCommand("k!"), null);
  assert.equal(parsePrefixCommand("k!unknown"), null);

  // Custom configurable prefix
  assert.deepEqual(parsePrefixCommand("!inv", "!"), { command: "inventory", tab: "wallet" });
  assert.deepEqual(parsePrefixCommand("?wa gojo", "?"), { command: "wishlist_add", query: "gojo" });
  assert.equal(parsePrefixCommand("k!d", "!"), null);
});

test("k! prefix commands share exact SQLite state and 600x840 renderer with slash commands", async () => {
  const db = openKageraDatabase(":memory:");
  const userId = "777888999000111222";
  const t0 = 1_700_000_000_000;

  // k!daily claims real stipend and shares 24h cooldown with /daily
  const dailyPrefix = await handlePrefixMessage(db, userId, "K!Daily", { now: t0 });
  assert.ok(dailyPrefix);
  assert.equal(dailyPrefix.embed.toJSON().title, "Daily Claimed");
  const dailySlash = handleDailyCommand(db, userId, t0 + 1000);
  assert.equal(dailySlash.ephemeral, true);

  // k!i displays clean Wallet balance (Gold, Tickets, Gems) and Materials tab shows Ink Essence
  const invPrefix = await handlePrefixMessage(db, userId, "k!i", { now: t0 + 1000 });
  assert.ok(invPrefix);
  const invDesc = invPrefix.embed.toJSON().description ?? "";
  assert.match(invDesc, /\*\*Gold\*\* — `250`/);
  assert.match(invDesc, /\*\*Tickets\*\* — `0`/);
  assert.match(invDesc, /\*\*Gems\*\* — `0`/);
  assert.equal(invPrefix.buttons?.length, 4);

  const matTab = await handlePrefixMessage(db, userId, "k!i materials", { now: t0 + 1000 });
  assert.ok(matTab);
  assert.match(matTab.embed.toJSON().description ?? "", /No upgrade materials yet/);

  // k!d drops 3 cards with Claim buttons and spread PNG
  const dropPrefix = await handlePrefixMessage(db, userId, "k!d", {
    now: t0 + 2000,
    randomFn: () => 0.25,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropPrefix);
  assert.ok(dropPrefix.attachment);
  assert.equal(dropPrefix.buttons?.length, 3);

  // Claim slot #1 via button, then inspect with k!v <code> and list with k!c
  const claimed = handleClaimButton(db, userId, dropPrefix.buttons![0].customId, t0 + 3000);
  assert.equal(claimed.ok, true);
  const code = claimed.claimedCard!.code;

  const colPrefix = await handlePrefixMessage(db, userId, "k!c", { now: t0 + 4000 });
  assert.ok(colPrefix);
  assert.match(colPrefix.embed.toJSON().description ?? "", new RegExp(`\\[${code}\\]`));

  const viewPrefix = await handlePrefixMessage(db, userId, `K!V ${code.toUpperCase()}`, {
    allowRemoteAutoFetch: false,
  });
  assert.ok(viewPrefix);
  assert.ok(viewPrefix.attachment);
  const dims = readPngDimensions(viewPrefix.attachment.buffer);
  assert.equal(dims.width, CARD_W);
  assert.equal(dims.height, CARD_H);

  // Missing code on k!v and k!b returns clean guidance embed
  const missingView = await handlePrefixMessage(db, userId, "k!view", {
    allowRemoteAutoFetch: false,
  });
  assert.ok(missingView);
  assert.equal(missingView.embed.toJSON().title, "Missing Code");

  // k!b <code> prompts Burn/Cancel confirmation, then Burn button awards real Gold/Dust
  const burnPrefix = await handlePrefixMessage(db, userId, `k!b ${code}`, { now: t0 + 5000 });
  assert.ok(burnPrefix);
  assert.equal(burnPrefix.embed.toJSON().title, "Confirm Card Burn");
  assert.deepEqual(
    burnPrefix.buttons?.map((b) => b.label),
    ["Burn", "Cancel"]
  );
  assert.ok(getCardByCode(db, code));

  const confirmedPrefixBurn = handleBurnButton(
    db,
    userId,
    burnPrefix.buttons![0].customId,
    t0 + 5500
  );
  assert.equal(confirmedPrefixBurn.ok, true);
  assert.equal(confirmedPrefixBurn.reply?.embed.toJSON().title, "Card Burned");
  assert.equal(getCardByCode(db, code), null);
  assert.ok(getFullState(db, userId, t0 + 5500).inventory.gold > 250);

  db.close();
});

test("all 12 characters ship with loadable bundled default portraits for offline Discord & Web rendering", async () => {
  assert.equal(CHARACTERS.length, 12);
  for (const ch of CHARACTERS) {
    assert.ok(
      ch.portraitUrl.startsWith("/portraits/"),
      `Expected bundled default portrait for ${ch.id}`
    );
    const loaded = await loadSafeNodeImage(ch.portraitUrl);
    assert.ok(loaded && loaded.width > 0 && loaded.height > 0, `Failed loading ${ch.portraitUrl}`);
  }
});

test("k!wa adds immediately on exact full name and shows interactive list + select menu for partial or blank queries", async () => {
  const db = openKageraDatabase(":memory:");
  const userId = "888999000111222333";
  const otherUserId = "123123123123123123";
  const t0 = 1_700_000_000_000;

  assert.deepEqual(parsePrefixCommand("k!wa toji fushiguro"), {
    command: "wishlist_add",
    query: "toji fushiguro",
  });
  assert.deepEqual(parsePrefixCommand("K!WA"), { command: "wishlist_add", query: "" });
  assert.deepEqual(parsePrefixCommand("k!wl"), { command: "wishlist_list" });
  assert.deepEqual(parsePrefixCommand("k!wr toji"), {
    command: "wishlist_remove",
    query: "toji",
  });

  // Fresh DB starts strictly at 0 wishlists for every character (no fake base counts)
  assert.equal(getCharacterWishlistCountFromDb(db, "toji"), 0);
  assert.equal(getCharacterWishlistCountFromDb(db, "gojo"), 0);

  // Exact full name -> adds immediately without picker and increments live DB count to 1
  const exactReply = await handlePrefixMessage(db, userId, "k!wa toji fushiguro", { now: t0 });
  assert.ok(exactReply);
  assert.equal(exactReply.embed.toJSON().title, "Added to Wishlist");
  assert.equal(exactReply.selectMenu, undefined);
  assert.deepEqual(getFullState(db, userId, t0).wishlistedCharacterIds, ["toji"]);
  assert.equal(getCharacterWishlistCountFromDb(db, "toji"), 1);

  // Partial name ("gojo" is not full name "Satoru Gojo") -> shows list & interactive select menu
  const partialReply = await handlePrefixMessage(db, userId, "k!wa gojo", { now: t0 + 100 });
  assert.ok(partialReply);
  assert.equal(partialReply.embed.toJSON().title, "Select a Character to Wishlist");
  assert.ok(partialReply.selectMenu);
  assert.equal(partialReply.selectMenu.options.length, 1);
  assert.equal(partialReply.selectMenu.options[0].value, "gojo");

  // Series search ("jujutsu") -> shows all 4 Jujutsu Kaisen characters to choose from
  const seriesReply = await handlePrefixMessage(db, userId, "k!wa jujutsu", { now: t0 + 200 });
  assert.ok(seriesReply?.selectMenu);
  assert.equal(seriesReply.selectMenu.options.length, 4);

  // Blank k!wa -> shows all 12 characters in picker
  const blankReply = await handlePrefixMessage(db, userId, "k!wa", { now: t0 + 300 });
  assert.ok(blankReply?.selectMenu);
  assert.equal(blankReply.selectMenu.options.length, 12);

  // Another player cannot hijack the picker
  const hijacked = handleWishlistSelectMenu(
    db,
    otherUserId,
    partialReply.selectMenu.customId,
    "gojo",
    t0 + 400
  );
  assert.equal(hijacked.ok, false);

  // Original player picks Satoru Gojo from the select menu -> persists in SQLite
  const picked = handleWishlistSelectMenu(
    db,
    userId,
    partialReply.selectMenu.customId,
    "gojo",
    t0 + 500
  );
  assert.equal(picked.ok, true);
  assert.equal(picked.embed?.toJSON().title, "Added to Wishlist");
  assert.deepEqual(
    [...getFullState(db, userId, t0 + 500).wishlistedCharacterIds].sort(),
    ["gojo", "toji"]
  );

  // k!wl lists both wishlisted characters
  const listReply = await handlePrefixMessage(db, userId, "k!wl", { now: t0 + 600 });
  assert.ok(listReply);
  assert.match(listReply.embed.toJSON().description ?? "", /Toji Fushiguro/);
  assert.match(listReply.embed.toJSON().description ?? "", /Satoru Gojo/);

  // Partial k!wr opens removal picker, selecting "toji" removes it from SQLite
  const removePicker = await handlePrefixMessage(db, userId, "k!wr toji", { now: t0 + 700 });
  assert.ok(removePicker?.selectMenu);
  const removed = handleWishlistSelectMenu(
    db,
    userId,
    removePicker.selectMenu.customId,
    "toji",
    t0 + 800
  );
  assert.equal(removed.ok, true);
  assert.equal(removed.embed?.toJSON().title, "Removed from Wishlist");
  assert.deepEqual(getFullState(db, userId, t0 + 800).wishlistedCharacterIds, ["gojo"]);

  db.close();
});

test("k!rm, k!work, and k!mg handle reminders, interactive buttons, and auto-ping delivery", async () => {
  const db = openKageraDatabase(":memory:");
  const userId = "101010101010101010";
  const strangerId = "202020202020202020";
  const t0 = 1_700_000_000_000;

  // Prefix parsing for k!cd / k!cooldown, k!rm, k!w / k!work, k!mg / k!minigame
  assert.deepEqual(parsePrefixCommand("k!cd"), { command: "cooldown" });
  assert.deepEqual(parsePrefixCommand("K!COOLDOWN"), { command: "cooldown" });
  assert.deepEqual(parsePrefixCommand("k!cooldowns"), { command: "cooldown" });
  assert.deepEqual(parsePrefixCommand("k!rm"), { command: "reminders", target: "view" });
  assert.deepEqual(parsePrefixCommand("k!rm drop"), { command: "reminders", target: "drop" });
  assert.deepEqual(parsePrefixCommand("k!rm grab"), { command: "reminders", target: "grab" });
  assert.deepEqual(parsePrefixCommand("k!rm work"), { command: "reminders", target: "work" });
  assert.deepEqual(parsePrefixCommand("k!rm mg"), { command: "reminders", target: "minigame" });
  assert.deepEqual(parsePrefixCommand("k!rm all"), { command: "reminders", target: "all_on" });
  assert.deepEqual(parsePrefixCommand("k!rm off"), { command: "reminders", target: "all_off" });
  assert.deepEqual(parsePrefixCommand("k!w"), { command: "work" });
  assert.deepEqual(parsePrefixCommand("k!work"), { command: "work" });
  assert.deepEqual(parsePrefixCommand("k!mg"), { command: "minigame" });

  // k!cd shows text-only Cooldowns with ONLY Grab and Drop (zero icons/emojis)
  const cdReady = await handlePrefixMessage(db, userId, "k!cd", { now: t0 });
  assert.ok(cdReady);
  assert.equal(cdReady.embed.toJSON().title, "Cooldowns");
  assert.equal(cdReady.buttons, undefined);
  assert.equal(cdReady.buttonRows, undefined);
  const cdReadyDesc = cdReady.embed.toJSON().description ?? "";
  assert.match(cdReadyDesc, /\*\*Grab\*\* — Ready/);
  assert.match(cdReadyDesc, /\*\*Drop\*\* — Ready/);
  assert.doesNotMatch(cdReadyDesc, /\*\*(Work|Minigame|Daily)\*\*/);
  assert.doesNotMatch(cdReadyDesc, /[⏰🔔🔕🃏✊💼🎮🎁✅⏳]/);

  // k!rm opens icon-free text-only panel with 5 toggle buttons + Enable/Disable All row
  const rmPanel = await handlePrefixMessage(db, userId, "k!rm", {
    now: t0,
    channelId: "999000111",
  });
  assert.ok(rmPanel);
  assert.equal(rmPanel.embed.toJSON().title, "Reminders");
  assert.doesNotMatch(rmPanel.embed.toJSON().description ?? "", /[⏰🔔🔕🃏✊💼🎮🎁✅⏳]/);
  assert.equal(rmPanel.buttonRows?.length, 2);
  assert.equal(rmPanel.buttonRows?.[0].length, 5);
  assert.equal(rmPanel.buttonRows?.[1].length, 2);
  for (const row of rmPanel.buttonRows!) {
    for (const btn of row) {
      assert.equal(btn.emoji, undefined);
    }
  }
  assert.equal(rmPanel.buttonRows![0][0].label, "Drop: OFF");

  // Stranger cannot toggle another player's reminder panel
  const dropBtnId = rmPanel.buttonRows![0][0].customId;
  const blockedToggle = handleReminderButton(db, strangerId, dropBtnId, {
    now: t0 + 100,
    channelId: "999000111",
  });
  assert.equal(blockedToggle.ok, false);

  // Owner toggles Drop reminder ON via button
  const toggled = handleReminderButton(db, userId, dropBtnId, {
    now: t0 + 200,
    channelId: "999000111",
  });
  assert.equal(toggled.ok, true);
  assert.equal(getFullState(db, userId, t0 + 200).reminders.drop, true);
  assert.equal(toggled.reply?.buttonRows?.[0][0].label, "Drop: ON");
  assert.doesNotMatch(toggled.reply?.embed.toJSON().description ?? "", /[⏰🔔🔕🃏✊💼🎮🎁✅⏳]/);

  // Run k!d and claim card -> k!cd shows live minutes/seconds left on both Drop and Grab
  const dropReply = await handlePrefixMessage(db, userId, "k!d", {
    now: t0 + 300,
    randomFn: () => 0.4,
    allowRemoteAutoFetch: false,
    channelId: "999000111",
  });
  assert.ok(dropReply?.buttons?.[0]);
  const grabRes = handleClaimButton(db, userId, dropReply.buttons[0].customId, t0 + 350);
  assert.equal(grabRes.ok, true);

  const cdActive = await handlePrefixMessage(db, userId, "k!cooldown", { now: t0 + 60_300 });
  assert.ok(cdActive);
  const cdActiveDesc = cdActive.embed.toJSON().description ?? "";
  assert.match(cdActiveDesc, /\*\*Grab\*\* — `2m 1s`/);
  assert.match(cdActiveDesc, /\*\*Drop\*\* — `4m 0s`/);
  assert.doesNotMatch(cdActiveDesc, /\*\*(Work|Minigame|Daily)\*\*/);
  assert.doesNotMatch(cdActiveDesc, /[⏰🔔🔕🃏✊💼🎮🎁✅⏳]/);

  // After 5m, due reminder triggers with clean icon-free ping text
  assert.equal(collectDueRemindersTx(db, t0 + 300 + 60_000).length, 0);
  const dueDrops = collectDueRemindersTx(db, t0 + 300 + 5 * 60_000);
  assert.equal(dueDrops.length, 1);
  assert.equal(dueDrops[0].kind, "drop");
  const pingText = buildDueReminderMessage(dueDrops[0]);
  assert.match(pingText, /<@101010101010101010>.*Drop.*ready/i);
  assert.doesNotMatch(pingText, /[⏰🔔🔕🃏✊💼🎮🎁✅⏳]/);

  // k!work pays real Gold + Ink and enters 1h cooldown
  const workOk = await handlePrefixMessage(db, userId, "k!work", { now: t0 + 400 });
  assert.ok(workOk);
  assert.equal(workOk.embed.toJSON().title, "Work Complete");
  const workCd = await handlePrefixMessage(db, userId, "k!w", { now: t0 + 500 });
  assert.equal(workCd?.ephemeral, true);
  assert.equal(workCd?.embed.toJSON().title, "Work On Cooldown");

  // k!mg starts 4-option trivia; stranger blocked; owner answers and receives real reward
  const mgStart = await handlePrefixMessage(db, userId, "k!mg", {
    now: t0 + 600,
    randomFn: () => 0.25,
  });
  assert.ok(mgStart);
  assert.equal(mgStart.buttons?.length, 4);

  const mgBtnId = mgStart.buttons![0].customId;
  assert.equal(handleMinigameButton(db, strangerId, mgBtnId, t0 + 700).ok, false);

  const mgAnswer = handleMinigameButton(db, userId, mgBtnId, t0 + 800);
  assert.equal(mgAnswer.ok, true);
  assert.ok(mgAnswer.reply?.embed);

  db.close();
});

test("k!ui / k!userinfo displays real SQLite profile stats, top card, and target mention lookup", async () => {
  const db = openKageraDatabase(":memory:");
  const userId = "303030303030303030";
  const otherId = "404040404040404040";
  const t0 = 1_700_000_000_000;

  assert.deepEqual(parsePrefixCommand("k!ui"), { command: "userinfo", targetUserId: null });
  assert.deepEqual(parsePrefixCommand("K!USERINFO"), { command: "userinfo", targetUserId: null });
  assert.deepEqual(parsePrefixCommand("k!profile"), { command: "userinfo", targetUserId: null });
  assert.deepEqual(parsePrefixCommand(`k!ui <@${otherId}>`), {
    command: "userinfo",
    targetUserId: otherId,
  });
  assert.deepEqual(parsePrefixCommand(`k!ui ${otherId}`), {
    command: "userinfo",
    targetUserId: otherId,
  });

  // Fresh self profile starts cleanly at 0 across all stats
  const freshUi = await handlePrefixMessage(db, userId, "k!ui", {
    now: t0,
    targetDisplayName: "owa",
  });
  assert.ok(freshUi);
  const freshJson = freshUi.embed.toJSON();
  assert.equal(freshJson.title, "User Info — owa");
  const freshFields = Object.fromEntries((freshJson.fields ?? []).map((f) => [f.name, f.value]));
  assert.match(freshFields.Wallet ?? "", /Gold: \*\*0\*\*/);
  assert.match(freshFields.Collection ?? "", /Cards: \*\*0\*\*/);
  assert.match(freshFields.Activity ?? "", /Drops: \*\*0\*\*/);
  assert.equal(freshFields["Top Card"], undefined);

  // Inspecting an unknown user reports cleanly without creating a phantom DB row
  const unknownUi = await handlePrefixMessage(db, userId, `k!ui <@${otherId}>`, { now: t0 + 100 });
  assert.ok(unknownUi);
  assert.match(unknownUi.embed.toJSON().description ?? "", /hasn't started playing KAGERA yet/i);
  const phantomRow = db.prepare(`SELECT user_id FROM users WHERE user_id = ?`).get(otherId);
  assert.equal(phantomRow, undefined);

  // Perform real gameplay actions: drop, claim 2 cards across grab cooldown, burn 1, work, wishlist
  const drop = await handlePrefixMessage(db, userId, "k!d", {
    now: t0 + 1_000,
    randomFn: () => 0.4,
    allowRemoteAutoFetch: false,
  });
  const claim1 = handleClaimButton(db, userId, drop!.buttons![0].customId, t0 + 2_000);
  assert.equal(claim1.ok, true);
  const claim2 = handleClaimButton(
    db,
    userId,
    drop!.buttons![1].customId,
    t0 + 2_000 + GRAB_COOLDOWN_MS + 1_000
  );
  assert.equal(claim2.ok, true);

  const uiBurnPrompt = handleBurnCommand(
    db,
    userId,
    claim2.claimedCard!.code,
    t0 + 2_000 + GRAB_COOLDOWN_MS + 2_000
  );
  handleBurnButton(
    db,
    userId,
    uiBurnPrompt.buttons![0].customId,
    t0 + 2_000 + GRAB_COOLDOWN_MS + 2_100
  );
  await handlePrefixMessage(db, userId, "k!work", { now: t0 + 2_000 + GRAB_COOLDOWN_MS + 3_000 });
  await handlePrefixMessage(db, userId, "k!wa satoru gojo", {
    now: t0 + 2_000 + GRAB_COOLDOWN_MS + 4_000,
  });

  // Another user inspecting userId sees exact real SQLite stats + Top Card + live footer cooldowns
  const updatedUi = await handlePrefixMessage(db, otherId, `k!ui <@${userId}>`, {
    now: t0 + 2_000 + GRAB_COOLDOWN_MS + 5_000,
    targetDisplayName: "owa",
  });
  assert.ok(updatedUi);
  const json = updatedUi.embed.toJSON();
  const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
  assert.match(fields.Collection ?? "", /Cards: \*\*1\*\*/);
  assert.match(fields.Collection ?? "", /Wishlist: \*\*1\*\*/);
  assert.match(fields.Activity ?? "", /Drops: \*\*1\*\*/);
  assert.match(fields.Activity ?? "", /Grabs: \*\*2\*\*/);
  assert.match(fields.Activity ?? "", /Burns: \*\*1\*\*/);
  assert.match(fields.Activity ?? "", /Work Shifts: \*\*1\*\*/);
  assert.match(fields["Top Card"] ?? "", new RegExp(`\\[${claim1.claimedCard!.code}\\]`));
  assert.match(json.footer?.text ?? "", /Grab: 2m 56s/);

  db.close();
});

test("per-user custom prefix lets players use kd/kinv/kcd without affecting others or colliding with English words", async () => {
  const db = openKageraDatabase(":memory:");
  const playerA = "505050505050505050";
  const playerB = "606060606060606060";
  const t0 = 1_700_000_000_000;

  // Player A inspects default prefix
  const viewDefault = await handlePrefixMessage(db, playerA, "k!prefix", { now: t0 });
  assert.ok(viewDefault);
  assert.equal(viewDefault.embed.toJSON().title, "Prefix");
  assert.match(viewDefault.embed.toJSON().description ?? "", /`k!` \(default\)/);

  // Player A sets personal prefix to "k" so they can type kd, kinv, kcd, krm, kui
  const setK = await handlePrefixMessage(db, playerA, "k!prefix k", { now: t0 + 100 });
  assert.ok(setK);
  assert.equal(setK.embed.toJSON().title, "Prefix Updated");
  assert.match(setK.embed.toJSON().description ?? "", /`kd`/);
  assert.match(setK.embed.toJSON().description ?? "", /`kinv`/);

  // Player A can now run kd, kinv, kcd, kui
  const dropA = await handlePrefixMessage(db, playerA, "kd", {
    now: t0 + 200,
    randomFn: () => 0.3,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropA?.attachment);
  const invA = await handlePrefixMessage(db, playerA, "kinv", { now: t0 + 300 });
  assert.ok(invA);
  assert.match(invA.embed.toJSON().title ?? "", /Inventory/);
  const cdA = await handlePrefixMessage(db, playerA, "kcd", { now: t0 + 400 });
  assert.ok(cdA);
  assert.match(cdA.embed.toJSON().footer?.text ?? "", /Use krm to toggle/);

  // Normal English words starting with "k" are strictly ignored for Player A
  for (const casual of ["know", "keep going", "king", "kid", "kinda cool", "killua"]) {
    const res = await handlePrefixMessage(db, playerA, casual, { now: t0 + 500 });
    assert.equal(res, null, `Expected casual message "${casual}" to be ignored`);
  }

  // Player A's old k!d does NOT fire while custom prefix "k" is active (no cross-bot clash)
  assert.equal(
    await handlePrefixMessage(db, playerA, "k!d", { now: t0 + 600, allowRemoteAutoFetch: false }),
    null
  );

  // Player B is completely unaffected and still uses default k! (and kd is ignored for Player B)
  assert.equal(await handlePrefixMessage(db, playerB, "kinv", { now: t0 + 700 }), null);
  const invB = await handlePrefixMessage(db, playerB, "k!inv", { now: t0 + 700 });
  assert.ok(invB);

  // Invalid prefixes are rejected cleanly
  const badSpace = await handlePrefixMessage(db, playerA, "kprefix a b", { now: t0 + 800 });
  assert.equal(badSpace?.embed.toJSON().title, "Invalid Prefix");
  const badMention = await handlePrefixMessage(db, playerA, "kprefix @here", { now: t0 + 800 });
  assert.equal(badMention?.embed.toJSON().title, "Invalid Prefix");

  // Default k!prefix reset ALWAYS rescues Player A back to k!
  const resetA = await handlePrefixMessage(db, playerA, "k!prefix reset", { now: t0 + 900 });
  assert.ok(resetA);
  assert.equal(resetA.embed.toJSON().title, "Prefix Reset");
  assert.equal(await handlePrefixMessage(db, playerA, "kinv", { now: t0 + 1000 }), null);
  assert.ok(await handlePrefixMessage(db, playerA, "k!inv", { now: t0 + 1000 }));

  db.close();
});

test("k!lu / klu character lookup shows real series, wishlists, star-tier claimed counts, and interactive picker", async () => {
  const db = openKageraDatabase(":memory:");
  const playerA = "707070707070707070";
  const playerB = "808080808080808080";
  const t0 = 1_700_000_000_000;

  // Player A switches to custom prefix "k" so they can literally type "klu"
  await handlePrefixMessage(db, playerA, "k!prefix k", { now: t0 });

  // Both players wishlist Satoru Gojo -> live wishlist count = 2
  await handlePrefixMessage(db, playerA, "kwa satoru gojo", { now: t0 + 100 });
  await handlePrefixMessage(db, playerB, "k!wa satoru gojo", { now: t0 + 200 });

  // Drop & claim real cards using deterministic rolls so Gojo appears across multiple drops/stars
  // randomFn = 0.0 -> picks index 0 (gojo) on slot 0 with 1★ (roll 0.0 -> 1★)
  const drop1 = await handlePrefixMessage(db, playerA, "kd", {
    now: t0 + 300,
    randomFn: () => 0.0,
    allowRemoteAutoFetch: false,
  });
  const claim1 = handleClaimButton(db, playerA, drop1!.buttons![0].customId, t0 + 400);
  assert.equal(claim1.ok, true);
  assert.equal(claim1.claimedCard!.characterId, "gojo");

  // Also test second drop where playerB claims Gojo at 5★ Natural Mint (randomFn sequence)
  let step = 0;
  const seq = [0.0, 0.0, 0.0, 0.1, 0.2, 0.3, 0.99, 0.4, 0.5, 0.6, 0.8, 0.7, 0.8, 0.9, 0.5];
  const drop2 = await handlePrefixMessage(db, playerB, "k!d", {
    now: t0 + 500,
    randomFn: () => seq[step++ % seq.length],
    allowRemoteAutoFetch: false,
  });
  const gojoSlot = drop2!.buttons!.findIndex((b) => b.customId.includes(":0:"));
  assert.equal(gojoSlot, 0);
  const claim2 = handleClaimButton(db, playerB, drop2!.buttons![0].customId, t0 + 600);
  assert.equal(claim2.ok, true);
  assert.equal(claim2.claimedCard!.characterId, "gojo");

  // Unique partial query "klu gojo" resolves immediately with live counts & bundled portrait attachment
  const lookupGojo = await handlePrefixMessage(db, playerA, "klu gojo", { now: t0 + 700 });
  assert.ok(lookupGojo);
  assert.equal(lookupGojo.embed.toJSON().title, "Character Lookup");
  assert.equal(lookupGojo.selectMenu, undefined);
  assert.ok(lookupGojo.attachment);
  const desc = lookupGojo.embed.toJSON().description ?? "";
  assert.match(desc, /Character: \*\*Satoru Gojo\*\*/);
  assert.match(desc, /Series: \*\*Jujutsu Kaisen\*\*/);
  assert.match(desc, /Wishlists: \*\*2\*\*/);
  assert.match(desc, /Total: \*\*2\*\* · Prints: \*\*2\*\*/);
  assert.match(desc, /★★★★★ Mint — \*\*1\*\* \(1 Natural\)/);
  assert.match(desc, /★☆☆☆☆ 1-Star — \*\*1\*\*/);

  // Multi-match query ("klu jujutsu") shows numbered list + select menu picker
  const multi = await handlePrefixMessage(db, playerA, "klu jujutsu", { now: t0 + 800 });
  assert.ok(multi?.selectMenu);
  assert.equal(multi.selectMenu.options.length, 4);

  // Stranger cannot hijack picker; owner picks Toji Fushiguro -> shows exact Toji lookup
  assert.equal(
    handleLookupSelectMenu(db, playerB, multi.selectMenu.customId, "toji").ok,
    false
  );
  const picked = handleLookupSelectMenu(db, playerA, multi.selectMenu.customId, "toji");
  assert.equal(picked.ok, true);
  assert.ok(picked.attachment);
  assert.match(picked.embed?.toJSON().description ?? "", /Character: \*\*Toji Fushiguro\*\*/);
  assert.match(picked.embed?.toJSON().description ?? "", /Wishlists: \*\*0\*\*/);

  db.close();
});

test("kdaily tracks monthly 10 -> 20 -> 30 progress and announces Master, Supreme, and Extra Supreme unlocks", async () => {
  const db = openKageraDatabase(":memory:");
  const player = "666777888999111222";
  const dec1 = Date.UTC(2026, 11, 1, 0, 0, 0);

  await handlePrefixMessage(db, player, "k!prefix k", { now: dec1 - 1000 });

  const day1 = await handlePrefixMessage(db, player, "kdaily", { now: dec1 });
  assert.ok(day1);
  assert.equal(day1.embed.toJSON().title, "Daily Claimed");
  const day1Fields = day1.embed.toJSON().fields ?? [];
  const progressField1 = day1Fields.find((f) => f.name.includes("Monthly Progress"));
  assert.ok(progressField1);
  assert.match(progressField1.value, /\*\*1 \/ 30\*\* days in December 2026/);
  assert.match(progressField1.value, /Next: \*\*Master\*\* \(9d left\)/);

  for (let day = 2; day <= 30; day++) {
    const reply = await handlePrefixMessage(db, player, "kdaily", {
      now: dec1 + (day - 1) * DAILY_COOLDOWN_MS,
    });
    assert.ok(reply);
    const json = reply.embed.toJSON();
    if (day === 10) {
      assert.equal(json.title, "Daily Claimed + Master");
      const unlocked = (json.fields ?? []).find((f) => f.name === "Monthly Prize Unlocked");
      assert.ok(unlocked);
      assert.match(unlocked.value, /\*\*Master\*\* \(10 Days\)/);
    } else if (day === 20) {
      assert.equal(json.title, "Daily Claimed + Supreme");
      const unlocked = (json.fields ?? []).find((f) => f.name === "Monthly Prize Unlocked");
      assert.ok(unlocked);
      assert.match(unlocked.value, /\*\*Supreme\*\* \(20 Days\)/);
    } else if (day === 30) {
      assert.equal(json.title, "Daily Claimed + Extra Supreme");
      const unlocked = (json.fields ?? []).find((f) => f.name === "Monthly Prize Unlocked");
      assert.ok(unlocked);
      assert.match(unlocked.value, /\*\*Extra Supreme\*\* \(30 Days\)/);
    }
  }

  db.close();
});

test("k!ci / kci / /charinfo displays character name, series, drop time/dropper, grab time/grabber, and grab speed", async () => {
  assert.deepEqual(parsePrefixCommand("k!ci"), { command: "charinfo", code: "" });
  assert.deepEqual(parsePrefixCommand("k!ci k7m"), { command: "charinfo", code: "k7m" });
  assert.deepEqual(parsePrefixCommand("K!CHARINFO ab3"), { command: "charinfo", code: "ab3" });
  assert.deepEqual(parsePrefixCommand("k!cardinfo xy9"), { command: "charinfo", code: "xy9" });
  assert.deepEqual(parsePrefixCommand("kci", "k"), { command: "charinfo", code: "" });
  assert.deepEqual(parsePrefixCommand("kci k7m", "k"), { command: "charinfo", code: "k7m" });

  assert.equal(formatGrabDelta(1000, 1000), "Instant");
  assert.equal(formatGrabDelta(1000, 5200), "4.2s");
  assert.equal(formatGrabDelta(1000, 76000), "1m 15s");

  const db = openKageraDatabase(":memory:");
  const dropperId = "101010101010101010";
  const grabberId = "202020202020202020";
  const tDrop = Date.UTC(2026, 11, 8, 12, 0, 0);
  const tGrab = tDrop + 4200;

  // Empty collection returns clean ephemeral guidance
  const emptyReply = handleCharInfoCommand(db, grabberId, "");
  assert.equal(emptyReply.ephemeral, true);
  assert.equal(emptyReply.embed.toJSON().title, "No Cards Yet");

  // Unknown card code returns clean ephemeral not-found error
  const missingReply = handleCharInfoCommand(db, grabberId, "zzz");
  assert.equal(missingReply.ephemeral, true);
  assert.equal(missingReply.embed.toJSON().title, "Card Not Found");

  // Dropper drops at tDrop (deterministic Gojo on slot 0) and Grabber sets custom prefix 'k' and grabs at tGrab
  await handlePrefixMessage(db, grabberId, "k!prefix k", { now: tDrop - 1000 });
  const dropReply = await handlePrefixMessage(db, dropperId, "k!d", {
    now: tDrop,
    randomFn: () => 0.0,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropReply?.buttons?.length === 3);

  const claimRes = handleClaimButton(db, grabberId, dropReply.buttons[0].customId, tGrab);
  assert.equal(claimRes.ok, true);
  const code = claimRes.claimedCard!.code;

  // Verify SQLite provenance fields
  const lookup = getCardByCode(db, code);
  assert.ok(lookup);
  assert.equal(lookup.card.droppedAt, tDrop);
  assert.equal(lookup.grabbedAt, tGrab);
  assert.equal(lookup.droppedBy, dropperId);
  assert.equal(lookup.grabbedBy, grabberId);

  // Run 'kci <code>' via custom prefix 'k'
  const ciByCode = await handlePrefixMessage(db, grabberId, `kci ${code.toUpperCase()}`, {
    now: tGrab + 1000,
  });
  assert.ok(ciByCode);
  assert.equal(ciByCode.embed.toJSON().title, "Character Info");
  assert.ok(ciByCode.attachment);
  const desc = ciByCode.embed.toJSON().description ?? "";
  assert.match(desc, /Character: \*\*Satoru Gojo\*\*/);
  assert.match(desc, /Series: \*\*Jujutsu Kaisen\*\*/);
  assert.match(desc, new RegExp(`Dropped: <t:${Math.floor(tDrop / 1000)}:F> \\(<t:${Math.floor(tDrop / 1000)}:R>\\) · by <@${dropperId}>`));
  assert.match(desc, new RegExp(`Grabbed: <t:${Math.floor(tGrab / 1000)}:F> \\(<t:${Math.floor(tGrab / 1000)}:R>\\) · by <@${grabberId}>`));
  assert.match(desc, /Grab Time: \*\*4\.2s\*\*/);

  // Blank 'kci' defaults to Grabber's most recently grabbed card
  const ciLatest = await handlePrefixMessage(db, grabberId, "kci", { now: tGrab + 2000 });
  assert.ok(ciLatest);
  assert.equal(ciLatest.embed.toJSON().title, "Character Info");
  assert.match(ciLatest.embed.toJSON().description ?? "", new RegExp(`\\[${code}\\]`));

  db.close();
});

test("k!wi / kwi / /workerinfo displays balanced card stats driven by star tier and grab time", async () => {
  assert.deepEqual(parsePrefixCommand("k!wi"), { command: "workerinfo", code: "" });
  assert.deepEqual(parsePrefixCommand("k!wi k7m"), { command: "workerinfo", code: "k7m" });
  assert.deepEqual(parsePrefixCommand("k!stats k7m"), { command: "workerinfo", code: "k7m" });
  assert.deepEqual(parsePrefixCommand("kwi", "k"), { command: "workerinfo", code: "" });
  assert.deepEqual(parsePrefixCommand("kwi k7m", "k"), { command: "workerinfo", code: "k7m" });

  const db = openKageraDatabase(":memory:");
  const player = "303030303030303030";
  const tDrop1 = Date.UTC(2026, 11, 8, 14, 0, 0);

  // Set custom prefix 'k' so 'kwi' works directly
  await handlePrefixMessage(db, player, "k!prefix k", { now: tDrop1 - 1000 });

  // Empty collection returns clean ephemeral guidance
  const emptyWi = handleWorkerInfoCommand(db, player, "");
  assert.equal(emptyWi.ephemeral, true);
  assert.equal(emptyWi.embed.toJSON().title, "No Cards Yet");

  // Drop 5★ Natural Mint (randomFn = 0.99) and grab in 1.1s (Lightning S)
  const mintDrop = await handlePrefixMessage(db, player, "kd", {
    now: tDrop1,
    randomFn: () => 0.99,
    allowRemoteAutoFetch: false,
  });
  const mintClaim = handleClaimButton(db, player, mintDrop!.buttons![0].customId, tDrop1 + 1100);
  assert.equal(mintClaim.ok, true);
  const mintCode = mintClaim.claimedCard!.code;

  const mintWi = await handlePrefixMessage(db, player, "kwi", { now: tDrop1 + 2000 });
  assert.ok(mintWi);
  assert.equal(mintWi.embed.toJSON().title, "Worker Info");
  assert.ok(mintWi.attachment);
  const mintDesc = mintWi.embed.toJSON().description ?? "";
  assert.match(mintDesc, /Rank: \*\*S\+\*\* · Effort: \*\*196\*\*/);
  assert.match(mintDesc, /Toughness — \*\*100\*\* \/ 100 \(`S\+`\) · 5★ Natural Mint/);
  assert.match(mintDesc, /Quickness — \*\*100\*\* \/ 100 \(`S\+`\) · Grab: 1\.1s \(`S` Lightning\)/);

  // Drop 1★ Worn after drop+grab cooldown and grab slowly (20s -> Late D)
  const tDrop2 = tDrop1 + 10 * 60 * 1000;
  const wornDrop = await handlePrefixMessage(db, player, "kd", {
    now: tDrop2,
    randomFn: () => 0.01,
    allowRemoteAutoFetch: false,
  });
  const wornClaim = handleClaimButton(db, player, wornDrop!.buttons![0].customId, tDrop2 + 20_000);
  assert.equal(wornClaim.ok, true);
  const wornCode = wornClaim.claimedCard!.code;

  const wornWi = await handlePrefixMessage(db, player, `kwi ${wornCode}`, { now: tDrop2 + 21_000 });
  assert.ok(wornWi);
  const wornDesc = wornWi.embed.toJSON().description ?? "";
  assert.match(wornDesc, /Rank: \*\*D\*\* · Effort: \*\*27\*\*/);
  assert.match(wornDesc, /Toughness — \*\*24\*\* \/ 100 \(`D`\) · 1★ Worn/);
  assert.match(wornDesc, /Quickness — \*\*32\*\* \/ 100 \(`D`\) · Grab: 20\.0s \(`D` Late\)/);

  // Inspecting earlier Mint card by code still works accurately
  const mintByCode = handleWorkerInfoCommand(db, player, mintCode);
  assert.match(mintByCode.embed.toJSON().description ?? "", /Effort: \*\*196\*\*/);

  db.close();
});

test("kc and /collection omit Star Quality Distribution chart PNG and support star, lock, and tag filters", async () => {
  const db = openKageraDatabase(":memory:");
  const player = "777666555444333222";
  const t0 = 1_700_600_000_000;

  const emptyCol = handleCollectionCommand(db, player, { now: t0 });
  assert.equal(emptyCol.attachment, undefined);

  await handlePrefixMessage(db, player, "k!prefix k", { now: t0 });

  const dropReply = await handlePrefixMessage(db, player, "kd", {
    now: t0,
    randomFn: () => 0.99,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropReply);
  const claimRes = handleClaimButton(db, player, dropReply.buttons![0].customId, t0 + 1_200);
  assert.equal(claimRes.ok, true);

  const colReply = await handlePrefixMessage(db, player, "kc", { now: t0 + 2_000 });
  assert.ok(colReply);
  assert.equal(colReply.attachment, undefined, "expected no star-distribution.png attachment on kc");
  assert.equal(colReply.embed.toJSON().image, undefined);

  // Filter by 5*, unlocked, and untagged
  const fiveStarReply = await handlePrefixMessage(db, player, "kc 5*", { now: t0 + 2_100 });
  assert.ok(fiveStarReply);
  assert.match(fiveStarReply.embed.toJSON().title ?? "", /5★ · 1$/);
  assert.equal(fiveStarReply.attachment, undefined);

  const unlockedReply = await handlePrefixMessage(db, player, "kc unlocked", { now: t0 + 2_200 });
  assert.ok(unlockedReply);
  assert.match(unlockedReply.embed.toJSON().title ?? "", /Unlocked · 1$/);

  const untaggedReply = await handlePrefixMessage(db, player, "kc untagged", { now: t0 + 2_300 });
  assert.ok(untaggedReply);
  assert.match(untaggedReply.embed.toJSON().title ?? "", /Untagged · 1$/);

  db.close();
});

test("k!help, khelp, /help, and help category tabs show Karuta-style commands with user's active prefix", async () => {
  const db = openKageraDatabase(":memory:");
  const player = "888777666555444333";

  // Default k! prefix overview
  const defaultHelp = await handlePrefixMessage(db, player, "k!help");
  assert.ok(defaultHelp);
  const defaultJson = defaultHelp.embed.toJSON();
  assert.equal(defaultJson.title, "KAGERA Commands");
  assert.equal(defaultJson.fields?.length, 5);
  assert.match(defaultJson.fields![0].value, /`k!drop`/);
  assert.match(defaultJson.fields![3].value, /`k!trade`/);
  assert.match(defaultJson.fields![4].value, /`k!rm`/);
  assert.equal(defaultHelp.buttonRows?.length, 2);
  assert.equal(defaultHelp.buttonRows?.[0].length, 3);
  assert.equal(defaultHelp.buttonRows?.[1].length, 3);
  assert.equal(defaultHelp.buttonRows?.[0][0].disabled, true);

  // Switch to custom prefix 'k' and verify kh / khelp adapt dynamically
  await handlePrefixMessage(db, player, "k!prefix k");
  const customHelp = await handlePrefixMessage(db, player, "kh");
  assert.ok(customHelp);
  const customJson = customHelp.embed.toJSON();
  assert.match(customJson.description ?? "", /Active prefix: `k`/);
  assert.match(customJson.fields![0].value, /`kdrop`/);

  // Default k!help rescue still works even with custom prefix set
  const rescueHelp = await handlePrefixMessage(db, player, "k!help rm");
  assert.ok(rescueHelp);
  assert.equal(rescueHelp.embed.toJSON().title, "Command Help — Cooldown Reminders");
  assert.match(rescueHelp.embed.toJSON().description ?? "", /Usage — `krm/);
  assert.match(rescueHelp.embed.toJSON().description ?? "", /`kremind`/);

  // Interactive category tab button switches cleanly (including Social)
  const cardsBtn = defaultHelp.buttonRows![0][1];
  const cardsReply = handleHelpTabButton(db, cardsBtn.customId);
  assert.ok(cardsReply);
  assert.equal(cardsReply.embed.toJSON().title, "KAGERA Commands — Cards, Tags & Burn");
  assert.equal(cardsReply.buttonRows?.[0][1].disabled, true);

  const socialBtn = defaultHelp.buttonRows![1][1];
  const socialReply = handleHelpTabButton(db, socialBtn.customId);
  assert.ok(socialReply);
  assert.equal(socialReply.embed.toJSON().title, "KAGERA Commands — Trading, Market & Ranks");
  assert.equal(socialReply.buttonRows?.[1][1].disabled, true);

  // Direct slash /help command
  const slashHelp = handleHelpCommand(db, player, "economy");
  assert.equal(slashHelp.embed.toJSON().title, "KAGERA Commands — Economy, Shop & Work");

  db.close();
});

test("100-player drop battle: dropper always wins via dropper priority and reminder counts every clicker including late clicks", async () => {
  const db = openKageraDatabase(":memory:");
  const dropperId = "990000000000000001";
  const tDrop = 1_700_800_000_000;

  const dropReply = await handleDropCommand(db, dropperId, {
    now: tDrop,
    randomFn: () => 0.42,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropReply.attachment);
  const spreadDims = readPngDimensions(dropReply.attachment.buffer);
  assert.equal(spreadDims.width, 1392);
  assert.equal(spreadDims.height, 767);

  const slot1Btn = dropReply.buttons![0];
  const parsed = parseClaimCustomId(slot1Btn.customId);
  assert.ok(parsed);

  // 49 stealers click BEFORE the dropper
  for (let i = 1; i <= 49; i += 1) {
    const stealerId = `990000000000001${String(i).padStart(3, "0")}`;
    const res = handleClaimButton(db, stealerId, slot1Btn.customId, tDrop + 100 + i * 10, {
      contestWindowMs: DROP_CONTEST_WINDOW_MS,
    });
    assert.equal(res.ok, true);
    assert.equal(res.status, "contested");
    assert.equal(res.isNewContest, i === 1);
    assert.equal(res.attemptCount, i);
  }

  // Dropper clicks 50th (after 49 other players already clicked!)
  const dropperClick = handleClaimButton(db, dropperId, slot1Btn.customId, tDrop + 900, {
    contestWindowMs: DROP_CONTEST_WINDOW_MS,
  });
  assert.equal(dropperClick.ok, true);
  assert.equal(dropperClick.status, "contested");
  assert.equal(dropperClick.attemptCount, 50);
  assert.match(dropperClick.ephemeralMessage ?? "", /Fighting for #1 .* \(50 fighting\)\./);
  assert.doesNotMatch(dropperClick.ephemeralMessage ?? "", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  assert.equal(dropperClick.updatedButtons?.[0].label, "Claim #1 (50 fighting)");
  assert.equal(dropperClick.updatedButtons?.[0].style, "danger");

  // Duplicate click from the dropper does NOT double-count
  const dropperDup = handleClaimButton(db, dropperId, slot1Btn.customId, tDrop + 950, {
    contestWindowMs: DROP_CONTEST_WINDOW_MS,
  });
  assert.equal(dropperDup.attemptCount, 50);

  // 50 more stealers pile on (total 100 unique players!)
  for (let i = 50; i <= 99; i += 1) {
    const stealerId = `990000000000001${String(i).padStart(3, "0")}`;
    const res = handleClaimButton(db, stealerId, slot1Btn.customId, tDrop + 1000 + i * 10, {
      contestWindowMs: DROP_CONTEST_WINDOW_MS,
    });
    assert.equal(res.ok, true);
    assert.equal(res.status, "contested");
  }

  // Resolve the 2.5s grab fight window
  const resolved = handleResolveDropContest(
    db,
    parsed.dropOwnerId,
    parsed.slotIndex,
    parsed.cardCode,
    tDrop + 100 + DROP_CONTEST_WINDOW_MS + 50
  );
  assert.equal(resolved.resolved, true);
  assert.equal(resolved.winnerUserId, dropperId);
  assert.equal(resolved.wasStolen, false);
  assert.equal(resolved.wonByDropperPriority, true);
  assert.equal(resolved.attemptCount, 100);
  assert.equal(resolved.rivalCount, 99);
  assert.equal(resolved.updatedButtons?.[0].label, "Claimed #1 (100)");
  assert.equal(resolved.updatedButtons?.[0].disabled, true);
  assert.equal(resolved.embed?.toJSON().title, "Card Claimed");
  assert.match(
    resolved.publicAnnouncement ?? "",
    new RegExp(`\\*\\*100 players\\*\\* fought for \\*\\*.+\\*\\* — <@${dropperId}> took \`${parsed.cardCode}\`\\.`)
  );
  assert.doesNotMatch(resolved.publicAnnouncement ?? "", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  assert.equal(resolved.embed?.toJSON().description, resolved.publicAnnouncement);

  // Card is in dropper's vault with dropper's exact click timestamp
  const cardLookup = getCardByCode(db, parsed.cardCode);
  assert.ok(cardLookup);
  assert.equal(cardLookup.ownerId, dropperId);
  assert.equal(cardLookup.grabbedAt, tDrop + 900);

  // Late player #101 clicks after resolution -> still logged and reminded with updated count (101)
  const lateClick = handleClaimButton(
    db,
    "990000000000009101",
    slot1Btn.customId,
    tDrop + 4000,
    { contestWindowMs: DROP_CONTEST_WINDOW_MS }
  );
  assert.equal(lateClick.ok, false);
  assert.equal(lateClick.status, "already_claimed");
  assert.equal(lateClick.attemptCount, 101);
  assert.match(lateClick.ephemeralMessage ?? "", /already claimed.*\(101 players\)/i);
  assert.doesNotMatch(lateClick.ephemeralMessage ?? "", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  assert.equal(lateClick.updatedButtons?.[0].label, "Claimed #1 (101)");

  db.close();
});

test("multiplayer steal battle: fastest stealer wins when dropper does not click, and grab cooldown prevents double-wins across slots", async () => {
  const db = openKageraDatabase(":memory:");
  const dropperId = "991000000000000001";
  const tDrop = 1_700_810_000_000;

  const dropReply = await handleDropCommand(db, dropperId, {
    now: tDrop,
    randomFn: () => 0.55,
    allowRemoteAutoFetch: false,
  });
  const slot1 = parseClaimCustomId(dropReply.buttons![0].customId)!;
  const slot2 = parseClaimCustomId(dropReply.buttons![1].customId)!;

  // 15 non-dropper players try to steal slot #2; stealer #1 clicks first at tDrop + 250
  const fastestStealer = "991000000000001001";
  const secondStealer = "991000000000001002";
  for (let i = 1; i <= 15; i += 1) {
    const uid = `991000000000001${String(i).padStart(3, "0")}`;
    const res = handleClaimButton(
      db,
      uid,
      dropReply.buttons![1].customId,
      tDrop + 200 + i * 50,
      { contestWindowMs: DROP_CONTEST_WINDOW_MS }
    );
    assert.equal(res.ok, true);
    assert.equal(res.status, "contested");
  }

  // fastestStealer and secondStealer ALSO click slot #1 during the same window
  handleClaimButton(db, fastestStealer, dropReply.buttons![0].customId, tDrop + 300, {
    contestWindowMs: DROP_CONTEST_WINDOW_MS,
  });
  handleClaimButton(db, secondStealer, dropReply.buttons![0].customId, tDrop + 400, {
    contestWindowMs: DROP_CONTEST_WINDOW_MS,
  });

  // Resolve slot #2 first -> fastestStealer wins it!
  const res2 = handleResolveDropContest(
    db,
    slot2.dropOwnerId,
    slot2.slotIndex,
    slot2.cardCode,
    tDrop + 250 + DROP_CONTEST_WINDOW_MS
  );
  assert.equal(res2.resolved, true);
  assert.equal(res2.winnerUserId, fastestStealer);
  assert.equal(res2.wasStolen, true);
  assert.equal(res2.wonByDropperPriority, false);
  assert.equal(res2.attemptCount, 15);
  assert.equal(res2.rivalCount, 14);
  assert.equal(res2.embed?.toJSON().title, "Card Claimed");
  assert.match(
    res2.publicAnnouncement ?? "",
    new RegExp(`\\*\\*15 players\\*\\* fought for \\*\\*.+\\*\\* — <@${fastestStealer}> took \`${slot2.cardCode}\`\\.`)
  );
  assert.doesNotMatch(res2.publicAnnouncement ?? "", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  assert.equal(res2.updatedButtons?.[1].label, "Claimed #2 (15)");

  // Exact reaction timestamp preserved for Grab Speed stats
  const stolenCard = getCardByCode(db, slot2.cardCode);
  assert.equal(stolenCard?.ownerId, fastestStealer);
  assert.equal(stolenCard?.grabbedAt, tDrop + 250);

  // Now resolve slot #1 -> fastestStealer is on grab cooldown, so secondStealer wins cleanly!
  const res1 = handleResolveDropContest(
    db,
    slot1.dropOwnerId,
    slot1.slotIndex,
    slot1.cardCode,
    tDrop + 300 + DROP_CONTEST_WINDOW_MS
  );
  assert.equal(res1.resolved, true);
  assert.equal(res1.winnerUserId, secondStealer);
  assert.equal(res1.attemptCount, 2);
  assert.equal(res1.updatedButtons?.[0].label, "Claimed #1 (2)");

  db.close();
});

test("k!frame / kframe previews any frame (with typo tolerance) without consuming, and k!useframe / k!uf applies or cancels via confirmation buttons", async () => {
  assert.deepEqual(parsePrefixCommand("k!uf qrv5 bracket"), {
    command: "useframe",
    code: "qrv5",
    query: "bracket",
  });
  assert.deepEqual(parsePrefixCommand("k!useframe qrv5 corner bracket"), {
    command: "useframe",
    code: "qrv5",
    query: "corner bracket",
  });
  assert.deepEqual(parsePrefixCommand("kuf qrv5 bracket", "k"), {
    command: "useframe",
    code: "qrv5",
    query: "bracket",
  });
  assert.equal(matchFrameOption("corner bracker collector slab")?.id, "arcade_cabinet");

  const db = openKageraDatabase(":memory:");
  const player = "992000000000000001";
  const otherPlayer = "992000000000000002";
  const t0 = 1_700_820_000_000;

  await handlePrefixMessage(db, player, "k!prefix k", { now: t0 });

  // Drop and claim 1 card
  const dropReply = await handlePrefixMessage(db, player, "kd", {
    now: t0,
    randomFn: () => 0.35,
    allowRemoteAutoFetch: false,
  });
  const claim = handleClaimButton(db, player, dropReply!.buttons![0].customId, t0 + 500);
  assert.equal(claim.ok, true);
  const code = claim.claimedCard!.code;

function readGifInfo(buf: Buffer): { header: string; width: number; height: number; frameCount: number } {
  const header = buf.subarray(0, 6).toString("ascii");
  assert.equal(header, "GIF89a", "attachment must start with GIF89a header");
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  let frameCount = 0;
  for (let i = 0; i < buf.length - 3; i += 1) {
    // Graphic Control Extension introducer (0x21, 0xF9, 0x04) marks each animated GIF frame
    if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 0x04) {
      frameCount += 1;
    }
  }
  return { header, width, height, frameCount };
}

  // 1. kframe previews an unowned frame with a 1-letter typo ("corner bracker collector slab")
  const previewUnowned = await handlePrefixMessage(
    db,
    player,
    `kframe ${code} corner bracker collector slab`,
    { now: t0 + 1000, allowRemoteAutoFetch: false }
  );
  assert.ok(previewUnowned);
  assert.equal(previewUnowned.embed.toJSON().title, "Frame Preview — Corner Bracket Collector Slab");
  assert.ok(previewUnowned.attachment);
  assert.match(previewUnowned.attachment.filename, /\.gif$/);
  const previewGif = readGifInfo(previewUnowned.attachment.buffer);
  assert.equal(previewGif.width, FRAME_GIF_W);
  assert.equal(previewGif.height, FRAME_GIF_H);
  assert.ok(previewGif.frameCount >= 12, `expected animated preview GIF with >=12 frames, got ${previewGif.frameCount}`);
  assert.equal(previewUnowned.buttons, undefined, "preview should not attach apply buttons");
  assert.match(previewUnowned.embed.toJSON().description ?? "", /Not owned/);
  assert.equal(getCardByCode(db, code)?.card.frameInstanceId, null);

  // Give player Gold + Ink (for Swap Orb) + Gems (for Gems-only Collector Frame)
  db.prepare(
    `INSERT INTO user_inventory (user_id, item_slug, quantity) VALUES (?, 'gold', 5000), (?, 'ink_essence', 500), (?, 'gems', 300)`
  ).run(player, player, player);
  purchaseShopItemTx(db, player, "craft_frame_arcade_cabinet", t0 + 1500);
  purchaseShopItemTx(db, player, "buy_swap_orb", t0 + 1600);

  // 2. kframe now reports that the player owns 1 unequipped copy and still does NOT equip it
  const previewOwned = await handlePrefixMessage(db, player, `kframe ${code} bracket`, {
    now: t0 + 2000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(previewOwned);
  assert.match(previewOwned.embed.toJSON().description ?? "", /Owned \(1\)/);
  assert.match(previewOwned.embed.toJSON().description ?? "", new RegExp(`kuf ${code} bracket`));
  assert.equal(getCardByCode(db, code)?.card.frameInstanceId, null);

  // 3. kuf shows Apply Frame / Cancel confirmation buttons with an animated preview GIF
  const confirmPrompt = await handlePrefixMessage(db, player, `kuf ${code} corner bracker`, {
    now: t0 + 2500,
    allowRemoteAutoFetch: false,
  });
  assert.ok(confirmPrompt);
  assert.equal(confirmPrompt.embed.toJSON().title, "Confirm Apply Frame");
  assert.ok(confirmPrompt.attachment);
  assert.match(confirmPrompt.attachment.filename, /\.gif$/);
  assert.ok(readGifInfo(confirmPrompt.attachment.buffer).frameCount >= 12);
  assert.equal(confirmPrompt.buttons?.length, 2);
  assert.equal(confirmPrompt.buttons?.[0].label, "Apply Frame");
  assert.equal(confirmPrompt.buttons?.[1].label, "Cancel");
  assert.equal(getCardByCode(db, code)?.card.frameInstanceId, null);

  // Another player cannot click the confirmation buttons
  const hijack = await handleUseFrameButton(db, otherPlayer, confirmPrompt.buttons![0].customId, {
    now: t0 + 2600,
    allowRemoteAutoFetch: false,
  });
  assert.equal(hijack.ok, false);
  assert.equal(getCardByCode(db, code)?.card.frameInstanceId, null);

  // Clicking Cancel aborts cleanly without binding the frame
  const cancelled = await handleUseFrameButton(db, player, confirmPrompt.buttons![1].customId, {
    now: t0 + 2700,
    allowRemoteAutoFetch: false,
  });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.reply?.embed.toJSON().title, "Frame Action Cancelled");
  assert.equal(getCardByCode(db, code)?.card.frameInstanceId, null);

  // Clicking Apply Frame equips the frame onto the card and returns an animated celebratory apply GIF
  const applied = await handleUseFrameButton(db, player, confirmPrompt.buttons![0].customId, {
    now: t0 + 2800,
    allowRemoteAutoFetch: false,
  });
  assert.equal(applied.ok, true);
  assert.equal(applied.reply?.embed.toJSON().title, "Frame Applied");
  assert.ok(applied.reply?.attachment);
  assert.match(applied.reply.attachment.filename, /\.gif$/);
  const appliedGif = readGifInfo(applied.reply.attachment.buffer);
  assert.equal(appliedGif.width, FRAME_GIF_W);
  assert.equal(appliedGif.height, FRAME_GIF_H);
  assert.ok(appliedGif.frameCount >= 16, `expected celebratory apply GIF with >=16 frames, got ${appliedGif.frameCount}`);
  const afterApply = getCardByCode(db, code);
  assert.ok(afterApply?.card.frameInstanceId);
  assert.equal(afterApply?.card.cosmetics.frame, "arcade_cabinet");

  // 4. k!uf <code> remove asks for Remove Frame / Cancel confirmation and unbinds with 1 Swap Orb
  const removePrompt = await handlePrefixMessage(db, player, `kuf ${code} remove`, {
    now: t0 + 3000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(removePrompt);
  assert.equal(removePrompt.embed.toJSON().title, "Confirm Remove Frame");
  assert.equal(removePrompt.buttons?.[0].label, "Remove Frame");
  const removed = await handleUseFrameButton(db, player, removePrompt.buttons![0].customId, {
    now: t0 + 3100,
    allowRemoteAutoFetch: false,
  });
  assert.equal(removed.ok, true);
  assert.equal(removed.reply?.embed.toJSON().title, "Frame Removed");
  assert.ok(removed.reply?.attachment);
  assert.match(removed.reply.attachment.filename, /\.gif$/);
  assert.ok(readGifInfo(removed.reply.attachment.buffer).frameCount >= 12);
  assert.equal(getCardByCode(db, code)?.card.frameInstanceId, null);
  assert.equal(getFullState(db, player, t0 + 3200).inventory.swap_orb, 0);

  db.close();
});

test("k!event / k!dec2026 claims the December 2026 limited card (600x840 PNG) with no stars and no print number", async () => {
  const db = openKageraDatabase(":memory:");
  const player = "999888777666555123";
  const inDec2026 = Date.UTC(2026, 11, 10, 18, 0, 0);
  const inJan2027 = Date.UTC(2027, 0, 2, 0, 0, 0);

  assert.deepEqual(parsePrefixCommand("k!event"), { command: "event" });
  assert.deepEqual(parsePrefixCommand("k!limited"), { command: "event" });
  assert.deepEqual(parsePrefixCommand("k!dec2026"), { command: "event" });
  assert.deepEqual(parsePrefixCommand("K!DEC2026"), { command: "event" });
  assert.ok(SLASH_COMMANDS.some((cmd) => cmd.name === "event"));

  // Claim during December 2026 returns full 600x840 card PNG and December 2026 embed without stars or print number
  const claimed = await handlePrefixMessage(db, player, "k!dec2026", {
    now: inDec2026,
    allowRemoteAutoFetch: false,
  });
  assert.ok(claimed);
  assert.notEqual(claimed.ephemeral, true);
  assert.ok(claimed.attachment);
  const dims = readPngDimensions(claimed.attachment.buffer);
  assert.equal(dims.width, CARD_W);
  assert.equal(dims.height, CARD_H);

  const claimJson = claimed.embed.toJSON();
  const claimText = `${claimJson.title ?? ""} ${claimJson.description ?? ""} ${(claimJson.fields ?? []).map((f) => `${f.name} ${f.value}`).join(" ")}`;
  assert.match(claimText, /December 2026/i);
  assert.doesNotMatch(claimText, /[★☆]/);
  assert.doesNotMatch(claimText, /#\d+/);

  const state = getFullState(db, player, inDec2026);
  assert.equal(state.cards.length, 1);
  assert.equal(state.cards[0].characterId, KAGERA_DEC_2026_ID);
  const cardCode = state.cards[0].code;

  // Duplicate claim is rejected cleanly
  const dup = await handlePrefixMessage(db, player, "k!event", {
    now: inDec2026 + 5000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dup);
  assert.equal(dup.ephemeral, true);
  assert.match(dup.embed.toJSON().description ?? "", /already claimed/i);

  // k!view <code> renders 600x840 PNG and shows December 2026 with zero stars and zero print number
  const viewed = await handlePrefixMessage(db, player, `k!view ${cardCode}`, {
    now: inDec2026 + 10_000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(viewed?.attachment);
  const viewDims = readPngDimensions(viewed.attachment.buffer);
  assert.equal(viewDims.width, CARD_W);
  assert.equal(viewDims.height, CARD_H);
  const viewJson = viewed.embed.toJSON();
  const viewText = `${viewJson.title ?? ""} ${viewJson.description ?? ""} ${(viewJson.fields ?? []).map((f) => `${f.name} ${f.value}`).join(" ")}`;
  assert.match(viewText, /December 2026/i);
  assert.doesNotMatch(viewText, /[★☆]/);
  assert.doesNotMatch(viewText, /#\d+/);

  // k!c lists the limited card with December 2026 and no stars or print number
  const col = await handlePrefixMessage(db, player, "k!c", { now: inDec2026 + 15_000 });
  assert.ok(col);
  const colDesc = col.embed.toJSON().description ?? "";
  assert.match(colDesc, new RegExp(`\\[${cardCode}\\]`));
  assert.match(colDesc, /December 2026/);
  assert.doesNotMatch(colDesc, /[★☆]/);
  assert.doesNotMatch(colDesc, /#\d+/);

  // Different player trying after December 2026 ends gets a clean expired notice
  const expired = await handlePrefixMessage(db, "777666555444333222", "k!event", {
    now: inJan2027,
    allowRemoteAutoFetch: false,
  });
  assert.ok(expired);
  assert.equal(expired.ephemeral, true);
  assert.match(expired.embed.toJSON().description ?? "", /December 2026/i);

  db.close();
});

test("kbuy drop [amount] and kbuy grab [amount] spend 1 Ticket each and auto-bypass Discord drop/grab cooldowns and fights", async () => {
  const db = openKageraDatabase(":memory:");
  const player = "998877665544332211";
  const rival = "112233445566778899";
  const t0 = 1_700_900_000_000;

  // Set custom prefix 'k' so kbuy drop / kbuy grab work directly
  await handlePrefixMessage(db, player, "k!prefix k", { now: t0 });

  // Give player 7 Tickets (e.g. from voting / gem store)
  db.prepare(`INSERT INTO user_inventory (user_id, item_slug, quantity) VALUES (?, 'tickets', 7)`).run(
    player
  );

  // 1. kbuy drop (default 1 = 1 Ticket)
  const buyDrop1 = await handlePrefixMessage(db, player, "kbuy drop", { now: t0 + 100 });
  assert.ok(buyDrop1);
  assert.equal(buyDrop1.embed.toJSON().title, "Purchase Complete");
  assert.match(buyDrop1.embed.toJSON().description ?? "", /Bought \*\*Extra Drop\*\* for `1 Tickets`/);
  assert.doesNotMatch(buyDrop1.embed.toJSON().description ?? "", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  assert.equal(getFullState(db, player, t0 + 100).inventory.extra_drop, 1);
  assert.equal(getFullState(db, player, t0 + 100).inventory.tickets, 6);

  // 2. kbuy drop 2 (2 Tickets -> +2 Extra Drops, total 3)
  const buyDrop2 = await handlePrefixMessage(db, player, "kbuy drop 2", { now: t0 + 200 });
  assert.ok(buyDrop2);
  assert.equal(buyDrop2.embed.toJSON().title, "Purchase Complete");
  assert.match(buyDrop2.embed.toJSON().description ?? "", /Bought \*\*2× Extra Drop\*\* for `2 Tickets`/);
  assert.equal(getFullState(db, player, t0 + 200).inventory.extra_drop, 3);
  assert.equal(getFullState(db, player, t0 + 200).inventory.tickets, 4);

  // 3. kbuy grab (1 Ticket -> +1 Extra Grab) & kbuy grab 2 (2 Tickets -> +2 Extra Grabs, total 3)
  const buyGrab1 = await handlePrefixMessage(db, player, "kbuy grab", { now: t0 + 300 });
  assert.ok(buyGrab1);
  assert.equal(buyGrab1.embed.toJSON().title, "Purchase Complete");
  const buyGrab2 = await handlePrefixMessage(db, player, "kbuy grab 2", { now: t0 + 400 });
  assert.ok(buyGrab2);
  assert.match(buyGrab2.embed.toJSON().description ?? "", /Bought \*\*2× Extra Grab\*\* for `2 Tickets`/);
  assert.equal(getFullState(db, player, t0 + 400).inventory.extra_grab, 3);
  assert.equal(getFullState(db, player, t0 + 400).inventory.tickets, 1);

  // Invalid amount and insufficient tickets both fail cleanly
  const badAmt = await handlePrefixMessage(db, player, "kbuy drop 0", { now: t0 + 450 });
  assert.equal(badAmt?.ephemeral, true);
  assert.equal(badAmt?.embed.toJSON().title, "Invalid Amount");

  const tooMany = await handlePrefixMessage(db, player, "kbuy grab 5", { now: t0 + 460 });
  assert.equal(tooMany?.ephemeral, true);
  assert.equal(tooMany?.embed.toJSON().title, "Cannot Purchase Item");

  // kcd shows Extra Grabs & Extra Drops cleanly without icons
  const cd = await handlePrefixMessage(db, player, "kcd", { now: t0 + 500 });
  assert.ok(cd);
  const cdDesc = cd.embed.toJSON().description ?? "";
  assert.match(cdDesc, /\*\*3\*\* Extra Grabs/);
  assert.match(cdDesc, /\*\*3\*\* Extra Drops/);
  assert.doesNotMatch(cdDesc, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);

  // kinv items lists Extra Drop and Extra Grab
  const itemsTab = await handlePrefixMessage(db, player, "kinv items", { now: t0 + 550 });
  assert.ok(itemsTab);
  assert.match(itemsTab.embed.toJSON().description ?? "", /\*\*Extra Drop\*\* — `3`/);
  assert.match(itemsTab.embed.toJSON().description ?? "", /\*\*Extra Grab\*\* — `3`/);

  // Run normal drop -> then immediate second drop uses 1 Extra Drop automatically
  const drop1 = await handlePrefixMessage(db, player, "kd", {
    now: t0 + 1_000,
    randomFn: () => 0.15,
    allowRemoteAutoFetch: false,
  });
  assert.ok(drop1?.buttons?.length === 3);
  assert.equal(getFullState(db, player, t0 + 1_000).inventory.extra_drop, 3);

  const drop2 = await handlePrefixMessage(db, player, "kd", {
    now: t0 + 5_000,
    randomFn: () => 0.45,
    allowRemoteAutoFetch: false,
  });
  assert.ok(drop2?.buttons?.length === 3);
  assert.match(drop2.embed.toJSON().description ?? "", /\(Extra Drop\)/);
  assert.equal(getFullState(db, player, t0 + 5_000).inventory.extra_drop, 2);

  // Claim slot #1 normally (puts Grab on 3m cooldown) -> claim slot #2 1s later via Extra Grab!
  const claim1 = handleClaimButton(db, player, drop2.buttons[0].customId, t0 + 6_000);
  assert.equal(claim1.ok, true);
  assert.equal(getFullState(db, player, t0 + 6_000).inventory.extra_grab, 3);

  const claim2 = handleClaimButton(db, player, drop2.buttons[1].customId, t0 + 7_000);
  assert.equal(claim2.ok, true);
  assert.equal(getFullState(db, player, t0 + 7_000).inventory.extra_grab, 2);

  // Multi-player contest on slot #3 while player is STILL on grab cooldown:
  // player can enter the fight and win via Dropper Priority using 1 Extra Grab!
  const slot3Parsed = parseClaimCustomId(drop2.buttons[2].customId)!;
  const rivalClick = handleClaimButton(db, rival, drop2.buttons[2].customId, t0 + 8_000, {
    contestWindowMs: DROP_CONTEST_WINDOW_MS,
  });
  assert.equal(rivalClick.ok, true);
  assert.equal(rivalClick.status, "contested");

  const playerFightClick = handleClaimButton(db, player, drop2.buttons[2].customId, t0 + 8_200, {
    contestWindowMs: DROP_CONTEST_WINDOW_MS,
  });
  assert.equal(playerFightClick.ok, true);
  assert.equal(playerFightClick.status, "contested");
  // Extra grab NOT consumed until contest resolves
  assert.equal(getFullState(db, player, t0 + 8_200).inventory.extra_grab, 2);

  const resolved = handleResolveDropContest(
    db,
    slot3Parsed.dropOwnerId,
    slot3Parsed.slotIndex,
    slot3Parsed.cardCode,
    t0 + 8_000 + DROP_CONTEST_WINDOW_MS + 50
  );
  assert.equal(resolved.resolved, true);
  assert.equal(resolved.winnerUserId, player);
  assert.equal(getFullState(db, player, t0 + 11_000).inventory.extra_grab, 1);

  db.close();
});











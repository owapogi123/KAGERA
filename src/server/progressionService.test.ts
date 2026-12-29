import assert from "node:assert/strict";
import test from "node:test";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderSingleCardPng } from "../render";
import { EVENT_BANNERS, PITY_HARD_GUARANTEE } from "../web/data/banners";
import { CHARACTERS } from "../web/data/characters";
import { FRAMES } from "../web/data/cosmetics";
import { ALBUM_PNG_H, ALBUM_PNG_W } from "./albumRenderer";
import { openKageraDatabase } from "./db";
import { signSessionToken, verifySessionToken } from "./discordAuth";
import {
  handleAlbumAutoFillButton,
  handleClaimButton,
  handleCollectionNavButton,
  handleDailyHubButton,
  handleDropCommand,
  handleFrameDismantleButton,
  handleJobBoardAutoFillButton,
  handleMysticDyeButton,
  handlePrefixMessage,
  matchFrameOption,
} from "./discordHandlers";
import {
  handleAlbumCommand,
  handleBannerCommand,
  handleQuestClaimButton,
  handleQuestsCommand,
} from "./discordProgressionHandlers";
import {
  addItemQty,
  addWishlistTx,
  applyWorkshopActionTx,
  ensureUserExists,
  getFullState,
  performSinglePullTx,
  performThreeCardDropTx,
  purchaseGemPackTx,
  purchaseShopItemTx,
} from "./economyService";
import { SHOP_CATALOG_MAP } from "../web/engine/economy";
import { isCardGlowAuraId } from "../web/engine/cardGlows";
import {
  getAllDynamicRelicOdds,
  getLimitedFrameSupplyStatus,
  getUserBannerAndPity,
  getUserQuestsState,
  getWishlistersForCharacters,
  invokeFrameRelicTx,
  setUserActiveBannerTx,
} from "./progressionService";
import {
  RELIC_REVEAL_GIF_H,
  RELIC_REVEAL_GIF_W,
  RELIC_SHOP_GIF_H,
  RELIC_SHOP_GIF_W,
  renderFrameRelicsShopShowcaseGif,
  renderRelicInvocationRevealGif,
} from "./frameGachaRenderer";
import {
  FRAME_RELICS_MAP,
  computeDynamicRelicOdds,
} from "../web/engine/frameGacha";
import { handleShopCommand } from "./discordSocialHandlers";
import { loadSafeNodeImage } from "./serverArtResolver";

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

test("active bespoke character signature frames (Toji Mythic & Yuta Legendary) are registered, matchable by character keyword, and render cleanly", async () => {
  const sigFrames = FRAMES.filter((f) => f.isSignature);
  assert.equal(sigFrames.length, 2);

  assert.equal(matchFrameOption("yuta")?.id, "sig_yuta");
  assert.equal(matchFrameOption("toji")?.id, "sig_toji");

  const db = openKageraDatabase(":memory:");
  const uid = "900111222333444555";
  purchaseGemPackTx(db, uid, "gem_pack_collector", 1000, {
    provider: "admin_grant",
    receiptId: "test_receipt_sig_1",
  });
  // Direct frame buy is blocked; signature frames must come through Sumi-e Frame Relics
  assert.throws(() => purchaseShopItemTx(db, uid, "craft_frame_sig_toji", 1100));
  const invokedSig = invokeFrameRelicTx(db, uid, "relic_mythic", { now: 1100, randomFn: () => 0.99 });
  assert.ok(invokedSig.createdInstanceId);
  db.close();

  const tojiArt = await loadSafeNodeImage("/portraits/toji.jpg");
  assert.ok(tojiArt);
  const png = await renderSingleCardPng({
    card: {
      code: "tj1",
      characterId: "toji",
      printNumber: 1,
      stars: 5,
      isNaturalMint: true,
      droppedAt: 1_700_000_000_000,
      frameInstanceId: "frm_sig_toji",
      auraInstanceId: null,
      cosmetics: {
        frame: "sig_toji",
        morph: "default_silver",
        aura: "none",
        artFinish: "painterly_matte",
      },
    },
    wishlistCount: 99,
    isWishlisted: true,
    artwork: tojiArt,
  });
  const dims = readPngDims(png);
  assert.equal(dims.width, CARD_W);
  assert.equal(dims.height, CARD_H);
  assert.ok(png.byteLength > 50_000);
});

test("expanded 1,000+ character roster supports live Wishlist Drop Pings on /drop", async () => {
  assert.ok(CHARACTERS.length >= 1000, `Expected 1,000+ roster, got ${CHARACTERS.length}`);
  const db = openKageraDatabase(":memory:");
  const dropperId = "100200300400500600";
  const wisherId = "200300400500600700";
  const t0 = 1_700_000_000_000;

  // Put every character on wisherId's wishlist? Just wishlist the first 5 characters and use deterministic random
  for (const ch of CHARACTERS.slice(0, 12)) {
    addWishlistTx(db, wisherId, ch.id, t0);
  }

  const dropReply = await handleDropCommand(db, dropperId, {
    now: t0 + 100,
    randomFn: () => 0.01,
    allowRemoteAutoFetch: false,
  });
  assert.ok(dropReply.content, "Expected Wishlist Alert content when wishlisted character drops");
  assert.match(dropReply.content, new RegExp(`<@${wisherId}>`));

  const map = getWishlistersForCharacters(db, [CHARACTERS[0].id]);
  assert.deepEqual(map.get(CHARACTERS[0].id), [wisherId]);

  db.close();
});

test("event banners boost featured drops and 5-star hard pity guarantees a 5★ Natural Mint on drop 20", () => {
  const db = openKageraDatabase(":memory:");
  const uid = "300400500600700800";
  const t0 = 1_700_000_000_000;

  assert.ok(EVENT_BANNERS.length >= 5);
  const switched = setUserActiveBannerTx(db, uid, "cursed_shibuya", t0);
  assert.equal(switched.banner.id, "cursed_shibuya");

  const bannerReply = handleBannerCommand(db, uid, "cursed_shibuya", t0);
  assert.match(bannerReply.embed.toJSON().description ?? "", /0\/20/);

  // Simulate 19 non-5-star drops (randomFn = 0.05 -> 1★ every time, never 5★)
  for (let i = 0; i < PITY_HARD_GUARANTEE - 1; i++) {
    const res = performThreeCardDropTx(db, uid, {
      now: t0 + (i + 1) * 1_000_000,
      randomFn: () => 0.05,
    });
    assert.ok(res.drop.every((s) => s.card.stars < 5));
  }
  assert.equal(getUserBannerAndPity(db, uid).pityDropsSince5Star, PITY_HARD_GUARANTEE - 1);

  // Drop #20 MUST guarantee a 5★ Natural Mint even with low roll, and reset pity to 0
  const pityDrop = performThreeCardDropTx(db, uid, {
    now: t0 + PITY_HARD_GUARANTEE * 1_000_000,
    randomFn: () => 0.05,
  });
  assert.ok(
    pityDrop.drop.some((s) => s.card.stars === 5 && s.card.isNaturalMint),
    "Expected hard pity to guarantee a 5★ Natural Mint on drop 20"
  );
  assert.equal(getUserBannerAndPity(db, uid).pityDropsSince5Star, 0);

  db.close();
});

test("/quests tracks automatic drop progress and Claim button awards real rewards once", async () => {
  const db = openKageraDatabase(":memory:");
  const uid = "400500600700800900";
  const t0 = 1_700_000_000_000;

  for (let i = 0; i < 3; i++) {
    performThreeCardDropTx(db, uid, {
      now: t0 + i * 1_000_000,
      randomFn: () => 0.2,
    });
  }

  const questsState = getUserQuestsState(db, uid, t0 + 2_100_000);
  const dailyDrop = questsState.find((q) => q.quest.id === "daily_drop_3")!;
  assert.equal(dailyDrop.progress, 3);
  assert.equal(dailyDrop.completed, true);
  assert.equal(dailyDrop.claimed, false);

  const cmdReply = handleQuestsCommand(db, uid, t0 + 2_100_000);
  assert.equal(cmdReply.buttons?.[0].disabled, false);

  const goldBefore = getFullState(db, uid, t0 + 2_100_000).inventory.gold;
  const claimed = handleQuestClaimButton(db, uid, cmdReply.buttons![0].customId, t0 + 2_100_500);
  assert.equal(claimed.ok, true);
  assert.equal(getFullState(db, uid, t0 + 2_100_500).inventory.gold, goldBefore + 180);

  // Second click rejects cleanly
  const dup = handleQuestClaimButton(db, uid, cmdReply.buttons![0].customId, t0 + 2_101_000);
  assert.equal(dup.ok, false);

  db.close();
});

test("/album auto-fills owned cards and renders exact 1400x1840 3x3 showcase binder PNG", async () => {
  const db = openKageraDatabase(":memory:");
  const uid = "500600700800900100";
  const t0 = 1_700_000_000_000;

  const drop = await handleDropCommand(db, uid, {
    now: t0,
    randomFn: () => 0.01,
    allowRemoteAutoFetch: false,
  });
  const claim = handleClaimButton(db, uid, drop.buttons![0].customId, t0 + 100);
  assert.equal(claim.ok, true);

  const albumReply = await handleAlbumCommand(db, uid, {
    action: "auto",
    ownerDisplayName: "Toji",
    allowRemoteAutoFetch: false,
    now: t0 + 200,
  });
  assert.ok(albumReply.attachment);
  const dims = readPngDims(albumReply.attachment.buffer);
  assert.equal(dims.width, ALBUM_PNG_W);
  assert.equal(dims.height, ALBUM_PNG_H);
  assert.ok(albumReply.attachment.buffer.byteLength > 40_000);

  db.close();
});

test("Discord OAuth session token signs, verifies, and rejects tampered or expired tokens", () => {
  const now = 1_700_000_000_000;
  const token = signSessionToken(
    {
      id: "1579637688133230674",
      username: "kagera_collector",
      displayName: "Kagera Collector",
      avatarUrl: null,
    },
    now
  );
  const verified = verifySessionToken(token, now + 1000);
  assert.ok(verified);
  assert.equal(verified.id, "1579637688133230674");
  assert.equal(verified.username, "kagera_collector");

  // Tampered payload rejected
  assert.equal(verifySessionToken(token + "x", now + 1000), null);
  // Expired rejected (8 days later)
  assert.equal(verifySessionToken(token, now + 8 * 86_400_000), null);
});

test("dynamic scarcity Frame Relics tighten Crown Mythic odds with circulation & streak, roll real frames, and render looping GIFs", async () => {
  const db = openKageraDatabase(":memory:");
  const uid = "600700800900100200";
  const t0 = 1_700_000_000_000;

  // Dynamic odds tighten when global circulation increases and after a recent Crown pull
  const freshOdds = computeDynamicRelicOdds(FRAME_RELICS_MAP.relic_mythic, {
    globalCirculation: {},
    playerOwnedCounts: {},
    justHitCrownMythic: false,
    dryPremiumRolls: 0,
  });
  const scarceOdds = computeDynamicRelicOdds(FRAME_RELICS_MAP.relic_mythic, {
    globalCirculation: {
      sig_toji: 15,
      myth_obsidian_lotus: 15,
      myth_opera_dragon: 15,
      myth_sumie_brush: 15,
      myth_yinyang_siren: 15,
    },
    playerOwnedCounts: { sig_toji: 1 },
    justHitCrownMythic: true,
    dryPremiumRolls: 0,
  });
  assert.ok(
    scarceOdds.bandChancePct.crown_mythic < freshOdds.bandChancePct.crown_mythic,
    "Expected dynamic Crown Mythic odds to tighten under high circulation & post-jackpot cooldown"
  );

  // kshop Frames tab renders Celestial Relics + 3 button rows (2x3 shop tabs + 3 Invoke buttons)
  const shopReply = handleShopCommand(db, uid, "frames", t0);
  assert.equal(shopReply.buttonRows?.length, 3);
  assert.equal(shopReply.buttonRows?.[2].length, 3);
  assert.match(shopReply.embed.toJSON().description ?? "", /\*\*Common\*\*/);
  assert.match(shopReply.embed.toJSON().description ?? "", /\*\*Legendary\*\*/);
  assert.match(shopReply.embed.toJSON().description ?? "", /\*\*Mythic\*\*/);

  // Invoking Mythic Relic deducts 290 Gems, mints real cosmetic_instances frame, and logs roll
  purchaseGemPackTx(db, uid, "gem_pack_collector", t0 + 100, {
    provider: "admin_grant",
    receiptId: "test_receipt_relic_1",
  });
  const invoked = invokeFrameRelicTx(db, uid, "relic_mythic", {
    now: t0 + 200,
    randomFn: () => 0.99,
  });
  assert.ok(invoked.createdInstanceId.startsWith("frm_"));
  assert.equal(invoked.state.inventory.gems, 300 - 290);
  assert.equal(invoked.state.cosmeticInstances.length, 1);

  const liveOdds = getAllDynamicRelicOdds(db, uid);
  assert.equal(liveOdds.length, 3);

  // Looping kshop GIF and Relic Reveal GIF both encode valid GIF89a buffers
  const shopGif = await renderFrameRelicsShopShowcaseGif({ frameCount: 12, forceRegenerate: true });
  assert.equal(shopGif.subarray(0, 6).toString("ascii"), "GIF89a");
  assert.equal(shopGif.readUInt16LE(6), RELIC_SHOP_GIF_W);
  assert.equal(shopGif.readUInt16LE(8), RELIC_SHOP_GIF_H);

  const revealGif = await renderRelicInvocationRevealGif({
    relic: invoked.relic,
    frameId: invoked.rolled.frameId,
    band: invoked.rolled.band,
    chancePct: invoked.rolled.chancePct,
  });
  assert.equal(revealGif.subarray(0, 6).toString("ascii"), "GIF89a");
  assert.equal(revealGif.readUInt16LE(6), RELIC_REVEAL_GIF_W);
  assert.equal(revealGif.readUInt16LE(8), RELIC_REVEAL_GIF_H);

  db.close();
});

test("Prefix commands kalbum, kbanner (with fuzzy banner select), and kquests work with custom prefix k", async () => {
  const db = openKageraDatabase(":memory:");
  const uid = "prefix_prog_user_1";
  const t0 = 1_750_000_000_000;
  await handlePrefixMessage(db, uid, "k!prefix k", { now: t0 });

  // kbanner shows active banner & pity
  const bannerView = await handlePrefixMessage(db, uid, "kbanner", { now: t0 });
  assert.ok(bannerView);
  assert.match(bannerView.embed.toJSON().title ?? "", /Active Banner: Standard Archive/);

  // kbanner shibuya switches banner cleanly by partial keyword
  const bannerSwitch = await handlePrefixMessage(db, uid, "kbanner shibuya", { now: t0 + 10 });
  assert.ok(bannerSwitch);
  assert.match(bannerSwitch.embed.toJSON().title ?? "", /Switched Banner to Cursed Domain: Shibuya/);
  assert.equal(getUserBannerAndPity(db, uid).banner.id, "cursed_shibuya");

  // kalbum renders 3x3 binder PNG
  const albumView = await handlePrefixMessage(db, uid, "kalbum", {
    now: t0 + 20,
    targetDisplayName: "owa",
    allowRemoteAutoFetch: false,
  });
  assert.ok(albumView);
  assert.match(albumView.embed.toJSON().title ?? "", /owa's Collector Binder/);
  assert.ok(albumView.attachment?.buffer.subarray(0, 8).toString("hex").startsWith("89504e47"));

  // kquests shows daily & weekly quests + claim button
  const questsView = await handlePrefixMessage(db, uid, "kquests", { now: t0 + 30 });
  assert.ok(questsView);
  assert.match(questsView.embed.toJSON().description ?? "", /Daily Quests/);
  assert.equal(questsView.buttons?.length, 1);

  db.close();
});

test("All 5 Player Efficiency QoL upgrades work end-to-end (kcd hub, zero-code/max polish/bulk filters, paginated kc, auto-fill buttons, kframes dismantle)", async () => {
  const db = openKageraDatabase(":memory:");
  const uid = "qol_efficiency_user_1";
  const t0 = 1_760_000_000_000;
  await handlePrefixMessage(db, uid, "k!prefix k", { now: t0 });

  // 1) kcd shows ONLY Grab & Drop cooldowns; Daily Hub button handlers still work safely for legacy messages
  const cdHub = await handlePrefixMessage(db, uid, "kcd", { now: t0 });
  assert.ok(cdHub);
  assert.equal(cdHub.buttons, undefined);
  const cdDesc = cdHub.embed.toJSON().description ?? "";
  assert.match(cdDesc, /\*\*Grab\*\* — Ready/);
  assert.match(cdDesc, /\*\*Drop\*\* — Ready/);
  assert.doesNotMatch(cdDesc, /\*\*Daily\*\*/);
  const dailyBtnRes = await handleDailyHubButton(db, uid, `kagera_hub:${uid}:daily`, { now: t0 + 10 });
  assert.equal(dailyBtnRes.ok, true);
  assert.equal(dailyBtnRes.mode, "update_hub");
  // Clicking Work with an empty Job Board rejects cleanly until at least 1 card is assigned!
  const emptyWorkBtnRes = await handleDailyHubButton(db, uid, `kagera_hub:${uid}:work`, { now: t0 + 15 });
  assert.equal(emptyWorkBtnRes.ok, false);
  assert.match(emptyWorkBtnRes.ephemeralMessage ?? "", /Job Board is empty/i);

  // Seed 18 cards so we test pagination (2 pages), latest-card shorthands, bulk lock/tag, max polish, and Auto-Fill!
  addItemQty(db, uid, "tickets", 18);
  addItemQty(db, uid, "gold", 20_000);
  addItemQty(db, uid, "ink_essence", 500);
  addItemQty(db, uid, "dust_1", 100);
  addItemQty(db, uid, "dust_2", 100);
  addItemQty(db, uid, "dust_3", 100);
  addItemQty(db, uid, "dust_4", 100);
  const codes: string[] = [];
  let rngSeed = 424242;
  const nextRand = () => {
    rngSeed = (rngSeed * 16807) % 2147483647;
    return (rngSeed - 1) / 2147483646;
  };
  for (let i = 0; i < 18; i++) {
    const pull = performSinglePullTx(db, uid, { now: t0 + 100 + i * 50, randomFn: nextRand });
    codes.push(pull.pulledCard.code);
  }
  const latestCode = codes[codes.length - 1];

  // Auto-fill Job Board -> now clicking Daily Hub Work button succeeds & pays Gold + Glass Star Entity!
  await handlePrefixMessage(db, uid, "kjb auto", { now: t0 + 1_100, allowRemoteAutoFetch: false });
  const workBtnRes = await handleDailyHubButton(db, uid, `kagera_hub:${uid}:work`, { now: t0 + 1_200 });
  assert.equal(workBtnRes.ok, true);
  assert.ok(getFullState(db, uid, t0 + 1_200).inventory.gold > 0);

  // 2a) Zero-code latest card: `kv` (no code) renders latest card PNG, `klock` locks latest card
  const latestView = await handlePrefixMessage(db, uid, "kv", {
    now: t0 + 2000,
    allowRemoteAutoFetch: false,
  });
  assert.ok(latestView);
  assert.ok(latestView.attachment?.buffer.subarray(0, 8).toString("hex").startsWith("89504e47"));
  assert.match(latestView.attachment?.filename ?? "", new RegExp(latestCode));

  const lockLatest = await handlePrefixMessage(db, uid, "klock", { now: t0 + 2010 });
  assert.ok(lockLatest);
  assert.match(lockLatest.embed.toJSON().title ?? "", /Latest Card Locked/);

  // 2b) `kup <code> max` polishes a 1★/2★ card straight up to 5★ in one shot!
  const lowStarCard = getFullState(db, uid, t0 + 2020).cards.find((c) => c.stars < 5)!;
  const maxPolish = await handlePrefixMessage(db, uid, `kup ${lowStarCard.code} max`, { now: t0 + 2030 });
  assert.ok(maxPolish);
  assert.match(maxPolish.embed.toJSON().title ?? "", /Max-Polished \(5★\)/);
  assert.equal(getFullState(db, uid, t0 + 2030).cards.find((c) => c.code === lowStarCard.code)?.stars, 5);

  // 2c) Bulk lock filter (`klock 5*`) & bulk tag (`ktag fav c1 c2`)
  const bulkLock = await handlePrefixMessage(db, uid, "klock 5*", { now: t0 + 2040 });
  assert.ok(bulkLock);
  assert.match(bulkLock.embed.toJSON().title ?? "", /Bulk Locked/);

  const bulkTag = await handlePrefixMessage(db, uid, `ktag fav ${codes[0]} ${codes[1]}`, { now: t0 + 2050 });
  assert.ok(bulkTag);
  assert.match(bulkTag.embed.toJSON().title ?? "", /Bulk Tagged 2 Cards/);

  // 3) Paginated & searchable `kc`: 18 cards -> 2 pages + Sort buttons + search by tag!
  const colPage1 = await handlePrefixMessage(db, uid, "kc", { now: t0 + 2060 });
  assert.ok(colPage1);
  assert.equal(colPage1.buttonRows?.length, 2);
  assert.match(colPage1.embed.toJSON().footer?.text ?? "", /Page 1\/2/);
  // Discord rejects any message whose buttons share a duplicate custom_id (even disabled ones).
  const page1Ids = colPage1.buttonRows!.flat().map((b) => b.customId);
  assert.equal(new Set(page1Ids).size, page1Ids.length, "kc page 1 button customIds must be unique");

  const nextBtnId = colPage1.buttonRows![0][2].customId;
  const colPage2 = handleCollectionNavButton(db, uid, nextBtnId, t0 + 2070);
  assert.equal(colPage2.ok, true);
  assert.match(colPage2.reply?.embed.toJSON().footer?.text ?? "", /Page 2\/2/);
  const page2Ids = colPage2.reply!.buttonRows!.flat().map((b) => b.customId);
  assert.equal(new Set(page2Ids).size, page2Ids.length, "kc page 2 button customIds must be unique");

  // Switching sort via button must also keep all button customIds unique on page 1.
  const sortStarsBtnId = colPage2.reply!.buttonRows![1][1].customId;
  const colSortedStars = handleCollectionNavButton(db, uid, sortStarsBtnId, t0 + 2075);
  assert.equal(colSortedStars.ok, true);
  assert.match(colSortedStars.reply?.embed.toJSON().footer?.text ?? "", /Page 1\/2/);
  const sortedIds = colSortedStars.reply!.buttonRows!.flat().map((b) => b.customId);
  assert.equal(new Set(sortedIds).size, sortedIds.length, "kc sorted page 1 button customIds must be unique");

  const colSearch = await handlePrefixMessage(db, uid, "kc #fav", { now: t0 + 2080 });
  assert.ok(colSearch);
  assert.match(colSearch.embed.toJSON().title ?? "", /Collection · #fav · 2/);

  // 4) 1-click Auto-Fill buttons on `kjb` & `kalbum` (plus monochrome editorial Job Board PNG UI!)
  const jbView = await handlePrefixMessage(db, uid, "kjb", {
    now: t0 + 2090,
    targetDisplayName: "owa",
    allowRemoteAutoFetch: false,
  });
  assert.ok(jbView?.buttons?.[0]);
  assert.ok(jbView.attachment && jbView.attachment.buffer.length > 50_000, "empty kjb must render PNG board");
  assert.equal(jbView.attachment.buffer.readUInt32BE(16), 720, "Job Board vertical PNG width must be 720");
  assert.equal(jbView.attachment.buffer.readUInt32BE(20), 1080, "Job Board vertical PNG height must be 1080");
  const jbAuto = await handleJobBoardAutoFillButton(db, uid, jbView.buttons[0].customId, {
    now: t0 + 2100,
    ownerDisplayName: "owa",
    allowRemoteAutoFetch: false,
  });
  assert.equal(jbAuto.ok, true);
  assert.match(jbAuto.reply?.embed.toJSON().title ?? "", /Job Board · 5\/5/);
  assert.ok(jbAuto.reply?.attachment && jbAuto.reply.attachment.buffer.length > 50_000, "filled kjb must render PNG board");

  const albView = await handlePrefixMessage(db, uid, "kalbum", {
    now: t0 + 2110,
    targetDisplayName: "owa",
    allowRemoteAutoFetch: false,
  });
  assert.ok(albView?.buttons?.[0]);
  const albAuto = await handleAlbumAutoFillButton(db, uid, albView.buttons[0].customId, {
    ownerDisplayName: "owa",
    allowRemoteAutoFetch: false,
    now: t0 + 2120,
  });
  assert.equal(albAuto.ok, true);
  assert.match(albAuto.reply?.embed.toJSON().title ?? "", /9\/9/);

  // 5) `kframes` Frame Vault Codex + 1-click Dismantle Spare Dupes (preserves 1 copy of every style!)
  db.prepare(
    `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
     VALUES ('frm_dup_1', ?, 'frame', 'glitch_crt', ?),
            ('frm_dup_2', ?, 'frame', 'glitch_crt', ?),
            ('frm_dup_3', ?, 'frame', 'glitch_crt', ?)`
  ).run(uid, t0 + 2140, uid, t0 + 2141, uid, t0 + 2142);
  const vault = await handlePrefixMessage(db, uid, "kframes", { now: t0 + 2150 });
  assert.ok(vault);
  assert.match(
    vault.embed.toJSON().title ?? "",
    new RegExp(`Frame Codex · 1/${FRAMES.length - 1} Unlocked \\(3 Total\\)`)
  );
  assert.equal(vault.buttons?.[0].disabled, false);

  const goldBeforeDismantle = getFullState(db, uid, t0 + 2150).inventory.gold;
  const dismantleRes = handleFrameDismantleButton(db, uid, vault.buttons![0].customId, t0 + 2160);
  assert.equal(dismantleRes.ok, true);
  assert.match(dismantleRes.reply?.embed.toJSON().description ?? "", /Dismantled \*\*2\*\* spare duplicate/);
  assert.equal(getFullState(db, uid, t0 + 2160).cosmeticInstances.length, 1);
  assert.ok(getFullState(db, uid, t0 + 2160).inventory.gold > goldBeforeDismantle);

  db.close();
});

test("all 8 Crown Mythic 2D/3D Artisan Collection frames are registered, in kshop Relics, keyword-matchable, and loadable on disk", async () => {
  const newFrames = FRAMES.filter((f) => f.id.startsWith("col_"));
  assert.equal(newFrames.length, 8);

  assert.equal(matchFrameOption("pagoda")?.id, "col_twilight_pagoda");
  assert.equal(matchFrameOption("bloodmoon")?.id, "col_nocturne_bloodmoon");
  assert.equal(matchFrameOption("twinwing")?.id, "col_seraph_twinwing");
  assert.equal(matchFrameOption("monarch")?.id, "col_baroque_monarch");
  assert.equal(matchFrameOption("urushi")?.id, "col_twilight_urushi");

  // Every one of the 21 new frames must appear in at least one kshop Sumi-e Relic pool
  const allRelicIds = new Set(
    Object.values(FRAME_RELICS_MAP).flatMap((r) => r.pool.map((e) => e.frameId))
  );
  for (const frame of newFrames) {
    assert.ok(allRelicIds.has(frame.id as never), `Expected ${frame.id} to be rollable in kshop Relics`);
    assert.ok(frame.overlayUrl, `Expected overlayUrl for ${frame.id}`);
    const loaded = await ensureSignatureFrameLoaded(frame.id);
    assert.ok(loaded, `Expected ${frame.overlayUrl} to exist and load cleanly`);
  }
});

test("10 Sovereign 1/1 Limited Edition frames enforce strict 1-copy-only global supply cap forever", async () => {
  const limFrames = FRAMES.filter((f) => typeof f.maxGlobalSupply === "number");
  assert.equal(limFrames.length, 10);
  for (const frame of limFrames) {
    assert.equal(frame.maxGlobalSupply, 1);
    const loaded = await ensureSignatureFrameLoaded(frame.id);
    assert.ok(loaded, `Expected 1/1 frame ${frame.id} PNG to load cleanly`);
  }

  assert.equal(matchFrameOption("cathedral")?.id, "lim_crimson_cathedral_shatter");
  assert.equal(matchFrameOption("midnightrose")?.id, "lim_midnight_clockwork_rose");
  assert.equal(matchFrameOption("duality")?.id, "lim_eclipse_duality_sovereign");
  assert.equal(matchFrameOption("prismrift")?.id, "lim_prism_horizon_rift");
  assert.equal(matchFrameOption("voidcanvas")?.id, "lim_void_canvas_vortex");
  assert.equal(matchFrameOption("kitsuneshrine")?.id, "lim_kitsune_iridescent_shrine");
  assert.equal(matchFrameOption("voidaltar")?.id, "exp_void_cathedral_1of1");
  assert.equal(matchFrameOption("nebulabutterfly")?.id, "exp_monarch_nebula_1of1");
  assert.equal(matchFrameOption("eclipsekatana")?.id, "exp_eclipse_katana_1of1");
  assert.equal(matchFrameOption("hannya")?.id, "exp_hannya_ravens_1of1");

  const db = openKageraDatabase(":memory:");
  const playerA = "101010101010101010";
  const playerB = "202020202020202020";
  const t0 = 1_780_000_000_000;
  ensureUserExists(db, playerA, t0);
  ensureUserExists(db, playerB, t0);
  addItemQty(db, playerA, "gems", 8000);
  addItemQty(db, playerB, "gems", 8000);

  // Initially all 10 Sovereign 1/1s are unclaimed
  const beforeSupply = getLimitedFrameSupplyStatus(db);
  assert.equal(beforeSupply.total, 10);
  assert.equal(beforeSupply.remaining, 10);

  // Pull at randomFn = 0.999999 -> hits the last eligible Sovereign 1/1 frame (exp_hannya_ravens_1of1)
  const firstHit = invokeFrameRelicTx(db, playerA, "relic_mythic", {
    now: t0,
    randomFn: () => 0.999999,
  });
  assert.equal(firstHit.rolled.band, "sovereign_1of1");
  assert.equal(firstHit.rolled.frameId, "exp_hannya_ravens_1of1");

  // Immediately after Player A claims it, supply drops to 9/10 and its odds for Player B are STRICTLY 0%!
  const afterSupply = getLimitedFrameSupplyStatus(db);
  assert.equal(afterSupply.remaining, 9);
  const claimedEntry = afterSupply.entries.find((e) => e.frameId === "exp_hannya_ravens_1of1");
  assert.equal(claimedEntry?.mintedCount, 1);
  assert.equal(claimedEntry?.ownerUserId, playerA);

  const oddsForB = getAllDynamicRelicOdds(db, playerB).find((o) => o.relic.id === "relic_mythic")!;
  const hannyaOddsForB = oddsForB.entries.find((e) => e.frameId === "exp_hannya_ravens_1of1")!;
  assert.equal(hannyaOddsForB.effectiveWeight, 0);
  assert.equal(hannyaOddsForB.chancePct, 0);

  // Even when Player B rolls with exact same 0.999999 random value, they can NEVER get a 2nd copy of exp_hannya_ravens_1of1!
  const secondHit = invokeFrameRelicTx(db, playerB, "relic_mythic", {
    now: t0 + 1000,
    randomFn: () => 0.999999,
  });
  assert.notEqual(secondHit.rolled.frameId, "exp_hannya_ravens_1of1");

  // Rolling 8 more times drains all 10 unique 1/1s; afterward 0/10 remain and sovereign_1of1 chance is 0.00%!
  for (let i = 0; i < 8; i++) {
    const hit = invokeFrameRelicTx(db, playerB, "relic_mythic", {
      now: t0 + 2000 + i * 1000,
      randomFn: () => 0.999999,
    });
    assert.equal(hit.rolled.band, "sovereign_1of1");
  }
  const finalSupply = getLimitedFrameSupplyStatus(db);
  assert.equal(finalSupply.remaining, 0);
  const finalOdds = getAllDynamicRelicOdds(db, playerB).find((o) => o.relic.id === "relic_mythic")!;
  assert.equal(finalOdds.bandChancePct.sovereign_1of1, 0);

  db.close();
});

test("all 19 Legendary frames (Yuta Signature + 18 bespoke 2D/3D Legendary frames) are registered, in kshop Relics, keyword-matchable, and loadable PNGs", async () => {
  const legPool = FRAME_RELICS_MAP.relic_legendary.pool.filter((p) => p.band === "signature");
  assert.equal(legPool.length, 19);
  assert.ok(legPool.some((p) => p.frameId === "sig_yuta"), "Expected Yuta Okkotsu signature frame to be kept in Legendary");
  for (const entry of legPool) {
    assert.ok(
      entry.frameId === "sig_yuta" || entry.frameId.startsWith("leg_"),
      `Expected only Yuta + new leg_* frames in Legendary tier, got ${entry.frameId}`
    );
    const loaded = await ensureSignatureFrameLoaded(entry.frameId);
    assert.ok(loaded, `Expected Legendary frame ${entry.frameId} PNG to load cleanly`);
  }

  for (const kw of [
    "yuta",
    "hellfire", "voidbriar", "sakuraplume", "jadephoenix", "gildedwolf", "inklotus",
    "pavilion", "frostfire", "prismglitch", "crystalwing", "opaltide", "starlotus",
    "lilaccrescent", "angeltiara", "frostseraph", "diamondcrown", "glacialhalo", "luminafly",
  ]) {
    assert.ok(matchFrameOption(kw), `Expected keyword ${kw} to match a Legendary frame`);
  }

  // Verify Mythic + Sovereign 1/1 exp_* frames still load cleanly
  const expFrames = FRAMES.filter((f) => f.id.startsWith("exp_"));
  assert.equal(expFrames.length, 8);
  for (const frame of expFrames) {
    const loaded = await ensureSignatureFrameLoaded(frame.id);
    assert.ok(loaded, `Expected ${frame.id} PNG to load cleanly on disk`);
  }
});

test("all 20 Mythic collection frames are registered in Crown Mythic tier, keyword-matchable, and loadable PNGs", async () => {
  const mythFrames = FRAMES.filter((f) => f.id.startsWith("myth_"));
  assert.equal(mythFrames.length, 20);

  const mythicPool = FRAME_RELICS_MAP.relic_mythic.pool;
  const legendaryPool = FRAME_RELICS_MAP.relic_legendary.pool;
  for (const frame of mythFrames) {
    assert.ok(
      mythicPool.some((p) => p.frameId === frame.id && p.band === "crown_mythic"),
      `Expected ${frame.id} in Sovereign Eclipse (Mythic) Crown Mythic pool`
    );
    assert.ok(
      legendaryPool.some((p) => p.frameId === frame.id && p.band === "crown_mythic"),
      `Expected ${frame.id} in Higanbana Mirror (Legendary) scarce Crown Mythic pool`
    );
    const loaded = await ensureSignatureFrameLoaded(frame.id);
    assert.ok(loaded, `Expected ${frame.id} PNG to load cleanly on disk`);
  }

  assert.equal(matchFrameOption("wisteria")?.id, "myth_bloodmoon_wisteria");
  assert.equal(matchFrameOption("gildedqilin")?.id, "myth_qilin_gilded_mist");
  assert.equal(matchFrameOption("obsidianqilin")?.id, "myth_qilin_obsidian_gold");
  assert.equal(matchFrameOption("azureqilin")?.id, "myth_qilin_azure_spirit");
  assert.equal(matchFrameOption("obsidianlotus")?.id, "myth_obsidian_lotus");
  assert.equal(matchFrameOption("operadragon")?.id, "myth_opera_dragon");
  assert.equal(matchFrameOption("sumiebrush")?.id, "myth_sumie_brush");
  assert.equal(matchFrameOption("yinyang")?.id, "myth_yinyang_siren");
  assert.equal(matchFrameOption("abyssaldrift")?.id, "myth_abyssal_drift");
  assert.equal(matchFrameOption("crimsoncovenant")?.id, "myth_crimson_covenant");
  assert.equal(matchFrameOption("peacockdeity")?.id, "myth_gilded_mahakala");
  assert.equal(matchFrameOption("ghostfire")?.id, "myth_kitsune_ghostfire");
  assert.equal(matchFrameOption("chronosphere")?.id, "myth_astral_chronosphere");
  assert.equal(matchFrameOption("starwhale")?.id, "myth_nocturne_starwhale");
  assert.equal(matchFrameOption("scarletinferno")?.id, "myth_scarlet_citadel");
  assert.equal(matchFrameOption("spiderlily")?.id, "myth_crimson_spiderlily");
  assert.equal(matchFrameOption("baroquestar")?.id, "myth_baroque_starlight");
  assert.equal(matchFrameOption("velvetcrown")?.id, "myth_sovereign_ribbon");
  assert.equal(matchFrameOption("opalkoi")?.id, "myth_iridescent_leviathan");
  assert.equal(matchFrameOption("jadedragon")?.id, "myth_jade_goldleaf_dragon");
});

test("all 10 Classic 2D/3D Common & Refined frames are unique with zero higher-tier duplication in Astral Orrery", async () => {
  const commonPool = FRAME_RELICS_MAP.relic_common.pool.filter(
    (p) => p.band === "standard" || p.band === "refined"
  );
  assert.equal(commonPool.length, 10);

  for (const entry of commonPool) {
    assert.ok(
      !entry.frameId.startsWith("col_") && !entry.frameId.startsWith("exp_") && !entry.frameId.startsWith("lim_") && !entry.frameId.startsWith("myth_"),
      `Common Tier I should not duplicate higher-tier collection/expansion frame ${entry.frameId}`
    );
    const loaded = await ensureSignatureFrameLoaded(entry.frameId);
    assert.ok(loaded, `Expected Classic 2D/3D Common frame ${entry.frameId} PNG to load cleanly`);
  }

  for (const [kw, expectedId] of [
    ["gold", "retro_rpg"],
    ["bracket", "arcade_cabinet"],
    ["obsidian", "glitch_crt"],
    ["shrine", "pixel_shrine"],
    ["sterling", "cls_sterling_filigree"],
    ["bronze", "cls_aged_bronze_rivet"],
    ["ivory", "cls_ivory_porcelain"],
    ["basalt", "cls_slate_stone"],
    ["lacquer", "cls_crimson_lacquer"],
    ["enamel", "cls_cobalt_enamel"],
  ] as const) {
    assert.equal(matchFrameOption(kw)?.id, expectedId);
  }
});

test("Optical Card Glows can ONLY be obtained via Gem-exclusive Mystic Dye (zero-bypass security + live 600x840 reroll)", async () => {
  const db = openKageraDatabase(":memory:");
  const uid = "990000000000000888";
  const otherUid = "990000000000000889";
  const t0 = 1_785_000_000_000;

  ensureUserExists(db, uid, t0);
  addItemQty(db, uid, "tickets", 1);
  addItemQty(db, uid, "aura_scroll", 5);
  addItemQty(db, uid, "gold", 50_000);
  const pulled = performSinglePullTx(db, uid, { now: t0 + 10 });
  const code = pulled.pulledCard.code;

  // 1) Verify Mystic Dye is strictly priced in Gems ONLY in SHOP_CATALOG
  const singleDye = SHOP_CATALOG_MAP.buy_mystic_dye;
  const bundleDye = SHOP_CATALOG_MAP.buy_mystic_dye_bundle;
  assert.ok(singleDye && bundleDye);
  assert.deepEqual(singleDye.costs, [{ slug: "gems", quantity: 65 }]);
  assert.deepEqual(bundleDye.costs, [{ slug: "gems", quantity: 290 }]);

  // 2) Zero-bypass: Aura Scrolls CANNOT inscribe any Optical Card Glow (strict HTTP 403 block!)
  assert.throws(
    () =>
      applyWorkshopActionTx(
        db,
        uid,
        code,
        { action: "inscribe_aura", auraId: "glow_myth_sovereign_white" },
        t0 + 20
      ),
    /Optical Card Glows can only be obtained using a Mystic Dye/i
  );

  // Prefix `k!glow <code> sovereignwhite` must also reject when unowned
  const blockedCmd = await handlePrefixMessage(db, uid, `k!glow ${code} sovereignwhite`, {
    now: t0 + 30,
  });
  assert.ok(blockedCmd);
  assert.match(blockedCmd.embed.toJSON().title ?? "", /Mystic Dye Required/i);

  // 3) Cannot buy Mystic Dye without Gems (even with 50,000 Gold!)
  assert.throws(() => purchaseShopItemTx(db, uid, "buy_mystic_dye", t0 + 40), /Insufficient Gems/i);

  // 4) Buy 2x Mystic Dye with Gems via bulk `k!buy mysticdye 2` (130 Gems)
  addItemQty(db, uid, "gems", 150);
  const buyRes = await handlePrefixMessage(db, uid, "k!buy mysticdye 2", { now: t0 + 50 });
  assert.ok(buyRes);
  assert.equal(getFullState(db, uid, t0 + 50).inventory.mystic_dye, 2);
  assert.equal(getFullState(db, uid, t0 + 50).inventory.gems, 20);

  // 5) Roll Mystic Dye via `k!dye <code>` -> deducts 1x Mystic Dye, equips rolled glow, renders crisp 600x840 PNG + buttons
  const roll1 = await handlePrefixMessage(db, uid, `k!dye ${code}`, {
    now: t0 + 60,
    allowRemoteAutoFetch: false,
  });
  assert.ok(roll1);
  assert.equal(getFullState(db, uid, t0 + 60).inventory.mystic_dye, 1);
  assert.ok(roll1.attachment);
  const dims = readPngDims(roll1.attachment.buffer);
  assert.equal(dims.width, CARD_W);
  assert.equal(dims.height, CARD_H);
  assert.ok(roll1.buttons && roll1.buttons.length === 2);

  const afterRoll1Card = getFullState(db, uid, t0 + 60).cards.find((c) => c.code === code)!;
  assert.ok(isCardGlowAuraId(afterRoll1Card.cosmetics.aura), "Card should now have a rolled Optical Card Glow");

  // 6) Non-owner cannot click Roll Again or Keep button
  const hijackAttempt = await handleMysticDyeButton(db, otherUid, roll1.buttons[0].customId, {
    now: t0 + 70,
    allowRemoteAutoFetch: false,
  });
  assert.equal(hijackAttempt.ok, false);

  // 7) Owner clicking Roll Again consumes 2nd Mystic Dye, safely preserves 1st glow in Vault, and equips new glow!
  const roll2 = await handleMysticDyeButton(db, uid, roll1.buttons[0].customId, {
    now: t0 + 80,
    allowRemoteAutoFetch: false,
  });
  assert.equal(roll2.ok, true);
  assert.equal(getFullState(db, uid, t0 + 80).inventory.mystic_dye, 0);
  const vaultAuras = getFullState(db, uid, t0 + 80).cosmeticInstances.filter((i) => i.type === "aura");
  assert.equal(vaultAuras.length, 2, "Previous glow should be safely preserved in Cosmetic Vault");

  // 8) Keep Glow button locks in cleanly
  const kept = await handleMysticDyeButton(db, uid, roll1.buttons[1].customId, {
    now: t0 + 90,
    allowRemoteAutoFetch: false,
  });
  assert.equal(kept.ok, true);
  assert.equal(kept.reply?.buttons?.[0].disabled, true);
  assert.equal(kept.reply?.buttons?.[1].disabled, true);

  db.close();
});

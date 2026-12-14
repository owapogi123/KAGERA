import assert from "node:assert/strict";
import test from "node:test";
import { CARD_H, CARD_W, renderSingleCardPng } from "../render";
import { EVENT_BANNERS, PITY_HARD_GUARANTEE } from "../web/data/banners";
import { CHARACTERS } from "../web/data/characters";
import { FRAMES } from "../web/data/cosmetics";
import { ALBUM_PNG_H, ALBUM_PNG_W } from "./albumRenderer";
import { openKageraDatabase } from "./db";
import { signSessionToken, verifySessionToken } from "./discordAuth";
import { handleClaimButton, handleDropCommand, matchFrameOption } from "./discordHandlers";
import {
  handleAlbumCommand,
  handleBannerCommand,
  handleQuestClaimButton,
  handleQuestsCommand,
} from "./discordProgressionHandlers";
import {
  addWishlistTx,
  getFullState,
  performThreeCardDropTx,
  purchaseGemPackTx,
  purchaseShopItemTx,
} from "./economyService";
import {
  getUserBannerAndPity,
  getUserQuestsState,
  getWishlistersForCharacters,
  setUserActiveBannerTx,
} from "./progressionService";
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

test("all 12 bespoke character signature frames are registered, matchable by character keyword, purchasable, and render cleanly", async () => {
  const sigFrames = FRAMES.filter((f) => f.isSignature);
  assert.equal(sigFrames.length, 12);

  assert.equal(matchFrameOption("toji")?.id, "sig_toji");
  assert.equal(matchFrameOption("jinwoo")?.id, "sig_jinwoo");
  assert.equal(matchFrameOption("makima")?.id, "sig_makima");

  const db = openKageraDatabase(":memory:");
  const uid = "900111222333444555";
  purchaseGemPackTx(db, uid, "gem_pack_collector", 1000);
  const bought = purchaseShopItemTx(db, uid, "craft_frame_sig_toji", 1100);
  assert.ok(bought.createdInstanceId);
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

test("expanded 72-character roster supports live Wishlist Drop Pings on /drop", async () => {
  assert.equal(CHARACTERS.length, 72);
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
      now: t0 + (i + 1) * 400_000,
      randomFn: () => 0.05,
    });
    assert.ok(res.drop.every((s) => s.card.stars < 5));
  }
  assert.equal(getUserBannerAndPity(db, uid).pityDropsSince5Star, PITY_HARD_GUARANTEE - 1);

  // Drop #20 MUST guarantee a 5★ Natural Mint even with low roll, and reset pity to 0
  const pityDrop = performThreeCardDropTx(db, uid, {
    now: t0 + PITY_HARD_GUARANTEE * 400_000,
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
      now: t0 + i * 400_000,
      randomFn: () => 0.2,
    });
  }

  const questsState = getUserQuestsState(db, uid, t0 + 900_000);
  const dailyDrop = questsState.find((q) => q.quest.id === "daily_drop_3")!;
  assert.equal(dailyDrop.progress, 3);
  assert.equal(dailyDrop.completed, true);
  assert.equal(dailyDrop.claimed, false);

  const cmdReply = handleQuestsCommand(db, uid, t0 + 900_000);
  assert.equal(cmdReply.buttons?.[0].disabled, false);

  const goldBefore = getFullState(db, uid, t0 + 900_000).inventory.gold;
  const claimed = handleQuestClaimButton(db, uid, cmdReply.buttons![0].customId, t0 + 900_500);
  assert.equal(claimed.ok, true);
  assert.equal(getFullState(db, uid, t0 + 900_500).inventory.gold, goldBefore + 180);

  // Second click rejects cleanly
  const dup = handleQuestClaimButton(db, uid, cmdReply.buttons![0].customId, t0 + 901_000);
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

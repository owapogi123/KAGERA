import { Router, type Request, type Response } from "express";
import { EVENT_BANNERS } from "../web/data/banners";
import { ALL_REMINDER_KINDS, type ReminderKind } from "../web/engine/economy";
import type { KageraDatabase } from "./db";
import { resolveRequestUserId } from "./discordAuth";
import {
  claimCompletedQuestsTx,
  getUserAlbumSlots,
  getUserBannerAndPity,
  getUserQuestsState,
  setUserActiveBannerTx,
} from "./progressionService";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  type WorkshopCosmeticAction,
  activateWishlistCharmTx,
  answerMinigameTx,
  applyWorkshopActionTx,
  batchUpdateRosterArtTx,
  burnCardsTx,
  claimDailyReward,
  claimDropSlotTx,
  claimLimitedCardTx,
  claimVoteRewardTx,
  getFullState,
  performSinglePullTx,
  performThreeCardDropTx,
  performWorkTx,
  purchaseGemPackTx,
  purchaseShopItemTx,
  setAllRemindersTx,
  startMinigameTx,
  toggleReminderTx,
  toggleWishlistTx,
  updateCardPortraitTx,
  updateRosterArtTx,
  updateRosterCropTx,
  upgradeCardStarTx,
} from "./economyService";
import {
  type LeaderboardCategory,
  assignJobBoardSlotTx,
  autoFillJobBoardTx,
  buyMarketListingTx,
  cancelMarketListingTx,
  clearJobBoardSlotTx,
  getActiveMarketListings,
  getJobBoardSummary,
  getLeaderboard,
  listCardOnMarketTx,
  setCardLockTx,
  setCardTagTx,
} from "./socialService";

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof EconomyError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error("KAGERA API error:", err);
  res.status(500).json({ error: "Internal server error while processing economy transaction." });
}

function getParam(req: Request, key: string): string {
  const raw = req.params[key];
  return Array.isArray(raw) ? raw[0] ?? "" : raw ?? "";
}

export function createEconomyRouter(db: KageraDatabase): Router {
  const router = Router();

  router.get("/state", (req, res) => {
    try {
      const userId = resolveRequestUserId(req, DEFAULT_PLAYER_ID);
      const state = getFullState(db, userId);
      const bannerPity = getUserBannerAndPity(db, userId);
      const quests = getUserQuestsState(db, userId);
      res.json({ state, bannerPity, quests });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get("/banners", (req, res) => {
    try {
      const userId = resolveRequestUserId(req, DEFAULT_PLAYER_ID);
      res.json({
        banners: EVENT_BANNERS,
        current: getUserBannerAndPity(db, userId),
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/banners/select", (req, res) => {
    try {
      const userId = resolveRequestUserId(req, DEFAULT_PLAYER_ID);
      const bannerId = typeof req.body?.bannerId === "string" ? req.body.bannerId.trim() : "";
      const current = setUserActiveBannerTx(db, userId, bannerId);
      res.json({ current });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get("/quests", (req, res) => {
    try {
      const userId = resolveRequestUserId(req, DEFAULT_PLAYER_ID);
      res.json({ quests: getUserQuestsState(db, userId) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/quests/claim", (req, res) => {
    try {
      const userId = resolveRequestUserId(req, DEFAULT_PLAYER_ID);
      const result = claimCompletedQuestsTx(db, userId);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get("/album", (req, res) => {
    try {
      const userId = resolveRequestUserId(req, DEFAULT_PLAYER_ID);
      res.json({ slots: getUserAlbumSlots(db, userId) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/daily", (req, res) => {
    try {
      const result = claimDailyReward(db, resolveRequestUserId(req, DEFAULT_PLAYER_ID));
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/vote", (req, res) => {
    try {
      const result = claimVoteRewardTx(db, resolveRequestUserId(req, DEFAULT_PLAYER_ID));
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/event/claim", (req, res) => {
    try {
      const eventId =
        typeof req.body?.eventId === "string" && req.body.eventId.trim().length > 0
          ? req.body.eventId.trim()
          : undefined;
      const result = claimLimitedCardTx(db, resolveRequestUserId(req, DEFAULT_PLAYER_ID), eventId);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/drop/triple", (req, res) => {
    try {
      const useDropPass = Boolean(req.body?.useDropPass);
      const result = performThreeCardDropTx(db, resolveRequestUserId(req, DEFAULT_PLAYER_ID), {
        useDropPass,
      });
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/drop/single", (_req, res) => {
    try {
      const result = performSinglePullTx(db, DEFAULT_PLAYER_ID);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/drop/claim", (req, res) => {
    try {
      const slotIndex = Number(req.body?.slotIndex);
      const result = claimDropSlotTx(db, DEFAULT_PLAYER_ID, slotIndex);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/boosters/wishlist-charm", (_req, res) => {
    try {
      const result = activateWishlistCharmTx(db, DEFAULT_PLAYER_ID);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/cards/burn", (req, res) => {
    try {
      const cardCodes = Array.isArray(req.body?.cardCodes) ? req.body.cardCodes : [];
      const result = burnCardsTx(db, DEFAULT_PLAYER_ID, cardCodes);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/cards/:code/upgrade", (req, res) => {
    try {
      const code = getParam(req, "code");
      const result = upgradeCardStarTx(db, DEFAULT_PLAYER_ID, code);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/cards/:code/cosmetics", (req, res) => {
    try {
      const code = getParam(req, "code");
      const body = req.body as WorkshopCosmeticAction | undefined;
      if (!body || typeof body !== "object" || typeof body.action !== "string") {
        throw new EconomyError(400, "Missing cosmetic action payload.");
      }
      const result = applyWorkshopActionTx(db, DEFAULT_PLAYER_ID, code, body);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/cards/:code/portrait", (req, res) => {
    try {
      const code = getParam(req, "code");
      const customPortraitUrl =
        typeof req.body?.customPortraitUrl === "string" ? req.body.customPortraitUrl : null;
      const state = updateCardPortraitTx(db, DEFAULT_PLAYER_ID, code, customPortraitUrl);
      res.json({ state });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/shop/buy", (req, res) => {
    try {
      const shopItemId = typeof req.body?.shopItemId === "string" ? req.body.shopItemId : "";
      const result = purchaseShopItemTx(db, DEFAULT_PLAYER_ID, shopItemId);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/shop/gems/checkout", (req, res) => {
    try {
      const packId = typeof req.body?.packId === "string" ? req.body.packId : "";
      const result = purchaseGemPackTx(db, DEFAULT_PLAYER_ID, packId);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/wishlist/toggle", (req, res) => {
    try {
      const characterId = typeof req.body?.characterId === "string" ? req.body.characterId : "";
      const state = toggleWishlistTx(db, DEFAULT_PLAYER_ID, characterId);
      res.json({ state });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/roster/art", (req, res) => {
    try {
      const characterId = typeof req.body?.characterId === "string" ? req.body.characterId : "";
      const artUrl = typeof req.body?.artUrl === "string" ? req.body.artUrl : null;
      const state = updateRosterArtTx(db, DEFAULT_PLAYER_ID, characterId, artUrl);
      res.json({ state });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/roster/art/batch", (req, res) => {
    try {
      const raw = req.body?.updates;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new EconomyError(400, "Invalid roster batch payload.");
      }
      const updates: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof v === "string") {
          updates[k] = v;
        }
      }
      const state = batchUpdateRosterArtTx(db, DEFAULT_PLAYER_ID, updates);
      res.json({ state });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/roster/crop", (req, res) => {
    try {
      const characterId = typeof req.body?.characterId === "string" ? req.body.characterId : "";
      const patch =
        req.body?.patch && typeof req.body.patch === "object" ? req.body.patch : null;
      const state = updateRosterCropTx(db, DEFAULT_PLAYER_ID, characterId, patch);
      res.json({ state });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/work", (_req, res) => {
    try {
      const result = performWorkTx(db, DEFAULT_PLAYER_ID);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/minigame/start", (_req, res) => {
    try {
      const result = startMinigameTx(db, DEFAULT_PLAYER_ID);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/minigame/answer", (req, res) => {
    try {
      const choiceIndex = Number(req.body?.choiceIndex);
      const result = answerMinigameTx(db, DEFAULT_PLAYER_ID, choiceIndex);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/reminders/toggle", (req, res) => {
    try {
      const kind = typeof req.body?.kind === "string" ? req.body.kind : "";
      if (!ALL_REMINDER_KINDS.includes(kind as ReminderKind)) {
        throw new EconomyError(400, "Invalid reminder kind.");
      }
      const enabled =
        typeof req.body?.enabled === "boolean" ? (req.body.enabled as boolean) : undefined;
      const result = toggleReminderTx(db, DEFAULT_PLAYER_ID, kind as ReminderKind, { enabled });
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/reminders/all", (req, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      const result = setAllRemindersTx(db, DEFAULT_PLAYER_ID, enabled);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Card Lock & Tag
  router.post("/cards/:code/lock", (req, res) => {
    try {
      const code = getParam(req, "code");
      const locked = Boolean(req.body?.locked);
      const result = setCardLockTx(db, DEFAULT_PLAYER_ID, code, locked);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/cards/:code/tag", (req, res) => {
    try {
      const code = getParam(req, "code");
      const tag = typeof req.body?.tag === "string" ? req.body.tag : null;
      const result = setCardTagTx(db, DEFAULT_PLAYER_ID, code, tag);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Job Board (Worker Slots)
  router.get("/jobboard", (_req, res) => {
    try {
      const jobBoard = getJobBoardSummary(db, DEFAULT_PLAYER_ID);
      res.json({ jobBoard });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/jobboard/assign", (req, res) => {
    try {
      const slotIndex = Number(req.body?.slotIndex);
      const cardCode = typeof req.body?.cardCode === "string" ? req.body.cardCode : "";
      const result = assignJobBoardSlotTx(db, DEFAULT_PLAYER_ID, slotIndex, cardCode);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/jobboard/clear", (req, res) => {
    try {
      const slotIndex = Number(req.body?.slotIndex);
      const result = clearJobBoardSlotTx(db, DEFAULT_PLAYER_ID, slotIndex);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/jobboard/auto", (_req, res) => {
    try {
      const result = autoFillJobBoardTx(db, DEFAULT_PLAYER_ID);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Player Marketplace
  router.get("/market", (_req, res) => {
    try {
      const listings = getActiveMarketListings(db, { limit: 60 });
      res.json({ listings, currentUserId: DEFAULT_PLAYER_ID });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/market/list", (req, res) => {
    try {
      const cardCode = typeof req.body?.cardCode === "string" ? req.body.cardCode : "";
      const priceGold = Number(req.body?.priceGold);
      const result = listCardOnMarketTx(db, DEFAULT_PLAYER_ID, cardCode, priceGold);
      res.json({
        ...result,
        listings: getActiveMarketListings(db, { limit: 60 }),
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/market/buy", (req, res) => {
    try {
      const listingId = typeof req.body?.listingId === "string" ? req.body.listingId : "";
      const result = buyMarketListingTx(db, DEFAULT_PLAYER_ID, listingId);
      res.json({
        ...result,
        listings: getActiveMarketListings(db, { limit: 60 }),
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/market/cancel", (req, res) => {
    try {
      const listingId = typeof req.body?.listingId === "string" ? req.body.listingId : "";
      const result = cancelMarketListingTx(db, DEFAULT_PLAYER_ID, listingId);
      res.json({
        ...result,
        listings: getActiveMarketListings(db, { limit: 60 }),
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Leaderboards
  router.get("/leaderboards", (req, res) => {
    try {
      const rawCat = typeof req.query.category === "string" ? req.query.category.toLowerCase() : "effort";
      const validCats: LeaderboardCategory[] = ["effort", "mints", "gold", "streak", "cards"];
      const category: LeaderboardCategory = validCats.includes(rawCat as LeaderboardCategory)
        ? (rawCat as LeaderboardCategory)
        : "effort";
      const entries = getLeaderboard(db, category, { limit: 15 });
      res.json({ category, entries, currentUserId: DEFAULT_PLAYER_ID });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  return router;
}


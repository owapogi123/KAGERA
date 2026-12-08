import { Router, type Request, type Response } from "express";
import { ALL_REMINDER_KINDS, type ReminderKind } from "../web/engine/economy";
import type { KageraDatabase } from "./db";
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
  getFullState,
  performSinglePullTx,
  performThreeCardDropTx,
  performWorkTx,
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

  router.get("/state", (_req, res) => {
    try {
      const state = getFullState(db, DEFAULT_PLAYER_ID);
      res.json({ state });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/daily", (_req, res) => {
    try {
      const result = claimDailyReward(db, DEFAULT_PLAYER_ID);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/drop/triple", (req, res) => {
    try {
      const useDropPass = Boolean(req.body?.useDropPass);
      const result = performThreeCardDropTx(db, DEFAULT_PLAYER_ID, { useDropPass });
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

  return router;
}


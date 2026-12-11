import { Router, type Request, type Response } from "express";
import type { DateDirection } from "../web/engine/dateEngine";
import type { DyeTier } from "../web/engine/dyeUtils";
import type { KageraDatabase } from "./db";
import { DEFAULT_PLAYER_ID, EconomyError } from "./economyService";
import {
  type BlackMarketCurrency,
  WEB_SERVER_DROP_CHANNEL_ID,
  attemptServerDropSlotTx,
  bondCardTx,
  clearAlbumSlotTx,
  createAlbumTx,
  createClanTx,
  deleteAlbumTx,
  donateToClanTx,
  equipDyeOnCardTx,
  finishDateVisitTx,
  getActiveServerDropSlots,
  getBlackMarketOverview,
  getClanDetail,
  getClanLeaderboard,
  joinClanTx,
  leaveClanTx,
  listCardOnBlackMarketTx,
  moveDateVisitTx,
  placeBlackMarketBidTx,
  removeDyeFromCardTx,
  rollDyeBottleTx,
  setAlbumSlotTx,
  setCardAliasTx,
  spawnBurnedCardAuctionTx,
  startDateVisitTx,
  triggerServerDropTx,
  upgradeClanPerkTx,
} from "./karutaService";
import { multiTagCardsTx } from "./socialService";

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof EconomyError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error("KAGERA Karuta API error:", err);
  res.status(500).json({ error: "Internal server error while processing request." });
}

function getParam(req: Request, key: string): string {
  const raw = req.params[key];
  return Array.isArray(raw) ? raw[0] ?? "" : raw ?? "";
}

export function attachKarutaRoutes(router: Router, db: KageraDatabase): void {
  // Multi-Tag (k!mt)
  router.post("/cards/multi-tag", (req, res) => {
    try {
      const cardCodes = Array.isArray(req.body?.cardCodes) ? req.body.cardCodes : [];
      const tag = typeof req.body?.tag === "string" ? req.body.tag : null;
      const result = multiTagCardsTx(db, DEFAULT_PLAYER_ID, tag, cardCodes);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Card Alias (k!alias)
  router.post("/cards/:code/alias", (req, res) => {
    try {
      const code = getParam(req, "code");
      const alias = typeof req.body?.alias === "string" ? req.body.alias : null;
      const result = setCardAliasTx(db, DEFAULT_PLAYER_ID, code, alias);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Card Bond (k!bond)
  router.post("/cards/:code/bond", (req, res) => {
    try {
      const code = getParam(req, "code");
      const result = bondCardTx(db, DEFAULT_PLAYER_ID, code);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Random Dyes & Mystic Dyes (k!dye / k!dyes)
  router.post("/dyes/roll", (req, res) => {
    try {
      const tier: DyeTier = req.body?.tier === "mystic" ? "mystic" : "standard";
      const result = rollDyeBottleTx(db, DEFAULT_PLAYER_ID, tier);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/cards/:code/dye/equip", (req, res) => {
    try {
      const code = getParam(req, "code");
      const dyeId = typeof req.body?.dyeId === "string" ? req.body.dyeId : "";
      const result = equipDyeOnCardTx(db, DEFAULT_PLAYER_ID, code, dyeId);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/cards/:code/dye/remove", (req, res) => {
    try {
      const code = getParam(req, "code");
      const result = removeDyeFromCardTx(db, DEFAULT_PLAYER_ID, code);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Albums (k!album / k!ka)
  router.post("/albums", (req, res) => {
    try {
      const name = typeof req.body?.name === "string" ? req.body.name : "";
      const theme = typeof req.body?.theme === "string" ? req.body.theme : "obsidian";
      const result = createAlbumTx(db, DEFAULT_PLAYER_ID, name, theme);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/albums/:id/slot", (req, res) => {
    try {
      const id = getParam(req, "id");
      const slotIndex = Number(req.body?.slotIndex);
      const cardCode = typeof req.body?.cardCode === "string" ? req.body.cardCode : "";
      const result = setAlbumSlotTx(db, DEFAULT_PLAYER_ID, id, slotIndex, cardCode);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/albums/:id/slot/clear", (req, res) => {
    try {
      const id = getParam(req, "id");
      const slotIndex = Number(req.body?.slotIndex);
      const result = clearAlbumSlotTx(db, DEFAULT_PLAYER_ID, id, slotIndex);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete("/albums/:id", (req, res) => {
    try {
      const id = getParam(req, "id");
      const result = deleteAlbumTx(db, DEFAULT_PLAYER_ID, id);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Black Market Auctions (k!bm)
  router.get("/blackmarket", (_req, res) => {
    try {
      const overview = getBlackMarketOverview(db);
      res.json({ ...overview, currentUserId: DEFAULT_PLAYER_ID });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/blackmarket/list", (req, res) => {
    try {
      const cardCode = typeof req.body?.cardCode === "string" ? req.body.cardCode : "";
      const startingBid = Number(req.body?.startingBid);
      const currency: BlackMarketCurrency =
        req.body?.currency === "tickets" ? "tickets" : "gold";
      const durationMinutes =
        req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : 60;
      const result = listCardOnBlackMarketTx(
        db,
        DEFAULT_PLAYER_ID,
        cardCode,
        startingBid,
        currency,
        durationMinutes
      );
      res.json({ ...result, overview: getBlackMarketOverview(db) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/blackmarket/spawn-burned", (req, res) => {
    try {
      const durationMinutes =
        req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : 60;
      const result = spawnBurnedCardAuctionTx(db, { durationMinutes });
      res.json({ ...result, overview: getBlackMarketOverview(db) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/blackmarket/bid", (req, res) => {
    try {
      const auctionId = typeof req.body?.auctionId === "string" ? req.body.auctionId : "";
      const amount = Number(req.body?.amount);
      const result = placeBlackMarketBidTx(db, DEFAULT_PLAYER_ID, auctionId, amount);
      res.json({ ...result, overview: getBlackMarketOverview(db) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Dating / Visit Minigame (k!visit)
  router.post("/date/start", (req, res) => {
    try {
      const cardCode = typeof req.body?.cardCode === "string" ? req.body.cardCode : "";
      const result = startDateVisitTx(db, DEFAULT_PLAYER_ID, cardCode);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/date/move", (req, res) => {
    try {
      const rawDir = typeof req.body?.direction === "string" ? req.body.direction : "";
      if (!["up", "down", "left", "right"].includes(rawDir)) {
        throw new EconomyError(400, "Direction must be up, down, left, or right.");
      }
      const result = moveDateVisitTx(db, DEFAULT_PLAYER_ID, rawDir as DateDirection);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/date/finish", (_req, res) => {
    try {
      const result = finishDateVisitTx(db, DEFAULT_PLAYER_ID);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Clans / Guilds (k!clan)
  router.get("/clans/leaderboard", (_req, res) => {
    try {
      const entries = getClanLeaderboard(db, 30);
      res.json({ entries, currentUserId: DEFAULT_PLAYER_ID });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get("/clans/:id", (req, res) => {
    try {
      const id = getParam(req, "id");
      const clan = getClanDetail(db, id);
      if (!clan) {
        throw new EconomyError(404, "Clan not found.");
      }
      res.json({ clan });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/clans/create", (req, res) => {
    try {
      const name = typeof req.body?.name === "string" ? req.body.name : "";
      const tag = typeof req.body?.tag === "string" ? req.body.tag : "";
      const result = createClanTx(db, DEFAULT_PLAYER_ID, name, tag);
      res.json({ ...result, leaderboard: getClanLeaderboard(db, 30) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/clans/join", (req, res) => {
    try {
      const query = typeof req.body?.query === "string" ? req.body.query : "";
      const result = joinClanTx(db, DEFAULT_PLAYER_ID, query);
      res.json({ ...result, leaderboard: getClanLeaderboard(db, 30) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/clans/leave", (_req, res) => {
    try {
      const result = leaveClanTx(db, DEFAULT_PLAYER_ID);
      res.json({ ...result, leaderboard: getClanLeaderboard(db, 30) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/clans/donate", (req, res) => {
    try {
      const amount = Number(req.body?.amount);
      const result = donateToClanTx(db, DEFAULT_PLAYER_ID, amount);
      res.json({ ...result, leaderboard: getClanLeaderboard(db, 30) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/clans/upgrade", (req, res) => {
    try {
      const perk = req.body?.perk === "drop" ? "drop" : "work";
      const result = upgradeClanPerkTx(db, DEFAULT_PLAYER_ID, perk);
      res.json({ ...result, leaderboard: getClanLeaderboard(db, 30) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Server Drops (no dropper priority)
  router.get("/server-drop", (_req, res) => {
    try {
      const slots = getActiveServerDropSlots(db, WEB_SERVER_DROP_CHANNEL_ID);
      res.json({ channelId: WEB_SERVER_DROP_CHANNEL_ID, slots });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/server-drop/trigger", (_req, res) => {
    try {
      const result = triggerServerDropTx(db, WEB_SERVER_DROP_CHANNEL_ID, {
        enforceCooldown: false,
      });
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post("/server-drop/claim", (req, res) => {
    try {
      const slotIndex = Number(req.body?.slotIndex);
      const expectedCode = typeof req.body?.cardCode === "string" ? req.body.cardCode : "";
      const result = attemptServerDropSlotTx(
        db,
        WEB_SERVER_DROP_CHANNEL_ID,
        DEFAULT_PLAYER_ID,
        slotIndex,
        expectedCode,
        { contestWindowMs: 0 }
      );
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });
}

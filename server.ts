import "dotenv/config";
import express from "express";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import { handleSafebooruSearchRequest } from "./src/server/artSearchProxy";
import { getSharedKageraDatabase } from "./src/server/db";
import { createDiscordAuthRouter } from "./src/server/discordAuth";
import { createEconomyRouter } from "./src/server/economyRoutes";
import { handleImageProxyRequest } from "./src/server/imageProxy";
import {
  DEFAULT_DISCORD_CLIENT_ID,
  DEFAULT_DISCORD_SERVER_INVITE,
  buildDiscordBotInviteUrl,
} from "./src/web/landing/data/links";

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

function resolvePublicDiscordClientId(): string {
  const explicit = (process.env.DISCORD_CLIENT_ID ?? "").trim();
  if (/^\d{17,20}$/.test(explicit)) return explicit;

  const token = (process.env.DISCORD_TOKEN ?? "").trim();
  if (token.includes(".")) {
    try {
      const decoded = Buffer.from(token.split(".")[0], "base64").toString("utf8").trim();
      if (/^\d{17,20}$/.test(decoded)) return decoded;
    } catch {
      // Fall through to default public client ID
    }
  }
  return DEFAULT_DISCORD_CLIENT_ID;
}

async function startServer() {
  const app = express();
  const db = getSharedKageraDatabase();

  app.use(express.json({ limit: "6mb" }));
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "kagera-bot",
      uptimeSec: Math.floor(process.uptime()),
      timestamp: Date.now(),
    });
  });
  app.get("/api/public-config", (_req, res) => {
    const clientId = resolvePublicDiscordClientId();
    const serverInviteUrl =
      (process.env.DISCORD_SERVER_INVITE ?? "").trim() || DEFAULT_DISCORD_SERVER_INVITE;
    res.json({
      clientId,
      botInviteUrl: buildDiscordBotInviteUrl(clientId),
      serverInviteUrl,
    });
  });
  app.use("/api", createDiscordAuthRouter(resolvePublicDiscordClientId));
  app.use("/api", createEconomyRouter(db));
  app.get("/api/image-proxy", handleImageProxyRequest);
  app.get("/api/art-search/safebooru", handleSafebooruSearchRequest);

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`KAGERA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start KAGERA server:", err);
  process.exit(1);
});

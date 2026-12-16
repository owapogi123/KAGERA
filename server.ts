import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import { handleSafebooruSearchRequest } from "./src/server/artSearchProxy";
import { getSharedKageraDatabase } from "./src/server/db";
import { createDiscordAuthRouter } from "./src/server/discordAuth";
import { handleImageProxyRequest } from "./src/server/imageProxy";
import { renderPrivacyPolicyHtml, renderTermsOfServiceHtml } from "./src/server/legalPages";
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

function createApiRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) hits.delete(ip);
      else hits.set(ip, recent);
    }
  }, windowMs);
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip =
      (typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
        : undefined) ||
      req.ip ||
      "unknown";
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: "Too many requests. Please slow down." });
      return;
    }
    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}

async function startServer() {
  const app = express();
  const db = getSharedKageraDatabase();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Strict HTTP security headers on every response
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (
      IS_PROD &&
      (req.secure ||
        (typeof req.headers["x-forwarded-proto"] === "string" &&
          req.headers["x-forwarded-proto"].split(",")[0]?.trim() === "https"))
    ) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  app.use(express.json({ limit: "64kb" }));

  // Sliding-window IP rate limiting for all API routes (120 req / 60s)
  app.use("/api", createApiRateLimiter(120, 60_000));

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
  app.get("/api/image-proxy", handleImageProxyRequest);
  app.get("/api/art-search/safebooru", handleSafebooruSearchRequest);

  // Explicitly reject any unknown /api/* route instead of falling through to SPA HTML
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  // Server-rendered legal pages for Discord App Verification & user reference
  app.get(["/terms", "/tos", "/terms-of-service"], (_req, res) => {
    res.type("html").send(renderTermsOfServiceHtml());
  });

  app.get(["/privacy", "/privacy-policy"], (_req, res) => {
    res.type("html").send(renderPrivacyPolicyHtml());
  });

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

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`KAGERA server running on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[KAGERA] Received ${signal}; checkpointing SQLite WAL and shutting down...`);
    httpServer.close(() => {
      try {
        db.pragma("wal_checkpoint(TRUNCATE)");
        db.close();
      } catch {
        // Ignore if already closed
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5_000).unref();
  };

  process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.once("SIGINT", () => gracefulShutdown("SIGINT"));
}

startServer().catch((err) => {
  console.error("Failed to start KAGERA server:", err);
  process.exit(1);
});

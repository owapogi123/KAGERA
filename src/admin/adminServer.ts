import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { openKageraDatabase } from "../server/db";
import { createCompressedDatabaseBackup } from "../server/dbBackupService";
import { EconomyError } from "../server/economyService";
import { CHARACTERS } from "../web/data/characters";
import { AURAS, FRAMES } from "../web/data/cosmetics";
import { ITEM_CATALOG } from "../web/engine/economy";
import {
  PRIMARY_KAGERA_GUILD_ID,
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGetGlobeMembers,
  adminGetTelemetryOverview,
  adminGrantCosmeticTx,
  adminInspectUser,
  adminListUsers,
  adminMintCardTx,
  adminRemoveCosmeticTx,
  adminResetCooldownsTx,
  validateAdminSecret,
  verifyAdminSecretTimingSafe,
} from "./adminService";

// Locked to localhost loopback (127.0.0.1) by default.
// Only binds 0.0.0.0 on cloud hosts (e.g. Wispbyte SERVER_PORT) when ENABLE_LIVE_ADMIN_WEB=true AND KAGERA_ADMIN_SECRET is set.
const LIVE_CLOUD_MODE = process.env.ENABLE_LIVE_ADMIN_WEB === "true";
const ADMIN_HOST = LIVE_CLOUD_MODE ? "0.0.0.0" : "127.0.0.1";
const rawAdminPort =
  Number(process.env.KAGERA_ADMIN_PORT) ||
  (LIVE_CLOUD_MODE ? Number(process.env.SERVER_PORT) : 0) ||
  3001;
const ADMIN_PORT = Math.max(1024, Math.min(65535, rawAdminPort));
const COOKIE_NAME = "kagera_founder_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

// Fail-closed startup guard: refuse to boot without a strong private passphrase in .env
let ADMIN_SECRET: string;
try {
  ADMIN_SECRET = validateAdminSecret(process.env.KAGERA_ADMIN_SECRET);
} catch (err) {
  console.error("\n[KAGERA Founder Admin] Startup blocked for your security:");
  console.error(`  ${err instanceof Error ? err.message : String(err)}`);
  console.error("\nAdd this line to your .env file (with your own secret passphrase):");
  console.error(`  KAGERA_ADMIN_SECRET=${crypto.randomBytes(18).toString("base64url")}\n`);
  process.exit(1);
}

const SESSION_SIGNING_KEY = crypto.randomBytes(32);

function signSessionToken(expiresAt: number): string {
  const payload = `${expiresAt}.${crypto.randomBytes(12).toString("hex")}`;
  const sig = crypto.createHmac("sha256", SESSION_SIGNING_KEY).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

function verifySessionToken(rawCookie: string | undefined): boolean {
  if (!rawCookie) return false;
  const match = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`).exec(rawCookie);
  if (!match) return false;
  const parts = decodeURIComponent(match[1]).split(".");
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expectedSig = crypto
    .createHmac("sha256", SESSION_SIGNING_KEY)
    .update(`${expStr}.${nonce}`)
    .digest("hex");
  return verifyAdminSecretTimingSafe(sig, expectedSig);
}

// Brute-force lockout on login attempts (5 failures -> 5 min lockout)
let failedLogins = 0;
let lockedUntil = 0;

const db = openKageraDatabase(process.env.KAGERA_DB_PATH);
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));

// Strict security headers on every response (allows local NASA Earth textures & Discord CDN avatars)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (!req.path.startsWith("/assets/")) {
    res.setHeader("Cache-Control", "no-store");
  }
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.discordapp.com https://media.discordapp.net; connect-src 'self'; frame-ancestors 'none'"
  );
  next();
});

// Serve bundled NASA Blue Marble satellite Earth textures locally (0 external CDN dependencies!)
const ADMIN_ASSETS_DIR = path.resolve(process.cwd(), "public", "admin");
app.use("/assets", express.static(ADMIN_ASSETS_DIR, { maxAge: "7d" }));

function requireFounderAuth(req: Request, res: Response, next: NextFunction): void {
  if (!verifySessionToken(req.headers.cookie)) {
    res.status(401).json({ error: "Founder session required. Please sign in." });
    return;
  }
  if (req.method !== "GET" && req.headers["x-admin-csrf"] !== "1") {
    res.status(403).json({ error: "Missing CSRF header." });
    return;
  }
  next();
}

// ---- OAuth 2.0 (Google / Gmail & GitHub) Fail-Closed Founder Allowlist ----
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID?.trim() || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET?.trim() || "";
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID?.trim() || "";
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET?.trim() || "";
const ADMIN_PUBLIC_URL = process.env.ADMIN_PUBLIC_URL?.trim().replace(/\/+$/, "") || "";

const ALLOWED_EMAILS = new Set(
  (process.env.ADMIN_ALLOWED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);
const ALLOWED_GITHUB_USERS = new Set(
  (process.env.ADMIN_ALLOWED_GITHUB || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

const pendingOAuthStates = new Map<string, { provider: "google" | "github"; expiresAt: number }>();

function resolveBaseOrigin(req: Request): string {
  if (ADMIN_PUBLIC_URL) return ADMIN_PUBLIC_URL;
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "http").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || `127.0.0.1:${ADMIN_PORT}`)
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

function createOAuthState(provider: "google" | "github"): string {
  const now = Date.now();
  for (const [k, v] of pendingOAuthStates) {
    if (v.expiresAt < now) pendingOAuthStates.delete(k);
  }
  const state = crypto.randomBytes(18).toString("hex");
  pendingOAuthStates.set(state, { provider, expiresAt: now + 10 * 60 * 1000 });
  return state;
}

function consumeOAuthState(state: string, provider: "google" | "github"): boolean {
  const entry = pendingOAuthStates.get(state);
  if (!entry) return false;
  pendingOAuthStates.delete(state);
  return entry.provider === provider && Date.now() <= entry.expiresAt;
}

function issueFounderSessionCookie(res: Response): void {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const token = signSessionToken(expiresAt);
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  );
}

// ---- Auth Routes ----
app.get("/api/admin/session", (req: Request, res: Response) => {
  const baseOrigin = resolveBaseOrigin(req);
  res.json({
    authenticated: verifySessionToken(req.headers.cookie),
    oauth: {
      googleConfigured: Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && ALLOWED_EMAILS.size > 0),
      githubConfigured: Boolean(
        GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET && (ALLOWED_GITHUB_USERS.size > 0 || ALLOWED_EMAILS.size > 0)
      ),
      googleCallbackUrl: `${baseOrigin}/api/admin/auth/google/callback`,
      githubCallbackUrl: `${baseOrigin}/api/admin/auth/github/callback`,
    },
  });
});

app.post("/api/admin/login", (req: Request, res: Response) => {
  const now = Date.now();
  if (now < lockedUntil) {
    const secs = Math.ceil((lockedUntil - now) / 1000);
    res.status(429).json({ error: `Too many failed attempts. Locked for ${secs}s.` });
    return;
  }
  const provided = typeof req.body?.secret === "string" ? req.body.secret.trim() : "";
  if (!verifyAdminSecretTimingSafe(provided, ADMIN_SECRET)) {
    failedLogins += 1;
    if (failedLogins >= 5) {
      lockedUntil = now + 5 * 60 * 1000;
      failedLogins = 0;
    }
    res.status(401).json({ error: "Invalid Founder Admin passphrase." });
    return;
  }
  failedLogins = 0;
  lockedUntil = 0;
  issueFounderSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/admin/auth/google", (req: Request, res: Response) => {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || ALLOWED_EMAILS.size === 0) {
    res.redirect("/?auth_error=" + encodeURIComponent("Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and ADMIN_ALLOWED_EMAILS in .env first."));
    return;
  }
  const state = createOAuthState("google");
  const redirectUri = `${resolveBaseOrigin(req)}/api/admin/auth/google/callback`;
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  res.redirect(url.toString());
});

app.get("/api/admin/auth/google/callback", async (req: Request, res: Response) => {
  try {
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    if (!code || !consumeOAuthState(state, "google")) {
      res.redirect("/?auth_error=" + encodeURIComponent("Google sign-in state expired. Try again."));
      return;
    }
    const redirectUri = `${resolveBaseOrigin(req)}/api/admin/auth/google/callback`;
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenRes.ok || !tokenJson.access_token) {
      res.redirect("/?auth_error=" + encodeURIComponent("Google token exchange failed."));
      return;
    }
    const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const profile = (await userRes.json()) as { email?: string; email_verified?: boolean };
    const email = (profile.email || "").trim().toLowerCase();
    if (!profile.email_verified || !email || !ALLOWED_EMAILS.has(email)) {
      res.redirect("/?auth_error=" + encodeURIComponent("Unauthorized Gmail account. Add your email to ADMIN_ALLOWED_EMAILS in .env."));
      return;
    }
    issueFounderSessionCookie(res);
    res.redirect("/");
  } catch {
    res.redirect("/?auth_error=" + encodeURIComponent("Google sign-in failed. Please retry."));
  }
});

app.get("/api/admin/auth/github", (req: Request, res: Response) => {
  if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET || (ALLOWED_GITHUB_USERS.size === 0 && ALLOWED_EMAILS.size === 0)) {
    res.redirect("/?auth_error=" + encodeURIComponent("Configure GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, and ADMIN_ALLOWED_GITHUB in .env first."));
    return;
  }
  const state = createOAuthState("github");
  const redirectUri = `${resolveBaseOrigin(req)}/api/admin/auth/github/callback`;
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", GITHUB_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "read:user user:email");
  url.searchParams.set("state", state);
  res.redirect(url.toString());
});

app.get("/api/admin/auth/github/callback", async (req: Request, res: Response) => {
  try {
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    if (!code || !consumeOAuthState(state, "github")) {
      res.redirect("/?auth_error=" + encodeURIComponent("GitHub sign-in state expired. Try again."));
      return;
    }
    const redirectUri = `${resolveBaseOrigin(req)}/api/admin/auth/github/callback`;
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenRes.ok || !tokenJson.access_token) {
      res.redirect("/?auth_error=" + encodeURIComponent("GitHub token exchange failed."));
      return;
    }
    const ghHeaders = {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "KageraFounderAdmin",
    };
    const userRes = await fetch("https://api.github.com/user", { headers: ghHeaders });
    const ghUser = (await userRes.json()) as { login?: string; email?: string | null };
    const login = (ghUser.login || "").trim().toLowerCase();

    let authorized = Boolean(login && ALLOWED_GITHUB_USERS.has(login));
    if (!authorized && ALLOWED_EMAILS.size > 0) {
      const emailsRes = await fetch("https://api.github.com/user/emails", { headers: ghHeaders });
      const emails = (await emailsRes.json()) as Array<{ email?: string; verified?: boolean }>;
      if (Array.isArray(emails)) {
        authorized = emails.some(
          (e) => e.verified && e.email && ALLOWED_EMAILS.has(e.email.trim().toLowerCase())
        );
      }
    }
    if (!authorized) {
      res.redirect("/?auth_error=" + encodeURIComponent("Unauthorized GitHub account. Add your handle to ADMIN_ALLOWED_GITHUB in .env."));
      return;
    }
    issueFounderSessionCookie(res);
    res.redirect("/");
  } catch {
    res.redirect("/?auth_error=" + encodeURIComponent("GitHub sign-in failed. Please retry."));
  }
});

app.post("/api/admin/logout", requireFounderAuth, (_req: Request, res: Response) => {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

// ---- Telemetry, Globe & Catalog Routes ----
app.get("/api/admin/telemetry", requireFounderAuth, (req: Request, res: Response) => {
  const guildId = typeof req.query.guildId === "string" ? req.query.guildId : undefined;
  res.json(adminGetTelemetryOverview(db, Date.now(), guildId));
});

app.get("/api/admin/globe", requireFounderAuth, (req: Request, res: Response) => {
  const q = String(req.query.q ?? "");
  const guildId = typeof req.query.guildId === "string" ? req.query.guildId : undefined;
  res.json({ members: adminGetGlobeMembers(db, q, 300, guildId) });
});

app.get("/api/admin/catalog", requireFounderAuth, (_req: Request, res: Response) => {
  res.json({
    items: ITEM_CATALOG.map((i) => ({ slug: i.slug, name: i.name, category: i.category })),
    frames: FRAMES.filter((f) => f.id !== "common_silver").map((f) => ({
      id: f.id,
      name: f.name,
      maxGlobalSupply: f.maxGlobalSupply ?? null,
    })),
    auras: AURAS.filter((a) => a.id !== "none").map((a) => ({ id: a.id, name: a.name })),
    characterCount: CHARACTERS.length,
  });
});

app.get("/api/admin/characters", requireFounderAuth, (req: Request, res: Response) => {
  const q = String(req.query.q ?? "").trim().toLowerCase();
  const matches = q
    ? CHARACTERS.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.series.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q)
      ).slice(0, 30)
    : CHARACTERS.slice(0, 30);
  res.json({
    characters: matches.map((c) => ({
      id: c.id,
      name: c.name,
      series: c.series,
      tier: c.popularityTier ?? "unpopular",
    })),
  });
});

app.get("/api/admin/users", requireFounderAuth, (req: Request, res: Response) => {
  const q = String(req.query.q ?? "");
  res.json({ users: adminListUsers(db, q, 50) });
});

app.get("/api/admin/user/:userId", requireFounderAuth, (req: Request, res: Response) => {
  try {
    const uid = String(req.params.userId ?? "");
    const state = adminInspectUser(db, uid);
    res.json({
      userId: uid,
      cardCount: state.cards.length,
      cosmeticCount: state.cosmeticInstances.length,
      inventory: state.inventory,
      cosmetics: state.cosmeticInstances.slice(0, 40),
    });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Failed to inspect user." });
  }
});

app.get("/api/admin/audit", requireFounderAuth, (_req: Request, res: Response) => {
  res.json({ entries: adminGetAuditLog(db, 80) });
});

// ---- Mutating Founder Actions ----
app.post("/api/admin/item", requireFounderAuth, (req: Request, res: Response) => {
  try {
    const { targetUserId, itemSlug, mode, amount, reason } = req.body ?? {};
    const result = adminAdjustItemTx(db, {
      targetUserId: String(targetUserId ?? ""),
      itemSlug: String(itemSlug ?? ""),
      mode: mode === "set" ? "set" : mode === "remove" ? "remove" : "add",
      amount: Number(amount),
      actor: "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Action failed." });
  }
});

app.post("/api/admin/mint-card", requireFounderAuth, (req: Request, res: Response) => {
  try {
    const { targetUserId, characterQuery, stars, reason } = req.body ?? {};
    const result = adminMintCardTx(db, {
      targetUserId: String(targetUserId ?? ""),
      characterQuery: String(characterQuery ?? ""),
      stars: Number(stars ?? 5),
      actor: "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Mint failed." });
  }
});

app.post("/api/admin/grant-cosmetic", requireFounderAuth, (req: Request, res: Response) => {
  try {
    const { targetUserId, type, presetQuery, reason } = req.body ?? {};
    const result = adminGrantCosmeticTx(db, {
      targetUserId: String(targetUserId ?? ""),
      type: type === "aura" ? "aura" : "frame",
      presetQuery: String(presetQuery ?? ""),
      actor: "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Grant failed." });
  }
});

app.post("/api/admin/remove-cosmetic", requireFounderAuth, (req: Request, res: Response) => {
  try {
    const { targetUserId, type, presetQuery, reason } = req.body ?? {};
    const result = adminRemoveCosmeticTx(db, {
      targetUserId: String(targetUserId ?? ""),
      type: type === "aura" ? "aura" : "frame",
      instanceOrPreset: String(presetQuery ?? ""),
      actor: "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Remove failed." });
  }
});

app.post("/api/admin/reset-cooldowns", requireFounderAuth, (req: Request, res: Response) => {
  try {
    const { targetUserId, reason } = req.body ?? {};
    const result = adminResetCooldownsTx(db, {
      targetUserId: String(targetUserId ?? ""),
      actor: "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Reset failed." });
  }
});

app.post("/api/admin/backup", requireFounderAuth, async (_req: Request, res: Response) => {
  try {
    const backup = await createCompressedDatabaseBackup(db);
    res.json({
      ok: true,
      filename: backup.filename,
      compressedKb: Number((backup.compressedBytes / 1024).toFixed(1)),
      userCount: backup.userCount,
      cardCount: backup.cardCount,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Backup failed." });
  }
});

// ---- KAGERA Tactile Hardware Bento + WebGL Photorealistic 3D Earth Command Console ----
const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>KAGERA · Founder Command</title>
<style>
  :root {
    --void: #030406;
    --card-core: rgba(9, 11, 14, 0.84);
    --line: rgba(255, 255, 255, 0.09);
    --line-hi: rgba(255, 255, 255, 0.17);
    --text: #f3f5f8;
    --muted: #8b95a5;
    --crimson: #d92638;
    --amber: #df6b24;
    --gold: #e8bc54;
    --jade: #35d499;
    --pine: #1e9e68;
    --olive: #9fb852;
    --mono: 'JetBrains Mono', 'Cascadia Mono', Consolas, monospace;
    --sans: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    width: 100%;
    height: 100%;
    background: var(--void);
    color: var(--text);
    font-family: var(--sans);
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }

  /* Full-Bleed Deep Space + WebGL Photorealistic 3D Earth Stage */
  .earth-viewport {
    position: fixed;
    inset: 0;
    z-index: 0;
    background: radial-gradient(ellipse 68% 72% at 50% 52%, #131b26 0%, #070a0f 58%, #020305 100%);
    transition: opacity 0.5s var(--ease), filter 0.5s var(--ease);
  }
  .earth-viewport.dimmed {
    opacity: 0.16;
    filter: saturate(0.55) blur(4px);
  }
  #spaceCanvas, #earthWebGL, #earthOverlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  #earthOverlay { cursor: grab; }
  #earthOverlay:active { cursor: grabbing; }

  /* =========================================================================
     KAGERA TACTILE HARDWARE BENTO CARDS (Soft Ambient Edge Glows · 26px Radius)
     ========================================================================= */
  .bento {
    position: relative;
    border-radius: 26px;
    background: var(--card-core);
    border: 1px solid var(--line);
    backdrop-filter: blur(22px);
    -webkit-backdrop-filter: blur(22px);
    overflow: hidden;
    box-shadow:
      0 22px 54px rgba(0, 0, 0, 0.58),
      inset 0 1px 0 rgba(255, 255, 255, 0.10);
    transition: transform 0.35s var(--ease), border-color 0.3s var(--ease), box-shadow 0.35s var(--ease);
  }
  .bento:hover {
    border-color: rgba(255, 255, 255, 0.18);
  }
  .bento.interactive:hover {
    transform: translateY(-2px);
    box-shadow: 0 28px 60px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.16);
  }

  /* Velvety Ambient Inner-Edge Light Pools (Strictly KAGERA Palette — Zero Neon Slop!) */
  .bento.glow-crimson {
    background:
      radial-gradient(115% 65% at 50% -8%, rgba(217, 38, 56, 0.44) 0%, rgba(120, 16, 30, 0.12) 48%, transparent 72%),
      radial-gradient(110% 55% at 50% 108%, rgba(217, 38, 56, 0.24) 0%, transparent 64%),
      rgba(9, 8, 11, 0.86);
    border-color: rgba(235, 92, 112, 0.22);
  }
  .bento.glow-copper {
    background:
      radial-gradient(125% 75% at 50% 112%, rgba(223, 107, 36, 0.56) 0%, rgba(145, 56, 14, 0.22) 52%, transparent 78%),
      radial-gradient(100% 50% at 50% -10%, rgba(168, 66, 20, 0.26) 0%, transparent 65%),
      rgba(12, 8, 6, 0.86);
    border-color: rgba(242, 148, 82, 0.24);
  }
  .bento.glow-jade {
    background:
      radial-gradient(115% 65% at 50% -10%, rgba(30, 158, 104, 0.46) 0%, rgba(16, 78, 52, 0.14) 50%, transparent 74%),
      radial-gradient(115% 60% at 50% 110%, rgba(159, 184, 82, 0.34) 0%, transparent 68%),
      rgba(7, 11, 9, 0.86);
    border-color: rgba(88, 214, 154, 0.22);
  }
  .bento.glow-forest {
    background:
      radial-gradient(130% 60% at 50% 108%, rgba(24, 128, 88, 0.36) 0%, rgba(10, 52, 38, 0.16) 54%, transparent 78%),
      radial-gradient(110% 45% at 50% -8%, rgba(22, 108, 76, 0.28) 0%, transparent 68%),
      rgba(6, 11, 10, 0.88);
    border-color: rgba(68, 184, 138, 0.20);
  }
  .bento.glow-gold {
    background:
      radial-gradient(115% 65% at 0% 0%, rgba(178, 198, 78, 0.36) 0%, rgba(92, 110, 34, 0.12) 48%, transparent 74%),
      radial-gradient(105% 65% at 100% 100%, rgba(232, 188, 84, 0.22) 0%, transparent 68%),
      rgba(10, 11, 8, 0.86);
    border-color: rgba(228, 194, 96, 0.22);
  }
  .bento.glow-obsidian {
    background:
      radial-gradient(120% 50% at 50% -12%, rgba(255, 255, 255, 0.07) 0%, transparent 62%),
      rgba(10, 12, 16, 0.84);
    border-color: rgba(255, 255, 255, 0.11);
  }

  .bento-pad { padding: 18px 20px; }
  .bento-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }
  .bento-title {
    font-size: 14.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: rgba(245, 248, 252, 0.94);
    line-height: 1.2;
  }
  .bento-sub {
    font-size: 11px;
    color: rgba(210, 220, 232, 0.56);
    margin-top: 3px;
  }
  .bento-orb-btn {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.09);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: rgba(255, 255, 255, 0.82);
    display: grid;
    place-items: center;
    font-size: 12px;
    flex-shrink: 0;
    cursor: pointer;
    transition: background 0.2s var(--ease), transform 0.2s var(--ease);
  }
  .bento-orb-btn:hover { background: rgba(255, 255, 255, 0.18); transform: scale(1.06); }

  .dot-readout {
    display: inline-flex;
    align-items: flex-end;
    gap: 8px;
    line-height: 1;
  }
  .dot-unit {
    font-size: 11.5px;
    font-weight: 500;
    color: rgba(235, 240, 248, 0.64);
    padding-bottom: 2px;
  }

  /* Glossy Liquid-Glass Login Gate (Floating over Live 3D Earth!) */
  .login-stage {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: radial-gradient(circle at 50% 48%, rgba(8, 12, 18, 0.28), rgba(2, 4, 7, 0.72) 75%);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .gloss-login {
    position: relative;
    width: 100%;
    max-width: 392px;
    padding: 46px 28px 34px;
    border-radius: 34px;
    background:
      linear-gradient(155deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0.03) 26%, rgba(10, 13, 18, 0.68) 62%, rgba(7, 9, 13, 0.84) 100%);
    border: 1px solid rgba(255, 255, 255, 0.18);
    backdrop-filter: blur(40px) saturate(145%);
    -webkit-backdrop-filter: blur(40px) saturate(145%);
    box-shadow:
      0 34px 80px rgba(0, 0, 0, 0.72),
      inset 0 1px 0 rgba(255, 255, 255, 0.30),
      inset 0 -1px 0 rgba(255, 255, 255, 0.08);
    overflow: hidden;
    animation: fadeUp 0.55s var(--ease) both;
  }
  .gloss-login::before {
    content: "";
    position: absolute;
    inset: -30% -20% auto -20%;
    height: 62%;
    background: radial-gradient(ellipse at 50% 0%, rgba(255, 255, 255, 0.16), transparent 68%);
    pointer-events: none;
  }
  .gloss-title {
    margin: 0;
    text-align: center;
    font-size: 27px;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: #ffffff;
  }
  .gloss-sub {
    text-align: center;
    font-size: 13px;
    color: rgba(232, 238, 246, 0.58);
    margin: 7px 0 30px;
  }
  .gloss-input-pill {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 8px 8px 20px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.055);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10);
    transition: border-color 0.24s var(--ease), background 0.24s var(--ease), box-shadow 0.24s var(--ease);
  }
  .gloss-input-pill:focus-within {
    background: rgba(255, 255, 255, 0.085);
    border-color: rgba(53, 212, 153, 0.55);
    box-shadow: 0 0 0 3px rgba(53, 212, 153, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }
  .gloss-input-col { flex: 1; min-width: 0; }
  .gloss-input-lbl {
    display: block;
    font-size: 10px;
    font-weight: 500;
    color: rgba(232, 238, 246, 0.52);
    margin: 0 0 2px;
    letter-spacing: 0.02em;
    text-transform: none;
    font-family: var(--sans);
  }
  .gloss-input-pill input {
    width: 100%;
    padding: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    color: #ffffff;
    font-size: 13.5px;
    font-weight: 500;
    outline: none;
    box-shadow: none !important;
  }
  .gloss-go-btn {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    border: none;
    background: linear-gradient(135deg, #35d499 0%, #1ea86e 100%);
    color: #04150d;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    box-shadow: 0 6px 18px rgba(53, 212, 153, 0.36);
    transition: transform 0.22s var(--ease), filter 0.22s var(--ease);
  }
  .gloss-go-btn:hover { transform: scale(1.06); filter: brightness(1.08); }
  .gloss-go-btn:active { transform: scale(0.96); }
  .gloss-or {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 20px 6px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.12em;
    color: rgba(232, 238, 246, 0.42);
  }
  .gloss-or::before, .gloss-or::after {
    content: "";
    flex: 1;
    height: 1px;
    background: rgba(255, 255, 255, 0.10);
  }
  .gloss-oauth-btn {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 9px 9px 18px;
    margin-bottom: 12px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.055);
    border: 1px solid rgba(255, 255, 255, 0.13);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10);
    color: rgba(243, 246, 250, 0.92);
    font-family: var(--sans);
    font-size: 13.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.24s var(--ease), border-color 0.24s var(--ease), transform 0.22s var(--ease);
  }
  .gloss-oauth-btn:hover {
    background: rgba(255, 255, 255, 0.10);
    border-color: rgba(255, 255, 255, 0.24);
    transform: translateY(-1px);
  }
  .gloss-oauth-left { display: inline-flex; align-items: center; gap: 12px; }
  .gloss-arrow-orb {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.10);
    display: grid;
    place-items: center;
    color: rgba(243, 246, 250, 0.78);
    transition: background 0.22s var(--ease), transform 0.22s var(--ease);
  }
  .gloss-oauth-btn:hover .gloss-arrow-orb { background: rgba(255, 255, 255, 0.16); transform: translateX(2px); }
  .gloss-oauth-hint {
    display: none;
    margin-top: 10px;
    padding: 12px 14px;
    border-radius: 16px;
    background: rgba(12, 16, 23, 0.88);
    border: 1px solid rgba(232, 188, 84, 0.34);
    font-family: var(--mono);
    font-size: 10.5px;
    line-height: 1.55;
    color: rgba(235, 240, 248, 0.85);
    word-break: break-all;
  }
  .gloss-footer {
    text-align: center;
    margin-top: 20px;
    font-size: 11.5px;
    color: rgba(232, 238, 246, 0.44);
  }
  .gloss-footer b { color: rgba(243, 246, 250, 0.82); font-weight: 600; }

  /* Custom Frosted-Glass Dropdowns (Replaces ALL Native OS Select Popups!) */
  .kselect-native-hidden {
    position: absolute !important;
    width: 1px !important;
    height: 1px !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
  .kselect { position: relative; width: 100%; }
  .kselect.pill-scope { width: auto; min-width: 158px; max-width: 224px; }
  .kselect-trigger {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    border-radius: 14px;
    background: rgba(8, 11, 16, 0.84);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
    color: var(--text);
    font-family: var(--sans);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    transition: border-color 0.22s var(--ease), background 0.22s var(--ease), box-shadow 0.22s var(--ease);
  }
  .kselect-trigger:hover {
    background: rgba(16, 20, 28, 0.92);
    border-color: rgba(255, 255, 255, 0.26);
  }
  .kselect.open .kselect-trigger {
    border-color: rgba(232, 188, 84, 0.62);
    box-shadow: 0 0 0 3px rgba(232, 188, 84, 0.14);
  }
  .kselect.pill-scope .kselect-trigger {
    padding: 6px 12px 6px 14px;
    border-radius: 999px;
    background: rgba(12, 15, 21, 0.88);
    border-color: rgba(232, 188, 84, 0.36);
    color: var(--gold);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
  }
  .kselect-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kselect-chev {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    opacity: 0.72;
    transition: transform 0.26s var(--ease);
  }
  .kselect.open .kselect-chev { transform: rotate(180deg); opacity: 1; }
  .kselect-menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    min-width: 100%;
    max-width: 340px;
    max-height: 256px;
    overflow-y: auto;
    padding: 6px;
    border-radius: 18px;
    background: rgba(11, 14, 20, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.16);
    backdrop-filter: blur(28px) saturate(140%);
    -webkit-backdrop-filter: blur(28px) saturate(140%);
    box-shadow: 0 22px 50px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.12);
    z-index: 120;
    opacity: 0;
    transform: translateY(-6px) scale(0.97);
    pointer-events: none;
    transition: opacity 0.22s var(--ease), transform 0.26s var(--ease);
  }
  .kselect.open .kselect-menu {
    opacity: 1;
    transform: translateY(0) scale(1);
    pointer-events: auto;
  }
  .kselect-menu::-webkit-scrollbar { width: 5px; }
  .kselect-menu::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.16); border-radius: 999px; }
  .kselect-opt {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 11px;
    border: none;
    border-radius: 11px;
    background: transparent;
    color: rgba(238, 242, 248, 0.86);
    font-family: var(--sans);
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    transition: background 0.16s var(--ease), color 0.16s var(--ease);
  }
  .kselect.pill-scope .kselect-opt { font-family: var(--mono); font-size: 11px; }
  .kselect-opt:hover { background: rgba(255, 255, 255, 0.08); color: #ffffff; }
  .kselect-opt.active {
    background: rgba(232, 188, 84, 0.14);
    color: var(--gold);
    font-weight: 700;
  }
  .kselect-check { font-size: 11px; color: var(--gold); flex-shrink: 0; }

  /* Realistic SVG Live Telemetry Animations */
  @keyframes sonarPulse {
    0% { transform: scale(0.85); opacity: 0.55; }
    60% { transform: scale(1.65); opacity: 0.08; }
    100% { transform: scale(0.85); opacity: 0.55; }
  }
  @keyframes sparkDraw {
    from { stroke-dashoffset: 360; }
    to { stroke-dashoffset: 0; }
  }
  @keyframes dotFrontierGlow {
    0%, 100% { transform: scale(1); filter: brightness(1); }
    50% { transform: scale(1.38); filter: brightness(1.45); }
  }
  @keyframes barGrow {
    from { transform: scaleY(0); }
    to { transform: scaleY(1); }
  }
  .spark-path-anim {
    stroke-dasharray: 360;
    stroke-dashoffset: 0;
    animation: sparkDraw 0.9s var(--ease) both;
  }
  .orb-sonar {
    transform-box: fill-box;
    transform-origin: center;
    animation: sonarPulse 2.4s ease-in-out infinite;
  }
  .dot-eq i.frontier { animation: dotFrontierGlow 1.9s ease-in-out infinite; }
  .div-bar-up { transform-box: fill-box; transform-origin: bottom; animation: barGrow 0.65s var(--ease) both; }
  .div-bar-dn { transform-box: fill-box; transform-origin: top; animation: barGrow 0.65s var(--ease) both; }
  .kagera-emblem {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    font-weight: 800;
    font-size: 16px;
    letter-spacing: 0.08em;
    color: var(--text);
  }
  .kagera-seal {
    width: 30px;
    height: 30px;
    border-radius: 10px;
    background: linear-gradient(135deg, #d92638 0%, #df6b24 100%);
    display: grid;
    place-items: center;
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 900;
    color: #fff;
    box-shadow: 0 6px 18px rgba(217, 38, 56, 0.38);
  }
  .live-dot {
    width: 7px; height: 7px; border-radius: 50%; background: var(--jade);
    box-shadow: 0 0 10px var(--jade);
    animation: pulseSoft 2.2s infinite;
  }
  .live-dot.off { background: var(--crimson); box-shadow: 0 0 10px var(--crimson); }

  /* Main App Shell */
  .hud-shell {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: flex;
    flex-direction: column;
    pointer-events: none;
    padding: 14px 20px 14px;
  }
  .hud-shell > * { pointer-events: auto; }

  /* Floating Top Bar */
  .top-header {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 14px;
    padding: 2px 2px 12px;
    flex-shrink: 0;
  }
  .brand-lockup { display: flex; align-items: center; gap: 11px; white-space: nowrap; }
  .brand-sub { font-family: var(--mono); font-size: 9.5px; letter-spacing: 0.12em; color: var(--muted); text-transform: uppercase; margin-top: 2px; }
  .guild-scope-select {
    width: auto;
    min-width: 148px;
    max-width: 210px;
    padding: 5px 11px;
    border-radius: 999px;
    background: rgba(14, 17, 23, 0.88);
    border: 1px solid rgba(232, 188, 84, 0.34);
    color: var(--gold);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }

  /* Smooth Sliding Tactile Pill Navigation */
  .nav-pills {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-self: center;
    gap: 2px;
    padding: 4px;
    border-radius: 999px;
    background: rgba(11, 13, 17, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(20px);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
  }
  .nav-slider {
    position: absolute;
    top: 4px; left: 4px; bottom: 4px;
    border-radius: 999px;
    background: linear-gradient(135deg, rgba(217, 38, 56, 0.34), rgba(223, 107, 36, 0.28));
    border: 1px solid rgba(242, 168, 108, 0.45);
    pointer-events: none;
    transition: transform 0.38s var(--ease), width 0.38s var(--ease);
    z-index: 0;
  }
  .nav-btn {
    position: relative;
    z-index: 1;
    background: transparent;
    border: none;
    color: var(--muted);
    font-family: var(--sans);
    font-size: 12px;
    font-weight: 600;
    padding: 7px 17px;
    border-radius: 999px;
    cursor: pointer;
    transition: color 0.25s var(--ease);
    white-space: nowrap;
  }
  .nav-btn:hover { color: var(--text); }
  .nav-btn.active { color: #ffffff; }

  /* Single-Line Wispbyte Top Telemetry Pill Strip */
  .top-telemetry {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 6px 12px 6px 16px;
    border-radius: 999px;
    background: rgba(11, 13, 17, 0.80);
    border: 1px solid rgba(255, 255, 255, 0.11);
    backdrop-filter: blur(20px);
    white-space: nowrap;
  }
  .tele-chip { display: inline-flex; align-items: baseline; gap: 5px; font-family: var(--mono); font-size: 12px; white-space: nowrap; }
  .tele-chip .k { font-size: 9px; color: var(--muted); letter-spacing: 0.1em; }
  .tele-chip .v { font-weight: 700; color: var(--text); }
  .tele-chip .v.jade { color: var(--jade); }
  .tele-chip .v.amber { color: var(--amber); }
  .tele-sep { width: 1px; height: 14px; background: rgba(255, 255, 255, 0.12); }

  /* Stage Views */
  .stage-main { flex: 1; min-height: 0; position: relative; pointer-events: none; }
  .tab-view { position: absolute; inset: 0; display: none; pointer-events: none; }
  .tab-view.active { display: flex; animation: viewFade 0.42s var(--ease) both; }
  .tab-view.active .stagger { animation: fadeUp 0.48s var(--ease) both; }
  .tab-view.active .stagger:nth-child(2) { animation-delay: 50ms; }
  .tab-view.active .stagger:nth-child(3) { animation-delay: 100ms; }
  .tab-view.active .stagger:nth-child(4) { animation-delay: 150ms; }
  .tab-view.active .stagger:nth-child(5) { animation-delay: 200ms; }
  .tab-view.active .stagger:nth-child(6) { animation-delay: 250ms; }

  /* TAB 1: COMMAND SCREEN (Floating Bento Rails + Giant Center WebGL 3D Earth) */
  .command-layout {
    width: 100%;
    height: 100%;
    display: grid;
    grid-template-columns: 336px 1fr 352px;
    gap: 16px;
    pointer-events: none;
  }
  .rail { display: flex; flex-direction: column; gap: 14px; min-height: 0; pointer-events: auto; }
  .rail-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .rail-grow { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .rail-grow-body { flex: 1; min-height: 0; overflow-y: auto; }

  .center-stage {
    position: relative;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    padding: 2px 0 4px;
  }
  .globe-pill {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 6px 14px;
    border-radius: 999px;
    background: rgba(10, 13, 18, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.11);
    backdrop-filter: blur(16px);
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--muted);
  }
  .globe-pill b { color: var(--gold); }

  /* Bottom Floating Selected Member Bento Pill */
  .member-spotlight {
    pointer-events: auto;
    width: 100%;
    max-width: 530px;
    padding: 13px 18px;
    border-radius: 26px;
    display: grid;
    grid-template-columns: 50px 1fr auto;
    align-items: center;
    gap: 14px;
  }
  .spot-av {
    width: 50px; height: 50px; border-radius: 50%;
    border: 2px solid var(--gold);
    background: #141923;
    overflow: hidden; display: grid; place-items: center;
    font-family: var(--mono); font-weight: 800; color: var(--gold); font-size: 15px;
  }
  .spot-av img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .spot-name { font-size: 14.5px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
  .spot-id {
    font-family: var(--mono); font-size: 10px; color: var(--gold);
    background: rgba(232, 188, 84, 0.14); border: 1px solid rgba(232, 188, 84, 0.34);
    padding: 2px 8px; border-radius: 999px; cursor: pointer;
  }
  .spot-meta { font-family: var(--mono); font-size: 10.5px; color: var(--muted); margin-top: 4px; display: flex; flex-wrap: wrap; gap: 10px; }
  .spot-meta span b { color: var(--text); font-weight: 600; }

  /* Micro Visual Elements inside Bento Cards */
  .hbar-row { display: grid; grid-template-columns: 56px 1fr 34px; align-items: center; gap: 8px; margin-bottom: 7px; }
  .hbar-lbl { font-family: var(--mono); font-size: 10px; color: var(--muted); }
  .hbar-track { height: 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .hbar-fill { height: 100%; border-radius: 999px; transition: width 0.65s var(--ease); }
  .hbar-val { font-family: var(--mono); font-size: 10.5px; text-align: right; color: var(--text); }

  .dot-eq { display: flex; align-items: center; gap: 5px; margin-top: 14px; }
  .dot-eq i { width: 6px; height: 6px; border-radius: 50%; display: block; transition: opacity 0.3s ease; }

  /* Sub-Tab Bento Workspaces (Players / Controls / Server & Audit) */
  .subtab-scroll {
    width: 100%;
    height: 100%;
    overflow-y: auto;
    pointer-events: auto;
    padding: 6px 4px 20px;
  }
  .subtab-scroll::-webkit-scrollbar, .rail-grow-body::-webkit-scrollbar { width: 5px; }
  .subtab-scroll::-webkit-scrollbar-thumb, .rail-grow-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 999px; }
  .bento-container { max-width: 1180px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }

  /* Exact Asymmetric Reference Bento Grid (Players & Server Tabs!) */
  .bento-asym-top {
    display: grid;
    grid-template-columns: 1fr 1fr 1.85fr;
    gap: 16px;
  }
  .bento-asym-bot {
    display: grid;
    grid-template-columns: 1.85fr 1fr 1fr;
    gap: 16px;
  }
  .bento-tile-tall {
    min-height: 204px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .ctrl-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }

  /* Clean Rounded Tables inside Bento Cards */
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  thead th {
    position: sticky; top: 0;
    background: rgba(12, 14, 19, 0.92);
    color: var(--muted);
    font-family: var(--mono);
    font-size: 9.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    padding: 9px 12px;
    text-align: left;
    border-bottom: 1px solid var(--line);
  }
  tbody td { padding: 9px 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
  tbody tr.pick { cursor: pointer; transition: background 0.18s var(--ease); }
  tbody tr.pick:hover, tbody tr.pick.selected { background: rgba(232, 188, 84, 0.09); }
  .mini-av {
    width: 24px; height: 24px; border-radius: 50%;
    border: 1px solid rgba(232, 188, 84, 0.55);
    background: #171c26; overflow: hidden; display: inline-grid; place-items: center;
    font-family: var(--mono); font-size: 9px; color: var(--gold); font-weight: 700; flex-shrink: 0;
  }
  .mini-av img { width: 100%; height: 100%; object-fit: cover; display: block; }

  /* Tactile Pill Inputs & Buttons */
  label { display: block; font-family: var(--mono); font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); margin: 11px 0 5px; }
  input, select {
    width: 100%;
    background: rgba(5, 7, 10, 0.78);
    color: var(--text);
    border: 1px solid rgba(255, 255, 255, 0.13);
    border-radius: 14px;
    padding: 10px 14px;
    font-size: 13px;
    font-family: var(--sans);
    outline: none;
    transition: border-color 0.22s var(--ease), box-shadow 0.22s var(--ease);
  }
  input:focus, select:focus { border-color: var(--gold); box-shadow: 0 0 0 3px rgba(232, 188, 84, 0.14); }
  .btn {
    background: linear-gradient(135deg, #f3f5f8 0%, #dce2ec 100%);
    color: #080a0e;
    border: none;
    border-radius: 999px;
    padding: 9px 16px;
    font-family: var(--sans);
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 0.2s var(--ease), filter 0.2s var(--ease);
  }
  .btn:hover { filter: brightness(1.06); transform: translateY(-1px); }
  .btn.accent { background: linear-gradient(135deg, #df6b24 0%, #d92638 100%); color: #fff; }
  .btn.jade { background: linear-gradient(135deg, #35d499 0%, #1e9e68 100%); color: #04120c; }
  .btn.sec { background: rgba(255, 255, 255, 0.08); color: var(--text); border: 1px solid rgba(255, 255, 255, 0.14); }
  .btn.sec:hover { background: rgba(255, 255, 255, 0.14); }
  .btn.danger { background: rgba(217, 38, 56, 0.22); color: #ff8e9b; border: 1px solid rgba(217, 38, 56, 0.45); }
  .btn.sm { padding: 6px 12px; font-size: 10.5px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 11px; }

  .globe-tip {
    position: fixed;
    pointer-events: none;
    z-index: 50;
    background: rgba(9, 12, 17, 0.94);
    border: 1px solid rgba(232, 188, 84, 0.6);
    border-radius: 16px;
    padding: 10px 13px;
    font-family: var(--mono);
    font-size: 11px;
    display: none;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72);
    min-width: 205px;
  }
  .toast {
    position: fixed; bottom: 20px; right: 20px; z-index: 90;
    background: rgba(11, 14, 19, 0.96); border: 1px solid var(--jade); color: var(--text);
    padding: 12px 18px; border-radius: 999px; font-family: var(--mono); font-size: 12px;
    display: none; max-width: 440px; box-shadow: 0 14px 34px rgba(0,0,0,0.7);
    animation: fadeUp 0.28s var(--ease) both;
  }
  .toast.err { border-color: var(--crimson); }

  @keyframes pulseSoft {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.8); }
  }
  @keyframes viewFade {
    from { opacity: 0; transform: translateY(10px) scale(0.992); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(12px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @media (max-width: 1180px) {
    html, body { overflow: auto; }
    .hud-shell { position: relative; min-height: 100vh; }
    .top-header { grid-template-columns: 1fr; justify-items: start; }
    .command-layout, .bento-asym-top, .bento-asym-bot, .ctrl-grid { grid-template-columns: 1fr; height: auto; }
    .center-stage { min-height: 440px; }
  }
</style>
</head>
<body>

<!-- FULL-BLEED PHOTOREALISTIC 3D EARTH STAGE (WebGL + 2D Callouts) -->
<div id="earthViewport" class="earth-viewport">
  <canvas id="spaceCanvas"></canvas>
  <canvas id="earthWebGL"></canvas>
  <canvas id="earthOverlay"></canvas>
</div>
<div id="globeTip" class="globe-tip"></div>

<!-- GLOSSY LIQUID-GLASS LOGIN GATE (Floating over Live Photorealistic 3D Earth!) -->
<div id="loginView" class="login-stage" style="display:none;">
  <div class="gloss-login">
    <div style="display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:22px;">
      <span class="kagera-seal" style="width:26px;height:26px;font-size:10px;border-radius:8px;">KG</span>
      <span class="mono" style="font-size:10.5px;letter-spacing:0.14em;color:rgba(243,246,250,0.78);">KAGERA // ${LIVE_CLOUD_MODE ? "LIVE" : "LOCAL"}</span>
    </div>
    <h1 class="gloss-title">Welcome back</h1>
    <div class="gloss-sub">Sign in to Founder Command</div>

    <div class="gloss-input-pill">
      <div class="gloss-input-col">
        <label class="gloss-input-lbl" for="secretInput">Founder Passphrase</label>
        <input id="secretInput" type="password" placeholder="Enter KAGERA_ADMIN_SECRET" autocomplete="current-password" />
      </div>
      <button id="loginBtn" class="gloss-go-btn" title="Sign in">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 5 7 7-7 7"/></svg>
      </button>
    </div>

    <div class="gloss-or">OR</div>

    <button id="googleLoginBtn" type="button" class="gloss-oauth-btn">
      <span class="gloss-oauth-left">
        <svg width="18" height="18" viewBox="0 0 24 24">
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.76 2.91c2.2-2.02 3.66-5 3.66-8.73z"/>
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
          <path fill="#34A853" d="M12 23c3.24 0 5.95-1.08 7.93-2.91l-3.76-2.91c-1.08.72-2.45 1.16-4.17 1.16-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        </svg>
        <span>Continue with Google</span>
      </span>
      <span class="gloss-arrow-orb">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 5 7 7-7 7"/></svg>
      </span>
    </button>

    <button id="githubLoginBtn" type="button" class="gloss-oauth-btn" style="margin-bottom:0;">
      <span class="gloss-oauth-left">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#ffffff">
          <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.08 11.08 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.26 5.68.42.36.79 1.07.79 2.16 0 1.56-.01 2.82-.01 3.2 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/>
        </svg>
        <span>Continue with GitHub</span>
      </span>
      <span class="gloss-arrow-orb">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 5 7 7-7 7"/></svg>
      </span>
    </button>

    <div id="oauthSetupHint" class="gloss-oauth-hint"></div>
    <div class="gloss-footer">Secured by <b>Founder Allowlist</b> · Zero Discord Exposure</div>
  </div>
</div>

<!-- MAIN COMMAND SHELL -->
<div id="appView" class="hud-shell" style="display:none;">
  <header class="top-header">
      <div class="brand-lockup">
      <span class="kagera-seal">KG</span>
      <div>
        <div style="font-size:14.5px;font-weight:700;display:flex;align-items:center;gap:8px;">
          <span>KAGERA Command</span>
          <span id="onlineDot" class="live-dot"></span>
        </div>
        <div class="brand-sub"><span id="onlineLabel">SYNCING</span> · <span id="hostNodeLabel">WISPBYTE</span></div>
      </div>
      <select id="guildScopeSelect" class="guild-scope-select" title="Switch Discord server scope">
        <option value="${PRIMARY_KAGERA_GUILD_ID}">Kagera (Main)</option>
        <option value="all">All Servers</option>
      </select>
    </div>

    <nav class="nav-pills" id="navPills">
      <div class="nav-slider" id="navSlider"></div>
      <button class="nav-btn active" data-tab="command">Command</button>
      <button class="nav-btn" data-tab="players">Players</button>
      <button class="nav-btn" data-tab="controls">Controls</button>
      <button class="nav-btn" data-tab="server">Server &amp; Audit</button>
    </nav>

    <div class="top-telemetry">
      <div class="tele-chip"><span class="k">TIME</span><span id="topClock" class="v">--:--:--</span></div>
      <span class="tele-sep"></span>
      <div class="tele-chip"><span class="k">CPU</span><span id="topCpu" class="v jade">0.0%</span></div>
      <span class="tele-sep"></span>
      <div class="tele-chip"><span class="k">RAM</span><span id="topRam" class="v">0/512M</span></div>
      <span class="tele-sep"></span>
      <div class="tele-chip"><span class="k">UP</span><span id="topUptime" class="v">0m 0s</span></div>
      <button id="logoutBtn" class="btn sec sm">Lock</button>
    </div>
  </header>

  <main class="stage-main">
    <!-- TAB 1: COMMAND CENTER (KAGERA Tactile Bento Rails + Full-Bleed WebGL 3D Earth) -->
    <section id="tab-command" class="tab-view active">
      <div class="command-layout">
        <!-- LEFT FLOATING BENTO RAIL -->
        <div class="rail">
          <div class="rail-2col">
            <div class="bento glow-crimson interactive bento-pad stagger" style="min-height:164px;display:flex;flex-direction:column;justify-content:space-between;">
              <div class="bento-top">
                <div><div class="bento-title">Members</div><div class="bento-sub">Tracked</div></div>
                <button class="bento-orb-btn" onclick="switchTab('players')" title="Open Players">›</button>
              </div>
              <div id="cmdSparkMembers" style="height:46px;margin:4px 0;"></div>
              <div class="dot-readout"><span id="dotMembers"></span><span class="dot-unit">users</span></div>
            </div>

            <div class="bento glow-jade interactive bento-pad stagger" style="min-height:164px;display:flex;flex-direction:column;justify-content:space-between;">
              <div class="bento-top">
                <div><div class="bento-title">Cards</div><div class="bento-sub">Minted</div></div>
                <button class="bento-orb-btn" onclick="switchTab('controls')" title="Mint Card">›</button>
              </div>
              <div id="cmdArcCards" style="height:46px;margin:4px 0;"></div>
              <div class="dot-readout"><span id="dotCards"></span><span class="dot-unit">total</span></div>
            </div>
          </div>

          <div class="bento glow-copper bento-pad stagger">
            <div class="bento-top" style="margin-bottom:10px;">
              <div><div class="bento-title">Vault Gold Supply</div><div class="bento-sub">Live Economy Circulation</div></div>
              <span class="bento-orb-btn" style="cursor:default;">◈</span>
            </div>
            <div class="dot-readout"><span id="dotGold"></span><span class="dot-unit">Gold</span></div>
          </div>

          <div class="bento glow-forest bento-pad rail-grow stagger">
            <div class="bento-top" style="margin-bottom:12px;">
              <div><div class="bento-title">Rarity &amp; Regions</div><div class="bento-sub">Live SQLite Breakdown</div></div>
              <span class="bento-orb-btn" style="cursor:default;">✦</span>
            </div>
            <div id="starBarsBox"></div>
            <div id="cmdDotEq" class="dot-eq" style="margin-top:auto;"></div>
          </div>
        </div>

        <!-- CENTER OPEN SPACE OVER PHOTOREALISTIC 3D EARTH -->
        <div class="center-stage">
          <div class="globe-pill">
            <span><b id="beaconCountText">0</b> YELLOW JOIN BEACONS</span>
            <span>·</span>
            <span id="coordReadout">14.6°N 121.0°E</span>
            <button id="toggleSpinBtn" class="btn sec sm" style="padding:3px 10px;">Pause</button>
          </div>

          <div id="memberSpotlight" class="bento glow-gold member-spotlight">
            <div id="spotAvatar" class="spot-av">KG</div>
            <div style="min-width:0;">
              <div class="spot-name">
                <span id="spotName" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Select any yellow beacon</span>
                <span id="spotId" class="spot-id" title="Click to copy Discord ID">ID: --</span>
              </div>
              <div class="spot-meta">
                <span>Region: <b id="spotRegion">--</b></span>
                <span>Joined: <b id="spotJoined">--</b></span>
                <span>Cards: <b id="spotCards">0</b></span>
                <span>Gold: <b id="spotGold">0</b></span>
              </div>
            </div>
            <button id="spotManageBtn" class="btn sm">Manage ›</button>
          </div>
        </div>

        <!-- RIGHT FLOATING BENTO RAIL -->
        <div class="rail">
          <div class="bento glow-obsidian bento-pad stagger">
            <div class="bento-top" style="margin-bottom:6px;">
              <div><div class="bento-title">10-Day Activity Flow</div><div class="bento-sub">Drops (Copper Up) · Joins (Jade Down)</div></div>
              <div class="dot-readout"><span id="dotFlow"></span></div>
            </div>
            <div id="divergingChart" style="width:100%;height:152px;"></div>
          </div>

          <div class="bento glow-obsidian rail-grow stagger" style="display:flex;flex-direction:column;">
            <div class="bento-pad" style="padding-bottom:10px;border-bottom:1px solid var(--line);">
              <div class="bento-top">
                <div><div class="bento-title">Live Member Join Feed</div><div class="bento-sub">Click player to slew 3D Earth</div></div>
                <button class="bento-orb-btn" onclick="switchTab('players')" title="All Players">›</button>
              </div>
            </div>
            <div class="rail-grow-body">
              <table>
                <thead><tr><th>Time</th><th>Player</th><th>Region</th><th style="text-align:right;">Cards</th></tr></thead>
                <tbody id="joinManifestBody"></tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 2: PLAYERS & TELEMETRY DIRECTORY (Full KAGERA Tactile Bento Layout!) -->
    <section id="tab-players" class="tab-view">
      <div class="subtab-scroll">
        <div class="bento-container">
          <div class="bento-asym-top">
            <div class="bento glow-crimson bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Tracked Members</div><div class="bento-sub">Joined Server</div></div>
                <span class="bento-orb-btn">◈</span>
              </div>
              <div id="plSparkMembers" style="height:54px;"></div>
              <div class="dot-readout"><span id="plDotMembers"></span><span class="dot-unit">Profiles</span></div>
            </div>

            <div class="bento glow-jade bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Active Collectors</div><div class="bento-sub">Holding Cards</div></div>
                <span class="bento-orb-btn">✦</span>
              </div>
              <div id="plArcCollectors" style="height:54px;"></div>
              <div class="dot-readout"><span id="plDotCollectors"></span><span class="dot-unit">Active</span></div>
            </div>

            <div class="bento glow-copper bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Community Vault Economy</div><div class="bento-sub">Total Gold &amp; Tickets Held Across Server</div></div>
                <span class="bento-orb-btn">◆</span>
              </div>
              <div class="dot-readout" style="margin:8px 0;"><span id="plDotGold"></span><span class="dot-unit">Gold</span></div>
              <div id="plDotEq" class="dot-eq" style="margin-top:0;"></div>
            </div>
          </div>

          <div class="bento glow-obsidian stagger">
            <div class="bento-pad" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line);">
              <div>
                <div class="bento-title">Server Member Directory</div>
                <div class="bento-sub">Real Discord Avatars · IDs · Locales · Live Vault Balances</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <input id="playerSearchInput" placeholder="Search name, Discord ID, or region..." style="width:270px;padding:8px 14px;" />
                <button id="playerRefreshBtn" class="btn sec sm">Refresh</button>
              </div>
            </div>
            <div style="overflow-x:auto;">
              <table>
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Discord ID</th>
                    <th>Location / Locale</th>
                    <th>Joined</th>
                    <th>Cards</th>
                    <th>Gold</th>
                    <th>Tickets</th>
                    <th>Gems</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody id="playersDirBody"></tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 3: FOUNDER ADMIN CONTROLS (KAGERA Tactile Power Bento Grid!) -->
    <section id="tab-controls" class="tab-view">
      <div class="subtab-scroll">
        <div class="bento-container">
          <div class="bento glow-copper bento-pad stagger">
            <div class="bento-top" style="margin-bottom:12px;">
              <div>
                <div class="bento-title">Active Target Collector</div>
                <div class="bento-sub">Paste any Discord User ID or click Manage on any beacon / player</div>
              </div>
              <span class="bento-orb-btn">◎</span>
            </div>
            <div class="row" style="margin-top:0;">
              <input id="targetUserInput" class="mono" placeholder="Discord User ID (e.g. 1353346349680300032)" style="flex:1;min-width:260px;" />
              <button id="inspectTargetBtn" class="btn">Inspect Wallet</button>
            </div>
            <div id="targetInspectResult" class="mono" style="margin-top:12px;font-size:11.5px;color:rgba(243,245,248,0.82);"></div>
          </div>

          <div class="ctrl-grid">
            <div class="bento glow-jade bento-pad stagger">
              <div class="bento-top" style="margin-bottom:6px;">
                <div><div class="bento-title">Currency &amp; Items</div><div class="bento-sub">Atomic SQLite Balance Edit</div></div>
                <span class="bento-orb-btn">+</span>
              </div>
              <label>Item / Currency</label>
              <select id="itemSlug"></select>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div>
                  <label>Mode</label>
                  <select id="itemMode">
                    <option value="add">Add (+)</option>
                    <option value="set">Set (=)</option>
                    <option value="remove">Remove (-)</option>
                  </select>
                </div>
                <div>
                  <label>Amount</label>
                  <input id="itemAmount" type="number" min="0" value="1000" />
                </div>
              </div>
              <label>Audit Reason (Optional)</label>
              <input id="itemReason" placeholder="e.g. giveaway prize / testing" />
              <div class="row"><button id="itemSubmitBtn" class="btn jade" style="flex:1;">Apply Adjustment</button></div>
              <div class="row" style="margin-top:10px;">
                <button class="btn sec sm quick-grant" data-slug="gold" data-amt="10000">+10k Gold</button>
                <button class="btn sec sm quick-grant" data-slug="tickets" data-amt="50">+50 Tickets</button>
                <button class="btn sec sm quick-grant" data-slug="gems" data-amt="500">+500 Gems</button>
                <button class="btn sec sm quick-grant" data-slug="glass_star_entity" data-amt="5">+5 Glass Star</button>
                <button class="btn sec sm quick-grant" data-slug="mystic_dye" data-amt="10">+10 Mystic</button>
              </div>
            </div>

            <div class="bento glow-crimson bento-pad stagger">
              <div class="bento-top" style="margin-bottom:6px;">
                <div><div class="bento-title">Mint Character Card</div><div class="bento-sub">Instant Print # Assignment</div></div>
                <span class="bento-orb-btn">★</span>
              </div>
              <label>Search Character</label>
              <input id="charSearch" placeholder="Type name (Gojo, Mahoraga, Rias...)" />
              <label>Select Character</label>
              <select id="charSelect"></select>
              <label>Star Quality</label>
              <select id="charStars">
                <option value="5">★★★★★ Natural Mint</option>
                <option value="4">★★★★☆ Pristine</option>
                <option value="3">★★★☆☆ Fine</option>
                <option value="2">★★☆☆☆ Standard</option>
                <option value="1">★☆☆☆☆ Worn</option>
              </select>
              <div class="row" style="margin-top:18px;"><button id="mintSubmitBtn" class="btn accent" style="flex:1;">Mint Card to Target</button></div>
            </div>

            <div class="bento glow-gold bento-pad stagger">
              <div class="bento-top" style="margin-bottom:6px;">
                <div><div class="bento-title">Cosmetics &amp; Cooldowns</div><div class="bento-sub">Frames · Optical Glows · Timers</div></div>
                <span class="bento-orb-btn">❖</span>
              </div>
              <label>Cosmetic Type</label>
              <select id="cosType">
                <option value="frame">Collector Frame</option>
                <option value="aura">Card Glow / Aura</option>
              </select>
              <label>Select Cosmetic</label>
              <select id="cosPreset"></select>
              <div class="row">
                <button id="cosGrantBtn" class="btn" style="flex:1;">Grant</button>
                <button id="cosRemoveBtn" class="btn danger">Remove</button>
              </div>
              <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line);">
                <div class="bento-sub" style="margin-bottom:10px;">Clear Drop · Grab · Daily · Work · Vote · Visit Energy</div>
                <button id="resetCdBtn" class="btn sec" style="width:100%;">Reset Target Cooldowns</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 4: SERVER HEALTH, WISPBYTE BENTO & AUDIT (Exact 6-Card Asymmetric Tactile Bento Showcase!) -->
    <section id="tab-server" class="tab-view">
      <div class="subtab-scroll">
        <div class="bento-container">
          <!-- Row 1: Compact Crimson + Compact Jade + Wide Copper Hero -->
          <div class="bento-asym-top">
            <div class="bento glow-crimson bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Wispbyte CPU</div><div class="bento-sub">35% Free Cap</div></div>
                <span class="bento-orb-btn">›</span>
              </div>
              <div id="srvSparkCpu" style="height:56px;"></div>
              <div class="dot-readout"><span id="srvDotCpu"></span><span class="dot-unit">% load</span></div>
            </div>

            <div class="bento glow-jade bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Memory RSS</div><div id="srvRamSub" class="bento-sub">of 512 MB</div></div>
                <span class="bento-orb-btn">›</span>
              </div>
              <div id="srvArcRam" style="height:56px;"></div>
              <div class="dot-readout"><span id="srvDotRam"></span><span class="dot-unit">MB</span></div>
            </div>

            <div class="bento glow-copper bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Bot Runtime Uptime</div><div id="srvStatusBadge" class="bento-sub">Wispbyte Live Telemetry</div></div>
                <span class="bento-orb-btn">⚡</span>
              </div>
              <div class="dot-readout" style="margin:auto 0;"><span id="srvDotUptime"></span><span class="dot-unit">Live</span></div>
              <div class="bento-sub mono" id="srvHostMeta">Node: -- · Guilds: 1</div>
            </div>
          </div>

          <!-- Row 2: Wide Forest DB Card w/ Equalizer Dots + Compact Forest Ping + Compact Gold Health Dial -->
          <div class="bento-asym-bot">
            <div class="bento glow-forest bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">SQLite Vault Database</div><div class="bento-sub">WAL Live Snapshot Storage</div></div>
                <button id="backupNowBtn" class="btn jade sm">Backup Now</button>
              </div>
              <div class="dot-readout" style="margin-top:10px;"><span id="srvDotDb"></span><span class="dot-unit">KB</span></div>
              <div id="backupStatusText" class="mono" style="font-size:10.5px;color:var(--muted);margin-top:4px;">Ready for instant compressed backup</div>
              <div id="srvDbEq" class="dot-eq"></div>
            </div>

            <div class="bento glow-forest bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Discord Ping</div><div class="bento-sub">Gateway WS</div></div>
                <span class="bento-orb-btn">◎</span>
              </div>
              <div class="dot-readout" style="margin-top:6px;"><span id="srvDotPing"></span><span class="dot-unit">ms</span></div>
              <div id="srvSparkPing" style="height:54px;margin-top:auto;"></div>
            </div>

            <div class="bento glow-gold bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div><div class="bento-title">Live Economy</div><div class="bento-sub">Active Events</div></div>
                <span class="bento-orb-btn">✦</span>
              </div>
              <div id="srvDialEcon" style="height:106px;display:grid;place-items:center;"></div>
              <div id="srvEconSub" class="bento-sub mono" style="text-align:center;">0 Auctions · 0 Bounties</div>
            </div>
          </div>

          <!-- Connected Discord Servers Transparency Card -->
          <div class="bento glow-obsidian stagger">
            <div class="bento-pad" style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);">
              <div>
                <div class="bento-title">Connected Discord Servers</div>
                <div id="connectedGuildsSub" class="bento-sub">Live servers where Kagera#1768 is active</div>
              </div>
              <button id="scopeAllBtn" class="btn sec sm">View All Global</button>
            </div>
            <div style="overflow-x:auto;">
              <table>
                <thead><tr><th>Server Name</th><th>Guild ID</th><th>Human Members</th><th>Total (incl. Bots)</th><th>Scope</th></tr></thead>
                <tbody id="connectedGuildsBody"></tbody>
              </table>
            </div>
          </div>

          <!-- Full-Width Rounded Audit Log Bento Card -->
          <div class="bento glow-obsidian stagger">
            <div class="bento-pad" style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);">
              <div>
                <div class="bento-title">Founder Audit Trail</div>
                <div id="auditCountSub" class="bento-sub">0 Recorded Events</div>
              </div>
              <button id="refreshSrvBtn" class="btn sec sm">Refresh</button>
            </div>
            <div style="overflow-x:auto;">
              <table>
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target ID</th><th>Details</th><th>Reason</th></tr></thead>
                <tbody id="auditTableBody"></tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  </main>
</div>

<div id="toast" class="toast"></div>

<script>
const $ = (id) => document.getElementById(id);
let catalog = null;
let globeMembers = [];
let selectedMemberId = null;
let autoSpin = true;
let liveUptimeBaseMs = 0;
let liveUptimeSyncedAt = Date.now();
let lastTelemetry = null;

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
function fmtNum(n) { return Number(n || 0).toLocaleString("en-US"); }
function fmtCompact(n) {
  const v = Number(n || 0);
  if (v >= 1000000) return (v / 1000000).toFixed(1) + "M";
  if (v >= 1000) return (v / 1000).toFixed(1) + "k";
  return String(v);
}
function fmtUptime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return d + "d " + h + "h " + m + "m";
  if (h > 0) return h + "h " + m + "m " + sec + "s";
  return m + "m " + sec + "s";
}
function fmtUptimeColon(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
}
function fmtTimeShort(ts) {
  if (!ts) return "--:--";
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}
function fmtDate(ts) {
  if (!ts) return "--";
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + fmtTimeShort(ts);
}
function showToast(msg, isErr) {
  const el = $("toast");
  el.textContent = msg;
  el.className = isErr ? "toast err" : "toast";
  el.style.display = "block";
  clearTimeout(window.__toastT);
  window.__toastT = setTimeout(() => { el.style.display = "none"; }, 3800);
}
async function api(url, method, body) {
  const opts = { method: method || "GET", headers: {} };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.headers["x-admin-csrf"] = "1";
    opts.body = JSON.stringify(body);
  } else if (method && method !== "GET") {
    opts.headers["x-admin-csrf"] = "1";
  }
  const r = await fetch(url, opts);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Request failed");
  return d;
}

/* =========================================================================
   PURE SVG 5x7 HARDWARE DOT-MATRIX LED NUMERAL RENDERER (Zero External Font!)
   ========================================================================= */
const DOT_GLYPHS = {
  "0": ["01110","10001","10011","10101","11001","10001","01110"],
  "1": ["00100","01100","00100","00100","00100","00100","01110"],
  "2": ["01110","10001","00001","00110","01000","10000","11111"],
  "3": ["01110","10001","00001","00110","00001","10001","01110"],
  "4": ["00010","00110","01010","10010","11111","00010","00010"],
  "5": ["11111","10000","11110","00001","00001","10001","01110"],
  "6": ["00110","01000","10000","11110","10001","10001","01110"],
  "7": ["11111","00001","00010","00100","01000","01000","01000"],
  "8": ["01110","10001","10001","01110","10001","10001","01110"],
  "9": ["01110","10001","10001","01111","00001","00010","01100"],
  ".": ["00","00","00","00","00","11","11"],
  ",": ["00","00","00","00","01","01","10"],
  ":": ["00","11","11","00","11","11","00"],
  "%": ["11001","11010","00100","01000","10011","00011","00000"],
  "k": ["1000","1001","1010","1100","1010","1001","1001"],
  "M": ["10001","11011","10101","10001","10001","10001","10001"],
  "-": ["0000","0000","0000","1111","0000","0000","0000"],
};

function renderDotMatrix(text, dotSize) {
  const str = String(text);
  const step = dotSize * 1.48;
  const r = dotSize * 0.56;
  let cursorX = 0;
  let circles = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const g = DOT_GLYPHS[ch];
    if (!g) { cursorX += step * 2.2; continue; }
    const cols = g[0].length;
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < cols; col++) {
        if (g[row][col] === "1") {
          circles += '<circle cx="' + (cursorX + col * step + r).toFixed(1) + '" cy="' + (row * step + r).toFixed(1) + '" r="' + r.toFixed(2) + '" fill="#f7f9fc"/>';
        }
      }
    }
    cursorX += cols * step + step * 1.15;
  }
  const w = Math.max(10, cursorX - step * 0.6);
  const h = 7 * step;
  return '<svg width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" viewBox="0 0 ' + w.toFixed(1) + ' ' + h.toFixed(1) + '" style="display:block;overflow:visible;">' + circles + "</svg>";
}

/* =========================================================================
   REALISTIC LIVE SQL-DRIVEN HARDWARE ANIMATIONS (Counters, Waveforms, Arcs)
   ========================================================================= */
const dotCounterState = new Map();
function animateDotCounter(elId, targetNum, dotSize, opts) {
  const el = $(elId);
  if (!el) return;
  const decimals = opts && opts.decimals ? opts.decimals : 0;
  const target = Number.isFinite(targetNum) ? targetNum : 0;
  const prev = dotCounterState.get(elId);
  if (prev && prev.target === target && prev.rendered) return;
  if (prev && prev.raf) cancelAnimationFrame(prev.raf);

  const startVal = prev ? prev.current : Math.max(0, target * 0.45);
  const startTime = performance.now();
  const duration = 680;
  const state = { current: startVal, target, rendered: false, raf: 0 };
  dotCounterState.set(elId, state);

  function fmt(v) {
    return decimals > 0 ? v.toFixed(decimals) : fmtNum(Math.round(v));
  }
  function step(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const ease = 1 - Math.pow(1 - t, 3);
    state.current = startVal + (target - startVal) * ease;
    el.innerHTML = renderDotMatrix(fmt(state.current), dotSize);
    if (t < 1) {
      state.raf = requestAnimationFrame(step);
    } else {
      state.current = target;
      state.rendered = true;
      el.innerHTML = renderDotMatrix(fmt(target), dotSize);
    }
  }
  state.raf = requestAnimationFrame(step);
}

const sparkCache = new Map();
function updateSparkCurve(containerId, values, color, glowColor) {
  const el = $(containerId);
  if (!el) return;
  const raw = Array.isArray(values) ? values.filter((v) => typeof v === "number" && Number.isFinite(v)) : [];
  const sig = raw.join(",") + "|" + color;
  if (sparkCache.get(containerId) === sig) return;
  sparkCache.set(containerId, sig);

  // Measure actual container aspect ratio so glowing orb is ALWAYS a 100% perfect circle (never oval!)
  const rect = el.getBoundingClientRect();
  const W = Math.max(120, Math.round(rect.width || 168));
  const H = Math.max(44, Math.round(rect.height || 52));
  const pts = raw.length >= 2 ? raw : raw.length === 1 ? [raw[0], raw[0]] : [0, 0];
  const maxV = Math.max(...pts);
  const minV = Math.min(...pts);
  const flat = maxV === minV;
  const span = Math.max(0.0001, maxV - minV);
  const padX = 12, padY = 12;
  const coords = pts.map((v, i) => [
    padX + (i / Math.max(1, pts.length - 1)) * (W - padX * 2 - 4),
    flat ? H * 0.56 : H - padY - ((v - minV) / span) * (H - padY * 2),
  ]);
  let d = "M" + coords[0][0].toFixed(1) + "," + coords[0][1].toFixed(1);
  for (let i = 1; i < coords.length; i++) {
    const px = coords[i - 1][0], py = coords[i - 1][1];
    const cx = coords[i][0], cy = coords[i][1];
    const mx = (px + cx) / 2;
    d += " C" + mx.toFixed(1) + "," + py.toFixed(1) + " " + mx.toFixed(1) + "," + cy.toFixed(1) + " " + cx.toFixed(1) + "," + cy.toFixed(1);
  }
  const last = coords[coords.length - 1];
  const uid = containerId + "_" + Math.random().toString(36).slice(2, 6);
  el.innerHTML =
    '<svg width="100%" height="100%" viewBox="0 0 ' + W + ' ' + H + '">' +
      '<defs>' +
        '<linearGradient id="g_' + uid + '" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="' + W + '" y2="0">' +
          '<stop offset="0%" stop-color="' + color + '" stop-opacity="0.14"/>' +
          '<stop offset="100%" stop-color="' + color + '" stop-opacity="1"/>' +
        '</linearGradient>' +
      '</defs>' +
      '<path id="p_' + uid + '" class="spark-path-anim" d="' + d + '" fill="none" stroke="url(#g_' + uid + ')" stroke-width="3" stroke-linecap="round"/>' +
      '<circle r="2.2" fill="#ffffff" opacity="0.72">' +
        '<animateMotion dur="3.4s" repeatCount="indefinite" keySplines="0.4 0 0.2 1" calcMode="spline"><mpath href="#p_' + uid + '"/></animateMotion>' +
      '</circle>' +
      '<circle class="orb-sonar" cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="8.5" fill="' + glowColor + '"/>' +
      '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3.6" fill="#ffffff"/>' +
    '</svg>';
}

const arcSpringState = new Map();
function updateAnimatedArc(containerId, targetPct, color) {
  const el = $(containerId);
  if (!el) return;
  const target = Math.max(0.02, Math.min(0.98, Number.isFinite(targetPct) ? targetPct : 0));
  const prev = arcSpringState.get(containerId);
  if (prev && Math.abs(prev.target - target) < 0.004 && prev.settled) return;
  if (prev && prev.raf) cancelAnimationFrame(prev.raf);

  const state = { current: prev ? prev.current : 0.02, target, settled: false, raf: 0 };
  arcSpringState.set(containerId, state);

  const W = 180, H = 58, cx = 90, cy = 88, r = 74;
  const startA = Math.PI * 1.15;
  const endA = Math.PI * 1.85;
  const pt = (a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  const s = pt(startA), e = pt(endA);

  function drawFrame() {
    state.current += (state.target - state.current) * 0.14;
    if (Math.abs(state.target - state.current) < 0.002) {
      state.current = state.target;
      state.settled = true;
    }
    const curA = startA + (endA - startA) * state.current;
    const c = pt(curA);
    el.innerHTML =
      '<svg width="100%" height="100%" viewBox="0 0 ' + W + ' ' + H + '">' +
        '<path d="M' + s[0].toFixed(1) + ',' + s[1].toFixed(1) + ' A' + r + ',' + r + ' 0 0 1 ' + e[0].toFixed(1) + ',' + e[1].toFixed(1) + '" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="5.5" stroke-linecap="round"/>' +
        '<path d="M' + s[0].toFixed(1) + ',' + s[1].toFixed(1) + ' A' + r + ',' + r + ' 0 0 1 ' + c[0].toFixed(1) + ',' + c[1].toFixed(1) + '" fill="none" stroke="' + color + '" stroke-width="5.8" stroke-linecap="round"/>' +
        '<circle class="orb-sonar" cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="9.5" fill="' + color + '"/>' +
        '<circle cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="4" fill="#ffffff"/>' +
      '</svg>';
    if (!state.settled) {
      state.raf = requestAnimationFrame(drawFrame);
    }
  }
  state.raf = requestAnimationFrame(drawFrame);
}

function renderDotEqualizer(containerId, ratio, count, activeColor) {
  const el = $(containerId);
  if (!el) return;
  const safeRatio = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const lit = safeRatio <= 0 ? 0 : Math.max(1, Math.min(count, Math.round(safeRatio * count)));
  let html = "";
  for (let i = 0; i < count; i++) {
    const on = i < lit;
    const isFrontier = on && i === lit - 1;
    const col = on ? (i > count * 0.72 ? "#e8bc54" : activeColor) : "rgba(255,255,255,0.12)";
    const op = on ? (0.45 + 0.55 * (i / Math.max(1, lit - 1))).toFixed(2) : "1";
    html += '<i class="' + (isFrontier ? "frontier" : "") + '" style="background:' + col + ';opacity:' + op + ';box-shadow:' + (on ? "0 0 8px " + col : "none") + ';transition-delay:' + (i * 18) + 'ms;"></i>';
  }
  el.innerHTML = html;
}

/* =========================================================================
   CUSTOM TACTILE FROSTED-GLASS DROPDOWNS (Zero Native OS Select Popups!)
   ========================================================================= */
const customSelectRegistry = new Map();
function closeAllCustomSelects(exceptWrap) {
  customSelectRegistry.forEach((entry) => {
    if (entry.wrap !== exceptWrap) entry.wrap.classList.remove("open");
  });
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".kselect")) closeAllCustomSelects(null);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAllCustomSelects(null);
});

function syncCustomSelect(selectEl) {
  if (!selectEl) return;
  let entry = customSelectRegistry.get(selectEl);
  if (!entry) {
    const isScope = selectEl.id === "guildScopeSelect";
    const wrap = document.createElement("div");
    wrap.className = "kselect" + (isScope ? " pill-scope" : "");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "kselect-trigger";
    const labelSpan = document.createElement("span");
    labelSpan.className = "kselect-label";
    trigger.appendChild(labelSpan);
    trigger.insertAdjacentHTML(
      "beforeend",
      '<svg class="kselect-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
    );
    const menu = document.createElement("div");
    menu.className = "kselect-menu";

    selectEl.parentNode.insertBefore(wrap, selectEl);
    wrap.appendChild(selectEl);
    wrap.appendChild(trigger);
    wrap.appendChild(menu);
    selectEl.classList.add("kselect-native-hidden");

    trigger.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const willOpen = !wrap.classList.contains("open");
      closeAllCustomSelects(wrap);
      wrap.classList.toggle("open", willOpen);
    });

    entry = { wrap, trigger, labelSpan, menu };
    customSelectRegistry.set(selectEl, entry);
  }

  const opts = Array.from(selectEl.options);
  const activeOpt = opts.find((o) => o.value === selectEl.value) || opts[0];
  entry.labelSpan.textContent = activeOpt ? activeOpt.textContent : "Select...";
  entry.menu.innerHTML = opts
    .map((o) => {
      const isAct = o.value === selectEl.value;
      return (
        '<button type="button" class="kselect-opt' + (isAct ? " active" : "") + '" data-val="' + esc(o.value) + '">' +
          '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(o.textContent) + '</span>' +
          (isAct ? '<span class="kselect-check">✓</span>' : "") +
        "</button>"
      );
    })
    .join("");

  entry.menu.querySelectorAll(".kselect-opt").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const nextVal = btn.dataset.val;
      entry.wrap.classList.remove("open");
      if (selectEl.value !== nextVal) {
        selectEl.value = nextVal;
        syncCustomSelect(selectEl);
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  });
}

function upgradeAllSelects() {
  document.querySelectorAll("select").forEach((s) => syncCustomSelect(s));
}

function renderPrecisionDial(containerId, numStr, color) {
  const el = $(containerId);
  if (!el) return;
  el.innerHTML =
    '<div style="position:relative;width:102px;height:102px;display:grid;place-items:center;">' +
      '<svg width="102" height="102" viewBox="0 0 102 102" style="position:absolute;inset:0;">' +
        '<circle cx="51" cy="51" r="45" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>' +
        '<circle cx="51" cy="51" r="45" fill="none" stroke="' + color + '" stroke-width="2.4" stroke-dasharray="195 95" stroke-linecap="round" transform="rotate(-115 51 51)"/>' +
      '</svg>' +
      '<div>' + renderDotMatrix(numStr, 2.7) + '</div>' +
    '</div>';
}

/* ---- Smooth Sliding Pill Tabs ---- */
function positionNavSlider(btn) {
  const slider = $("navSlider");
  const parent = $("navPills");
  if (!slider || !parent || !btn) return;
  const pr = parent.getBoundingClientRect();
  const br = btn.getBoundingClientRect();
  slider.style.width = br.width + "px";
  slider.style.transform = "translateX(" + (br.left - pr.left - 4) + "px)";
}
function switchTab(tabName) {
  document.querySelectorAll(".nav-btn").forEach((b) => {
    const isAct = b.dataset.tab === tabName;
    b.classList.toggle("active", isAct);
    if (isAct) positionNavSlider(b);
  });
  document.querySelectorAll(".tab-view").forEach((v) => {
    v.classList.toggle("active", v.id === "tab-" + tabName);
  });
  $("earthViewport").classList.toggle("dimmed", tabName !== "command");
  // Re-measure sparklines & replay spring sweep cleanly on the newly visible tab!
  requestAnimationFrame(() => {
    sparkCache.clear();
    if (lastTelemetry) refreshTelemetry();
  });
}
window.switchTab = switchTab;
document.querySelectorAll(".nav-btn").forEach((b) => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});

/* =========================================================================
   HARDWARE-ACCELERATED WEBGL PHOTOREALISTIC 3D EARTH + CALLOUT TAGS
   ========================================================================= */
let rotY = -1.78;
let rotX = 0.26;
let targetRotY = null;
let targetRotX = null;
let dragging = false;
let dragLastX = 0;
let dragLastY = 0;
let globeCx = 0;
let globeCy = 0;
let globeR = 240;
let projectedBeacons = [];
let hoveredBeaconId = null;

const STARS = [];
for (let i = 0; i < 240; i++) {
  STARS.push({
    x: (Math.sin(i * 127.1) * 43758.5453) % 1,
    y: (Math.sin(i * 269.5) * 28461.2319) % 1,
    r: (i % 5 === 0) ? 1.5 : 0.9,
    a: 0.16 + (i % 7) * 0.07,
    sp: 0.5 + (i % 4) * 0.4,
  });
}

function hashOffset(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const a = ((h & 0xffff) / 65535 - 0.5) * 6.0;
  const b = (((h >>> 16) & 0xffff) / 65535 - 0.5) * 6.0;
  return [a, b];
}
function memberLatLng(m) {
  const off = hashOffset(m.userId);
  if (typeof m.lat === "number" && typeof m.lng === "number") {
    return [m.lat + off[0] * 0.45, m.lng + off[1] * 0.45];
  }
  return [14.6 + off[0] * 1.15, 121.0 + off[1] * 1.35];
}
function latLngToUnit(latDeg, lngDeg) {
  const lat = (latDeg * Math.PI) / 180;
  const lng = (lngDeg * Math.PI) / 180;
  return { x: Math.cos(lat) * Math.sin(lng), y: Math.sin(lat), z: Math.cos(lat) * Math.cos(lng) };
}
function rotateUnit(p, rx, ry) {
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const y2 = p.y * cx - z1 * sx;
  const z2 = p.y * sx + z1 * cx;
  return { x: x1, y: y2, z: z2 };
}
function focusGlobeOnMember(m) {
  if (!m) return;
  const ll = memberLatLng(m);
  targetRotY = -(ll[1] * Math.PI) / 180;
  targetRotX = Math.max(-0.85, Math.min(0.85, (ll[0] * Math.PI) / 180));
}

let gl = null;
let glProg = null;
let glIndexCount = 0;
let glUniforms = {};

function initWebGLEarth() {
  const canvas = $("earthWebGL");
  gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return;

  const vsSrc = [
    "attribute vec3 aPos;",
    "attribute vec2 aUv;",
    "uniform float uRotX;",
    "uniform float uRotY;",
    "uniform vec2 uCenterNdc;",
    "uniform vec2 uRadiusNdc;",
    "varying vec2 vUv;",
    "varying vec3 vNormal;",
    "void main() {",
    "  float cy = cos(uRotY); float sy = sin(uRotY);",
    "  vec3 p1 = vec3(aPos.x * cy + aPos.z * sy, aPos.y, -aPos.x * sy + aPos.z * cy);",
    "  float cx = cos(uRotX); float sx = sin(uRotX);",
    "  vec3 p2 = vec3(p1.x, p1.y * cx - p1.z * sx, p1.y * sx + p1.z * cx);",
    "  vNormal = normalize(p2);",
    "  vUv = aUv;",
    "  gl_Position = vec4(uCenterNdc.x + p2.x * uRadiusNdc.x, uCenterNdc.y + p2.y * uRadiusNdc.y, -p2.z * 0.5, 1.0);",
    "}"
  ].join("\\n");

  const fsSrc = [
    "precision highp float;",
    "uniform sampler2D uAlbedo;",
    "uniform sampler2D uSpecular;",
    "uniform sampler2D uClouds;",
    "uniform float uCloudShift;",
    "varying vec2 vUv;",
    "varying vec3 vNormal;",
    "void main() {",
    "  vec3 N = normalize(vNormal);",
    "  vec3 V = vec3(0.0, 0.0, 1.0);",
    "  vec3 L = normalize(vec3(-0.52, 0.44, 0.73));",
    "  float ndl = max(dot(N, L), 0.0);",
    "  float ndv = max(dot(N, V), 0.0);",
    "  vec3 alb = texture2D(uAlbedo, vUv).rgb;",
    "  float ocean = smoothstep(0.18, 0.58, texture2D(uSpecular, vUv).r);",
    "  float luma = dot(alb, vec3(0.299, 0.587, 0.114));",
    "  float relief = smoothstep(0.06, 0.62, luma);",
    "  vec3 landCol = mix(vec3(0.30, 0.39, 0.49), vec3(0.74, 0.81, 0.88), relief);",
    "  vec3 oceanCol = mix(vec3(0.055, 0.085, 0.135), vec3(0.13, 0.20, 0.29), pow(ndl, 0.85));",
    "  vec3 base = mix(landCol, oceanCol, ocean);",
    "  float shade = 0.24 + 0.74 * pow(ndl, 0.78);",
    "  vec3 col = base * shade;",
    "  vec3 H = normalize(L + V);",
    "  float spec = pow(max(dot(N, H), 0.0), 30.0) * ocean * 0.22;",
    "  col += vec3(0.66, 0.82, 0.96) * spec;",
    "  vec2 cUv = vec2(fract(vUv.x + uCloudShift), vUv.y);",
    "  vec2 sUv = vec2(fract(vUv.x + uCloudShift - 0.0025), clamp(vUv.y + 0.002, 0.0, 1.0));",
    "  float cShadow = texture2D(uClouds, sUv).a;",
    "  float cloud = texture2D(uClouds, cUv).a;",
    "  col *= (1.0 - cShadow * 0.16);",
    "  col = mix(col, vec3(0.92, 0.96, 1.0) * (0.38 + 0.62 * ndl), clamp(cloud * 0.74, 0.0, 0.82));",
    "  float fresnel = pow(1.0 - ndv, 3.0);",
    "  col += vec3(0.56, 0.78, 0.96) * fresnel * (0.42 + 0.50 * ndl);",
    "  gl_FragColor = vec4(col, 1.0);",
    "}"
  ].join("\\n");

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  }
  glProg = gl.createProgram();
  gl.attachShader(glProg, compile(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(glProg, compile(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(glProg);
  gl.useProgram(glProg);

  const latSeg = 48, lngSeg = 72;
  const pos = [], uv = [], idx = [];
  for (let y = 0; y <= latSeg; y++) {
    const v = y / latSeg;
    const lat = (0.5 - v) * Math.PI;
    for (let x = 0; x <= lngSeg; x++) {
      const u = x / lngSeg;
      const lng = (u - 0.5) * Math.PI * 2;
      pos.push(Math.cos(lat) * Math.sin(lng), Math.sin(lat), Math.cos(lat) * Math.cos(lng));
      uv.push(u, v);
    }
  }
  for (let y = 0; y < latSeg; y++) {
    for (let x = 0; x < lngSeg; x++) {
      const a = y * (lngSeg + 1) + x;
      const b = a + lngSeg + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  glIndexCount = idx.length;

  const pBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(glProg, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

  const uvBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
  const aUv = gl.getAttribLocation(glProg, "aUv");
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

  const iBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

  glUniforms = {
    uRotX: gl.getUniformLocation(glProg, "uRotX"),
    uRotY: gl.getUniformLocation(glProg, "uRotY"),
    uCenterNdc: gl.getUniformLocation(glProg, "uCenterNdc"),
    uRadiusNdc: gl.getUniformLocation(glProg, "uRadiusNdc"),
    uCloudShift: gl.getUniformLocation(glProg, "uCloudShift"),
    uAlbedo: gl.getUniformLocation(glProg, "uAlbedo"),
    uSpecular: gl.getUniformLocation(glProg, "uSpecular"),
    uClouds: gl.getUniformLocation(glProg, "uClouds"),
  };

  function loadTex(unit, url, uniformLoc) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([24, 34, 46, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(uniformLoc, unit);
    const img = new Image();
    img.onload = () => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    };
    img.src = url;
  }
  loadTex(0, "/assets/earth_albedo.jpg", glUniforms.uAlbedo);
  loadTex(1, "/assets/earth_specular.jpg", glUniforms.uSpecular);
  loadTex(2, "/assets/earth_clouds.png", glUniforms.uClouds);

  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);
}

function resizeEarthStage() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  ["spaceCanvas", "earthWebGL", "earthOverlay"].forEach((id) => {
    const c = $(id);
    if (!c) return;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  });
  globeCx = w * 0.5 * dpr;
  globeCy = h * 0.505 * dpr;
  const availW = Math.max(300, w - 716);
  globeR = Math.min(availW * 0.48, h * 0.415) * dpr;
  if (w < 1180) globeR = Math.min(w * 0.42, h * 0.34) * dpr;
  if (gl) gl.viewport(0, 0, Math.round(w * dpr), Math.round(h * dpr));
}

function renderSpaceAndEarth(t) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const sC = $("spaceCanvas");
  const wC = $("earthWebGL");
  const oC = $("earthOverlay");
  if (!sC || !oC) { requestAnimationFrame(renderSpaceAndEarth); return; }

  if (targetRotY !== null && !dragging) {
    rotY += (targetRotY - rotY) * 0.075;
    rotX += (targetRotX - rotX) * 0.075;
    if (Math.abs(targetRotY - rotY) < 0.006 && Math.abs(targetRotX - rotX) < 0.006) {
      targetRotY = null;
      targetRotX = null;
    }
  } else if (autoSpin && !dragging) {
    rotY += 0.0014;
  }

  const sCtx = sC.getContext("2d");
  const W = sC.width, H = sC.height;
  sCtx.clearRect(0, 0, W, H);
  for (let i = 0; i < STARS.length; i++) {
    const st = STARS[i];
    const tw = 0.55 + 0.45 * Math.sin(t * 0.0012 * st.sp + i);
    sCtx.fillStyle = "rgba(210, 228, 248, " + (st.a * tw).toFixed(2) + ")";
    sCtx.fillRect(Math.abs(st.x) * W, Math.abs(st.y) * H, st.r * dpr, st.r * dpr);
  }
  const halo = sCtx.createRadialGradient(globeCx, globeCy, globeR * 0.88, globeCx, globeCy, globeR * 1.18);
  halo.addColorStop(0, "rgba(130, 185, 230, 0.26)");
  halo.addColorStop(0.45, "rgba(53, 212, 153, 0.08)");
  halo.addColorStop(1, "rgba(3, 4, 6, 0)");
  sCtx.fillStyle = halo;
  sCtx.beginPath();
  sCtx.arc(globeCx, globeCy, globeR * 1.18, 0, Math.PI * 2);
  sCtx.fill();

  if (gl && glProg && wC.width > 0) {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(glProg);
    gl.uniform1f(glUniforms.uRotX, rotX);
    gl.uniform1f(glUniforms.uRotY, rotY);
    gl.uniform2f(glUniforms.uCenterNdc, (globeCx / W) * 2 - 1, 1 - (globeCy / H) * 2);
    gl.uniform2f(glUniforms.uRadiusNdc, (globeR / W) * 2, (globeR / H) * 2);
    gl.uniform1f(glUniforms.uCloudShift, (t * 0.000008) % 1.0);
    gl.drawElements(gl.TRIANGLES, glIndexCount, gl.UNSIGNED_SHORT, 0);
  }

  const ctx = oC.getContext("2d");
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.strokeStyle = "rgba(180, 215, 245, 0.14)";
  ctx.lineWidth = 1.2 * dpr;
  ctx.beginPath();
  ctx.arc(globeCx, globeCy, globeR * 1.006, 0, Math.PI * 2);
  ctx.stroke();

  const hubUnit = latLngToUnit(14.6, 121.0);
  const pulse = (t * 0.0012) % 1;
  projectedBeacons = [];
  const labelCandidates = [];

  for (let i = 0; i < globeMembers.length; i++) {
    const m = globeMembers[i];
    const ll = memberLatLng(m);
    const u = latLngToUnit(ll[0], ll[1]);
    const rp = rotateUnit(u, rotX, rotY);

    if (i < 12) {
      const midRaw = { x: u.x + hubUnit.x, y: u.y + hubUnit.y, z: u.z + hubUnit.z };
      const midLen = Math.hypot(midRaw.x, midRaw.y, midRaw.z) || 1;
      const dist = Math.hypot(u.x - hubUnit.x, u.y - hubUnit.y, u.z - hubUnit.z);
      if (dist > 0.06) {
        const elev = 1.0 + Math.min(0.32, dist * 0.22);
        const ctrl = { x: (midRaw.x / midLen) * elev, y: (midRaw.y / midLen) * elev, z: (midRaw.z / midLen) * elev };
        ctx.beginPath();
        let prevVis = false;
        for (let s = 0; s <= 22; s++) {
          const f = s / 22, inv = 1 - f;
          const pr = rotateUnit({
            x: inv * inv * u.x + 2 * inv * f * ctrl.x + f * f * hubUnit.x,
            y: inv * inv * u.y + 2 * inv * f * ctrl.y + f * f * hubUnit.y,
            z: inv * inv * u.z + 2 * inv * f * ctrl.z + f * f * hubUnit.z,
          }, rotX, rotY);
          const sx = globeCx + pr.x * globeR, sy = globeCy - pr.y * globeR;
          if (pr.z > -0.08) { if (!prevVis) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy); prevVis = true; }
          else prevVis = false;
        }
        ctx.strokeStyle = i % 2 === 0 ? "rgba(53, 212, 153, 0.34)" : "rgba(232, 188, 84, 0.38)";
        ctx.lineWidth = 1.2 * dpr;
        ctx.stroke();

        const tf = (t * 0.00028 + i * 0.17) % 1, invT = 1 - tf;
        const lr = rotateUnit({
          x: invT * invT * u.x + 2 * invT * tf * ctrl.x + tf * tf * hubUnit.x,
          y: invT * invT * u.y + 2 * invT * tf * ctrl.y + tf * tf * hubUnit.y,
          z: invT * invT * u.z + 2 * invT * tf * ctrl.z + tf * tf * hubUnit.z,
        }, rotX, rotY);
        if (lr.z > 0) {
          ctx.fillStyle = "#ffe388";
          ctx.beginPath();
          ctx.arc(globeCx + lr.x * globeR, globeCy - lr.y * globeR, 2.2 * dpr, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    if (rp.z <= 0.06) continue;
    const sx = globeCx + rp.x * globeR;
    const sy = globeCy - rp.y * globeR;
    const isSel = m.userId === selectedMemberId;
    const isHov = m.userId === hoveredBeaconId;
    const spikeH = (isSel ? 22 : 11 + Math.min(14, (m.cardCount || 1) * 0.9)) * dpr;
    const tipX = globeCx + rp.x * (globeR + spikeH);
    const tipY = globeCy - rp.y * (globeR + spikeH);

    const gLine = ctx.createLinearGradient(sx, sy, tipX, tipY);
    gLine.addColorStop(0, "rgba(232, 188, 84, 0.95)");
    gLine.addColorStop(1, "rgba(223, 107, 36, 0.95)");
    ctx.strokeStyle = gLine;
    ctx.lineWidth = (isSel || isHov ? 2.6 : 1.6) * dpr;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, (isSel ? 16 : 9) * dpr);
    glow.addColorStop(0, "rgba(255, 226, 124, 0.95)");
    glow.addColorStop(0.5, "rgba(232, 188, 84, 0.35)");
    glow.addColorStop(1, "rgba(232, 188, 84, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, (isSel ? 16 : 9) * dpr, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isSel ? "#ffffff" : "#e8bc54";
    ctx.beginPath();
    ctx.arc(sx, sy, (isSel || isHov ? 4.4 : 2.9) * dpr, 0, Math.PI * 2);
    ctx.fill();

    if (isSel || i < 6) {
      const rpRing = (pulse + i * 0.18) % 1;
      ctx.strokeStyle = "rgba(232, 188, 84, " + ((1 - rpRing) * (isSel ? 0.9 : 0.5)).toFixed(2) + ")";
      ctx.lineWidth = (isSel ? 1.8 : 1.1) * dpr;
      ctx.beginPath();
      ctx.arc(sx, sy, (4 + rpRing * (isSel ? 22 : 13)) * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }

    projectedBeacons.push({ member: m, x: sx, y: sy, tipX, tipY, z: rp.z });
    if (isSel || (rp.z > 0.28 && labelCandidates.length < 10)) {
      labelCandidates.push({ member: m, x: sx, y: sy, tipX, tipY, z: rp.z, ll, isSel });
    }
  }

  labelCandidates.sort((a, b) => (b.isSel ? 10 : b.z) - (a.isSel ? 10 : a.z));
  const placedBoxes = [];
  const safeLeft = window.innerWidth >= 1180 ? 364 * dpr : 16 * dpr;
  const safeRight = window.innerWidth >= 1180 ? W - 380 * dpr : W - 16 * dpr;
  const safeTop = 108 * dpr;
  const safeBottom = H - 108 * dpr;

  for (let i = 0; i < labelCandidates.length; i++) {
    const c = labelCandidates[i];
    const tagText = String(c.member.displayName || c.member.username).slice(0, 14);
    const coordText = Math.abs(c.ll[0]).toFixed(1) + (c.ll[0] >= 0 ? "°N " : "°S ") + Math.abs(c.ll[1]).toFixed(1) + (c.ll[1] >= 0 ? "°E" : "°W");
    ctx.font = "600 " + (11 * dpr) + "px Inter, Segoe UI, sans-serif";
    const tw = Math.max(76 * dpr, ctx.measureText(tagText).width + 26 * dpr);
    const th = 24 * dpr;
    let side = c.x >= globeCx ? 1 : -1;
    let bx = side > 0 ? c.tipX + 12 * dpr : c.tipX - 12 * dpr - tw;
    if (bx + tw > safeRight) { side = -1; bx = Math.min(safeRight - tw, c.tipX - 12 * dpr - tw); }
    else if (bx < safeLeft) { side = 1; bx = Math.max(safeLeft, c.tipX + 12 * dpr); }
    const by = Math.max(safeTop, Math.min(safeBottom - th, c.tipY - th * 0.5));

    let collides = false;
    for (let j = 0; j < placedBoxes.length; j++) {
      const p = placedBoxes[j];
      if (bx < p.x + p.w + 10 * dpr && bx + tw + 10 * dpr > p.x && by < p.y + p.h + 18 * dpr && by + th + 18 * dpr > p.y) {
        collides = true; break;
      }
    }
    if (collides && !c.isSel) continue;
    placedBoxes.push({ x: bx, y: by, w: tw, h: th });

    ctx.strokeStyle = c.isSel ? "rgba(232, 188, 84, 0.9)" : "rgba(255, 255, 255, 0.34)";
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(c.tipX, c.tipY);
    ctx.lineTo(side > 0 ? bx : bx + tw, by + th / 2);
    ctx.stroke();

    ctx.font = "600 " + (8.5 * dpr) + "px Consolas, monospace";
    ctx.fillStyle = "rgba(210, 224, 240, 0.72)";
    ctx.textAlign = side > 0 ? "left" : "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(coordText, side > 0 ? bx + 6 * dpr : bx + tw - 6 * dpr, by - 3 * dpr);

    // Tactile Pill Callout Tag matching Bento language!
    const rad = th / 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, th, rad);
    ctx.fillStyle = c.isSel ? "rgba(18, 22, 30, 0.95)" : "rgba(12, 15, 22, 0.86)";
    ctx.fill();
    ctx.strokeStyle = c.isSel ? "#e8bc54" : "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = (c.isSel ? 1.4 : 1) * dpr;
    ctx.stroke();

    ctx.fillStyle = c.isSel ? "#35d499" : "#e8bc54";
    ctx.beginPath();
    ctx.arc(bx + 11 * dpr, by + th / 2, 3 * dpr, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = "600 " + (11 * dpr) + "px Inter, Segoe UI, sans-serif";
    ctx.fillStyle = "#f3f5f8";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, bx + 19 * dpr, by + th / 2 + 0.5 * dpr);
  }
  ctx.restore();

  requestAnimationFrame(renderSpaceAndEarth);
}

(function initEarthPointer() {
  const overlay = $("earthOverlay");
  const tip = $("globeTip");
  if (!overlay) return;
  function hitBeacon(clientX, clientY) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const mx = clientX * dpr, my = clientY * dpr;
    let best = null, bestDist = 24 * dpr;
    for (const b of projectedBeacons) {
      const d = Math.min(Math.hypot(mx - b.x, my - b.y), Math.hypot(mx - b.tipX, my - b.tipY));
      if (d < bestDist) { bestDist = d; best = b; }
    }
    return best;
  }
  overlay.addEventListener("pointerdown", (e) => {
    dragging = true; targetRotY = null; targetRotX = null;
    dragLastX = e.clientX; dragLastY = e.clientY;
  });
  window.addEventListener("pointerup", () => { dragging = false; });
  window.addEventListener("pointermove", (e) => {
    if (dragging) {
      rotY += (e.clientX - dragLastX) * 0.0055;
      rotX = Math.max(-1.05, Math.min(1.05, rotX + (e.clientY - dragLastY) * 0.0055));
      dragLastX = e.clientX; dragLastY = e.clientY;
      return;
    }
    const hit = hitBeacon(e.clientX, e.clientY);
    if (hit) {
      hoveredBeaconId = hit.member.userId;
      tip.innerHTML =
        '<div style="color:var(--gold);font-weight:700;font-size:12px;">' + esc(hit.member.displayName) + '</div>' +
        '<div style="color:var(--muted);font-size:10px;">ID: ' + esc(hit.member.userId) + '</div>' +
        '<div style="margin-top:4px;font-size:10.5px;">' + esc(hit.member.regionLabel) + '</div>' +
        '<div style="color:var(--jade);font-size:10.5px;margin-top:2px;">' + fmtNum(hit.member.cardCount) + ' Cards · ' + fmtNum(hit.member.gold) + ' Gold</div>';
      tip.style.left = Math.min(window.innerWidth - 220, e.clientX + 16) + "px";
      tip.style.top = Math.max(12, e.clientY - 14) + "px";
      tip.style.display = "block";
      overlay.style.cursor = "pointer";
    } else {
      hoveredBeaconId = null; tip.style.display = "none"; overlay.style.cursor = "grab";
    }
  });
  overlay.addEventListener("click", (e) => {
    const hit = hitBeacon(e.clientX, e.clientY);
    if (hit) selectMember(hit.member, true);
  });
})();

/* ---- Charts & Data Rendering ---- */
function renderHorizontalBars(containerId, rows) {
  const el = $(containerId);
  if (!el) return;
  const maxV = Math.max(1, ...rows.map((r) => r.value));
  el.innerHTML = rows.map((r) => {
    const pct = Math.max(r.value > 0 ? 5 : 0, Math.round((r.value / maxV) * 100));
    return '<div class="hbar-row">' +
      '<div class="hbar-lbl">' + esc(r.label) + '</div>' +
      '<div class="hbar-track"><div class="hbar-fill" style="width:' + pct + '%;background:' + r.color + ';"></div></div>' +
      '<div class="hbar-val">' + fmtCompact(r.value) + '</div>' +
    '</div>';
  }).join("");
}

function renderDivergingChart(series) {
  const el = $("divergingChart");
  if (!el || !series || !series.length) return;
  const W = 312, H = 152, midY = 86;
  const maxUp = Math.max(4, ...series.map((s) => s.drops));
  const maxDn = Math.max(2, ...series.map((s) => s.joins));
  const padL = 8, padR = 8;
  const step = (W - padL - padR) / series.length;
  const barW = Math.max(8, Math.min(14, step * 0.5));
  let bars = "";
  series.forEach((s, i) => {
    const x = padL + i * step + (step - barW) / 2;
    const cx = x + barW / 2;
    const upH = s.drops > 0 ? Math.max(5, (s.drops / maxUp) * 62) : 2;
    const dnH = s.joins > 0 ? Math.max(5, (s.joins / maxDn) * 40) : 2;
    bars += '<rect class="div-bar-up" style="animation-delay:' + (i * 38) + 'ms" x="' + x.toFixed(1) + '" y="' + (midY - upH).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + upH.toFixed(1) + '" fill="#df6b24" rx="3"/>';
    bars += '<rect class="div-bar-dn" style="animation-delay:' + (i * 38) + 'ms" x="' + x.toFixed(1) + '" y="' + (midY + 2).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + dnH.toFixed(1) + '" fill="#35d499" rx="3"/>';
    if (s.drops > 0) bars += '<text x="' + cx.toFixed(1) + '" y="' + (midY - upH - 4).toFixed(1) + '" text-anchor="middle" fill="#f3a877" font-size="8.5" font-family="monospace">' + s.drops + '</text>';
    if (s.joins > 0) bars += '<text x="' + cx.toFixed(1) + '" y="' + (midY + dnH + 10).toFixed(1) + '" text-anchor="middle" fill="#7be8be" font-size="8.5" font-family="monospace">' + s.joins + '</text>';
    bars += '<text x="' + cx.toFixed(1) + '" y="146" text-anchor="middle" fill="#7f8ea3" font-size="8.5" font-family="monospace">' + esc(s.day) + '</text>';
  });
  el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '"><line x1="6" y1="' + midY + '" x2="' + (W - 6) + '" y2="' + midY + '" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>' + bars + '</svg>';
}

function avatarHtml(m) {
  if (m.avatarUrl) return '<img src="' + esc(m.avatarUrl) + '" alt="" loading="lazy" />';
  return esc((m.displayName || "KG").slice(0, 2).toUpperCase());
}

function selectMember(m, focusGlobe) {
  if (!m) return;
  selectedMemberId = m.userId;
  $("spotAvatar").innerHTML = avatarHtml(m);
  $("spotName").textContent = m.displayName || m.username;
  $("spotId").textContent = "ID: " + m.userId;
  $("spotId").onclick = () => { navigator.clipboard?.writeText(m.userId).catch(() => {}); showToast("Copied Discord ID: " + m.userId); };
  $("spotRegion").textContent = m.regionLabel || "Discord Privacy (Locale Pending)";
  $("spotJoined").textContent = fmtDate(m.joinedAt);
  $("spotCards").textContent = fmtNum(m.cardCount);
  $("spotGold").textContent = fmtNum(m.gold);
  $("spotManageBtn").onclick = () => {
    $("targetUserInput").value = m.userId;
    switchTab("controls");
    inspectTargetUser();
  };
  const ll = memberLatLng(m);
  $("coordReadout").textContent = Math.abs(ll[0]).toFixed(1) + (ll[0] >= 0 ? "°N " : "°S ") + Math.abs(ll[1]).toFixed(1) + (ll[1] >= 0 ? "°E" : "°W");
  document.querySelectorAll("#joinManifestBody tr.pick").forEach((tr) => tr.classList.toggle("selected", tr.dataset.uid === m.userId));
  if (focusGlobe) focusGlobeOnMember(m);
}

const liveCpuSamples = [];
const livePingSamples = [];
let knownMemberIds = null;
let selectedGuildId = "${PRIMARY_KAGERA_GUILD_ID}";
let guildDropdownSignature = "";

function syncGuildDropdown(guilds, totalGlobal) {
  const sel = $("guildScopeSelect");
  if (!sel || !Array.isArray(guilds)) return;
  if (guilds.length === 0) {
    selectedGuildId = "all";
  } else if (selectedGuildId !== "all" && !guilds.some((g) => g.id === selectedGuildId)) {
    selectedGuildId = guilds[0].id;
  }
  const sig = guilds.map((g) => g.id + ":" + g.humanCount).join("|") + "|" + totalGlobal;
  if (sig !== guildDropdownSignature) {
    guildDropdownSignature = sig;
    sel.innerHTML =
      guilds.map((g) => '<option value="' + esc(g.id) + '">' + esc(g.name) + ' (' + fmtNum(g.memberCount) + ')</option>').join("") +
      '<option value="all">All Servers (' + fmtNum(totalGlobal) + ')</option>';
  }
  sel.value = selectedGuildId;
  syncCustomSelect(sel);

  const tbody = $("connectedGuildsBody");
  if (tbody) {
    $("connectedGuildsSub").textContent = guilds.length + " Discord server" + (guilds.length === 1 ? "" : "s") + " connected · " + fmtNum(totalGlobal) + " total human members";
    tbody.innerHTML = guilds.map((g) =>
      '<tr class="pick' + (g.id === selectedGuildId ? " selected" : "") + '">' +
        '<td style="font-weight:600;">' + esc(g.name) + (g.id === "${PRIMARY_KAGERA_GUILD_ID}" ? ' <span class="mono" style="font-size:10px;color:var(--gold);margin-left:6px;">MAIN</span>' : "") + '</td>' +
        '<td class="mono" style="color:var(--muted);">' + esc(g.id) + '</td>' +
        '<td class="mono" style="color:var(--jade);font-weight:700;">' + fmtNum(g.humanCount) + '</td>' +
        '<td class="mono">' + fmtNum(g.memberCount) + '</td>' +
        '<td><button class="btn sec sm focus-guild-btn" data-gid="' + esc(g.id) + '">' + (g.id === selectedGuildId ? "Active" : "Focus ›") + '</button></td>' +
      '</tr>'
    ).join("") || '<tr><td colspan="5" class="mono" style="color:var(--muted);padding:14px;">Waiting for bot guild heartbeat...</td></tr>';

    tbody.querySelectorAll(".focus-guild-btn").forEach((b) => {
      b.addEventListener("click", () => {
        selectedGuildId = b.dataset.gid;
        knownMemberIds = null;
        if ($("guildScopeSelect")) {
          $("guildScopeSelect").value = selectedGuildId;
          syncCustomSelect($("guildScopeSelect"));
        }
        Promise.all([refreshTelemetry(), refreshGlobeAndPlayers(false)]);
      });
    });
  }
}

async function refreshTelemetry() {
  try {
    const d = await api("/api/admin/telemetry?guildId=" + encodeURIComponent(selectedGuildId));
    lastTelemetry = d;
    const e = d.economy;
    const h = d.host;
    const stars = d.starDistribution || {};
    const series = d.dailySeries || [];
    syncGuildDropdown(h.guilds || [], h.totalGlobalMembers || h.memberCount || 0);

    liveUptimeBaseMs = h.uptimeMs;
    liveUptimeSyncedAt = Date.now();
    // 100% real CPU & Ping telemetry series from SQLite heartbeat + live samples (ZERO fake defaults!)
    const serverCpuHist = Array.isArray(h.cpuHistory) && h.cpuHistory.length > 0 ? h.cpuHistory : [];
    const serverPingHist = Array.isArray(h.pingHistory) && h.pingHistory.length > 0 ? h.pingHistory : [];
    liveCpuSamples.push(h.cpuPct);
    if (liveCpuSamples.length > 16) liveCpuSamples.shift();
    if (h.pingMs != null && h.pingMs > 0) {
      livePingSamples.push(h.pingMs);
      if (livePingSamples.length > 16) livePingSamples.shift();
    }
    const cpuSeries = serverCpuHist.length >= liveCpuSamples.length ? serverCpuHist : liveCpuSamples;
    const pingSeries = serverPingHist.length >= livePingSamples.length ? serverPingHist : livePingSamples;

    $("onlineDot").className = h.online ? "live-dot" : "live-dot off";
    $("onlineLabel").textContent = h.online ? "LIVE DISCORD" : "LOCAL SQLITE";
    $("hostNodeLabel").textContent = String(h.hostNode || "HOST").slice(0, 16).toUpperCase();

    $("topCpu").textContent = h.cpuPct.toFixed(1) + "%";
    $("topCpu").className = "v " + (h.cpuPct >= 22 ? "amber" : "jade");
    $("topRam").textContent = h.rssMb + "/" + h.memLimitMb + "M";
    $("topUptime").textContent = fmtUptime(h.uptimeMs);

    // Tab 1: Animated Real Discord Server Members + Real SQLite Cards Minted
    const liveServerMembers = h.memberCount > 0 ? h.memberCount : Math.max(e.totalMembersTracked, e.totalUsers);
    animateDotCounter("dotMembers", liveServerMembers, 2.5);
    animateDotCounter("dotCards", e.totalCards, 2.5);
    animateDotCounter("dotGold", e.totalGold, 3.1);

    const joinVals = series.map((s) => s.joins);
    updateSparkCurve("cmdSparkMembers", joinVals, "#e85d75", "#d92638");
    const highRatio = e.totalCards > 0 ? ((stars["5"] || 0) + (stars["4"] || 0)) / e.totalCards : 0;
    updateAnimatedArc("cmdArcCards", highRatio, "#35d499");

    renderHorizontalBars("starBarsBox", [
      { label: "5★ Mint", value: stars["5"] || 0, color: "#e8bc54" },
      { label: "4★ Fine", value: stars["4"] || 0, color: "#35d499" },
      { label: "3★ Good", value: stars["3"] || 0, color: "#52a8ff" },
      { label: "2★ Std", value: stars["2"] || 0, color: "#8b95a5" },
      { label: "1★ Worn", value: stars["1"] || 0, color: "#df6b24" },
    ]);
    renderDotEqualizer("cmdDotEq", e.totalCards > 0 ? Math.min(1, e.totalCards / 1000) : 0, 22, "#35d499");

    const flowTotal = series.reduce((a, s) => a + s.drops + s.joins, 0);
    animateDotCounter("dotFlow", flowTotal, 2.0);
    renderDivergingChart(series);

    // Tab 2: Players Asymmetric Bento KPIs (Animated Real SQLite & Discord)
    animateDotCounter("plDotMembers", liveServerMembers, 3.0);
    updateSparkCurve("plSparkMembers", joinVals, "#e85d75", "#d92638");
    const activeCol = e.activeCollectors || 0;
    animateDotCounter("plDotCollectors", activeCol, 3.0);
    updateAnimatedArc("plArcCollectors", liveServerMembers > 0 ? activeCol / liveServerMembers : 0, "#35d499");
    animateDotCounter("plDotGold", e.totalGold, 3.8);
    renderDotEqualizer("plDotEq", e.totalTickets > 0 ? Math.min(1, e.totalTickets / 1000) : 0, 28, "#e8bc54");

    // Tab 4: Server & Audit Asymmetric 6-Tile Tactile Bento (Animated Real Host Telemetry)
    $("srvStatusBadge").textContent = (h.online ? "Bot Online · " : "Admin Local · ") + String(h.hostNode || "Wispbyte");
    $("srvHostMeta").textContent = "Node: " + String(h.hostNode || "HOST") + " · Guilds: " + h.guildCount + " · Roster: " + fmtNum(e.rosterSize);
    animateDotCounter("srvDotCpu", h.cpuPct, 3.0, { decimals: 1 });
    updateSparkCurve("srvSparkCpu", cpuSeries, "#e85d75", "#d92638");
    $("srvRamSub").textContent = "of " + h.memLimitMb + " MB";
    animateDotCounter("srvDotRam", h.rssMb, 3.0);
    updateAnimatedArc("srvArcRam", h.rssMb / Math.max(1, h.memLimitMb), "#35d499");
    $("srvDotUptime").innerHTML = renderDotMatrix(fmtUptimeColon(h.uptimeMs), 3.8);
    animateDotCounter("srvDotDb", h.dbSizeKb, 3.6, { decimals: 1 });
    renderDotEqualizer("srvDbEq", Math.min(1, h.dbSizeKb / 2048), 28, "#35d499");
    if (h.pingMs != null) animateDotCounter("srvDotPing", h.pingMs, 2.8);
    else $("srvDotPing").innerHTML = renderDotMatrix("--", 2.8);
    updateSparkCurve("srvSparkPing", pingSeries, "#35d499", "#35d499");
    const activeTotal = (e.activeAuctions || 0) + (e.activeBounties || 0) + (e.activeGiveaways || 0) + (e.activeMarket || 0);
    renderPrecisionDial("srvDialEcon", String(activeTotal), "#9fb852");
    $("srvEconSub").textContent = (e.activeAuctions || 0) + " Auctions · " + (e.activeBounties || 0) + " Bounties · " + (e.activeGiveaways || 0) + " GW";
  } catch (err) {
    console.warn("Telemetry refresh failed:", err);
  }
}

async function refreshGlobeAndPlayers(isBackgroundPoll) {
  const q = ($("playerSearchInput")?.value || "").trim();
  const params = new URLSearchParams();
  params.set("guildId", selectedGuildId);
  if (q) params.set("q", q);
  const data = await api("/api/admin/globe?" + params.toString());
  const incoming = data.members || [];

  // Live new-member join detection (pops yellow beacon + toast automatically when someone joins Discord!)
  let newlyJoined = null;
  if (!q) {
    if (knownMemberIds !== null) {
      for (let i = 0; i < incoming.length; i++) {
        if (!knownMemberIds.has(incoming[i].userId)) {
          newlyJoined = incoming[i];
          break;
        }
      }
    }
    knownMemberIds = new Set(incoming.map((m) => m.userId));
  }

  globeMembers = incoming;
  $("beaconCountText").textContent = String(globeMembers.length);

  if (newlyJoined && isBackgroundPoll) {
    showToast("✦ New Member Joined: " + (newlyJoined.displayName || newlyJoined.username));
    selectMember(newlyJoined, true);
  }

  $("joinManifestBody").innerHTML = globeMembers.slice(0, 35).map((m) =>
    '<tr class="pick' + (m.userId === selectedMemberId ? " selected" : "") + '" data-uid="' + esc(m.userId) + '">' +
      '<td class="mono" style="color:var(--muted);">' + esc(fmtTimeShort(m.joinedAt)) + '</td>' +
      '<td><div style="display:flex;align-items:center;gap:7px;"><span class="mini-av">' + avatarHtml(m) + '</span><span style="font-weight:600;max-width:105px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(m.displayName) + '</span></div></td>' +
      '<td class="mono" style="font-size:10px;color:var(--muted);max-width:95px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(m.regionLabel.replace(/\\s*\\([^)]*\\)/, "")) + '</td>' +
      '<td class="mono" style="text-align:right;color:var(--jade);font-weight:700;">' + fmtNum(m.cardCount) + '</td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="4" class="mono" style="color:var(--muted);padding:14px;">No members recorded yet.</td></tr>';

  $("joinManifestBody").querySelectorAll("tr.pick").forEach((tr) => {
    tr.addEventListener("click", () => {
      const m = globeMembers.find((x) => x.userId === tr.dataset.uid);
      if (m) selectMember(m, true);
    });
  });

  $("playersDirBody").innerHTML = globeMembers.map((m) =>
    '<tr class="pick" data-uid="' + esc(m.userId) + '">' +
      '<td><div style="display:flex;align-items:center;gap:9px;"><span class="mini-av" style="width:28px;height:28px;">' + avatarHtml(m) + '</span><div><div style="font-weight:600;">' + esc(m.displayName) + '</div><div class="mono" style="font-size:10px;color:var(--muted);">@' + esc(m.username) + '</div></div></div></td>' +
      '<td class="mono" style="color:var(--gold);">' + esc(m.userId) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(m.regionLabel) + '</td>' +
      '<td class="mono" style="font-size:11px;color:var(--muted);">' + esc(fmtDate(m.joinedAt)) + '</td>' +
      '<td class="mono" style="color:var(--jade);font-weight:700;">' + fmtNum(m.cardCount) + '</td>' +
      '<td class="mono">' + fmtNum(m.gold) + '</td>' +
      '<td class="mono">' + fmtNum(m.tickets) + '</td>' +
      '<td class="mono">' + fmtNum(m.gems) + '</td>' +
      '<td><button class="btn sec sm manage-row-btn" data-uid="' + esc(m.userId) + '">Manage ›</button></td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="9" class="mono" style="color:var(--muted);padding:16px;">No players found.</td></tr>';

  $("playersDirBody").querySelectorAll(".manage-row-btn").forEach((b) => {
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      $("targetUserInput").value = b.dataset.uid;
      switchTab("controls");
      inspectTargetUser();
    });
  });

  if (!selectedMemberId && globeMembers.length > 0) selectMember(globeMembers[0], false);
  else if (selectedMemberId) {
    const up = globeMembers.find((x) => x.userId === selectedMemberId);
    if (up) selectMember(up, false);
  }
}

async function refreshAudit() {
  const data = await api("/api/admin/audit");
  const list = data.entries || [];
  $("auditCountSub").textContent = list.length + " Recent Events";
  $("auditTableBody").innerHTML = list.map((e) =>
    '<tr>' +
      '<td class="mono" style="font-size:11px;color:var(--muted);">' + esc(fmtDate(e.createdAt)) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(e.actor) + '</td>' +
      '<td class="mono" style="color:var(--jade);font-weight:700;">' + esc(e.action) + '</td>' +
      '<td class="mono">' + esc(e.targetUserId) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(JSON.stringify(e.details)) + '</td>' +
      '<td style="color:var(--muted);">' + esc(e.reason || "—") + '</td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="6" class="mono" style="color:var(--muted);padding:16px;">No admin audit entries recorded yet.</td></tr>';
}

async function inspectTargetUser() {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const d = await api("/api/admin/user/" + encodeURIComponent(uid));
    const inv = d.inventory || {};
    $("targetInspectResult").innerHTML =
      'CARDS <b style="color:var(--jade);">' + fmtNum(d.cardCount) + '</b> · ' +
      'COSMETICS <b>' + fmtNum(d.cosmeticCount) + '</b> · ' +
      'GOLD <b style="color:var(--gold);">' + fmtNum(inv.gold || 0) + '</b> · ' +
      'TICKETS <b>' + fmtNum(inv.tickets || 0) + '</b> · ' +
      'GEMS <b>' + fmtNum(inv.gems || 0) + '</b> · ' +
      'GLASS STARS <b>' + fmtNum(inv.glass_star_entity || 0) + '</b> · ' +
      'MYSTIC DYES <b>' + fmtNum(inv.mystic_dye || 0) + '</b>';
  } catch (err) { showToast(err.message, true); }
}

async function loadCharacters(q) {
  const data = await api("/api/admin/characters?q=" + encodeURIComponent(q || ""));
  $("charSelect").innerHTML = (data.characters || [])
    .map((c) => '<option value="' + esc(c.id) + '">' + esc(c.name) + ' — ' + esc(c.series) + '</option>')
    .join("");
  syncCustomSelect($("charSelect"));
}
function populateCosmeticPresets() {
  if (!catalog) return;
  const list = $("cosType").value === "aura" ? catalog.auras : catalog.frames;
  $("cosPreset").innerHTML = list.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>').join("");
  syncCustomSelect($("cosPreset"));
}

function updateLiveClock() {
  const now = new Date();
  $("topClock").textContent = now.toLocaleTimeString([], { hour12: false });
  const est = liveUptimeBaseMs + (Date.now() - liveUptimeSyncedAt);
  $("topUptime").textContent = fmtUptime(est);
  if ($("srvDotUptime") && lastTelemetry) {
    $("srvDotUptime").innerHTML = renderDotMatrix(fmtUptimeColon(est), 3.8);
  }
}

async function bootApp() {
  $("loginView").style.display = "none";
  $("appView").style.display = "flex";
  requestAnimationFrame(() => {
    const act = document.querySelector(".nav-btn.active");
    if (act) positionNavSlider(act);
    resizeEarthStage();
  });

  catalog = await api("/api/admin/catalog");
  $("itemSlug").innerHTML = catalog.items.map((i) => '<option value="' + esc(i.slug) + '">' + esc(i.name) + ' (' + esc(i.slug) + ')</option>').join("");
  populateCosmeticPresets();
  upgradeAllSelects();
  updateLiveClock();
  await Promise.all([loadCharacters(""), refreshTelemetry(), refreshGlobeAndPlayers(), refreshAudit()]);

  setInterval(updateLiveClock, 1000);
  // True live 5-second sync across Telemetry, 3D Globe Beacons, Join Feed, Players & Audit (ZERO reload!)
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    refreshTelemetry();
    refreshGlobeAndPlayers(true);
    if ($("tab-server")?.classList.contains("active")) {
      refreshAudit();
    }
  }, 5000);
}

/* ---- Event Bindings ---- */
window.addEventListener("resize", () => {
  resizeEarthStage();
  const act = document.querySelector(".nav-btn.active");
  if (act) positionNavSlider(act);
});
$("loginBtn").onclick = async () => {
  try {
    await api("/api/admin/login", "POST", { secret: $("secretInput").value });
    $("secretInput").value = "";
    await bootApp();
  } catch (err) { showToast(err.message, true); }
};
$("secretInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("loginBtn").click(); });
$("logoutBtn").onclick = async () => { await api("/api/admin/logout", "POST").catch(() => {}); location.reload(); };
$("toggleSpinBtn").onclick = () => { autoSpin = !autoSpin; $("toggleSpinBtn").textContent = autoSpin ? "Pause" : "Orbit"; };
$("guildScopeSelect").onchange = (e) => {
  selectedGuildId = e.target.value;
  knownMemberIds = null;
  selectedMemberId = null;
  Promise.all([refreshTelemetry(), refreshGlobeAndPlayers(false)]);
};
$("scopeAllBtn").onclick = () => {
  selectedGuildId = "all";
  knownMemberIds = null;
  selectedMemberId = null;
  if ($("guildScopeSelect")) {
    $("guildScopeSelect").value = "all";
    syncCustomSelect($("guildScopeSelect"));
  }
  Promise.all([refreshTelemetry(), refreshGlobeAndPlayers(false)]);
};
$("playerRefreshBtn").onclick = () => refreshGlobeAndPlayers();
$("playerSearchInput").addEventListener("input", () => { clearTimeout(window.__psT); window.__psT = setTimeout(() => refreshGlobeAndPlayers(), 220); });
$("inspectTargetBtn").onclick = () => inspectTargetUser();
$("cosType").onchange = populateCosmeticPresets;
$("charSearch").addEventListener("input", (e) => { clearTimeout(window.__csT); window.__csT = setTimeout(() => loadCharacters(e.target.value), 180); });

$("itemSubmitBtn").onclick = async () => {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const r = await api("/api/admin/item", "POST", {
      targetUserId: uid, itemSlug: $("itemSlug").value, mode: $("itemMode").value,
      amount: Number($("itemAmount").value), reason: $("itemReason").value.trim() || null,
    });
    showToast(r.result.itemName + ": " + fmtNum(r.result.before) + " -> " + fmtNum(r.result.after));
    await Promise.all([refreshTelemetry(), refreshGlobeAndPlayers(), refreshAudit(), inspectTargetUser()]);
  } catch (err) { showToast(err.message, true); }
};
document.querySelectorAll(".quick-grant").forEach((b) => {
  b.addEventListener("click", async () => {
    const uid = $("targetUserInput").value.trim();
    if (!uid) return showToast("Enter a target Discord User ID first.", true);
    try {
      const r = await api("/api/admin/item", "POST", {
        targetUserId: uid, itemSlug: b.dataset.slug, mode: "add", amount: Number(b.dataset.amt), reason: "Quick founder grant",
      });
      showToast("+" + fmtNum(b.dataset.amt) + " " + r.result.itemName + " granted!");
      await Promise.all([refreshTelemetry(), refreshGlobeAndPlayers(), refreshAudit(), inspectTargetUser()]);
    } catch (err) { showToast(err.message, true); }
  });
});
$("mintSubmitBtn").onclick = async () => {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const r = await api("/api/admin/mint-card", "POST", {
      targetUserId: uid, characterQuery: $("charSelect").value || $("charSearch").value, stars: Number($("charStars").value),
    });
    showToast("Minted " + r.result.character.name + " [" + r.result.code + "] #" + r.result.printNumber);
    await Promise.all([refreshTelemetry(), refreshGlobeAndPlayers(), refreshAudit(), inspectTargetUser()]);
  } catch (err) { showToast(err.message, true); }
};
$("cosGrantBtn").onclick = async () => {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const r = await api("/api/admin/grant-cosmetic", "POST", { targetUserId: uid, type: $("cosType").value, presetQuery: $("cosPreset").value });
    showToast("Granted " + r.result.presetName + " to " + uid);
    await Promise.all([refreshAudit(), inspectTargetUser()]);
  } catch (err) { showToast(err.message, true); }
};
$("cosRemoveBtn").onclick = async () => {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const r = await api("/api/admin/remove-cosmetic", "POST", { targetUserId: uid, type: $("cosType").value, presetQuery: $("cosPreset").value });
    showToast("Removed " + r.result.presetId + " from " + uid);
    await Promise.all([refreshAudit(), inspectTargetUser()]);
  } catch (err) { showToast(err.message, true); }
};
$("resetCdBtn").onclick = async () => {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    await api("/api/admin/reset-cooldowns", "POST", { targetUserId: uid });
    showToast("Cleared all cooldowns for " + uid);
    await refreshAudit();
  } catch (err) { showToast(err.message, true); }
};
$("backupNowBtn").onclick = async () => {
  try {
    $("backupStatusText").textContent = "Creating compressed SQLite snapshot...";
    const r = await api("/api/admin/backup", "POST");
    $("backupStatusText").textContent = "Saved " + r.filename + " (" + r.compressedKb + " KB · " + r.userCount + " users)";
    showToast("Backup saved: " + r.filename);
  } catch (err) {
    $("backupStatusText").textContent = "Backup failed: " + err.message;
    showToast(err.message, true);
  }
};
$("refreshSrvBtn").onclick = () => Promise.all([refreshTelemetry(), refreshAudit()]);

let oauthInfo = { googleConfigured: false, githubConfigured: false, googleCallbackUrl: "", githubCallbackUrl: "" };
$("googleLoginBtn").onclick = () => {
  if (oauthInfo.googleConfigured) {
    location.href = "/api/admin/auth/google";
    return;
  }
  const h = $("oauthSetupHint");
  h.innerHTML = '<b style="color:var(--gold);">Enable Google (Gmail) Sign-In in .env:</b><br/>GOOGLE_CLIENT_ID=...<br/>GOOGLE_CLIENT_SECRET=...<br/>ADMIN_ALLOWED_EMAILS=you@gmail.com<br/><span style="color:var(--muted);">Redirect URI: ' + esc(oauthInfo.googleCallbackUrl) + '</span>';
  h.style.display = "block";
};
$("githubLoginBtn").onclick = () => {
  if (oauthInfo.githubConfigured) {
    location.href = "/api/admin/auth/github";
    return;
  }
  const h = $("oauthSetupHint");
  h.innerHTML = '<b style="color:var(--gold);">Enable GitHub Sign-In in .env:</b><br/>GITHUB_CLIENT_ID=...<br/>GITHUB_CLIENT_SECRET=...<br/>ADMIN_ALLOWED_GITHUB=your_github_username<br/><span style="color:var(--muted);">Callback URL: ' + esc(oauthInfo.githubCallbackUrl) + '</span>';
  h.style.display = "block";
};

initWebGLEarth();
resizeEarthStage();
requestAnimationFrame(renderSpaceAndEarth);

(async () => {
  try {
    const authErr = new URLSearchParams(location.search).get("auth_error");
    if (authErr) {
      showToast(authErr, true);
      history.replaceState({}, "", "/");
    }
    const s = await api("/api/admin/session");
    if (s.oauth) oauthInfo = s.oauth;
    if (s.authenticated) await bootApp();
    else $("loginView").style.display = "flex";
  } catch {
    $("loginView").style.display = "flex";
  }
})();
</script>
</body>
</html>`;

app.get("/", (_req: Request, res: Response) => {
  res.type("html").send(DASHBOARD_HTML);
});

const server = app.listen(ADMIN_PORT, ADMIN_HOST, () => {
  if (LIVE_CLOUD_MODE) {
    console.log(`\n✦ KAGERA Founder Admin Console LIVE on port ${ADMIN_PORT} (passphrase-protected)`);
    console.log(`  Zero Discord admin commands exposed · 5-try brute-force lockout active.\n`);
  } else {
    console.log(`\n✦ KAGERA Founder Admin Console running privately at http://${ADMIN_HOST}:${ADMIN_PORT}`);
    console.log(`  Bound strictly to localhost (127.0.0.1) — zero public/Discord exposure.\n`);
  }
});

function shutdownAdmin(): void {
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
}

process.once("SIGINT", shutdownAdmin);
process.once("SIGTERM", shutdownAdmin);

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

// ---- Auth Routes ----
app.get("/api/admin/session", (req: Request, res: Response) => {
  res.json({ authenticated: verifySessionToken(req.headers.cookie) });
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
  const expiresAt = now + SESSION_TTL_MS;
  const token = signSessionToken(expiresAt);
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  );
  res.json({ ok: true });
});

app.post("/api/admin/logout", requireFounderAuth, (_req: Request, res: Response) => {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

// ---- Telemetry, Globe & Catalog Routes ----
app.get("/api/admin/telemetry", requireFounderAuth, (_req: Request, res: Response) => {
  res.json(adminGetTelemetryOverview(db));
});

app.get("/api/admin/globe", requireFounderAuth, (req: Request, res: Response) => {
  const q = String(req.query.q ?? "");
  res.json({ members: adminGetGlobeMembers(db, q, 200) });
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

// ---- KAGERA Photorealistic 3D Earth Command Screen (WebGL + DataV Precision HUD) ----
const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>KAGERA · Global Command Screen</title>
<style>
  :root {
    --space-0: #0a0f17;
    --space-1: #111824;
    --glass: rgba(15, 20, 29, 0.76);
    --glass-strong: rgba(13, 18, 26, 0.90);
    --line: rgba(255, 255, 255, 0.085);
    --line-hi: rgba(255, 255, 255, 0.20);
    --text: #eef4fa;
    --muted: #7f8ea3;
    --teal: #3ee6c8;
    --coral: #ff7a2f;
    --gold: #f5c242;
    --blue: #52a8ff;
    --crimson: #e11d3f;
    --mono: 'JetBrains Mono', 'Cascadia Mono', Consolas, monospace;
    --sans: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    width: 100%;
    height: 100%;
    background: var(--space-0);
    color: var(--text);
    font-family: var(--sans);
    overflow: hidden;
  }
  .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }

  /* Full-Bleed Deep Space + WebGL Photorealistic 3D Earth Stage */
  .earth-viewport {
    position: fixed;
    inset: 0;
    z-index: 0;
    background:
      radial-gradient(ellipse 72% 76% at 50% 52%, #192434 0%, #0d131d 55%, #070b11 100%);
    transition: opacity 0.45s var(--ease), filter 0.45s var(--ease);
  }
  .earth-viewport.dimmed {
    opacity: 0.36;
    filter: saturate(0.75) blur(1.5px);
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

  /* Subtle DataV glass card */
  .glass-panel {
    background: var(--glass);
    border: 1px solid var(--line);
    border-radius: 4px;
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    box-shadow: 0 18px 46px rgba(0, 0, 0, 0.42);
    transition: border-color 0.25s var(--ease), transform 0.32s var(--ease);
  }
  .glass-panel:hover { border-color: rgba(255, 255, 255, 0.14); }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px 10px;
    border-bottom: 1px solid var(--line);
  }
  .panel-title-wrap { display: flex; align-items: center; gap: 9px; }
  .panel-ico {
    width: 18px; height: 18px;
    border-radius: 3px;
    border: 1px solid rgba(62, 230, 200, 0.45);
    display: grid; place-items: center;
    color: var(--teal);
    font-size: 10px;
    font-family: var(--mono);
  }
  .panel-title { font-size: 13px; font-weight: 700; letter-spacing: 0.02em; color: var(--text); }
  .panel-sub { font-size: 10px; color: var(--muted); font-family: var(--mono); margin-top: 1px; }
  .panel-body { padding: 13px 16px 14px; }

  /* Login Overlay */
  .login-stage {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(6, 10, 16, 0.52);
    backdrop-filter: blur(8px);
  }
  .login-card {
    width: 100%;
    max-width: 430px;
    padding: 28px 30px;
    animation: fadeUp 0.5s var(--ease) both;
  }
  .kagera-logo {
    font-weight: 900;
    font-size: 24px;
    font-style: italic;
    letter-spacing: -0.04em;
    background: linear-gradient(105deg, #52a8ff 0%, #3ee6c8 45%, #ff7a2f 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    line-height: 1;
  }
  .login-badge {
    display: inline-flex; align-items: center; gap: 7px;
    font-family: var(--mono); font-size: 10px; letter-spacing: 0.12em;
    color: var(--teal); border: 1px solid rgba(62, 230, 200, 0.3);
    background: rgba(62, 230, 200, 0.08);
    padding: 4px 10px; border-radius: 3px; margin-bottom: 14px;
  }

  /* Main App Shell floating over full-bleed 3D Earth */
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

  /* Top Floating Header (Exact Alibaba DataV Balance!) */
  .top-header {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 14px;
    padding: 4px 2px 12px;
    flex-shrink: 0;
  }
  .brand-lockup { display: flex; align-items: center; gap: 11px; white-space: nowrap; }
  .brand-title-col { display: flex; flex-direction: column; }
  .brand-main { font-size: 14.5px; font-weight: 700; letter-spacing: 0.02em; display: flex; align-items: center; gap: 8px; }
  .brand-sub { font-family: var(--mono); font-size: 9.5px; letter-spacing: 0.12em; color: var(--muted); text-transform: uppercase; margin-top: 2px; }
  .live-dot {
    width: 7px; height: 7px; border-radius: 50%; background: var(--teal);
    box-shadow: 0 0 10px var(--teal);
    animation: pulseSoft 2.2s infinite;
  }
  .live-dot.off { background: var(--crimson); box-shadow: 0 0 10px var(--crimson); }

  /* Center Smooth Sliding Pill Navigation */
  .nav-pills {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-self: center;
    gap: 2px;
    padding: 4px;
    border-radius: 999px;
    background: rgba(14, 19, 28, 0.78);
    border: 1px solid var(--line-hi);
    backdrop-filter: blur(16px);
  }
  .nav-slider {
    position: absolute;
    top: 4px; left: 4px; bottom: 4px;
    border-radius: 999px;
    background: linear-gradient(135deg, rgba(62, 230, 200, 0.22), rgba(82, 168, 255, 0.18));
    border: 1px solid rgba(62, 230, 200, 0.55);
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
    letter-spacing: 0.02em;
    padding: 6px 16px;
    border-radius: 999px;
    cursor: pointer;
    transition: color 0.25s var(--ease);
    white-space: nowrap;
  }
  .nav-btn:hover { color: var(--text); }
  .nav-btn.active { color: #ffffff; }

  /* Top-Right Live Wispbyte Telemetry (Exact TIME | CPU | RAM | UPTIME single-line layout!) */
  .top-telemetry {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    flex-wrap: nowrap;
    white-space: nowrap;
  }
  .tele-block {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding-left: 12px;
    border-left: 1px solid rgba(255, 255, 255, 0.12);
    white-space: nowrap;
  }
  .tele-block:first-child { border-left: none; padding-left: 0; }
  .tele-k { font-family: var(--mono); font-size: 8.5px; letter-spacing: 0.12em; color: var(--muted); text-transform: uppercase; }
  .tele-v { font-family: var(--mono); font-size: 13.5px; font-weight: 700; color: var(--text); margin-top: 2px; display: inline-flex; align-items: baseline; gap: 4px; white-space: nowrap; }
  .tele-v small { font-size: 10px; font-weight: 500; color: var(--muted); white-space: nowrap; }
  .tele-v.teal { color: var(--teal); }
  .tele-v.coral { color: var(--coral); }

  /* Stage Content Area */
  .stage-main {
    flex: 1;
    min-height: 0;
    position: relative;
    pointer-events: none;
  }
  .tab-view {
    position: absolute;
    inset: 0;
    display: none;
    pointer-events: none;
  }
  .tab-view.active {
    display: flex;
    animation: viewFade 0.4s var(--ease) both;
  }

  /* TAB 1: FULL-BLEED 3D EARTH COMMAND SCREEN (Left Rail + Open Center Space + Right Rail) */
  .command-layout {
    width: 100%;
    height: 100%;
    display: grid;
    grid-template-columns: 342px 1fr 358px;
    gap: 16px;
    pointer-events: none;
  }
  .rail {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    pointer-events: auto;
  }
  .rail-panel-grow { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .rail-panel-grow .panel-body { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }

  /* Center Open Earth Space + Bottom Floating Member Inspector Pill */
  .center-stage {
    position: relative;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    padding: 4px 0 8px;
  }
  .globe-controls-bar {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 5px 12px;
    border-radius: 999px;
    background: rgba(14, 19, 28, 0.68);
    border: 1px solid var(--line);
    backdrop-filter: blur(12px);
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--muted);
  }
  .globe-controls-bar b { color: var(--gold); }

  /* Floating Member Profile Popover (Bottom Center over Earth!) */
  .member-spotlight {
    pointer-events: auto;
    width: 100%;
    max-width: 520px;
    padding: 12px 16px;
    display: grid;
    grid-template-columns: 52px 1fr auto;
    align-items: center;
    gap: 14px;
    border-color: rgba(245, 194, 66, 0.34);
    background: rgba(12, 17, 25, 0.86);
    animation: fadeUp 0.35s var(--ease) both;
  }
  .spot-av {
    width: 52px; height: 52px; border-radius: 50%;
    border: 2px solid var(--gold);
    background: #141c28;
    overflow: hidden; display: grid; place-items: center;
    font-family: var(--mono); font-weight: 800; color: var(--gold); font-size: 16px;
  }
  .spot-av img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .spot-name { font-size: 14px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
  .spot-id {
    font-family: var(--mono); font-size: 10px; color: var(--gold);
    background: rgba(245, 194, 66, 0.12); border: 1px solid rgba(245, 194, 66, 0.3);
    padding: 2px 6px; border-radius: 3px; cursor: pointer;
  }
  .spot-meta { font-family: var(--mono); font-size: 10.5px; color: var(--muted); margin-top: 4px; display: flex; flex-wrap: wrap; gap: 10px; }
  .spot-meta span b { color: var(--text); font-weight: 600; }

  /* Stat Headlines (Exact Alibaba Teal Numbers!) */
  .stat-duo { display: flex; align-items: baseline; gap: 22px; margin-bottom: 12px; }
  .stat-duo .lbl { font-size: 11px; color: var(--muted); margin-right: 6px; }
  .stat-duo .num { font-family: var(--mono); font-size: 19px; font-weight: 800; color: var(--teal); }

  /* Horizontal Bar Rows (Module 1) */
  .hbar-section { margin-top: 8px; }
  .hbar-caption { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--muted); margin-bottom: 7px; font-family: var(--mono); }
  .hbar-row { display: grid; grid-template-columns: 62px 1fr 42px; align-items: center; gap: 8px; margin-bottom: 7px; font-size: 11px; }
  .hbar-lbl { color: var(--muted); font-family: var(--mono); font-size: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hbar-track {
    height: 7px;
    background: rgba(255, 255, 255, 0.06);
    border-radius: 1px;
    overflow: hidden;
    position: relative;
  }
  .hbar-fill {
    height: 100%;
    border-radius: 1px;
    transition: width 0.65s var(--ease);
  }
  .hbar-val { font-family: var(--mono); font-size: 10.5px; color: var(--text); text-align: right; }

  /* Dual Donut Rings (Module 2 — Exact Reference Style!) */
  .donut-row {
    display: grid;
    grid-template-columns: 92px 1fr;
    align-items: center;
    gap: 14px;
    padding: 8px 0;
  }
  .donut-row + .donut-row { border-top: 1px solid var(--line); margin-top: 6px; padding-top: 12px; }
  .donut-legend { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 10px; }
  .dl-item .k { font-size: 10px; color: var(--muted); display: flex; align-items: center; gap: 5px; }
  .dl-item .dot { width: 5px; height: 5px; border-radius: 50%; display: inline-block; }
  .dl-item .v { font-family: var(--mono); font-size: 15px; font-weight: 700; color: var(--text); margin-top: 2px; }
  .dl-item .v small { font-size: 10px; color: var(--muted); font-weight: 500; margin-left: 4px; }

  /* Diverging Bar Chart (Module 3 — Exact Top-Right Chart!) */
  .diverging-box { width: 100%; height: 186px; }
  .diverging-box svg { width: 100%; height: 100%; display: block; }

  /* Live Join Log Table (Module 4 — Exact Bottom-Right Manifest!) */
  .manifest-scroll { flex: 1; min-height: 0; overflow-y: auto; }
  .manifest-scroll::-webkit-scrollbar, .subtab-scroll::-webkit-scrollbar { width: 5px; }
  .manifest-scroll::-webkit-scrollbar-thumb, .subtab-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.14); border-radius: 4px; }

  table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  thead th {
    position: sticky; top: 0;
    background: rgba(24, 31, 43, 0.94);
    color: var(--muted);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    padding: 7px 8px;
    text-align: left;
  }
  tbody td { padding: 7px 8px; border-bottom: 1px solid rgba(255, 255, 255, 0.055); }
  tbody tr.pick { cursor: pointer; transition: background 0.18s var(--ease); }
  tbody tr.pick:hover, tbody tr.pick.selected { background: rgba(62, 230, 200, 0.10); }
  .mini-av {
    width: 22px; height: 22px; border-radius: 50%;
    border: 1px solid rgba(245, 194, 66, 0.55);
    background: #172030; overflow: hidden; display: inline-grid; place-items: center;
    font-family: var(--mono); font-size: 9px; color: var(--gold); font-weight: 700; flex-shrink: 0;
  }
  .mini-av img { width: 100%; height: 100%; object-fit: cover; display: block; }

  /* Sub-Tab Glass Workspaces (Players / Controls / Server & Audit) */
  .subtab-scroll {
    width: 100%;
    height: 100%;
    overflow-y: auto;
    pointer-events: auto;
    padding: 4px 2px 16px;
  }
  .workspace-inner { max-width: 1320px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
  .ctrl-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; }
  .srv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }

  /* Forms & Controls */
  label { display: block; font-family: var(--mono); font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); margin: 10px 0 5px; }
  input, select {
    width: 100%;
    background: rgba(7, 11, 17, 0.88);
    color: var(--text);
    border: 1px solid var(--line-hi);
    border-radius: 3px;
    padding: 9px 11px;
    font-size: 13px;
    font-family: var(--sans);
    outline: none;
    transition: border-color 0.2s var(--ease), box-shadow 0.2s var(--ease);
  }
  input:focus, select:focus { border-color: var(--teal); box-shadow: 0 0 0 2px rgba(62, 230, 200, 0.16); }
  .btn {
    background: var(--teal);
    color: #071217;
    border: none;
    border-radius: 3px;
    padding: 8px 14px;
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    transition: transform 0.18s var(--ease), filter 0.18s var(--ease);
  }
  .btn:hover { filter: brightness(1.08); transform: translateY(-1px); }
  .btn.sec { background: rgba(255,255,255,0.06); color: var(--text); border: 1px solid var(--line-hi); }
  .btn.sec:hover { border-color: var(--teal); color: var(--teal); }
  .btn.coral { background: var(--coral); color: #fff; }
  .btn.danger { background: var(--crimson); color: #fff; }
  .btn.sm { padding: 5px 10px; font-size: 10px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 10px; }

  .meter-track { width: 100%; height: 7px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden; margin-top: 6px; }
  .meter-fill { height: 100%; background: var(--teal); transition: width 0.55s var(--ease); }

  /* Globe Hover Tooltip */
  .globe-tip {
    position: fixed;
    pointer-events: none;
    z-index: 50;
    background: rgba(11, 16, 24, 0.94);
    border: 1px solid rgba(245, 194, 66, 0.7);
    border-radius: 4px;
    padding: 9px 11px;
    font-family: var(--mono);
    font-size: 11px;
    display: none;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
    min-width: 200px;
  }

  /* Toast */
  .toast {
    position: fixed; bottom: 20px; right: 20px; z-index: 90;
    background: rgba(12, 18, 27, 0.96); border: 1px solid var(--teal); color: var(--text);
    padding: 11px 16px; border-radius: 4px; font-family: var(--mono); font-size: 12px;
    display: none; max-width: 440px; box-shadow: 0 12px 30px rgba(0,0,0,0.6);
    animation: fadeUp 0.26s var(--ease) both;
  }
  .toast.err { border-color: var(--crimson); }

  @keyframes pulseSoft {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.8); }
  }
  @keyframes viewFade {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @media (max-width: 1180px) {
    html, body { overflow: auto; }
    .hud-shell { position: relative; min-height: 100vh; }
    .top-header { grid-template-columns: 1fr; justify-items: start; }
    .command-layout { grid-template-columns: 1fr; height: auto; }
    .center-stage { min-height: 460px; }
    .srv-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>

<!-- FULL-BLEED PHOTOREALISTIC 3D EARTH STAGE (WebGL + 2D Callout Overlay) -->
<div id="earthViewport" class="earth-viewport">
  <canvas id="spaceCanvas"></canvas>
  <canvas id="earthWebGL"></canvas>
  <canvas id="earthOverlay"></canvas>
</div>
<div id="globeTip" class="globe-tip"></div>

<!-- LOGIN GATE -->
<div id="loginView" class="login-stage" style="display:none;">
  <div class="glass-panel login-card">
    <div class="login-badge"><span class="live-dot"></span>${LIVE_CLOUD_MODE ? "WISPBYTE LIVE · PASSPHRASE PROTECTED" : "127.0.0.1 LOCALHOST ONLY"}</div>
    <div class="kagera-logo" style="font-size:30px;margin-bottom:8px;">KAGERA</div>
    <div style="font-size:15px;font-weight:700;margin-bottom:6px;">Global Founder Command Screen</div>
    <p style="font-size:12.5px;color:var(--muted);line-height:1.55;margin:0 0 18px;">Enter your <code class="mono" style="color:var(--teal);">KAGERA_ADMIN_SECRET</code> from <code class="mono">.env</code> to access live 3D Earth telemetry, Wispbyte runtime monitors, and vault controls.</p>
    <label>Founder Passphrase</label>
    <input id="secretInput" type="password" placeholder="Enter KAGERA_ADMIN_SECRET" autocomplete="current-password" />
    <div class="row" style="margin-top:16px;"><button id="loginBtn" class="btn" style="width:100%;padding:11px;">UNLOCK COMMAND SCREEN</button></div>
  </div>
</div>

<!-- MAIN COMMAND HUD -->
<div id="appView" class="hud-shell" style="display:none;">
  <header class="top-header">
    <div class="brand-lockup">
      <div class="kagera-logo">KGR</div>
      <div class="brand-title-col">
        <div class="brand-main">
          <span>KAGERA Command Center</span>
          <span id="onlineDot" class="live-dot"></span>
        </div>
        <div class="brand-sub"><span id="onlineLabel">SYNCING</span> · <span id="hostNodeLabel">WISPBYTE</span></div>
      </div>
    </div>

    <nav class="nav-pills" id="navPills">
      <div class="nav-slider" id="navSlider"></div>
      <button class="nav-btn active" data-tab="command">Command</button>
      <button class="nav-btn" data-tab="players">Players</button>
      <button class="nav-btn" data-tab="controls">Controls</button>
      <button class="nav-btn" data-tab="server">Server &amp; Audit</button>
    </nav>

    <div class="top-telemetry">
      <div class="tele-block">
        <span class="tele-k">TIME</span>
        <span class="tele-v"><span id="topClock">--:--:--</span><small id="topDate">----.--.--</small></span>
      </div>
      <div class="tele-block">
        <span class="tele-k">CPU</span>
        <span id="topCpu" class="tele-v teal">0.0%</span>
      </div>
      <div class="tele-block">
        <span class="tele-k">MEMORY</span>
        <span class="tele-v"><span id="topRam">0 MB</span><small id="topRamLim">/ 512</small></span>
      </div>
      <div class="tele-block">
        <span class="tele-k">UPTIME</span>
        <span id="topUptime" class="tele-v">0m 0s</span>
      </div>
      <button id="logoutBtn" class="btn sec sm">LOCK</button>
    </div>
  </header>

  <main class="stage-main">
    <!-- TAB 1: FULL-BLEED 3D EARTH COMMAND SCREEN -->
    <section id="tab-command" class="tab-view active">
      <div class="command-layout">
        <!-- LEFT FLOATING RAIL -->
        <div class="rail">
          <div class="glass-panel">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <div class="panel-ico">V</div>
                <div>
                  <div class="panel-title">Vault Statistics</div>
                  <div class="panel-sub">REAL-TIME SQLITE TELEMETRY</div>
                </div>
              </div>
            </div>
            <div class="panel-body">
              <div class="stat-duo">
                <div><span class="lbl">Members</span><span id="kpiMembers" class="num">0</span></div>
                <div><span class="lbl">Cards</span><span id="kpiCards" class="num">0</span></div>
              </div>

              <div class="hbar-section">
                <div class="hbar-caption"><span>Card Rarity Breakdown</span><span style="color:var(--teal);">■ Count</span></div>
                <div id="starBarsBox"></div>
              </div>

              <div class="hbar-section" style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line);">
                <div class="hbar-caption"><span>Live Systems Supply</span><span style="color:var(--coral);">■ Active</span></div>
                <div id="supplyBarsBox"></div>
              </div>
            </div>
          </div>

          <div class="glass-panel rail-panel-grow">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <div class="panel-ico">D</div>
                <div>
                  <div class="panel-title">Collector Distribution</div>
                  <div class="panel-sub">ECONOMY &amp; REGION BREAKDOWN</div>
                </div>
              </div>
            </div>
            <div class="panel-body" style="justify-content:center;">
              <div class="donut-row">
                <div id="donutEcon"></div>
                <div class="donut-legend" id="donutEconLegend"></div>
              </div>
              <div class="donut-row">
                <div id="donutRegion"></div>
                <div class="donut-legend" id="donutRegionLegend"></div>
              </div>
            </div>
          </div>
        </div>

        <!-- CENTER OPEN SPACE OVER PHOTOREALISTIC 3D EARTH -->
        <div class="center-stage">
          <div class="globe-controls-bar">
            <span><b id="beaconCountText">0</b> YELLOW JOIN BEACONS</span>
            <span>·</span>
            <span id="coordReadout">14.6°N 121.0°E</span>
            <button id="toggleSpinBtn" class="btn sec sm" style="border-radius:999px;padding:3px 10px;">PAUSE</button>
          </div>

          <!-- Floating Selected Member Spotlight Card -->
          <div id="memberSpotlight" class="glass-panel member-spotlight">
            <div id="spotAvatar" class="spot-av">KG</div>
            <div style="min-width:0;">
              <div class="spot-name">
                <span id="spotName" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Select any player beacon</span>
                <span id="spotId" class="spot-id" title="Click to copy Discord ID">ID: --</span>
              </div>
              <div class="spot-meta">
                <span>Region: <b id="spotRegion">--</b></span>
                <span>Joined: <b id="spotJoined">--</b></span>
                <span>Cards: <b id="spotCards">0</b></span>
                <span>Gold: <b id="spotGold">0</b></span>
              </div>
            </div>
            <button id="spotManageBtn" class="btn sm">MANAGE →</button>
          </div>
        </div>

        <!-- RIGHT FLOATING RAIL -->
        <div class="rail">
          <div class="glass-panel">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <div class="panel-ico">A</div>
                <div>
                  <div class="panel-title">Activity Distribution</div>
                  <div class="panel-sub">10-DAY DROPS (UP) · JOINS (DOWN)</div>
                </div>
              </div>
            </div>
            <div class="panel-body">
              <div class="stat-duo" style="margin-bottom:6px;">
                <div><span class="lbl">10-Day Total</span><span id="kpiFlowTotal" class="num">0</span></div>
                <div style="margin-left:auto;font-family:var(--mono);font-size:10px;color:var(--muted);">
                  <span style="color:var(--coral);">■ Drops</span> &nbsp;
                  <span style="color:var(--teal);">■ Joins</span>
                </div>
              </div>
              <div id="divergingChart" class="diverging-box"></div>
            </div>
          </div>

          <div class="glass-panel rail-panel-grow">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <div class="panel-ico">J</div>
                <div>
                  <div class="panel-title">Live Member Join Feed</div>
                  <div class="panel-sub">CLICK ROW TO FOCUS GLOBE</div>
                </div>
              </div>
            </div>
            <div class="panel-body" style="padding:0;">
              <div class="manifest-scroll">
                <table>
                  <thead><tr><th>Time</th><th>Player</th><th>Region</th><th style="text-align:right;">Cards</th></tr></thead>
                  <tbody id="joinManifestBody"></tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 2: PLAYERS DIRECTORY -->
    <section id="tab-players" class="tab-view">
      <div class="subtab-scroll">
        <div class="workspace-inner">
          <div class="glass-panel">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <div class="panel-ico">P</div>
                <div>
                  <div class="panel-title">Server Member Directory &amp; Join Telemetry</div>
                  <div class="panel-sub">REAL DISCORD PROFILES, ICONS, LOCALES &amp; BALANCES</div>
                </div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <input id="playerSearchInput" placeholder="Search name, Discord ID, or region..." style="width:280px;padding:7px 10px;" />
                <button id="playerRefreshBtn" class="btn sec sm">REFRESH</button>
              </div>
            </div>
            <div class="panel-body" style="padding:0;">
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
      </div>
    </section>

    <!-- TAB 3: FOUNDER ADMIN CONTROLS -->
    <section id="tab-controls" class="tab-view">
      <div class="subtab-scroll">
        <div class="workspace-inner">
          <div class="glass-panel">
            <div class="panel-head">
              <div class="panel-title-wrap">
                <div class="panel-ico">T</div>
                <div>
                  <div class="panel-title">Active Target Player</div>
                  <div class="panel-sub">ENTER DISCORD ID OR CLICK MANAGE FROM GLOBE / PLAYERS</div>
                </div>
              </div>
            </div>
            <div class="panel-body">
              <div class="row" style="margin-top:0;">
                <input id="targetUserInput" class="mono" placeholder="Discord User ID (e.g. 1353346349680300032)" style="flex:1;min-width:260px;" />
                <button id="inspectTargetBtn" class="btn sec">INSPECT WALLET</button>
              </div>
              <div id="targetInspectResult" class="mono" style="margin-top:10px;font-size:11.5px;color:var(--muted);"></div>
            </div>
          </div>

          <div class="ctrl-grid">
            <div class="glass-panel">
              <div class="panel-head"><div class="panel-title">Currency &amp; Items</div><span class="panel-sub">ATOMIC SQLITE</span></div>
              <div class="panel-body">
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
                <div class="row"><button id="itemSubmitBtn" class="btn" style="flex:1;">APPLY ADJUSTMENT</button></div>
                <div class="row" style="margin-top:8px;">
                  <button class="btn sec sm quick-grant" data-slug="gold" data-amt="10000">+10k Gold</button>
                  <button class="btn sec sm quick-grant" data-slug="tickets" data-amt="50">+50 Tickets</button>
                  <button class="btn sec sm quick-grant" data-slug="gems" data-amt="500">+500 Gems</button>
                  <button class="btn sec sm quick-grant" data-slug="glass_star_entity" data-amt="5">+5 Glass Star</button>
                  <button class="btn sec sm quick-grant" data-slug="mystic_dye" data-amt="10">+10 Mystic Dye</button>
                </div>
              </div>
            </div>

            <div class="glass-panel">
              <div class="panel-head"><div class="panel-title">Mint Character Card</div><span class="panel-sub">LIVE PRINT #</span></div>
              <div class="panel-body">
                <label>Search Character</label>
                <input id="charSearch" placeholder="Type name (e.g. Gojo, Mahoraga, Rias)..." />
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
                <div class="row"><button id="mintSubmitBtn" class="btn" style="flex:1;">MINT CARD TO TARGET</button></div>
              </div>
            </div>

            <div class="glass-panel">
              <div class="panel-head"><div class="panel-title">Cosmetics &amp; Cooldowns</div><span class="panel-sub">FRAMES · GLOWS</span></div>
              <div class="panel-body">
                <label>Cosmetic Type</label>
                <select id="cosType">
                  <option value="frame">Collector Frame</option>
                  <option value="aura">Card Glow / Aura</option>
                </select>
                <label>Select Cosmetic</label>
                <select id="cosPreset"></select>
                <div class="row">
                  <button id="cosGrantBtn" class="btn" style="flex:1;">GRANT</button>
                  <button id="cosRemoveBtn" class="btn danger">REMOVE</button>
                </div>
                <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line);">
                  <div class="panel-sub" style="margin-bottom:8px;">CLEAR DROP · GRAB · DAILY · WORK · VOTE · VISIT</div>
                  <button id="resetCdBtn" class="btn coral" style="width:100%;">RESET ALL TARGET COOLDOWNS</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 4: SERVER HEALTH, WISPBYTE TELEMETRY & AUDIT TRAIL -->
    <section id="tab-server" class="tab-view">
      <div class="subtab-scroll">
        <div class="workspace-inner">
          <div class="srv-grid">
            <div class="glass-panel">
              <div class="panel-head">
                <div class="panel-title">Wispbyte Host Telemetry</div>
                <span id="srvStatusBadge" class="panel-sub" style="color:var(--teal);">ONLINE</span>
              </div>
              <div class="panel-body">
                <div class="stat-duo" style="margin-bottom:14px;">
                  <div><span class="lbl">CPU</span><span id="srvCpu" class="num">0.0%</span></div>
                  <div><span class="lbl">RAM</span><span id="srvRam" class="num" style="color:var(--text);">0 MB</span></div>
                  <div><span class="lbl">Ping</span><span id="srvPing" class="num" style="color:var(--coral);">-- ms</span></div>
                </div>
                <div class="mono" style="font-size:10.5px;color:var(--muted);display:flex;justify-content:space-between;">
                  <span>MEMORY ALLOCATION</span>
                  <span id="srvRamPct">0% OF 512 MB</span>
                </div>
                <div class="meter-track"><div id="srvRamBar" class="meter-fill" style="width:0%;"></div></div>
                <div class="mono" style="font-size:10.5px;color:var(--muted);display:flex;justify-content:space-between;margin-top:12px;">
                  <span>CPU LOAD (35% WISPBYTE FREE CAP)</span>
                  <span id="srvCpuCap">0.0% / 35%</span>
                </div>
                <div class="meter-track"><div id="srvCpuBar" class="meter-fill" style="width:0%;"></div></div>
                <div class="mono" style="font-size:11px;color:var(--muted);margin-top:14px;">
                  UPTIME: <b id="srvUptime" style="color:var(--text);">0m 0s</b> &nbsp;·&nbsp; SQLITE DB: <b id="srvDbSize" style="color:var(--teal);">0 KB</b>
                </div>
              </div>
            </div>

            <div class="glass-panel">
              <div class="panel-head">
                <div class="panel-title">SQLite Vault &amp; Snapshot Backup</div>
                <span class="panel-sub">ZERO-DOWNTIME WAL</span>
              </div>
              <div class="panel-body">
                <div class="stat-duo" style="flex-wrap:wrap;gap:14px 22px;margin-bottom:14px;">
                  <div><span class="lbl">Auctions</span><span id="srvAuctions" class="num">0</span></div>
                  <div><span class="lbl">Bounties</span><span id="srvBounties" class="num" style="color:var(--coral);">0</span></div>
                  <div><span class="lbl">Giveaways</span><span id="srvGiveaways" class="num">0</span></div>
                  <div><span class="lbl">Market</span><span id="srvMarket" class="num" style="color:var(--text);">0</span></div>
                </div>
                <div class="row">
                  <button id="backupNowBtn" class="btn" style="flex:1;">CREATE COMPRESSED DB BACKUP NOW</button>
                  <button id="refreshSrvBtn" class="btn sec">REFRESH</button>
                </div>
                <div id="backupStatusText" class="mono" style="margin-top:10px;font-size:11px;color:var(--muted);"></div>
              </div>
            </div>
          </div>

          <div class="glass-panel">
            <div class="panel-head">
              <div class="panel-title">Founder Audit Trail</div>
              <span id="auditCountSub" class="panel-sub">0 EVENTS</span>
            </div>
            <div class="panel-body" style="padding:0;">
              <div style="overflow-x:auto;">
                <table>
                  <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target ID</th><th>Details</th><th>Reason</th></tr></thead>
                  <tbody id="auditTableBody"></tbody>
                </table>
              </div>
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

/* ---- Sliding Pill Navigation ---- */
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
}
document.querySelectorAll(".nav-btn").forEach((b) => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});

/* =========================================================================
   HARDWARE-ACCELERATED WEBGL PHOTOREALISTIC 3D EARTH + SPACE STARFIELD +
   3D PARABOLIC FLIGHT ARCS + YELLOW JOIN BEACONS + FLOATING DATAV CALLOUTS
   ========================================================================= */
let rotY = -1.78; // Center on Asia-Pacific / Indian Ocean / Europe (just like Alibaba DataV!)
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

// Deterministic twinkling space stars
const STARS = [];
for (let i = 0; i < 240; i++) {
  STARS.push({
    x: (Math.sin(i * 127.1) * 43758.5453) % 1,
    y: (Math.sin(i * 269.5) * 28461.2319) % 1,
    r: (i % 5 === 0) ? 1.5 : 0.9,
    a: 0.18 + (i % 7) * 0.08,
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
  // Honest cluster around primary Asia-Pacific hub when Discord locale is still pending
  return [14.6 + off[0] * 1.15, 121.0 + off[1] * 1.35];
}
function latLngToUnit(latDeg, lngDeg) {
  const lat = (latDeg * Math.PI) / 180;
  const lng = (lngDeg * Math.PI) / 180;
  return {
    x: Math.cos(lat) * Math.sin(lng),
    y: Math.sin(lat),
    z: Math.cos(lat) * Math.cos(lng),
  };
}
function rotateUnit(p, rx, ry) {
  // Exact same Y-then-X rotation used in GLSL vertex shader!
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

/* ---- WebGL Photorealistic Earth Setup ---- */
let gl = null;
let glProg = null;
let glIndexCount = 0;
let glUniforms = {};
let texturesReady = 0;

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
    "  float land = 1.0 - ocean;",
    "  float luma = dot(alb, vec3(0.299, 0.587, 0.114));",
    "  float relief = smoothstep(0.06, 0.62, luma);",
    "  // Alibaba DataV Silver-Frost Satellite Grade (crisp topography, zero clipping!)",
    "  vec3 landCol = mix(vec3(0.30, 0.39, 0.49), vec3(0.74, 0.81, 0.88), relief);",
    "  vec3 oceanCol = mix(vec3(0.055, 0.085, 0.135), vec3(0.13, 0.20, 0.29), pow(ndl, 0.85));",
    "  vec3 base = mix(landCol, oceanCol, ocean);",
    "  // Balanced directional satellite daylight + soft ambient fill",
    "  float shade = 0.24 + 0.74 * pow(ndl, 0.78);",
    "  vec3 col = base * shade;",
    "  // Subtle specular ocean sheen",
    "  vec3 H = normalize(L + V);",
    "  float spec = pow(max(dot(N, H), 0.0), 30.0) * ocean * 0.22;",
    "  col += vec3(0.66, 0.82, 0.96) * spec;",
    "  // Real drifting NASA satellite clouds via ALPHA channel (.a) — silky smooth atmospheric swirls!",
    "  vec2 cUv = vec2(fract(vUv.x + uCloudShift), vUv.y);",
    "  vec2 sUv = vec2(fract(vUv.x + uCloudShift - 0.0025), clamp(vUv.y + 0.002, 0.0, 1.0));",
    "  float cShadow = texture2D(uClouds, sUv).a;",
    "  float cloud = texture2D(uClouds, cUv).a;",
    "  col *= (1.0 - cShadow * 0.16);",
    "  col = mix(col, vec3(0.92, 0.96, 1.0) * (0.38 + 0.62 * ndl), clamp(cloud * 0.74, 0.0, 0.82));",
    "  // Silver-Ice Atmospheric Fresnel Limb Glow",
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

  // Build high-res 64x48 UV Sphere matching latLngToUnit() exact math!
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
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([30, 42, 58, 255]));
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
      texturesReady += 1;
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
  const availW = Math.max(300, w - 720);
  globeR = Math.min(availW * 0.48, h * 0.415) * dpr;
  if (w < 1180) {
    globeR = Math.min(w * 0.42, h * 0.34) * dpr;
  }
  if (gl) gl.viewport(0, 0, Math.round(w * dpr), Math.round(h * dpr));
}

function renderSpaceAndEarth(t) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const sC = $("spaceCanvas");
  const wC = $("earthWebGL");
  const oC = $("earthOverlay");
  if (!sC || !oC) {
    requestAnimationFrame(renderSpaceAndEarth);
    return;
  }

  // Smooth orbit / camera slew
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

  // 1. Space Starfield + Outer Atmospheric Halo behind Earth
  const sCtx = sC.getContext("2d");
  const W = sC.width, H = sC.height;
  sCtx.clearRect(0, 0, W, H);

  for (let i = 0; i < STARS.length; i++) {
    const st = STARS[i];
    const sx = Math.abs(st.x) * W;
    const sy = Math.abs(st.y) * H;
    const tw = 0.55 + 0.45 * Math.sin(t * 0.0012 * st.sp + i);
    sCtx.fillStyle = "rgba(210, 228, 248, " + (st.a * tw).toFixed(2) + ")";
    sCtx.fillRect(sx, sy, st.r * dpr, st.r * dpr);
  }

  // Atmospheric soft silver-blue halo right behind the Earth's horizon
  const halo = sCtx.createRadialGradient(globeCx, globeCy, globeR * 0.88, globeCx, globeCy, globeR * 1.18);
  halo.addColorStop(0, "rgba(130, 185, 230, 0.28)");
  halo.addColorStop(0.45, "rgba(62, 230, 200, 0.09)");
  halo.addColorStop(1, "rgba(10, 15, 23, 0)");
  sCtx.fillStyle = halo;
  sCtx.beginPath();
  sCtx.arc(globeCx, globeCy, globeR * 1.18, 0, Math.PI * 2);
  sCtx.fill();

  // 2. WebGL Photorealistic 3D Earth Render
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

  // 3. 2D Precision Telemetry Overlay: 3D Parabolic Arcs + Yellow Join Beacons + Floating Callout Tags!
  const ctx = oC.getContext("2d");
  ctx.clearRect(0, 0, W, H);

  // Subtle orbital ring accent
  ctx.save();
  ctx.strokeStyle = "rgba(180, 215, 245, 0.14)";
  ctx.lineWidth = 1.2 * dpr;
  ctx.beginPath();
  ctx.arc(globeCx, globeCy, globeR * 1.006, 0, Math.PI * 2);
  ctx.stroke();

  // Compute KAGERA hub projection (Philippines / Asia-Pacific hub)
  const hubUnit = latLngToUnit(14.6, 121.0);
  const pulse = (t * 0.0012) % 1;
  projectedBeacons = [];
  const labelCandidates = [];

  for (let i = 0; i < globeMembers.length; i++) {
    const m = globeMembers[i];
    const ll = memberLatLng(m);
    const u = latLngToUnit(ll[0], ll[1]);
    const rp = rotateUnit(u, rotX, rotY);

    // Draw 3D elevated curved flight arc from member to hub for first 12 members!
    if (i < 12) {
      const midRaw = { x: u.x + hubUnit.x, y: u.y + hubUnit.y, z: u.z + hubUnit.z };
      const midLen = Math.hypot(midRaw.x, midRaw.y, midRaw.z) || 1;
      const dist = Math.hypot(u.x - hubUnit.x, u.y - hubUnit.y, u.z - hubUnit.z);
      if (dist > 0.06) {
        const elev = 1.0 + Math.min(0.32, dist * 0.22);
        const ctrl = { x: (midRaw.x / midLen) * elev, y: (midRaw.y / midLen) * elev, z: (midRaw.z / midLen) * elev };
        ctx.beginPath();
        let prevVis = false;
        const steps = 22;
        for (let s = 0; s <= steps; s++) {
          const f = s / steps;
          const inv = 1 - f;
          const px = inv * inv * u.x + 2 * inv * f * ctrl.x + f * f * hubUnit.x;
          const py = inv * inv * u.y + 2 * inv * f * ctrl.y + f * f * hubUnit.y;
          const pz = inv * inv * u.z + 2 * inv * f * ctrl.z + f * f * hubUnit.z;
          const pr = rotateUnit({ x: px, y: py, z: pz }, rotX, rotY);
          const sx = globeCx + pr.x * globeR;
          const sy = globeCy - pr.y * globeR;
          if (pr.z > -0.08) {
            if (!prevVis) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
            prevVis = true;
          } else {
            prevVis = false;
          }
        }
        ctx.strokeStyle = i % 2 === 0 ? "rgba(62, 230, 200, 0.34)" : "rgba(255, 166, 62, 0.36)";
        ctx.lineWidth = 1.2 * dpr;
        ctx.stroke();

        // Moving golden light pulse riding along the 3D arc
        const tf = (t * 0.00028 + i * 0.17) % 1;
        const invT = 1 - tf;
        const lx = invT * invT * u.x + 2 * invT * tf * ctrl.x + tf * tf * hubUnit.x;
        const ly = invT * invT * u.y + 2 * invT * tf * ctrl.y + tf * tf * hubUnit.y;
        const lz = invT * invT * u.z + 2 * invT * tf * ctrl.z + tf * tf * hubUnit.z;
        const lr = rotateUnit({ x: lx, y: ly, z: lz }, rotX, rotY);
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

    // Glowing Yellow/Gold Surface Join Beacon + Vertical Pin Spike
    const spikeH = (isSel ? 22 : 11 + Math.min(14, (m.cardCount || 1) * 0.9)) * dpr;
    const tipX = globeCx + rp.x * (globeR + spikeH);
    const tipY = globeCy - rp.y * (globeR + spikeH);

    const gLine = ctx.createLinearGradient(sx, sy, tipX, tipY);
    gLine.addColorStop(0, "rgba(245, 194, 66, 0.95)");
    gLine.addColorStop(1, "rgba(255, 122, 47, 0.95)");
    ctx.strokeStyle = gLine;
    ctx.lineWidth = (isSel || isHov ? 2.6 : 1.6) * dpr;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Soft golden glow halo around join beacon
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, (isSel ? 16 : 9) * dpr);
    glow.addColorStop(0, "rgba(255, 224, 118, 0.95)");
    glow.addColorStop(0.5, "rgba(245, 194, 66, 0.35)");
    glow.addColorStop(1, "rgba(245, 194, 66, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, (isSel ? 16 : 9) * dpr, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isSel ? "#ffffff" : "#f5c242";
    ctx.beginPath();
    ctx.arc(sx, sy, (isSel || isHov ? 4.4 : 2.9) * dpr, 0, Math.PI * 2);
    ctx.fill();

    // Animated sonar ring for selected or top recent joins
    if (isSel || i < 6) {
      const rpRing = (pulse + i * 0.18) % 1;
      ctx.strokeStyle = "rgba(245, 194, 66, " + ((1 - rpRing) * (isSel ? 0.9 : 0.5)).toFixed(2) + ")";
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

  // Draw Alibaba DataV-Style Floating Dark-Glass Callout Tags (Strictly inside center corridor & Collision-Free!)
  labelCandidates.sort((a, b) => (b.isSel ? 10 : b.z) - (a.isSel ? 10 : a.z));
  const placedBoxes = [];
  const safeLeft = window.innerWidth >= 1180 ? 368 * dpr : 16 * dpr;
  const safeRight = window.innerWidth >= 1180 ? W - 384 * dpr : W - 16 * dpr;
  const safeTop = 108 * dpr;
  const safeBottom = H - 108 * dpr;
  for (let i = 0; i < labelCandidates.length; i++) {
    const c = labelCandidates[i];
    const tagText = String(c.member.displayName || c.member.username).slice(0, 14);
    const coordText = Math.abs(c.ll[0]).toFixed(1) + (c.ll[0] >= 0 ? "°N " : "°S ") + Math.abs(c.ll[1]).toFixed(1) + (c.ll[1] >= 0 ? "°E" : "°W");

    ctx.font = "700 " + (11 * dpr) + "px Inter, Segoe UI, sans-serif";
    const tw = Math.max(74 * dpr, ctx.measureText(tagText).width + 24 * dpr);
    const th = 22 * dpr;
    let side = c.x >= globeCx ? 1 : -1;
    let bx = side > 0 ? c.tipX + 12 * dpr : c.tipX - 12 * dpr - tw;
    // Flip inward cleanly if tag would tuck behind left or right floating rails
    if (bx + tw > safeRight) {
      side = -1;
      bx = Math.min(safeRight - tw, c.tipX - 12 * dpr - tw);
    } else if (bx < safeLeft) {
      side = 1;
      bx = Math.max(safeLeft, c.tipX + 12 * dpr);
    }
    const by = Math.max(safeTop, Math.min(safeBottom - th, c.tipY - th * 0.5));

    // Avoid overlapping existing callout tags (generous vertical clearance for coord micro-line)
    let collides = false;
    for (let j = 0; j < placedBoxes.length; j++) {
      const p = placedBoxes[j];
      if (bx < p.x + p.w + 10 * dpr && bx + tw + 10 * dpr > p.x && by < p.y + p.h + 18 * dpr && by + th + 18 * dpr > p.y) {
        collides = true;
        break;
      }
    }
    if (collides && !c.isSel) continue;
    placedBoxes.push({ x: bx, y: by, w: tw, h: th });

    // Thin leader hairline from yellow spike to dark-glass tag
    ctx.strokeStyle = c.isSel ? "rgba(245, 194, 66, 0.9)" : "rgba(255, 255, 255, 0.38)";
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(c.tipX, c.tipY);
    ctx.lineTo(side > 0 ? bx : bx + tw, by + th / 2);
    ctx.stroke();

    // Micro coordinates above tag (exact reference detail!)
    ctx.font = "600 " + (8.5 * dpr) + "px Consolas, monospace";
    ctx.fillStyle = "rgba(210, 224, 240, 0.72)";
    ctx.textAlign = side > 0 ? "left" : "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(coordText, side > 0 ? bx + 2 * dpr : bx + tw - 2 * dpr, by - 3 * dpr);

    // Crisp dark frosted glass callout tag
    ctx.fillStyle = c.isSel ? "rgba(20, 28, 40, 0.94)" : "rgba(15, 20, 29, 0.84)";
    ctx.fillRect(bx, by, tw, th);
    ctx.strokeStyle = c.isSel ? "#f5c242" : "rgba(255, 255, 255, 0.24)";
    ctx.lineWidth = (c.isSel ? 1.4 : 1) * dpr;
    ctx.strokeRect(bx, by, tw, th);

    // Yellow status pip inside tag
    ctx.fillStyle = c.isSel ? "#3ee6c8" : "#f5c242";
    ctx.fillRect(bx + 6 * dpr, by + th / 2 - 2.5 * dpr, 5 * dpr, 5 * dpr);

    ctx.font = "700 " + (11 * dpr) + "px Inter, Segoe UI, sans-serif";
    ctx.fillStyle = "#eef4fa";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, bx + 15 * dpr, by + th / 2 + 0.5 * dpr);
  }
  ctx.restore();

  requestAnimationFrame(renderSpaceAndEarth);
}

/* ---- Interactive Drag, Hover & Click on 3D Earth ---- */
(function initEarthPointer() {
  const overlay = $("earthOverlay");
  const tip = $("globeTip");
  if (!overlay) return;

  function hitBeacon(clientX, clientY) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const mx = clientX * dpr;
    const my = clientY * dpr;
    let best = null;
    let bestDist = 24 * dpr;
    for (const b of projectedBeacons) {
      const d = Math.min(Math.hypot(mx - b.x, my - b.y), Math.hypot(mx - b.tipX, my - b.tipY));
      if (d < bestDist) { bestDist = d; best = b; }
    }
    return best;
  }

  overlay.addEventListener("pointerdown", (e) => {
    dragging = true;
    targetRotY = null;
    targetRotX = null;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
  });
  window.addEventListener("pointerup", () => { dragging = false; });
  window.addEventListener("pointermove", (e) => {
    if (dragging) {
      const dx = e.clientX - dragLastX;
      const dy = e.clientY - dragLastY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      rotY += dx * 0.0055;
      rotX = Math.max(-1.05, Math.min(1.05, rotX + dy * 0.0055));
      return;
    }
    const hit = hitBeacon(e.clientX, e.clientY);
    if (hit) {
      hoveredBeaconId = hit.member.userId;
      tip.innerHTML =
        '<div style="color:var(--gold);font-weight:700;font-size:12px;">' + esc(hit.member.displayName) + '</div>' +
        '<div style="color:var(--muted);font-size:10px;">ID: ' + esc(hit.member.userId) + '</div>' +
        '<div style="margin-top:4px;font-size:10.5px;">' + esc(hit.member.regionLabel) + '</div>' +
        '<div style="color:var(--teal);font-size:10.5px;margin-top:2px;">' + fmtNum(hit.member.cardCount) + ' Cards · ' + fmtNum(hit.member.gold) + ' Gold</div>';
      tip.style.left = Math.min(window.innerWidth - 220, e.clientX + 16) + "px";
      tip.style.top = Math.max(12, e.clientY - 14) + "px";
      tip.style.display = "block";
      overlay.style.cursor = "pointer";
    } else {
      hoveredBeaconId = null;
      tip.style.display = "none";
      overlay.style.cursor = "grab";
    }
  });
  overlay.addEventListener("click", (e) => {
    const hit = hitBeacon(e.clientX, e.clientY);
    if (hit) selectMember(hit.member, true);
  });
})();

/* ---- DataV Precision SVG Charts (Horizontal Bars, Dual Donuts, Diverging Bi-Directional Bars) ---- */
function renderHorizontalBars(containerId, rows, color) {
  const el = $(containerId);
  if (!el) return;
  const maxV = Math.max(1, ...rows.map((r) => r.value));
  el.innerHTML = rows.map((r) => {
    const pct = Math.max(r.value > 0 ? 4 : 0, Math.round((r.value / maxV) * 100));
    return '<div class="hbar-row">' +
      '<div class="hbar-lbl">' + esc(r.label) + '</div>' +
      '<div class="hbar-track"><div class="hbar-fill" style="width:' + pct + '%;background:' + (r.color || color) + ';"></div></div>' +
      '<div class="hbar-val">' + fmtCompact(r.value) + '</div>' +
    '</div>';
  }).join("");
}

function renderDonut(svgId, legendId, centerLabel, centerValue, segments) {
  const box = $(svgId);
  const leg = $(legendId);
  if (!box || !leg) return;
  const total = Math.max(1, segments.reduce((a, s) => a + s.value, 0));
  const r = 34, c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = segments.map((s) => {
    const frac = s.value / total;
    const len = frac * c;
    const seg = '<circle cx="44" cy="44" r="' + r + '" fill="none" stroke="' + s.color + '" stroke-width="6.5" stroke-dasharray="' + len.toFixed(2) + ' ' + (c - len).toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 44 44)"/>';
    offset += len;
    return seg;
  }).join("");

  box.innerHTML =
    '<svg width="88" height="88" viewBox="0 0 88 88">' +
      '<circle cx="44" cy="44" r="' + r + '" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="6.5"/>' +
      arcs +
      '<text x="44" y="39" text-anchor="middle" fill="#7f8ea3" font-size="8" font-family="monospace">' + esc(centerLabel) + '</text>' +
      '<text x="44" y="53" text-anchor="middle" fill="#eef4fa" font-size="13" font-weight="800" font-family="monospace">' + esc(centerValue) + '</text>' +
    '</svg>';

  leg.innerHTML = segments.map((s) => {
    const pct = Math.round((s.value / total) * 100);
    return '<div class="dl-item">' +
      '<div class="k"><span class="dot" style="background:' + s.color + ';"></span>' + esc(s.label) + '</div>' +
      '<div class="v">' + fmtCompact(s.value) + '<small>' + pct + '%</small></div>' +
    '</div>';
  }).join("");
}

function renderDivergingChart(series) {
  const el = $("divergingChart");
  if (!el || !series || !series.length) return;
  const W = 324, H = 182;
  const midY = 104;
  const maxUp = Math.max(4, ...series.map((s) => s.drops));
  const maxDn = Math.max(2, ...series.map((s) => s.joins));
  const padL = 10, padR = 10;
  const step = (W - padL - padR) / series.length;
  const barW = Math.max(9, Math.min(16, step * 0.52));

  let bars = "";
  series.forEach((s, i) => {
    const x = padL + i * step + (step - barW) / 2;
    const cx = x + barW / 2;
    const upH = s.drops > 0 ? Math.max(5, (s.drops / maxUp) * 76) : 2;
    const dnH = s.joins > 0 ? Math.max(5, (s.joins / maxDn) * 48) : 2;

    bars += '<line x1="' + cx.toFixed(1) + '" y1="18" x2="' + cx.toFixed(1) + '" y2="160" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>';
    bars += '<rect x="' + x.toFixed(1) + '" y="' + (midY - upH).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + upH.toFixed(1) + '" fill="#ff7a2f" rx="1"/>';
    bars += '<rect x="' + x.toFixed(1) + '" y="' + (midY + 2).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + dnH.toFixed(1) + '" fill="#3ee6c8" rx="1"/>';
    if (s.drops > 0) {
      bars += '<text x="' + cx.toFixed(1) + '" y="' + (midY - upH - 4).toFixed(1) + '" text-anchor="middle" fill="#ffb085" font-size="8.5" font-family="monospace">' + s.drops + '</text>';
    }
    if (s.joins > 0) {
      bars += '<text x="' + cx.toFixed(1) + '" y="' + (midY + dnH + 11).toFixed(1) + '" text-anchor="middle" fill="#8df5e2" font-size="8.5" font-family="monospace">' + s.joins + '</text>';
    }
    bars += '<text x="' + cx.toFixed(1) + '" y="176" text-anchor="middle" fill="#7f8ea3" font-size="8.5" font-family="monospace">' + esc(s.day) + '</text>';
  });

  el.innerHTML =
    '<svg viewBox="0 0 ' + W + ' ' + H + '">' +
      '<line x1="6" y1="' + midY + '" x2="' + (W - 6) + '" y2="' + midY + '" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>' +
      bars +
    '</svg>';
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
  $("spotId").onclick = () => {
    navigator.clipboard?.writeText(m.userId).catch(() => {});
    showToast("Copied Discord ID: " + m.userId);
  };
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

  document.querySelectorAll("#joinManifestBody tr.pick").forEach((tr) => {
    tr.classList.toggle("selected", tr.dataset.uid === m.userId);
  });
  if (focusGlobe) focusGlobeOnMember(m);
}

/* ---- Live Data Fetchers ---- */
async function refreshTelemetry() {
  try {
    const d = await api("/api/admin/telemetry");
    const e = d.economy;
    const h = d.host;
    const stars = d.starDistribution || {};

    liveUptimeBaseMs = h.uptimeMs;
    liveUptimeSyncedAt = Date.now();

    $("onlineDot").className = h.online ? "live-dot" : "live-dot off";
    $("onlineLabel").textContent = h.online ? "ONLINE" : "STANDBY";
    $("hostNodeLabel").textContent = String(h.hostNode || "HOST").slice(0, 18).toUpperCase();

    $("topCpu").textContent = h.cpuPct.toFixed(1) + "%";
    $("topCpu").className = "tele-v " + (h.cpuPct >= 22 ? "coral" : "teal");
    $("topRam").textContent = h.rssMb + " MB";
    $("topRamLim").textContent = "/ " + h.memLimitMb;
    $("topUptime").textContent = fmtUptime(h.uptimeMs);

    $("kpiMembers").textContent = fmtNum(Math.max(e.totalMembersTracked, e.totalUsers));
    $("kpiCards").textContent = fmtNum(e.totalCards);

    renderHorizontalBars("starBarsBox", [
      { label: "5★ Mint", value: stars["5"] || 0, color: "#f5c242" },
      { label: "4★ Fine", value: stars["4"] || 0, color: "#3ee6c8" },
      { label: "3★ Good", value: stars["3"] || 0, color: "#52a8ff" },
      { label: "2★ Std", value: stars["2"] || 0, color: "#7f8ea3" },
      { label: "1★ Worn", value: stars["1"] || 0, color: "#ff7a2f" },
    ], "#3ee6c8");

    renderHorizontalBars("supplyBarsBox", [
      { label: "Collectors", value: e.activeCollectors || e.totalUsers, color: "#3ee6c8" },
      { label: "Cosmetics", value: e.totalCosmetics || 0, color: "#52a8ff" },
      { label: "Bounties", value: e.activeBounties || 0, color: "#ff7a2f" },
      { label: "Auctions", value: e.activeAuctions || 0, color: "#f5c242" },
    ], "#3ee6c8");

    const hiStars = (stars["5"] || 0) + (stars["4"] || 0);
    const midStars = stars["3"] || 0;
    const stdStars = stars["2"] || 0;
    const lowStars = stars["1"] || 0;
    renderDonut("donutEcon", "donutEconLegend", "TOTAL CARDS", fmtCompact(e.totalCards), [
      { label: "4★–5★ Rare", value: hiStars, color: "#3ee6c8" },
      { label: "3★ Fine", value: midStars, color: "#52a8ff" },
      { label: "2★ Std", value: stdStars, color: "#f5c242" },
      { label: "1★ Worn", value: lowStars, color: "#ff7a2f" },
    ]);

    const regColors = ["#3ee6c8", "#ff7a2f", "#52a8ff", "#f5c242"];
    const regSegs = (d.regionBreakdown && d.regionBreakdown.length ? d.regionBreakdown.slice(0, 4) : [{ region: "Locale Pending", count: Math.max(1, e.totalUsers) }])
      .map((r, idx) => ({
        label: r.region.replace(/\\s*\\([^)]*\\)/, "").slice(0, 14),
        value: r.count,
        color: regColors[idx % regColors.length],
      }));
    renderDonut("donutRegion", "donutRegionLegend", "REGIONS", String(regSegs.length), regSegs);

    const flowTotal = (d.dailySeries || []).reduce((acc, s) => acc + s.drops + s.joins, 0);
    $("kpiFlowTotal").textContent = fmtNum(flowTotal);
    renderDivergingChart(d.dailySeries || []);

    // Tab 4 Server & Audit
    $("srvStatusBadge").textContent = h.online ? "BOT ONLINE" : "LOCAL ADMIN";
    $("srvCpu").textContent = h.cpuPct.toFixed(1) + "%";
    $("srvRam").textContent = h.rssMb + " MB";
    $("srvPing").textContent = h.pingMs != null ? h.pingMs + " ms" : "--";
    $("srvUptime").textContent = fmtUptime(h.uptimeMs);
    $("srvDbSize").textContent = h.dbSizeKb + " KB";
    const ramPct = Math.min(100, Math.round((h.rssMb / Math.max(1, h.memLimitMb)) * 100));
    $("srvRamPct").textContent = ramPct + "% OF " + h.memLimitMb + " MB";
    $("srvRamBar").style.width = ramPct + "%";
    $("srvRamBar").style.background = ramPct > 85 ? "var(--crimson)" : ramPct > 65 ? "var(--coral)" : "var(--teal)";
    const cpuCap = Math.min(100, Math.round((h.cpuPct / 35) * 100));
    $("srvCpuCap").textContent = h.cpuPct.toFixed(1) + "% / 35%";
    $("srvCpuBar").style.width = cpuCap + "%";
    $("srvCpuBar").style.background = h.cpuPct > 25 ? "var(--crimson)" : h.cpuPct > 15 ? "var(--coral)" : "var(--teal)";
    $("srvAuctions").textContent = fmtNum(e.activeAuctions);
    $("srvBounties").textContent = fmtNum(e.activeBounties);
    $("srvGiveaways").textContent = fmtNum(e.activeGiveaways);
    $("srvMarket").textContent = fmtNum(e.activeMarket);
  } catch (err) {
    console.warn("Telemetry refresh failed:", err);
  }
}

async function refreshGlobeAndPlayers() {
  const q = ($("playerSearchInput")?.value || "").trim();
  const data = await api("/api/admin/globe" + (q ? "?q=" + encodeURIComponent(q) : ""));
  globeMembers = data.members || [];
  $("beaconCountText").textContent = String(globeMembers.length);

  // Right Rail Manifest Table
  $("joinManifestBody").innerHTML = globeMembers.slice(0, 35).map((m) =>
    '<tr class="pick' + (m.userId === selectedMemberId ? " selected" : "") + '" data-uid="' + esc(m.userId) + '">' +
      '<td class="mono" style="color:var(--muted);">' + esc(fmtTimeShort(m.joinedAt)) + '</td>' +
      '<td><div style="display:flex;align-items:center;gap:7px;"><span class="mini-av">' + avatarHtml(m) + '</span><span style="font-weight:600;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(m.displayName) + '</span></div></td>' +
      '<td class="mono" style="font-size:10px;color:var(--muted);max-width:105px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(m.regionLabel.replace(/\\s*\\([^)]*\\)/, "")) + '</td>' +
      '<td class="mono" style="text-align:right;color:var(--teal);font-weight:700;">' + fmtNum(m.cardCount) + '</td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="4" class="mono" style="color:var(--muted);padding:12px;">No members recorded yet.</td></tr>';

  $("joinManifestBody").querySelectorAll("tr.pick").forEach((tr) => {
    tr.addEventListener("click", () => {
      const m = globeMembers.find((x) => x.userId === tr.dataset.uid);
      if (m) selectMember(m, true);
    });
  });

  // Tab 2 Full Players Directory
  $("playersDirBody").innerHTML = globeMembers.map((m) =>
    '<tr class="pick" data-uid="' + esc(m.userId) + '">' +
      '<td><div style="display:flex;align-items:center;gap:9px;"><span class="mini-av" style="width:28px;height:28px;">' + avatarHtml(m) + '</span><div><div style="font-weight:700;">' + esc(m.displayName) + '</div><div class="mono" style="font-size:10px;color:var(--muted);">@' + esc(m.username) + '</div></div></div></td>' +
      '<td class="mono" style="color:var(--gold);">' + esc(m.userId) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(m.regionLabel) + '</td>' +
      '<td class="mono" style="font-size:11px;color:var(--muted);">' + esc(fmtDate(m.joinedAt)) + '</td>' +
      '<td class="mono" style="color:var(--teal);font-weight:700;">' + fmtNum(m.cardCount) + '</td>' +
      '<td class="mono">' + fmtNum(m.gold) + '</td>' +
      '<td class="mono">' + fmtNum(m.tickets) + '</td>' +
      '<td class="mono">' + fmtNum(m.gems) + '</td>' +
      '<td><button class="btn sec sm manage-row-btn" data-uid="' + esc(m.userId) + '">MANAGE</button></td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="9" class="mono" style="color:var(--muted);padding:14px;">No players found.</td></tr>';

  $("playersDirBody").querySelectorAll(".manage-row-btn").forEach((b) => {
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      $("targetUserInput").value = b.dataset.uid;
      switchTab("controls");
      inspectTargetUser();
    });
  });

  if (!selectedMemberId && globeMembers.length > 0) {
    selectMember(globeMembers[0], false);
  } else if (selectedMemberId) {
    const up = globeMembers.find((x) => x.userId === selectedMemberId);
    if (up) selectMember(up, false);
  }
}

async function refreshAudit() {
  const data = await api("/api/admin/audit");
  const list = data.entries || [];
  $("auditCountSub").textContent = list.length + " RECENT EVENTS";
  $("auditTableBody").innerHTML = list.map((e) =>
    '<tr>' +
      '<td class="mono" style="font-size:11px;color:var(--muted);">' + esc(fmtDate(e.createdAt)) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(e.actor) + '</td>' +
      '<td class="mono" style="color:var(--teal);font-weight:700;">' + esc(e.action) + '</td>' +
      '<td class="mono">' + esc(e.targetUserId) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(JSON.stringify(e.details)) + '</td>' +
      '<td style="color:var(--muted);">' + esc(e.reason || "—") + '</td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="6" class="mono" style="color:var(--muted);padding:14px;">No admin audit entries recorded yet.</td></tr>';
}

async function inspectTargetUser() {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const d = await api("/api/admin/user/" + encodeURIComponent(uid));
    const inv = d.inventory || {};
    $("targetInspectResult").innerHTML =
      'CARDS: <b style="color:var(--teal);">' + fmtNum(d.cardCount) + '</b> · ' +
      'COSMETICS: <b>' + fmtNum(d.cosmeticCount) + '</b> · ' +
      'GOLD: <b style="color:var(--gold);">' + fmtNum(inv.gold || 0) + '</b> · ' +
      'TICKETS: <b>' + fmtNum(inv.tickets || 0) + '</b> · ' +
      'GEMS: <b>' + fmtNum(inv.gems || 0) + '</b> · ' +
      'GLASS STARS: <b>' + fmtNum(inv.glass_star_entity || 0) + '</b> · ' +
      'MYSTIC DYES: <b>' + fmtNum(inv.mystic_dye || 0) + '</b>';
  } catch (err) { showToast(err.message, true); }
}

async function loadCharacters(q) {
  const data = await api("/api/admin/characters?q=" + encodeURIComponent(q || ""));
  $("charSelect").innerHTML = (data.characters || [])
    .map((c) => '<option value="' + esc(c.id) + '">' + esc(c.name) + ' — ' + esc(c.series) + '</option>')
    .join("");
}
function populateCosmeticPresets() {
  if (!catalog) return;
  const list = $("cosType").value === "aura" ? catalog.auras : catalog.frames;
  $("cosPreset").innerHTML = list.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>').join("");
}

function updateLiveClock() {
  const now = new Date();
  $("topClock").textContent = now.toLocaleTimeString([], { hour12: false });
  $("topDate").textContent = now.getFullYear() + "." + String(now.getMonth() + 1).padStart(2, "0") + "." + String(now.getDate()).padStart(2, "0");
  const est = liveUptimeBaseMs + (Date.now() - liveUptimeSyncedAt);
  $("topUptime").textContent = fmtUptime(est);
  if ($("srvUptime")) $("srvUptime").textContent = fmtUptime(est);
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
  updateLiveClock();
  await Promise.all([loadCharacters(""), refreshTelemetry(), refreshGlobeAndPlayers(), refreshAudit()]);

  setInterval(updateLiveClock, 1000);
  setInterval(() => {
    if (document.visibilityState === "visible") refreshTelemetry();
  }, 10000);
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
$("toggleSpinBtn").onclick = () => { autoSpin = !autoSpin; $("toggleSpinBtn").textContent = autoSpin ? "PAUSE" : "ORBIT"; };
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
      targetUserId: uid,
      itemSlug: $("itemSlug").value,
      mode: $("itemMode").value,
      amount: Number($("itemAmount").value),
      reason: $("itemReason").value.trim() || null,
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
    $("backupStatusText").textContent = "Saved " + r.filename + " (" + r.compressedKb + " KB · " + r.userCount + " users · " + r.cardCount + " cards)";
    showToast("Backup saved: " + r.filename);
  } catch (err) {
    $("backupStatusText").textContent = "Backup failed: " + err.message;
    showToast(err.message, true);
  }
};
$("refreshSrvBtn").onclick = () => Promise.all([refreshTelemetry(), refreshAudit()]);

// Always start WebGL Photorealistic 3D Earth immediately (even behind the login screen!)
initWebGLEarth();
resizeEarthStage();
requestAnimationFrame(renderSpaceAndEarth);

(async () => {
  try {
    const s = await api("/api/admin/session");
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

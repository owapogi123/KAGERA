import "dotenv/config";
import crypto from "node:crypto";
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

// Strict security headers on every response (allows Discord CDN avatars for real member icons)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.discordapp.com https://media.discordapp.net; connect-src 'self'; frame-ancestors 'none'"
  );
  next();
});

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

// ---- KAGERA DataV Tactical Founder Command Center HTML ----
const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>KAGERA // FOUNDER COMMAND</title>
<style>
  :root {
    --bg: #040507;
    --panel: rgba(11, 14, 19, 0.88);
    --panel-solid: #0b0e13;
    --line: rgba(255, 255, 255, 0.09);
    --line-strong: rgba(255, 255, 255, 0.22);
    --grid: rgba(255, 255, 255, 0.032);
    --text: #eef1f5;
    --muted: #7f8998;
    --amber: #f5b841;
    --amber-dim: rgba(245, 184, 65, 0.16);
    --crimson: #e11d3f;
    --mint: #22d38b;
    --mono: 'JetBrains Mono', Consolas, 'SFMono-Regular', monospace;
    --sans: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; background: var(--bg); color: var(--text); font-family: var(--sans); overflow-x: hidden; }
  body {
    background-image:
      linear-gradient(to right, var(--grid) 1px, transparent 1px),
      linear-gradient(to bottom, var(--grid) 1px, transparent 1px),
      radial-gradient(circle at 50% 42%, rgba(245, 184, 65, 0.055), transparent 58%);
    background-size: 28px 28px, 28px 28px, 100% 100%;
    background-attachment: fixed;
  }
  .mono { font-family: var(--mono); }

  /* Tactical L-Corner Reticle Frame */
  .mod {
    position: relative;
    background: var(--panel);
    border: 1px solid var(--line);
    padding: 16px;
    backdrop-filter: blur(10px);
    transition: border-color 0.28s var(--ease), transform 0.32s var(--ease), box-shadow 0.32s var(--ease);
  }
  .mod:hover { border-color: rgba(255, 255, 255, 0.17); }
  .mod::before, .mod::after {
    content: "";
    position: absolute;
    width: 10px;
    height: 10px;
    pointer-events: none;
    border-color: rgba(255, 255, 255, 0.42);
    border-style: solid;
  }
  .mod::before { top: -1px; left: -1px; border-width: 1.5px 0 0 1.5px; }
  .mod::after  { bottom: -1px; right: -1px; border-width: 0 1.5px 1.5px 0; }
  .mod.amber::before, .mod.amber::after { border-color: var(--amber); }

  .mod-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-bottom: 10px;
    margin-bottom: 12px;
    border-bottom: 1px solid var(--line);
  }
  .mod-title {
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--text);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mod-title .sq { width: 6px; height: 6px; background: var(--amber); display: inline-block; }
  .mod-sub { font-family: var(--mono); font-size: 10px; color: var(--muted); letter-spacing: 0.08em; }

  /* Login Gate */
  .login-stage {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    animation: fadeSlideUp 0.55s var(--ease) both;
  }
  .login-card { width: 100%; max-width: 440px; padding: 30px; }
  .brand-kicker {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--amber);
    border: 1px solid rgba(245, 184, 65, 0.35);
    background: rgba(245, 184, 65, 0.08);
    padding: 5px 10px;
    margin-bottom: 16px;
  }
  .login-title { font-size: 26px; font-weight: 800; letter-spacing: -0.02em; margin: 0 0 8px; }
  .login-desc { font-size: 13px; color: var(--muted); line-height: 1.55; margin: 0 0 20px; }

  /* Top Command Bar */
  .shell { max-width: 1620px; margin: 0 auto; padding: 14px 18px 26px; }
  .topbar {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 16px;
    padding: 10px 16px;
    margin-bottom: 14px;
    background: rgba(9, 12, 16, 0.92);
    border: 1px solid var(--line);
    position: sticky;
    top: 10px;
    z-index: 40;
    backdrop-filter: blur(14px);
  }
  .brand-box { display: flex; align-items: center; gap: 12px; }
  .brand-mark {
    width: 30px; height: 30px;
    border: 1.5px solid var(--amber);
    display: grid; place-items: center;
    font-family: var(--mono); font-weight: 900; font-size: 13px; color: var(--amber);
    background: rgba(245, 184, 65, 0.08);
  }
  .brand-name { font-family: var(--mono); font-weight: 800; font-size: 13px; letter-spacing: 0.14em; }
  .brand-meta { font-family: var(--mono); font-size: 10px; color: var(--muted); display: flex; align-items: center; gap: 6px; margin-top: 2px; }
  .pulse-dot {
    width: 7px; height: 7px; border-radius: 50%; background: var(--mint);
    box-shadow: 0 0 10px var(--mint);
    animation: pulseGlow 2s infinite;
  }
  .pulse-dot.off { background: var(--crimson); box-shadow: 0 0 10px var(--crimson); }

  /* Smooth Sliding Pill Navigation */
  .nav-wrap { display: flex; justify-content: center; }
  .nav-pills {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid var(--line);
  }
  .nav-slider {
    position: absolute;
    top: 4px; left: 4px; bottom: 4px;
    background: rgba(245, 184, 65, 0.14);
    border: 1px solid rgba(245, 184, 65, 0.55);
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
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    padding: 8px 14px;
    cursor: pointer;
    transition: color 0.24s var(--ease);
    white-space: nowrap;
  }
  .nav-btn:hover { color: var(--text); }
  .nav-btn.active { color: var(--amber); }

  /* Live Wispbyte Telemetry Strip in Header */
  .host-strip { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
  .tele-pill {
    display: flex; align-items: center; gap: 6px;
    padding: 5px 10px;
    background: rgba(255, 255, 255, 0.025);
    border: 1px solid var(--line);
    font-family: var(--mono); font-size: 11px;
  }
  .tele-pill .k { color: var(--muted); font-size: 10px; }
  .tele-pill .v { color: var(--text); font-weight: 700; }
  .tele-pill .v.ok { color: var(--mint); }
  .tele-pill .v.warn { color: var(--amber); }
  .tele-pill .v.hot { color: var(--crimson); }

  /* Animated Tab Views */
  .tab-panel { display: none; }
  .tab-panel.active {
    display: block;
    animation: tabEnter 0.42s var(--ease) both;
  }
  .tab-panel.active .stagger {
    animation: fadeSlideUp 0.48s var(--ease) both;
  }
  .tab-panel.active .stagger:nth-child(2) { animation-delay: 55ms; }
  .tab-panel.active .stagger:nth-child(3) { animation-delay: 110ms; }
  .tab-panel.active .stagger:nth-child(4) { animation-delay: 165ms; }

  /* Tab 1: DataV 3-Column Command Center */
  .cmd-grid {
    display: grid;
    grid-template-columns: 330px minmax(420px, 1fr) 350px;
    gap: 14px;
    align-items: start;
  }
  .col-stack { display: flex; flex-direction: column; gap: 14px; }

  /* KPI Grid */
  .kpi-2x2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .kpi-cell {
    background: rgba(255, 255, 255, 0.02);
    border: 1px solid var(--line);
    padding: 11px 12px;
    transition: border-color 0.25s var(--ease), transform 0.25s var(--ease);
  }
  .kpi-cell:hover { border-color: rgba(245, 184, 65, 0.4); transform: translateY(-2px); }
  .kpi-label { font-family: var(--mono); font-size: 9.5px; color: var(--muted); letter-spacing: 0.12em; text-transform: uppercase; }
  .kpi-val { font-family: var(--mono); font-size: 21px; font-weight: 800; margin-top: 4px; color: var(--text); }
  .kpi-val.amber { color: var(--amber); }
  .kpi-val.mint { color: var(--mint); }

  /* Center Globe Stage */
  .globe-stage {
    min-height: 600px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 16px;
    background:
      radial-gradient(circle at 50% 48%, rgba(245, 184, 65, 0.08), rgba(4, 5, 7, 0.94) 64%);
  }
  .globe-canvas-wrap {
    position: relative;
    width: 100%;
    height: 465px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    user-select: none;
  }
  .globe-canvas-wrap:active { cursor: grabbing; }
  #globeCanvas { width: 100%; height: 100%; display: block; }
  .globe-hud-tl, .globe-hud-tr {
    position: absolute;
    top: 4px;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
    letter-spacing: 0.1em;
    pointer-events: none;
  }
  .globe-hud-tl { left: 4px; }
  .globe-hud-tr { right: 4px; text-align: right; }
  .globe-tooltip {
    position: absolute;
    pointer-events: none;
    background: rgba(6, 8, 11, 0.96);
    border: 1px solid var(--amber);
    padding: 8px 10px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text);
    display: none;
    z-index: 15;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
    min-width: 190px;
  }
  .globe-footer {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .mini-stat { font-family: var(--mono); }
  .mini-stat .k { font-size: 9.5px; color: var(--muted); letter-spacing: 0.1em; }
  .mini-stat .v { font-size: 13px; font-weight: 700; margin-top: 2px; }

  /* Operator Profile Card (Image 1 Top-Right Inspiration!) */
  .op-card { display: grid; grid-template-columns: 74px 1fr; gap: 14px; align-items: center; }
  .op-avatar {
    width: 74px; height: 74px;
    border: 1.5px solid var(--amber);
    background: #10141c;
    object-fit: cover;
    display: grid; place-items: center;
    font-family: var(--mono); font-weight: 800; font-size: 22px; color: var(--amber);
    overflow: hidden;
  }
  .op-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .op-name { font-size: 16px; font-weight: 800; letter-spacing: -0.01em; }
  .op-handle { font-family: var(--mono); font-size: 11px; color: var(--muted); margin-top: 2px; }
  .op-id {
    display: inline-flex; align-items: center; gap: 6px;
    font-family: var(--mono); font-size: 10.5px; color: var(--amber);
    background: rgba(245, 184, 65, 0.1); border: 1px solid rgba(245, 184, 65, 0.3);
    padding: 3px 7px; margin-top: 6px; cursor: pointer;
  }
  .op-meta-grid {
    display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
    margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line);
    font-family: var(--mono); font-size: 11px;
  }
  .op-meta-grid .k { font-size: 9.5px; color: var(--muted); display: block; margin-bottom: 2px; }

  /* Recent Joins List */
  .join-list { display: flex; flex-direction: column; gap: 6px; max-height: 318px; overflow-y: auto; padding-right: 4px; }
  .join-item {
    display: grid;
    grid-template-columns: 32px 1fr auto;
    align-items: center;
    gap: 10px;
    padding: 8px 9px;
    border: 1px solid var(--line);
    background: rgba(255, 255, 255, 0.018);
    cursor: pointer;
    transition: border-color 0.22s var(--ease), background 0.22s var(--ease), transform 0.22s var(--ease);
  }
  .join-item:hover, .join-item.selected {
    border-color: rgba(245, 184, 65, 0.65);
    background: rgba(245, 184, 65, 0.08);
    transform: translateX(3px);
  }
  .join-av {
    width: 32px; height: 32px; border: 1px solid var(--line-strong);
    background: #121720; overflow: hidden; display: grid; place-items: center;
    font-family: var(--mono); font-size: 11px; color: var(--amber); font-weight: 700;
  }
  .join-av img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .join-name { font-size: 12.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .join-sub { font-family: var(--mono); font-size: 10px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .join-dot { width: 8px; height: 8px; background: var(--amber); border-radius: 50%; box-shadow: 0 0 8px var(--amber); }

  /* Sparkline SVG Container */
  .chart-box { width: 100%; height: 118px; margin-top: 6px; }
  .chart-box svg { width: 100%; height: 100%; display: block; }

  /* Forms, Inputs, Buttons */
  label { display: block; font-family: var(--mono); font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); margin: 10px 0 5px; }
  input, select {
    width: 100%;
    background: #06080c;
    color: var(--text);
    border: 1px solid var(--line-strong);
    padding: 9px 11px;
    font-size: 13px;
    font-family: var(--sans);
    outline: none;
    transition: border-color 0.2s var(--ease), box-shadow 0.2s var(--ease);
  }
  input:focus, select:focus { border-color: var(--amber); box-shadow: 0 0 0 2px rgba(245, 184, 65, 0.15); }
  .btn {
    background: var(--amber);
    color: #090a0d;
    border: none;
    padding: 9px 14px;
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    cursor: pointer;
    transition: transform 0.18s var(--ease), filter 0.18s var(--ease), background 0.18s var(--ease);
  }
  .btn:hover { filter: brightness(1.08); transform: translateY(-1px); }
  .btn:active { transform: translateY(0); }
  .btn.sec { background: rgba(255,255,255,0.04); color: var(--text); border: 1px solid var(--line-strong); }
  .btn.sec:hover { border-color: var(--amber); color: var(--amber); }
  .btn.danger { background: var(--crimson); color: #fff; }
  .btn.sm { padding: 6px 10px; font-size: 10px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; align-items: center; }

  /* Tables */
  .tbl-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid var(--line); }
  th { font-family: var(--mono); font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em; }
  tbody tr { transition: background 0.18s var(--ease); }
  tbody tr.pick:hover { background: rgba(245, 184, 65, 0.08); cursor: pointer; }

  /* Controls & Server Tab Grids */
  .ctrl-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; }
  .server-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
  .meter-bar { width: 100%; height: 8px; background: rgba(255,255,255,0.07); overflow: hidden; margin-top: 8px; }
  .meter-fill { height: 100%; background: var(--mint); transition: width 0.55s var(--ease), background 0.3s ease; }

  /* Bottom Telemetry Ticker Bar */
  .bottom-ticker {
    margin-top: 14px;
    padding: 8px 14px;
    border: 1px solid var(--line);
    background: rgba(9, 12, 16, 0.85);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--muted);
  }
  .tick-item b { color: var(--text); margin-left: 5px; }
  .tick-item .dot { display: inline-block; width: 6px; height: 6px; background: var(--amber); margin-right: 6px; }
  .tick-item .dot.red { background: var(--crimson); }
  .tick-item .dot.green { background: var(--mint); }

  /* Toast */
  .toast {
    position: fixed; bottom: 20px; right: 20px; z-index: 80;
    background: #0d131a; border: 1px solid var(--mint); color: var(--text);
    padding: 12px 16px; font-family: var(--mono); font-size: 12px;
    max-width: 440px; display: none; box-shadow: 0 12px 32px rgba(0,0,0,0.7);
    animation: fadeSlideUp 0.28s var(--ease) both;
  }
  .toast.err { border-color: var(--crimson); }

  @keyframes pulseGlow {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.82); }
  }
  @keyframes tabEnter {
    from { opacity: 0; transform: translateY(10px) scale(0.994); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes fadeSlideUp {
    from { opacity: 0; transform: translateY(12px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @media (max-width: 1220px) {
    .cmd-grid { grid-template-columns: 1fr; }
    .topbar { grid-template-columns: 1fr; justify-items: stretch; }
    .host-strip { justify-content: flex-start; }
    .server-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>

<!-- AUTH LOGIN GATE -->
<div id="loginView" class="login-stage" style="display:none;">
  <div class="mod amber login-card">
    <div class="brand-kicker"><span class="pulse-dot"></span>${LIVE_CLOUD_MODE ? "WISPBYTE LIVE · PASSPHRASE LOCKED" : "127.0.0.1 LOCALHOST ONLY"}</div>
    <h1 class="login-title">KAGERA COMMAND</h1>
    <p class="login-desc">Private Founder Telemetry &amp; Admin Console. Enter your <code class="mono" style="color:var(--amber);">KAGERA_ADMIN_SECRET</code> from <code class="mono">.env</code> to unlock live globe telemetry, Wispbyte metrics, and vault controls.</p>
    <label>Founder Passphrase</label>
    <input id="secretInput" type="password" placeholder="Enter KAGERA_ADMIN_SECRET" autocomplete="current-password" />
    <div class="row" style="margin-top:16px;"><button id="loginBtn" class="btn" style="width:100%;padding:11px;">UNLOCK COMMAND CENTER</button></div>
  </div>
</div>

<!-- MAIN COMMAND SHELL -->
<div id="appView" class="shell" style="display:none;">
  <header class="topbar">
    <div class="brand-box">
      <div class="brand-mark">KG</div>
      <div>
        <div class="brand-name">KAGERA // COMMAND</div>
        <div class="brand-meta">
          <span id="onlineDot" class="pulse-dot"></span>
          <span id="onlineLabel">SYNCING...</span>
          <span>·</span>
          <span id="hostNodeLabel">NODE</span>
        </div>
      </div>
    </div>

    <div class="nav-wrap">
      <nav class="nav-pills" id="navPills">
        <div class="nav-slider" id="navSlider"></div>
        <button class="nav-btn active" data-tab="command">01 · Command</button>
        <button class="nav-btn" data-tab="players">02 · Players</button>
        <button class="nav-btn" data-tab="controls">03 · Controls</button>
        <button class="nav-btn" data-tab="server">04 · Server &amp; Audit</button>
      </nav>
    </div>

    <div class="host-strip">
      <div class="tele-pill"><span class="k">CPU</span><span id="topCpu" class="v ok">0.0%</span></div>
      <div class="tele-pill"><span class="k">RAM</span><span id="topRam" class="v">0 / 512 MB</span></div>
      <div class="tele-pill"><span class="k">UPTIME</span><span id="topUptime" class="v">0m 0s</span></div>
      <div class="tele-pill"><span class="k">TIME</span><span id="topClock" class="v">--:--:--</span></div>
      <button id="logoutBtn" class="btn sec sm">LOCK</button>
    </div>
  </header>

  <!-- TAB 1: COMMAND CENTER (DATAV 3-COLUMN GLOBE VIEW) -->
  <section id="tab-command" class="tab-panel active">
    <div class="cmd-grid">
      <!-- LEFT RAIL: ECONOMY KPIs + LIVE ACTIVITY CHART + TOP COLLECTORS -->
      <div class="col-stack">
        <div class="mod stagger">
          <div class="mod-head">
            <div class="mod-title"><span class="sq"></span>LIVE VAULT METRICS</div>
            <span class="mod-sub">SQLITE WAL</span>
          </div>
          <div class="kpi-2x2">
            <div class="kpi-cell"><div class="kpi-label">JOINED / TRACKED</div><div id="kpiTracked" class="kpi-val amber">0</div></div>
            <div class="kpi-cell"><div class="kpi-label">CARDS MINTED</div><div id="kpiCards" class="kpi-val">0</div></div>
            <div class="kpi-cell"><div class="kpi-label">GOLD SUPPLY</div><div id="kpiGold" class="kpi-val mint">0</div></div>
            <div class="kpi-cell"><div class="kpi-label">TICKETS HELD</div><div id="kpiTickets" class="kpi-val">0</div></div>
          </div>
        </div>

        <div class="mod stagger">
          <div class="mod-head">
            <div class="mod-title"><span class="sq"></span>7-DAY DROP &amp; JOIN CURVE</div>
            <span class="mod-sub">REAL SQLITE</span>
          </div>
          <div id="activityChart" class="chart-box"></div>
          <div class="row" style="justify-content:space-between;margin-top:6px;font-family:var(--mono);font-size:10px;color:var(--muted);">
            <span><span style="color:var(--amber);">■</span> CARD DROPS</span>
            <span><span style="color:var(--mint);">■</span> MEMBER JOINS</span>
          </div>
        </div>

        <div class="mod stagger">
          <div class="mod-head">
            <div class="mod-title"><span class="sq"></span>TOP COLLECTORS</div>
            <span class="mod-sub">CLICK TO INSPECT</span>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Player</th><th>Cards</th><th>Gold</th></tr></thead>
              <tbody id="topCollectorsBody"></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- CENTER STAGE: INTERACTIVE 3D DOT-MATRIX EARTH GLOBE -->
      <div class="mod amber globe-stage stagger">
        <div class="mod-head" style="margin-bottom:6px;">
          <div class="mod-title"><span class="sq"></span>GLOBAL MEMBER JOIN RADAR</div>
          <div style="display:flex;gap:8px;align-items:center;">
            <span id="globeCountLabel" class="mod-sub">0 BEACONS ACTIVE</span>
            <button id="toggleSpinBtn" class="btn sec sm">PAUSE ORBIT</button>
          </div>
        </div>

        <div class="globe-canvas-wrap" id="globeWrap">
          <div class="globe-hud-tl">DRAG TO ORBIT · CLICK YELLOW BEACON TO INSPECT</div>
          <div class="globe-hud-tr" id="globeCoordHud">LAT 14.6° · LNG 121.0°</div>
          <canvas id="globeCanvas"></canvas>
          <div id="globeTooltip" class="globe-tooltip"></div>
        </div>

        <div class="globe-footer">
          <div class="mini-stat"><div class="k">WISPBYTE CPU</div><div id="gCpu" class="v" style="color:var(--mint);">0.0%</div></div>
          <div class="mini-stat"><div class="k">MEMORY USAGE</div><div id="gRam" class="v">0 / 512 MB</div></div>
          <div class="mini-stat"><div class="k">BOT PING</div><div id="gPing" class="v">-- ms</div></div>
          <div class="mini-stat"><div class="k">ROSTER SIZE</div><div id="gRoster" class="v" style="color:var(--amber);">0</div></div>
        </div>
      </div>

      <!-- RIGHT RAIL: OPERATOR PROFILE CARD + RECENT JOINS FEED -->
      <div class="col-stack">
        <div class="mod amber stagger">
          <div class="mod-head">
            <div class="mod-title"><span class="sq"></span>SELECTED MEMBER PROFILE</div>
            <span class="mod-sub">DISCORD ID</span>
          </div>
          <div id="selectedProfileBox">
            <div class="op-card">
              <div id="opAvatar" class="op-avatar">KG</div>
              <div>
                <div id="opName" class="op-name">Select a beacon</div>
                <div id="opHandle" class="op-handle">@waiting</div>
                <div id="opIdBadge" class="op-id" title="Click to copy Discord ID">ID: --</div>
              </div>
            </div>
            <div class="op-meta-grid">
              <div><span class="k">LOCATION / LOCALE</span><span id="opRegion">--</span></div>
              <div><span class="k">JOINED SERVER</span><span id="opJoined">--</span></div>
              <div><span class="k">CARDS / GOLD</span><span id="opEcon">--</span></div>
              <div><span class="k">TICKETS / GEMS</span><span id="opTix">--</span></div>
            </div>
            <div class="row" style="margin-top:12px;">
              <button id="opManageBtn" class="btn" style="flex:1;">MANAGE IN CONTROLS →</button>
            </div>
          </div>
        </div>

        <div class="mod stagger">
          <div class="mod-head">
            <div class="mod-title"><span class="sq"></span>MEMBER JOIN FEED</div>
            <span class="mod-sub">YELLOW MARKERS</span>
          </div>
          <div id="joinFeedList" class="join-list"></div>
        </div>
      </div>
    </div>
  </section>

  <!-- TAB 2: PLAYERS & MEMBER DIRECTORY -->
  <section id="tab-players" class="tab-panel">
    <div class="mod stagger">
      <div class="mod-head">
        <div class="mod-title"><span class="sq"></span>SERVER MEMBER DIRECTORY &amp; TELEMETRY</div>
        <div style="display:flex;gap:8px;align-items:center;">
          <input id="playerSearchInput" placeholder="Search name, Discord ID, or region..." style="width:270px;padding:7px 10px;" />
          <button id="playerRefreshBtn" class="btn sec sm">REFRESH</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Member</th>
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
  </section>

  <!-- TAB 3: FOUNDER ADMIN CONTROLS -->
  <section id="tab-controls" class="tab-panel">
    <div class="mod amber stagger" style="margin-bottom:14px;">
      <div class="mod-head">
        <div class="mod-title"><span class="sq"></span>ACTIVE TARGET PLAYER</div>
        <span id="targetSummaryMeta" class="mod-sub">ENTER DISCORD ID OR PICK FROM PLAYERS TAB</span>
      </div>
      <div class="row" style="margin-top:0;">
        <input id="targetUserInput" class="mono" placeholder="Discord User ID (e.g. 1353346349680300032)" style="flex:1;min-width:260px;" />
        <button id="inspectTargetBtn" class="btn sec">INSPECT WALLET</button>
      </div>
      <div id="targetInspectResult" class="mono" style="margin-top:10px;font-size:11.5px;color:var(--muted);"></div>
    </div>

    <div class="ctrl-grid">
      <div class="mod stagger">
        <div class="mod-head"><div class="mod-title"><span class="sq"></span>CURRENCY &amp; ITEMS</div><span class="mod-sub">ATOMIC SQLITE</span></div>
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
        <div class="row">
          <button id="itemSubmitBtn" class="btn" style="flex:1;">APPLY ADJUSTMENT</button>
        </div>
        <div class="row" style="margin-top:8px;">
          <button class="btn sec sm quick-grant" data-slug="gold" data-amt="10000">+10k Gold</button>
          <button class="btn sec sm quick-grant" data-slug="tickets" data-amt="50">+50 Tickets</button>
          <button class="btn sec sm quick-grant" data-slug="gems" data-amt="500">+500 Gems</button>
          <button class="btn sec sm quick-grant" data-slug="glass_star_entity" data-amt="5">+5 Glass Star</button>
          <button class="btn sec sm quick-grant" data-slug="mystic_dye" data-amt="10">+10 Mystic Dye</button>
        </div>
      </div>

      <div class="mod stagger">
        <div class="mod-head"><div class="mod-title"><span class="sq"></span>MINT CHARACTER CARD</div><span class="mod-sub">LIVE PRINT #</span></div>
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

      <div class="mod stagger">
        <div class="mod-head"><div class="mod-title"><span class="sq"></span>FRAMES, GLOWS &amp; COOLDOWNS</div><span class="mod-sub">COSMETICS</span></div>
        <label>Cosmetic Type</label>
        <select id="cosType">
          <option value="frame">Collector Frame</option>
          <option value="aura">Card Glow / Aura</option>
        </select>
        <label>Select Cosmetic</label>
        <select id="cosPreset"></select>
        <div class="row">
          <button id="cosGrantBtn" class="btn" style="flex:1;">GRANT COSMETIC</button>
          <button id="cosRemoveBtn" class="btn danger">REMOVE</button>
        </div>
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line);">
          <div class="mod-sub" style="margin-bottom:8px;">CLEAR ALL TIMERS (DROP · GRAB · DAILY · WORK · VOTE · VISIT)</div>
          <button id="resetCdBtn" class="btn sec" style="width:100%;">RESET TARGET COOLDOWNS</button>
        </div>
      </div>
    </div>
  </section>

  <!-- TAB 4: SERVER HEALTH, WISPBYTE TELEMETRY & AUDIT LOG (NEW DEDICATED TAB!) -->
  <section id="tab-server" class="tab-panel">
    <div class="server-grid">
      <div class="mod amber stagger">
        <div class="mod-head">
          <div class="mod-title"><span class="sq"></span>WISPBYTE / HOST RUNTIME TELEMETRY</div>
          <span id="srvStatusBadge" class="mod-sub" style="color:var(--mint);">ONLINE</span>
        </div>
        <div class="kpi-2x2" style="margin-bottom:14px;">
          <div class="kpi-cell"><div class="kpi-label">CPU UTILIZATION</div><div id="srvCpu" class="kpi-val mint">0.0%</div></div>
          <div class="kpi-cell"><div class="kpi-label">MEMORY (RSS)</div><div id="srvRam" class="kpi-val">0 MB</div></div>
          <div class="kpi-cell"><div class="kpi-label">BOT UPTIME</div><div id="srvUptime" class="kpi-val amber">0m 0s</div></div>
          <div class="kpi-cell"><div class="kpi-label">DISCORD PING</div><div id="srvPing" class="kpi-val">-- ms</div></div>
        </div>
        <div class="mono" style="font-size:10.5px;color:var(--muted);display:flex;justify-content:space-between;">
          <span>CONTAINER MEMORY ALLOCATION</span>
          <span id="srvRamPct">0% OF 512 MB</span>
        </div>
        <div class="meter-bar"><div id="srvRamBar" class="meter-fill" style="width:0%;"></div></div>
        <div class="mono" style="font-size:10.5px;color:var(--muted);display:flex;justify-content:space-between;margin-top:12px;">
          <span>CPU LOAD (35% WISPBYTE FREE CAP)</span>
          <span id="srvCpuCap">0.0% / 35%</span>
        </div>
        <div class="meter-bar"><div id="srvCpuBar" class="meter-fill" style="width:0%;"></div></div>
      </div>

      <div class="mod stagger">
        <div class="mod-head">
          <div class="mod-title"><span class="sq"></span>SQLITE VAULT &amp; SNAPSHOT BACKUP</div>
          <span id="srvDbSize" class="mod-sub">0 KB</span>
        </div>
        <div class="kpi-2x2" style="margin-bottom:14px;">
          <div class="kpi-cell"><div class="kpi-label">ACTIVE AUCTIONS</div><div id="srvAuctions" class="kpi-val">0</div></div>
          <div class="kpi-cell"><div class="kpi-label">OPEN BOUNTIES</div><div id="srvBounties" class="kpi-val amber">0</div></div>
          <div class="kpi-cell"><div class="kpi-label">LIVE GIVEAWAYS</div><div id="srvGiveaways" class="kpi-val mint">0</div></div>
          <div class="kpi-cell"><div class="kpi-label">MARKET LISTINGS</div><div id="srvMarket" class="kpi-val">0</div></div>
        </div>
        <div class="row">
          <button id="backupNowBtn" class="btn" style="flex:1;">CREATE COMPRESSED DB BACKUP NOW</button>
          <button id="refreshSrvBtn" class="btn sec">REFRESH</button>
        </div>
        <div id="backupStatusText" class="mono" style="margin-top:10px;font-size:11px;color:var(--muted);"></div>
      </div>
    </div>

    <div class="mod stagger">
      <div class="mod-head">
        <div class="mod-title"><span class="sq"></span>FOUNDER AUDIT TRAIL</div>
        <span id="auditCountSub" class="mod-sub">0 EVENTS</span>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target ID</th><th>Details</th><th>Reason</th></tr></thead>
          <tbody id="auditTableBody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- BOTTOM TELEMETRY TICKER -->
  <footer class="bottom-ticker">
    <span class="tick-item"><span class="dot"></span>COLLECTORS<b id="tkUsers">0</b></span>
    <span class="tick-item"><span class="dot green"></span>CARDS<b id="tkCards">0</b></span>
    <span class="tick-item"><span class="dot"></span>AUCTIONS<b id="tkAuctions">0</b></span>
    <span class="tick-item"><span class="dot red"></span>BOUNTIES<b id="tkBounties">0</b></span>
    <span class="tick-item"><span class="dot green"></span>GIVEAWAYS<b id="tkGiveaways">0</b></span>
    <span class="tick-item"><span class="dot"></span>SQLITE DB<b id="tkDb">0 KB</b></span>
    <span class="tick-item">KAGERA // PRIVATE FOUNDER TELEMETRY</span>
  </footer>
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
function fmtDate(ts) {
  if (!ts) return "--";
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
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
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === "tab-" + tabName);
  });
  if (tabName === "command") {
    resizeGlobeCanvas();
  }
}
document.querySelectorAll(".nav-btn").forEach((b) => {
  b.addEventListener("click", () => switchTab(b.dataset.tab));
});
window.addEventListener("resize", () => {
  const act = document.querySelector(".nav-btn.active");
  if (act) positionNavSlider(act);
  resizeGlobeCanvas();
});

/* ---- Pure 60fps 3D Dot-Matrix Earth Globe with Glowing Yellow Member Join Beacons ---- */
const LAND_BOXES = [
  // North America
  [48,68,-140,-60],[25,49,-125,-68],[15,26,-106,-82],[60,72,-165,-135],
  // South America
  [-12,11,-80,-36],[-34,-12,-72,-39],[-54,-34,-74,-58],
  // Europe
  [36,60,-10,34],[58,70,5,32],
  // Africa
  [12,35,-16,38],[-16,12,8,44],[-35,-16,14,35],
  // Asia + Middle East + India
  [42,72,34,142],[24,45,35,126],[8,28,68,94],[18,40,100,124],
  // Southeast Asia, Philippines, Japan, Korea
  [5,20,98,126],[-8,6,96,130],[31,44,129,145],[34,39,126,130],
  // Australia & NZ
  [-38,-12,114,154],[-46,-35,167,178]
];
function isRoughLand(lat, lng) {
  for (let i = 0; i < LAND_BOXES.length; i++) {
    const b = LAND_BOXES[i];
    if (lat >= b[0] && lat <= b[1] && lng >= b[2] && lng <= b[3]) {
      // Deterministic organic coastline wobble so silhouettes look natural, not boxy
      const n = Math.sin(lat * 0.27) * Math.cos(lng * 0.19) + Math.sin((lat + lng) * 0.13) * 0.5;
      const edge = Math.min(lat - b[0], b[1] - lat, lng - b[2], b[3] - lng);
      if (edge > 3.5 || n > -0.35) return true;
    }
  }
  return false;
}
const GLOBE_DOTS = [];
for (let lat = -76; lat <= 78; lat += 4.5) {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const stepLng = Math.max(4.5, 4.8 / Math.max(0.22, cosLat));
  for (let lng = -180; lng < 180; lng += stepLng) {
    if (isRoughLand(lat, lng)) {
      const phi = ((90 - lat) * Math.PI) / 180;
      const theta = ((lng + 180) * Math.PI) / 180;
      GLOBE_DOTS.push({
        x: -Math.sin(phi) * Math.cos(theta),
        y: Math.cos(phi),
        z: Math.sin(phi) * Math.sin(theta),
      });
    }
  }
}

let rotY = -2.1; // Start facing Asia-Pacific / Europe
let rotX = 0.28;
let targetRotY = null;
let targetRotX = null;
let dragging = false;
let dragLastX = 0;
let dragLastY = 0;
let projectedBeacons = [];
let hoveredBeaconId = null;

function hashOffset(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const a = ((h & 0xffff) / 65535 - 0.5) * 6.5;
  const b = (((h >>> 16) & 0xffff) / 65535 - 0.5) * 6.5;
  return [a, b];
}
function memberLatLng(m) {
  const off = hashOffset(m.userId);
  if (typeof m.lat === "number" && typeof m.lng === "number") {
    return [m.lat + off[0] * 0.6, m.lng + off[1] * 0.6];
  }
  // When Discord locale hasn't been seen yet, cluster honestly around the KAGERA server hub (EU-RO / Asia ring)
  return [14.6 + off[0] * 1.4, 121.0 + off[1] * 1.6];
}
function latLngToVec(lat, lng) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  return {
    x: -Math.sin(phi) * Math.cos(theta),
    y: Math.cos(phi),
    z: Math.sin(phi) * Math.sin(theta),
  };
}
function rotatePoint(p, rx, ry) {
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const x1 = p.x * cy - p.z * sy;
  const z1 = p.x * sy + p.z * cy;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const y2 = p.y * cx - z1 * sx;
  const z2 = p.y * sx + z1 * cx;
  return { x: x1, y: y2, z: z2 };
}

function focusGlobeOnMember(m) {
  if (!m) return;
  const ll = memberLatLng(m);
  const lngRad = ((ll[1] + 180) * Math.PI) / 180;
  targetRotY = -lngRad + Math.PI / 2;
  targetRotX = Math.max(-0.85, Math.min(0.85, (ll[0] * Math.PI) / 180));
}

function resizeGlobeCanvas() {
  const c = $("globeCanvas");
  const w = $("globeWrap");
  if (!c || !w) return;
  const rect = w.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = Math.round(rect.width * dpr);
  c.height = Math.round(rect.height * dpr);
}

function drawGlobeFrame(t) {
  const c = $("globeCanvas");
  if (!c || c.width === 0) {
    requestAnimationFrame(drawGlobeFrame);
    return;
  }
  const ctx = c.getContext("2d");
  const W = c.width;
  const H = c.height;
  const cx = W / 2;
  const cy = H / 2;
  const R = Math.min(W, H) * 0.415;

  if (targetRotY !== null && !dragging) {
    rotY += (targetRotY - rotY) * 0.08;
    rotX += (targetRotX - rotX) * 0.08;
    if (Math.abs(targetRotY - rotY) < 0.008 && Math.abs(targetRotX - rotX) < 0.008) {
      targetRotY = null;
      targetRotX = null;
    }
  } else if (autoSpin && !dragging) {
    rotY += 0.0022;
  }

  ctx.clearRect(0, 0, W, H);

  // Outer tactical reticle ring
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.12, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle sphere body + atmospheric dark edge
  const sphereGrad = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.1, cx, cy, R);
  sphereGrad.addColorStop(0, "#151a22");
  sphereGrad.addColorStop(0.7, "#090c11");
  sphereGrad.addColorStop(1, "#030406");
  ctx.fillStyle = sphereGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();

  // Crisp glowing horizon rim
  ctx.strokeStyle = "rgba(245, 184, 65, 0.26)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle wireframe latitude rings
  ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
  ctx.lineWidth = 1;
  for (let lat = -60; lat <= 60; lat += 30) {
    ctx.beginPath();
    let started = false;
    for (let lng = -180; lng <= 180; lng += 12) {
      const rp = rotatePoint(latLngToVec(lat, lng), rotX, rotY);
      if (rp.z > -0.05) {
        const sx = cx + rp.x * R;
        const sy = cy - rp.y * R;
        if (!started) { ctx.moveTo(sx, sy); started = true; } else ctx.lineTo(sx, sy);
      } else {
        started = false;
      }
    }
    ctx.stroke();
  }

  // Render monochrome dot-matrix continents (exact DataV aesthetic!)
  for (let i = 0; i < GLOBE_DOTS.length; i++) {
    const rp = rotatePoint(GLOBE_DOTS[i], rotX, rotY);
    if (rp.z < -0.15) continue;
    const sx = cx + rp.x * R;
    const sy = cy - rp.y * R;
    const alpha = Math.max(0.06, Math.min(0.86, (rp.z + 0.15) * 0.85));
    const sz = rp.z > 0.45 ? 2.1 : 1.5;
    ctx.fillStyle = "rgba(218, 224, 232, " + alpha.toFixed(2) + ")";
    ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
  }

  // Render Glowing Golden/Yellow Member Join Beacons & Vertical Data Spikes!
  projectedBeacons = [];
  const pulsePhase = (t * 0.0014) % 1;
  for (let i = 0; i < globeMembers.length; i++) {
    const m = globeMembers[i];
    const ll = memberLatLng(m);
    const v = latLngToVec(ll[0], ll[1]);
    const rp = rotatePoint(v, rotX, rotY);
    if (rp.z <= 0.02) continue;

    const sx = cx + rp.x * R;
    const sy = cy - rp.y * R;
    const isSel = m.userId === selectedMemberId;
    const isHov = m.userId === hoveredBeaconId;
    const spikeLen = R * (0.07 + Math.min(0.24, (m.cardCount || 1) * 0.012 + (isSel ? 0.12 : 0)));
    const tipX = cx + rp.x * (R + spikeLen);
    const tipY = cy - rp.y * (R + spikeLen);

    // Golden vertical spike (exact Image 1 signature!)
    const sg = ctx.createLinearGradient(sx, sy, tipX, tipY);
    sg.addColorStop(0, "rgba(245, 184, 65, 0.95)");
    sg.addColorStop(0.65, isSel ? "rgba(255, 225, 125, 0.95)" : "rgba(245, 184, 65, 0.55)");
    sg.addColorStop(1, "rgba(225, 29, 63, 0.85)");
    ctx.strokeStyle = sg;
    ctx.lineWidth = isSel || isHov ? 3.2 : 1.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Base beacon dot
    ctx.fillStyle = isSel ? "#fff6cf" : "#f5b841";
    ctx.beginPath();
    ctx.arc(sx, sy, isSel || isHov ? 5.2 : 3.4, 0, Math.PI * 2);
    ctx.fill();

    // Animated pulse ring on selected or newest 5 joins
    if (isSel || i < 5) {
      const p = (pulsePhase + i * 0.19) % 1;
      ctx.strokeStyle = "rgba(245, 184, 65, " + ((1 - p) * (isSel ? 0.9 : 0.55)).toFixed(2) + ")";
      ctx.lineWidth = isSel ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 4 + p * (isSel ? 24 : 15), 0, Math.PI * 2);
      ctx.stroke();
    }

    projectedBeacons.push({ member: m, x: sx, y: sy, tipX, tipY, z: rp.z });
  }
  ctx.restore();

  requestAnimationFrame(drawGlobeFrame);
}

/* Globe Pointer Drag + Hover + Click */
(function initGlobeEvents() {
  const wrap = $("globeWrap");
  const canvas = $("globeCanvas");
  const tip = $("globeTooltip");
  if (!wrap || !canvas) return;

  function findHit(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / Math.max(1, rect.width);
    const mx = (clientX - rect.left) * dpr;
    const my = (clientY - rect.top) * dpr;
    let best = null;
    let bestDist = 22 * dpr;
    for (const b of projectedBeacons) {
      const d1 = Math.hypot(mx - b.x, my - b.y);
      const d2 = Math.hypot(mx - b.tipX, my - b.tipY);
      const d = Math.min(d1, d2);
      if (d < bestDist) { bestDist = d; best = b; }
    }
    return best;
  }

  wrap.addEventListener("pointerdown", (e) => {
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
      rotY += dx * 0.0065;
      rotX = Math.max(-1.05, Math.min(1.05, rotX + dy * 0.0065));
      return;
    }
    const hit = findHit(e.clientX, e.clientY);
    if (hit) {
      hoveredBeaconId = hit.member.userId;
      const rect = wrap.getBoundingClientRect();
      tip.innerHTML =
        '<div style="color:var(--amber);font-weight:800;">' + esc(hit.member.displayName) + '</div>' +
        '<div style="color:var(--muted);font-size:10px;">ID: ' + esc(hit.member.userId) + '</div>' +
        '<div style="margin-top:4px;font-size:10px;">' + esc(hit.member.regionLabel) + '</div>' +
        '<div style="color:var(--mint);font-size:10px;margin-top:2px;">' + fmtNum(hit.member.cardCount) + ' Cards · ' + fmtNum(hit.member.gold) + ' Gold</div>';
      tip.style.left = Math.min(rect.width - 210, Math.max(8, e.clientX - rect.left + 14)) + "px";
      tip.style.top = Math.max(8, e.clientY - rect.top - 14) + "px";
      tip.style.display = "block";
      wrap.style.cursor = "pointer";
    } else {
      hoveredBeaconId = null;
      tip.style.display = "none";
      wrap.style.cursor = "grab";
    }
  });
  wrap.addEventListener("click", (e) => {
    const hit = findHit(e.clientX, e.clientY);
    if (hit) {
      selectMemberProfile(hit.member, true);
    }
  });
})();

/* ---- Member Selection & UI Rendering ---- */
function avatarHtml(m) {
  if (m.avatarUrl) {
    return '<img src="' + esc(m.avatarUrl) + '" alt="" loading="lazy" />';
  }
  const init = (m.displayName || "KG").slice(0, 2).toUpperCase();
  return esc(init);
}

function selectMemberProfile(m, focusGlobe) {
  if (!m) return;
  selectedMemberId = m.userId;
  $("opAvatar").innerHTML = avatarHtml(m);
  $("opName").textContent = m.displayName || m.username;
  $("opHandle").textContent = "@" + (m.username || "unknown") + (m.clanTag ? " · [" + m.clanTag + "]" : "");
  $("opIdBadge").textContent = "ID: " + m.userId;
  $("opIdBadge").onclick = () => {
    navigator.clipboard?.writeText(m.userId).catch(() => {});
    showToast("Copied Discord ID: " + m.userId);
  };
  $("opRegion").textContent = m.regionLabel || "Discord Privacy (Locale Pending)";
  $("opJoined").textContent = fmtDate(m.joinedAt);
  $("opEcon").textContent = fmtNum(m.cardCount) + " · " + fmtNum(m.gold) + "g";
  $("opTix").textContent = fmtNum(m.tickets) + "t · " + fmtNum(m.gems) + " gems";
  $("opManageBtn").onclick = () => {
    $("targetUserInput").value = m.userId;
    switchTab("controls");
    inspectTargetUser();
  };
  const ll = memberLatLng(m);
  $("globeCoordHud").textContent = "LAT " + ll[0].toFixed(1) + "° · LNG " + ll[1].toFixed(1) + "°";

  document.querySelectorAll(".join-item").forEach((el) => {
    el.classList.toggle("selected", el.dataset.uid === m.userId);
  });
  if (focusGlobe) focusGlobeOnMember(m);
}

function renderActivityChart(series) {
  const el = $("activityChart");
  if (!el || !series || series.length === 0) return;
  const W = 300, H = 112, padX = 12, padY = 14;
  const maxVal = Math.max(4, ...series.map((s) => Math.max(s.drops, s.joins)));
  const xStep = (W - padX * 2) / Math.max(1, series.length - 1);
  const pt = (val, idx) => [
    (padX + idx * xStep).toFixed(1),
    (H - padY - (val / maxVal) * (H - padY * 2)).toFixed(1),
  ];
  const dropPts = series.map((s, i) => pt(s.drops, i));
  const joinPts = series.map((s, i) => pt(s.joins, i));
  const toPath = (pts) => pts.map((p, i) => (i === 0 ? "M" : "L") + p[0] + "," + p[1]).join(" ");
  const dropArea = toPath(dropPts) + " L" + dropPts[dropPts.length - 1][0] + "," + (H - padY) + " L" + dropPts[0][0] + "," + (H - padY) + " Z";

  let labels = "";
  series.forEach((s, i) => {
    const x = padX + i * xStep;
    labels += '<text x="' + x.toFixed(1) + '" y="' + (H - 2) + '" fill="#6b7585" font-size="8" font-family="monospace" text-anchor="middle">' + esc(s.day) + '</text>';
  });

  el.innerHTML =
    '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
    '<defs><linearGradient id="amberFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f5b841" stop-opacity="0.32"/><stop offset="100%" stop-color="#f5b841" stop-opacity="0"/></linearGradient></defs>' +
    '<line x1="' + padX + '" y1="' + (H - padY) + '" x2="' + (W - padX) + '" y2="' + (H - padY) + '" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>' +
    '<path d="' + dropArea + '" fill="url(#amberFill)"/>' +
    '<path d="' + toPath(dropPts) + '" fill="none" stroke="#f5b841" stroke-width="2"/>' +
    '<path d="' + toPath(joinPts) + '" fill="none" stroke="#22d38b" stroke-width="1.8" stroke-dasharray="3 2"/>' +
    dropPts.map((p) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2.6" fill="#f5b841"/>').join("") +
    joinPts.map((p) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2.2" fill="#22d38b"/>').join("") +
    labels +
    "</svg>";
}

async function refreshTelemetry() {
  try {
    const data = await api("/api/admin/telemetry");
    const e = data.economy;
    const h = data.host;

    $("kpiTracked").textContent = fmtNum(Math.max(e.totalMembersTracked, e.totalUsers));
    $("kpiCards").textContent = fmtNum(e.totalCards);
    $("kpiGold").textContent = fmtNum(e.totalGold);
    $("kpiTickets").textContent = fmtNum(e.totalTickets);

    // Wispbyte / Host telemetry
    liveUptimeBaseMs = h.uptimeMs;
    liveUptimeSyncedAt = Date.now();
    const cpuClass = h.cpuPct >= 25 ? "hot" : h.cpuPct >= 15 ? "warn" : "ok";
    $("topCpu").textContent = h.cpuPct.toFixed(1) + "%";
    $("topCpu").className = "v " + cpuClass;
    $("topRam").textContent = h.rssMb + " / " + h.memLimitMb + " MB";
    $("topUptime").textContent = fmtUptime(h.uptimeMs);
    $("onlineDot").className = h.online ? "pulse-dot" : "pulse-dot off";
    $("onlineLabel").textContent = h.online ? "BOT ONLINE" : "CONSOLE STANDBY";
    $("hostNodeLabel").textContent = String(h.hostNode || "HOST").slice(0, 18).toUpperCase();

    $("gCpu").textContent = h.cpuPct.toFixed(1) + "%";
    $("gRam").textContent = h.rssMb + " / " + h.memLimitMb + " MB";
    $("gPing").textContent = h.pingMs != null ? h.pingMs + " ms" : "LOCAL";
    $("gRoster").textContent = fmtNum(e.rosterSize);

    // Tab 4: Server & Audit details
    $("srvStatusBadge").textContent = h.online ? "BOT ONLINE" : "ADMIN LOCAL";
    $("srvCpu").textContent = h.cpuPct.toFixed(1) + "%";
    $("srvRam").textContent = h.rssMb + " MB";
    $("srvUptime").textContent = fmtUptime(h.uptimeMs);
    $("srvPing").textContent = h.pingMs != null ? h.pingMs + " ms" : "--";
    const ramPct = Math.min(100, Math.round((h.rssMb / Math.max(1, h.memLimitMb)) * 100));
    $("srvRamPct").textContent = ramPct + "% OF " + h.memLimitMb + " MB";
    $("srvRamBar").style.width = ramPct + "%";
    $("srvRamBar").style.background = ramPct > 85 ? "var(--crimson)" : ramPct > 65 ? "var(--amber)" : "var(--mint)";
    const cpuCapPct = Math.min(100, Math.round((h.cpuPct / 35) * 100));
    $("srvCpuCap").textContent = h.cpuPct.toFixed(1) + "% / 35%";
    $("srvCpuBar").style.width = cpuCapPct + "%";
    $("srvCpuBar").style.background = h.cpuPct > 25 ? "var(--crimson)" : h.cpuPct > 15 ? "var(--amber)" : "var(--mint)";

    $("srvDbSize").textContent = h.dbSizeKb + " KB";
    $("srvAuctions").textContent = fmtNum(e.activeAuctions);
    $("srvBounties").textContent = fmtNum(e.activeBounties);
    $("srvGiveaways").textContent = fmtNum(e.activeGiveaways);
    $("srvMarket").textContent = fmtNum(e.activeMarket);

    // Bottom ticker
    $("tkUsers").textContent = fmtNum(e.totalUsers);
    $("tkCards").textContent = fmtNum(e.totalCards);
    $("tkAuctions").textContent = fmtNum(e.activeAuctions);
    $("tkBounties").textContent = fmtNum(e.activeBounties);
    $("tkGiveaways").textContent = fmtNum(e.activeGiveaways);
    $("tkDb").textContent = h.dbSizeKb + " KB";

    renderActivityChart(data.dailySeries);
  } catch (err) {
    console.warn("Telemetry refresh failed:", err);
  }
}

async function refreshGlobeAndPlayers() {
  const q = ($("playerSearchInput")?.value || "").trim();
  const data = await api("/api/admin/globe" + (q ? "?q=" + encodeURIComponent(q) : ""));
  globeMembers = data.members || [];
  $("globeCountLabel").textContent = globeMembers.length + " BEACONS ACTIVE";

  // Recent Join Feed (Right rail)
  const feed = $("joinFeedList");
  feed.innerHTML = globeMembers.slice(0, 30).map((m) =>
    '<div class="join-item' + (m.userId === selectedMemberId ? " selected" : "") + '" data-uid="' + esc(m.userId) + '">' +
      '<div class="join-av">' + avatarHtml(m) + '</div>' +
      '<div style="min-width:0;">' +
        '<div class="join-name">' + esc(m.displayName) + '</div>' +
        '<div class="join-sub">' + esc(m.regionLabel) + ' · ' + esc(fmtDate(m.joinedAt)) + '</div>' +
      '</div>' +
      '<div class="join-dot" title="Active Beacon"></div>' +
    '</div>'
  ).join("") || '<div class="mono" style="font-size:11px;color:var(--muted);padding:10px;">No members recorded yet. Joins appear automatically.</div>';

  feed.querySelectorAll(".join-item").forEach((el) => {
    el.addEventListener("click", () => {
      const found = globeMembers.find((x) => x.userId === el.dataset.uid);
      if (found) selectMemberProfile(found, true);
    });
  });

  // Top Collectors (Left rail)
  const topSorted = [...globeMembers].sort((a, b) => b.cardCount - a.cardCount || b.gold - a.gold).slice(0, 6);
  $("topCollectorsBody").innerHTML = topSorted.map((m) =>
    '<tr class="pick" data-uid="' + esc(m.userId) + '">' +
      '<td><div style="font-weight:700;">' + esc(m.displayName) + '</div><div class="mono" style="font-size:10px;color:var(--muted);">' + esc(m.userId) + '</div></td>' +
      '<td class="mono" style="color:var(--amber);font-weight:700;">' + fmtNum(m.cardCount) + '</td>' +
      '<td class="mono">' + fmtNum(m.gold) + '</td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="3" class="mono" style="color:var(--muted);">No collectors yet</td></tr>';

  $("topCollectorsBody").querySelectorAll("tr.pick").forEach((tr) => {
    tr.addEventListener("click", () => {
      const found = globeMembers.find((x) => x.userId === tr.dataset.uid);
      if (found) selectMemberProfile(found, true);
    });
  });

  // Tab 2: Full Players Directory
  $("playersDirBody").innerHTML = globeMembers.map((m) =>
    '<tr class="pick" data-uid="' + esc(m.userId) + '">' +
      '<td><div style="display:flex;align-items:center;gap:9px;"><div class="join-av">' + avatarHtml(m) + '</div><div><div style="font-weight:700;">' + esc(m.displayName) + '</div><div class="mono" style="font-size:10px;color:var(--muted);">@' + esc(m.username) + '</div></div></div></td>' +
      '<td class="mono" style="color:var(--amber);">' + esc(m.userId) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(m.regionLabel) + '</td>' +
      '<td class="mono" style="font-size:11px;color:var(--muted);">' + esc(fmtDate(m.joinedAt)) + '</td>' +
      '<td class="mono">' + fmtNum(m.cardCount) + '</td>' +
      '<td class="mono">' + fmtNum(m.gold) + '</td>' +
      '<td class="mono">' + fmtNum(m.tickets) + '</td>' +
      '<td class="mono">' + fmtNum(m.gems) + '</td>' +
      '<td><button class="btn sec sm manage-row-btn" data-uid="' + esc(m.userId) + '">MANAGE</button></td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="9" class="mono" style="color:var(--muted);">No players found.</td></tr>';

  $("playersDirBody").querySelectorAll(".manage-row-btn").forEach((b) => {
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      $("targetUserInput").value = b.dataset.uid;
      switchTab("controls");
      inspectTargetUser();
    });
  });

  // Auto-select first member if none selected yet
  if (!selectedMemberId && globeMembers.length > 0) {
    selectMemberProfile(globeMembers[0], false);
  } else if (selectedMemberId) {
    const updated = globeMembers.find((x) => x.userId === selectedMemberId);
    if (updated) selectMemberProfile(updated, false);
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
      '<td class="mono" style="color:var(--amber);font-weight:700;">' + esc(e.action) + '</td>' +
      '<td class="mono">' + esc(e.targetUserId) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(JSON.stringify(e.details)) + '</td>' +
      '<td style="color:var(--muted);">' + esc(e.reason || "—") + '</td>' +
    '</tr>'
  ).join("") || '<tr><td colspan="6" class="mono" style="color:var(--muted);">No admin audit entries recorded yet.</td></tr>';
}

async function inspectTargetUser() {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const d = await api("/api/admin/user/" + encodeURIComponent(uid));
    const inv = d.inventory || {};
    $("targetInspectResult").innerHTML =
      'CARDS: <b style="color:var(--amber);">' + fmtNum(d.cardCount) + '</b> · ' +
      'COSMETICS: <b>' + fmtNum(d.cosmeticCount) + '</b> · ' +
      'GOLD: <b style="color:var(--mint);">' + fmtNum(inv.gold || 0) + '</b> · ' +
      'TICKETS: <b>' + fmtNum(inv.tickets || 0) + '</b> · ' +
      'GEMS: <b>' + fmtNum(inv.gems || 0) + '</b> · ' +
      'GLASS STARS: <b>' + fmtNum(inv.glass_star_entity || 0) + '</b> · ' +
      'MYSTIC DYES: <b>' + fmtNum(inv.mystic_dye || 0) + '</b>';
  } catch (err) {
    showToast(err.message, true);
  }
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

async function bootApp() {
  $("loginView").style.display = "none";
  $("appView").style.display = "block";
  requestAnimationFrame(() => {
    const act = document.querySelector(".nav-btn.active");
    if (act) positionNavSlider(act);
    resizeGlobeCanvas();
    requestAnimationFrame(drawGlobeFrame);
  });

  catalog = await api("/api/admin/catalog");
  $("itemSlug").innerHTML = catalog.items.map((i) => '<option value="' + esc(i.slug) + '">' + esc(i.name) + ' (' + esc(i.slug) + ')</option>').join("");
  populateCosmeticPresets();
  await Promise.all([loadCharacters(""), refreshTelemetry(), refreshGlobeAndPlayers(), refreshAudit()]);

  // Live 1s clock & smooth uptime counter (zero server requests!)
  setInterval(() => {
    $("topClock").textContent = new Date().toLocaleTimeString([], { hour12: false });
    const est = liveUptimeBaseMs + (Date.now() - liveUptimeSyncedAt);
    $("topUptime").textContent = fmtUptime(est);
    $("srvUptime").textContent = fmtUptime(est);
  }, 1000);

  // Lightweight 10s telemetry refresh while console is open
  setInterval(() => {
    if (document.visibilityState === "visible") {
      refreshTelemetry();
    }
  }, 10000);
}

/* ---- Event Bindings ---- */
$("loginBtn").onclick = async () => {
  try {
    await api("/api/admin/login", "POST", { secret: $("secretInput").value });
    $("secretInput").value = "";
    await bootApp();
  } catch (err) { showToast(err.message, true); }
};
$("secretInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("loginBtn").click(); });
$("logoutBtn").onclick = async () => {
  await api("/api/admin/logout", "POST").catch(() => {});
  location.reload();
};
$("toggleSpinBtn").onclick = () => {
  autoSpin = !autoSpin;
  $("toggleSpinBtn").textContent = autoSpin ? "PAUSE ORBIT" : "RESUME ORBIT";
};
$("playerRefreshBtn").onclick = () => refreshGlobeAndPlayers();
$("playerSearchInput").addEventListener("input", () => {
  clearTimeout(window.__psT);
  window.__psT = setTimeout(() => refreshGlobeAndPlayers(), 220);
});
$("inspectTargetBtn").onclick = () => inspectTargetUser();
$("cosType").onchange = populateCosmeticPresets;
$("charSearch").addEventListener("input", (e) => {
  clearTimeout(window.__csT);
  window.__csT = setTimeout(() => loadCharacters(e.target.value), 180);
});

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
        targetUserId: uid,
        itemSlug: b.dataset.slug,
        mode: "add",
        amount: Number(b.dataset.amt),
        reason: "Quick founder grant",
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
      targetUserId: uid,
      characterQuery: $("charSelect").value || $("charSearch").value,
      stars: Number($("charStars").value),
    });
    showToast("Minted " + r.result.character.name + " [" + r.result.code + "] #" + r.result.printNumber);
    await Promise.all([refreshTelemetry(), refreshGlobeAndPlayers(), refreshAudit(), inspectTargetUser()]);
  } catch (err) { showToast(err.message, true); }
};

$("cosGrantBtn").onclick = async () => {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const r = await api("/api/admin/grant-cosmetic", "POST", {
      targetUserId: uid,
      type: $("cosType").value,
      presetQuery: $("cosPreset").value,
    });
    showToast("Granted " + r.result.presetName + " to " + uid);
    await Promise.all([refreshAudit(), inspectTargetUser()]);
  } catch (err) { showToast(err.message, true); }
};

$("cosRemoveBtn").onclick = async () => {
  const uid = $("targetUserInput").value.trim();
  if (!uid) return showToast("Enter a target Discord User ID first.", true);
  try {
    const r = await api("/api/admin/remove-cosmetic", "POST", {
      targetUserId: uid,
      type: $("cosType").value,
      presetQuery: $("cosPreset").value,
    });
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

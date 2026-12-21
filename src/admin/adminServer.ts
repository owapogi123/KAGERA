import "dotenv/config";
import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { openKageraDatabase } from "../server/db";
import { EconomyError } from "../server/economyService";
import { CHARACTERS } from "../web/data/characters";
import { AURAS, FRAMES } from "../web/data/cosmetics";
import { ITEM_CATALOG } from "../web/engine/economy";
import {
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGrantCosmeticTx,
  adminInspectUser,
  adminListUsers,
  adminMintCardTx,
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

// Strict security headers on every response
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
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

// ---- Catalog & Lookup Routes ----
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
  res.json({ users: adminListUsers(db, q, 40) });
});

app.get("/api/admin/user/:userId", requireFounderAuth, (req: Request, res: Response) => {
  try {
    const state = adminInspectUser(db, String(req.params.userId ?? ""));
    res.json({
      userId: state.cards[0]?.grabbedBy ?? req.params.userId,
      cardCount: state.cards.length,
      cosmeticCount: state.cosmeticInstances.length,
      inventory: state.inventory,
    });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Failed to inspect user." });
  }
});

app.get("/api/admin/audit", requireFounderAuth, (_req: Request, res: Response) => {
  res.json({ entries: adminGetAuditLog(db, 40) });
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

// ---- Minimal Obsidian Founder Dashboard HTML ----
const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>KAGERA · Founder Admin Console</title>
<style>
  :root { --bg:#080D0A; --panel:#0F1813; --border:rgba(221,208,184,0.2); --ivory:#F4EFE4; --muted:#9BA89F; --gold:#E6C267; --crimson:#B82927; --mint:#6FE3B5; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,Segoe UI,sans-serif; background:var(--bg); color:var(--ivory); min-height:100vh; }
  .wrap { max-width:1080px; margin:0 auto; padding:28px 20px 60px; }
  header { display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:16px; margin-bottom:24px; }
  h1 { font-family:Georgia,serif; font-style:italic; margin:0; font-size:26px; letter-spacing:0.02em; }
  .badge { font-size:11px; text-transform:uppercase; letter-spacing:0.12em; color:var(--gold); border:1px solid var(--border); padding:4px 10px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(310px,1fr)); gap:18px; }
  .card { background:var(--panel); border:1px solid var(--border); padding:18px; }
  .card h2 { margin:0 0 12px; font-size:13px; letter-spacing:0.1em; text-transform:uppercase; color:var(--gold); }
  label { display:block; font-size:12px; color:var(--muted); margin:10px 0 4px; }
  input, select { width:100%; background:#070B09; color:var(--ivory); border:1px solid var(--border); padding:9px 10px; font-size:14px; }
  button { background:var(--gold); color:#09100C; border:none; padding:9px 14px; font-weight:700; cursor:pointer; font-size:13px; }
  button.sec { background:transparent; color:var(--ivory); border:1px solid var(--border); }
  button.danger { background:var(--crimson); color:#fff; }
  button:hover { opacity:0.9; }
  .row { display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; }
  .quick { display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; }
  .quick button { padding:6px 10px; font-size:12px; background:#17251D; color:var(--ivory); border:1px solid var(--border); }
  .toast { position:fixed; bottom:20px; right:20px; background:#14231B; border:1px solid var(--mint); color:var(--ivory); padding:12px 16px; font-size:13px; display:none; max-width:420px; }
  .toast.err { border-color:#F27972; }
  table { width:100%; border-collapse:collapse; font-size:13px; margin-top:10px; }
  th, td { text-align:left; padding:8px 6px; border-bottom:1px solid rgba(221,208,184,0.12); }
  th { color:var(--muted); font-size:11px; text-transform:uppercase; }
  tr.pick:hover { background:rgba(230,194,103,0.08); cursor:pointer; }
  .mono { font-family:Consolas,monospace; }
  .login-box { max-width:420px; margin:90px auto; background:var(--panel); border:1px solid var(--border); padding:28px; }
</style>
</head>
<body>
<div id="loginView" class="login-box" style="display:none;">
  <div class="badge" style="display:inline-block;margin-bottom:12px;">${LIVE_CLOUD_MODE ? "LIVE CLOUD · PASSPHRASE LOCKED" : "127.0.0.1 LOCALHOST ONLY"}</div>
  <h1>Kagera Founder Console</h1>
  <p style="color:var(--muted);font-size:13px;line-height:1.5;">Completely separated from the public Discord bot. Enter your <code class="mono">KAGERA_ADMIN_SECRET</code> from <code class="mono">.env</code>.</p>
  <label>Founder Passphrase</label>
  <input id="secretInput" type="password" placeholder="Enter KAGERA_ADMIN_SECRET" />
  <div class="row"><button id="loginBtn" style="width:100%;">Unlock Console</button></div>
</div>

<div id="appView" class="wrap" style="display:none;">
  <header>
    <div>
      <h1>Kagera · Founder Admin Console</h1>
      <div style="color:var(--muted);font-size:12px;margin-top:4px;">Direct SQLite WAL sync · Zero Discord admin commands exposed</div>
    </div>
    <div style="display:flex;gap:10px;align-items:center;">
      <span class="badge">${LIVE_CLOUD_MODE ? "LIVE CLOUD SYNC" : "LOCALHOST ONLY"}</span>
      <button class="sec" id="logoutBtn">Lock</button>
    </div>
  </header>

  <div class="card" style="margin-bottom:18px;">
    <h2>1. Target Collector (Click any player below or paste your Discord User ID)</h2>
    <div class="row" style="margin-top:0;">
      <input id="targetUserId" class="mono" placeholder="Discord User ID (e.g. 123456789012345678)" style="flex:1;min-width:240px;" />
      <input id="reasonInput" placeholder="Optional audit note (e.g. founder test)" style="flex:1;min-width:200px;" />
      <button class="sec" id="refreshBtn">Refresh Vault</button>
      <button class="danger" id="resetCdBtn">Reset All Cooldowns</button>
    </div>
    <div id="selectedStats" style="margin-top:12px;font-size:13px;color:var(--mint);"></div>
    <div style="max-height:180px;overflow:auto;margin-top:8px;">
      <table>
        <thead><tr><th>User ID</th><th>Cards</th><th>Gold</th><th>Tickets</th><th>Gems</th><th>Glass Stars</th><th>Clan</th></tr></thead>
        <tbody id="usersBody"></tbody>
      </table>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <h2>2. Currencies & Items</h2>
      <label>Item / Currency</label>
      <select id="itemSelect"></select>
      <div class="row">
        <select id="itemMode" style="width:110px;">
          <option value="add">+ Add</option>
          <option value="set">= Set</option>
          <option value="remove">- Remove</option>
        </select>
        <input id="itemAmount" type="number" min="0" value="1000" style="flex:1;" />
        <button id="applyItemBtn">Apply</button>
      </div>
      <div class="quick">
        <button data-q="gold:10000">+10,000 Gold</button>
        <button data-q="tickets:100">+100 Tickets</button>
        <button data-q="gems:1000">+1,000 Gems</button>
        <button data-q="ink_essence:100">+100 Ink</button>
        <button data-q="glass_star_entity:25">+25 Glass Stars</button>
        <button data-q="mystic_dye:20">+20 Mystic Dyes</button>
      </div>
    </div>

    <div class="card">
      <h2>3. Mint Any Card (1,682 Roster)</h2>
      <label>Search Character Name</label>
      <input id="charSearch" placeholder="Type name (e.g. Gojo, Guts, Spider-Man)..." />
      <label>Matching Character</label>
      <select id="charSelect"></select>
      <label>Star Quality</label>
      <select id="charStars">
        <option value="5">★★★★★ (5★ Natural Mint)</option>
        <option value="4">★★★★☆ (4★)</option>
        <option value="3">★★★☆☆ (3★)</option>
        <option value="2">★★☆☆☆ (2★)</option>
        <option value="1">★☆☆☆☆ (1★)</option>
      </select>
      <div class="row"><button id="mintCardBtn" style="width:100%;">Mint Card to User</button></div>
    </div>

    <div class="card">
      <h2>4. Grant Frame or Optical Glow</h2>
      <label>Cosmetic Type</label>
      <select id="cosType">
        <option value="frame">Frame</option>
        <option value="aura">Optical Glow / Aura</option>
      </select>
      <label>Preset</label>
      <select id="cosPreset"></select>
      <div class="row"><button id="grantCosBtn" style="width:100%;">Grant Cosmetic Instance</button></div>
    </div>
  </div>

  <div class="card" style="margin-top:18px;">
    <h2>Audit Log (Recent Founder Actions)</h2>
    <table>
      <thead><tr><th>Time</th><th>Action</th><th>Target</th><th>Details</th><th>Note</th></tr></thead>
      <tbody id="auditBody"></tbody>
    </table>
  </div>
</div>

<div id="toast" class="toast"></div>
<script>
const $ = (id) => document.getElementById(id);
let catalog = { items: [], frames: [], auras: [] };

function showToast(msg, isErr = false) {
  const el = $("toast");
  el.textContent = msg;
  el.className = "toast" + (isErr ? " err" : "");
  el.style.display = "block";
  setTimeout(() => { el.style.display = "none"; }, 3600);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { "Content-Type": "application/json", "X-Admin-CSRF": "1", ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function refreshUsersAndAudit() {
  const [uData, aData] = await Promise.all([api("/api/admin/users"), api("/api/admin/audit")]);
  $("usersBody").innerHTML = uData.users.map(u =>
    '<tr class="pick" data-uid="' + u.userId + '"><td class="mono">' + u.userId + '</td><td>' + u.cardCount + '</td><td>' + u.gold.toLocaleString() + '</td><td>' + u.tickets.toLocaleString() + '</td><td>' + u.gems.toLocaleString() + '</td><td>' + u.glassStarEntities.toLocaleString() + '</td><td>' + (u.clanTag ? '['+u.clanTag+']' : '—') + '</td></tr>'
  ).join("");
  document.querySelectorAll("tr.pick").forEach(tr => {
    tr.onclick = () => { $("targetUserId").value = tr.dataset.uid; inspectSelected(); };
  });
  $("auditBody").innerHTML = aData.entries.map(e =>
    '<tr><td class="mono">' + new Date(e.createdAt).toLocaleTimeString() + '</td><td>' + e.action + '</td><td class="mono">' + e.targetUserId + '</td><td class="mono" style="font-size:11px;">' + JSON.stringify(e.details) + '</td><td>' + (e.reason || '') + '</td></tr>'
  ).join("");
  if (!$("targetUserId").value && uData.users[0]) {
    $("targetUserId").value = uData.users[0].userId;
    inspectSelected();
  }
}

async function inspectSelected() {
  const uid = $("targetUserId").value.trim();
  if (!uid) return;
  try {
    const info = await api("/api/admin/user/" + encodeURIComponent(uid));
    const inv = info.inventory;
    $("selectedStats").textContent = "Selected " + uid + " · " + info.cardCount + " Cards · " + inv.gold.toLocaleString() + " Gold · " + inv.tickets.toLocaleString() + " Tickets · " + inv.gems.toLocaleString() + " Gems · " + inv.ink_essence.toLocaleString() + " Ink · " + inv.glass_star_entity.toLocaleString() + " Glass Stars · " + inv.mystic_dye.toLocaleString() + " Mystic Dyes";
  } catch (err) { $("selectedStats").textContent = err.message; }
}

function populateCosPresets() {
  const list = $("cosType").value === "aura" ? catalog.auras : catalog.frames;
  $("cosPreset").innerHTML = list.map(x => '<option value="' + x.id + '">' + x.name + ' (' + x.id + ')</option>').join("");
}

async function searchChars(q) {
  const data = await api("/api/admin/characters?q=" + encodeURIComponent(q || ""));
  $("charSelect").innerHTML = data.characters.map(c => '<option value="' + c.id + '">' + c.name + ' — ' + c.series + '</option>').join("");
}

async function initApp() {
  const s = await api("/api/admin/session");
  if (!s.authenticated) {
    $("loginView").style.display = "block";
    $("appView").style.display = "none";
    return;
  }
  $("loginView").style.display = "none";
  $("appView").style.display = "block";
  catalog = await api("/api/admin/catalog");
  $("itemSelect").innerHTML = catalog.items.map(i => '<option value="' + i.slug + '">' + i.name + ' (' + i.slug + ')</option>').join("");
  populateCosPresets();
  await Promise.all([refreshUsersAndAudit(), searchChars("")]);
}

$("loginBtn").onclick = async () => {
  try {
    await api("/api/admin/login", { method: "POST", body: JSON.stringify({ secret: $("secretInput").value }) });
    $("secretInput").value = "";
    await initApp();
  } catch (err) { showToast(err.message, true); }
};
$("secretInput").onkeydown = (e) => { if (e.key === "Enter") $("loginBtn").click(); };
$("logoutBtn").onclick = async () => { await api("/api/admin/logout", { method: "POST" }); initApp(); };
$("refreshBtn").onclick = () => { refreshUsersAndAudit(); inspectSelected(); };
$("cosType").onchange = populateCosPresets;
$("charSearch").oninput = (e) => searchChars(e.target.value);

$("applyItemBtn").onclick = async () => {
  try {
    const res = await api("/api/admin/item", {
      method: "POST",
      body: JSON.stringify({
        targetUserId: $("targetUserId").value,
        itemSlug: $("itemSelect").value,
        mode: $("itemMode").value,
        amount: Number($("itemAmount").value),
        reason: $("reasonInput").value,
      }),
    });
    showToast(res.result.itemName + ": " + res.result.before.toLocaleString() + " -> " + res.result.after.toLocaleString());
    await refreshUsersAndAudit();
    await inspectSelected();
  } catch (err) { showToast(err.message, true); }
};

document.querySelectorAll(".quick button").forEach(btn => {
  btn.onclick = async () => {
    const [slug, amt] = btn.dataset.q.split(":");
    try {
      const res = await api("/api/admin/item", {
        method: "POST",
        body: JSON.stringify({ targetUserId: $("targetUserId").value, itemSlug: slug, mode: "add", amount: Number(amt), reason: $("reasonInput").value || "quick_grant" }),
      });
      showToast("+" + Number(amt).toLocaleString() + " " + res.result.itemName + " (now " + res.result.after.toLocaleString() + ")");
      await refreshUsersAndAudit();
      await inspectSelected();
    } catch (err) { showToast(err.message, true); }
  };
});

$("mintCardBtn").onclick = async () => {
  try {
    const res = await api("/api/admin/mint-card", {
      method: "POST",
      body: JSON.stringify({ targetUserId: $("targetUserId").value, characterQuery: $("charSelect").value, stars: Number($("charStars").value), reason: $("reasonInput").value }),
    });
    showToast("Minted " + res.result.character.name + " #" + res.result.printNumber + " [" + res.result.code + "] (" + res.result.stars + "★)");
    await refreshUsersAndAudit();
    await inspectSelected();
  } catch (err) { showToast(err.message, true); }
};

$("grantCosBtn").onclick = async () => {
  try {
    const res = await api("/api/admin/grant-cosmetic", {
      method: "POST",
      body: JSON.stringify({ targetUserId: $("targetUserId").value, type: $("cosType").value, presetQuery: $("cosPreset").value, reason: $("reasonInput").value }),
    });
    showToast("Granted " + res.result.presetName + " (" + res.result.instanceId + ")");
    await refreshUsersAndAudit();
    await inspectSelected();
  } catch (err) { showToast(err.message, true); }
};

$("resetCdBtn").onclick = async () => {
  try {
    await api("/api/admin/reset-cooldowns", {
      method: "POST",
      body: JSON.stringify({ targetUserId: $("targetUserId").value, reason: $("reasonInput").value || "founder_reset" }),
    });
    showToast("All cooldowns & Visit Energy reset!");
    await refreshUsersAndAudit();
  } catch (err) { showToast(err.message, true); }
};

initApp();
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

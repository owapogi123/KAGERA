import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { openKageraDatabase } from "../server/db";
import { createCompressedDatabaseBackup } from "../server/dbBackupService";
import { EconomyError } from "../server/economyService";
import { CHARACTERS } from "../web/data/characters";
import { AURAS, FRAMES } from "../web/data/cosmetics";
import { ITEM_CATALOG } from "../web/engine/economy";
import {
  FounderSessionManager,
  SecurityRateFirewall,
  decodeBase32,
  detectSuspiciousRequest,
  extractClientIp,
  hashIdentifier,
  normalizeStealthPath,
  parseIpAllowlist,
  verifyTotpCode,
  type ActiveFounderSession,
} from "./adminSecurity";
import {
  startCloudflareHttpsTunnel,
  type ActiveCloudflareTunnel,
} from "./cloudflareTunnel";
import {
  PRIMARY_KAGERA_GUILD_ID,
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGetGlobeTelemetry,
  adminGetTelemetryOverview,
  adminGrantCosmeticTx,
  adminInspectUser,
  adminListUsers,
  adminMintCardTx,
  adminRecordSecurityAudit,
  adminRemoveCosmeticTx,
  adminResetCooldownsTx,
  validateAdminSecret,
  verifyAdminSecretTimingSafe,
} from "./adminService";

// Zero-Port Stealth Mode:
// - Default on `admin web start` (ADMIN_TUNNEL_MODE=cloudflare): binds STRICTLY to 127.0.0.1 loopback
//   (0 open public ports!) and establishes an encrypted outbound Cloudflare HTTPS Tunnel (real 🔒 padlock!).
// - Local dev: binds strictly to 127.0.0.1:3001.
// - Direct port mode (only when ENABLE_LIVE_ADMIN_WEB=true AND ADMIN_TUNNEL_MODE=off): binds 0.0.0.0:SERVER_PORT.
const TUNNEL_MODE_RAW = (process.env.ADMIN_TUNNEL_MODE ?? "").trim().toLowerCase();
const CLOUDFLARE_TUNNEL_TOKEN = (process.env.CLOUDFLARE_TUNNEL_TOKEN ?? "").trim();
const USE_CLOUDFLARE_TUNNEL =
  TUNNEL_MODE_RAW === "cloudflare" ||
  TUNNEL_MODE_RAW === "true" ||
  (Boolean(CLOUDFLARE_TUNNEL_TOKEN) && TUNNEL_MODE_RAW !== "off");
const LIVE_CLOUD_MODE = process.env.ENABLE_LIVE_ADMIN_WEB === "true";
const DIRECT_PUBLIC_PORT = LIVE_CLOUD_MODE && !USE_CLOUDFLARE_TUNNEL;
const ADMIN_HOST = DIRECT_PUBLIC_PORT ? "0.0.0.0" : "127.0.0.1";
const rawAdminPort =
  Number(process.env.KAGERA_ADMIN_PORT) ||
  (DIRECT_PUBLIC_PORT ? Number(process.env.SERVER_PORT) : 0) ||
  3001;
const ADMIN_PORT = Math.max(1024, Math.min(65535, rawAdminPort));
const COOKIE_NAME = "__kgr_sid";
const GATE_COOKIE_NAME = "__kgr_gate";
const SESSION_MAX_MS = 4 * 60 * 60 * 1000; // 4h hard session lifetime
const SESSION_IDLE_MS = 30 * 60 * 1000; // 30m idle timeout
const GATE_TTL_MS = 60 * 60 * 1000; // 60m stealth entry gate window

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

// Optional Stealth Entry Path (makes "/" return silent empty 404 to all scanners & bots!)
let ADMIN_STEALTH_PATH: string | null = null;
try {
  ADMIN_STEALTH_PATH = normalizeStealthPath(process.env.ADMIN_STEALTH_PATH);
} catch (err) {
  console.error("\n[KAGERA Founder Admin] Invalid ADMIN_STEALTH_PATH:");
  console.error(`  ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}

// Optional RFC 6238 Authenticator App 2FA (Google Authenticator / Authy / 1Password)
const ADMIN_TOTP_SECRET = (process.env.ADMIN_TOTP_SECRET ?? "").trim();
if (ADMIN_TOTP_SECRET) {
  try {
    const decoded = decodeBase32(ADMIN_TOTP_SECRET);
    if (decoded.length < 10) throw new Error("ADMIN_TOTP_SECRET must decode to at least 80 bits.");
  } catch (err) {
    console.error("\n[KAGERA Founder Admin] Invalid ADMIN_TOTP_SECRET:");
    console.error(`  ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}

// Optional Strict IP Allowlist (comma-separated IPs; everyone else gets silent 404)
const ALLOWED_IPS = parseIpAllowlist(process.env.ADMIN_ALLOWED_IPS);

// Optional Direct TLS Certificate paths (in addition to automatic Cloudflare / Wispbyte HTTPS proxy support)
const TLS_CERT_PATH = (process.env.ADMIN_TLS_CERT_PATH ?? "").trim();
const TLS_KEY_PATH = (process.env.ADMIN_TLS_KEY_PATH ?? "").trim();
const NATIVE_HTTPS = Boolean(TLS_CERT_PATH && TLS_KEY_PATH);
const ADMIN_PUBLIC_URL = process.env.ADMIN_PUBLIC_URL?.trim().replace(/\/+$/, "") || "";

const IP_HASH_SALT = crypto.randomBytes(32);
const GATE_SIGNING_KEY = crypto.randomBytes(32);
const sessionManager = new FounderSessionManager({
  maxLifetimeMs: SESSION_MAX_MS,
  idleTimeoutMs: SESSION_IDLE_MS,
});
const firewall = new SecurityRateFirewall({ maxReqPerMinute: 140, maxAuthFailures: 5 });

type AuthedRequest = Request & { founderSession?: ActiveFounderSession; clientIp?: string; clientIpHash?: string };

let activeTunnelOrigin = "";
let activeTunnel: ActiveCloudflareTunnel | null = null;

function isHttpsRequest(req: Request): boolean {
  if (NATIVE_HTTPS || req.secure) return true;
  const xfProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim().toLowerCase();
  if (xfProto === "https") return true;
  const cfVisitor = String(req.headers["cf-visitor"] ?? "").toLowerCase();
  if (cfVisitor.includes('"https"')) return true;
  return false;
}

function signGateToken(expiresAt: number): string {
  const payload = `${expiresAt}.${crypto.randomBytes(10).toString("hex")}`;
  const sig = crypto.createHmac("sha256", GATE_SIGNING_KEY).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

function verifyGateToken(rawCookie: string | undefined): boolean {
  if (!rawCookie) return false;
  const match = new RegExp(`(?:^|;\\s*)${GATE_COOKIE_NAME}=([^;]+)`).exec(rawCookie);
  if (!match) return false;
  let decoded = "";
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return false;
  }
  const parts = decoded.split(".");
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expectedSig = crypto.createHmac("sha256", GATE_SIGNING_KEY).update(`${expStr}.${nonce}`).digest("hex");
  return verifyAdminSecretTimingSafe(sig, expectedSig);
}

function buildCookieString(
  name: string,
  value: string,
  maxAgeSec: number,
  httpsActive: boolean,
  sameSite: "Strict" | "Lax" = "Strict"
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "HttpOnly",
    `SameSite=${sameSite}`,
    "Path=/",
    `Max-Age=${maxAgeSec}`,
  ];
  if (httpsActive) parts.push("Secure");
  return parts.join("; ");
}

function collectAllowedHosts(req: Request): Set<string> {
  const allowed = new Set<string>();
  const addHost = (raw: string | undefined) => {
    const clean = (raw ?? "").split(",")[0].trim().toLowerCase();
    if (clean) allowed.add(clean);
  };
  addHost(String(req.headers["x-forwarded-host"] ?? ""));
  addHost(String(req.headers.host ?? ""));
  for (const candidateUrl of [activeTunnelOrigin, ADMIN_PUBLIC_URL]) {
    if (!candidateUrl) continue;
    try {
      allowed.add(new URL(candidateUrl).host.toLowerCase());
    } catch {
      // ignore malformed URL
    }
  }
  return allowed;
}

function isSameOriginMutation(req: Request): boolean {
  const secFetchSite = String(req.headers["sec-fetch-site"] ?? "").toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }
  const allowedHosts = collectAllowedHosts(req);
  if (allowedHosts.size === 0) return false;
  const origin = String(req.headers.origin ?? "").trim();
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (!allowedHosts.has(parsed.host.toLowerCase())) return false;
    } catch {
      return false;
    }
  }
  const referer = String(req.headers.referer ?? "").trim();
  if (!origin && referer) {
    try {
      const parsed = new URL(referer);
      if (!allowedHosts.has(parsed.host.toLowerCase())) return false;
    } catch {
      return false;
    }
  }
  return true;
}

const db = openKageraDatabase(process.env.KAGERA_DB_PATH);
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.disable("etag");
app.use(express.json({ limit: "24kb", strict: true }));

// ---- Layer 1: Silent IP Allowlist, Auto-Ban Firewall, Exploit/SQLi/XSS/Scanner Trap ----
app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
  const clientIp = extractClientIp(
    req.socket.remoteAddress,
    req.headers["x-forwarded-for"],
    true,
    req.headers["cf-connecting-ip"]
  );
  const ipHash = hashIdentifier(clientIp, IP_HASH_SALT);
  req.clientIp = clientIp;
  req.clientIpHash = ipHash;

  // Fail-closed IP allowlist (silent 404 for unauthorized IPs)
  if (ALLOWED_IPS.size > 0 && !ALLOWED_IPS.has(clientIp)) {
    res.status(404).end();
    return;
  }

  // Silent drop for banned attackers & automated scanners
  if (firewall.isBanned(clientIp).banned) {
    res.status(404).end();
    return;
  }

  // Per-IP sliding rate limit
  const rate = firewall.consumeRequest(clientIp);
  if (!rate.allowed) {
    adminRecordSecurityAudit(db, {
      actor: "firewall",
      action: "security_rate_ban",
      details: { ipHash, path: req.path.slice(0, 64), retryAfterSec: rate.retryAfterSec },
    });
    res.status(404).end();
    return;
  }

  // Block recon scanners (/.env, /wp-admin, /.git), SQLi, XSS, traversal & prototype pollution silently
  const inspectBody = req.path === "/api/admin/login" ? undefined : req.body;
  const check = detectSuspiciousRequest(req.path, req.originalUrl, inspectBody);
  if (check.blocked) {
    const strike = firewall.recordProbeStrike(clientIp);
    adminRecordSecurityAudit(db, {
      actor: "firewall",
      action: "security_blocked_probe",
      details: { ipHash, reason: check.reason, path: req.path.slice(0, 64), banSeconds: strike.banSeconds },
    });
    res.status(404).end();
    return;
  }

  next();
});

// ---- Layer 2: Stealth Entry Gate (When ADMIN_STEALTH_PATH is configured, "/" returns silent 404!) ----
app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
  if (!ADMIN_STEALTH_PATH) {
    next();
    return;
  }
  const httpsActive = isHttpsRequest(req);
  if (req.method === "GET" && req.path === ADMIN_STEALTH_PATH) {
    const gateToken = signGateToken(Date.now() + GATE_TTL_MS);
    res.setHeader("Set-Cookie", buildCookieString(GATE_COOKIE_NAME, gateToken, Math.floor(GATE_TTL_MS / 1000), httpsActive, "Lax"));
    res.redirect(302, "/");
    return;
  }
  // OAuth callbacks verify their own single-use 144-bit cryptographic state token
  if (req.path === "/api/admin/auth/google/callback" || req.path === "/api/admin/auth/github/callback") {
    next();
    return;
  }
  const hasSession = Boolean(sessionManager.verify(req.headers.cookie, COOKIE_NAME, req.headers["user-agent"]));
  const hasGate = verifyGateToken(req.headers.cookie);
  if (!hasSession && !hasGate) {
    // Completely empty 404 — zero headers or HTML identifying KAGERA
    res.status(404).end();
    return;
  }
  next();
});

// ---- Layer 3: Strict Per-Request Nonce CSP, HSTS & Browser Isolation Headers ----
app.use((req: Request, res: Response, next: NextFunction) => {
  const cspNonce = crypto.randomBytes(16).toString("base64");
  res.locals.cspNonce = cspNonce;

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (isHttpsRequest(req)) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (!req.path.startsWith("/assets/")) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
  }
  res.setHeader(
    "Content-Security-Policy",
    `default-src 'none'; script-src 'nonce-${cspNonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.discordapp.com https://media.discordapp.net; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`
  );
  next();
});

// Serve bundled NASA Blue Marble satellite Earth textures locally (0 external CDN dependencies!)
const ADMIN_ASSETS_DIR = path.resolve(process.cwd(), "public", "admin");
app.use("/assets", express.static(ADMIN_ASSETS_DIR, { maxAge: "7d", dotfiles: "deny", index: false }));

function requireFounderAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = sessionManager.verify(req.headers.cookie, COOKIE_NAME, req.headers["user-agent"]);
  if (!session) {
    res.status(401).json({ error: "Founder session required. Please sign in." });
    return;
  }
  if (req.method !== "GET") {
    if (req.headers["x-admin-csrf"] !== "1" || !isSameOriginMutation(req)) {
      adminRecordSecurityAudit(db, {
        actor: session.actor,
        action: "security_csrf_blocked",
        details: { ipHash: req.clientIpHash, path: req.path },
      });
      res.status(403).json({ error: "Cross-origin or missing CSRF header rejected." });
      return;
    }
  }
  req.founderSession = session;
  next();
}

// ---- OAuth 2.0 (Google / Gmail & GitHub) Fail-Closed Founder Allowlist ----
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID?.trim() || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET?.trim() || "";
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID?.trim() || "";
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET?.trim() || "";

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
  if (activeTunnelOrigin) return activeTunnelOrigin;
  if (ADMIN_PUBLIC_URL) return ADMIN_PUBLIC_URL;
  const proto = isHttpsRequest(req) ? "https" : "http";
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

function issueFounderSessionCookie(
  req: AuthedRequest,
  res: Response,
  actor: string,
  sameSite: "Strict" | "Lax" = "Strict"
): ActiveFounderSession {
  const { token, session } = sessionManager.issue(actor, req.headers["user-agent"], req.clientIpHash ?? "unknown");
  const httpsActive = isHttpsRequest(req);
  res.setHeader(
    "Set-Cookie",
    buildCookieString(COOKIE_NAME, token, Math.floor(SESSION_MAX_MS / 1000), httpsActive, sameSite)
  );
  return session;
}

function sleepJitter(minMs: number, maxMs: number): Promise<void> {
  const ms = minMs + crypto.randomInt(0, Math.max(1, maxMs - minMs));
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---- Auth Routes ----
app.get("/api/admin/session", (req: AuthedRequest, res: Response) => {
  const session = sessionManager.verify(req.headers.cookie, COOKIE_NAME, req.headers["user-agent"]);
  const baseOrigin = resolveBaseOrigin(req);
  res.json({
    authenticated: Boolean(session),
    totpRequired: Boolean(ADMIN_TOTP_SECRET),
    httpsActive: isHttpsRequest(req),
    stealthEnabled: Boolean(ADMIN_STEALTH_PATH),
    security: session
      ? {
          actor: session.actor,
          activeSessions: sessionManager.activeCount(),
          blockedIps: firewall.activeBanCount(),
        }
      : undefined,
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

app.post("/api/admin/login", async (req: AuthedRequest, res: Response) => {
  const clientIp = req.clientIp ?? "unknown";
  const ipHash = req.clientIpHash ?? "unknown";
  if (req.headers["x-admin-csrf"] !== "1" || !isSameOriginMutation(req)) {
    res.status(403).json({ error: "Invalid request origin." });
    return;
  }
  const ban = firewall.isBanned(clientIp);
  if (ban.banned) {
    res.status(429).json({ error: `Locked for ${ban.retryAfterSec}s.` });
    return;
  }

  const provided = typeof req.body?.secret === "string" ? req.body.secret.trim() : "";
  const totpCode = typeof req.body?.totpCode === "string" ? req.body.totpCode.trim() : "";
  const secretOk = verifyAdminSecretTimingSafe(provided, ADMIN_SECRET);
  const totpOk = !ADMIN_TOTP_SECRET || verifyTotpCode(ADMIN_TOTP_SECRET, totpCode);

  if (!secretOk || !totpOk) {
    await sleepJitter(180, 340);
    const fail = firewall.recordAuthFailure(clientIp);
    adminRecordSecurityAudit(db, {
      actor: "anonymous",
      action: fail.locked ? "auth_lockout" : "auth_failed",
      details: { ipHash, reason: !secretOk ? "bad_secret" : "bad_totp", retryAfterSec: fail.retryAfterSec },
    });
    if (fail.locked) {
      res.status(429).json({ error: `Too many failed attempts. Locked for ${fail.retryAfterSec}s.` });
      return;
    }
    res.status(401).json({
      error: !secretOk ? "Invalid Founder passphrase." : "Invalid 6-digit Authenticator code.",
    });
    return;
  }

  firewall.clearAuthFailures(clientIp);
  const actor = ADMIN_TOTP_SECRET ? "founder:passphrase+2fa" : "founder:passphrase";
  issueFounderSessionCookie(req, res, actor, "Strict");
  adminRecordSecurityAudit(db, {
    actor,
    action: "auth_login",
    details: { ipHash, https: isHttpsRequest(req) },
  });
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

app.get("/api/admin/auth/google/callback", async (req: AuthedRequest, res: Response) => {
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
      adminRecordSecurityAudit(db, {
        actor: "anonymous",
        action: "auth_oauth_denied",
        details: { provider: "google", ipHash: req.clientIpHash, email: email.slice(0, 64) },
      });
      res.redirect("/?auth_error=" + encodeURIComponent("Unauthorized Gmail account."));
      return;
    }
    const actor = `founder:google:${email}`;
    issueFounderSessionCookie(req, res, actor, "Lax");
    adminRecordSecurityAudit(db, {
      actor,
      action: "auth_login",
      details: { provider: "google", ipHash: req.clientIpHash, https: isHttpsRequest(req) },
    });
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

app.get("/api/admin/auth/github/callback", async (req: AuthedRequest, res: Response) => {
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
      adminRecordSecurityAudit(db, {
        actor: "anonymous",
        action: "auth_oauth_denied",
        details: { provider: "github", ipHash: req.clientIpHash, login: login.slice(0, 64) },
      });
      res.redirect("/?auth_error=" + encodeURIComponent("Unauthorized GitHub account."));
      return;
    }
    const actor = `founder:github:${login || "verified"}`;
    issueFounderSessionCookie(req, res, actor, "Lax");
    adminRecordSecurityAudit(db, {
      actor,
      action: "auth_login",
      details: { provider: "github", ipHash: req.clientIpHash, https: isHttpsRequest(req) },
    });
    res.redirect("/");
  } catch {
    res.redirect("/?auth_error=" + encodeURIComponent("GitHub sign-in failed. Please retry."));
  }
});

const LOCK_RELOGIN_GATE_TTL_MS = 15 * 60 * 1000; // 15m re-login window after Lock/Revoke All

app.post("/api/admin/logout", requireFounderAuth, (req: AuthedRequest, res: Response) => {
  const session = req.founderSession!;
  sessionManager.revoke(session.sessionId);
  adminRecordSecurityAudit(db, {
    actor: session.actor,
    action: "session_revoked",
    details: { ipHash: req.clientIpHash },
  });
  const httpsActive = isHttpsRequest(req);
  const cookies = [buildCookieString(COOKIE_NAME, "", 0, httpsActive, "Strict")];
  if (ADMIN_STEALTH_PATH) {
    // Keep a short 15m gate cookie for this already-verified browser so Lock returns cleanly to the Login screen instead of 404
    const gateToken = signGateToken(Date.now() + LOCK_RELOGIN_GATE_TTL_MS);
    cookies.push(
      buildCookieString(
        GATE_COOKIE_NAME,
        gateToken,
        Math.floor(LOCK_RELOGIN_GATE_TTL_MS / 1000),
        httpsActive,
        "Lax"
      )
    );
  }
  res.setHeader("Set-Cookie", cookies);
  res.json({ ok: true });
});

app.post("/api/admin/revoke-all", requireFounderAuth, (req: AuthedRequest, res: Response) => {
  const session = req.founderSession!;
  const revokedCount = sessionManager.revokeAll();
  adminRecordSecurityAudit(db, {
    actor: session.actor,
    action: "revoke_all_sessions",
    details: { ipHash: req.clientIpHash, revokedCount },
  });
  const httpsActive = isHttpsRequest(req);
  const cookies = [buildCookieString(COOKIE_NAME, "", 0, httpsActive, "Strict")];
  if (ADMIN_STEALTH_PATH) {
    const gateToken = signGateToken(Date.now() + LOCK_RELOGIN_GATE_TTL_MS);
    cookies.push(
      buildCookieString(
        GATE_COOKIE_NAME,
        gateToken,
        Math.floor(LOCK_RELOGIN_GATE_TTL_MS / 1000),
        httpsActive,
        "Lax"
      )
    );
  }
  res.setHeader("Set-Cookie", cookies);
  res.json({ ok: true, revokedCount });
});

// ---- Telemetry, Globe & Catalog Routes ----
app.get("/api/admin/telemetry", requireFounderAuth, (req: Request, res: Response) => {
  const guildId = typeof req.query.guildId === "string" ? req.query.guildId : undefined;
  res.json(adminGetTelemetryOverview(db, Date.now(), guildId));
});

app.get("/api/admin/globe", requireFounderAuth, (req: Request, res: Response) => {
  const q = String(req.query.q ?? "");
  const guildId = typeof req.query.guildId === "string" ? req.query.guildId : undefined;
  res.json(adminGetGlobeTelemetry(db, q, 300, guildId));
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

// ---- Mutating Founder Actions (Full Insider Accountability — Exact Session Actor Recorded!) ----
app.post("/api/admin/item", requireFounderAuth, (req: AuthedRequest, res: Response) => {
  try {
    const { targetUserId, itemSlug, mode, amount, reason } = req.body ?? {};
    const result = adminAdjustItemTx(db, {
      targetUserId: String(targetUserId ?? ""),
      itemSlug: String(itemSlug ?? ""),
      mode: mode === "set" ? "set" : mode === "remove" ? "remove" : "add",
      amount: Number(amount),
      actor: req.founderSession?.actor ?? "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Action failed." });
  }
});

app.post("/api/admin/mint-card", requireFounderAuth, (req: AuthedRequest, res: Response) => {
  try {
    const { targetUserId, characterQuery, stars, reason } = req.body ?? {};
    const result = adminMintCardTx(db, {
      targetUserId: String(targetUserId ?? ""),
      characterQuery: String(characterQuery ?? ""),
      stars: Number(stars ?? 5),
      actor: req.founderSession?.actor ?? "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Mint failed." });
  }
});

app.post("/api/admin/grant-cosmetic", requireFounderAuth, (req: AuthedRequest, res: Response) => {
  try {
    const { targetUserId, type, presetQuery, reason } = req.body ?? {};
    const result = adminGrantCosmeticTx(db, {
      targetUserId: String(targetUserId ?? ""),
      type: type === "aura" ? "aura" : "frame",
      presetQuery: String(presetQuery ?? ""),
      actor: req.founderSession?.actor ?? "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Grant failed." });
  }
});

app.post("/api/admin/remove-cosmetic", requireFounderAuth, (req: AuthedRequest, res: Response) => {
  try {
    const { targetUserId, type, presetQuery, reason } = req.body ?? {};
    const result = adminRemoveCosmeticTx(db, {
      targetUserId: String(targetUserId ?? ""),
      type: type === "aura" ? "aura" : "frame",
      instanceOrPreset: String(presetQuery ?? ""),
      actor: req.founderSession?.actor ?? "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Remove failed." });
  }
});

app.post("/api/admin/reset-cooldowns", requireFounderAuth, (req: AuthedRequest, res: Response) => {
  try {
    const { targetUserId, reason } = req.body ?? {};
    const result = adminResetCooldownsTx(db, {
      targetUserId: String(targetUserId ?? ""),
      actor: req.founderSession?.actor ?? "founder_web",
      reason: typeof reason === "string" ? reason : null,
    });
    res.json({ ok: true, result });
  } catch (err) {
    const status = err instanceof EconomyError ? err.statusCode : 400;
    res.status(status).json({ error: err instanceof Error ? err.message : "Reset failed." });
  }
});

app.post("/api/admin/backup", requireFounderAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const backup = await createCompressedDatabaseBackup(db);
    adminRecordSecurityAudit(db, {
      actor: req.founderSession?.actor ?? "founder_web",
      action: "db_backup",
      details: { filename: backup.filename, compressedBytes: backup.compressedBytes, ipHash: req.clientIpHash },
    });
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

// ---- KAGERA Monochrome Liquid-Glass Hardware Console + WebGL Photorealistic 3D Earth ----
const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>KAGERA · Founder Command</title>
<style>
  :root {
    --void: #050507;
    --glass: rgba(18, 18, 20, 0.72);
    --glass-hi: rgba(255, 255, 255, 0.065);
    --line: rgba(255, 255, 255, 0.11);
    --line-soft: rgba(255, 255, 255, 0.07);
    --line-hi: rgba(255, 255, 255, 0.22);
    --text: #f5f5f7;
    --muted: rgba(255, 255, 255, 0.46);
    --dim: rgba(255, 255, 255, 0.28);
    --gold: #e8bc54;
    --danger: #e56b73;
    --mono: 'JetBrains Mono', 'Cascadia Mono', 'SF Mono', Consolas, monospace;
    --sans: 'Inter', -apple-system, 'SF Pro Display', 'Segoe UI', system-ui, sans-serif;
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
    -moz-osx-font-smoothing: grayscale;
  }
  .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }

  /* Full-Bleed Deep Space + WebGL Photorealistic 3D Earth Stage */
  .earth-viewport {
    position: fixed;
    inset: 0;
    z-index: 0;
    background: radial-gradient(ellipse 72% 72% at 50% 52%, #151a22 0%, #090b0f 56%, #040406 100%);
    transition: opacity 0.5s var(--ease), filter 0.5s var(--ease);
  }
  .earth-viewport.dimmed {
    opacity: 0.24;
    filter: saturate(0.45) blur(10px);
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
     ACHROMATIC LIQUID-GLASS HARDWARE TILES (Zero Colored Glows · Zero AI Slop)
     ========================================================================= */
  .bento {
    position: relative;
    border-radius: 26px;
    background:
      linear-gradient(168deg, rgba(255, 255, 255, 0.068) 0%, rgba(255, 255, 255, 0.016) 28%, rgba(15, 15, 17, 0.72) 66%, rgba(11, 11, 13, 0.80) 100%);
    border: 1px solid var(--line);
    backdrop-filter: blur(28px) saturate(145%);
    -webkit-backdrop-filter: blur(28px) saturate(145%);
    overflow: hidden;
    box-shadow:
      0 22px 48px rgba(0, 0, 0, 0.46),
      inset 0 1px 0 rgba(255, 255, 255, 0.17),
      inset 0 -1px 0 rgba(255, 255, 255, 0.04);
    transition: transform 0.34s var(--ease), border-color 0.26s var(--ease), box-shadow 0.34s var(--ease);
  }
  .bento::before {
    content: "";
    position: absolute;
    inset: 0 0 auto 0;
    height: 46%;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.045) 0%, transparent 100%);
    pointer-events: none;
  }
  .bento:hover {
    border-color: rgba(255, 255, 255, 0.18);
  }
  .bento.interactive { cursor: pointer; }
  .bento.interactive:hover {
    transform: translateY(-2px);
    box-shadow:
      0 28px 56px rgba(0, 0, 0, 0.54),
      inset 0 1px 0 rgba(255, 255, 255, 0.23),
      inset 0 -1px 0 rgba(255, 255, 255, 0.05);
  }
  .bento.allow-overflow { overflow: visible; }
  .bento.allow-overflow::before { border-radius: 26px 26px 0 0; }

  .bento-pad { padding: 18px 20px; }
  .bento-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }
  .bento-title {
    font-size: 18px;
    font-weight: 400;
    letter-spacing: -0.025em;
    color: var(--text);
    line-height: 1.15;
  }
  .bento-title.lg { font-size: 21px; }
  .bento-title.sm { font-size: 16px; }
  .bento-sub {
    font-size: 12px;
    font-weight: 400;
    color: var(--muted);
    margin-top: 3px;
    line-height: 1.25;
  }

  /* Hardware Stat Row: Pure White Dot-Matrix + Vertical Micro-Badge Capsule */
  .hw-stat-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 12px 0 10px;
    min-height: 36px;
  }
  .hw-stat-right {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
  }
  .hw-badge {
    width: 30px;
    padding: 6px 0;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.055);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    flex-shrink: 0;
    color: rgba(255, 255, 255, 0.90);
  }
  .hw-badge svg { width: 12px; height: 12px; display: block; }
  .hw-badge span {
    font-size: 9px;
    font-weight: 500;
    letter-spacing: 0.01em;
    color: rgba(255, 255, 255, 0.62);
    line-height: 1;
  }

  /* Hardware Instrument Chart Slot */
  .hw-chart { width: 100%; margin-top: auto; }
  .hw-chart-sm { height: 42px; }
  .hw-chart-md { height: 50px; }
  .hw-chart-wide { height: 108px; margin-top: 8px; }

  .hw-axis {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 6px;
    font-size: 10.5px;
    font-weight: 400;
    letter-spacing: 0.01em;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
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
    background: radial-gradient(circle at 50% 48%, rgba(8, 10, 14, 0.28), rgba(4, 5, 7, 0.72) 75%);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }
  .gloss-login {
    position: relative;
    width: 100%;
    max-width: 392px;
    padding: 44px 28px 34px;
    border-radius: 34px;
    background:
      linear-gradient(155deg, rgba(255, 255, 255, 0.11) 0%, rgba(255, 255, 255, 0.025) 28%, rgba(14, 14, 16, 0.72) 64%, rgba(9, 9, 11, 0.84) 100%);
    border: 1px solid rgba(255, 255, 255, 0.17);
    backdrop-filter: blur(40px) saturate(145%);
    -webkit-backdrop-filter: blur(40px) saturate(145%);
    box-shadow:
      0 34px 80px rgba(0, 0, 0, 0.72),
      inset 0 1px 0 rgba(255, 255, 255, 0.28),
      inset 0 -1px 0 rgba(255, 255, 255, 0.07);
    overflow: hidden;
    animation: fadeUp 0.55s var(--ease) both;
  }
  .gloss-login::before {
    content: "";
    position: absolute;
    inset: -30% -20% auto -20%;
    height: 62%;
    background: radial-gradient(ellipse at 50% 0%, rgba(255, 255, 255, 0.14), transparent 68%);
    pointer-events: none;
  }
  .gloss-title {
    margin: 0;
    text-align: center;
    font-size: 27px;
    font-weight: 600;
    letter-spacing: -0.03em;
    color: #ffffff;
  }
  .gloss-sub {
    text-align: center;
    font-size: 13px;
    color: var(--muted);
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
    border-color: rgba(255, 255, 255, 0.36);
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.16);
  }
  .gloss-input-col { flex: 1; min-width: 0; }
  .gloss-input-lbl {
    display: block;
    font-size: 10px;
    font-weight: 500;
    color: rgba(255, 255, 255, 0.48);
    margin: 0 0 2px;
    letter-spacing: 0.01em;
    text-transform: none;
    font-family: var(--sans);
  }
  .gloss-input-pill input {
    width: 100%;
    height: 22px;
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
  .gloss-err-msg {
    display: none;
    margin: 10px 6px 0;
    padding: 9px 13px;
    border-radius: 14px;
    background: rgba(229, 107, 115, 0.14);
    border: 1px solid rgba(229, 107, 115, 0.36);
    color: #f6b3b8;
    font-size: 12px;
    text-align: center;
  }
  .gloss-go-btn {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    border: none;
    background: #ffffff;
    color: #09090b;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    box-shadow: 0 6px 18px rgba(255, 255, 255, 0.18);
    transition: transform 0.22s var(--ease), opacity 0.22s var(--ease);
  }
  .gloss-go-btn:hover { transform: scale(1.06); }
  .gloss-go-btn:active { transform: scale(0.96); }
  .gloss-or {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 20px 6px;
    font-size: 10.5px;
    font-weight: 500;
    letter-spacing: 0.12em;
    color: rgba(255, 255, 255, 0.36);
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
    color: rgba(245, 245, 247, 0.92);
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
    color: rgba(245, 245, 247, 0.80);
    transition: background 0.22s var(--ease), transform 0.22s var(--ease);
  }
  .gloss-oauth-btn:hover .gloss-arrow-orb { background: rgba(255, 255, 255, 0.16); transform: translateX(2px); }
  .gloss-oauth-hint {
    display: none;
    margin-top: 10px;
    padding: 12px 14px;
    border-radius: 16px;
    background: rgba(16, 16, 18, 0.90);
    border: 1px solid rgba(255, 255, 255, 0.18);
    font-family: var(--mono);
    font-size: 10.5px;
    line-height: 1.55;
    color: rgba(245, 245, 247, 0.85);
    word-break: break-all;
  }
  .gloss-footer {
    text-align: center;
    margin-top: 20px;
    font-size: 11.5px;
    color: rgba(255, 255, 255, 0.42);
  }
  .gloss-footer b { color: rgba(255, 255, 255, 0.84); font-weight: 500; }

  /* Custom Monochrome Liquid-Glass Dropdowns (Replaces ALL Native OS Select Popups!) */
  .kselect-native-hidden {
    position: absolute !important;
    width: 1px !important;
    height: 1px !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
  .kselect { position: relative; width: 100%; }
  .kselect.pill-scope { width: auto; min-width: 146px; max-width: 210px; }
  .kselect-trigger {
    width: 100%;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 14px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid var(--line);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
    color: var(--text);
    font-family: var(--sans);
    font-size: 13px;
    font-weight: 400;
    cursor: pointer;
    text-align: left;
    transition: border-color 0.22s var(--ease), background 0.22s var(--ease);
  }
  .kselect-trigger:hover {
    background: rgba(255, 255, 255, 0.085);
    border-color: rgba(255, 255, 255, 0.20);
  }
  .kselect.open .kselect-trigger {
    background: rgba(255, 255, 255, 0.095);
    border-color: rgba(255, 255, 255, 0.30);
  }
  .kselect.pill-scope .kselect-trigger {
    height: 34px;
    padding: 0 11px 0 12px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.055);
    border: 1px solid rgba(255, 255, 255, 0.10);
    color: var(--text);
    font-family: var(--sans);
    font-size: 12.5px;
    font-weight: 500;
  }
  .kselect-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kselect-chev {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
    opacity: 0.60;
    transition: transform 0.26s var(--ease), opacity 0.2s var(--ease);
  }
  .kselect.open .kselect-chev { transform: rotate(180deg); opacity: 1; }
  .kselect-menu {
    position: absolute;
    top: calc(100% + 7px);
    left: 0;
    min-width: 100%;
    max-width: 340px;
    max-height: 256px;
    overflow-y: auto;
    padding: 6px;
    border-radius: 16px;
    background: rgba(16, 16, 18, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.15);
    backdrop-filter: blur(32px) saturate(145%);
    -webkit-backdrop-filter: blur(32px) saturate(145%);
    box-shadow: 0 24px 54px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    z-index: 140;
    opacity: 0;
    transform: translateY(-6px) scale(0.975);
    pointer-events: none;
    transition: opacity 0.2s var(--ease), transform 0.24s var(--ease);
  }
  .kselect.open .kselect-menu {
    opacity: 1;
    transform: translateY(0) scale(1);
    pointer-events: auto;
  }
  .kselect-menu::-webkit-scrollbar { width: 5px; }
  .kselect-menu::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.18); border-radius: 999px; }
  .kselect-opt {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 11px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: rgba(255, 255, 255, 0.72);
    font-family: var(--sans);
    font-size: 12.5px;
    font-weight: 400;
    cursor: pointer;
    text-align: left;
    transition: background 0.16s var(--ease), color 0.16s var(--ease);
  }
  .kselect-opt:hover { background: rgba(255, 255, 255, 0.08); color: #ffffff; }
  .kselect-opt.active {
    background: rgba(255, 255, 255, 0.12);
    color: #ffffff;
    font-weight: 500;
  }
  .kselect-check { font-size: 11px; color: #ffffff; flex-shrink: 0; }

  /* Subtle live frontier breath (opacity-only, safe inside backdrop-filter SVG) */
  @keyframes hwBreath {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.45; }
  }
  .hw-live-breath {
    animation: hwBreath 2.2s ease-in-out infinite;
  }

  /* Main App Shell */
  .hud-shell {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: flex;
    flex-direction: column;
    pointer-events: none;
    padding: 14px 20px 14px;
    gap: 14px;
  }
  .hud-shell > * { pointer-events: auto; }

  /* =========================================================================
     UNIFIED ARCHITECTURAL LIQUID-GLASS NAVBAR (1fr auto 1fr · Exact 34px Grid)
     ========================================================================= */
  .top-header {
    height: 54px;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 14px;
    padding: 0 10px 0 16px;
    border-radius: 18px;
    background:
      linear-gradient(180deg, rgba(255, 255, 255, 0.068) 0%, rgba(16, 16, 18, 0.74) 100%);
    border: 1px solid var(--line);
    backdrop-filter: blur(28px) saturate(145%);
    -webkit-backdrop-filter: blur(28px) saturate(145%);
    box-shadow:
      0 14px 36px rgba(0, 0, 0, 0.42),
      inset 0 1px 0 rgba(255, 255, 255, 0.16);
    flex-shrink: 0;
    position: relative;
    z-index: 40;
  }
  .nav-left {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .brand-wordmark {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    white-space: nowrap;
  }
  .brand-dots {
    width: 16px;
    height: 16px;
    display: block;
    flex-shrink: 0;
  }
  .brand-name {
    font-size: 13.5px;
    font-weight: 500;
    letter-spacing: 0.16em;
    color: var(--text);
  }
  .status-pip {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #ffffff;
    opacity: 0.92;
    transition: opacity 0.3s ease;
  }
  .status-pip.off { opacity: 0.24; }
  .nav-rule {
    width: 1px;
    height: 18px;
    background: rgba(255, 255, 255, 0.10);
    flex-shrink: 0;
  }

  /* Monochrome Segmented Navigation Track (Exact 34px Height) */
  .nav-pills {
    position: relative;
    display: inline-flex;
    align-items: center;
    height: 34px;
    padding: 3px;
    border-radius: 11px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.075);
  }
  .nav-slider {
    position: absolute;
    top: 3px; left: 3px; bottom: 3px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.13);
    border: 1px solid rgba(255, 255, 255, 0.16);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
    pointer-events: none;
    transition: transform 0.36s var(--ease), width 0.36s var(--ease);
    z-index: 0;
  }
  .nav-btn {
    position: relative;
    z-index: 1;
    height: 28px;
    background: transparent;
    border: none;
    color: var(--muted);
    font-family: var(--sans);
    font-size: 12.5px;
    font-weight: 500;
    padding: 0 14px;
    border-radius: 8px;
    cursor: pointer;
    transition: color 0.22s var(--ease);
    white-space: nowrap;
  }
  .nav-btn:hover { color: rgba(255, 255, 255, 0.86); }
  .nav-btn.active { color: #ffffff; }

  /* Right Telemetry Readout + Aligned Lock Button (Exact 34px Height) */
  .nav-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    white-space: nowrap;
  }
  .tele-group {
    display: inline-flex;
    align-items: center;
    gap: 11px;
    height: 34px;
    padding: 0 2px;
  }
  .tele-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
    font-family: var(--mono);
    font-size: 11.5px;
    white-space: nowrap;
  }
  .tele-chip .k { font-size: 9.5px; color: var(--muted); letter-spacing: 0.08em; }
  .tele-chip .v { font-weight: 500; color: var(--text); }
  .tele-sep { width: 1px; height: 11px; background: rgba(255, 255, 255, 0.10); }
  .nav-lock-btn {
    height: 34px;
    padding: 0 14px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.055);
    border: 1px solid rgba(255, 255, 255, 0.10);
    color: rgba(255, 255, 255, 0.86);
    font-family: var(--sans);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.2s var(--ease), border-color 0.2s var(--ease), color 0.2s var(--ease);
  }
  .nav-lock-btn:hover {
    background: rgba(255, 255, 255, 0.12);
    border-color: rgba(255, 255, 255, 0.22);
    color: #ffffff;
  }

  /* Stage Views */
  .stage-main { flex: 1; min-height: 0; position: relative; pointer-events: none; }
  .tab-view { position: absolute; inset: 0; display: none; pointer-events: none; }
  .tab-view.active { display: flex; animation: viewFade 0.42s var(--ease) both; }
  .tab-view.active .stagger { animation: fadeUp 0.46s var(--ease) both; }
  .tab-view.active .stagger:nth-child(2) { animation-delay: 45ms; }
  .tab-view.active .stagger:nth-child(3) { animation-delay: 90ms; }
  .tab-view.active .stagger:nth-child(4) { animation-delay: 135ms; }
  .tab-view.active .stagger:nth-child(5) { animation-delay: 180ms; }
  .tab-view.active .stagger:nth-child(6) { animation-delay: 225ms; }

  /* TAB 1: COMMAND SCREEN (Monochrome Liquid-Glass Rails + Giant Center WebGL 3D Earth) */
  .command-layout {
    width: 100%;
    height: 100%;
    display: grid;
    grid-template-columns: 344px 1fr 358px;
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
    padding: 0 0 2px;
  }
  .globe-pill {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    padding: 0 6px 0 14px;
    border-radius: 999px;
    background: rgba(16, 16, 18, 0.72);
    border: 1px solid var(--line);
    backdrop-filter: blur(24px) saturate(140%);
    -webkit-backdrop-filter: blur(24px) saturate(140%);
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--muted);
  }
  .globe-pill b { color: var(--text); font-weight: 600; }

  /* Bottom Floating Selected Member Liquid-Glass Spotlight */
  .member-spotlight {
    pointer-events: auto;
    width: 100%;
    max-width: 536px;
    padding: 13px 16px;
    border-radius: 22px;
    display: grid;
    grid-template-columns: 46px 1fr auto;
    align-items: center;
    gap: 14px;
  }
  .spot-av {
    width: 46px; height: 46px; border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.24);
    background: #141417;
    overflow: hidden; display: grid; place-items: center;
    font-family: var(--mono); font-weight: 600; color: var(--text); font-size: 14px;
  }
  .spot-av img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .spot-name { font-size: 14.5px; font-weight: 500; display: flex; align-items: center; gap: 8px; }
  .spot-id {
    font-family: var(--mono); font-size: 10px; color: rgba(255, 255, 255, 0.76);
    background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.14);
    padding: 2px 8px; border-radius: 999px; cursor: pointer;
  }
  .spot-meta { font-family: var(--mono); font-size: 10.5px; color: var(--muted); margin-top: 4px; display: flex; flex-wrap: wrap; gap: 10px; }
  .spot-meta span b { color: var(--text); font-weight: 500; }

  /* Monochrome Horizontal Rarity Bars */
  .hbar-row { display: grid; grid-template-columns: 52px 1fr 34px; align-items: center; gap: 9px; margin-bottom: 7px; }
  .hbar-lbl { font-family: var(--mono); font-size: 10.5px; color: var(--muted); }
  .hbar-track { height: 5px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .hbar-fill { height: 100%; border-radius: 999px; background: #ffffff; transition: width 0.65s var(--ease); }
  .hbar-val { font-family: var(--mono); font-size: 10.5px; text-align: right; color: var(--text); }

  /* Sub-Tab Bento Workspaces (Players / Controls / Server & Audit) */
  .subtab-scroll {
    width: 100%;
    height: 100%;
    overflow-y: auto;
    pointer-events: auto;
    padding: 2px 2px 20px;
  }
  .subtab-scroll::-webkit-scrollbar, .rail-grow-body::-webkit-scrollbar { width: 5px; }
  .subtab-scroll::-webkit-scrollbar-thumb, .rail-grow-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.16); border-radius: 999px; }
  .bento-container { max-width: 1120px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }

  /* Reference 2-Up / Wide / 2-Up Hardware Matrix Grid */
  .hw-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .hw-grid-players { display: grid; grid-template-columns: 1fr 1fr 1.65fr; gap: 16px; }
  .bento-tile-tall {
    min-height: 204px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .bento-tile-wide {
    min-height: 214px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .ctrl-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }

  /* Clean Monochrome Tables inside Liquid-Glass Cards */
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  thead th {
    position: sticky; top: 0;
    background: rgba(15, 15, 17, 0.94);
    color: var(--muted);
    font-family: var(--mono);
    font-size: 9.5px;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    padding: 9px 12px;
    text-align: left;
    border-bottom: 1px solid var(--line-soft);
  }
  tbody td { padding: 9px 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.045); }
  tbody tr.pick { cursor: pointer; transition: background 0.18s var(--ease); }
  tbody tr.pick:hover, tbody tr.pick.selected { background: rgba(255, 255, 255, 0.065); }
  .mini-av {
    width: 24px; height: 24px; border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.20);
    background: #17171a; overflow: hidden; display: inline-grid; place-items: center;
    font-family: var(--mono); font-size: 9px; color: var(--text); font-weight: 600; flex-shrink: 0;
  }
  .mini-av img { width: 100%; height: 100%; object-fit: cover; display: block; }

  /* Tactile Monochrome Inputs & Buttons */
  label { display: block; font-family: var(--mono); font-size: 10px; letter-spacing: 0.09em; text-transform: uppercase; color: var(--muted); margin: 12px 0 6px; }
  input, select {
    width: 100%;
    height: 40px;
    background: rgba(255, 255, 255, 0.045);
    color: var(--text);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 0 14px;
    font-size: 13px;
    font-family: var(--sans);
    outline: none;
    transition: border-color 0.22s var(--ease), background 0.22s var(--ease);
  }
  input:focus, select:focus {
    background: rgba(255, 255, 255, 0.075);
    border-color: rgba(255, 255, 255, 0.34);
  }
  .btn {
    height: 36px;
    background: #ffffff;
    color: #09090b;
    border: 1px solid rgba(255, 255, 255, 0.9);
    border-radius: 10px;
    padding: 0 16px;
    font-family: var(--sans);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: transform 0.2s var(--ease), background 0.2s var(--ease), opacity 0.2s var(--ease);
  }
  .btn:hover { opacity: 0.9; transform: translateY(-1px); }
  .btn.sec {
    background: rgba(255, 255, 255, 0.06);
    color: rgba(255, 255, 255, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.12);
  }
  .btn.sec:hover { background: rgba(255, 255, 255, 0.12); border-color: rgba(255, 255, 255, 0.24); opacity: 1; }
  .btn.danger {
    background: rgba(229, 107, 115, 0.12);
    color: #f4a4aa;
    border: 1px solid rgba(229, 107, 115, 0.32);
  }
  .btn.danger:hover { background: rgba(229, 107, 115, 0.20); opacity: 1; }
  .btn.sm { height: 28px; padding: 0 11px; font-size: 11px; border-radius: 8px; }
  .btn.pill { border-radius: 999px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 12px; }

  .globe-tip {
    position: fixed;
    pointer-events: none;
    z-index: 50;
    background: rgba(15, 15, 17, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.20);
    backdrop-filter: blur(20px);
    border-radius: 14px;
    padding: 10px 13px;
    font-family: var(--mono);
    font-size: 11px;
    display: none;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72);
    min-width: 205px;
  }
  .toast {
    position: fixed; bottom: 20px; right: 20px; z-index: 90;
    background: rgba(16, 16, 18, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.22);
    backdrop-filter: blur(24px);
    color: var(--text);
    padding: 11px 18px; border-radius: 14px; font-family: var(--mono); font-size: 11.5px;
    display: none; max-width: 440px; box-shadow: 0 16px 36px rgba(0,0,0,0.72);
    animation: fadeUp 0.28s var(--ease) both;
  }
  .toast.err { border-color: rgba(229, 107, 115, 0.55); color: #f6b3b8; }

  @keyframes viewFade {
    from { opacity: 0; transform: translateY(8px) scale(0.994); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @media (max-width: 1180px) {
    html, body { overflow: auto; }
    .hud-shell { position: relative; min-height: 100vh; }
    .top-header { height: auto; padding: 10px 14px; grid-template-columns: 1fr; justify-items: start; }
    .nav-right { width: 100%; justify-content: space-between; }
    .command-layout, .hw-grid-2, .hw-grid-players, .ctrl-grid { grid-template-columns: 1fr; height: auto; }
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
    <div style="display:flex;align-items:center;justify-content:center;gap:9px;margin-bottom:22px;">
      <svg class="brand-dots" viewBox="0 0 18 18" fill="#ffffff" aria-hidden="true">
        <circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6" opacity="0.35"/><circle cx="15" cy="3" r="1.6"/>
        <circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="15" cy="9" r="1.6" opacity="0.35"/>
        <circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6" opacity="0.35"/><circle cx="15" cy="15" r="1.6"/>
      </svg>
      <span class="mono" style="font-size:10.5px;letter-spacing:0.18em;color:rgba(255,255,255,0.72);">KAGERA · ${USE_CLOUDFLARE_TUNNEL ? "ENCRYPTED" : LIVE_CLOUD_MODE ? "LIVE" : "LOCAL"}</span>
    </div>
    <h1 class="gloss-title">Welcome back</h1>
    <div class="gloss-sub">Sign in to Founder Command</div>

    <div class="gloss-input-pill">
      <div class="gloss-input-col">
        <label class="gloss-input-lbl" for="secretInput">Founder Passphrase</label>
        <input id="secretInput" type="password" placeholder="Enter KAGERA_ADMIN_SECRET" autocomplete="current-password" />
      </div>
      <button id="loginBtn" class="gloss-go-btn" title="Sign in">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 5 7 7-7 7"/></svg>
      </button>
    </div>

    <div id="totpPill" class="gloss-input-pill" style="display:none;margin-top:10px;padding-right:18px;">
      <div class="gloss-input-col">
        <label class="gloss-input-lbl" for="totpInput">Authenticator 2FA Code</label>
        <input id="totpInput" type="text" inputmode="numeric" maxlength="6" placeholder="6-digit TOTP code" autocomplete="one-time-code" class="mono" />
      </div>
    </div>

    <div id="loginErrMsg" class="gloss-err-msg"></div>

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
  <!-- UNIFIED MONOCHROME LIQUID-GLASS ARCHITECTURAL NAVBAR -->
  <header class="top-header">
    <div class="nav-left">
      <div class="brand-wordmark">
        <svg class="brand-dots" viewBox="0 0 18 18" fill="#ffffff" aria-hidden="true">
          <circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6" opacity="0.32"/><circle cx="15" cy="3" r="1.6"/>
          <circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="15" cy="9" r="1.6" opacity="0.32"/>
          <circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6" opacity="0.32"/><circle cx="15" cy="15" r="1.6"/>
        </svg>
        <span class="brand-name">KAGERA</span>
        <span id="onlineDot" class="status-pip" title="Live Discord Connection"></span>
      </div>
      <span class="nav-rule"></span>
      <select id="guildScopeSelect" title="Switch Discord server scope">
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

    <div class="nav-right">
      <div class="tele-group">
        <div class="tele-chip"><span id="topClock" class="v">--:--:--</span></div>
        <span class="tele-sep"></span>
        <div class="tele-chip"><span class="k">CPU</span><span id="topCpu" class="v">0.0%</span></div>
        <span class="tele-sep"></span>
        <div class="tele-chip"><span class="k">RAM</span><span id="topRam" class="v">0M</span></div>
        <span class="tele-sep"></span>
        <div class="tele-chip"><span class="k">UP</span><span id="topUptime" class="v">0m 0s</span></div>
      </div>
      <span class="nav-rule"></span>
      <button id="logoutBtn" class="nav-lock-btn">Lock</button>
    </div>
  </header>

  <main class="stage-main">
    <!-- TAB 1: COMMAND CENTER (Monochrome Liquid-Glass Hardware Rails + 3D Earth) -->
    <section id="tab-command" class="tab-view active">
      <div class="command-layout">
        <!-- LEFT FLOATING LIQUID-GLASS RAIL -->
        <div class="rail">
          <div class="rail-2col">
            <div class="bento interactive bento-pad stagger" data-nav-tab="players" style="min-height:172px;display:flex;flex-direction:column;">
              <div>
                <div class="bento-title sm">Members</div>
                <div id="cmdMemSub" class="bento-sub">tracked live</div>
              </div>
              <div class="hw-stat-row">
                <span id="dotMembers"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/></svg>
                  <span>usr</span>
                </div>
              </div>
              <div id="cmdChartMembers" class="hw-chart hw-chart-sm"></div>
            </div>

            <div class="bento interactive bento-pad stagger" data-nav-tab="controls" style="min-height:172px;display:flex;flex-direction:column;">
              <div>
                <div class="bento-title sm">Cards</div>
                <div id="cmdCardsSub" class="bento-sub">minted</div>
              </div>
              <div class="hw-stat-row">
                <span id="dotCards"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="6" width="14" height="12" rx="2"/><rect x="19" y="9" width="2" height="6" rx="1"/></svg>
                  <span>tot</span>
                </div>
              </div>
              <div id="cmdChartCards" class="hw-chart hw-chart-sm"></div>
            </div>
          </div>

          <div class="bento bento-pad stagger" style="min-height:152px;display:flex;flex-direction:column;">
            <div>
              <div class="bento-title">Vault Gold</div>
              <div class="bento-sub">economy circulation</div>
            </div>
            <div class="hw-stat-row" style="margin:10px 0 8px;">
              <span id="dotGold"></span>
              <div class="hw-badge">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 15a5 5 0 1 1 5-5 5 5 0 0 1-5 5z"/></svg>
                <span>g</span>
              </div>
            </div>
            <div id="cmdChartGold" class="hw-chart hw-chart-sm"></div>
          </div>

          <div class="bento bento-pad rail-grow stagger" style="display:flex;flex-direction:column;">
            <div style="margin-bottom:12px;">
              <div class="bento-title">Rarity Split</div>
              <div class="bento-sub">sqlite card grades</div>
            </div>
            <div id="starBarsBox"></div>
            <div id="cmdChartRarity" class="hw-chart hw-chart-sm" style="margin-top:auto;"></div>
          </div>
        </div>

        <!-- CENTER OPEN SPACE OVER PHOTOREALISTIC 3D EARTH -->
        <div class="center-stage">
          <div class="globe-pill">
            <span><b id="beaconCountText">0</b> GEO</span>
            <span>·</span>
            <span><b id="routeCountText">0</b> ROUTES</span>
            <span>·</span>
            <span id="coordReadout">--</span>
            <button id="toggleSpinBtn" class="btn sec sm pill" style="height:24px;padding:0 10px;">Pause</button>
          </div>

          <div id="memberSpotlight" class="bento member-spotlight">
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
            <button id="spotManageBtn" class="btn sm">Manage</button>
          </div>
        </div>

        <!-- RIGHT FLOATING LIQUID-GLASS RAIL -->
        <div class="rail">
          <div class="bento bento-pad stagger" style="min-height:218px;display:flex;flex-direction:column;">
            <div class="bento-top">
              <div>
                <div class="bento-title">Activity Flow</div>
                <div class="bento-sub">drops &amp; joins · 10d</div>
              </div>
              <div class="hw-stat-right">
                <span id="dotFlow"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h4l3-7 4 14 3-7h6"/></svg>
                  <span>act</span>
                </div>
              </div>
            </div>
            <div id="cmdFlowChart" class="hw-chart hw-chart-wide"></div>
          </div>

          <div class="bento rail-grow stagger" style="display:flex;flex-direction:column;">
            <div class="bento-pad" style="padding-bottom:12px;border-bottom:1px solid var(--line-soft);">
              <div class="bento-top" style="align-items:center;">
                <div>
                  <div class="bento-title sm">Live Join Feed</div>
                  <div class="bento-sub">select player to focus earth</div>
                </div>
                <button class="btn sec sm" data-nav-tab="players">All</button>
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

    <!-- TAB 2: PLAYERS & TELEMETRY DIRECTORY (Monochrome Liquid-Glass Hardware Cards!) -->
    <section id="tab-players" class="tab-view">
      <div class="subtab-scroll">
        <div class="bento-container">
          <div class="hw-grid-players">
            <div class="bento bento-pad bento-tile-tall stagger">
              <div>
                <div class="bento-title lg">Members</div>
                <div id="plMemSub" class="bento-sub">in server</div>
              </div>
              <div class="hw-stat-row">
                <span id="plDotMembers"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/></svg>
                  <span>usr</span>
                </div>
              </div>
              <div id="plChartMembers" class="hw-chart hw-chart-md"></div>
            </div>

            <div class="bento bento-pad bento-tile-tall stagger">
              <div>
                <div class="bento-title lg">Collectors</div>
                <div id="plColSub" class="bento-sub">holding cards</div>
              </div>
              <div class="hw-stat-row">
                <span id="plDotCollectors"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="6" width="14" height="12" rx="2"/><rect x="19" y="9" width="2" height="6" rx="1"/></svg>
                  <span>act</span>
                </div>
              </div>
              <div id="plChartCollectors" class="hw-chart hw-chart-md"></div>
            </div>

            <div class="bento bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div>
                  <div class="bento-title lg">Vault Economy</div>
                  <div id="plEconSub" class="bento-sub">gold &amp; tickets</div>
                </div>
                <div class="hw-stat-right">
                  <span id="plDotGold"></span>
                  <div class="hw-badge">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h4l3-7 4 14 3-7h6"/></svg>
                    <span>g</span>
                  </div>
                </div>
              </div>
              <div id="plChartFlow" class="hw-chart hw-chart-wide" style="height:102px;"></div>
            </div>
          </div>

          <div class="bento stagger">
            <div class="bento-pad" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line-soft);">
              <div>
                <div class="bento-title">Server Member Directory</div>
                <div class="bento-sub">live discord avatars · ids · locales · vault balances</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <input id="playerSearchInput" placeholder="Search name, Discord ID, or region..." style="width:260px;height:34px;font-size:12px;" />
                <button id="playerRefreshBtn" class="btn sec sm" style="height:34px;padding:0 13px;">Refresh</button>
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

    <!-- TAB 3: FOUNDER ADMIN CONTROLS (Monochrome Liquid-Glass Power Grid!) -->
    <section id="tab-controls" class="tab-view">
      <div class="subtab-scroll">
        <div class="bento-container">
          <div class="bento bento-pad stagger">
            <div class="bento-top" style="margin-bottom:12px;">
              <div>
                <div class="bento-title">Active Target Collector</div>
                <div class="bento-sub">paste any discord user id or click manage on any beacon</div>
              </div>
            </div>
            <div class="row" style="margin-top:0;">
              <input id="targetUserInput" class="mono" placeholder="Discord User ID (e.g. 1353346349680300032)" style="flex:1;min-width:260px;" />
              <button id="inspectTargetBtn" class="btn" style="height:40px;">Inspect Wallet</button>
            </div>
            <div id="targetInspectResult" class="mono" style="margin-top:12px;font-size:11.5px;color:rgba(255,255,255,0.78);"></div>
          </div>

          <div class="ctrl-grid">
            <div class="bento allow-overflow bento-pad stagger">
              <div style="margin-bottom:6px;">
                <div class="bento-title">Currency &amp; Items</div>
                <div class="bento-sub">atomic sqlite balance edit</div>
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
              <div class="row"><button id="itemSubmitBtn" class="btn" style="flex:1;">Apply Adjustment</button></div>
              <div class="row" style="margin-top:10px;">
                <button class="btn sec sm quick-grant" data-slug="gold" data-amt="10000">+10k Gold</button>
                <button class="btn sec sm quick-grant" data-slug="tickets" data-amt="50">+50 Tickets</button>
                <button class="btn sec sm quick-grant" data-slug="gems" data-amt="500">+500 Gems</button>
                <button class="btn sec sm quick-grant" data-slug="glass_star_entity" data-amt="5">+5 Glass Star</button>
                <button class="btn sec sm quick-grant" data-slug="mystic_dye" data-amt="10">+10 Mystic</button>
              </div>
            </div>

            <div class="bento allow-overflow bento-pad stagger">
              <div style="margin-bottom:6px;">
                <div class="bento-title">Mint Character Card</div>
                <div class="bento-sub">instant print # assignment</div>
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
              <div class="row" style="margin-top:18px;"><button id="mintSubmitBtn" class="btn" style="flex:1;">Mint Card to Target</button></div>
            </div>

            <div class="bento allow-overflow bento-pad stagger">
              <div style="margin-bottom:6px;">
                <div class="bento-title">Cosmetics &amp; Cooldowns</div>
                <div class="bento-sub">frames · optical glows · timers</div>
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
              <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line-soft);">
                <div class="bento-sub" style="margin-bottom:10px;">clear drop · grab · daily · work · vote · visit energy</div>
                <button id="resetCdBtn" class="btn sec" style="width:100%;">Reset Target Cooldowns</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 4: SERVER HEALTH & AUDIT (EXACT 2-UP / WIDE PULSE / 2-UP HARDWARE SHOWCASE!) -->
    <section id="tab-server" class="tab-view">
      <div class="subtab-scroll">
        <div class="bento-container">
          <!-- Row 1: Activity-Style CPU + Sleep-Style Runtime -->
          <div class="hw-grid-2">
            <div class="bento bento-pad bento-tile-tall stagger">
              <div>
                <div class="bento-title lg">Wispbyte CPU</div>
                <div id="srvCpuSub" class="bento-sub">optimal · 35% cap</div>
              </div>
              <div class="hw-stat-row">
                <span id="srvDotCpu"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/></svg>
                  <span>%</span>
                </div>
              </div>
              <div id="srvChartCpu" class="hw-chart hw-chart-md"></div>
            </div>

            <div class="bento bento-pad bento-tile-tall stagger">
              <div>
                <div class="bento-title lg">Bot Runtime</div>
                <div id="srvStatusBadge" class="bento-sub">online · wispbyte</div>
              </div>
              <div class="hw-stat-row">
                <span id="srvDotUptime"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
                  <span>live</span>
                </div>
              </div>
              <div id="srvChartUptime" class="hw-chart hw-chart-md"></div>
            </div>
          </div>

          <!-- Row 2: Wide Heart-Rate-Style Live Gateway Ping Pulse Chart -->
          <div class="bento bento-pad bento-tile-wide stagger">
            <div class="bento-top">
              <div>
                <div class="bento-title lg">Gateway Ping</div>
                <div id="srvPingSub" class="bento-sub">resting · discord ws</div>
              </div>
              <div class="hw-stat-right">
                <span id="srvDotPing"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
                  <span>ms</span>
                </div>
              </div>
            </div>
            <div id="srvChartPing" class="hw-chart hw-chart-wide"></div>
          </div>

          <!-- Row 3: Stress-Style SQLite Vault + Energy-Style Memory RSS -->
          <div class="hw-grid-2">
            <div class="bento bento-pad bento-tile-tall stagger">
              <div class="bento-top">
                <div>
                  <div class="bento-title lg">SQLite Vault</div>
                  <div id="backupStatusText" class="bento-sub">wal live snapshot</div>
                </div>
                <button id="backupNowBtn" class="btn sec sm">Backup</button>
              </div>
              <div class="hw-stat-row">
                <span id="srvDotDb"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg>
                  <span>kb</span>
                </div>
              </div>
              <div id="srvDbChart" class="hw-chart hw-chart-md"></div>
            </div>

            <div class="bento bento-pad bento-tile-tall stagger">
              <div>
                <div class="bento-title lg">Memory RSS</div>
                <div id="srvRamSub" class="bento-sub">of 512 mb</div>
              </div>
              <div class="hw-stat-row">
                <span id="srvDotRam"></span>
                <div class="hw-badge">
                  <svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="7" width="15" height="10" rx="2"/><rect x="19" y="10" width="2" height="4" rx="1"/></svg>
                  <span>mb</span>
                </div>
              </div>
              <div id="srvChartRam" class="hw-chart hw-chart-md"></div>
            </div>
          </div>

          <!-- Connected Discord Servers Transparency Card -->
          <div class="bento stagger">
            <div class="bento-pad" style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line-soft);">
              <div>
                <div class="bento-title">Connected Discord Servers</div>
                <div id="connectedGuildsSub" class="bento-sub">live servers where kagera#1768 is active</div>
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

          <!-- Full-Width Audit Trail Card -->
          <div class="bento stagger">
            <div class="bento-pad" style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line-soft);">
              <div>
                <div class="bento-title">Founder Audit Trail</div>
                <div id="auditCountSub" class="bento-sub">0 recorded events</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <button id="revokeAllBtn" class="btn danger sm" title="Terminate all active Founder sessions immediately">Revoke All</button>
                <button id="refreshSrvBtn" class="btn sec sm">Refresh</button>
              </div>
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
let globeServerHub = null;
let globeLinks = [];
let globeStats = { totalCount: 0, geoVerifiedCount: 0, localePendingCount: 0, uniqueRegionCount: 0, routeCount: 0 };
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

/* =========================================================================
   5 MONOCHROME HARDWARE INSTRUMENT CHART RENDERERS (100% SQL / Live Data!)
   Smooth requestAnimationFrame Physics — Zero Broken SVG CSS Keyframes!
   Matches Activity · Sleep Time · Heart Rate · Stress · Energy Aesthetic
   ========================================================================= */
const chartCache = new Map();
const chartRafMap = new Map();

function runChartAnim(containerId, durationMs, drawFn) {
  const prevRaf = chartRafMap.get(containerId);
  if (prevRaf) cancelAnimationFrame(prevRaf);
  const start = performance.now();
  function frame(now) {
    const t = Math.max(0, Math.min(1, (now - start) / durationMs));
    const ease = 1 - Math.pow(1 - t, 3);
    drawFn(ease);
    if (t < 1) {
      chartRafMap.set(containerId, requestAnimationFrame(frame));
    } else {
      chartRafMap.delete(containerId);
    }
  }
  drawFn(0.18);
  chartRafMap.set(containerId, requestAnimationFrame(frame));
}

function resampleSeries(values, targetLen) {
  const src = Array.isArray(values) && values.length > 0 ? values.map((v) => Number(v) || 0) : [0];
  if (src.length === targetLen) return src;
  if (src.length === 1) return Array(targetLen).fill(src[0]);
  const out = [];
  for (let i = 0; i < targetLen; i++) {
    const pos = (i / Math.max(1, targetLen - 1)) * (src.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(src.length - 1, Math.ceil(pos));
    const f = pos - lo;
    out.push(src[lo] * (1 - f) + src[hi] * f);
  }
  return out;
}

// 1. ACTIVITY STYLE: Fine vertical tick ruler + solid pure-white active blocks
function renderBlockActivityStrip(containerId, values, leftLbl, rightLbl) {
  const el = $(containerId);
  if (!el) return;
  const raw = Array.isArray(values) ? values.map((v) => Number(v) || 0) : [];
  const sig = "blk|" + raw.join(",") + "|" + leftLbl + "|" + rightLbl;
  if (chartCache.get(containerId) === sig) return;
  chartCache.set(containerId, sig);

  const slots = 16;
  const arr = resampleSeries(raw, slots);
  const maxV = Math.max(0.0001, ...arr);
  const hasSignal = arr.some((v) => v > 0);
  const W = 200, H = 22;
  const step = W / slots;

  runChartAnim(containerId, 580, (p) => {
    let svg = "";
    for (let i = 0; i < slots; i++) {
      const cx = i * step + step * 0.5;
      svg += '<line x1="' + cx.toFixed(1) + '" y1="5" x2="' + cx.toFixed(1) + '" y2="19" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>';
      const norm = hasSignal ? arr[i] / maxV : 0;
      if (norm > 0.12) {
        const localP = Math.max(0, Math.min(1, (p * 1.35) - (i / slots) * 0.35));
        const bw = Math.max(4.2, Math.min(step * 0.72, 3.6 + norm * (step * 0.48)));
        const bh = Math.max(2, (7 + norm * 11) * localP);
        const y = 19 - bh;
        const op = (0.58 + norm * 0.42).toFixed(2);
        svg += '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="1" fill="#ffffff" opacity="' + op + '"/>';
      }
    }
    if (!hasSignal) {
      const cx = (slots - 1) * step + step * 0.5;
      svg += '<rect class="hw-live-breath" x="' + (cx - 2.5).toFixed(1) + '" y="' + (19 - 5 * p).toFixed(1) + '" width="5" height="' + (5 * p).toFixed(1) + '" rx="1" fill="#ffffff" opacity="0.72"/>';
    }
    el.innerHTML =
      '<svg width="100%" height="22" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="display:block;">' + svg + '</svg>' +
      '<div class="hw-axis"><span>' + esc(leftLbl) + '</span><span>' + esc(rightLbl) + '</span></div>';
  });
}

// 2. SLEEP-TIME STYLE: Solid white stepped histogram silhouette over faint tick ruler
function renderSteppedAreaStrip(containerId, values, leftLbl, rightLbl) {
  const el = $(containerId);
  if (!el) return;
  const raw = Array.isArray(values) ? values.map((v) => Number(v) || 0) : [];
  const sig = "step|" + raw.join(",") + "|" + leftLbl + "|" + rightLbl;
  if (chartCache.get(containerId) === sig) return;
  chartCache.set(containerId, sig);

  const slots = 14;
  const arr = resampleSeries(raw, slots);
  const maxV = Math.max(0.0001, ...arr);
  const hasSignal = arr.some((v) => v > 0);
  const W = 200, H = 22;
  const step = W / slots;
  let ticks = "";
  for (let i = 0; i < slots; i++) {
    const cx = i * step + step * 0.5;
    ticks += '<line x1="' + cx.toFixed(1) + '" y1="7" x2="' + cx.toFixed(1) + '" y2="20" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>';
  }
  const innerL = 12, innerR = W - 12;
  const segW = (innerR - innerL) / slots;

  runChartAnim(containerId, 640, (p) => {
    let d = "M " + innerL + ",20";
    for (let i = 0; i < slots; i++) {
      const norm = hasSignal ? arr[i] / maxV : 0.08;
      const h = (3.5 + norm * 14.5) * p;
      const y = (20 - h).toFixed(1);
      const x0 = (innerL + i * segW).toFixed(1);
      const x1 = (innerL + (i + 1) * segW).toFixed(1);
      d += " L " + x0 + "," + y + " L " + x1 + "," + y;
    }
    d += " L " + innerR + ",20 Z";
    el.innerHTML =
      '<svg width="100%" height="22" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="display:block;">' +
        ticks +
        '<path d="' + d + '" fill="#ffffff" opacity="0.96"/>' +
      '</svg>' +
      '<div class="hw-axis"><span>' + esc(leftLbl) + '</span><span>' + esc(rightLbl) + '</span></div>';
  });
}

// 3. HEART-RATE STYLE: Left Y-axis scale + floating vertical white pill bars + dotted ruler
function renderPulseRangeChart(containerId, values, leftLbl, midLbl, rightLbl) {
  const el = $(containerId);
  if (!el) return;
  const raw = Array.isArray(values) && values.length > 0 ? values.map((v) => Number(v) || 0) : [0, 0];
  const sig = "pulse|" + raw.join(",") + "|" + leftLbl + "|" + midLbl + "|" + rightLbl;
  if (chartCache.get(containerId) === sig) return;
  chartCache.set(containerId, sig);

  const rect = el.getBoundingClientRect();
  const W = Math.max(260, Math.round(rect.width || 380));
  const H = 86;
  const padL = 32, padR = 6, padT = 8, padB = 14;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const minRaw = Math.min(...raw);
  const maxRaw = Math.max(...raw);
  const yMin = minRaw === maxRaw ? Math.max(0, Math.floor(minRaw * 0.7)) : Math.floor(minRaw * 0.9);
  const yMax = minRaw === maxRaw ? Math.max(10, Math.ceil(maxRaw * 1.3 + 4)) : Math.ceil(maxRaw * 1.12);
  const yMid = Math.round((yMin + yMax) / 2);
  const span = Math.max(1, yMax - yMin);

  const count = Math.max(24, Math.min(48, Math.floor(plotW / 9.5)));
  const sampled = resampleSeries(raw, count);
  const barStep = plotW / count;
  const barW = Math.max(2.3, Math.min(3.1, barStep * 0.36));

  const yLabels =
    '<text x="0" y="' + (padT + 4) + '" fill="rgba(255,255,255,0.44)" font-size="10" font-family="Inter,system-ui,sans-serif">' + fmtCompact(yMax) + '</text>' +
    '<text x="0" y="' + (padT + plotH * 0.52) + '" fill="rgba(255,255,255,0.44)" font-size="10" font-family="Inter,system-ui,sans-serif">' + fmtCompact(yMid) + '</text>' +
    '<text x="0" y="' + (padT + plotH) + '" fill="rgba(255,255,255,0.44)" font-size="10" font-family="Inter,system-ui,sans-serif">' + fmtCompact(yMin) + '</text>';

  let dots = "";
  const barSpecs = [];
  for (let i = 0; i < count; i++) {
    const x = padL + i * barStep + barStep * 0.5;
    const v = sampled[i];
    const prevV = sampled[Math.max(0, i - 1)];
    const nextV = sampled[Math.min(count - 1, i + 1)];
    const hiV = Math.max(v, (v + Math.max(prevV, nextV)) * 0.5);
    const loV = Math.min(v, (v + Math.min(prevV, nextV)) * 0.5);

    const yTop = padT + (1 - (hiV - yMin) / span) * plotH;
    const yBot = padT + (1 - (loV - yMin) / span) * plotH;
    const bh = Math.max(5.5, Math.min(22, (yBot - yTop) + 6.5));
    const cy = Math.max(padT + bh / 2, Math.min(padT + plotH - bh / 2, (yTop + yBot) / 2));
    barSpecs.push({ x, cy, bh, isLast: i === count - 1, op: i === count - 1 ? 1 : 0.72 + 0.26 * (i / count) });
    dots += '<circle cx="' + x.toFixed(1) + '" cy="' + (H - 4) + '" r="0.9" fill="rgba(255,255,255,0.22)"/>';
  }

  runChartAnim(containerId, 680, (p) => {
    let bars = "";
    for (let i = 0; i < barSpecs.length; i++) {
      const b = barSpecs[i];
      const localP = Math.max(0.08, Math.min(1, p * 1.4 - (i / barSpecs.length) * 0.4));
      const curH = b.bh * localP;
      const curY = padT + plotH - (padT + plotH - b.cy) * localP - curH / 2;
      bars += '<rect' + (b.isLast ? ' class="hw-live-breath"' : '') + ' x="' + (b.x - barW / 2).toFixed(1) + '" y="' + curY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + curH.toFixed(1) + '" rx="' + (barW / 2).toFixed(1) + '" fill="#ffffff" opacity="' + (b.op * localP).toFixed(2) + '"/>';
    }
    el.innerHTML =
      '<svg width="100%" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" style="display:block;">' +
        yLabels + dots + bars +
      '</svg>' +
      '<div class="hw-axis" style="padding-left:32px;"><span>' + esc(leftLbl) + '</span><span>' + esc(midLbl) + '</span><span>' + esc(rightLbl) + '</span></div>';
  });
}

// 4. STRESS STYLE: Vertical tick ruler + variable-diameter pure white circles
function renderDotPulseStrip(containerId, values, leftLbl, rightLbl) {
  const el = $(containerId);
  if (!el) return;
  const raw = Array.isArray(values) && values.length > 0 ? values.map((v) => Number(v) || 0) : [0];
  const sig = "dots|" + raw.join(",") + "|" + leftLbl + "|" + rightLbl;
  if (chartCache.get(containerId) === sig) return;
  chartCache.set(containerId, sig);

  const slots = 14;
  const arr = resampleSeries(raw, slots);
  const maxV = Math.max(0.0001, ...arr);
  let peakIdx = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[peakIdx]) peakIdx = i;

  const rect = el.getBoundingClientRect();
  const W = Math.max(140, Math.round(rect.width || 180));
  const H = 22;
  const step = W / slots;

  runChartAnim(containerId, 580, (p) => {
    let svg = "";
    for (let i = 0; i < slots; i++) {
      const cx = i * step + step * 0.5;
      const norm = arr[i] / maxV;
      svg += '<line x1="' + cx.toFixed(1) + '" y1="6" x2="' + cx.toFixed(1) + '" y2="16" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>';
      if (norm > 0.06) {
        const localP = Math.max(0.12, Math.min(1, p * 1.38 - (i / slots) * 0.38));
        const r = (1.5 + norm * 3.1) * localP;
        const isPeak = i === peakIdx;
        svg += '<circle' + (isPeak ? ' class="hw-live-breath"' : '') + ' cx="' + cx.toFixed(1) + '" cy="11" r="' + r.toFixed(2) + '" fill="#ffffff" opacity="' + (0.62 + norm * 0.38).toFixed(2) + '"/>';
      }
    }
    el.innerHTML =
      '<svg width="100%" height="22" viewBox="0 0 ' + W + ' ' + H + '" style="display:block;">' + svg + '</svg>' +
      '<div class="hw-axis"><span>' + esc(leftLbl) + '</span><span>' + esc(rightLbl) + '</span></div>';
  });
}

// 5. ENERGY STYLE: Stepped ascending pure-white progress fill over tick ruler
function renderSteppedMeterStrip(containerId, ratio, leftLbl, rightLbl) {
  const el = $(containerId);
  if (!el) return;
  const pct = Math.max(0.08, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const sig = "meter|" + pct.toFixed(3) + "|" + leftLbl + "|" + rightLbl;
  if (chartCache.get(containerId) === sig) return;
  chartCache.set(containerId, sig);

  const slots = 16;
  const W = 200, H = 22;
  const step = W / slots;
  let ticks = "";
  for (let i = 0; i < slots; i++) {
    const cx = i * step + step * 0.5;
    ticks += '<line x1="' + cx.toFixed(1) + '" y1="6" x2="' + cx.toFixed(1) + '" y2="19" stroke="rgba(255,255,255,0.15)" stroke-width="1"/>';
  }
  const targetFillW = Math.max(20, Math.round(pct * (W - 12)));

  runChartAnim(containerId, 640, (p) => {
    const fillW = Math.max(8, targetFillW * p);
    const segs = 4;
    const segW = fillW / segs;
    let d = "M 6,19";
    for (let s = 0; s < segs; s++) {
      const h = 4 + ((s + 1) / segs) * 9.5;
      const y = (19 - h).toFixed(1);
      const x0 = (6 + s * segW).toFixed(1);
      const x1 = (6 + (s + 1) * segW).toFixed(1);
      d += " L " + x0 + "," + y + " L " + x1 + "," + y;
    }
    d += " L " + (6 + fillW).toFixed(1) + ",19 Z";
    el.innerHTML =
      '<svg width="100%" height="22" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="display:block;">' +
        ticks +
        '<path d="' + d + '" fill="#ffffff" opacity="0.96"/>' +
      '</svg>' +
      '<div class="hw-axis"><span>' + esc(leftLbl) + '</span><span>' + esc(rightLbl) + '</span></div>';
  });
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

/* ---- Smooth Sliding Monochrome Nav Tabs ---- */
function positionNavSlider(btn) {
  const slider = $("navSlider");
  const parent = $("navPills");
  if (!slider || !parent || !btn) return;
  const pr = parent.getBoundingClientRect();
  const br = btn.getBoundingClientRect();
  slider.style.width = br.width + "px";
  slider.style.transform = "translateX(" + (br.left - pr.left - 3) + "px)";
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
  requestAnimationFrame(() => {
    chartCache.clear();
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
let projectedArcs = [];
let projectedHub = null;
let hoveredBeaconId = null;
let hoveredArcId = null;
let hoveredHub = false;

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

function memberLatLng(m, slotIdx, slotTotal) {
  if (!m || typeof m.lat !== "number" || typeof m.lng !== "number") return null;
  if (!slotTotal || slotTotal <= 1) return [m.lat, m.lng];
  // Clean concentric micro-ring strictly within the verified region so pins never overlap
  const idx = slotIdx || 0;
  if (idx === 0) return [m.lat, m.lng];
  const angle = idx * 2.399963229728653; // golden angle
  const rad = Math.min(1.25, 0.28 + Math.sqrt(idx) * 0.24);
  const cosLat = Math.max(0.28, Math.cos((m.lat * Math.PI) / 180));
  return [m.lat + Math.sin(angle) * rad, m.lng + (Math.cos(angle) * rad) / cosLat];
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
function slerpOrbitPoint(a, b, f, peakAlt) {
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  let ux, uy, uz;
  if (omega < 0.0005) {
    ux = a.x; uy = a.y; uz = a.z;
  } else if (Math.PI - omega < 0.002) {
    // Antipodal safe orthogonal axis so orbital arc still arches cleanly above the sphere
    const ax = Math.abs(a.y) < 0.9 ? 0 : 1, ay = Math.abs(a.y) < 0.9 ? 1 : 0, az = 0;
    let nx = a.y * az - a.z * ay, ny = a.z * ax - a.x * az, nz = a.x * ay - a.y * ax;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const ang = f * Math.PI;
    ux = a.x * Math.cos(ang) + nx * Math.sin(ang);
    uy = a.y * Math.cos(ang) + ny * Math.sin(ang);
    uz = a.z * Math.cos(ang) + nz * Math.sin(ang);
  } else {
    const sinO = Math.sin(omega);
    const s0 = Math.sin((1 - f) * omega) / sinO;
    const s1 = Math.sin(f * omega) / sinO;
    ux = a.x * s0 + b.x * s1;
    uy = a.y * s0 + b.y * s1;
    uz = a.z * s0 + b.z * s1;
  }
  const r = 1.0 + Math.sin(Math.PI * f) * peakAlt;
  return { x: ux * r, y: uy * r, z: uz * r };
}
function isOrbitVisible(pr) {
  // Exact 3D Earth horizon limb occlusion: visible if in front of horizon OR elevated outside unit disk silhouette
  return pr.z > 0.0 || (pr.x * pr.x + pr.y * pr.y) > 0.992;
}
function fmtCoordPair(lat, lng) {
  return Math.abs(lat).toFixed(1) + (lat >= 0 ? "°N " : "°S ") + Math.abs(lng).toFixed(1) + (lng >= 0 ? "°E" : "°W");
}
function fmtAgeShort(ts) {
  if (!ts) return "--";
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return sec + "s ago";
  const min = Math.floor(sec / 60);
  if (min < 60) return min + "m ago";
  const hr = Math.floor(min / 60);
  if (hr < 48) return hr + "h ago";
  return Math.floor(hr / 24) + "d ago";
}
function focusGlobeOnMember(m) {
  const ll = memberLatLng(m, 0, 1);
  if (!ll) {
    if (globeServerHub) {
      targetRotY = -(globeServerHub.lng * Math.PI) / 180;
      targetRotX = Math.max(-0.85, Math.min(0.85, (globeServerHub.lat * Math.PI) / 180));
    }
    return;
  }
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

  const pulse = (t * 0.0012) % 1;
  projectedBeacons = [];
  projectedArcs = [];
  projectedHub = null;
  const labelCandidates = [];

  const activeFocusUid = hoveredBeaconId || selectedMemberId;
  const hasAnyArcFocus = Boolean(
    hoveredArcId ||
      hoveredHub ||
      (activeFocusUid && globeLinks.some((lk) => lk.memberIds && lk.memberIds.includes(activeFocusUid)))
  );

  // ---- 1. REAL SQL GREAT-CIRCLE ORBITAL TELEMETRY ARCS (SLERP + 3D HORIZON OCCLUSION + COMET PACKETS) ----
  const ARC_STEPS = 52;
  for (let li = 0; li < globeLinks.length; li++) {
    const lk = globeLinks[li];
    const uA = latLngToUnit(lk.fromLat, lk.fromLng);
    const uB = latLngToUnit(lk.toLat, lk.toLng);
    const dotAB = Math.max(-1, Math.min(1, uA.x * uB.x + uA.y * uB.y + uA.z * uB.z));
    const omega = Math.acos(dotAB);
    if (omega < 0.025) continue;

    const kindOffset = lk.kind === "region_uplink" ? 0 : lk.kind === "invite" ? 0.032 : 0.056;
    const peakAlt = 0.085 + Math.min(0.28, (omega / Math.PI) * 0.31) + kindOffset;
    const weight = Math.min(1, Math.log2((lk.memberCount || lk.eventCount || 1) + 1) / 4.2);

    const isFocused =
      hoveredArcId === lk.id ||
      (hoveredHub && lk.kind === "region_uplink") ||
      Boolean(activeFocusUid && lk.memberIds && lk.memberIds.includes(activeFocusUid));
    const dimMul = hasAnyArcFocus ? (isFocused ? 1.0 : 0.34) : 0.86;

    // Palette strictly tied to real SQL route type
    let rgb = [125, 211, 252]; // region_uplink: aerospace cyan-ice
    let headHex = "#e0f2fe";
    if (lk.kind === "invite") {
      rgb = [245, 196, 81]; // invite: sovereign gold
      headHex = "#fff2be";
    } else if (lk.kind === "trade" || lk.kind === "duel") {
      rgb = [53, 212, 153]; // trade / duel: signal emerald
      headHex = "#bbf7d0";
    }
    if (isFocused && lk.kind === "region_uplink") {
      rgb = [246, 212, 118];
      headHex = "#ffffff";
    }

    const pts = [];
    for (let s = 0; s <= ARC_STEPS; s++) {
      const f = s / ARC_STEPS;
      const p3 = slerpOrbitPoint(uA, uB, f, peakAlt);
      const pr = rotateUnit(p3, rotX, rotY);
      pts.push({
        f,
        sx: globeCx + pr.x * globeR,
        sy: globeCy - pr.y * globeR,
        z: pr.z,
        vis: isOrbitVisible(pr),
      });
    }

    const visiblePts = [];
    for (let s = 0; s < pts.length; s++) {
      if (pts[s].vis) visiblePts.push(pts[s]);
    }
    if (visiblePts.length >= 2) {
      projectedArcs.push({ link: lk, pts });
    }

    // Pass A: Soft atmospheric bloom halo
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    let penDown = false;
    for (let s = 0; s <= ARC_STEPS; s++) {
      const pt = pts[s];
      if (pt.vis) {
        if (!penDown) { ctx.moveTo(pt.sx, pt.sy); penDown = true; }
        else ctx.lineTo(pt.sx, pt.sy);
      } else {
        penDown = false;
      }
    }
    ctx.strokeStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + ((isFocused ? 0.24 : 0.10) * dimMul).toFixed(3) + ")";
    ctx.lineWidth = ((isFocused ? 5.6 : 3.6) + weight * 2.2) * dpr;
    ctx.stroke();

    // Pass B: Tapered optical core filament (smooth endpoint fade + depth shading)
    const coreBaseW = ((isFocused ? 1.85 : 1.15) + weight * 0.95) * dpr;
    for (let s = 0; s < ARC_STEPS; s++) {
      const p0 = pts[s], p1 = pts[s + 1];
      if (!p0.vis || !p1.vis) continue;
      const midF = (p0.f + p1.f) * 0.5;
      const taper = Math.pow(Math.sin(Math.PI * midF), 0.58);
      const depthFade = Math.max(0.28, Math.min(1, (p0.z + p1.z) * 0.5 + 0.72));
      const alpha = (0.14 + (isFocused ? 0.76 : 0.52) * taper) * depthFade * dimMul;
      ctx.strokeStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + alpha.toFixed(3) + ")";
      ctx.lineWidth = coreBaseW * (0.55 + 0.45 * taper);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.stroke();
    }

    // Pass C: Subtle ground-anchor pulse ring at source region touchdown
    const startRot = rotateUnit(uA, rotX, rotY);
    if (startRot.z > 0.08) {
      const ax = globeCx + startRot.x * globeR;
      const ay = globeCy - startRot.y * globeR;
      const rWave = (pulse + li * 0.23) % 1;
      ctx.strokeStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + (((1 - rWave) * (isFocused ? 0.62 : 0.28)) * dimMul).toFixed(3) + ")";
      ctx.lineWidth = 1.05 * dpr;
      ctx.beginPath();
      ctx.arc(ax, ay, (3.5 + rWave * (isFocused ? 17 : 12)) * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Pass D: Tapered luminous orbital comets (1-3 per real SQL route scaled by member/event count)
    const cometCount = lk.memberCount >= 10 || lk.eventCount >= 8 ? 3 : lk.memberCount >= 3 || lk.eventCount >= 3 ? 2 : 1;
    const speed = 0.00018 + weight * 0.00009;
    const tailSteps = 8;
    for (let cIdx = 0; cIdx < cometCount; cIdx++) {
      const headF = (t * speed + li * 0.21 + cIdx / cometCount) % 1;
      for (let ts = tailSteps; ts >= 1; ts--) {
        const f0 = headF - ts * 0.013;
        const f1 = headF - (ts - 1) * 0.013;
        if (f0 < 0 || f1 > 1) continue;
        const rp0 = rotateUnit(slerpOrbitPoint(uA, uB, f0, peakAlt), rotX, rotY);
        const rp1 = rotateUnit(slerpOrbitPoint(uA, uB, f1, peakAlt), rotX, rotY);
        if (!isOrbitVisible(rp0) || !isOrbitVisible(rp1)) continue;
        const fade = (1 - ts / (tailSteps + 1)) * Math.sin(Math.PI * Math.max(0, Math.min(1, f1)));
        ctx.strokeStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + (fade * (isFocused ? 0.92 : 0.68) * dimMul).toFixed(3) + ")";
        ctx.lineWidth = (1.1 + fade * (isFocused ? 2.4 : 1.7)) * dpr;
        ctx.beginPath();
        ctx.moveTo(globeCx + rp0.x * globeR, globeCy - rp0.y * globeR);
        ctx.lineTo(globeCx + rp1.x * globeR, globeCy - rp1.y * globeR);
        ctx.stroke();
      }
      const headRot = rotateUnit(slerpOrbitPoint(uA, uB, headF, peakAlt), rotX, rotY);
      if (isOrbitVisible(headRot)) {
        const hx = globeCx + headRot.x * globeR;
        const hy = globeCy - headRot.y * globeR;
        const endFade = Math.min(1, Math.sin(Math.PI * headF) * 2.4);
        const cg = ctx.createRadialGradient(hx, hy, 0, hx, hy, (isFocused ? 9.5 : 6.5) * dpr);
        cg.addColorStop(0, "rgba(255,255,255," + (0.95 * endFade * dimMul).toFixed(3) + ")");
        cg.addColorStop(0.4, "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + (0.55 * endFade * dimMul).toFixed(3) + ")");
        cg.addColorStop(1, "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + ",0)");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(hx, hy, (isFocused ? 9.5 : 6.5) * dpr, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = headHex;
        ctx.globalAlpha = Math.max(0.15, endFade * dimMul);
        ctx.beginPath();
        ctx.arc(hx, hy, (isFocused ? 2.4 : 1.85) * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  // ---- 2. REAL LIVE SERVER CORE NODE RETICLE (FROM SQL bot_runtime_stats) ----
  if (globeServerHub) {
    const hu = latLngToUnit(globeServerHub.lat, globeServerHub.lng);
    const hrp = rotateUnit(hu, rotX, rotY);
    if (hrp.z > 0.04) {
      const hx = globeCx + hrp.x * globeR;
      const hy = globeCy - hrp.y * globeR;
      projectedHub = { hub: globeServerHub, x: hx, y: hy, z: hrp.z };

      ctx.save();
      // Expanding cyan telemetry radar ring
      const hw = (pulse * 1.15) % 1;
      ctx.strokeStyle = "rgba(125, 211, 252, " + ((1 - hw) * (hoveredHub ? 0.85 : 0.55)).toFixed(3) + ")";
      ctx.lineWidth = 1.3 * dpr;
      ctx.beginPath();
      ctx.arc(hx, hy, (6 + hw * 22) * dpr, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating precision dashed orbital reticle
      ctx.translate(hx, hy);
      ctx.rotate(t * 0.00055);
      ctx.setLineDash([4 * dpr, 3.5 * dpr]);
      ctx.strokeStyle = hoveredHub ? "rgba(255, 255, 255, 0.95)" : "rgba(186, 230, 253, 0.72)";
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.arc(0, 0, (hoveredHub ? 13.5 : 11.5) * dpr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Crisp diamond core beacon
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(125, 211, 252, 0.9)";
      ctx.shadowBlur = 10 * dpr;
      const dSize = (hoveredHub ? 4.4 : 3.6) * dpr;
      ctx.fillRect(-dSize, -dSize, dSize * 2, dSize * 2);
      ctx.restore();

      // Architectural monochrome server node pill tag
      ctx.save();
      const hubTag = "NODE · " + String(globeServerHub.label || globeServerHub.countryCode).toUpperCase();
      ctx.font = "600 " + (9.5 * dpr) + "px Consolas, monospace";
      const htw = ctx.measureText(hubTag).width + 22 * dpr;
      const hth = 20 * dpr;
      const hbx = hx + 16 * dpr;
      const hby = hy - hth * 0.5;
      ctx.strokeStyle = "rgba(125, 211, 252, 0.55)";
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.moveTo(hx + 10 * dpr, hy);
      ctx.lineTo(hbx, hy);
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(hbx, hby, htw, hth, hth / 2);
      ctx.fillStyle = "rgba(10, 14, 22, 0.90)";
      ctx.fill();
      ctx.strokeStyle = hoveredHub ? "#ffffff" : "rgba(125, 211, 252, 0.45)";
      ctx.lineWidth = 1.1 * dpr;
      ctx.stroke();

      ctx.fillStyle = globeServerHub.online ? "#7dd3fc" : "#94a3b8";
      ctx.beginPath();
      ctx.arc(hbx + 9 * dpr, hy, 2.5 * dpr, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#e0f2fe";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(hubTag, hbx + 16 * dpr, hy + 0.5 * dpr);
      ctx.restore();
    }
  }

  // ---- 3. REAL GEO-VERIFIED PLAYER BEACONS (ZERO FAKE FALLBACK COORDS!) ----
  const regionTotals = new Map();
  for (let i = 0; i < globeMembers.length; i++) {
    const m = globeMembers[i];
    if (typeof m.lat !== "number" || typeof m.lng !== "number") continue;
    regionTotals.set(m.regionLabel, (regionTotals.get(m.regionLabel) || 0) + 1);
  }
  const regionSeen = new Map();

  for (let i = 0; i < globeMembers.length; i++) {
    const m = globeMembers[i];
    if (typeof m.lat !== "number" || typeof m.lng !== "number") continue;
    const rIdx = regionSeen.get(m.regionLabel) || 0;
    regionSeen.set(m.regionLabel, rIdx + 1);
    const ll = memberLatLng(m, rIdx, regionTotals.get(m.regionLabel) || 1);
    if (!ll) continue;

    const u = latLngToUnit(ll[0], ll[1]);
    const rp = rotateUnit(u, rotX, rotY);

    if (rp.z <= 0.06) continue;
    const sx = globeCx + rp.x * globeR;
    const sy = globeCy - rp.y * globeR;
    const isSel = m.userId === selectedMemberId;
    const isHov = m.userId === hoveredBeaconId;
    const spikeH = (isSel ? 22 : 10 + Math.min(14, (m.cardCount || 1) * 0.85)) * dpr;
    const tipX = globeCx + rp.x * (globeR + spikeH);
    const tipY = globeCy - rp.y * (globeR + spikeH);

    const gLine = ctx.createLinearGradient(sx, sy, tipX, tipY);
    gLine.addColorStop(0, "rgba(232, 188, 84, 0.95)");
    gLine.addColorStop(1, "rgba(223, 107, 36, 0.95)");
    ctx.strokeStyle = gLine;
    ctx.lineWidth = (isSel || isHov ? 2.6 : 1.55) * dpr;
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
    ctx.arc(sx, sy, (isSel || isHov ? 4.4 : 2.8) * dpr, 0, Math.PI * 2);
    ctx.fill();

    if (isSel || i < 6) {
      const rpRing = (pulse + i * 0.18) % 1;
      ctx.strokeStyle = "rgba(232, 188, 84, " + ((1 - rpRing) * (isSel ? 0.9 : 0.46)).toFixed(2) + ")";
      ctx.lineWidth = (isSel ? 1.8 : 1.05) * dpr;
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
    const tagText = String(c.member.displayName || c.member.username).slice(0, 18);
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

    ctx.fillStyle = c.isSel ? "#ffffff" : "#e8bc54";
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
  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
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
  function hitHub(clientX, clientY) {
    if (!projectedHub) return null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const d = Math.hypot(clientX * dpr - projectedHub.x, clientY * dpr - projectedHub.y);
    return d < 22 * dpr ? projectedHub : null;
  }
  function hitArc(clientX, clientY) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const mx = clientX * dpr, my = clientY * dpr;
    let best = null, bestDist = 11 * dpr;
    for (const a of projectedArcs) {
      const pts = a.pts;
      for (let s = 0; s < pts.length - 1; s++) {
        if (!pts[s].vis || !pts[s + 1].vis) continue;
        const d = distToSegment(mx, my, pts[s].sx, pts[s].sy, pts[s + 1].sx, pts[s + 1].sy);
        if (d < bestDist) { bestDist = d; best = a.link; }
      }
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
      hoveredArcId = null;
      hoveredHub = false;
      tip.innerHTML =
        '<div style="color:#ffffff;font-weight:600;font-size:12px;">' + esc(hit.member.displayName) + '</div>' +
        '<div style="color:var(--muted);font-size:10px;">ID: ' + esc(hit.member.userId) + '</div>' +
        '<div style="margin-top:4px;font-size:10.5px;color:rgba(255,255,255,0.78);">' + esc(hit.member.regionLabel) + '</div>' +
        '<div style="color:#ffffff;font-size:10.5px;margin-top:2px;">' + fmtNum(hit.member.cardCount) + ' Cards · ' + fmtNum(hit.member.gold) + ' Gold</div>';
      tip.style.left = Math.min(window.innerWidth - 230, e.clientX + 16) + "px";
      tip.style.top = Math.max(12, e.clientY - 14) + "px";
      tip.style.display = "block";
      overlay.style.cursor = "pointer";
      return;
    }
    const hubHit = hitHub(e.clientX, e.clientY);
    if (hubHit) {
      hoveredBeaconId = null;
      hoveredArcId = null;
      hoveredHub = true;
      const h = hubHit.hub;
      tip.innerHTML =
        '<div style="color:#7dd3fc;font-weight:600;font-size:11px;letter-spacing:0.06em;">LIVE BOT CORE NODE</div>' +
        '<div style="color:#ffffff;font-weight:600;font-size:12.5px;margin-top:2px;">' + esc(h.label) + '</div>' +
        '<div style="color:var(--muted);font-size:10px;">Host: ' + esc(h.nodeName) + (h.pingMs != null ? ' · ' + h.pingMs + ' ms' : '') + '</div>' +
        '<div style="color:rgba(255,255,255,0.82);font-size:10.5px;margin-top:4px;">' + fmtNum(globeStats.geoVerifiedCount) + ' Geo-Verified · ' + fmtNum(globeStats.routeCount) + ' Live Routes</div>';
      tip.style.left = Math.min(window.innerWidth - 240, e.clientX + 16) + "px";
      tip.style.top = Math.max(12, e.clientY - 14) + "px";
      tip.style.display = "block";
      overlay.style.cursor = "pointer";
      return;
    }
    const arcHit = hitArc(e.clientX, e.clientY);
    if (arcHit) {
      hoveredBeaconId = null;
      hoveredHub = false;
      hoveredArcId = arcHit.id;
      const kindLabel =
        arcHit.kind === "region_uplink"
          ? "REGION UPLINK"
          : arcHit.kind === "invite"
            ? "INVITE ROUTE"
            : arcHit.kind === "trade"
              ? "TRADE ROUTE"
              : "DUEL ROUTE";
      const badgeColor =
        arcHit.kind === "region_uplink" ? "#7dd3fc" : arcHit.kind === "invite" ? "#f5c451" : "#35d499";
      const metricLine =
        arcHit.kind === "region_uplink"
          ? fmtNum(arcHit.memberCount) + " Verified Player" + (arcHit.memberCount === 1 ? "" : "s") + " · " + fmtNum(arcHit.totalCards) + " Cards"
          : fmtNum(arcHit.eventCount) + " SQL " + arcHit.kind + (arcHit.eventCount === 1 ? "" : "s") + " · " + fmtNum(arcHit.memberCount) + " Players";
      tip.innerHTML =
        '<div style="color:' + badgeColor + ';font-weight:600;font-size:10px;letter-spacing:0.08em;">' + kindLabel + '</div>' +
        '<div style="color:#ffffff;font-weight:600;font-size:12px;margin-top:2px;">' + esc(arcHit.fromLabel) + ' → ' + esc(arcHit.toLabel) + '</div>' +
        '<div style="color:rgba(255,255,255,0.82);font-size:10.5px;margin-top:4px;">' + metricLine + '</div>' +
        '<div style="color:var(--muted);font-size:10px;margin-top:2px;">Last SQL activity: ' + esc(fmtAgeShort(arcHit.lastActivityAt)) + '</div>';
      tip.style.left = Math.min(window.innerWidth - 260, e.clientX + 16) + "px";
      tip.style.top = Math.max(12, e.clientY - 14) + "px";
      tip.style.display = "block";
      overlay.style.cursor = "pointer";
      return;
    }
    hoveredBeaconId = null; hoveredArcId = null; hoveredHub = false;
    tip.style.display = "none"; overlay.style.cursor = "grab";
  });
  overlay.addEventListener("click", (e) => {
    const hit = hitBeacon(e.clientX, e.clientY);
    if (hit) { selectMember(hit.member, true); return; }
    const hubHit = hitHub(e.clientX, e.clientY);
    if (hubHit) {
      targetRotY = -(hubHit.hub.lng * Math.PI) / 180;
      targetRotX = Math.max(-0.85, Math.min(0.85, (hubHit.hub.lat * Math.PI) / 180));
      $("coordReadout").textContent = "NODE · " + fmtCoordPair(hubHit.hub.lat, hubHit.hub.lng);
      return;
    }
    const arcHit = hitArc(e.clientX, e.clientY);
    if (arcHit) {
      const midLat = (arcHit.fromLat + arcHit.toLat) * 0.5;
      const midLng = (arcHit.fromLng + arcHit.toLng) * 0.5;
      targetRotY = -(midLng * Math.PI) / 180;
      targetRotX = Math.max(-0.85, Math.min(0.85, (midLat * Math.PI) / 180));
    }
  });
})();

/* ---- Monochrome Rarity Bars ---- */
function renderHorizontalBars(containerId, rows) {
  const el = $(containerId);
  if (!el) return;
  const maxV = Math.max(1, ...rows.map((r) => r.value));
  el.innerHTML = rows.map((r, idx) => {
    const pct = Math.max(r.value > 0 ? 5 : 0, Math.round((r.value / maxV) * 100));
    const op = (1 - idx * 0.14).toFixed(2);
    return '<div class="hbar-row">' +
      '<div class="hbar-lbl">' + esc(r.label) + '</div>' +
      '<div class="hbar-track"><div class="hbar-fill" style="width:' + pct + '%;opacity:' + op + ';"></div></div>' +
      '<div class="hbar-val">' + fmtCompact(r.value) + '</div>' +
    '</div>';
  }).join("");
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
  const ll = memberLatLng(m, 0, 1);
  if (ll) {
    $("coordReadout").textContent = fmtCoordPair(ll[0], ll[1]);
  } else if (globeServerHub) {
    $("coordReadout").textContent = "LOCALE PENDING · NODE " + globeServerHub.countryCode;
  } else {
    $("coordReadout").textContent = "LOCALE PENDING";
  }
  document.querySelectorAll("#joinManifestBody tr.pick").forEach((tr) => tr.classList.toggle("selected", tr.dataset.uid === m.userId));
  if (focusGlobe && ll) focusGlobeOnMember(m);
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
        '<td style="font-weight:500;">' + esc(g.name) + (g.id === "${PRIMARY_KAGERA_GUILD_ID}" ? ' <span class="mono" style="font-size:9.5px;color:rgba(255,255,255,0.72);background:rgba(255,255,255,0.08);padding:2px 6px;border-radius:6px;margin-left:6px;">MAIN</span>' : "") + '</td>' +
        '<td class="mono" style="color:var(--muted);">' + esc(g.id) + '</td>' +
        '<td class="mono" style="color:#ffffff;font-weight:600;">' + fmtNum(g.humanCount) + '</td>' +
        '<td class="mono" style="color:rgba(255,255,255,0.72);">' + fmtNum(g.memberCount) + '</td>' +
        '<td><button class="btn sec sm focus-guild-btn" data-gid="' + esc(g.id) + '">' + (g.id === selectedGuildId ? "Active" : "Focus") + '</button></td>' +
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

    $("onlineDot").className = h.online ? "status-pip" : "status-pip off";

    $("topCpu").textContent = h.cpuPct.toFixed(1) + "%";
    $("topRam").textContent = h.rssMb + "M";
    $("topUptime").textContent = fmtUptime(h.uptimeMs);

    const dayStart = series.length ? series[0].day : "10D";
    const dayMid = series.length ? series[Math.floor(series.length / 2)].day : "5D";
    const dayEnd = series.length ? series[series.length - 1].day : "NOW";
    const joinVals = series.map((s) => s.joins);
    const dropVals = series.map((s) => s.drops);
    const flowVals = series.map((s) => s.drops + s.joins);
    const starArr = [stars["1"] || 0, stars["2"] || 0, stars["3"] || 0, stars["4"] || 0, stars["5"] || 0];

    // Tab 1: Command — Strictly Monochrome Hardware Instrument Tiles (Live SQLite & Discord)
    const liveServerMembers = h.memberCount > 0 ? h.memberCount : Math.max(e.totalMembersTracked, e.totalUsers);
    $("cmdMemSub").textContent = h.online ? "synced live" : "sqlite local";
    animateDotCounter("dotMembers", liveServerMembers, 2.7);
    renderBlockActivityStrip("cmdChartMembers", joinVals, dayStart, dayEnd);

    const highRatio = e.totalCards > 0 ? ((stars["5"] || 0) + (stars["4"] || 0)) / e.totalCards : 0;
    $("cmdCardsSub").textContent = Math.round(highRatio * 100) + "% high grade";
    animateDotCounter("dotCards", e.totalCards, 2.7);
    renderSteppedMeterStrip("cmdChartCards", e.totalCards > 0 ? Math.min(1, Math.max(0.14, highRatio)) : 0.08, "0%", "100%");

    animateDotCounter("dotGold", e.totalGold, 3.0);
    const hasDrops = dropVals.some((v) => v > 0);
    renderSteppedAreaStrip("cmdChartGold", hasDrops ? dropVals : starArr, hasDrops ? dayStart : "1★", hasDrops ? dayEnd : "5★");

    renderHorizontalBars("starBarsBox", [
      { label: "5★ Mint", value: stars["5"] || 0 },
      { label: "4★ Fine", value: stars["4"] || 0 },
      { label: "3★ Good", value: stars["3"] || 0 },
      { label: "2★ Std", value: stars["2"] || 0 },
      { label: "1★ Worn", value: stars["1"] || 0 },
    ]);
    renderDotPulseStrip("cmdChartRarity", starArr, "1★", "5★");

    const flowTotal = series.reduce((a, s) => a + s.drops + s.joins, 0);
    animateDotCounter("dotFlow", flowTotal, 2.5);
    renderPulseRangeChart("cmdFlowChart", flowVals, dayStart, dayMid, dayEnd);

    // Tab 2: Players — Monochrome Hardware Instrument Row
    $("plMemSub").textContent = (h.guildCount || 1) + " guild" + ((h.guildCount || 1) === 1 ? "" : "s") + " linked";
    animateDotCounter("plDotMembers", liveServerMembers, 3.3);
    renderBlockActivityStrip("plChartMembers", joinVals, dayStart, dayEnd);

    const activeCol = e.activeCollectors || 0;
    const colPct = liveServerMembers > 0 ? Math.round((activeCol / liveServerMembers) * 100) : 0;
    $("plColSub").textContent = colPct + "% active rate";
    animateDotCounter("plDotCollectors", activeCol, 3.3);
    renderSteppedMeterStrip("plChartCollectors", liveServerMembers > 0 ? activeCol / liveServerMembers : 0, "0%", "100%");

    $("plEconSub").textContent = fmtNum(e.totalTickets) + " tickets · " + fmtNum(e.totalGems) + " gems";
    animateDotCounter("plDotGold", e.totalGold, 3.1);
    renderPulseRangeChart("plChartFlow", dropVals.some((v) => v > 0) ? dropVals : flowVals, dayStart, dayMid, dayEnd);

    // Tab 4: Server & Audit — Exact 2-Up / Wide Pulse / 2-Up Nothing Hardware Showcase
    $("srvCpuSub").textContent = (h.cpuPct >= 22 ? "elevated" : "optimal") + " · 35% cap";
    animateDotCounter("srvDotCpu", h.cpuPct, 3.4, { decimals: 1 });
    renderBlockActivityStrip("srvChartCpu", cpuSeries.length ? cpuSeries : [h.cpuPct], "T-" + Math.max(1, cpuSeries.length), "NOW");

    $("srvStatusBadge").textContent = (h.online ? "online · " : "local · ") + String(h.hostNode || "wispbyte").toLowerCase();
    $("srvDotUptime").innerHTML = renderDotMatrix(fmtUptimeColon(h.uptimeMs), 3.3);
    const uptimeCurve = cpuSeries.length ? cpuSeries.map((c) => Math.max(1, 35 - c)) : [Math.max(1, 35 - h.cpuPct)];
    renderSteppedAreaStrip("srvChartUptime", uptimeCurve, "BOOT", "LIVE");

    const activeEvents = (e.activeAuctions || 0) + (e.activeBounties || 0) + (e.activeGiveaways || 0) + (e.activeMarket || 0);
    $("srvPingSub").textContent = (h.pingMs != null && h.pingMs < 180 ? "resting" : "active") + " · discord ws · " + activeEvents + " live events";
    if (h.pingMs != null) animateDotCounter("srvDotPing", h.pingMs, 3.4);
    else $("srvDotPing").innerHTML = renderDotMatrix("--", 3.4);
    renderPulseRangeChart("srvChartPing", pingSeries.length ? pingSeries : [h.pingMs || 0], "T-" + Math.max(1, pingSeries.length), "MID", "LIVE");

    animateDotCounter("srvDotDb", h.dbSizeKb, 3.3, { decimals: 1 });
    const dbPulseVals = [
      Math.max(1, e.totalUsers),
      Math.max(1, e.totalCards),
      Math.max(1, e.activeAuctions + 1),
      Math.max(1, e.activeBounties + 1),
      Math.max(1, e.rosterSize / 50),
      Math.max(1, h.dbSizeKb / 80),
    ];
    renderDotPulseStrip("srvDbChart", dbPulseVals, "WAL", "SYNCED");

    const ramRatio = h.rssMb / Math.max(1, h.memLimitMb);
    $("srvRamSub").textContent = Math.round(ramRatio * 100) + "% of " + h.memLimitMb + " mb";
    animateDotCounter("srvDotRam", h.rssMb, 3.4);
    renderSteppedMeterStrip("srvChartRam", ramRatio, "0 MB", h.memLimitMb + " MB");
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
  globeServerHub = data.serverHub || null;
  globeLinks = Array.isArray(data.links) ? data.links : [];
  globeStats = data.stats || {
    totalCount: incoming.length,
    geoVerifiedCount: incoming.filter((m) => typeof m.lat === "number" && typeof m.lng === "number").length,
    localePendingCount: incoming.filter((m) => typeof m.lat !== "number" || typeof m.lng !== "number").length,
    uniqueRegionCount: 0,
    routeCount: globeLinks.length,
  };
  $("beaconCountText").textContent = globeStats.geoVerifiedCount + "/" + globeStats.totalCount;
  if ($("routeCountText")) $("routeCountText").textContent = String(globeStats.routeCount);
  if (!selectedMemberId && globeServerHub && $("coordReadout")) {
    $("coordReadout").textContent = "NODE · " + globeServerHub.label;
  }

  if (newlyJoined && isBackgroundPoll) {
    showToast("✦ New Member Joined: " + (newlyJoined.displayName || newlyJoined.username));
    selectMember(newlyJoined, true);
  }

  $("joinManifestBody").innerHTML = globeMembers.slice(0, 35).map((m) =>
    '<tr class="pick' + (m.userId === selectedMemberId ? " selected" : "") + '" data-uid="' + esc(m.userId) + '">' +
      '<td class="mono" style="color:var(--muted);">' + esc(fmtTimeShort(m.joinedAt)) + '</td>' +
      '<td><div style="display:flex;align-items:center;gap:7px;"><span class="mini-av">' + avatarHtml(m) + '</span><span style="font-weight:500;max-width:105px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(m.displayName) + '</span></div></td>' +
      '<td class="mono" style="font-size:10px;color:var(--muted);max-width:95px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(m.regionLabel.startsWith("Discord Privacy") ? "Private" : m.regionLabel.replace(/\\s*\\([^)]*\\)/, "")) + '</td>' +
      '<td class="mono" style="text-align:right;color:#ffffff;font-weight:500;">' + fmtNum(m.cardCount) + '</td>' +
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
      '<td><div style="display:flex;align-items:center;gap:9px;"><span class="mini-av" style="width:28px;height:28px;">' + avatarHtml(m) + '</span><div><div style="font-weight:500;">' + esc(m.displayName) + '</div><div class="mono" style="font-size:10px;color:var(--muted);">@' + esc(m.username) + '</div></div></div></td>' +
      '<td class="mono" style="color:rgba(255,255,255,0.72);">' + esc(m.userId) + '</td>' +
      '<td class="mono" style="font-size:11px;color:rgba(255,255,255,0.76);">' + esc(m.regionLabel) + '</td>' +
      '<td class="mono" style="font-size:11px;color:var(--muted);">' + esc(fmtDate(m.joinedAt)) + '</td>' +
      '<td class="mono" style="color:#ffffff;font-weight:600;">' + fmtNum(m.cardCount) + '</td>' +
      '<td class="mono">' + fmtNum(m.gold) + '</td>' +
      '<td class="mono">' + fmtNum(m.tickets) + '</td>' +
      '<td class="mono">' + fmtNum(m.gems) + '</td>' +
      '<td><button class="btn sec sm manage-row-btn" data-uid="' + esc(m.userId) + '">Manage</button></td>' +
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
  $("auditCountSub").textContent = list.length + " recent events";
  $("auditTableBody").innerHTML = list.map((e) =>
    '<tr>' +
      '<td class="mono" style="font-size:11px;color:var(--muted);">' + esc(fmtDate(e.createdAt)) + '</td>' +
      '<td class="mono" style="font-size:11px;">' + esc(e.actor) + '</td>' +
      '<td class="mono" style="color:#ffffff;font-weight:600;">' + esc(e.action) + '</td>' +
      '<td class="mono" style="color:rgba(255,255,255,0.78);">' + esc(e.targetUserId) + '</td>' +
      '<td class="mono" style="font-size:11px;color:rgba(255,255,255,0.72);">' + esc(JSON.stringify(e.details)) + '</td>' +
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
      'CARDS <b style="color:#ffffff;">' + fmtNum(d.cardCount) + '</b> · ' +
      'COSMETICS <b style="color:#ffffff;">' + fmtNum(d.cosmeticCount) + '</b> · ' +
      'GOLD <b style="color:#ffffff;">' + fmtNum(inv.gold || 0) + '</b> · ' +
      'TICKETS <b style="color:#ffffff;">' + fmtNum(inv.tickets || 0) + '</b> · ' +
      'GEMS <b style="color:#ffffff;">' + fmtNum(inv.gems || 0) + '</b> · ' +
      'GLASS STARS <b style="color:#ffffff;">' + fmtNum(inv.glass_star_entity || 0) + '</b> · ' +
      'MYSTIC DYES <b style="color:#ffffff;">' + fmtNum(inv.mystic_dye || 0) + '</b>';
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
    $("srvDotUptime").innerHTML = renderDotMatrix(fmtUptimeColon(est), 3.3);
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
  const errBox = $("loginErrMsg");
  if (errBox) errBox.style.display = "none";
  try {
    const payload = { secret: $("secretInput").value };
    if ($("totpInput") && $("totpPill")?.style.display !== "none") {
      payload.totpCode = $("totpInput").value.trim();
    }
    await api("/api/admin/login", "POST", payload);
    $("secretInput").value = "";
    if ($("totpInput")) $("totpInput").value = "";
    await bootApp();
  } catch (err) {
    const msg = err && err.message ? err.message : "Sign-in failed.";
    if (errBox) {
      errBox.textContent = msg;
      errBox.style.display = "block";
    }
    showToast(msg, true);
  }
};
$("secretInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("loginBtn").click(); });
if ($("totpInput")) $("totpInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("loginBtn").click(); });
document.querySelectorAll("[data-nav-tab]").forEach((el) => {
  el.addEventListener("click", () => switchTab(el.dataset.navTab));
});
$("logoutBtn").onclick = async () => { await api("/api/admin/logout", "POST").catch(() => {}); location.reload(); };
if ($("revokeAllBtn")) {
  $("revokeAllBtn").onclick = async () => {
    try {
      await api("/api/admin/revoke-all", "POST");
      location.reload();
    } catch (err) { showToast(err.message, true); }
  };
}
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
  h.innerHTML = '<b style="color:#ffffff;">Enable Google (Gmail) Sign-In in .env:</b><br/>GOOGLE_CLIENT_ID=...<br/>GOOGLE_CLIENT_SECRET=...<br/>ADMIN_ALLOWED_EMAILS=you@gmail.com<br/><span style="color:var(--muted);">Redirect URI: ' + esc(oauthInfo.googleCallbackUrl) + '</span>';
  h.style.display = "block";
};
$("githubLoginBtn").onclick = () => {
  if (oauthInfo.githubConfigured) {
    location.href = "/api/admin/auth/github";
    return;
  }
  const h = $("oauthSetupHint");
  h.innerHTML = '<b style="color:#ffffff;">Enable GitHub Sign-In in .env:</b><br/>GITHUB_CLIENT_ID=...<br/>GITHUB_CLIENT_SECRET=...<br/>ADMIN_ALLOWED_GITHUB=your_github_username<br/><span style="color:var(--muted);">Callback URL: ' + esc(oauthInfo.githubCallbackUrl) + '</span>';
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
    if (s.totpRequired && $("totpPill")) $("totpPill").style.display = "flex";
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
  const nonce = String(res.locals.cspNonce ?? "");
  res.type("html").send(DASHBOARD_HTML.replace("<script>", `<script nonce="${nonce}">`));
});

// Catch-all silent 404 — zero Express fingerprinting on unknown paths!
app.use((_req: Request, res: Response) => {
  res.status(404).end();
});

// Safe JSON syntax error handler (never leaks stack traces!)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ error: "Invalid JSON payload." });
    return;
  }
  res.status(500).json({ error: "Internal server error." });
});

function logStartupBanner(): void {
  const proto = NATIVE_HTTPS ? "https" : "http";
  const stealthSuffix = ADMIN_STEALTH_PATH || "/";
  if (USE_CLOUDFLARE_TUNNEL) {
    console.log(`\n✦ KAGERA Founder Admin bound strictly to 127.0.0.1:${ADMIN_PORT} (public port CLOSED)`);
    console.log(`  Opening encrypted Cloudflare HTTPS Tunnel...`);
    startCloudflareHttpsTunnel({
      localPort: ADMIN_PORT,
      tunnelToken: CLOUDFLARE_TUNNEL_TOKEN,
      publicUrl: ADMIN_PUBLIC_URL,
      stealthPath: ADMIN_STEALTH_PATH,
      onReadyUrl: (url) => {
        activeTunnelOrigin = url.replace(/\/+$/, "");
      },
    })
      .then((tunnel) => {
        activeTunnel = tunnel;
        const base = (tunnel.url || ADMIN_PUBLIC_URL || "").replace(/\/+$/, "");
        const fullUrl = base ? `${base}${stealthSuffix}` : `(your Cloudflare Tunnel domain)${stealthSuffix}`;
        console.log(`\n✦ KAGERA Founder Admin Console — ZERO-PORT ENCRYPTED HTTPS LIVE`);
        console.log(`  🔒 Secure URL : ${fullUrl}`);
        console.log(`  🛡 Public Port: CLOSED (127.0.0.1 loopback only — undetectable by port scanners)`);
        console.log(
          `  🔑 Defense    : Nonce-CSP · HSTS · Secure Cookies · Auto-Ban WAF${
            ADMIN_STEALTH_PATH ? " · Stealth 404 Gate ACTIVE" : ""
          }${ADMIN_TOTP_SECRET ? " · 2FA TOTP ACTIVE" : ""}${ALLOWED_IPS.size > 0 ? ` · IP Allowlist (${ALLOWED_IPS.size})` : ""}\n`
        );
      })
      .catch((err) => {
        console.error(
          `\n[KAGERA Tunnel] Failed to establish Cloudflare HTTPS Tunnel: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
        console.error(
          `  Fallback: run "admin web start direct" to open direct port mode, or check outbound HTTPS connectivity.\n`
        );
      });
  } else if (DIRECT_PUBLIC_PORT) {
    const publicBase =
      ADMIN_PUBLIC_URL ||
      (process.env.SERVER_IP && process.env.SERVER_IP !== "0.0.0.0"
        ? `${proto}://${process.env.SERVER_IP}:${ADMIN_PORT}`
        : `${proto}://<your-wispbyte-domain-or-ip>:${ADMIN_PORT}`);
    console.log(`\n✦ KAGERA Founder Admin Console LIVE on port ${ADMIN_PORT} (${proto.toUpperCase()} direct)`);
    console.log(`  Direct URL : ${publicBase}${stealthSuffix}`);
    console.log(
      `  Defense    : Nonce-CSP · UA-Bound Revocable Sessions · Auto-Ban WAF · ${
        ADMIN_STEALTH_PATH ? `Stealth Path ACTIVE (${ADMIN_STEALTH_PATH})` : "Stealth Path optional (set ADMIN_STEALTH_PATH in .env)"
      }${ADMIN_TOTP_SECRET ? " · 2FA TOTP ACTIVE" : ""}${ALLOWED_IPS.size > 0 ? ` · IP Allowlist (${ALLOWED_IPS.size})` : ""}\n`
    );
  } else {
    console.log(`\n✦ KAGERA Founder Admin Console running privately at ${proto}://${ADMIN_HOST}:${ADMIN_PORT}`);
    console.log(`  Bound strictly to localhost (127.0.0.1) — zero public/Discord exposure.\n`);
  }
}

const server = NATIVE_HTTPS
  ? https
      .createServer(
        {
          cert: fs.readFileSync(TLS_CERT_PATH),
          key: fs.readFileSync(TLS_KEY_PATH),
        },
        app
      )
      .listen(ADMIN_PORT, ADMIN_HOST, logStartupBanner)
  : app.listen(ADMIN_PORT, ADMIN_HOST, logStartupBanner);

function shutdownAdmin(): void {
  if (activeTunnel) {
    try {
      activeTunnel.stop();
    } catch {
      // ignore
    }
    activeTunnel = null;
  }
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

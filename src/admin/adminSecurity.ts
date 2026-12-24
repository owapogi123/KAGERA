import crypto from "node:crypto";
import { verifyAdminSecretTimingSafe } from "./adminService";

// ---------------------------------------------------------------------------
// KAGERA Founder Console Defense-in-Depth & Stealth Security Engine
// Zero external dependencies — pure Node.js crypto + strict fail-closed guards
// ---------------------------------------------------------------------------

export const MIN_STEALTH_PATH_LENGTH = 12;

export function normalizeStealthPath(raw: string | undefined | null): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/^\/+/, "").replace(/\/+$/, "");
  if (cleaned.length < MIN_STEALTH_PATH_LENGTH || !/^[a-zA-Z0-9._~-]+$/.test(cleaned)) {
    throw new Error(
      `ADMIN_STEALTH_PATH must be at least ${MIN_STEALTH_PATH_LENGTH} URL-safe characters (letters, numbers, -, _, .).`
    );
  }
  return `/${cleaned}`;
}

export function hashIdentifier(value: string, salt: Buffer): string {
  return crypto.createHmac("sha256", salt).update(value).digest("hex").slice(0, 16);
}

export function extractClientIp(
  remoteAddress: string | undefined,
  forwardedFor: string | string[] | undefined,
  trustProxy: boolean,
  cfConnectingIp?: string | string[] | undefined
): string {
  if (trustProxy && cfConnectingIp) {
    const cf = Array.isArray(cfConnectingIp) ? cfConnectingIp[0] : cfConnectingIp.split(",")[0];
    const cleanCf = (cf ?? "").trim().replace(/^::ffff:/, "");
    if (cleanCf) return cleanCf;
  }
  if (trustProxy && forwardedFor) {
    const first = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor.split(",")[0];
    const clean = (first ?? "").trim().replace(/^::ffff:/, "");
    if (clean) return clean;
  }
  return (remoteAddress ?? "unknown").trim().replace(/^::ffff:/, "") || "unknown";
}

export function parseIpAllowlist(raw: string | undefined | null): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((s) => s.trim().replace(/^::ffff:/, ""))
      .filter(Boolean)
  );
}

// ---- Prototype Pollution & Injection / Scanner Probe Detector ----

const POISON_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function hasPrototypePollutionKey(obj: unknown, depth: number = 0): boolean {
  if (depth > 8 || obj === null || typeof obj !== "object") return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasPrototypePollutionKey(item, depth + 1));
  }
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (POISON_KEYS.has(key)) return true;
    if (hasPrototypePollutionKey((obj as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

const SCANNER_PATH_PATTERNS: RegExp[] = [
  /\/\.env/i,
  /\/\.git/i,
  /\/\.svn/i,
  /\/\.htaccess/i,
  /\/wp-(admin|login|content|includes|json)/i,
  /\/xmlrpc\.php/i,
  /\/phpmyadmin/i,
  /\/pma\b/i,
  /\/adminer/i,
  /\/cgi-bin/i,
  /\/actuator/i,
  /\/boaform/i,
  /\/shell/i,
  /\/vendor\/phpunit/i,
  /\/config\.(php|json|yml|yaml|bak|old)/i,
  /\/backup\.(sql|zip|tar|gz)/i,
  /\/server-status/i,
  /\.php$/i,
  /\.asp(x)?$/i,
  /\.jsp$/i,
];

const ATTACK_SIGNATURE_PATTERNS: RegExp[] = [
  /(\.\.[/\\]|%2e%2e|%00)/i,
  /(union\s+(all\s+)?select\b|select\s+.+\s+from\s+sqlite_master|;\s*drop\s+table\b|'\s*or\s+['"]?1['"]?\s*=\s*['"]?1|waitfor\s+delay|benchmark\s*\(|pg_sleep\s*\()/i,
  /(<script[\s>]|javascript:|vbscript:|on(error|load|mouseover|focus)\s*=|document\.cookie)/i,
  /(\$\{jndi:|%24%7bjndi:)/i,
];

export function detectSuspiciousRequest(
  pathname: string,
  rawUrl: string,
  body?: unknown
): { blocked: boolean; reason: string | null } {
  let decodedUrl = rawUrl;
  try {
    decodedUrl = decodeURIComponent(rawUrl);
  } catch {
    return { blocked: true, reason: "malformed_url_encoding" };
  }

  for (const re of SCANNER_PATH_PATTERNS) {
    if (re.test(pathname) || re.test(decodedUrl)) {
      return { blocked: true, reason: "scanner_recon_path" };
    }
  }
  for (const re of ATTACK_SIGNATURE_PATTERNS) {
    if (re.test(decodedUrl)) {
      return { blocked: true, reason: "injection_probe_url" };
    }
  }
  if (body !== undefined) {
    if (hasPrototypePollutionKey(body)) {
      return { blocked: true, reason: "prototype_pollution" };
    }
    try {
      const serialized = typeof body === "string" ? body : JSON.stringify(body);
      if (serialized && serialized.length <= 32_768) {
        for (const re of ATTACK_SIGNATURE_PATTERNS) {
          if (re.test(serialized)) {
            return { blocked: true, reason: "injection_probe_body" };
          }
        }
      }
    } catch {
      return { blocked: true, reason: "invalid_body_payload" };
    }
  }
  return { blocked: false, reason: null };
}

// ---- Per-IP Sliding Rate Limiter + Exponential Attack/Login Ban ----

interface IpRecord {
  windowStart: number;
  reqCount: number;
  authFailures: number;
  strikes: number;
  bannedUntil: number;
}

export class SecurityRateFirewall {
  private readonly records = new Map<string, IpRecord>();
  private readonly maxReqPerMinute: number;
  private readonly maxAuthFailures: number;

  constructor(options?: { maxReqPerMinute?: number; maxAuthFailures?: number }) {
    this.maxReqPerMinute = options?.maxReqPerMinute ?? 120;
    this.maxAuthFailures = options?.maxAuthFailures ?? 5;
  }

  private getOrCreate(ip: string, now: number): IpRecord {
    let rec = this.records.get(ip);
    if (!rec) {
      if (this.records.size > 4000) {
        for (const [k, v] of this.records) {
          if (v.bannedUntil < now && now - v.windowStart > 120_000) {
            this.records.delete(k);
          }
        }
      }
      rec = { windowStart: now, reqCount: 0, authFailures: 0, strikes: 0, bannedUntil: 0 };
      this.records.set(ip, rec);
    }
    return rec;
  }

  isBanned(ip: string, now: number = Date.now()): { banned: boolean; retryAfterSec: number } {
    const rec = this.records.get(ip);
    if (!rec || rec.bannedUntil <= now) return { banned: false, retryAfterSec: 0 };
    return { banned: true, retryAfterSec: Math.ceil((rec.bannedUntil - now) / 1000) };
  }

  consumeRequest(ip: string, now: number = Date.now()): { allowed: boolean; retryAfterSec: number } {
    const rec = this.getOrCreate(ip, now);
    if (rec.bannedUntil > now) {
      return { allowed: false, retryAfterSec: Math.ceil((rec.bannedUntil - now) / 1000) };
    }
    if (now - rec.windowStart >= 60_000) {
      rec.windowStart = now;
      rec.reqCount = 0;
    }
    rec.reqCount += 1;
    if (rec.reqCount > this.maxReqPerMinute) {
      rec.strikes += 1;
      const banMs = rec.strikes === 1 ? 5 * 60_000 : rec.strikes === 2 ? 30 * 60_000 : 24 * 60 * 60_000;
      rec.bannedUntil = now + banMs;
      return { allowed: false, retryAfterSec: Math.ceil(banMs / 1000) };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  recordAuthFailure(ip: string, now: number = Date.now()): { locked: boolean; retryAfterSec: number } {
    const rec = this.getOrCreate(ip, now);
    rec.authFailures += 1;
    if (rec.authFailures >= this.maxAuthFailures) {
      rec.authFailures = 0;
      rec.strikes += 1;
      const banMs =
        rec.strikes === 1
          ? 15 * 60_000
          : rec.strikes === 2
            ? 60 * 60_000
            : 24 * 60 * 60_000;
      rec.bannedUntil = now + banMs;
      return { locked: true, retryAfterSec: Math.ceil(banMs / 1000) };
    }
    return { locked: false, retryAfterSec: 0 };
  }

  recordProbeStrike(ip: string, now: number = Date.now()): { banned: boolean; banSeconds: number } {
    const rec = this.getOrCreate(ip, now);
    rec.strikes += 1;
    const banMs =
      rec.strikes === 1 ? 30 * 60_000 : rec.strikes === 2 ? 4 * 60 * 60_000 : 24 * 60 * 60_000;
    rec.bannedUntil = now + banMs;
    return { banned: true, banSeconds: Math.ceil(banMs / 1000) };
  }

  clearAuthFailures(ip: string): void {
    const rec = this.records.get(ip);
    if (rec) rec.authFailures = 0;
  }

  activeBanCount(now: number = Date.now()): number {
    let n = 0;
    for (const rec of this.records.values()) {
      if (rec.bannedUntil > now) n += 1;
    }
    return n;
  }
}

// ---- Stateful Revocable Founder Sessions (HMAC-SHA256 + UA Binding + Idle Timeout) ----

export interface ActiveFounderSession {
  sessionId: string;
  actor: string;
  uaHash: string;
  ipHash: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

export class FounderSessionManager {
  private readonly signingKey = crypto.randomBytes(32);
  private readonly sessions = new Map<string, ActiveFounderSession>();
  private readonly maxLifetimeMs: number;
  private readonly idleTimeoutMs: number;

  constructor(options?: { maxLifetimeMs?: number; idleTimeoutMs?: number }) {
    this.maxLifetimeMs = options?.maxLifetimeMs ?? 4 * 60 * 60 * 1000; // 4h hard lifetime
    this.idleTimeoutMs = options?.idleTimeoutMs ?? 30 * 60 * 1000; // 30m idle timeout
  }

  private hashUa(userAgent: string | undefined): string {
    return crypto
      .createHmac("sha256", this.signingKey)
      .update((userAgent ?? "").slice(0, 256))
      .digest("hex")
      .slice(0, 24);
  }

  issue(
    actor: string,
    userAgent: string | undefined,
    ipHash: string,
    now: number = Date.now()
  ): { token: string; session: ActiveFounderSession } {
    this.prune(now);
    const sessionId = crypto.randomBytes(24).toString("hex");
    const expiresAt = now + this.maxLifetimeMs;
    const session: ActiveFounderSession = {
      sessionId,
      actor,
      uaHash: this.hashUa(userAgent),
      ipHash,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
    };
    this.sessions.set(sessionId, session);
    const payload = `${sessionId}.${expiresAt}`;
    const sig = crypto.createHmac("sha256", this.signingKey).update(payload).digest("hex");
    return { token: `${payload}.${sig}`, session };
  }

  verify(
    rawCookieHeader: string | undefined,
    cookieName: string,
    userAgent: string | undefined,
    now: number = Date.now()
  ): ActiveFounderSession | null {
    if (!rawCookieHeader) return null;
    const match = new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`).exec(rawCookieHeader);
    if (!match) return null;
    let decoded = "";
    try {
      decoded = decodeURIComponent(match[1]);
    } catch {
      return null;
    }
    const parts = decoded.split(".");
    if (parts.length !== 3) return null;
    const [sessionId, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!sessionId || !Number.isFinite(exp) || now > exp) return null;

    const expectedSig = crypto
      .createHmac("sha256", this.signingKey)
      .update(`${sessionId}.${expStr}`)
      .digest("hex");
    if (!verifyAdminSecretTimingSafe(sig, expectedSig)) return null;

    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (now > session.expiresAt || now - session.lastSeenAt > this.idleTimeoutMs) {
      this.sessions.delete(sessionId);
      return null;
    }
    // Enforce browser User-Agent binding to block cross-device cookie theft/replay
    if (!verifyAdminSecretTimingSafe(session.uaHash, this.hashUa(userAgent))) {
      return null;
    }
    session.lastSeenAt = now;
    return session;
  }

  revoke(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  revokeAll(): number {
    const count = this.sessions.size;
    this.sessions.clear();
    return count;
  }

  activeCount(now: number = Date.now()): number {
    this.prune(now);
    return this.sessions.size;
  }

  private prune(now: number): void {
    for (const [id, s] of this.sessions) {
      if (now > s.expiresAt || now - s.lastSeenAt > this.idleTimeoutMs) {
        this.sessions.delete(id);
      }
    }
  }
}

// ---- RFC 6238 Authenticator App 2FA (TOTP, Zero Dependencies, Anti-Replay) ----

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]+/g, "");
  if (!clean) throw new Error("Empty Base32 secret.");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) throw new Error("Invalid Base32 character in ADMIN_TOTP_SECRET.");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(base32Secret: string, nowMs: number = Date.now(), stepSec: number = 30): string {
  const key = decodeBase32(base32Secret);
  const counter = Math.floor(nowMs / 1000 / stepSec);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(bin % 1_000_000).padStart(6, "0");
}

const usedTotpCodes = new Map<string, number>();

export function verifyTotpCode(
  base32Secret: string,
  providedCode: string,
  nowMs: number = Date.now()
): boolean {
  const cleaned = providedCode.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;

  // Prune expired replay guard entries (> 90s old)
  for (const [k, exp] of usedTotpCodes) {
    if (exp < nowMs) usedTotpCodes.delete(k);
  }
  if (usedTotpCodes.has(cleaned)) return false;

  for (const offsetSteps of [-1, 0, 1]) {
    const expected = generateTotpCode(base32Secret, nowMs + offsetSteps * 30_000);
    if (verifyAdminSecretTimingSafe(cleaned, expected)) {
      usedTotpCodes.set(cleaned, nowMs + 95_000);
      return true;
    }
  }
  return false;
}

export function clearTotpReplayCacheForTest(): void {
  usedTotpCodes.clear();
}

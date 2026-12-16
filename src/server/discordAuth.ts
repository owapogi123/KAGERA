import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";

export interface DiscordSessionUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

interface SignedSessionPayload extends DiscordSessionUser {
  exp: number;
}

const SESSION_COOKIE_NAME = "kagera_session";
const STATE_COOKIE_NAME = "kagera_oauth_state";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

function getSigningSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const oauthSecret = process.env.DISCORD_CLIENT_SECRET?.trim();
  if (oauthSecret) {
    return crypto.createHash("sha256").update(`kagera-session:${oauthSecret}`).digest("hex");
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export function isDiscordOAuthConfigured(): boolean {
  return Boolean(process.env.DISCORD_CLIENT_SECRET?.trim());
}

export function resolveDiscordRedirectUri(req: Request): string {
  const explicit = process.env.DISCORD_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const rawProto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim().toLowerCase();
  const proto = rawProto === "https" || req.protocol === "https" ? "https" : "http";
  const rawHost = (req.get("host") || `localhost:${process.env.PORT || 3000}`).trim();
  const safeHost = /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(rawHost)
    ? rawHost
    : `localhost:${process.env.PORT || 3000}`;
  return `${proto}://${safeHost}/api/auth/discord/callback`;
}

export function parseCookieHeader(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function signSessionToken(user: DiscordSessionUser, now: number = Date.now()): string {
  const payload: SignedSessionPayload = {
    ...user,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined,
  now: number = Date.now()
): DiscordSessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SignedSessionPayload;
    if (
      !parsed ||
      typeof parsed.id !== "string" ||
      !/^\d{15,22}$/.test(parsed.id) ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= now
    ) {
      return null;
    }
    return {
      id: parsed.id,
      username: typeof parsed.username === "string" ? parsed.username : "collector",
      displayName:
        typeof parsed.displayName === "string" && parsed.displayName.trim()
          ? parsed.displayName
          : parsed.username || "Collector",
      avatarUrl: typeof parsed.avatarUrl === "string" ? parsed.avatarUrl : null,
    };
  } catch {
    return null;
  }
}

export function getSessionUserFromRequest(req: Request): DiscordSessionUser | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

export function resolveRequestUserId(req: Request, fallbackUserId: string): string {
  const session = getSessionUserFromRequest(req);
  return session ? session.id : fallbackUserId;
}

function buildCookieString(name: string, value: string, maxAgeSeconds: number, isSecure: boolean): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function createDiscordAuthRouter(resolveClientId: () => string): Router {
  const router = Router();

  router.get("/auth/me", (req: Request, res: Response) => {
    const user = getSessionUserFromRequest(req);
    res.json({
      authenticated: Boolean(user),
      oauthConfigured: isDiscordOAuthConfigured(),
      user,
    });
  });

  router.get("/auth/discord", (req: Request, res: Response) => {
    if (!isDiscordOAuthConfigured()) {
      res.status(503).json({
        error:
          "Discord OAuth2 web login is not configured yet. Set DISCORD_CLIENT_SECRET and DISCORD_REDIRECT_URI in your .env file (matching your Discord Developer Portal OAuth2 Redirect URL).",
      });
      return;
    }

    const clientId = resolveClientId();
    const redirectUri = resolveDiscordRedirectUri(req);
    const state = crypto.randomBytes(18).toString("hex");
    const isSecure =
      process.env.NODE_ENV === "production" ||
      (req.headers["x-forwarded-proto"] as string | undefined)?.includes("https") === true;

    res.setHeader("Set-Cookie", buildCookieString(STATE_COOKIE_NAME, state, 600, isSecure));

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      redirect_uri: redirectUri,
      scope: "identify",
      state,
    });
    res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
  });

  router.get("/auth/discord/callback", async (req: Request, res: Response) => {
    const clientSecret = process.env.DISCORD_CLIENT_SECRET?.trim();
    if (!clientSecret) {
      res.redirect("/?auth_error=oauth_unconfigured");
      return;
    }

    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const cookies = parseCookieHeader(req.headers.cookie);
    const savedState = cookies[STATE_COOKIE_NAME] ?? "";

    const stateBuf = Buffer.from(state);
    const savedBuf = Buffer.from(savedState);
    if (
      !code ||
      !state ||
      !savedState ||
      stateBuf.length !== savedBuf.length ||
      !crypto.timingSafeEqual(stateBuf, savedBuf)
    ) {
      res.redirect("/?auth_error=invalid_state");
      return;
    }

    try {
      const clientId = resolveClientId();
      const redirectUri = resolveDiscordRedirectUri(req);

      const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
        }),
      });
      if (!tokenRes.ok) {
        res.redirect("/?auth_error=token_exchange_failed");
        return;
      }

      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        res.redirect("/?auth_error=missing_access_token");
        return;
      }

      const meRes = await fetch("https://discord.com/api/users/@me", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!meRes.ok) {
        res.redirect("/?auth_error=profile_fetch_failed");
        return;
      }

      const profile = (await meRes.json()) as {
        id: string;
        username: string;
        global_name?: string | null;
        avatar?: string | null;
      };

      const avatarUrl = profile.avatar
        ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png?size=128`
        : null;

      const sessionToken = signSessionToken({
        id: profile.id,
        username: profile.username,
        displayName: profile.global_name?.trim() || profile.username,
        avatarUrl,
      });

      const isSecure =
        process.env.NODE_ENV === "production" ||
        (req.headers["x-forwarded-proto"] as string | undefined)?.includes("https") === true;

      res.setHeader("Set-Cookie", [
        buildCookieString(SESSION_COOKIE_NAME, sessionToken, Math.floor(SESSION_TTL_MS / 1000), isSecure),
        buildCookieString(STATE_COOKIE_NAME, "", 0, isSecure),
      ]);
      res.redirect("/");
    } catch {
      res.redirect("/?auth_error=oauth_exception");
    }
  });

  router.post("/auth/logout", (req: Request, res: Response) => {
    const isSecure =
      process.env.NODE_ENV === "production" ||
      (req.headers["x-forwarded-proto"] as string | undefined)?.includes("https") === true;
    res.setHeader("Set-Cookie", buildCookieString(SESSION_COOKIE_NAME, "", 0, isSecure));
    res.json({ ok: true });
  });

  return router;
}

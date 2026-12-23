import type { Request, Response } from "express";

const MAX_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB cap
const MAX_REDIRECTS = 2;
const UPSTREAM_TIMEOUT_MS = 10_000;

export const ALLOWED_IMAGE_BASE_DOMAINS = [
  "myanimelist.net",
  "anilist.co",
  "anili.st",
  "donmai.us",
  "safebooru.org",
  "wikia.nocookie.net",
  "imgur.com",
  "weserv.nl",
  "wsrv.nl",
  "cdn.jsdelivr.net",
  "cdn.discordapp.com",
  "media.discordapp.net",
] as const;

const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  if (!lower) return true;
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  // Block IPv4 and IPv6 literals outright
  if (IPV4_PATTERN.test(lower) || lower.includes(":") || lower.startsWith("[")) {
    return true;
  }
  return false;
}

function isAllowedAnimeImageHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  if (isDisallowedHostname(lower)) return false;
  return ALLOWED_IMAGE_BASE_DOMAINS.some(
    (domain) => lower === domain || lower.endsWith(`.${domain}`)
  );
}

export function validateProxyTargetUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "Invalid image URL parameter." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Malformed image URL." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only http and https image URLs are allowed." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Embedded credentials are not allowed in image URLs." };
  }

  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    return { ok: false, error: "Non-standard ports are not allowed in image URLs." };
  }

  if (!isAllowedAnimeImageHost(parsed.hostname)) {
    return { ok: false, error: "Image host is not in the verified anime art CDN allowlist." };
  }

  return { ok: true, url: parsed };
}

async function fetchAllowlistedImage(initialUrl: URL): Promise<globalThis.Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const upstream = await fetch(currentUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
        "User-Agent": "KageraCardStudio/1.0",
      },
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) {
        throw new Error("Upstream image redirect could not be followed safely.");
      }
      const nextUrlStr = new URL(location, currentUrl).toString();
      const validated = validateProxyTargetUrl(nextUrlStr);
      if (!validated.ok) {
        throw new Error(validated.error);
      }
      currentUrl = validated.url;
      continue;
    }

    return upstream;
  }

  throw new Error("Too many image redirects.");
}

export async function handleImageProxyRequest(req: Request, res: Response): Promise<void> {
  const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
  const validation = validateProxyTargetUrl(rawUrl);
  if (!validation.ok) {
    res.status(400).json({ error: validation.error });
    return;
  }

  try {
    const upstream = await fetchAllowlistedImage(validation.url);
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).json({
        error: `Upstream image server responded with status ${upstream.status}.`,
      });
      return;
    }

    const contentType = (upstream.headers.get("content-type") ?? "").toLowerCase();
    const mimeType = contentType.split(";")[0]?.trim() ?? "";
    if (!mimeType.startsWith("image/") || mimeType === "image/svg+xml") {
      res.status(415).json({ error: "Upstream response is not a supported raster image." });
      return;
    }

    const contentLengthHeader = upstream.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredBytes = Number(contentLengthHeader);
      if (Number.isFinite(declaredBytes) && declaredBytes > MAX_IMAGE_BYTES) {
        res.status(413).json({ error: "Image exceeds maximum allowed size." });
        return;
      }
    }

    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: "Image exceeds maximum allowed size." });
      return;
    }

    res.setHeader("Content-Type", mimeType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.status(200).send(Buffer.from(arrayBuffer));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to proxy image.";
    res.status(502).json({ error: message });
  }
}

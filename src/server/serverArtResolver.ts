import { type Image, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs/promises";
import path from "node:path";
import { getCharacterById } from "../web/data/characters";
import { DEFAULT_ART_CROP, type ArtCropConfig } from "../web/engine/cardLayout";
import { resolveCharacterArtCrop, resolveCharacterArtUrl } from "../web/engine/gacha";
import type { KageraDatabase } from "./db";
import { DEFAULT_PLAYER_ID, updateRosterArtTx } from "./economyService";
import { validateProxyTargetUrl } from "./imageProxy";

const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_DATA_URL_BYTES = 6 * 1024 * 1024;
const REMOTE_TIMEOUT_MS = 9_000;
const PUBLIC_DIR = path.resolve(process.cwd(), "public");

export interface LoadedNodeArtwork {
  image: Image;
  width: number;
  height: number;
  isTransparent: boolean;
}

const imageCache = new Map<string, LoadedNodeArtwork>();
const MAX_IMAGE_CACHE = 20;

const ANILIST_CHARACTER_QUERY = `
  query ($search: String) {
    Character(search: $search) {
      id
      name { full }
      image { large }
    }
  }
`;

function detectNodeImageTransparency(image: Image): boolean {
  try {
    const probeSize = 32;
    const probe = createCanvas(probeSize, probeSize);
    const pctx = probe.getContext("2d");
    pctx.clearRect(0, 0, probeSize, probeSize);
    pctx.drawImage(image, 0, 0, probeSize, probeSize);
    const data = pctx.getImageData(0, 0, probeSize, probeSize).data;

    let transparentPerimeter = 0;
    let totalPerimeter = 0;
    for (let x = 0; x < probeSize; x++) {
      for (const y of [0, 1, probeSize - 2, probeSize - 1]) {
        totalPerimeter++;
        if (data[(y * probeSize + x) * 4 + 3] < 210) transparentPerimeter++;
      }
    }
    for (let y = 2; y < probeSize - 2; y++) {
      for (const x of [0, 1, probeSize - 2, probeSize - 1]) {
        totalPerimeter++;
        if (data[(y * probeSize + x) * 4 + 3] < 210) transparentPerimeter++;
      }
    }
    return transparentPerimeter / Math.max(1, totalPerimeter) >= 0.25;
  } catch {
    return false;
  }
}

async function fetchVerifiedRemoteImageBuffer(rawUrl: string): Promise<Buffer | null> {
  const validated = validateProxyTargetUrl(rawUrl);
  if (!validated.ok) return null;

  let currentUrl = validated.url;
  for (let hop = 0; hop <= 2; hop++) {
    const res = await fetch(currentUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
      headers: {
        Accept: "image/webp,image/png,image/jpeg,*/*;q=0.8",
        "User-Agent": "KageraDiscordBot/1.0",
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || hop === 2) return null;
      const next = validateProxyTargetUrl(new URL(loc, currentUrl).toString());
      if (!next.ok) return null;
      currentUrl = next.url;
      continue;
    }

    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    const mime = ct.split(";")[0]?.trim() ?? "";
    if (!mime.startsWith("image/") || mime === "image/svg+xml") return null;

    const declaredLen = Number(res.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLen) && declaredLen > MAX_REMOTE_IMAGE_BYTES) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_REMOTE_IMAGE_BYTES) return null;
    return buf;
  }
  return null;
}

export async function loadSafeNodeImage(rawUrl: string): Promise<LoadedNodeArtwork | null> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const cached = imageCache.get(trimmed);
  if (cached) {
    // Refresh LRU order so hot portraits stay cached within 512MB RAM budget
    imageCache.delete(trimmed);
    imageCache.set(trimmed, cached);
    return cached;
  }

  let buffer: Buffer | null = null;

  try {
    if (
      trimmed.startsWith("/portraits/") ||
      trimmed.startsWith("/assets/") ||
      trimmed.startsWith("/brand/")
    ) {
      const relative = trimmed.replace(/^\/+/, "");
      const resolved = path.resolve(PUBLIC_DIR, relative);
      if (!resolved.startsWith(PUBLIC_DIR + path.sep)) {
        return null;
      }
      buffer = await fs.readFile(resolved);
    } else if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) {
      const commaIdx = trimmed.indexOf(",");
      if (commaIdx < 0) return null;
      const base64Part = trimmed.slice(commaIdx + 1);
      const estimatedBytes = Math.ceil((base64Part.length * 3) / 4);
      if (estimatedBytes > MAX_DATA_URL_BYTES) return null;
      buffer = Buffer.from(base64Part, "base64");
    } else if (/^https?:\/\//i.test(trimmed)) {
      buffer = await fetchVerifiedRemoteImageBuffer(trimmed);
    }
  } catch {
    return null;
  }

  if (!buffer || buffer.byteLength === 0) return null;

  try {
    const image = await loadImage(buffer);
    const width = image.width;
    const height = image.height;
    if (width <= 0 || height <= 0) return null;

    const loaded: LoadedNodeArtwork = {
      image,
      width,
      height,
      isTransparent: detectNodeImageTransparency(image),
    };

    if (imageCache.size >= MAX_IMAGE_CACHE) {
      const oldest = imageCache.keys().next().value;
      if (oldest) imageCache.delete(oldest);
    }
    imageCache.set(trimmed, loaded);
    return loaded;
  } catch {
    return null;
  }
}

async function fetchAniListCharacterArt(name: string): Promise<string | null> {
  try {
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "KageraDiscordBot/1.0",
      },
      body: JSON.stringify({
        query: ANILIST_CHARACTER_QUERY,
        variables: { search: name },
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: { Character?: { image?: { large?: string } } };
    };
    const url = json.data?.Character?.image?.large ?? "";
    if (!url || /default\.jpg/i.test(url)) return null;
    return validateProxyTargetUrl(url).ok ? url : null;
  } catch {
    return null;
  }
}

async function fetchJikanCharacterArt(name: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://api.jikan.moe/v4/characters?q=${encodeURIComponent(name)}&limit=3`,
      {
        signal: AbortSignal.timeout(5000),
        headers: { Accept: "application/json", "User-Agent": "KageraDiscordBot/1.0" },
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: Array<{ images?: { jpg?: { image_url?: string }; webp?: { image_url?: string } } }>;
    };
    const first = json.data?.[0];
    const url = first?.images?.jpg?.image_url || first?.images?.webp?.image_url || "";
    if (!url || /questionmark/i.test(url)) return null;
    return validateProxyTargetUrl(url).ok ? url : null;
  } catch {
    return null;
  }
}

/**
 * Resolves the character's artwork URL & saved crop/focus for server-side rendering.
 * Priority: per-card customPortraitUrl -> user/shared SQLite roster_art -> bundled local portrait
 * -> live zero-AI multi-source lookup (AniList + Jikan MAL), persisted to kagera.db when verified loadable.
 */
export async function resolveAndLoadServerCardArtwork(
  db: KageraDatabase,
  characterId: string,
  rosterArtUrls: Readonly<Record<string, string>>,
  rosterArtCrops: Readonly<Record<string, ArtCropConfig>>,
  customPortraitUrl?: string,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<{ artwork: LoadedNodeArtwork | null; crop: ArtCropConfig; effectiveUrl: string }> {
  const crop = resolveCharacterArtCrop(characterId, rosterArtCrops) ?? { ...DEFAULT_ART_CROP };
  const bundledUrl = getCharacterById(characterId).portraitUrl;
  let effectiveUrl = resolveCharacterArtUrl(characterId, rosterArtUrls, customPortraitUrl);
  if (
    !customPortraitUrl &&
    bundledUrl.startsWith("/portraits/") &&
    /^https?:\/\/[^/]*(anilist\.co|myanimelist\.net)\//i.test(effectiveUrl)
  ) {
    effectiveUrl = bundledUrl;
  }
  let artwork = effectiveUrl ? await loadSafeNodeImage(effectiveUrl) : null;

  if (!artwork && options.allowRemoteAutoFetch !== false) {
    const char = getCharacterById(characterId);
    const candidates: Array<() => Promise<string | null>> = [
      () => fetchAniListCharacterArt(char.name),
      () => fetchJikanCharacterArt(char.name),
      () => fetchJikanCharacterArt(`${char.name} ${char.series}`),
    ];

    for (const fetchCandidate of candidates) {
      const candidateUrl = await fetchCandidate();
      if (!candidateUrl || candidateUrl === effectiveUrl) continue;
      const loaded = await loadSafeNodeImage(candidateUrl);
      if (loaded) {
        effectiveUrl = candidateUrl;
        artwork = loaded;
        try {
          updateRosterArtTx(db, DEFAULT_PLAYER_ID, characterId, candidateUrl);
        } catch {
          // Non-fatal cache write failure
        }
        break;
      }
    }
  }

  return { artwork, crop, effectiveUrl };
}

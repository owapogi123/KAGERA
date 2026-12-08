export type ArtSourceId = "jikan" | "anilist" | "safebooru";

export interface AnimeArtResult {
  id: string;
  url: string;
  thumbnailUrl: string;
  source: ArtSourceId;
  sourceLabel: string;
  title: string;
  subtitle?: string;
  width?: number;
  height?: number;
  score?: number;
}

export interface MultiSourceSearchResult {
  query: string;
  jikan: AnimeArtResult[];
  anilist: AnimeArtResult[];
  safebooru: AnimeArtResult[];
  errors: Partial<Record<ArtSourceId, string>>;
}

export interface SafebooruPostLike {
  id?: number;
  rating?: string;
  score?: number;
  tag_string?: string;
  tag_string_artist?: string;
  tag_string_character?: string;
  file_url?: string;
  large_file_url?: string;
  preview_file_url?: string;
  image_width?: number;
  image_height?: number;
}

const AI_FORBIDDEN_TAG_PATTERNS = [
  "ai-generated",
  "ai_generated",
  "ai-assisted",
  "ai_assisted",
  "stable_diffusion",
  "novelai",
  "midjourney",
  "nijijourney",
  "dall-e",
  "dall_e",
  "naidiffusion",
  "anything_v3",
  "bing_image_creator",
];

const RASTER_IMAGE_EXT = /\.(?:jpe?g|png|webp)(?:\?.*)?$/i;

const PROXY_ALLOWLISTED_DOMAINS = [
  "myanimelist.net",
  "anilist.co",
  "anili.st",
  "donmai.us",
  "safebooru.org",
  "wikia.nocookie.net",
  "imgur.com",
];

const SOURCE_TIMEOUT_MS = 7_500;
const searchCache = new Map<string, MultiSourceSearchResult>();

/**
 * Converts a character search string into a Danbooru/Safebooru underscore tag.
 * Example: "Toji Fushiguro" -> "toji_fushiguro"
 */
export function toDanbooruCharacterTag(query: string): string {
  return query
    .trim()
    .toLowerCase()
    .replace(/['’"`]/g, "")
    .replace(/[^a-z0-9()_\s-]/g, " ")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Strictly verifies a Safebooru/Danbooru post is general-rated, raster image,
 * and completely free of AI-generated / AI-assisted tags.
 */
export function isNonAiSafebooruPost(post: SafebooruPostLike): boolean {
  if (!post || post.rating !== "g") return false;
  const targetUrl = post.large_file_url || post.file_url || "";
  if (!targetUrl || !RASTER_IMAGE_EXT.test(targetUrl)) return false;

  const tags = (post.tag_string ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  for (const tag of tags) {
    if (AI_FORBIDDEN_TAG_PATTERNS.some((blocked) => tag === blocked || tag.includes(blocked))) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether a remote image URL is hosted on a verified anime CDN that
 * should route through the same-origin `/api/image-proxy` for guaranteed CORS-free canvas access.
 */
export function isAllowlistedProxyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    return PROXY_ALLOWLISTED_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
  } catch {
    return false;
  }
}

/**
 * Returns a same-origin CORS-safe URL for allowlisted external anime CDNs so
 * HTML5 Canvas `getImageData()` (Painterly Matte pass) and 3x PNG export never taint.
 */
export function toCorsSafeImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") || trimmed.startsWith("data:")) return trimmed;
  if (isAllowlistedProxyUrl(trimmed)) {
    return `/api/image-proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

function isPlaceholderPortrait(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes("questionmark_23") ||
    lower.includes("apple-touch-icon") ||
    lower.endsWith("/default.jpg") ||
    lower.endsWith("/default.png")
  );
}

/**
 * Picks the highest-quality official or human-drawn portrait from multi-source results
 * for 1-click Auto-Fetch. Prefers AniList/Jikan official art, then top-voted human Safebooru art.
 */
export function pickBestOfficialArt(results: MultiSourceSearchResult): AnimeArtResult | null {
  const allCandidates = [...results.anilist, ...results.jikan, ...results.safebooru];
  for (const item of allCandidates) {
    if (item.url && !isPlaceholderPortrait(item.url)) {
      return item;
    }
  }
  return null;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = SOURCE_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  const externalSignal = init.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (timedOut || (err instanceof Error && err.name === "AbortError")) {
      throw new Error("Timed out");
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

interface JikanSearchResponse {
  data?: Array<{
    mal_id: number;
    name: string;
    images?: {
      jpg?: { image_url?: string };
      webp?: { image_url?: string };
    };
  }>;
}

interface JikanPicturesResponse {
  data?: Array<{
    jpg?: { image_url?: string };
  }>;
}

/**
 * Source 1: Jikan API (MyAnimeList Official Art)
 * Queries `/v4/characters?q={name}&limit=5`, then `/v4/characters/{mal_id}/pictures`.
 */
export async function searchJikanOfficialArt(
  query: string,
  signal?: AbortSignal
): Promise<AnimeArtResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const searchUrl = `https://api.jikan.moe/v4/characters?q=${encodeURIComponent(trimmed)}&limit=5`;
  const searchJson = await fetchJsonWithTimeout<JikanSearchResponse>(
    searchUrl,
    { headers: { Accept: "application/json" }, signal },
    SOURCE_TIMEOUT_MS
  );

  const chars = searchJson.data ?? [];
  if (chars.length === 0) return [];

  const seenUrls = new Set<string>();
  const results: AnimeArtResult[] = [];

  const addResult = (url: string | undefined, title: string, idSuffix: string) => {
    if (!url || seenUrls.has(url) || isPlaceholderPortrait(url)) return;
    seenUrls.add(url);
    results.push({
      id: `jikan-${idSuffix}`,
      url,
      thumbnailUrl: toCorsSafeImageUrl(url),
      source: "jikan",
      sourceLabel: "MyAnimeList Official",
      title,
      subtitle: "Official MAL Portrait",
    });
  };

  // Primary character's full official picture gallery
  const primary = chars[0];
  addResult(
    primary.images?.jpg?.image_url || primary.images?.webp?.image_url,
    primary.name,
    `${primary.mal_id}-main`
  );

  try {
    const picUrl = `https://api.jikan.moe/v4/characters/${primary.mal_id}/pictures`;
    const picJson = await fetchJsonWithTimeout<JikanPicturesResponse>(
      picUrl,
      { headers: { Accept: "application/json" }, signal },
      SOURCE_TIMEOUT_MS
    );
    const pics = picJson.data ?? [];
    pics.slice(0, 10).forEach((p, idx) => {
      addResult(p.jpg?.image_url, primary.name, `${primary.mal_id}-pic-${idx}`);
    });
  } catch {
    // Keep main portraits from character search even if /pictures throttles
  }

  // Also include main portraits from top remaining MAL matches for broader discovery
  for (const c of chars.slice(1, 5)) {
    addResult(
      c.images?.jpg?.image_url || c.images?.webp?.image_url,
      c.name,
      `${c.mal_id}-alt`
    );
  }

  return results;
}

interface AniListGraphQLResponse {
  data?: {
    Page?: {
      characters?: Array<{
        id: number;
        name?: { full?: string };
        image?: { large?: string; medium?: string };
        media?: {
          nodes?: Array<{
            title?: { english?: string | null; romaji?: string | null };
          }>;
        };
      }>;
    };
  };
}

/**
 * Source 2: AniList GraphQL API
 * Queries crisp, high-resolution official character renders.
 */
export async function searchAniListArt(
  query: string,
  signal?: AbortSignal
): Promise<AnimeArtResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const gql = `
    query ($search: String) {
      Page(page: 1, perPage: 8) {
        characters(search: $search, sort: FAVOURITES_DESC) {
          id
          name { full }
          image { large medium }
          media(perPage: 1, sort: POPULARITY_DESC) {
            nodes {
              title { english romaji }
            }
          }
        }
      }
    }
  `;

  const runAniListQuery = async (term: string): Promise<AnimeArtResult[]> => {
    const json = await fetchJsonWithTimeout<AniListGraphQLResponse>(
      "https://graphql.anilist.co",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ query: gql, variables: { search: term } }),
        signal,
      },
      SOURCE_TIMEOUT_MS
    );

    const chars = json.data?.Page?.characters ?? [];
    const results: AnimeArtResult[] = [];
    const seen = new Set<string>();

    for (const c of chars) {
      const url = c.image?.large || c.image?.medium || "";
      if (!url || seen.has(url) || isPlaceholderPortrait(url)) continue;
      seen.add(url);
      const mediaTitle =
        c.media?.nodes?.[0]?.title?.english ||
        c.media?.nodes?.[0]?.title?.romaji ||
        "AniList Official";
      results.push({
        id: `anilist-${c.id}`,
        url,
        thumbnailUrl: toCorsSafeImageUrl(url),
        source: "anilist",
        sourceLabel: "AniList",
        title: c.name?.full || term,
        subtitle: mediaTitle,
      });
    }

    // Prioritize direct name matches (e.g., searching "Sukuna" puts Sukuna ahead of Yuji Itadori)
    const lowerTerm = term.toLowerCase();
    return results.sort((a, b) => {
      const aExact = a.title.toLowerCase() === lowerTerm ? 2 : a.title.toLowerCase().includes(lowerTerm) ? 1 : 0;
      const bExact = b.title.toLowerCase() === lowerTerm ? 2 : b.title.toLowerCase().includes(lowerTerm) ? 1 : 0;
      return bExact - aExact;
    });
  };

  const primaryResults = await runAniListQuery(trimmed);
  if (primaryResults.length > 0) return primaryResults;

  // Fallback for multi-word names indexed by single name on AniList (e.g., "Ryomen Sukuna" -> "Sukuna")
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    return runAniListQuery(tokens[tokens.length - 1]);
  }
  return [];
}

interface ServerSafebooruResponse {
  items?: Array<{
    id: string;
    url: string;
    previewUrl: string;
    title: string;
    subtitle: string;
    width?: number;
    height?: number;
    score?: number;
  }>;
}

/**
 * Source 3: Safebooru / Danbooru API (Human-Drawn & Official Art Only, AI strictly excluded)
 * Routed through same-origin `/api/art-search/safebooru` to avoid browser CORS blocks cleanly.
 */
export async function searchSafebooruHumanArt(
  query: string,
  signal?: AbortSignal
): Promise<AnimeArtResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const apiUrl = `/api/art-search/safebooru?q=${encodeURIComponent(trimmed)}`;
  const data = await fetchJsonWithTimeout<ServerSafebooruResponse>(
    apiUrl,
    { headers: { Accept: "application/json" }, signal },
    SOURCE_TIMEOUT_MS
  );

  const items = data.items ?? [];
  return items.map((item) => ({
    id: item.id,
    url: item.url,
    thumbnailUrl: toCorsSafeImageUrl(item.previewUrl || item.url),
    source: "safebooru",
    sourceLabel: "Top Artist Illustrations",
    title: item.title,
    subtitle: item.subtitle,
    width: item.width,
    height: item.height,
    score: item.score,
  }));
}

/**
 * Simultaneously queries Jikan (MAL), AniList GraphQL, and Safebooru/Danbooru
 * for authentic official or human-drawn anime art (strictly zero AI art).
 */
export async function searchAllAnimeArtSources(
  query: string,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<MultiSourceSearchResult> {
  const normalized = query.trim();
  const cacheKey = normalized.toLowerCase();

  if (!options?.forceRefresh) {
    const cached = searchCache.get(cacheKey);
    if (cached) return cached;
  }

  const [jikanRes, anilistRes, safebooruRes] = await Promise.allSettled([
    searchJikanOfficialArt(normalized, options?.signal),
    searchAniListArt(normalized, options?.signal),
    searchSafebooruHumanArt(normalized, options?.signal),
  ]);

  const errors: Partial<Record<ArtSourceId, string>> = {};

  const jikan =
    jikanRes.status === "fulfilled"
      ? jikanRes.value
      : ((errors.jikan = jikanRes.reason instanceof Error ? jikanRes.reason.message : "Unavailable"),
        []);

  const anilist =
    anilistRes.status === "fulfilled"
      ? anilistRes.value
      : ((errors.anilist =
          anilistRes.reason instanceof Error ? anilistRes.reason.message : "Unavailable"),
        []);

  const safebooru =
    safebooruRes.status === "fulfilled"
      ? safebooruRes.value
      : ((errors.safebooru =
          safebooruRes.reason instanceof Error ? safebooruRes.reason.message : "Unavailable"),
        []);

  const combined: MultiSourceSearchResult = {
    query: normalized,
    jikan,
    anilist,
    safebooru,
    errors,
  };

  if (jikan.length > 0 || anilist.length > 0 || safebooru.length > 0) {
    searchCache.set(cacheKey, combined);
  }

  return combined;
}

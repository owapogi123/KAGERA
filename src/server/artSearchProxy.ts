import type { Request, Response } from "express";

const AI_BLOCKED_TAGS = [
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

const RASTER_EXT = /\.(?:jpe?g|png|webp)(?:\?.*)?$/i;

export interface NormalizedSafebooruItem {
  id: string;
  url: string;
  previewUrl: string;
  title: string;
  subtitle: string;
  width?: number;
  height?: number;
  score?: number;
}

function toTag(query: string): string {
  return query
    .trim()
    .toLowerCase()
    .replace(/['’"`]/g, "")
    .replace(/[^a-z0-9()_\s-]/g, " ")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function hasBlockedAiTag(tagString: string): boolean {
  const tags = tagString.toLowerCase().split(/\s+/).filter(Boolean);
  return tags.some((t) => AI_BLOCKED_TAGS.some((b) => t === b || t.includes(b)));
}

function buildCandidateTags(query: string): string[] {
  const base = toTag(query);
  if (!base) return [];
  const candidates = [base];
  const parts = base.split("_").filter(Boolean);
  if (parts.length === 2) {
    // Japanese character tags frequently use surname_given order (e.g., fushiguro_toji, gojou_satoru)
    candidates.push(`${parts[1]}_${parts[0]}`);
    candidates.push(parts[1]);
    candidates.push(parts[0]);
  }
  return Array.from(new Set(candidates));
}

async function fetchJsonSafely<T>(url: string, timeoutMs = 5500): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: "application/json",
        "User-Agent": "KageraCardStudio/1.0",
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    if (!ct.includes("json")) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface DonmaiPost {
  id?: number;
  rating?: string;
  score?: number;
  tag_string?: string;
  tag_string_artist?: string;
  file_url?: string;
  large_file_url?: string;
  preview_file_url?: string;
  image_width?: number;
  image_height?: number;
}

interface SafebooruOrgPost {
  id?: number;
  rating?: string;
  score?: number;
  tags?: string;
  file_url?: string;
  sample_url?: string;
  preview_url?: string;
  width?: number;
  height?: number;
}

async function queryDonmaiSafebooru(
  query: string,
  tag: string
): Promise<NormalizedSafebooruItem[]> {
  const url = `https://safebooru.donmai.us/posts.json?tags=${encodeURIComponent(
    tag
  )}+rating:general+-ai_generated+-ai-generated+order:score&limit=12`;
  const posts = await fetchJsonSafely<DonmaiPost[]>(url, 4500);
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const items: NormalizedSafebooruItem[] = [];
  const seen = new Set<string>();
  for (const post of posts) {
    if (post.rating !== "g") continue;
    if (hasBlockedAiTag(post.tag_string ?? "")) continue;
    const fullUrl = post.large_file_url || post.file_url || "";
    if (!fullUrl || !RASTER_EXT.test(fullUrl) || seen.has(fullUrl)) continue;
    seen.add(fullUrl);
    const artist = (post.tag_string_artist ?? "").split(/\s+/).filter(Boolean)[0];
    items.push({
      id: `donmai-${post.id ?? items.length}`,
      url: fullUrl,
      previewUrl: post.preview_file_url || fullUrl,
      title: artist ? `Art by ${artist.replace(/_/g, " ")}` : query,
      subtitle: typeof post.score === "number" ? `Score ${post.score} · Human Art` : "Human Art",
      width: post.image_width,
      height: post.image_height,
      score: post.score,
    });
  }
  return items;
}

async function querySafebooruOrg(
  query: string,
  tag: string
): Promise<NormalizedSafebooruItem[]> {
  const url = `https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&tags=${encodeURIComponent(
    `${tag} -ai_generated -ai-generated sort:score:desc`
  )}&limit=18`;
  const posts = await fetchJsonSafely<SafebooruOrgPost[]>(url, 5500);
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const items: NormalizedSafebooruItem[] = [];
  const seen = new Set<string>();
  for (const post of posts) {
    const rating = (post.rating ?? "").toLowerCase();
    if (rating && rating !== "general" && rating !== "safe") continue;
    if (hasBlockedAiTag(post.tags ?? "")) continue;

    // Prefer crisp sample_url (portrait/full-art JPEG) or file_url
    const fullUrl = post.sample_url || post.file_url || "";
    if (!fullUrl || !RASTER_EXT.test(fullUrl) || seen.has(fullUrl)) continue;
    seen.add(fullUrl);

    items.push({
      id: `safebooru-org-${post.id ?? items.length}`,
      url: fullUrl,
      previewUrl: post.preview_url || fullUrl,
      title: query,
      subtitle:
        typeof post.score === "number" && post.score > 0
          ? `Score ${post.score} · Safebooru`
          : "Safebooru Human Art",
      width: post.width,
      height: post.height,
      score: post.score,
    });
    if (items.length >= 12) break;
  }
  return items;
}

export async function handleSafebooruSearchRequest(req: Request, res: Response): Promise<void> {
  const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!rawQuery || rawQuery.length > 120) {
    res.status(400).json({ error: "Provide a valid character query." });
    return;
  }

  const candidateTags = buildCandidateTags(rawQuery);
  if (candidateTags.length === 0) {
    res.status(200).json({ items: [] });
    return;
  }

  // 1. Primary: Safebooru / Danbooru API (safebooru.donmai.us)
  const donmaiItems = await queryDonmaiSafebooru(rawQuery, candidateTags[0]);
  if (donmaiItems.length > 0) {
    res.setHeader("Cache-Control", "public, max-age=1800");
    res.status(200).json({ items: donmaiItems });
    return;
  }

  // 2. Fallback: Safebooru.org public JSON API (tries exact tag, reversed surname_given, etc., strictly zero AI)
  for (const tag of candidateTags) {
    const orgItems = await querySafebooruOrg(rawQuery, tag);
    if (orgItems.length > 0) {
      res.setHeader("Cache-Control", "public, max-age=1800");
      res.status(200).json({ items: orgItems });
      return;
    }
  }

  res.status(200).json({ items: [] });
}

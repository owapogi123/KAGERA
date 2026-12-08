import type { DatabaseSync } from "node:sqlite";
import type { DropCard } from "./render";

export const CODE_CHARS = "abcdefghjkmnpqrstuvwxyz23456789";
export const DROP_TTL_MS = 60_000;

export interface CollectionCard {
  code: string;
  print_number: number;
  condition: number;
  name: string;
  series: string;
  wishlist_count: number;
}

export interface CharacterSummary {
  id: number;
  name: string;
  series: string;
  total_prints: number;
  wishlist_count: number;
  is_wishlisted: number;
}

export interface WishlistEntry {
  character_id: number;
  name: string;
  series: string;
  total_prints: number;
  wishlist_count: number;
  added_at: number;
}

export interface DropSession {
  id: string;
  cards: DropCard[];
  imageBuffer: Buffer;
  claimed: Set<number>;
  createdAt: number;
  expiresAt: number;
}

export function generateCode(randomFn: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(randomFn() * CODE_CHARS.length);
    code += CODE_CHARS[Math.min(Math.max(idx, 0), CODE_CHARS.length - 1)];
  }
  return code;
}

export function ensureUser(database: DatabaseSync, userId: string): void {
  database.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (?)").run(userId);
}

export function getCharacterWishlistCount(database: DatabaseSync, characterId: number): number {
  const row = database
    .prepare("SELECT COUNT(*) as count FROM wishlists WHERE character_id = ?")
    .get(characterId) as { count: number };
  return row.count;
}

export function listCharacters(database: DatabaseSync, userId: string): CharacterSummary[] {
  return database
    .prepare(
      `SELECT
         ch.id,
         ch.name,
         ch.series,
         ch.total_prints,
         (SELECT COUNT(*) FROM wishlists w WHERE w.character_id = ch.id) AS wishlist_count,
         EXISTS(SELECT 1 FROM wishlists w2 WHERE w2.character_id = ch.id AND w2.user_id = ?) AS is_wishlisted
       FROM characters ch
       ORDER BY wishlist_count DESC, ch.name ASC`
    )
    .all(userId) as unknown as CharacterSummary[];
}

export function findCharacterByQuery(
  database: DatabaseSync,
  query: string
): { id: number; name: string; series: string; total_prints: number } | undefined {
  const trimmed = query.trim();
  if (!trimmed) return undefined;

  const exact = database
    .prepare("SELECT id, name, series, total_prints FROM characters WHERE LOWER(name) = LOWER(?)")
    .get(trimmed) as { id: number; name: string; series: string; total_prints: number } | undefined;
  if (exact) return exact;

  const partial = database
    .prepare(
      `SELECT id, name, series, total_prints
       FROM characters
       WHERE LOWER(name) LIKE LOWER(?) OR LOWER(series) LIKE LOWER(?)
       ORDER BY LENGTH(name) ASC
       LIMIT 1`
    )
    .get(`%${trimmed}%`, `%${trimmed}%`) as
    | { id: number; name: string; series: string; total_prints: number }
    | undefined;
  return partial;
}

export type WishlistMutationResult =
  | {
      ok: true;
      alreadyPresent?: boolean;
      character: { id: number; name: string; series: string };
      wishlistCount: number;
    }
  | { ok: false; reason: "empty_query" | "not_found" | "not_in_wishlist" };

export function addToWishlist(
  database: DatabaseSync,
  userId: string,
  query: string,
  now: number = Date.now()
): WishlistMutationResult {
  if (!query.trim()) {
    return { ok: false, reason: "empty_query" };
  }
  const character = findCharacterByQuery(database, query);
  if (!character) {
    return { ok: false, reason: "not_found" };
  }

  ensureUser(database, userId);
  const existing = database
    .prepare("SELECT 1 as found FROM wishlists WHERE user_id = ? AND character_id = ?")
    .get(userId, character.id) as { found: number } | undefined;

  if (!existing) {
    database
      .prepare("INSERT INTO wishlists (user_id, character_id, added_at) VALUES (?, ?, ?)")
      .run(userId, character.id, now);
  }

  return {
    ok: true,
    alreadyPresent: Boolean(existing),
    character: { id: character.id, name: character.name, series: character.series },
    wishlistCount: getCharacterWishlistCount(database, character.id),
  };
}

export function removeFromWishlist(
  database: DatabaseSync,
  userId: string,
  query: string
): WishlistMutationResult {
  if (!query.trim()) {
    return { ok: false, reason: "empty_query" };
  }
  const character = findCharacterByQuery(database, query);
  if (!character) {
    return { ok: false, reason: "not_found" };
  }

  const info = database
    .prepare("DELETE FROM wishlists WHERE user_id = ? AND character_id = ?")
    .run(userId, character.id);

  if (info.changes === 0) {
    return { ok: false, reason: "not_in_wishlist" };
  }

  return {
    ok: true,
    character: { id: character.id, name: character.name, series: character.series },
    wishlistCount: getCharacterWishlistCount(database, character.id),
  };
}

export function getUserWishlist(database: DatabaseSync, userId: string): WishlistEntry[] {
  return database
    .prepare(
      `SELECT
         ch.id AS character_id,
         ch.name,
         ch.series,
         ch.total_prints,
         (SELECT COUNT(*) FROM wishlists w2 WHERE w2.character_id = ch.id) AS wishlist_count,
         w.added_at
       FROM wishlists w
       JOIN characters ch ON w.character_id = ch.id
       WHERE w.user_id = ?
       ORDER BY w.added_at DESC`
    )
    .all(userId) as unknown as WishlistEntry[];
}

export function createDrop(
  database: DatabaseSync,
  userId: string,
  randomFn: () => number = Math.random
): DropCard[] {
  ensureUser(database, userId);

  const picked = database
    .prepare(
      `SELECT
         ch.id,
         ch.name,
         ch.series,
         ch.total_prints,
         (SELECT COUNT(*) FROM wishlists w WHERE w.character_id = ch.id) AS wishlist_count,
         EXISTS(SELECT 1 FROM wishlists w2 WHERE w2.character_id = ch.id AND w2.user_id = ?) AS is_wishlisted
       FROM characters ch
       ORDER BY RANDOM()
       LIMIT 3`
    )
    .all(userId) as {
    id: number;
    name: string;
    series: string;
    total_prints: number;
    wishlist_count: number;
    is_wishlisted: number;
  }[];

  const updatePrint = database.prepare("UPDATE characters SET total_prints = ? WHERE id = ?");

  return picked.map((char) => {
    const nextPrint = char.total_prints + 1;
    updatePrint.run(nextPrint, char.id);
    const condition = Math.min(4, Math.max(0, Math.floor(randomFn() * 5)));
    return {
      characterId: char.id,
      name: char.name,
      series: char.series,
      printNumber: nextPrint,
      condition,
      code: generateCode(randomFn),
      wishlistCount: char.wishlist_count,
      isWishlisted: Boolean(char.is_wishlisted),
    };
  });
}

export function claimDropCard(
  database: DatabaseSync,
  userId: string,
  card: DropCard,
  now: number = Date.now()
): void {
  ensureUser(database, userId);
  database
    .prepare(
      "INSERT INTO cards (code, character_id, owner_id, print_number, condition, dropped_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .run(card.code, card.characterId, userId, card.printNumber, card.condition, now);
}

export function getUserCollection(
  database: DatabaseSync,
  userId: string,
  limit = 10
): CollectionCard[] {
  return database
    .prepare(
      `SELECT
         c.code,
         c.print_number,
         c.condition,
         ch.name,
         ch.series,
         (SELECT COUNT(*) FROM wishlists w WHERE w.character_id = ch.id) AS wishlist_count
       FROM cards c
       JOIN characters ch ON c.character_id = ch.id
       WHERE c.owner_id = ?
       ORDER BY c.dropped_at DESC
       LIMIT ?`
    )
    .all(userId, limit) as unknown as CollectionCard[];
}

export function formatCollectionLines(rows: CollectionCard[]): string[] {
  return rows.map(
    (r) =>
      `\`${r.code}\` · **${r.name}** (#${r.print_number}) · ♥ ${r.wishlist_count} — *${r.series}*`
  );
}

export function formatWishlistLines(rows: WishlistEntry[]): string[] {
  return rows.map(
    (r) =>
      `**${r.name}** — *${r.series}* · ♥ ${r.wishlist_count} wishlists · ${r.total_prints} prints`
  );
}

export type ClaimResult =
  | { ok: true; card: DropCard; claimedSlots: number[] }
  | { ok: false; reason: "not_found" | "expired" | "invalid_slot" | "already_claimed" };

export class DropSessionStore {
  private sessions = new Map<string, DropSession>();
  private readonly ttlMs: number;
  private readonly maxSessions: number;

  constructor(ttlMs = DROP_TTL_MS, maxSessions = 50) {
    this.ttlMs = ttlMs;
    this.maxSessions = maxSessions;
  }

  create(
    cards: DropCard[],
    imageBuffer: Buffer,
    now: number = Date.now(),
    id: string = `${now.toString(36)}-${generateCode()}`
  ): DropSession {
    this.prune(now);
    const session: DropSession = {
      id,
      cards,
      imageBuffer,
      claimed: new Set<number>(),
      createdAt: now,
      expiresAt: now + this.ttlMs,
    };
    this.sessions.set(id, session);
    if (this.sessions.size > this.maxSessions) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey) this.sessions.delete(oldestKey);
    }
    return session;
  }

  get(id: string): DropSession | undefined {
    return this.sessions.get(id);
  }

  claim(
    database: DatabaseSync,
    sessionId: string,
    slot: number,
    userId: string,
    now: number = Date.now()
  ): ClaimResult {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { ok: false, reason: "not_found" };
    }
    if (now > session.expiresAt) {
      return { ok: false, reason: "expired" };
    }
    if (!Number.isInteger(slot) || slot < 0 || slot >= session.cards.length) {
      return { ok: false, reason: "invalid_slot" };
    }
    if (session.claimed.has(slot)) {
      return { ok: false, reason: "already_claimed" };
    }

    const card = session.cards[slot];
    claimDropCard(database, userId, card, now);
    session.claimed.add(slot);

    return {
      ok: true,
      card,
      claimedSlots: Array.from(session.claimed).sort((a, b) => a - b),
    };
  }

  private prune(now: number): void {
    const retentionMs = this.ttlMs * 5;
    for (const [key, session] of this.sessions.entries()) {
      if (now - session.createdAt > retentionMs) {
        this.sessions.delete(key);
      }
    }
  }
}

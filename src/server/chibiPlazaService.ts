import crypto from "node:crypto";
import type { KageraDatabase } from "./db";
import { EconomyError, addItemQty, ensureUserExists } from "./economyService";

// ===========================================================================
// KAGERA CHIBI PLAZA & ROAMING CHIBIS — REAL SQLITE SERVICE
// ===========================================================================

export type ChibiId =
  | "gojo"
  | "sukuna"
  | "igris"
  | "jinwoo"
  | "luffy"
  | "naruto"
  | "jinx"
  | "killua";

export type ChibiEmote = "idle" | "wave" | "heart" | "snack" | "sleep" | "music";

export type RoamingChibiAction = "pat" | "snack" | "hi";

export interface ChibiRosterDef {
  id: ChibiId;
  name: string;
  shortName: string;
  series: string;
  /** Matching character_id in CHARACTERS for Bond XP synergy when greeting a roaming chibi */
  cardCharacterId: string;
  accentHex: string;
  spriteFilename: string;
  joinQuotes: readonly string[];
  roamQuotes: readonly string[];
  patReplies: readonly string[];
  snackReplies: readonly string[];
  hiReplies: readonly string[];
}

export const CHIBI_ROSTER: readonly ChibiRosterDef[] = [
  {
    id: "gojo",
    name: "Satoru Gojo",
    shortName: "Gojo",
    series: "Jujutsu Kaisen",
    cardCharacterId: "gojo",
    accentHex: "#7CC4FF",
    spriteFilename: "chibi-gojo.png",
    joinQuotes: ["Yo! Missed me?", "Nah, I'd chill.", "Sweetest plaza around!"],
    roamQuotes: ["Anyone got Kikufuku mochi?", "Just passing through~", "Yo! Nice channel!"],
    patReplies: ["Careful, Infinity's off!", "Haha, don't mess up my hair~"],
    snackReplies: ["Ooh, sweet mochi! Best day ever!", "10/10 snack!"],
    hiReplies: ["Yo! Pull a 5★ for me!", "Heya! Good vibes in here!"],
  },
  {
    id: "sukuna",
    name: "Ryomen Sukuna",
    shortName: "Sukuna",
    series: "Jujutsu Kaisen",
    cardCharacterId: "sukuna",
    accentHex: "#F06A82",
    spriteFilename: "chibi-sukuna.png",
    joinQuotes: ["Know your place, fool.", "Hmph. Decent lounge.", "Stand proud."],
    roamQuotes: ["Who dares summon me here?", "Boring... entertain me.", "Hmph, noisy channel."],
    patReplies: ["Tch. Keep your hand... for now.", "Bold move, mortal."],
    snackReplies: ["Passable offering. Take this gold.", "Hmph. Not terrible."],
    hiReplies: ["Stand proud. You greeted me well.", "You've got nerve. Good."],
  },
  {
    id: "igris",
    name: "Igris",
    shortName: "Igris",
    series: "Solo Leveling",
    cardCharacterId: "igris",
    accentHex: "#E84545",
    spriteFilename: "chibi-igris.png",
    joinQuotes: ["*Kneels politely*", "Reporting for patrol.", "*Polishes plume*"],
    roamQuotes: ["*Patrols channel silently*", "*Adjusts crimson cape*", "Guarding the chat."],
    patReplies: ["*Proud knight nod*", "*Plume wiggles happily*"],
    snackReplies: ["*Accepts honorably with a bow*", "*Grateful visor gleam*"],
    hiReplies: ["*Crisp knight salute*", "*Stands watch beside you*"],
  },
  {
    id: "jinwoo",
    name: "Sung Jinwoo",
    shortName: "Jinwoo",
    series: "Solo Leveling",
    cardCharacterId: "jinwoo",
    accentHex: "#8D7BFF",
    spriteFilename: "chibi-jinwoo.png",
    joinQuotes: ["Arise... to hang out.", "Taking a break from raids.", "Quiet spot. I like it."],
    roamQuotes: ["Checking this dungeon—er, channel.", "Shadows say hi.", "Anyone raiding later?"],
    patReplies: ["Haha, alright, truce.", "Didn't expect a headpat."],
    snackReplies: ["Thanks—needed a potion break.", "That actually restores HP."],
    hiReplies: ["Hey. Good luck on your next drop.", "Glad to see you online."],
  },
  {
    id: "luffy",
    name: "Monkey D. Luffy",
    shortName: "Luffy",
    series: "One Piece",
    cardCharacterId: "luffy",
    accentHex: "#FFB84D",
    spriteFilename: "chibi-luffy.png",
    joinQuotes: ["Shishishi! Party time!", "Where's the meat?!", "Let's hang out!"],
    roamQuotes: ["Ooh! Smells like meat in here!", "Shishishi! Who's dropping?", "Adventure time!"],
    patReplies: ["Shishishi! Don't knock my hat!", "Hehe, you're funny!"],
    snackReplies: ["MEAT!! Best crewmate ever!!", "Nom nom—so good!!"],
    hiReplies: ["Yo!! Wanna join my crew?", "Shishishi! Hey nakama!"],
  },
  {
    id: "naruto",
    name: "Naruto Uzumaki",
    shortName: "Naruto",
    series: "Naruto",
    cardCharacterId: "naruto",
    accentHex: "#FF9B3D",
    spriteFilename: "chibi-naruto.png",
    joinQuotes: ["Believe it!", "Ichiraku break!", "Shadow Clone hangout!"],
    roamQuotes: ["Anyone up for ramen? Dattebayo!", "Just patrolling the server!", "Heya everybody!"],
    patReplies: ["Hehe, thanks! Believe it!", "Whoa, alright alright!"],
    snackReplies: ["RAMEN?! You're the best!!", "Instant chakra refill!"],
    hiReplies: ["Hey!! Let's get a 5★ today!", "Dattebayo! Nice seeing ya!"],
  },
  {
    id: "jinx",
    name: "Jinx",
    shortName: "Jinx",
    series: "Arcane",
    cardCharacterId: "jinx",
    accentHex: "#FF5CB8",
    spriteFilename: "chibi-jinx.png",
    joinQuotes: ["Ooh, shiny lounge!", "No bombs, I promise~", "Chaotic good vibes!"],
    roamQuotes: ["Knock knock! Guess who~", "Looking for trouble... or snacks!", "Hehe, cozy channel!"],
    patReplies: ["Hey! Watch the braids—okay fine~", "Heh, not bad!"],
    snackReplies: ["Ooh sugar rush!! Thanks!", "Best snack in Zaun!"],
    hiReplies: ["Hiiii!! Wanna cause mild chaos?", "Yo! Love the energy here!"],
  },
  {
    id: "killua",
    name: "Killua Zoldyck",
    shortName: "Killua",
    series: "Hunter x Hunter",
    cardCharacterId: "killua",
    accentHex: "#8ED8FF",
    spriteFilename: "chibi-killua.png",
    joinQuotes: ["Got any Chocobots?", "Chilling here.", "Godspeed snack run."],
    roamQuotes: ["Anyone hiding chocolate in here?", "Just skating through~", "Yo, what's going on?"],
    patReplies: ["H-hey! Don't treat me like a cat :3", "Baka... fine, once."],
    snackReplies: ["CHOCOBOTS!! Instant 10/10!", "Sweet! You've got good taste."],
    hiReplies: ["Yo! Don't blink or you'll miss drops.", "Sup! Hanging around?"],
  },
] as const;

export const CHIBI_ROSTER_MAP: Readonly<Record<ChibiId, ChibiRosterDef>> = Object.fromEntries(
  CHIBI_ROSTER.map((c) => [c.id, c])
) as Record<ChibiId, ChibiRosterDef>;

export const MAX_PLAZA_VISIBLE_CHIBIS = 8;
export const PLAZA_IDLE_EXPIRY_MS = 6 * 60 * 60_000; // 6 hours before auto-resting out of stage
export const ROAMING_CHIBI_DURATION_MS = 8 * 60_000; // 8 minutes before wandering off
export const ROAMING_CHIBI_MIN_INTERVAL_MS = 25 * 60_000; // 25–40 min natural wandering cadence
export const ROAMING_CHIBI_MAX_INTERVAL_MS = 40 * 60_000;
export const MAX_CHIBI_SPEECH_LEN = 32;

export function getChibiDef(rawId: string | null | undefined): ChibiRosterDef {
  if (rawId && rawId in CHIBI_ROSTER_MAP) {
    return CHIBI_ROSTER_MAP[rawId as ChibiId];
  }
  return CHIBI_ROSTER_MAP.gojo;
}

export function matchChibiByQuery(rawQuery: string): ChibiRosterDef | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;
  for (const c of CHIBI_ROSTER) {
    if (c.id === q || c.shortName.toLowerCase() === q || c.name.toLowerCase() === q) {
      return c;
    }
  }
  for (const c of CHIBI_ROSTER) {
    if (
      c.name.toLowerCase().includes(q) ||
      c.shortName.toLowerCase().includes(q) ||
      c.series.toLowerCase().includes(q)
    ) {
      return c;
    }
  }
  return null;
}

export function pickRandomChibi(
  excludeId?: ChibiId | null,
  randomFn: () => number = Math.random
): ChibiRosterDef {
  const pool = excludeId ? CHIBI_ROSTER.filter((c) => c.id !== excludeId) : [...CHIBI_ROSTER];
  const idx = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * pool.length);
  return pool[idx] ?? CHIBI_ROSTER[0];
}

function pickFrom<T>(arr: readonly T[], randomFn: () => number = Math.random): T {
  const idx = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * arr.length);
  return arr[idx] ?? arr[0];
}

// ===========================================================================
// 1. PLAZA STATE & RESIDENTS
// ===========================================================================

export interface ChibiPlazaStateRecord {
  guildId: string;
  channelId: string | null;
  messageId: string | null;
  roamEnabled: boolean;
  lastRoamAt: number;
  updatedAt: number;
}

export interface ChibiPlazaMemberRecord {
  guildId: string;
  userId: string;
  displayName: string;
  chibiId: ChibiId;
  emote: ChibiEmote;
  speech: string | null;
  posX: number;
  posY: number;
  facing: 1 | -1;
  patsReceived: number;
  joinedAt: number;
  lastActiveAt: number;
}

export function getChibiPlazaState(
  db: KageraDatabase,
  guildId: string
): ChibiPlazaStateRecord {
  const row = db
    .prepare(
      `SELECT guild_id, channel_id, message_id, roam_enabled, last_roam_at, updated_at
       FROM chibi_plaza_state
       WHERE guild_id = ?`
    )
    .get(guildId) as
    | {
        guild_id: string;
        channel_id: string | null;
        message_id: string | null;
        roam_enabled: number;
        last_roam_at: number;
        updated_at: number;
      }
    | undefined;

  return {
    guildId,
    channelId: row?.channel_id ?? null,
    messageId: row?.message_id ?? null,
    roamEnabled: row ? Boolean(row.roam_enabled) : true,
    lastRoamAt: row?.last_roam_at ?? 0,
    updatedAt: row?.updated_at ?? 0,
  };
}

export function upsertChibiPlazaState(
  db: KageraDatabase,
  guildId: string,
  patch: {
    channelId?: string | null;
    messageId?: string | null;
    roamEnabled?: boolean;
    lastRoamAt?: number;
    now?: number;
  }
): ChibiPlazaStateRecord {
  const now = patch.now ?? Date.now();
  const prev = getChibiPlazaState(db, guildId);
  const channelId = patch.channelId !== undefined ? patch.channelId : prev.channelId;
  const messageId = patch.messageId !== undefined ? patch.messageId : prev.messageId;
  const roamEnabled = patch.roamEnabled !== undefined ? patch.roamEnabled : prev.roamEnabled;
  const lastRoamAt = patch.lastRoamAt !== undefined ? patch.lastRoamAt : prev.lastRoamAt;

  db.prepare(
    `INSERT INTO chibi_plaza_state (guild_id, channel_id, message_id, roam_enabled, last_roam_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET
       channel_id = excluded.channel_id,
       message_id = excluded.message_id,
       roam_enabled = excluded.roam_enabled,
       last_roam_at = excluded.last_roam_at,
       updated_at = excluded.updated_at`
  ).run(guildId, channelId, messageId, roamEnabled ? 1 : 0, lastRoamAt, now);

  return getChibiPlazaState(db, guildId);
}

function mapPlazaMemberRow(row: {
  guild_id: string;
  user_id: string;
  display_name: string;
  chibi_id: string;
  emote: string;
  speech: string | null;
  pos_x: number;
  pos_y: number;
  facing: number;
  pats_received: number;
  joined_at: number;
  last_active_at: number;
}): ChibiPlazaMemberRecord {
  const validEmotes: ChibiEmote[] = ["idle", "wave", "heart", "snack", "sleep", "music"];
  return {
    guildId: row.guild_id,
    userId: row.user_id,
    displayName: row.display_name,
    chibiId: getChibiDef(row.chibi_id).id,
    emote: validEmotes.includes(row.emote as ChibiEmote) ? (row.emote as ChibiEmote) : "idle",
    speech: row.speech,
    posX: Math.max(0.15, Math.min(0.85, Number(row.pos_x) || 0.5)),
    posY: Math.max(0.73, Math.min(0.89, Number(row.pos_y) || 0.80)),
    facing: row.facing < 0 ? -1 : 1,
    patsReceived: Number(row.pats_received) || 0,
    joinedAt: Number(row.joined_at) || 0,
    lastActiveAt: Number(row.last_active_at) || 0,
  };
}

export function listActivePlazaMembers(
  db: KageraDatabase,
  guildId: string,
  now: number = Date.now(),
  limit: number = MAX_PLAZA_VISIBLE_CHIBIS
): ChibiPlazaMemberRecord[] {
  const cutoff = now - PLAZA_IDLE_EXPIRY_MS;
  const rows = db
    .prepare(
      `SELECT guild_id, user_id, display_name, chibi_id, emote, speech, pos_x, pos_y, facing, pats_received, joined_at, last_active_at
       FROM chibi_plaza_members
       WHERE guild_id = ? AND last_active_at >= ?
       ORDER BY last_active_at DESC
       LIMIT ?`
    )
    .all(guildId, cutoff, limit) as Array<Parameters<typeof mapPlazaMemberRow>[0]>;

  return rows.map(mapPlazaMemberRow);
}

/** Picks a comfortable non-overlapping floor spot for a chibi inside the promenade */
function pickOpenPlazaSpot(
  existing: readonly ChibiPlazaMemberRecord[],
  excludeUserId: string,
  randomFn: () => number = Math.random
): { posX: number; posY: number; facing: 1 | -1 } {
  const others = existing.filter((m) => m.userId !== excludeUserId);
  let bestX = 0.17 + randomFn() * 0.66;
  let bestY = 0.74 + randomFn() * 0.14;
  let bestScore = -1;

  for (let i = 0; i < 16; i++) {
    const cx = 0.16 + randomFn() * 0.68;
    const cy = 0.74 + randomFn() * 0.14;
    let minDist = 10;
    for (const o of others) {
      const dx = (cx - o.posX) * 1.45;
      const dy = (cy - o.posY) * 2.4;
      const d = Math.hypot(dx, dy);
      if (d < minDist) minDist = d;
    }
    if (minDist > bestScore) {
      bestScore = minDist;
      bestX = cx;
      bestY = cy;
    }
  }
  const facing: 1 | -1 = bestX > 0.52 ? -1 : 1;
  return {
    posX: Number(bestX.toFixed(3)),
    posY: Number(bestY.toFixed(3)),
    facing,
  };
}

export function joinOrUpdatePlazaMemberTx(
  db: KageraDatabase,
  options: {
    guildId: string;
    userId: string;
    displayName: string;
    chibiId?: ChibiId | null;
    emote?: ChibiEmote;
    speech?: string | null;
    stroll?: boolean;
    now?: number;
    randomFn?: () => number;
  }
): { member: ChibiPlazaMemberRecord; isNewJoin: boolean } {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const cleanName = (options.displayName.trim() || `Collector #${options.userId.slice(-4)}`).slice(0, 18);
  const cleanSpeech =
    options.speech === undefined
      ? undefined
      : options.speech === null
        ? null
        : options.speech.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_CHIBI_SPEECH_LEN) || null;

  const tx = db.transaction(() => {
    ensureUserExists(db, options.userId, now);
    const existingRow = db
      .prepare(
        `SELECT guild_id, user_id, display_name, chibi_id, emote, speech, pos_x, pos_y, facing, pats_received, joined_at, last_active_at
         FROM chibi_plaza_members
         WHERE guild_id = ? AND user_id = ?`
      )
      .get(options.guildId, options.userId) as Parameters<typeof mapPlazaMemberRow>[0] | undefined;

    const existing = existingRow ? mapPlazaMemberRow(existingRow) : null;
    const isExpired = existing ? now - existing.lastActiveAt > PLAZA_IDLE_EXPIRY_MS : true;
    const activeMembers = listActivePlazaMembers(db, options.guildId, now, MAX_PLAZA_VISIBLE_CHIBIS);

    const chosenChibi = options.chibiId
      ? getChibiDef(options.chibiId)
      : existing
        ? getChibiDef(existing.chibiId)
        : pickRandomChibi(null, randomFn);

    const spot =
      !existing || isExpired || options.stroll
        ? pickOpenPlazaSpot(activeMembers, options.userId, randomFn)
        : { posX: existing.posX, posY: existing.posY, facing: existing.facing };

    const nextEmote: ChibiEmote = options.emote ?? (existing && !isExpired ? existing.emote : "wave");
    const nextSpeech =
      cleanSpeech !== undefined
        ? cleanSpeech
        : !existing || isExpired
          ? pickFrom(chosenChibi.joinQuotes, randomFn)
          : existing.speech;

    db.prepare(
      `INSERT INTO chibi_plaza_members
        (guild_id, user_id, display_name, chibi_id, emote, speech, pos_x, pos_y, facing, pats_received, joined_at, last_active_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(guild_id, user_id) DO UPDATE SET
        display_name = excluded.display_name,
        chibi_id = excluded.chibi_id,
        emote = excluded.emote,
        speech = excluded.speech,
        pos_x = excluded.pos_x,
        pos_y = excluded.pos_y,
        facing = excluded.facing,
        last_active_at = excluded.last_active_at`
    ).run(
      options.guildId,
      options.userId,
      cleanName,
      chosenChibi.id,
      nextEmote,
      nextSpeech,
      spot.posX,
      spot.posY,
      spot.facing,
      existing ? existing.joinedAt : now,
      now
    );

    const updated = db
      .prepare(
        `SELECT guild_id, user_id, display_name, chibi_id, emote, speech, pos_x, pos_y, facing, pats_received, joined_at, last_active_at
         FROM chibi_plaza_members
         WHERE guild_id = ? AND user_id = ?`
      )
      .get(options.guildId, options.userId) as Parameters<typeof mapPlazaMemberRow>[0];

    return {
      member: mapPlazaMemberRow(updated),
      isNewJoin: !existing || isExpired,
    };
  });

  return tx();
}

export function leavePlazaMemberTx(
  db: KageraDatabase,
  guildId: string,
  userId: string
): boolean {
  const res = db
    .prepare(`DELETE FROM chibi_plaza_members WHERE guild_id = ? AND user_id = ?`)
    .run(guildId, userId);
  return res.changes > 0;
}

/** Gently shuffles active plaza residents' floor positions on periodic background stroll ticks */
export function advancePlazaStrollPositionsTx(
  db: KageraDatabase,
  guildId: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): ChibiPlazaMemberRecord[] {
  const tx = db.transaction(() => {
    const active = listActivePlazaMembers(db, guildId, now, MAX_PLAZA_VISIBLE_CHIBIS);
    const updateStmt = db.prepare(
      `UPDATE chibi_plaza_members
       SET pos_x = ?, pos_y = ?, facing = ?, speech = CASE WHEN ? THEN NULL ELSE speech END
       WHERE guild_id = ? AND user_id = ?`
    );

    for (const m of active) {
      const dx = (randomFn() - 0.5) * 0.22;
      const dy = (randomFn() - 0.5) * 0.06;
      const nextX = Math.max(0.16, Math.min(0.84, m.posX + dx));
      const nextY = Math.max(0.74, Math.min(0.88, m.posY + dy));
      const facing: 1 | -1 = dx < -0.01 ? -1 : dx > 0.01 ? 1 : m.facing;
      const clearStaleSpeech = now - m.lastActiveAt > 12 * 60_000 ? 1 : 0;
      updateStmt.run(
        Number(nextX.toFixed(3)),
        Number(nextY.toFixed(3)),
        facing,
        clearStaleSpeech,
        guildId,
        m.userId
      );
    }

    return listActivePlazaMembers(db, guildId, now, MAX_PLAZA_VISIBLE_CHIBIS);
  });

  return tx();
}

// ===========================================================================
// 2. ROAMING CHIBIS ACROSS CHANNELS
// ===========================================================================

export interface RoamingChibiSpawnRecord {
  id: string;
  guildId: string;
  channelId: string;
  messageId: string | null;
  chibiId: ChibiId;
  mood: string;
  quote: string;
  status: "active" | "departed";
  patsCount: number;
  snacksCount: number;
  hiCount: number;
  interactorIds: string[];
  spawnedAt: number;
  expiresAt: number;
}

function mapRoamingRow(row: {
  id: string;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  chibi_id: string;
  mood: string;
  quote: string;
  status: string;
  pats_count: number;
  snacks_count: number;
  hi_count: number;
  interactors_json: string;
  spawned_at: number;
  expires_at: number;
}): RoamingChibiSpawnRecord {
  let interactorIds: string[] = [];
  try {
    const parsed = JSON.parse(row.interactors_json);
    if (Array.isArray(parsed)) {
      interactorIds = parsed.filter((x): x is string => typeof x === "string");
    }
  } catch {
    interactorIds = [];
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    messageId: row.message_id,
    chibiId: getChibiDef(row.chibi_id).id,
    mood: row.mood,
    quote: row.quote,
    status: row.status === "departed" ? "departed" : "active",
    patsCount: Number(row.pats_count) || 0,
    snacksCount: Number(row.snacks_count) || 0,
    hiCount: Number(row.hi_count) || 0,
    interactorIds,
    spawnedAt: Number(row.spawned_at) || 0,
    expiresAt: Number(row.expires_at) || 0,
  };
}

export function getRoamingSpawnById(
  db: KageraDatabase,
  spawnId: string
): RoamingChibiSpawnRecord | null {
  const row = db
    .prepare(
      `SELECT id, guild_id, channel_id, message_id, chibi_id, mood, quote, status, pats_count, snacks_count, hi_count, interactors_json, spawned_at, expires_at
       FROM roaming_chibi_spawns
       WHERE id = ?`
    )
    .get(spawnId) as Parameters<typeof mapRoamingRow>[0] | undefined;
  return row ? mapRoamingRow(row) : null;
}

export function getActiveRoamingSpawnForGuild(
  db: KageraDatabase,
  guildId: string,
  now: number = Date.now()
): RoamingChibiSpawnRecord | null {
  const row = db
    .prepare(
      `SELECT id, guild_id, channel_id, message_id, chibi_id, mood, quote, status, pats_count, snacks_count, hi_count, interactors_json, spawned_at, expires_at
       FROM roaming_chibi_spawns
       WHERE guild_id = ? AND status = 'active' AND expires_at > ?
       ORDER BY spawned_at DESC
       LIMIT 1`
    )
    .get(guildId, now) as Parameters<typeof mapRoamingRow>[0] | undefined;
  return row ? mapRoamingRow(row) : null;
}

export function createRoamingChibiSpawnTx(
  db: KageraDatabase,
  options: {
    guildId: string;
    channelId: string;
    chibiId?: ChibiId | null;
    now?: number;
    randomFn?: () => number;
  }
): RoamingChibiSpawnRecord {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    // Avoid spawning the exact same chibi twice in a row in the same guild
    const prevRow = db
      .prepare(
        `SELECT chibi_id FROM roaming_chibi_spawns WHERE guild_id = ? ORDER BY spawned_at DESC LIMIT 1`
      )
      .get(options.guildId) as { chibi_id?: string } | undefined;

    const chibi = options.chibiId
      ? getChibiDef(options.chibiId)
      : pickRandomChibi((prevRow?.chibi_id as ChibiId | undefined) ?? null, randomFn);

    const moods = ["playful", "hungry", "curious", "cheerful", "mischievous"] as const;
    const mood = pickFrom(moods, randomFn);
    const quote = pickFrom(chibi.roamQuotes, randomFn);
    const id = `rc_${crypto.randomBytes(4).toString("hex")}`;
    const expiresAt = now + ROAMING_CHIBI_DURATION_MS;

    db.prepare(
      `INSERT INTO roaming_chibi_spawns
        (id, guild_id, channel_id, message_id, chibi_id, mood, quote, status, pats_count, snacks_count, hi_count, interactors_json, spawned_at, expires_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, 'active', 0, 0, 0, '[]', ?, ?)`
    ).run(id, options.guildId, options.channelId, chibi.id, mood, quote, now, expiresAt);

    upsertChibiPlazaState(db, options.guildId, { lastRoamAt: now, now });

    return getRoamingSpawnById(db, id)!;
  });

  return tx();
}

export function setRoamingSpawnMessageRef(
  db: KageraDatabase,
  spawnId: string,
  messageId: string
): void {
  db.prepare(`UPDATE roaming_chibi_spawns SET message_id = ? WHERE id = ?`).run(messageId, spawnId);
}

export interface RoamingInteractResult {
  spawn: RoamingChibiSpawnRecord;
  chibi: ChibiRosterDef;
  action: RoamingChibiAction;
  goldAwarded: number;
  bondCardCode: string | null;
  bondXpAwarded: number;
  replyQuote: string;
}

export function interactWithRoamingChibiTx(
  db: KageraDatabase,
  spawnId: string,
  userId: string,
  action: RoamingChibiAction,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): RoamingInteractResult {
  const tx = db.transaction(() => {
    const spawn = getRoamingSpawnById(db, spawnId);
    if (!spawn) {
      throw new EconomyError(404, "That roaming chibi has already wandered away.");
    }
    if (spawn.status !== "active" || now >= spawn.expiresAt) {
      db.prepare(`UPDATE roaming_chibi_spawns SET status = 'departed' WHERE id = ?`).run(spawnId);
      throw new EconomyError(410, "This chibi already waved goodbye and wandered to another channel!");
    }
    if (spawn.interactorIds.includes(userId)) {
      throw new EconomyError(409, "You already greeted this roaming chibi! Wait for the next visitor.");
    }

    ensureUserExists(db, userId, now);
    const chibi = getChibiDef(spawn.chibiId);

    const [minGold, maxGold] =
      action === "snack" ? [55, 95] : action === "pat" ? [45, 80] : [35, 65];
    const goldAwarded =
      minGold + Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * (maxGold - minGold + 1));
    addItemQty(db, userId, "gold", goldAwarded);

    // Bonus Bond XP if the player owns a card of this exact character!
    let bondCardCode: string | null = null;
    let bondXpAwarded = 0;
    const ownedMatch = db
      .prepare(
        `SELECT code FROM cards
         WHERE owner_id = ? AND character_id = ?
         ORDER BY stars DESC, print_number ASC
         LIMIT 1`
      )
      .get(userId, chibi.cardCharacterId) as { code?: string } | undefined;

    if (ownedMatch?.code) {
      bondCardCode = ownedMatch.code;
      bondXpAwarded = 15;
      db.prepare(
        `INSERT INTO card_bonds (card_code, bond_xp, bond_level, visits_count, last_visited_at)
         VALUES (?, ?, 0, 0, ?)
         ON CONFLICT(card_code) DO UPDATE SET
           bond_xp = bond_xp + excluded.bond_xp`
      ).run(bondCardCode, bondXpAwarded, now);
    }

    const nextInteractors = [...spawn.interactorIds, userId];
    const col =
      action === "pat" ? "pats_count" : action === "snack" ? "snacks_count" : "hi_count";
    db.prepare(
      `UPDATE roaming_chibi_spawns
       SET ${col} = ${col} + 1, interactors_json = ?
       WHERE id = ?`
    ).run(JSON.stringify(nextInteractors), spawnId);

    const replyQuote =
      action === "pat"
        ? pickFrom(chibi.patReplies, randomFn)
        : action === "snack"
          ? pickFrom(chibi.snackReplies, randomFn)
          : pickFrom(chibi.hiReplies, randomFn);

    return {
      spawn: getRoamingSpawnById(db, spawnId)!,
      chibi,
      action,
      goldAwarded,
      bondCardCode,
      bondXpAwarded,
      replyQuote,
    };
  });

  return tx();
}

export function expireStaleRoamingSpawnsTx(
  db: KageraDatabase,
  now: number = Date.now()
): RoamingChibiSpawnRecord[] {
  const tx = db.transaction(() => {
    const expiredRows = db
      .prepare(
        `SELECT id, guild_id, channel_id, message_id, chibi_id, mood, quote, status, pats_count, snacks_count, hi_count, interactors_json, spawned_at, expires_at
         FROM roaming_chibi_spawns
         WHERE status = 'active' AND expires_at <= ?`
      )
      .all(now) as Array<Parameters<typeof mapRoamingRow>[0]>;

    if (expiredRows.length > 0) {
      db.prepare(
        `UPDATE roaming_chibi_spawns SET status = 'departed' WHERE status = 'active' AND expires_at <= ?`
      ).run(now);
    }

    return expiredRows.map((r) => ({ ...mapRoamingRow(r), status: "departed" as const }));
  });

  return tx();
}

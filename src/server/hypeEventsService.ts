import crypto from "node:crypto";
import {
  type CharacterDef,
  getCharacterById,
  getReleasedCharacters,
} from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
import { OG_CODE_THRESHOLD, generateUniqueCardCode } from "../web/engine/codes";
import type { OwnedCard } from "../web/engine/gacha";
import { DEFAULT_ART_FINISH } from "../web/engine/painterlyPost";
import { grantUserTitleInternal } from "./codexProfileService";
import {
  SEASON_XP_SOURCES,
  awardSeasonPassXpTx,
  recordClanWarPointsTx,
} from "./economyProgressionService";
import type { KageraDatabase } from "./db";
import {
  EconomyError,
  addItemQty,
  consumeItemQty,
  ensureUserExists,
  getCardByCode,
  getItemQty,
  isCardInOpenTrade,
} from "./economyService";
import {
  type DuelRecap,
  draftDuelSquad,
  simulateTacticalCardDuel,
} from "./gameplayService";

// ===========================================================================
// 1. THE CURSED CROWN (kcrown / /crown) — GLOBAL KING-OF-THE-HILL ARTIFACT
// ===========================================================================

export const GLOBAL_CROWN_ID = "global";
export const CROWN_REIGN_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
export const CROWN_WINNER_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h anti-monopoly cooldown after winning jackpot
export const CROWN_OVERTIME_MIN_MS = 30 * 60 * 1000; // 30-min revenge window if stolen near the end
export const CROWN_ATTACKER_COOLDOWN_MS = 5 * 60 * 1000; // 5-min per challenger
export const CROWN_DEFENDER_BREATHER_MS = 90 * 1000; // 90s immunity right after a defense/steal
export const CROWN_DEFENSE_BOUNTY_GOLD = 150;
export const CROWN_GOLD_BONUS_PCT = 25; // +25% bonus Gold on Daily, Work, Minigame!
export const CROWN_FIVE_STAR_LUCK_MULT = 2; // 2× 5★ Natural Mint Drop Luck!
export const CROWN_JACKPOT_GOLD = 1_000;
export const CROWN_JACKPOT_TICKETS = 10;
export const CROWN_JACKPOT_GLASS_STARS = 3;
export const CROWN_CHAMPION_TITLE = "Cursed Sovereign";

export interface CursedCrownState {
  guildId: string;
  holderId: string | null;
  channelId: string | null;
  claimedAt: number;
  endsAt: number;
  lastChallengedAt: number;
  stealsCount: number;
  defensesCount: number;
  reignNumber: number;
  lastWinnerId: string | null;
  lastWonAt: number | null;
  updatedAt: number;
}

interface RawCrownRow {
  guild_id: string;
  holder_id: string | null;
  channel_id: string | null;
  claimed_at: number;
  ends_at: number;
  last_challenged_at: number;
  steals_count: number;
  defenses_count: number;
  reign_number: number;
  last_winner_id: string | null;
  last_won_at: number | null;
  updated_at: number;
}

function mapCrownRow(guildId: string, row?: RawCrownRow): CursedCrownState {
  return {
    guildId,
    holderId: row?.holder_id ?? null,
    channelId: row?.channel_id ?? null,
    claimedAt: row?.claimed_at ?? 0,
    endsAt: row?.ends_at ?? 0,
    lastChallengedAt: row?.last_challenged_at ?? 0,
    stealsCount: row?.steals_count ?? 0,
    defensesCount: row?.defenses_count ?? 0,
    reignNumber: row?.reign_number ?? 1,
    lastWinnerId: row?.last_winner_id ?? null,
    lastWonAt: row?.last_won_at ?? null,
    updatedAt: row?.updated_at ?? 0,
  };
}

/** Fast indexed lookup: true if user currently holds an active Cursed Crown in ANY server */
export function isActiveCursedCrownHolder(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM guild_cursed_crown
       WHERE holder_id = ? AND ends_at > ?
       LIMIT 1`
    )
    .get(userId, now);
  return Boolean(row);
}

export function getGuildCursedCrown(
  db: KageraDatabase,
  _guildId: string = GLOBAL_CROWN_ID,
  now: number = Date.now()
): CursedCrownState {
  // Global 1-Crown-Total architecture across all servers (prevents private-server farming!)
  const scopeId = GLOBAL_CROWN_ID;
  const existing = db
    .prepare(`SELECT * FROM guild_cursed_crown WHERE guild_id = ?`)
    .get(scopeId) as RawCrownRow | undefined;
  if (existing?.holder_id && existing.ends_at > 0 && existing.ends_at <= now) {
    settleExpiredCursedCrownsTx(db, now);
    const refreshed = db
      .prepare(`SELECT * FROM guild_cursed_crown WHERE guild_id = ?`)
      .get(scopeId) as RawCrownRow | undefined;
    return mapCrownRow(scopeId, refreshed);
  }
  return mapCrownRow(scopeId, existing);
}

export interface SettledCrownReport {
  guildId: string;
  channelId: string | null;
  winnerId: string;
  reignNumber: number;
  stealsCount: number;
  defensesCount: number;
  goldAwarded: number;
  ticketsAwarded: number;
  glassStarsAwarded: number;
  titleAwarded: string;
}

export function settleExpiredCursedCrownsTx(
  db: KageraDatabase,
  now: number = Date.now()
): SettledCrownReport[] {
  const tx = db.transaction(() => {
    const expired = db
      .prepare(
        `SELECT * FROM guild_cursed_crown
         WHERE holder_id IS NOT NULL AND ends_at > 0 AND ends_at <= ?`
      )
      .all(now) as RawCrownRow[];

    const reports: SettledCrownReport[] = [];
    for (const row of expired) {
      const winnerId = row.holder_id!;
      ensureUserExists(db, winnerId, now);
      addItemQty(db, winnerId, "gold", CROWN_JACKPOT_GOLD);
      addItemQty(db, winnerId, "tickets", CROWN_JACKPOT_TICKETS);
      addItemQty(db, winnerId, "glass_star_entity", CROWN_JACKPOT_GLASS_STARS);
      grantUserTitleInternal(db, winnerId, CROWN_CHAMPION_TITLE, "cursed_crown", now);

      db.prepare(
        `UPDATE guild_cursed_crown
         SET holder_id = NULL,
             claimed_at = 0,
             ends_at = 0,
             last_challenged_at = 0,
             steals_count = 0,
             defenses_count = 0,
             reign_number = reign_number + 1,
             last_winner_id = ?,
             last_won_at = ?,
             updated_at = ?
         WHERE guild_id = ?`
      ).run(winnerId, now, now, row.guild_id);

      db.prepare(`DELETE FROM crown_challenge_cooldowns WHERE guild_id = ?`).run(row.guild_id);

      reports.push({
        guildId: row.guild_id,
        channelId: row.channel_id,
        winnerId,
        reignNumber: row.reign_number,
        stealsCount: row.steals_count,
        defensesCount: row.defenses_count,
        goldAwarded: CROWN_JACKPOT_GOLD,
        ticketsAwarded: CROWN_JACKPOT_TICKETS,
        glassStarsAwarded: CROWN_JACKPOT_GLASS_STARS,
        titleAwarded: CROWN_CHAMPION_TITLE,
      });
    }

    return reports;
  });

  return tx();
}

export interface CrownChallengeOutcome {
  kind: "claimed_empty" | "stolen" | "defended";
  crown: CursedCrownState;
  challengerId: string;
  previousHolderId: string | null;
  recap?: DuelRecap;
  defenseBountyGold?: number;
  overtimeExtended?: boolean;
}

function draftCrownSquadSafe(
  db: KageraDatabase,
  userId: string,
  now: number
) {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM cards WHERE owner_id = ?`)
    .get(userId) as { cnt?: number } | undefined;
  const count = Number(row?.cnt ?? 0);
  if (count <= 0) return [];
  return draftDuelSquad(db, userId, count >= 3 ? "3v3" : "1v1", now);
}

export function claimOrStealCursedCrownTx(
  db: KageraDatabase,
  options: {
    guildId: string;
    challengerId: string;
    channelId?: string | null;
    now?: number;
    randomFn?: () => number;
  }
): CrownChallengeOutcome {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const scopeId = GLOBAL_CROWN_ID;

  // Settle if previous 24h reign just finished
  settleExpiredCursedCrownsTx(db, now);

  const tx = db.transaction(() => {
    ensureUserExists(db, options.challengerId, now);

    const challengerCards = draftCrownSquadSafe(db, options.challengerId, now);
    if (challengerCards.length === 0) {
      throw new EconomyError(
        400,
        "You need at least **1 card** in your collection before claiming or stealing the **Cursed Crown**! Run `kd` first."
      );
    }

    const row = db
      .prepare(`SELECT * FROM guild_cursed_crown WHERE guild_id = ?`)
      .get(scopeId) as RawCrownRow | undefined;

    const current = mapCrownRow(scopeId, row);

    // 24h Anti-Monopoly Winner Cooldown: recent 10-Ticket Sovereign sits out 1 reign cycle!
    if (
      current.lastWinnerId === options.challengerId &&
      current.lastWonAt &&
      now - current.lastWonAt < CROWN_WINNER_COOLDOWN_MS
    ) {
      const remMs = CROWN_WINNER_COOLDOWN_MS - (now - current.lastWonAt);
      const hrs = Math.floor(remMs / 3_600_000);
      const mins = Math.ceil((remMs % 3_600_000) / 60_000);
      const waitFmt = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
      throw new EconomyError(
        429,
        `You recently cashed out the Global Crown jackpot! Winner cooldown active for **${waitFmt}** so fresh challengers can contest the throne.`
      );
    }

    // Case 1: Crown is unclaimed -> claim immediately and ignite the 24-hour global reign!
    if (!current.holderId) {
      const endsAt = now + CROWN_REIGN_DURATION_MS;
      db.prepare(
        `INSERT INTO guild_cursed_crown
          (guild_id, holder_id, channel_id, claimed_at, ends_at, last_challenged_at, steals_count, defenses_count, reign_number, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, 0, 1, ?)
         ON CONFLICT(guild_id) DO UPDATE SET
          holder_id = excluded.holder_id,
          channel_id = COALESCE(excluded.channel_id, guild_cursed_crown.channel_id),
          claimed_at = excluded.claimed_at,
          ends_at = excluded.ends_at,
          last_challenged_at = 0,
          steals_count = 0,
          defenses_count = 0,
          updated_at = excluded.updated_at`
      ).run(scopeId, options.challengerId, options.channelId ?? null, now, endsAt, now);

      const updated = db
        .prepare(`SELECT * FROM guild_cursed_crown WHERE guild_id = ?`)
        .get(scopeId) as RawCrownRow;
      awardSeasonPassXpTx(db, options.challengerId, SEASON_XP_SOURCES.crown, now);
      recordClanWarPointsTx(db, options.challengerId, "crown", 100, now);
      return {
        kind: "claimed_empty" as const,
        crown: mapCrownRow(scopeId, updated),
        challengerId: options.challengerId,
        previousHolderId: null,
      };
    }

    if (current.holderId === options.challengerId) {
      throw new EconomyError(
        409,
        "You already wear the **Global Cursed Crown**! Defend your throne until the timer hits zero to claim the jackpot."
      );
    }

    // Defender breather (90s)
    if (
      current.lastChallengedAt > 0 &&
      now - current.lastChallengedAt < CROWN_DEFENDER_BREATHER_MS
    ) {
      const waitSec = Math.ceil(
        (CROWN_DEFENDER_BREATHER_MS - (now - current.lastChallengedAt)) / 1000
      );
      throw new EconomyError(
        429,
        `The Crown holder just survived a battle! Wait **${waitSec}s** before challenging again.`
      );
    }

    // Attacker personal cooldown (5 min)
    const cdRow = db
      .prepare(
        `SELECT last_attempt_at FROM crown_challenge_cooldowns
         WHERE guild_id = ? AND challenger_id = ?`
      )
      .get(scopeId, options.challengerId) as { last_attempt_at: number } | undefined;

    if (cdRow && now - cdRow.last_attempt_at < CROWN_ATTACKER_COOLDOWN_MS) {
      const remSec = Math.ceil((CROWN_ATTACKER_COOLDOWN_MS - (now - cdRow.last_attempt_at)) / 1000);
      const mins = Math.floor(remSec / 60);
      const secs = remSec % 60;
      const fmt = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      throw new EconomyError(
        429,
        `You must wait **${fmt}** before attempting to steal the Cursed Crown again.`
      );
    }

    db.prepare(
      `INSERT INTO crown_challenge_cooldowns (guild_id, challenger_id, last_attempt_at)
       VALUES (?, ?, ?)
       ON CONFLICT(guild_id, challenger_id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at`
    ).run(scopeId, options.challengerId, now);

    const holderId = current.holderId;
    const holderCards = draftCrownSquadSafe(db, holderId, now);
    const effectiveFormat =
      challengerCards.length >= 3 && holderCards.length >= 3 ? "3v3" : "1v1";
    const squadChallenger =
      effectiveFormat === "1v1" ? challengerCards.slice(0, 1) : challengerCards.slice(0, 3);
    const squadHolder =
      holderCards.length === 0
        ? []
        : effectiveFormat === "1v1"
          ? holderCards.slice(0, 1)
          : holderCards.slice(0, 3);

    // If holder somehow burned all their cards, challenger steals automatically!
    const recap =
      squadHolder.length > 0
        ? simulateTacticalCardDuel(squadChallenger, squadHolder, effectiveFormat, randomFn)
        : undefined;
    const challengerWon = !recap || recap.winnerSide === "A";

    if (challengerWon) {
      const minEndsAt = now + CROWN_OVERTIME_MIN_MS;
      const overtimeExtended = current.endsAt < minEndsAt;
      const nextEndsAt = overtimeExtended ? minEndsAt : current.endsAt;

      db.prepare(
        `UPDATE guild_cursed_crown
         SET holder_id = ?,
             channel_id = COALESCE(?, channel_id),
             ends_at = ?,
             last_challenged_at = ?,
             steals_count = steals_count + 1,
             updated_at = ?
         WHERE guild_id = ?`
      ).run(
        options.challengerId,
        options.channelId ?? null,
        nextEndsAt,
        now,
        now,
        scopeId
      );

      const updated = db
        .prepare(`SELECT * FROM guild_cursed_crown WHERE guild_id = ?`)
        .get(scopeId) as RawCrownRow;
      awardSeasonPassXpTx(db, options.challengerId, SEASON_XP_SOURCES.crown, now);
      recordClanWarPointsTx(db, options.challengerId, "crown", 100, now);
      return {
        kind: "stolen" as const,
        crown: mapCrownRow(scopeId, updated),
        challengerId: options.challengerId,
        previousHolderId: holderId,
        recap,
        overtimeExtended,
      };
    }

    // Holder successfully defended!
    ensureUserExists(db, holderId, now);
    addItemQty(db, holderId, "gold", CROWN_DEFENSE_BOUNTY_GOLD);
    db.prepare(
      `UPDATE guild_cursed_crown
       SET last_challenged_at = ?,
           defenses_count = defenses_count + 1,
           updated_at = ?
       WHERE guild_id = ?`
    ).run(now, now, scopeId);

    const updated = db
      .prepare(`SELECT * FROM guild_cursed_crown WHERE guild_id = ?`)
      .get(scopeId) as RawCrownRow;
    awardSeasonPassXpTx(db, holderId, SEASON_XP_SOURCES.crown, now);
    recordClanWarPointsTx(db, holderId, "crown", 100, now);
    return {
      kind: "defended" as const,
      crown: mapCrownRow(scopeId, updated),
      challengerId: options.challengerId,
      previousHolderId: holderId,
      recap,
      defenseBountyGold: CROWN_DEFENSE_BOUNTY_GOLD,
    };
  });

  return tx();
}

// ===========================================================================
// 2. 100-DROP SERVER SURGE — "HOT-POTATO SNATCH" BOSS DROP (ksurge / /surge)
// ===========================================================================

export const SURGE_DROP_THRESHOLD = 100;
export const SURGE_SNATCH_COOLDOWN_MS = 3_000; // 3s per clicker so nobody can spam-lock
export const SURGE_FUSE_MIN_MS = 22_000;
export const SURGE_FUSE_MAX_MS = 32_000;
export const SURGE_SNATCH_EXTEND_MS = 2_000;
export const SURGE_MIN_REMAINING_AFTER_SNATCH_MS = 4_500;
export const SURGE_MAX_DURATION_MS = 45_000;

export interface GuildSurgeProgress {
  guildId: string;
  dropsSinceSurge: number;
  threshold: number;
  totalSurges: number;
  lastSurgeAt: number;
}

export interface ActiveSurgeEventRecord {
  id: string;
  guildId: string;
  channelId: string;
  messageId: string | null;
  characterId: string;
  characterName: string;
  series: string;
  printNumber: number;
  stars: 5;
  holderId: string | null;
  snatchCount: number;
  status: "active" | "claimed" | "expired";
  mintedCardCode: string | null;
  startedAt: number;
  fuseEndsAt: number;
  maxEndsAt: number;
  resolvedAt: number | null;
}

interface RawSurgeRow {
  id: string;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  character_id: string;
  print_number: number;
  stars: number;
  holder_id: string | null;
  snatch_count: number;
  snatchers_json: string;
  status: string;
  minted_card_code: string | null;
  started_at: number;
  fuse_ends_at: number;
  max_ends_at: number;
  resolved_at: number | null;
}

function mapSurgeRow(r: RawSurgeRow): ActiveSurgeEventRecord {
  const ch = getCharacterById(r.character_id);
  return {
    id: r.id,
    guildId: r.guild_id,
    channelId: r.channel_id,
    messageId: r.message_id,
    characterId: r.character_id,
    characterName: ch.name,
    series: ch.series,
    printNumber: r.print_number,
    stars: 5,
    holderId: r.holder_id,
    snatchCount: r.snatch_count,
    status: r.status === "claimed" ? "claimed" : r.status === "expired" ? "expired" : "active",
    mintedCardCode: r.minted_card_code,
    startedAt: r.started_at,
    fuseEndsAt: r.fuse_ends_at,
    maxEndsAt: r.max_ends_at,
    resolvedAt: r.resolved_at,
  };
}

export function getGuildSurgeProgress(
  db: KageraDatabase,
  guildId: string
): GuildSurgeProgress {
  const row = db
    .prepare(
      `SELECT drops_since_surge, total_surges, last_surge_at
       FROM guild_surge_progress WHERE guild_id = ?`
    )
    .get(guildId) as
    | { drops_since_surge: number; total_surges: number; last_surge_at: number }
    | undefined;
  return {
    guildId,
    dropsSinceSurge: row?.drops_since_surge ?? 0,
    threshold: SURGE_DROP_THRESHOLD,
    totalSurges: row?.total_surges ?? 0,
    lastSurgeAt: row?.last_surge_at ?? 0,
  };
}

export function getActiveSurgeForGuild(
  db: KageraDatabase,
  guildId: string
): ActiveSurgeEventRecord | null {
  const row = db
    .prepare(
      `SELECT * FROM active_surge_events
       WHERE guild_id = ? AND status = 'active'
       ORDER BY started_at DESC LIMIT 1`
    )
    .get(guildId) as RawSurgeRow | undefined;
  return row ? mapSurgeRow(row) : null;
}

export function getSurgeById(
  db: KageraDatabase,
  surgeId: string
): ActiveSurgeEventRecord | null {
  const row = db
    .prepare(`SELECT * FROM active_surge_events WHERE id = ?`)
    .get(surgeId) as RawSurgeRow | undefined;
  return row ? mapSurgeRow(row) : null;
}

/**
 * Increments a guild's 100-drop Surge meter on every `kd`.
 * Returns `triggered: true` the exact moment it reaches 100/100!
 */
export function recordGuildDropForSurgeTx(
  db: KageraDatabase,
  guildId: string,
  now: number = Date.now()
): { progress: GuildSurgeProgress; triggered: boolean } {
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT OR IGNORE INTO guild_surge_progress (guild_id, drops_since_surge, total_surges, last_surge_at)
       VALUES (?, 0, 0, 0)`
    ).run(guildId);

    const row = db
      .prepare(`SELECT drops_since_surge, total_surges, last_surge_at FROM guild_surge_progress WHERE guild_id = ?`)
      .get(guildId) as { drops_since_surge: number; total_surges: number; last_surge_at: number };

    const nextCount = row.drops_since_surge + 1;
    const hasActive = Boolean(
      db
        .prepare(`SELECT 1 FROM active_surge_events WHERE guild_id = ? AND status = 'active' LIMIT 1`)
        .get(guildId)
    );

    if (nextCount >= SURGE_DROP_THRESHOLD && !hasActive) {
      db.prepare(
        `UPDATE guild_surge_progress
         SET drops_since_surge = 0, total_surges = total_surges + 1, last_surge_at = ?
         WHERE guild_id = ?`
      ).run(now, guildId);
      return {
        triggered: true,
        progress: {
          guildId,
          dropsSinceSurge: 0,
          threshold: SURGE_DROP_THRESHOLD,
          totalSurges: row.total_surges + 1,
          lastSurgeAt: now,
        },
      };
    }

    const clamped = Math.min(SURGE_DROP_THRESHOLD, nextCount);
    db.prepare(`UPDATE guild_surge_progress SET drops_since_surge = ? WHERE guild_id = ?`).run(
      clamped,
      guildId
    );
    return {
      triggered: false,
      progress: {
        guildId,
        dropsSinceSurge: clamped,
        threshold: SURGE_DROP_THRESHOLD,
        totalSurges: row.total_surges,
        lastSurgeAt: row.last_surge_at,
      },
    };
  });

  return tx();
}

function allocateNextPrintForSurge(db: KageraDatabase, characterId: string): number {
  const row = db
    .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
    .get(characterId) as { next_print: number } | undefined;
  const maxExisting = db
    .prepare(`SELECT COALESCE(MAX(print_number), 0) AS mx FROM cards WHERE character_id = ?`)
    .get(characterId) as { mx: number };
  const allocated = Math.max(row?.next_print ?? 1, (maxExisting?.mx ?? 0) + 1);
  db.prepare(
    `INSERT INTO character_print_counters (character_id, next_print)
     VALUES (?, ?)
     ON CONFLICT(character_id) DO UPDATE SET next_print = excluded.next_print`
  ).run(characterId, allocated + 1);
  return allocated;
}

export function spawnSurgeEventTx(
  db: KageraDatabase,
  options: {
    guildId: string;
    channelId: string;
    now?: number;
    randomFn?: () => number;
    fuseDurationMs?: number;
  }
): ActiveSurgeEventRecord {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT * FROM active_surge_events WHERE guild_id = ? AND status = 'active' LIMIT 1`)
      .get(options.guildId) as RawSurgeRow | undefined;
    if (existing) {
      throw new EconomyError(409, "A **Server Surge** is already active in this server!");
    }

    // Guarantee a released Ultra-Popular / Popular character (NEVER leaks #upcoming-cards!)
    const released = getReleasedCharacters(now);
    const hypePool = released.filter(
      (c) => c.popularityTier === "ultra_popular" || c.popularityTier === "popular"
    );
    const pool = hypePool.length > 0 ? hypePool : released;
    // Prefer low-print hype cards where print_number <= 10 if available!
    const lowPrintHype: CharacterDef[] = [];
    const printCheck = db.prepare(
      `SELECT COALESCE(MAX(print_number), 0) AS mx FROM cards WHERE character_id = ?`
    );
    for (const c of pool) {
      const r = printCheck.get(c.id) as { mx: number } | undefined;
      if ((r?.mx ?? 0) < 10) lowPrintHype.push(c);
    }
    const finalPool = lowPrintHype.length > 0 ? lowPrintHype : pool;
    const chosen =
      finalPool[Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * finalPool.length)] ??
      finalPool[0];

    const printNumber = allocateNextPrintForSurge(db, chosen.id);
    const id = `srg_${crypto.randomBytes(4).toString("hex")}`;
    const fuseMs =
      options.fuseDurationMs ??
      SURGE_FUSE_MIN_MS +
        Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * (SURGE_FUSE_MAX_MS - SURGE_FUSE_MIN_MS));
    const fuseEndsAt = now + fuseMs;
    const maxEndsAt = now + Math.max(fuseMs + 6_000, SURGE_MAX_DURATION_MS);

    db.prepare(
      `INSERT INTO active_surge_events
        (id, guild_id, channel_id, message_id, character_id, print_number, stars, holder_id, snatch_count, snatchers_json, status, minted_card_code, started_at, fuse_ends_at, max_ends_at, resolved_at)
       VALUES (?, ?, ?, NULL, ?, ?, 5, NULL, 0, '{}', 'active', NULL, ?, ?, ?, NULL)`
    ).run(id, options.guildId, options.channelId, chosen.id, printNumber, now, fuseEndsAt, maxEndsAt);

    return getSurgeById(db, id)!;
  });

  return tx();
}

export function setSurgeMessageRef(
  db: KageraDatabase,
  surgeId: string,
  messageId: string
): void {
  db.prepare(`UPDATE active_surge_events SET message_id = ? WHERE id = ?`).run(messageId, surgeId);
}

export interface SnatchSurgeResult {
  surge: ActiveSurgeEventRecord;
  previousHolderId: string | null;
  newHolderId: string;
}

export function snatchSurgeCardTx(
  db: KageraDatabase,
  surgeId: string,
  userId: string,
  now: number = Date.now()
): SnatchSurgeResult {
  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT * FROM active_surge_events WHERE id = ?`)
      .get(surgeId) as RawSurgeRow | undefined;

    if (!row) {
      throw new EconomyError(404, "That Server Surge drop no longer exists.");
    }
    if (row.status !== "active" || now >= row.fuse_ends_at) {
      throw new EconomyError(410, "Too late — the secret fuse already blew!");
    }
    if (row.holder_id === userId) {
      throw new EconomyError(409, "You already have your hands on the card! Hold on until the fuse blows!");
    }

    let snatchers: Record<string, number> = {};
    try {
      const parsed = JSON.parse(row.snatchers_json);
      if (parsed && typeof parsed === "object") snatchers = parsed as Record<string, number>;
    } catch {
      snatchers = {};
    }

    const lastClick = snatchers[userId] ?? 0;
    if (lastClick > 0 && now - lastClick < SURGE_SNATCH_COOLDOWN_MS) {
      const rem = ((SURGE_SNATCH_COOLDOWN_MS - (now - lastClick)) / 1000).toFixed(1);
      throw new EconomyError(429, `Snatch recovering — wait **${rem}s** before snatching again!`);
    }

    ensureUserExists(db, userId, now);
    snatchers[userId] = now;
    const previousHolderId = row.holder_id;

    // Secret hot-potato fuse micro-extension (capped strictly at max_ends_at so it ALWAYS resolves!)
    const nudgedFuse = Math.min(
      row.max_ends_at,
      Math.max(row.fuse_ends_at + SURGE_SNATCH_EXTEND_MS, now + SURGE_MIN_REMAINING_AFTER_SNATCH_MS)
    );

    db.prepare(
      `UPDATE active_surge_events
       SET holder_id = ?,
           snatch_count = snatch_count + 1,
           snatchers_json = ?,
           fuse_ends_at = ?
       WHERE id = ?`
    ).run(userId, JSON.stringify(snatchers), nudgedFuse, surgeId);

    return {
      surge: getSurgeById(db, surgeId)!,
      previousHolderId,
      newHolderId: userId,
    };
  });

  return tx();
}

export interface ResolvedSurgeResult {
  surge: ActiveSurgeEventRecord;
  winnerId: string | null;
  mintedCard: OwnedCard | null;
}

export function resolveSurgeEventTx(
  db: KageraDatabase,
  surgeId: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): ResolvedSurgeResult | null {
  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT * FROM active_surge_events WHERE id = ?`)
      .get(surgeId) as RawSurgeRow | undefined;

    if (!row || row.status !== "active") return null;

    if (!row.holder_id) {
      db.prepare(
        `UPDATE active_surge_events SET status = 'expired', resolved_at = ? WHERE id = ?`
      ).run(now, surgeId);
      return {
        surge: getSurgeById(db, surgeId)!,
        winnerId: null,
        mintedCode: null as string | null,
      };
    }

    const winnerId = row.holder_id;
    ensureUserExists(db, winnerId, now);

    // Mint the exact 5★ Natural Mint low-print Surge card atomically!
    const usedCodes = new Set<string>(
      (db.prepare(`SELECT code FROM cards`).all() as Array<{ code: string }>).map((r) => r.code)
    );
    const globalRow = db
      .prepare(`SELECT value FROM global_meta WHERE key = 'total_drops_issued'`)
      .get() as { value?: string } | undefined;
    const dropCount = Number(globalRow?.value ?? 0) || 0;
    const code = generateUniqueCardCode(usedCodes, dropCount, randomFn, OG_CODE_THRESHOLD);

    db.prepare(
      `INSERT INTO cards
        (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at, tag, is_locked)
       VALUES (?, ?, ?, ?, 5, 1, NULL, 'default_silver', NULL, ?, NULL, ?, 'server_surge', ?, ?, 'surge', 0)`
    ).run(code, winnerId, row.character_id, row.print_number, DEFAULT_ART_FINISH, row.started_at, winnerId, now);

    // Record permanent Legacy provenance for the Surge victory!
    db.prepare(
      `INSERT INTO card_legacy (card_code, steals_survived, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(card_code) DO UPDATE SET steals_survived = excluded.steals_survived, updated_at = excluded.updated_at`
    ).run(code, row.snatch_count, now);

    db.prepare(
      `INSERT INTO global_meta (key, value) VALUES ('total_drops_issued', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(String(dropCount + 1));

    db.prepare(
      `UPDATE active_surge_events
       SET status = 'claimed', minted_card_code = ?, resolved_at = ?
       WHERE id = ?`
    ).run(code, now, surgeId);

    return {
      surge: getSurgeById(db, surgeId)!,
      winnerId,
      mintedCode: code,
    };
  });

  const out = tx();
  if (!out) return null;
  const mintedCard = out.mintedCode ? getCardByCode(db, out.mintedCode)?.card ?? null : null;
  return {
    surge: out.surge,
    winnerId: out.winnerId,
    mintedCard,
  };
}

export function resolveAllDueSurgeEventsTx(
  db: KageraDatabase,
  now: number = Date.now()
): ResolvedSurgeResult[] {
  const dueRows = db
    .prepare(
      `SELECT id FROM active_surge_events WHERE status = 'active' AND fuse_ends_at <= ?`
    )
    .all(now) as Array<{ id: string }>;

  const results: ResolvedSurgeResult[] = [];
  for (const r of dueRows) {
    const res = resolveSurgeEventTx(db, r.id, now);
    if (res) results.push(res);
  }
  return results;
}

// ===========================================================================
// 3. MYTHIC CARD AWAKENING — 4-TIER ENHANCEMENT (5 → 10 → 15 → 25 TICKETS)
//    Easy-Hook, Hardcore-Endgame · Zero Pity · 0% Card Break / Downgrade
// ===========================================================================

export const AWAKEN_MIN_STARS = 5;
export const AWAKEN_MIN_DUEL_KOS = 5;
export const AWAKEN_MIN_BOND_LEVEL = 3;
export const AWAKEN_MAX_TIER = 4;

export interface AwakeningTierSpec {
  tier: 1 | 2 | 3 | 4;
  name: string;
  sealLabel: string;
  ticketCost: number;
  successRate: number; // Pure Flat RNG (Zero Pity!)
  effortBonusPct: number;
}

export const AWAKENING_TIERS: readonly AwakeningTierSpec[] = [
  { tier: 1, name: "Awakened I",   sealLabel: "AWAKENED I",   ticketCost: 5,  successRate: 1.00, effortBonusPct: 8  },
  { tier: 2, name: "Awakened II",  sealLabel: "AWAKENED II",  ticketCost: 10, successRate: 0.65, effortBonusPct: 15 },
  { tier: 3, name: "Awakened III", sealLabel: "AWAKENED III", ticketCost: 15, successRate: 0.40, effortBonusPct: 22 },
  { tier: 4, name: "Mythic IV",    sealLabel: "MYTHIC IV",    ticketCost: 25, successRate: 0.20, effortBonusPct: 30 },
];

export function getAwakeningTierSpec(tier: number): AwakeningTierSpec | null {
  return AWAKENING_TIERS.find((t) => t.tier === tier) ?? null;
}

export const AWAKENED_CHARACTER_TITLES: Readonly<Record<string, string>> = {
  gojo: "THE HONORED ONE",
  sukuna: "KING OF CURSES",
  toji: "SORCERER KILLER",
  yuta: "CURSED PRODIGY",
  mahoraga: "DIVINE GENERAL",
  hajime_kashimo: "GOD OF LIGHTNING",
  kinji_hakari: "RESTLESS GAMBLER",
  choso: "BLOOD ELDEST",
  geto: "CURSE MANIPULATOR",
  jinwoo: "SHADOW MONARCH",
  igris: "BLOOD-RED COMMANDER",
  beru: "ANT KING MARSHAL",
  chahaein: "SWORD DANCER",
  luffy: "GEAR 5 · SUN GOD",
  zoro: "KING OF HELL",
  ace: "FIRE FIST LEGACY",
  shanks: "RED-HAIRED EMPEROR",
  naruto_uzumaki: "SEVENTH HOKAGE",
  sasuke: "SHADOW HOKAGE",
  itachi: "CLAN PHANTOM",
  kakashi: "COPY NINJA",
  madara: "GHOST OF THE UCHIHA",
  minato: "YELLOW FLASH",
  pain_nagato: "SIX PATHS GOD",
  killua: "GODSPEED ASSASSIN",
  gon: "LIMITLESS HUNTER",
  hisoka: "PHANTOM MAGICIAN",
  kurapika: "SCARLET AVENGER",
  denji: "HERO OF HELL",
  makima: "CONTROL DEVIL",
  power: "BLOOD FIEND",
  reze: "BOMB DEVIL",
  frieren: "SLAYER OF DEMONS",
  levi: "HUMANITY'S STRONGEST",
  eren: "FOUNDING TITAN",
  mikasa: "CRIMSON BLADE",
  guts: "BLACK SWORDSMAN",
  ichigo: "TRUE ZANGETSU",
  aizen: "TRANSCENDENT LORD",
  yoruichi_shihouin: "FLASH GODDESS",
  tanjiro: "SUN BREATHER",
  esdeath: "ICE EMPEROR",
  michael_kaiser: "BLUE ROSE EMPEROR",
  yami_sukehiro: "DARK MAGIC CAPTAIN",
  secre_swallowtail: "ETERNAL SEALER",
  taro_sakamoto: "LEGENDARY HITMAN",
  yoichi_nagumo: "MASTER OF DISGUISE",
  rion_akao: "KILLING PATHS",
  osaragi: "BLACK VEIL REAPER",
  rias_gremory: "CRIMSON RUIN PRINCESS",
  marin_kitagawa: "COSPLAY MUSE",
  manjirou_sano: "INVINCIBLE MIKEY",
  senju_kawarasagi: "UNMATCHED BRAHMAN",
  zerotwo: "DARLING OF FRANXX",
  alucard: "NOSFERATU KING",
  gilgamesh: "KING OF HEROES",
  kaneki: "ONE-EYED KING",
  dokja: "DEMON KING OF SALVATION",
  joonghyuk: "SUPREME REGRESSOR",
  musashi: "INVINCIBLE UNDER HEAVEN",
  violet: "AUTO MEMORY DOLL",
  lelouch: "EMPEROR OF REBELLION",
  light: "GOD OF THE NEW WORLD",
  lawliet: "WORLD'S GREATEST DETECTIVE",
  mob: "100% ESPER",
};

export function getAwakenedTitleForCharacter(characterId: string): string {
  const exact = AWAKENED_CHARACTER_TITLES[characterId];
  if (exact) return exact;
  const ch = getCharacterById(characterId);
  if (ch.mediaOrigin === "manhwa") return "AWAKENED MONARCH";
  if (ch.mediaOrigin === "manga") return "MYTHIC LEGEND";
  if (ch.mediaOrigin === "ghibli") return "SPIRIT SOVEREIGN";
  if (ch.mediaOrigin === "comics") return "OMEGA ASCENDED";
  return "AWAKENED SOVEREIGN";
}

export interface CardAwakeningCheck {
  card: OwnedCard;
  characterName: string;
  series: string;
  targetAwakenedTitle: string;
  currentTier: number; // 0..4
  isMaxTier: boolean;
  nextTier: AwakeningTierSpec | null;
  starsOk: boolean;
  duelKos: number;
  duelKosOk: boolean;
  bondLevel: number;
  bondOk: boolean;
  ticketsOwned: number;
  ticketsRequired: number;
  ticketsOk: boolean;
  canEnhance: boolean;
  currentEffort: number;
  projectedEffort: number;
  effortGain: number;
}

export function inspectCardAwakening(
  db: KageraDatabase,
  userId: string,
  cardCode: string
): CardAwakeningCheck {
  const lookup = getCardByCode(db, cardCode);
  if (!lookup) {
    throw new EconomyError(404, `Card \`[${cardCode}]\` was not found.`);
  }
  if (lookup.ownerId !== userId) {
    throw new EconomyError(403, `Only the owner of \`[${lookup.card.code}]\` can awaken it.`);
  }

  const card = lookup.card;
  const ch = getCharacterById(card.characterId);
  const legacyRow = db
    .prepare(`SELECT duel_kos FROM card_legacy WHERE card_code = ?`)
    .get(card.code) as { duel_kos?: number } | undefined;
  const duelKos = Number(legacyRow?.duel_kos ?? 0);
  const bondLevel = card.bondLevel ?? 0;

  const currentTier = Math.max(
    card.isAwakened ? 1 : 0,
    Math.min(AWAKEN_MAX_TIER, Math.floor(card.awakenedTier ?? 0))
  );
  const isMaxTier = currentTier >= AWAKEN_MAX_TIER;
  const nextTier = isMaxTier ? null : getAwakeningTierSpec(currentTier + 1);

  const ticketsOwned = getItemQty(db, userId, "tickets");
  const ticketsRequired = nextTier?.ticketCost ?? 0;

  const starsOk = currentTier >= 1 || card.stars >= AWAKEN_MIN_STARS;
  const duelKosOk = currentTier >= 1 || duelKos >= AWAKEN_MIN_DUEL_KOS;
  const bondOk = currentTier >= 1 || bondLevel >= AWAKEN_MIN_BOND_LEVEL;
  const ticketsOk = !isMaxTier && ticketsOwned >= ticketsRequired;

  const currentEffort = computeCardStats(card).effort;
  const projectedEffort =
    isMaxTier || !nextTier
      ? currentEffort
      : computeCardStats({
          ...card,
          isAwakened: true,
          awakenedTier: nextTier.tier,
        }).effort;

  return {
    card,
    characterName: ch.name,
    series: ch.series,
    targetAwakenedTitle: card.awakenedTitle ?? getAwakenedTitleForCharacter(card.characterId),
    currentTier,
    isMaxTier,
    nextTier,
    starsOk,
    duelKos,
    duelKosOk,
    bondLevel,
    bondOk,
    ticketsOwned,
    ticketsRequired,
    ticketsOk,
    canEnhance: !isMaxTier && starsOk && duelKosOk && bondOk && ticketsOk,
    currentEffort,
    projectedEffort,
    effortGain: Math.max(0, projectedEffort - currentEffort),
  };
}

export interface AwakenCardResult {
  succeeded: boolean;
  card: OwnedCard;
  characterName: string;
  series: string;
  awakenedTitle: string;
  previousTier: number;
  attemptedTier: AwakeningTierSpec;
  newTier: number;
  ticketsSpent: number;
  ticketsRemaining: number;
  previousEffort: number;
  newEffort: number;
  effortGain: number;
}

export function awakenCardTx(
  db: KageraDatabase,
  userId: string,
  cardCode: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): AwakenCardResult {
  const tx = db.transaction(() => {
    const check = inspectCardAwakening(db, userId, cardCode);
    if (check.isMaxTier || !check.nextTier) {
      throw new EconomyError(
        409,
        `**${check.characterName}** \`[${check.card.code}]\` is already at **MYTHIC IV (MAX)** as **${check.targetAwakenedTitle}**!`
      );
    }
    if (isCardInOpenTrade(db, check.card.code)) {
      throw new EconomyError(409, `Cancel your open trade on \`[${check.card.code}]\` before enhancing it.`);
    }
    if (check.card.isListedOnMarket) {
      throw new EconomyError(409, `Unlist \`[${check.card.code}]\` from the Market before enhancing it.`);
    }

    const missing: string[] = [];
    if (!check.starsOk) missing.push(`5★ Quality (currently ${check.card.stars}★)`);
    if (!check.duelKosOk) {
      missing.push(`${AWAKEN_MIN_DUEL_KOS} Duel KOs (currently ${check.duelKos}/${AWAKEN_MIN_DUEL_KOS})`);
    }
    if (!check.bondOk) {
      missing.push(`Bond Lv.${AWAKEN_MIN_BOND_LEVEL} (currently Lv.${check.bondLevel}/${AWAKEN_MIN_BOND_LEVEL})`);
    }
    if (!check.ticketsOk) {
      missing.push(
        `${check.ticketsRequired} Drop Tickets (have ${check.ticketsOwned})`
      );
    }

    if (missing.length > 0) {
      throw new EconomyError(400, `Missing Awakening requirements:\n• ${missing.join("\n• ")}`);
    }

    const targetSpec = check.nextTier;
    consumeItemQty(db, userId, "tickets", targetSpec.ticketCost, "Drop Tickets");
    const ticketsRemaining = getItemQty(db, userId, "tickets");

    // Pure Flat RNG (Zero Pity, 0% Break / 0% Downgrade)
    const roll = Math.max(0, Math.min(0.999999, randomFn()));
    const succeeded = targetSpec.successRate >= 1 || roll < targetSpec.successRate;
    const title = check.targetAwakenedTitle;

    if (succeeded) {
      db.prepare(
        `UPDATE cards
         SET is_awakened = 1, awakened_tier = ?, awakened_title = ?, awakened_at = ?
         WHERE code = ? AND owner_id = ?`
      ).run(targetSpec.tier, title, now, check.card.code, userId);
      awardSeasonPassXpTx(db, userId, SEASON_XP_SOURCES.craft, now);
      recordClanWarPointsTx(db, userId, "craft", 60, now);
    }

    const updatedLookup = getCardByCode(db, check.card.code)!;
    const newEffort = computeCardStats(updatedLookup.card).effort;

    return {
      succeeded,
      card: updatedLookup.card,
      characterName: check.characterName,
      series: check.series,
      awakenedTitle: title,
      previousTier: check.currentTier,
      attemptedTier: targetSpec,
      newTier: succeeded ? targetSpec.tier : check.currentTier,
      ticketsSpent: targetSpec.ticketCost,
      ticketsRemaining,
      previousEffort: check.currentEffort,
      newEffort,
      effortGain: Math.max(0, newEffort - check.currentEffort),
    };
  });

  return tx();
}

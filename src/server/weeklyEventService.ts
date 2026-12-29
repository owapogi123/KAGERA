import {
  WEEKEND_CHARM_STACKED_MULTIPLIER,
  WEEKEND_WISHLIST_WEIGHT_MULTIPLIER,
  WISHLIST_CHARM_WEIGHT_MULTIPLIER,
} from "../web/engine/dropRates";
import type { KageraDatabase } from "./db";
import type { ItemSlug } from "../web/engine/economy";

function ensureEventUserExists(db: KageraDatabase, userId: string, now: number): void {
  db.prepare(
    `INSERT OR IGNORE INTO users
       (user_id, last_daily_at, last_drop_at, last_grab_at, last_work_at, last_minigame_at, wishlist_charm_until, created_at)
     VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, ?)`
  ).run(userId, now);
}

function addEventItemQty(db: KageraDatabase, userId: string, slug: ItemSlug, delta: number): void {
  if (delta <= 0) return;
  db.prepare(
    `INSERT INTO user_inventory (user_id, item_slug, quantity)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, item_slug) DO UPDATE SET quantity = quantity + excluded.quantity`
  ).run(userId, slug, delta);
}

// ---------------------------------------------------------------------------
// Constants & Prize Schedule
// ---------------------------------------------------------------------------

/** 15% chance per 3-card drop during Weekend Boost to award +1 Bonus Glass Star Entity */
export const WEEKEND_GLASS_STAR_BONUS_CHANCE = 0.15;

export type WeeklyEventCategory = "drops" | "duels";

export interface WeeklyPrizeTier {
  rank: 1 | 2 | 3;
  gold: number;
  inkEssence: number;
  tickets: number;
  glassStars: number;
  titleDrops: string | null;
  titleDuels: string | null;
}

// Strict Ticket Economy Law: 0 Tickets in Weekly Leaderboards (Cosmetics & Effort Materials instead!)
export const WEEKLY_PRIZE_TIERS: readonly WeeklyPrizeTier[] = [
  {
    rank: 1,
    gold: 1500,
    inkEssence: 120,
    tickets: 0,
    glassStars: 3,
    titleDrops: "Drop Sovereign",
    titleDuels: "Duel Champion",
  },
  {
    rank: 2,
    gold: 750,
    inkEssence: 65,
    tickets: 0,
    glassStars: 2,
    titleDrops: null,
    titleDuels: null,
  },
  {
    rank: 3,
    gold: 400,
    inkEssence: 35,
    tickets: 0,
    glassStars: 1,
    titleDrops: null,
    titleDuels: null,
  },
] as const;

// ---------------------------------------------------------------------------
// Weekend Boost & ISO Week Timing Helpers (UTC, 100% automatic)
// ---------------------------------------------------------------------------

export interface WeekendBoostStatus {
  active: boolean;
  /** Wishlist weight multiplier when user has NO Wishlist Charm (2.0 on weekends, 1.0 weekdays) */
  baseWishlistMultiplier: number;
  /** Wishlist weight multiplier when user ALSO has Wishlist Charm (5.0 on weekends, 3.5 weekdays) */
  charmWishlistMultiplier: number;
  /** Probability [0..1] of dropping +1 Bonus Glass Star Entity on each 3-card drop */
  bonusGlassStarChance: number;
  /** If active: UTC ms when current weekend ends (Monday 00:00 UTC). Otherwise null. */
  endsAt: number | null;
  /** If inactive: UTC ms when next weekend starts (Saturday 00:00 UTC). Otherwise null. */
  nextStartsAt: number | null;
}

export function getWeekendBoostStatus(now: number = Date.now()): WeekendBoostStatus {
  const d = new Date(now);
  const utcDay = d.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const startOfTodayUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const DAY_MS = 24 * 60 * 60 * 1000;

  if (utcDay === 6 || utcDay === 0) {
    // Saturday -> ends in 2 days (Mon 00:00 UTC); Sunday -> ends in 1 day (Mon 00:00 UTC)
    const daysUntilMonday = utcDay === 6 ? 2 : 1;
    return {
      active: true,
      baseWishlistMultiplier: WEEKEND_WISHLIST_WEIGHT_MULTIPLIER,
      charmWishlistMultiplier: WEEKEND_CHARM_STACKED_MULTIPLIER,
      bonusGlassStarChance: WEEKEND_GLASS_STAR_BONUS_CHANCE,
      endsAt: startOfTodayUtc + daysUntilMonday * DAY_MS,
      nextStartsAt: null,
    };
  }

  // Mon (1) -> 5 days, Tue (2) -> 4, Wed (3) -> 3, Thu (4) -> 2, Fri (5) -> 1
  const daysUntilSaturday = 6 - utcDay;
  return {
    active: false,
    baseWishlistMultiplier: 1.0,
    charmWishlistMultiplier: WISHLIST_CHARM_WEIGHT_MULTIPLIER,
    bonusGlassStarChance: 0,
    endsAt: null,
    nextStartsAt: startOfTodayUtc + daysUntilSaturday * DAY_MS,
  };
}

export function computeEffectiveWishlistMultiplier(
  charmActive: boolean,
  now: number = Date.now()
): { multiplier: number; weekendActive: boolean } {
  const weekend = getWeekendBoostStatus(now);
  if (weekend.active) {
    return {
      multiplier: charmActive
        ? weekend.charmWishlistMultiplier
        : weekend.baseWishlistMultiplier,
      weekendActive: true,
    };
  }
  return {
    multiplier: charmActive ? WISHLIST_CHARM_WEIGHT_MULTIPLIER : 1.0,
    weekendActive: false,
  };
}

export interface IsoWeekBounds {
  weekKey: string;
  startsAt: number;
  endsAt: number;
}

export function getEventWeekBounds(now: number = Date.now()): IsoWeekBounds {
  const d = new Date(now);
  const utcMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  const DAY_MS = 24 * 60 * 60 * 1000;
  const mondayUtc = utcMidnight - (dayNum - 1) * DAY_MS;
  const nextMondayUtc = mondayUtc + 7 * DAY_MS;

  // ISO week number from Thursday of this week
  const thursday = new Date(mondayUtc + 3 * DAY_MS);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const weekNo = Math.ceil(((thursday.getTime() - yearStart) / DAY_MS + 1) / 7);
  const weekKey = `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;

  return {
    weekKey,
    startsAt: mondayUtc,
    endsAt: nextMondayUtc,
  };
}

// ---------------------------------------------------------------------------
// Live Weekly Score Tracking
// ---------------------------------------------------------------------------

export function recordWeeklyDropScore(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): void {
  const { weekKey } = getEventWeekBounds(now);
  db.prepare(
    `INSERT INTO weekly_event_scores (week_key, user_id, drops_count, duel_wins, updated_at)
     VALUES (?, ?, 1, 0, ?)
     ON CONFLICT(week_key, user_id) DO UPDATE
       SET drops_count = drops_count + 1, updated_at = excluded.updated_at`
  ).run(weekKey, userId, now);
}

export function recordWeeklyDuelWin(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): void {
  if (!userId || userId === "ARCHIVE_AI") return;
  const { weekKey } = getEventWeekBounds(now);
  db.prepare(
    `INSERT INTO weekly_event_scores (week_key, user_id, drops_count, duel_wins, updated_at)
     VALUES (?, ?, 0, 1, ?)
     ON CONFLICT(week_key, user_id) DO UPDATE
       SET duel_wins = duel_wins + 1, updated_at = excluded.updated_at`
  ).run(weekKey, userId, now);
}

// ---------------------------------------------------------------------------
// Automatic Weekly Prize Settlement
// ---------------------------------------------------------------------------

export interface WeeklyEventAwardEntry {
  weekKey: string;
  category: WeeklyEventCategory;
  rank: 1 | 2 | 3;
  userId: string;
  score: number;
  goldAwarded: number;
  ticketsAwarded: number;
  glassStarsAwarded: number;
  titleAwarded: string | null;
  awardedAt: number;
}

/**
 * Automatically finalizes any completed ISO week (`week_key < currentWeekKey`) that has
 * recorded scores and hasn't been awarded yet. Idempotent via PRIMARY KEY (week_key, category, rank).
 */
export function settleCompletedWeeksTx(
  db: KageraDatabase,
  now: number = Date.now()
): WeeklyEventAwardEntry[] {
  const currentWeekKey = getEventWeekBounds(now).weekKey;

  const tx = db.transaction(() => {
    const pastWeeks = db
      .prepare(
        `SELECT DISTINCT week_key
         FROM weekly_event_scores
         WHERE week_key < ?
         ORDER BY week_key ASC`
      )
      .all(currentWeekKey) as { week_key: string }[];

    const newlyAwarded: WeeklyEventAwardEntry[] = [];

    for (const { week_key: weekKey } of pastWeeks) {
      const categories: { category: WeeklyEventCategory; col: "drops_count" | "duel_wins" }[] = [
        { category: "drops", col: "drops_count" },
        { category: "duels", col: "duel_wins" },
      ];

      for (const { category, col } of categories) {
        const existing = db
          .prepare(
            `SELECT 1 FROM weekly_event_awards WHERE week_key = ? AND category = ? LIMIT 1`
          )
          .get(weekKey, category);
        if (existing) continue;

        const topRows = db
          .prepare(
            `SELECT user_id, ${col} AS score
             FROM weekly_event_scores
             WHERE week_key = ? AND ${col} > 0
             ORDER BY ${col} DESC, updated_at ASC
             LIMIT 3`
          )
          .all(weekKey) as { user_id: string; score: number }[];

        for (let i = 0; i < topRows.length; i += 1) {
          const row = topRows[i];
          const tier = WEEKLY_PRIZE_TIERS[i];
          if (!tier) break;

          ensureEventUserExists(db, row.user_id, now);
          if (tier.gold > 0) addEventItemQty(db, row.user_id, "gold", tier.gold);
          if (tier.inkEssence > 0) addEventItemQty(db, row.user_id, "ink_essence", tier.inkEssence);
          if (tier.tickets > 0) addEventItemQty(db, row.user_id, "tickets", tier.tickets);
          if (tier.glassStars > 0) {
            addEventItemQty(db, row.user_id, "glass_star_entity", tier.glassStars);
          }

          const titleAwarded = category === "drops" ? tier.titleDrops : tier.titleDuels;
          if (titleAwarded) {
            db.prepare(`UPDATE users SET event_title = ? WHERE user_id = ?`).run(
              titleAwarded,
              row.user_id
            );
          }

          db.prepare(
            `INSERT INTO weekly_event_awards
              (week_key, category, rank, user_id, score, gold_awarded, tickets_awarded, glass_stars_awarded, title_awarded, awarded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            weekKey,
            category,
            tier.rank,
            row.user_id,
            row.score,
            tier.gold,
            tier.tickets,
            tier.glassStars,
            titleAwarded,
            now
          );

          newlyAwarded.push({
            weekKey,
            category,
            rank: tier.rank,
            userId: row.user_id,
            score: row.score,
            goldAwarded: tier.gold,
            ticketsAwarded: tier.tickets,
            glassStarsAwarded: tier.glassStars,
            titleAwarded,
            awardedAt: now,
          });
        }
      }
    }

    return newlyAwarded;
  });

  return tx();
}

// ---------------------------------------------------------------------------
// Weekly Event Hub Snapshot (for `kevent` / `/event`)
// ---------------------------------------------------------------------------

export interface WeeklyEventLeaderboardRow {
  rank: number;
  userId: string;
  score: number;
}

export interface WeeklyEventSnapshot {
  week: IsoWeekBounds;
  weekend: WeekendBoostStatus;
  dropTop: WeeklyEventLeaderboardRow[];
  duelTop: WeeklyEventLeaderboardRow[];
  userDrops: number;
  userDropRank: number | null;
  userDuelWins: number;
  userDuelRank: number | null;
  userEventTitle: string | null;
  lastSettledWeekKey: string | null;
  lastWeekAwards: WeeklyEventAwardEntry[];
}

export function getWeeklyEventSnapshot(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): WeeklyEventSnapshot {
  // Always ensure completed weeks are settled automatically before reading
  settleCompletedWeeksTx(db, now);

  const week = getEventWeekBounds(now);
  const weekend = getWeekendBoostStatus(now);

  const dropRows = db
    .prepare(
      `SELECT user_id, drops_count AS score
       FROM weekly_event_scores
       WHERE week_key = ? AND drops_count > 0
       ORDER BY drops_count DESC, updated_at ASC`
    )
    .all(week.weekKey) as { user_id: string; score: number }[];

  const duelRows = db
    .prepare(
      `SELECT user_id, duel_wins AS score
       FROM weekly_event_scores
       WHERE week_key = ? AND duel_wins > 0
       ORDER BY duel_wins DESC, updated_at ASC`
    )
    .all(week.weekKey) as { user_id: string; score: number }[];

  const dropTop = dropRows.slice(0, 5).map((r, i) => ({
    rank: i + 1,
    userId: r.user_id,
    score: r.score,
  }));
  const duelTop = duelRows.slice(0, 5).map((r, i) => ({
    rank: i + 1,
    userId: r.user_id,
    score: r.score,
  }));

  const userDropIdx = dropRows.findIndex((r) => r.user_id === userId);
  const userDuelIdx = duelRows.findIndex((r) => r.user_id === userId);

  const titleRow = db
    .prepare(`SELECT event_title FROM users WHERE user_id = ?`)
    .get(userId) as { event_title: string | null } | undefined;

  const latestWeekRow = db
    .prepare(`SELECT week_key FROM weekly_event_awards ORDER BY week_key DESC LIMIT 1`)
    .get() as { week_key: string } | undefined;

  let lastWeekAwards: WeeklyEventAwardEntry[] = [];
  if (latestWeekRow) {
    const awardRows = db
      .prepare(
        `SELECT week_key, category, rank, user_id, score, gold_awarded, tickets_awarded, glass_stars_awarded, title_awarded, awarded_at
         FROM weekly_event_awards
         WHERE week_key = ?
         ORDER BY category ASC, rank ASC`
      )
      .all(latestWeekRow.week_key) as {
      week_key: string;
      category: WeeklyEventCategory;
      rank: 1 | 2 | 3;
      user_id: string;
      score: number;
      gold_awarded: number;
      tickets_awarded: number;
      glass_stars_awarded: number;
      title_awarded: string | null;
      awarded_at: number;
    }[];

    lastWeekAwards = awardRows.map((a) => ({
      weekKey: a.week_key,
      category: a.category,
      rank: a.rank,
      userId: a.user_id,
      score: a.score,
      goldAwarded: a.gold_awarded,
      ticketsAwarded: a.tickets_awarded,
      glassStarsAwarded: a.glass_stars_awarded,
      titleAwarded: a.title_awarded,
      awardedAt: a.awarded_at,
    }));
  }

  return {
    week,
    weekend,
    dropTop,
    duelTop,
    userDrops: userDropIdx >= 0 ? dropRows[userDropIdx].score : 0,
    userDropRank: userDropIdx >= 0 ? userDropIdx + 1 : null,
    userDuelWins: userDuelIdx >= 0 ? duelRows[userDuelIdx].score : 0,
    userDuelRank: userDuelIdx >= 0 ? userDuelIdx + 1 : null,
    userEventTitle: titleRow?.event_title ?? null,
    lastSettledWeekKey: latestWeekRow?.week_key ?? null,
    lastWeekAwards,
  };
}

import crypto from "node:crypto";
import { FRAMES, type FrameId } from "../web/data/cosmetics";
import { grantUserTitleInternal } from "./codexProfileService";
import type { KageraDatabase } from "./db";
import { addItemQty, ensureUserExists } from "./economyService";
import { getEventWeekBounds } from "./weeklyEventService";

// ===========================================================================
// 1. 30-TIER COLLECTOR SEASON PASS (kpass / /pass) — ZERO TICKET INFLATION
//    Strictly Cosmetic, Effort & Card-Economy Rewards (Gold, Ink, Dust, Glass
//    Stars, Exclusive Collector Titles & Retired Tier-30 Mythic Frame Drop)
// ===========================================================================

export const SEASON_PASS_MAX_TIER = 30;
export const SEASON_PASS_XP_PER_TIER = 100;

export const SEASON_XP_SOURCES = {
  drop: 15,
  claim: 10,
  work: 25,
  craft: 30, // Star polish, Morph, Dye, Frame equip, Awakening
  market: 20, // Listing sold or purchase completed
  crown: 25, // Cursed Crown claim / steal / defense
  daily: 40,
} as const;

export interface SeasonMeta {
  seasonKey: string; // e.g. "2026-12"
  monthLabel: string; // e.g. "Dec 2026"
  title: string; // e.g. "Obsidian Atelier · Dec 2026"
  endsAt: number; // UTC ms of 1st of next month 00:00:00Z
}

const SEASON_THEMES: readonly string[] = [
  "Silver Frost Atelier",
  "Crimson Ink Atelier",
  "Sakura Loom Atelier",
  "Verdant Jade Atelier",
  "Gilded Dawn Atelier",
  "Solstice Foil Atelier",
  "Azure Tide Atelier",
  "Ember Forge Atelier",
  "Autumn Gold Atelier",
  "Eclipse Velvet Atelier",
  "Porcelain Dusk Atelier",
  "Obsidian Atelier",
];

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function getCurrentSeasonKey(now: number = Date.now()): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getSeasonMeta(seasonKey: string): SeasonMeta {
  const [yStr, mStr] = seasonKey.split("-");
  const year = Number.parseInt(yStr ?? "2026", 10) || 2026;
  const monthIdx = Math.max(0, Math.min(11, (Number.parseInt(mStr ?? "1", 10) || 1) - 1));
  const monthLabel = `${MONTH_ABBR[monthIdx]} ${year}`;
  const theme = SEASON_THEMES[monthIdx] ?? "Obsidian Atelier";
  const endsAt = Date.UTC(year, monthIdx + 1, 1, 0, 0, 0);
  return {
    seasonKey,
    monthLabel,
    title: `${theme} · ${monthLabel}`,
    endsAt,
  };
}

export interface SeasonPassTierReward {
  tier: number;
  gold: number;
  inkEssence: number;
  dust4: number;
  glassStars: number;
  titleKind: "artisan" | "sovereign" | null;
  mythicFrameDrop: boolean;
  summary: string;
}

function buildSeasonPassTiers(): SeasonPassTierReward[] {
  const tiers: SeasonPassTierReward[] = [];
  for (let tier = 1; tier <= SEASON_PASS_MAX_TIER; tier += 1) {
    let gold = 0;
    let inkEssence = 0;
    let dust4 = 0;
    let glassStars = 0;
    let titleKind: "artisan" | "sovereign" | null = null;
    let mythicFrameDrop = false;

    if (tier === 30) {
      gold = 600;
      inkEssence = 100;
      dust4 = 40;
      glassStars = 2;
      titleKind = "sovereign";
      mythicFrameDrop = true;
    } else if (tier === 25) {
      gold = 400;
      inkEssence = 65;
      glassStars = 1;
    } else if (tier === 20) {
      gold = 350;
      inkEssence = 55;
      glassStars = 1;
    } else if (tier === 15) {
      gold = 300;
      inkEssence = 50;
      titleKind = "artisan";
    } else if (tier === 10) {
      gold = 250;
      inkEssence = 40;
      glassStars = 1;
    } else if (tier === 5) {
      gold = 200;
      inkEssence = 30;
      dust4 = 15;
    } else if (tier % 3 === 0) {
      inkEssence = 15 + Math.floor(tier * 1.2);
      dust4 = 6 + Math.floor(tier * 0.5);
    } else if (tier % 2 === 0) {
      gold = 120 + tier * 10;
      inkEssence = 10 + Math.floor(tier * 0.6);
    } else {
      gold = 100 + tier * 8;
      dust4 = 5 + Math.floor(tier * 0.4);
    }

    const parts: string[] = [];
    if (gold > 0) parts.push(`${gold.toLocaleString()}g`);
    if (inkEssence > 0) parts.push(`${inkEssence} Ink`);
    if (dust4 > 0) parts.push(`${dust4} 4★ Dust`);
    if (glassStars > 0) parts.push(`${glassStars} Glass Star${glassStars === 1 ? "" : "s"}`);
    if (titleKind === "artisan") parts.push("Seasonal Artisan Title");
    if (titleKind === "sovereign") parts.push("Season Sovereign Title");
    if (mythicFrameDrop) parts.push("Crown Mythic Frame");

    tiers.push({
      tier,
      gold,
      inkEssence,
      dust4,
      glassStars,
      titleKind,
      mythicFrameDrop,
      summary: parts.join(" · "),
    });
  }
  return tiers;
}

export const SEASON_PASS_TIERS: readonly SeasonPassTierReward[] = buildSeasonPassTiers();

export function awardSeasonPassXpTx(
  db: KageraDatabase,
  userId: string,
  xpDelta: number,
  now: number = Date.now()
): { seasonKey: string; xp: number; tier: number } {
  const safeDelta = Math.max(0, Math.floor(xpDelta));
  const seasonKey = getCurrentSeasonKey(now);
  if (safeDelta <= 0) {
    const existing = db
      .prepare(`SELECT xp FROM season_pass_progress WHERE season_key = ? AND user_id = ?`)
      .get(seasonKey, userId) as { xp?: number } | undefined;
    const xp = existing?.xp ?? 0;
    return {
      seasonKey,
      xp,
      tier: Math.min(SEASON_PASS_MAX_TIER, Math.floor(xp / SEASON_PASS_XP_PER_TIER)),
    };
  }

  ensureUserExists(db, userId, now);
  db.prepare(
    `INSERT INTO season_pass_progress (season_key, user_id, xp, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(season_key, user_id) DO UPDATE SET
       xp = xp + excluded.xp,
       updated_at = excluded.updated_at`
  ).run(seasonKey, userId, safeDelta, now);

  const row = db
    .prepare(`SELECT xp FROM season_pass_progress WHERE season_key = ? AND user_id = ?`)
    .get(seasonKey, userId) as { xp: number };
  return {
    seasonKey,
    xp: row.xp,
    tier: Math.min(SEASON_PASS_MAX_TIER, Math.floor(row.xp / SEASON_PASS_XP_PER_TIER)),
  };
}

export interface SeasonPassSnapshot {
  meta: SeasonMeta;
  xp: number;
  currentTier: number;
  xpIntoTier: number;
  xpPerTier: number;
  claimedTiers: number[];
  claimableTiers: SeasonPassTierReward[];
  rank: number | null;
}

export function getUserSeasonPassSnapshot(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): SeasonPassSnapshot {
  const seasonKey = getCurrentSeasonKey(now);
  const meta = getSeasonMeta(seasonKey);

  const row = db
    .prepare(`SELECT xp FROM season_pass_progress WHERE season_key = ? AND user_id = ?`)
    .get(seasonKey, userId) as { xp?: number } | undefined;
  const xp = row?.xp ?? 0;
  const currentTier = Math.min(SEASON_PASS_MAX_TIER, Math.floor(xp / SEASON_PASS_XP_PER_TIER));
  const xpIntoTier =
    currentTier >= SEASON_PASS_MAX_TIER ? SEASON_PASS_XP_PER_TIER : xp % SEASON_PASS_XP_PER_TIER;

  const claimedRows = db
    .prepare(`SELECT tier FROM season_pass_claims WHERE season_key = ? AND user_id = ? ORDER BY tier ASC`)
    .all(seasonKey, userId) as { tier: number }[];
  const claimedSet = new Set(claimedRows.map((r) => r.tier));

  const claimableTiers = SEASON_PASS_TIERS.filter(
    (t) => t.tier <= currentTier && !claimedSet.has(t.tier)
  );

  let rank: number | null = null;
  if (xp > 0) {
    const rankRow = db
      .prepare(
        `SELECT COUNT(*) + 1 AS rk FROM season_pass_progress WHERE season_key = ? AND xp > ?`
      )
      .get(seasonKey, xp) as { rk?: number } | undefined;
    rank = rankRow?.rk ?? null;
  }

  return {
    meta,
    xp,
    currentTier,
    xpIntoTier,
    xpPerTier: SEASON_PASS_XP_PER_TIER,
    claimedTiers: [...claimedSet].sort((a, b) => a - b),
    claimableTiers,
    rank,
  };
}

export interface SeasonPassClaimResult {
  seasonKey: string;
  claimedTiers: number[];
  totalGold: number;
  totalInkEssence: number;
  totalDust4: number;
  totalGlassStars: number;
  titlesUnlocked: string[];
  mythicFrameAwarded: { instanceId: string; frameId: FrameId; frameName: string } | null;
}

function mintSeasonMythicFrame(
  db: KageraDatabase,
  userId: string,
  now: number,
  randomFn: () => number
): { instanceId: string; frameId: FrameId; frameName: string } {
  const mythFrames = FRAMES.filter((f) => f.id.startsWith("myth_"));
  const pool = mythFrames.length > 0 ? mythFrames : FRAMES.filter((f) => f.id !== "common_silver");
  const chosen = pool[Math.floor(randomFn() * pool.length) % pool.length];
  const instanceId = `frm_${crypto.randomBytes(8).toString("hex")}`;
  db.prepare(
    `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
     VALUES (?, ?, 'frame', ?, ?)`
  ).run(instanceId, userId, chosen.id, now);
  return { instanceId, frameId: chosen.id, frameName: chosen.name };
}

export function claimSeasonPassRewardsTx(
  db: KageraDatabase,
  userId: string,
  options: { now?: number; randomFn?: () => number } = {}
): SeasonPassClaimResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const snap = getUserSeasonPassSnapshot(db, userId, now);

    const claimedTiers: number[] = [];
    let totalGold = 0;
    let totalInkEssence = 0;
    let totalDust4 = 0;
    let totalGlassStars = 0;
    const titlesUnlocked: string[] = [];
    let mythicFrameAwarded: SeasonPassClaimResult["mythicFrameAwarded"] = null;

    for (const tierSpec of snap.claimableTiers) {
      const ins = db
        .prepare(
          `INSERT OR IGNORE INTO season_pass_claims (season_key, user_id, tier, claimed_at)
           VALUES (?, ?, ?, ?)`
        )
        .run(snap.meta.seasonKey, userId, tierSpec.tier, now);

      if (ins.changes === 0) continue;

      if (tierSpec.gold > 0) addItemQty(db, userId, "gold", tierSpec.gold);
      if (tierSpec.inkEssence > 0) addItemQty(db, userId, "ink_essence", tierSpec.inkEssence);
      if (tierSpec.dust4 > 0) addItemQty(db, userId, "dust_4", tierSpec.dust4);
      if (tierSpec.glassStars > 0) {
        addItemQty(db, userId, "glass_star_entity", tierSpec.glassStars);
      }
      if (tierSpec.titleKind === "artisan") {
        const title = `Atelier Artisan · ${snap.meta.monthLabel}`;
        grantUserTitleInternal(db, userId, title, "season_pass", now);
        titlesUnlocked.push(title);
      } else if (tierSpec.titleKind === "sovereign") {
        const title = `Season Sovereign · ${snap.meta.monthLabel}`;
        grantUserTitleInternal(db, userId, title, "season_pass", now);
        titlesUnlocked.push(title);
      }
      if (tierSpec.mythicFrameDrop) {
        mythicFrameAwarded = mintSeasonMythicFrame(db, userId, now, randomFn);
      }

      claimedTiers.push(tierSpec.tier);
      totalGold += tierSpec.gold;
      totalInkEssence += tierSpec.inkEssence;
      totalDust4 += tierSpec.dust4;
      totalGlassStars += tierSpec.glassStars;
    }

    return {
      seasonKey: snap.meta.seasonKey,
      claimedTiers,
      totalGold,
      totalInkEssence,
      totalDust4,
      totalGlassStars,
      titlesUnlocked,
      mythicFrameAwarded,
    };
  });

  return tx();
}

// ===========================================================================
// 2. EFFORT-DRIVEN WEEKLY CLAN WARS (kclan war) — ZERO TICKET INFLATION
//    Clans compete on Card Effort worked, High-Star Drops, Crafting, Battles
//    & Global Crown Defenses -> pays Treasury Gold + Cosmetic Ink + Glass Stars
// ===========================================================================

export type ClanWarCategory = "effort" | "drop" | "craft" | "battle" | "crown";

export interface ClanWarPrizeTier {
  rank: 1 | 2 | 3;
  goldTreasury: number;
  inkPerMember: number;
  glassStarsPerMember: number;
  memberTitle: string | null;
}

export const CLAN_WAR_PRIZES: readonly ClanWarPrizeTier[] = [
  {
    rank: 1,
    goldTreasury: 1_500,
    inkPerMember: 80,
    glassStarsPerMember: 2,
    memberTitle: "War Sovereign",
  },
  {
    rank: 2,
    goldTreasury: 900,
    inkPerMember: 45,
    glassStarsPerMember: 1,
    memberTitle: null,
  },
  {
    rank: 3,
    goldTreasury: 500,
    inkPerMember: 25,
    glassStarsPerMember: 0,
    memberTitle: null,
  },
] as const;

export function recordClanWarPointsTx(
  db: KageraDatabase,
  userId: string,
  category: ClanWarCategory,
  points: number,
  now: number = Date.now()
): boolean {
  const safePts = Math.max(0, Math.floor(points));
  if (safePts <= 0) return false;

  const membership = db
    .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
    .get(userId) as { clan_id: string } | undefined;
  if (!membership) return false;

  const weekKey = getEventWeekBounds(now).weekKey;
  const col =
    category === "effort"
      ? "effort_pts"
      : category === "drop"
        ? "drop_pts"
        : category === "craft"
          ? "craft_pts"
          : category === "battle"
            ? "battle_pts"
            : "crown_pts";

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO clan_war_scores
         (week_key, clan_id, effort_pts, drop_pts, craft_pts, battle_pts, crown_pts, total_pts, updated_at)
       VALUES (?, ?, 0, 0, 0, 0, 0, 0, ?)
       ON CONFLICT(week_key, clan_id) DO NOTHING`
    ).run(weekKey, membership.clan_id, now);

    db.prepare(
      `UPDATE clan_war_scores
       SET ${col} = ${col} + ?,
           total_pts = total_pts + ?,
           updated_at = ?
       WHERE week_key = ? AND clan_id = ?`
    ).run(safePts, safePts, now, weekKey, membership.clan_id);

    db.prepare(
      `INSERT INTO clan_war_member_contrib (week_key, clan_id, user_id, pts, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(week_key, clan_id, user_id) DO UPDATE SET
         pts = pts + excluded.pts,
         updated_at = excluded.updated_at`
    ).run(weekKey, membership.clan_id, userId, safePts, now);

    // Accumulate into lifetime ongoing Clan Member Contribution Points (displayed on Clan Dossier!)
    db.prepare(
      `UPDATE clan_members
       SET total_contrib_pts = total_contrib_pts + ?
       WHERE clan_id = ? AND user_id = ?`
    ).run(safePts, membership.clan_id, userId);
  });
  tx();
  return true;
}

export interface SettledClanWarReport {
  weekKey: string;
  rank: 1 | 2 | 3;
  clanId: string;
  clanTag: string;
  clanName: string;
  totalPts: number;
  goldTreasury: number;
  inkPerMember: number;
  glassStarsPerMember: number;
  membersAwarded: number;
}

export function settleExpiredClanWarsTx(
  db: KageraDatabase,
  now: number = Date.now()
): SettledClanWarReport[] {
  const currentWeek = getEventWeekBounds(now).weekKey;
  const tx = db.transaction(() => {
    const unsettledWeeks = db
      .prepare(
        `SELECT DISTINCT cws.week_key
         FROM clan_war_scores cws
         LEFT JOIN clan_war_settlements s ON s.week_key = cws.week_key
         WHERE cws.week_key < ? AND s.week_key IS NULL AND cws.total_pts > 0
         ORDER BY cws.week_key ASC`
      )
      .all(currentWeek) as { week_key: string }[];

    const reports: SettledClanWarReport[] = [];

    for (const { week_key: wk } of unsettledWeeks) {
      const topClans = db
        .prepare(
          `SELECT cws.clan_id, cws.total_pts, c.tag, c.name
           FROM clan_war_scores cws
           INNER JOIN clans c ON c.id = cws.clan_id
           WHERE cws.week_key = ? AND cws.total_pts > 0
           ORDER BY cws.total_pts DESC, cws.updated_at ASC
           LIMIT 3`
        )
        .all(wk) as { clan_id: string; total_pts: number; tag: string; name: string }[];

      for (let i = 0; i < topClans.length; i += 1) {
        const clan = topClans[i];
        const prize = CLAN_WAR_PRIZES[i];
        if (!prize) break;

        db.prepare(
          `UPDATE clans SET treasury_gold = treasury_gold + ?, updated_at = ? WHERE id = ?`
        ).run(prize.goldTreasury, now, clan.clan_id);

        const activeMembers = db
          .prepare(
            `SELECT mc.user_id
             FROM clan_war_member_contrib mc
             INNER JOIN clan_members cm ON cm.clan_id = mc.clan_id AND cm.user_id = mc.user_id
             WHERE mc.week_key = ? AND mc.clan_id = ? AND mc.pts > 0`
          )
          .all(wk, clan.clan_id) as { user_id: string }[];

        for (const m of activeMembers) {
          ensureUserExists(db, m.user_id, now);
          if (prize.inkPerMember > 0) {
            addItemQty(db, m.user_id, "ink_essence", prize.inkPerMember);
          }
          if (prize.glassStarsPerMember > 0) {
            addItemQty(db, m.user_id, "glass_star_entity", prize.glassStarsPerMember);
          }
          if (prize.memberTitle) {
            grantUserTitleInternal(db, m.user_id, prize.memberTitle, "clan_war", now);
          }
        }

        db.prepare(
          `INSERT INTO clan_war_settlements
             (week_key, rank, clan_id, clan_tag, clan_name, total_pts, gold_treasury, ink_per_member, glass_stars_per_member, members_awarded, settled_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          wk,
          prize.rank,
          clan.clan_id,
          clan.tag,
          clan.name,
          clan.total_pts,
          prize.goldTreasury,
          prize.inkPerMember,
          prize.glassStarsPerMember,
          activeMembers.length,
          now
        );

        reports.push({
          weekKey: wk,
          rank: prize.rank,
          clanId: clan.clan_id,
          clanTag: clan.tag,
          clanName: clan.name,
          totalPts: clan.total_pts,
          goldTreasury: prize.goldTreasury,
          inkPerMember: prize.inkPerMember,
          glassStarsPerMember: prize.glassStarsPerMember,
          membersAwarded: activeMembers.length,
        });
      }
    }

    return reports;
  });

  return tx();
}

export interface ClanWarStandingRow {
  rank: number;
  clanId: string;
  tag: string;
  name: string;
  effortPts: number;
  dropPts: number;
  craftPts: number;
  battlePts: number;
  crownPts: number;
  totalPts: number;
}

export interface ClanWarSnapshot {
  weekKey: string;
  nextResetUnix: number;
  standings: ClanWarStandingRow[];
  userClanStanding: ClanWarStandingRow | null;
  userClanTopContributors: Array<{ userId: string; pts: number }>;
  lastSettledWeekKey: string | null;
  lastSettledPodium: SettledClanWarReport[];
}

export function getClanWarSnapshot(
  db: KageraDatabase,
  viewerUserId: string,
  now: number = Date.now()
): ClanWarSnapshot {
  settleExpiredClanWarsTx(db, now);
  const bounds = getEventWeekBounds(now);
  const weekKey = bounds.weekKey;
  const nextResetUnix = Math.floor(bounds.endsAt / 1000);

  const rows = db
    .prepare(
      `SELECT cws.clan_id, c.tag, c.name, cws.effort_pts, cws.drop_pts, cws.craft_pts, cws.battle_pts, cws.crown_pts, cws.total_pts
       FROM clan_war_scores cws
       INNER JOIN clans c ON c.id = cws.clan_id
       WHERE cws.week_key = ? AND cws.total_pts > 0
       ORDER BY cws.total_pts DESC, cws.updated_at ASC
       LIMIT 10`
    )
    .all(weekKey) as Array<{
    clan_id: string;
    tag: string;
    name: string;
    effort_pts: number;
    drop_pts: number;
    craft_pts: number;
    battle_pts: number;
    crown_pts: number;
    total_pts: number;
  }>;

  const standings: ClanWarStandingRow[] = rows.map((r, idx) => ({
    rank: idx + 1,
    clanId: r.clan_id,
    tag: r.tag,
    name: r.name,
    effortPts: r.effort_pts,
    dropPts: r.drop_pts,
    craftPts: r.craft_pts,
    battlePts: r.battle_pts,
    crownPts: r.crown_pts,
    totalPts: r.total_pts,
  }));

  const viewerMembership = db
    .prepare(`SELECT clan_id FROM clan_members WHERE user_id = ?`)
    .get(viewerUserId) as { clan_id: string } | undefined;

  let userClanStanding: ClanWarStandingRow | null = null;
  let userClanTopContributors: Array<{ userId: string; pts: number }> = [];

  if (viewerMembership) {
    userClanStanding = standings.find((s) => s.clanId === viewerMembership.clan_id) ?? null;
    if (!userClanStanding) {
      const ownClan = db
        .prepare(`SELECT id, tag, name FROM clans WHERE id = ?`)
        .get(viewerMembership.clan_id) as { id: string; tag: string; name: string } | undefined;
      if (ownClan) {
        const ownScore = db
          .prepare(`SELECT * FROM clan_war_scores WHERE week_key = ? AND clan_id = ?`)
          .get(weekKey, ownClan.id) as
          | {
              effort_pts: number;
              drop_pts: number;
              craft_pts: number;
              battle_pts: number;
              crown_pts: number;
              total_pts: number;
            }
          | undefined;
        const higher = ownScore
          ? ((db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM clan_war_scores WHERE week_key = ? AND total_pts > ?`
              )
              .get(weekKey, ownScore.total_pts) as { cnt?: number } | undefined)?.cnt ?? 0)
          : 0;
        userClanStanding = {
          rank: ownScore && ownScore.total_pts > 0 ? higher + 1 : 0,
          clanId: ownClan.id,
          tag: ownClan.tag,
          name: ownClan.name,
          effortPts: ownScore?.effort_pts ?? 0,
          dropPts: ownScore?.drop_pts ?? 0,
          craftPts: ownScore?.craft_pts ?? 0,
          battlePts: ownScore?.battle_pts ?? 0,
          crownPts: ownScore?.crown_pts ?? 0,
          totalPts: ownScore?.total_pts ?? 0,
        };
      }
    }

    const contribRows = db
      .prepare(
        `SELECT user_id, pts
         FROM clan_war_member_contrib
         WHERE week_key = ? AND clan_id = ? AND pts > 0
         ORDER BY pts DESC
         LIMIT 5`
      )
      .all(weekKey, viewerMembership.clan_id) as { user_id: string; pts: number }[];
    userClanTopContributors = contribRows.map((c) => ({ userId: c.user_id, pts: c.pts }));
  }

  const lastWeekRow = db
    .prepare(`SELECT MAX(week_key) AS wk FROM clan_war_settlements`)
    .get() as { wk: string | null } | undefined;
  const lastSettledWeekKey = lastWeekRow?.wk ?? null;
  let lastSettledPodium: SettledClanWarReport[] = [];
  if (lastSettledWeekKey) {
    const pRows = db
      .prepare(
        `SELECT week_key, rank, clan_id, clan_tag, clan_name, total_pts, gold_treasury, ink_per_member, glass_stars_per_member, members_awarded
         FROM clan_war_settlements
         WHERE week_key = ?
         ORDER BY rank ASC`
      )
      .all(lastSettledWeekKey) as Array<{
      week_key: string;
      rank: 1 | 2 | 3;
      clan_id: string;
      clan_tag: string;
      clan_name: string;
      total_pts: number;
      gold_treasury: number;
      ink_per_member: number;
      glass_stars_per_member: number;
      members_awarded: number;
    }>;
    lastSettledPodium = pRows.map((p) => ({
      weekKey: p.week_key,
      rank: p.rank,
      clanId: p.clan_id,
      clanTag: p.clan_tag,
      clanName: p.clan_name,
      totalPts: p.total_pts,
      goldTreasury: p.gold_treasury,
      inkPerMember: p.ink_per_member,
      glassStarsPerMember: p.glass_stars_per_member,
      membersAwarded: p.members_awarded,
    }));
  }

  return {
    weekKey,
    nextResetUnix,
    standings,
    userClanStanding,
    userClanTopContributors,
    lastSettledWeekKey,
    lastSettledPodium,
  };
}

// ===========================================================================
// 3. CARD FORGE ONBOARDING MARKER
// ===========================================================================

export function markUserForgeVisited(db: KageraDatabase, userId: string, now: number = Date.now()): void {
  ensureUserExists(db, userId, now);
  db.prepare(`UPDATE users SET forge_visited = 1 WHERE user_id = ? AND forge_visited = 0`).run(userId);
}

import type { KageraDatabase } from "./db";

export type LevelTierId =
  | "wanderer"
  | "initiate"
  | "archivist"
  | "artisan"
  | "vanguard"
  | "ascendant"
  | "sovereign";

export interface LevelTierDef {
  id: LevelTierId;
  level: number;
  title: string;
  roleName: string;
  symbol: string;
  colorHex: string;
  secondaryHex: string;
  glowHex: string;
  colorInt: number;
  tagline: string;
}

export const STARTER_LEVEL_TIER: LevelTierDef = {
  id: "wanderer",
  level: 0,
  title: "Wanderer",
  roleName: "Wanderer",
  symbol: "○",
  colorHex: "#A9A497",
  secondaryHex: "#EFECE4",
  glowHex: "rgba(239, 236, 228, 0.35)",
  colorInt: 0xa9a497,
  tagline: "New arrival to the KAGERA Archive",
};

/**
 * Exact 6 prestige server milestone tiers:
 * Level 5 > Level 10 > Level 15 > Level 30 > Level 45 > Level 50
 */
export const LEVEL_MILESTONES: readonly LevelTierDef[] = [
  {
    id: "initiate",
    level: 5,
    title: "Initiate",
    roleName: "初｜Lv.5 Initiate",
    symbol: "初",
    colorHex: "#74A892",
    secondaryHex: "#CBE6DA",
    glowHex: "rgba(116, 168, 146, 0.42)",
    colorInt: 0x74a892,
    tagline: "First seal awakened in the Archive",
  },
  {
    id: "archivist",
    level: 10,
    title: "Archivist",
    roleName: "蔵｜Lv.10 Archivist",
    symbol: "蔵",
    colorHex: "#5B82B0",
    secondaryHex: "#C5D8EE",
    glowHex: "rgba(91, 130, 176, 0.44)",
    colorInt: 0x5b82b0,
    tagline: "Keeper of the celestial vault records",
  },
  {
    id: "artisan",
    level: 15,
    title: "Artisan",
    roleName: "匠｜Lv.15 Artisan",
    symbol: "匠",
    colorHex: "#9A76AD",
    secondaryHex: "#DFCDE8",
    glowHex: "rgba(154, 118, 173, 0.46)",
    colorInt: 0x9a76ad,
    tagline: "Master of sumi ink & gilded frames",
  },
  {
    id: "vanguard",
    level: 30,
    title: "Vanguard",
    roleName: "刃｜Lv.30 Vanguard",
    symbol: "刃",
    colorHex: "#C9352B",
    secondaryHex: "#F4BDB8",
    glowHex: "rgba(201, 53, 43, 0.50)",
    colorInt: 0xc9352b,
    tagline: "Crimson blade of the KAGERA Arena",
  },
  {
    id: "ascendant",
    level: 45,
    title: "Ascendant",
    roleName: "暁｜Lv.45 Ascendant",
    symbol: "暁",
    colorHex: "#D4A84B",
    secondaryHex: "#F3E1B3",
    glowHex: "rgba(212, 168, 75, 0.52)",
    colorInt: 0xd4a84b,
    tagline: "Crowned in kintsugi eclipse gold",
  },
  {
    id: "sovereign",
    level: 50,
    title: "Sovereign",
    roleName: "覇｜Lv.50 Sovereign",
    symbol: "覇",
    colorHex: "#EAE0C8",
    secondaryHex: "#D9382E",
    glowHex: "rgba(217, 56, 46, 0.48)",
    colorInt: 0xeae0c8,
    tagline: "Apex ruler of the KAGERA Reliquary",
  },
] as const;

export const CHAT_XP_COOLDOWN_MS = 60_000;
export const CHAT_XP_MIN = 15;
export const CHAT_XP_MAX = 25;
export const VOICE_XP_INTERVAL_MS = 60_000;
export const VOICE_XP_MIN_GAP_MS = 50_000;
export const VOICE_XP_SOLO_PER_MIN = 10;
export const VOICE_XP_GROUP_PER_MIN = 15;
export const MIN_CHAT_MESSAGE_CHARS = 2;

export function xpNeededForNextLevel(level: number): number {
  const safe = Math.max(0, Math.floor(level));
  return 100 + safe * 55 + Math.floor(safe * safe * 8);
}

export function totalXpForLevel(targetLevel: number): number {
  const safe = Math.max(0, Math.floor(targetLevel));
  let total = 0;
  for (let lv = 0; lv < safe; lv += 1) {
    total += xpNeededForNextLevel(lv);
  }
  return total;
}

export function getTierForLevel(level: number): LevelTierDef {
  let matched: LevelTierDef = STARTER_LEVEL_TIER;
  for (const milestone of LEVEL_MILESTONES) {
    if (level >= milestone.level) {
      matched = milestone;
    }
  }
  return matched;
}

export function getNextMilestoneForLevel(level: number): LevelTierDef | null {
  for (const milestone of LEVEL_MILESTONES) {
    if (level < milestone.level) {
      return milestone;
    }
  }
  return null;
}

export function getNewlyUnlockedMilestone(
  previousLevel: number,
  newLevel: number
): LevelTierDef | null {
  if (newLevel <= previousLevel) return null;
  let highest: LevelTierDef | null = null;
  for (const milestone of LEVEL_MILESTONES) {
    if (previousLevel < milestone.level && newLevel >= milestone.level) {
      highest = milestone;
    }
  }
  return highest;
}

export interface LevelProgressSnapshot {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
  tier: LevelTierDef;
  nextMilestone: LevelTierDef | null;
  xpToNextMilestone: number;
}

export function computeLevelProgress(rawTotalXp: number): LevelProgressSnapshot {
  const totalXp = Math.max(0, Math.floor(rawTotalXp));
  let level = 0;
  let remaining = totalXp;
  while (level < 200) {
    const needed = xpNeededForNextLevel(level);
    if (remaining < needed) {
      const tier = getTierForLevel(level);
      const nextMilestone = getNextMilestoneForLevel(level);
      const xpToNextMilestone = nextMilestone
        ? Math.max(0, totalXpForLevel(nextMilestone.level) - totalXp)
        : 0;
      return {
        level,
        totalXp,
        currentLevelXp: remaining,
        nextLevelXp: needed,
        progressPct: Math.max(0, Math.min(1, remaining / Math.max(1, needed))),
        tier,
        nextMilestone,
        xpToNextMilestone,
      };
    }
    remaining -= needed;
    level += 1;
  }

  const needed = xpNeededForNextLevel(level);
  return {
    level,
    totalXp,
    currentLevelXp: remaining,
    nextLevelXp: needed,
    progressPct: 1,
    tier: getTierForLevel(level),
    nextMilestone: null,
    xpToNextMilestone: 0,
  };
}

interface MemberXpRow {
  guild_id: string;
  user_id: string;
  xp: number;
  chat_xp: number;
  voice_xp: number;
  level: number;
  messages_counted: number;
  voice_minutes: number;
  last_chat_xp_at: number;
  last_voice_xp_at: number;
  updated_at: number;
}

export interface MemberXpProfile {
  guildId: string;
  userId: string;
  xp: number;
  chatXp: number;
  voiceXp: number;
  level: number;
  messagesCounted: number;
  voiceMinutes: number;
  rank: number;
  totalRankedMembers: number;
  progress: LevelProgressSnapshot;
}

export interface XpAwardResult {
  awarded: boolean;
  reason?: "cooldown" | "too_short" | "invalid";
  xpGained: number;
  previousLevel: number;
  newLevel: number;
  leveledUp: boolean;
  newlyUnlockedMilestone: LevelTierDef | null;
  progress: LevelProgressSnapshot;
  profile: MemberXpProfile;
}

function getMemberRankInGuild(
  db: KageraDatabase,
  guildId: string,
  userId: string,
  xp: number,
  updatedAt: number
): { rank: number; totalRankedMembers: number } {
  const totalRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM guild_member_xp WHERE guild_id = ? AND xp > 0`)
    .get(guildId) as { cnt: number };
  const totalRankedMembers = totalRow?.cnt ?? 0;
  if (xp <= 0) {
    return { rank: totalRankedMembers + 1, totalRankedMembers };
  }
  const aheadRow = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM guild_member_xp
       WHERE guild_id = ?
         AND user_id != ?
         AND (xp > ? OR (xp = ? AND updated_at < ?))`
    )
    .get(guildId, userId, xp, xp, updatedAt) as { cnt: number };
  return {
    rank: (aheadRow?.cnt ?? 0) + 1,
    totalRankedMembers: Math.max(1, totalRankedMembers),
  };
}

function rowToMemberXpProfile(
  db: KageraDatabase,
  guildId: string,
  userId: string,
  row: MemberXpRow | undefined
): MemberXpProfile {
  const xp = row?.xp ?? 0;
  const updatedAt = row?.updated_at ?? 0;
  const progress = computeLevelProgress(xp);
  const { rank, totalRankedMembers } = getMemberRankInGuild(db, guildId, userId, xp, updatedAt);
  return {
    guildId,
    userId,
    xp,
    chatXp: row?.chat_xp ?? 0,
    voiceXp: row?.voice_xp ?? 0,
    level: progress.level,
    messagesCounted: row?.messages_counted ?? 0,
    voiceMinutes: row?.voice_minutes ?? 0,
    rank,
    totalRankedMembers,
    progress,
  };
}

export function getMemberXpProfile(
  db: KageraDatabase,
  guildId: string,
  userId: string
): MemberXpProfile {
  const row = db
    .prepare(
      `SELECT guild_id, user_id, xp, chat_xp, voice_xp, level,
              messages_counted, voice_minutes, last_chat_xp_at, last_voice_xp_at, updated_at
       FROM guild_member_xp
       WHERE guild_id = ? AND user_id = ?`
    )
    .get(guildId, userId) as MemberXpRow | undefined;
  return rowToMemberXpProfile(db, guildId, userId, row);
}

export function awardChatXpTx(
  db: KageraDatabase,
  guildId: string,
  userId: string,
  options: {
    content?: string;
    now?: number;
    xpOverride?: number;
  } = {}
): XpAwardResult {
  const now = options.now ?? Date.now();
  const trimmed = (options.content ?? "").trim();
  if (options.content !== undefined && trimmed.length < MIN_CHAT_MESSAGE_CHARS) {
    const profile = getMemberXpProfile(db, guildId, userId);
    return {
      awarded: false,
      reason: "too_short",
      xpGained: 0,
      previousLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedMilestone: null,
      progress: profile.progress,
      profile,
    };
  }

  const tx = db.transaction((): XpAwardResult => {
    const existing = db
      .prepare(
        `SELECT guild_id, user_id, xp, chat_xp, voice_xp, level,
                messages_counted, voice_minutes, last_chat_xp_at, last_voice_xp_at, updated_at
         FROM guild_member_xp
         WHERE guild_id = ? AND user_id = ?`
      )
      .get(guildId, userId) as MemberXpRow | undefined;

    if (existing && now - existing.last_chat_xp_at < CHAT_XP_COOLDOWN_MS) {
      const profile = rowToMemberXpProfile(db, guildId, userId, existing);
      return {
        awarded: false,
        reason: "cooldown",
        xpGained: 0,
        previousLevel: profile.level,
        newLevel: profile.level,
        leveledUp: false,
        newlyUnlockedMilestone: null,
        progress: profile.progress,
        profile,
      };
    }

    const gain =
      typeof options.xpOverride === "number" && Number.isFinite(options.xpOverride)
        ? Math.max(1, Math.floor(options.xpOverride))
        : CHAT_XP_MIN + Math.floor(Math.random() * (CHAT_XP_MAX - CHAT_XP_MIN + 1));

    const prevXp = existing?.xp ?? 0;
    const prevProgress = computeLevelProgress(prevXp);
    const nextXp = prevXp + gain;
    const nextProgress = computeLevelProgress(nextXp);
    const nextChatXp = (existing?.chat_xp ?? 0) + gain;
    const nextMessages = (existing?.messages_counted ?? 0) + 1;

    db.prepare(
      `INSERT INTO guild_member_xp (
         guild_id, user_id, xp, chat_xp, voice_xp, level,
         messages_counted, voice_minutes, last_chat_xp_at, last_voice_xp_at, updated_at
       ) VALUES (?, ?, ?, ?, 0, ?, ?, 0, ?, 0, ?)
       ON CONFLICT(guild_id, user_id) DO UPDATE SET
         xp = excluded.xp,
         chat_xp = excluded.chat_xp,
         level = excluded.level,
         messages_counted = excluded.messages_counted,
         last_chat_xp_at = excluded.last_chat_xp_at,
         updated_at = excluded.updated_at`
    ).run(guildId, userId, nextXp, nextChatXp, nextProgress.level, nextMessages, now, now);

    const updated = db
      .prepare(
        `SELECT guild_id, user_id, xp, chat_xp, voice_xp, level,
                messages_counted, voice_minutes, last_chat_xp_at, last_voice_xp_at, updated_at
         FROM guild_member_xp
         WHERE guild_id = ? AND user_id = ?`
      )
      .get(guildId, userId) as MemberXpRow;

    const profile = rowToMemberXpProfile(db, guildId, userId, updated);
    const newlyUnlockedMilestone = getNewlyUnlockedMilestone(
      prevProgress.level,
      nextProgress.level
    );

    return {
      awarded: true,
      xpGained: gain,
      previousLevel: prevProgress.level,
      newLevel: nextProgress.level,
      leveledUp: nextProgress.level > prevProgress.level,
      newlyUnlockedMilestone,
      progress: nextProgress,
      profile,
    };
  });

  return tx();
}

export function awardVoiceXpTx(
  db: KageraDatabase,
  guildId: string,
  userId: string,
  options: {
    minutes?: number;
    activeHumansInChannel?: number;
    now?: number;
    bypassCooldown?: boolean;
  } = {}
): XpAwardResult {
  const now = options.now ?? Date.now();
  const minutes = Math.max(1, Math.min(10, Math.floor(options.minutes ?? 1)));
  const activeHumans = Math.max(1, Math.floor(options.activeHumansInChannel ?? 1));
  const ratePerMin = activeHumans >= 2 ? VOICE_XP_GROUP_PER_MIN : VOICE_XP_SOLO_PER_MIN;
  const gain = ratePerMin * minutes;

  const tx = db.transaction((): XpAwardResult => {
    const existing = db
      .prepare(
        `SELECT guild_id, user_id, xp, chat_xp, voice_xp, level,
                messages_counted, voice_minutes, last_chat_xp_at, last_voice_xp_at, updated_at
         FROM guild_member_xp
         WHERE guild_id = ? AND user_id = ?`
      )
      .get(guildId, userId) as MemberXpRow | undefined;

    if (
      !options.bypassCooldown &&
      existing &&
      existing.last_voice_xp_at > 0 &&
      now - existing.last_voice_xp_at < VOICE_XP_MIN_GAP_MS
    ) {
      const profile = rowToMemberXpProfile(db, guildId, userId, existing);
      return {
        awarded: false,
        reason: "cooldown",
        xpGained: 0,
        previousLevel: profile.level,
        newLevel: profile.level,
        leveledUp: false,
        newlyUnlockedMilestone: null,
        progress: profile.progress,
        profile,
      };
    }

    const prevXp = existing?.xp ?? 0;
    const prevProgress = computeLevelProgress(prevXp);
    const nextXp = prevXp + gain;
    const nextProgress = computeLevelProgress(nextXp);
    const nextVoiceXp = (existing?.voice_xp ?? 0) + gain;
    const nextVoiceMinutes = (existing?.voice_minutes ?? 0) + minutes;

    db.prepare(
      `INSERT INTO guild_member_xp (
         guild_id, user_id, xp, chat_xp, voice_xp, level,
         messages_counted, voice_minutes, last_chat_xp_at, last_voice_xp_at, updated_at
       ) VALUES (?, ?, ?, 0, ?, ?, 0, ?, 0, ?, ?)
       ON CONFLICT(guild_id, user_id) DO UPDATE SET
         xp = excluded.xp,
         voice_xp = excluded.voice_xp,
         level = excluded.level,
         voice_minutes = excluded.voice_minutes,
         last_voice_xp_at = excluded.last_voice_xp_at,
         updated_at = excluded.updated_at`
    ).run(guildId, userId, nextXp, nextVoiceXp, nextProgress.level, nextVoiceMinutes, now, now);

    const updated = db
      .prepare(
        `SELECT guild_id, user_id, xp, chat_xp, voice_xp, level,
                messages_counted, voice_minutes, last_chat_xp_at, last_voice_xp_at, updated_at
         FROM guild_member_xp
         WHERE guild_id = ? AND user_id = ?`
      )
      .get(guildId, userId) as MemberXpRow;

    const profile = rowToMemberXpProfile(db, guildId, userId, updated);
    const newlyUnlockedMilestone = getNewlyUnlockedMilestone(
      prevProgress.level,
      nextProgress.level
    );

    return {
      awarded: true,
      xpGained: gain,
      previousLevel: prevProgress.level,
      newLevel: nextProgress.level,
      leveledUp: nextProgress.level > prevProgress.level,
      newlyUnlockedMilestone,
      progress: nextProgress,
      profile,
    };
  });

  return tx();
}

export interface GuildXpLeaderboardEntry {
  rank: number;
  userId: string;
  xp: number;
  chatXp: number;
  voiceXp: number;
  level: number;
  messagesCounted: number;
  voiceMinutes: number;
  tier: LevelTierDef;
}

export function getGuildXpLeaderboard(
  db: KageraDatabase,
  guildId: string,
  limit: number = 10
): GuildXpLeaderboardEntry[] {
  const safeLimit = Math.max(1, Math.min(25, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT user_id, xp, chat_xp, voice_xp, level, messages_counted, voice_minutes
       FROM guild_member_xp
       WHERE guild_id = ? AND xp > 0
       ORDER BY xp DESC, updated_at ASC
       LIMIT ?`
    )
    .all(guildId, safeLimit) as Array<{
    user_id: string;
    xp: number;
    chat_xp: number;
    voice_xp: number;
    level: number;
    messages_counted: number;
    voice_minutes: number;
  }>;

  return rows.map((row, idx) => {
    const progress = computeLevelProgress(row.xp);
    return {
      rank: idx + 1,
      userId: row.user_id,
      xp: row.xp,
      chatXp: row.chat_xp,
      voiceXp: row.voice_xp,
      level: progress.level,
      messagesCounted: row.messages_counted,
      voiceMinutes: row.voice_minutes,
      tier: progress.tier,
    };
  });
}

export function getGuildLevelRoleMap(
  db: KageraDatabase,
  guildId: string
): Map<number, string> {
  const rows = db
    .prepare(`SELECT milestone_level, role_id FROM guild_level_roles WHERE guild_id = ?`)
    .all(guildId) as Array<{ milestone_level: number; role_id: string }>;
  const map = new Map<number, string>();
  for (const row of rows) {
    map.set(row.milestone_level, row.role_id);
  }
  return map;
}

export function getGuildLevelEmojiMap(
  db: KageraDatabase,
  guildId: string
): Map<number, string> {
  const rows = db
    .prepare(
      `SELECT milestone_level, custom_emoji
       FROM guild_level_roles
       WHERE guild_id = ? AND custom_emoji IS NOT NULL AND custom_emoji != ''`
    )
    .all(guildId) as Array<{ milestone_level: number; custom_emoji: string }>;
  const map = new Map<number, string>();
  for (const row of rows) {
    map.set(row.milestone_level, row.custom_emoji);
  }
  return map;
}

export function upsertGuildLevelRole(
  db: KageraDatabase,
  guildId: string,
  milestoneLevel: number,
  roleId: string,
  now: number = Date.now(),
  customEmoji?: string | null
): void {
  db.prepare(
    `INSERT INTO guild_level_roles (guild_id, milestone_level, role_id, custom_emoji, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(guild_id, milestone_level) DO UPDATE SET
       role_id = excluded.role_id,
       custom_emoji = COALESCE(excluded.custom_emoji, guild_level_roles.custom_emoji),
       updated_at = excluded.updated_at`
  ).run(guildId, milestoneLevel, roleId, customEmoji ?? null, now);
}

export function formatVoiceDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes));
  if (safe < 60) return `${safe}m`;
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

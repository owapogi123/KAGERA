import { EmbedBuilder } from "discord.js";
import type { KageraDatabase } from "./db";
import type { DiscordCommandReply } from "./discordHandlers";

export const SUSPICIOUS_ALT_AGE_MS = 7 * 24 * 60 * 60 * 1000; // Accounts < 7 days old flagged

export interface CachedInviteInfo {
  code: string;
  inviterId: string | null;
  uses: number;
}

export interface InviteDiffMatch {
  code: string;
  inviterId: string | null;
  uses: number;
}

/**
 * Pure diff helper comparing a guild's cached invite uses before vs. after a member join.
 * Returns the invite whose `uses` incremented (preferring an exact +1 delta).
 */
export function diffInviteSnapshots(
  before: ReadonlyMap<string, CachedInviteInfo>,
  after: ReadonlyMap<string, CachedInviteInfo>
): InviteDiffMatch | null {
  let fallback: InviteDiffMatch | null = null;
  for (const [code, current] of after.entries()) {
    const prevUses = before.get(code)?.uses ?? 0;
    const delta = current.uses - prevUses;
    if (delta === 1) {
      return {
        code: current.code,
        inviterId: current.inviterId,
        uses: current.uses,
      };
    }
    if (delta > 1 && !fallback) {
      fallback = {
        code: current.code,
        inviterId: current.inviterId,
        uses: current.uses,
      };
    }
  }
  return fallback;
}

export interface RecordedInviteJoin {
  inserted: boolean;
  isSuspiciousAlt: boolean;
  inviterValidTotal: number;
  inviterSuspiciousTotal: number;
}

/**
 * Records a guild join attribution into `guild_invite_joins`.
 * Deduplicated by PRIMARY KEY (guild_id, joined_user_id) so leave/rejoin cannot farm invites.
 */
export function recordGuildInviteJoinTx(
  db: KageraDatabase,
  params: {
    guildId: string;
    joinedUserId: string;
    inviterUserId: string | null;
    inviteCode: string | null;
    accountCreatedAt: number | null;
    joinedAt?: number;
  }
): RecordedInviteJoin {
  const joinedAt = params.joinedAt ?? Date.now();
  const isSuspiciousAlt =
    params.accountCreatedAt !== null && joinedAt - params.accountCreatedAt < SUSPICIOUS_ALT_AGE_MS;

  const tx = db.transaction(() => {
    const res = db
      .prepare(
        `INSERT OR IGNORE INTO guild_invite_joins
          (guild_id, joined_user_id, inviter_user_id, invite_code, account_created_at, is_suspicious_alt, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.guildId,
        params.joinedUserId,
        params.inviterUserId,
        params.inviteCode,
        params.accountCreatedAt,
        isSuspiciousAlt ? 1 : 0,
        joinedAt
      );

    let inviterValidTotal = 0;
    let inviterSuspiciousTotal = 0;
    if (params.inviterUserId) {
      const counts = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN is_suspicious_alt = 0 THEN 1 ELSE 0 END), 0) AS valid_cnt,
             COALESCE(SUM(CASE WHEN is_suspicious_alt = 1 THEN 1 ELSE 0 END), 0) AS alt_cnt
           FROM guild_invite_joins
           WHERE guild_id = ? AND inviter_user_id = ?`
        )
        .get(params.guildId, params.inviterUserId) as
        | { valid_cnt: number; alt_cnt: number }
        | undefined;
      inviterValidTotal = counts?.valid_cnt ?? 0;
      inviterSuspiciousTotal = counts?.alt_cnt ?? 0;
    }

    return {
      inserted: res.changes > 0,
      isSuspiciousAlt,
      inviterValidTotal,
      inviterSuspiciousTotal,
    };
  });

  return tx();
}

export interface InviteLeaderboardEntry {
  inviterUserId: string;
  validInvites: number;
  suspiciousInvites: number;
  totalInvites: number;
}

export function getGuildInviteLeaderboard(
  db: KageraDatabase,
  guildId: string,
  limit = 10
): InviteLeaderboardEntry[] {
  const safeLimit = Math.max(1, Math.min(25, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT
         inviter_user_id,
         COALESCE(SUM(CASE WHEN is_suspicious_alt = 0 THEN 1 ELSE 0 END), 0) AS valid_cnt,
         COALESCE(SUM(CASE WHEN is_suspicious_alt = 1 THEN 1 ELSE 0 END), 0) AS alt_cnt,
         COUNT(*) AS total_cnt
       FROM guild_invite_joins
       WHERE guild_id = ? AND inviter_user_id IS NOT NULL
       GROUP BY inviter_user_id
       ORDER BY valid_cnt DESC, total_cnt DESC
       LIMIT ?`
    )
    .all(guildId, safeLimit) as {
    inviter_user_id: string;
    valid_cnt: number;
    alt_cnt: number;
    total_cnt: number;
  }[];

  return rows.map((r) => ({
    inviterUserId: r.inviter_user_id,
    validInvites: r.valid_cnt,
    suspiciousInvites: r.alt_cnt,
    totalInvites: r.total_cnt,
  }));
}

export function buildInviteLogEmbed(params: {
  joinedUserId: string;
  joinedUsername: string;
  inviterUserId: string | null;
  inviteCode: string | null;
  accountCreatedAt: number | null;
  isSuspiciousAlt: boolean;
  alreadyTracked: boolean;
  inviterValidTotal: number;
  inviterLiveTotal?: number | null;
  missingManageGuildPerm?: boolean;
}): EmbedBuilder {
  const createdSec = params.accountCreatedAt ? Math.floor(params.accountCreatedAt / 1000) : null;
  const lines: string[] = [
    `Member: <@${params.joinedUserId}> (\`${params.joinedUsername}\`)`,
  ];

  if (params.inviterUserId) {
    const codePart = params.inviteCode ? ` · \`discord.gg/${params.inviteCode}\`` : "";
    lines.push(`Invited by: <@${params.inviterUserId}>${codePart}`);
    const liveNote =
      typeof params.inviterLiveTotal === "number" && params.inviterLiveTotal > params.inviterValidTotal
        ? ` (Discord total: **${params.inviterLiveTotal}**)`
        : "";
    lines.push(`Tracked Invites: **${params.inviterValidTotal}**${liveNote}`);
  } else if (params.missingManageGuildPerm) {
    lines.push("Invited by: *Unknown (enable **Manage Server** on Kagera's role to track inviters)*");
  } else {
    lines.push("Invited by: *Unknown / Vanity or Expired Link*");
  }

  if (createdSec) {
    lines.push(
      `Account Created: <t:${createdSec}:D> (<t:${createdSec}:R>)${params.isSuspiciousAlt ? " · ⚠️ **New Account (<7d)**" : ""}`
    );
  }
  if (params.alreadyTracked) {
    lines.push("Note: *Rejoined member (not counted twice)*");
  }

  return new EmbedBuilder()
    .setColor(params.isSuspiciousAlt ? 0xe07b39 : params.inviterUserId ? 0x52d6a0 : 0x8d95a8)
    .setTitle(params.isSuspiciousAlt ? "Invite Join · New Account Flag" : "Invite Join Logged")
    .setDescription(lines.join("\n"))
    .setTimestamp();
}

export function handleInvitesCommand(
  db: KageraDatabase,
  guildId: string,
  viewerUserId: string,
  options: { liveTotalsByUserId?: ReadonlyMap<string, number> | null } = {}
): DiscordCommandReply {
  const tracked = getGuildInviteLeaderboard(db, guildId, 15);

  // Merge tracked valid invites with live Discord invite totals (if bot has ManageGuild)
  const mergedMap = new Map<
    string,
    { userId: string; validTracked: number; suspicious: number; liveTotal: number }
  >();
  for (const row of tracked) {
    mergedMap.set(row.inviterUserId, {
      userId: row.inviterUserId,
      validTracked: row.validInvites,
      suspicious: row.suspiciousInvites,
      liveTotal: options.liveTotalsByUserId?.get(row.inviterUserId) ?? row.validInvites,
    });
  }
  if (options.liveTotalsByUserId) {
    for (const [uid, uses] of options.liveTotalsByUserId.entries()) {
      if (uses <= 0) continue;
      const existing = mergedMap.get(uid);
      if (existing) {
        existing.liveTotal = Math.max(existing.liveTotal, uses);
      } else {
        mergedMap.set(uid, {
          userId: uid,
          validTracked: 0,
          suspicious: 0,
          liveTotal: uses,
        });
      }
    }
  }

  const ranked = Array.from(mergedMap.values()).sort(
    (a, b) => b.liveTotal - a.liveTotal || b.validTracked - a.validTracked
  );

  if (ranked.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(0xe6c267)
        .setTitle("Server Invite Leaderboard")
        .setDescription("No invites tracked yet. Create your personal invite link to start climbing!"),
    };
  }

  const topLines = ranked.slice(0, 10).map((r, i) => {
    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `\`#${i + 1}\``;
    const altNote = r.suspicious > 0 ? ` · ⚠️ ${r.suspicious} new` : "";
    return `${medal} <@${r.userId}> — **${r.liveTotal.toLocaleString()}** invite${r.liveTotal === 1 ? "" : "s"}${altNote}`;
  });

  const viewerIdx = ranked.findIndex((r) => r.userId === viewerUserId);
  const viewerLine =
    viewerIdx >= 0
      ? `Your Rank: **#${viewerIdx + 1}** (**${ranked[viewerIdx].liveTotal}** invites)`
      : "Your Rank: **0** invites";

  return {
    embed: new EmbedBuilder()
      .setColor(0xe6c267)
      .setTitle("Server Invite Leaderboard")
      .setDescription(`${topLines.join("\n")}\n\n${viewerLine}`)
      .setFooter({ text: "Rejoins are ignored · Accounts <7 days old are flagged" }),
  };
}

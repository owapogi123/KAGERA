import { EmbedBuilder, type Guild, type GuildMember, PermissionFlagsBits } from "discord.js";
import fs from "node:fs/promises";
import path from "node:path";
import type { KageraDatabase } from "./db";
import {
  getHiddenLeaderboardUserIds,
  getUserPrivacySettings,
} from "./codexProfileService";
import type { DiscordCommandReply } from "./discordHandlers";
import {
  renderLevelTiersShowcasePng,
  renderLevelUpCardPng,
  renderRankCardPng,
} from "./levelCardRenderer";
import {
  CHAT_XP_COOLDOWN_MS,
  CHAT_XP_MAX,
  CHAT_XP_MIN,
  LEVEL_MILESTONES,
  type LevelTierDef,
  VOICE_XP_GROUP_PER_MIN,
  VOICE_XP_SOLO_PER_MIN,
  formatVoiceDuration,
  getGuildLevelEmojiMap,
  getGuildLevelRoleMap,
  getGuildXpLeaderboard,
  getMemberXpProfile,
  getTierForLevel,
  upsertGuildLevelRole,
} from "./levelService";

function normalizeRoleKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function findMatchingMilestoneRoleId(
  guild: Guild,
  milestone: LevelTierDef
): string | null {
  const exactKey = normalizeRoleKey(milestone.roleName);
  const titleKey = normalizeRoleKey(`lv${milestone.level}${milestone.title}`);
  for (const role of guild.roles.cache.values()) {
    if (role.managed) continue;
    const rk = normalizeRoleKey(role.name);
    if (rk === exactKey || rk === titleKey || rk.includes(`lv${milestone.level}`) && rk.includes(milestone.title.toLowerCase())) {
      return role.id;
    }
  }
  return null;
}

/**
 * Ensures all 6 prestige level milestone roles (Lv.5 > 10 > 15 > 30 > 45 > 50)
 * exist on the Discord server and saves their role IDs into SQLite.
 */
export async function ensureGuildLevelRoles(
  db: KageraDatabase,
  guild: Guild
): Promise<{
  roleMap: Map<number, string>;
  created: string[];
  existing: string[];
  skippedReason?: string;
}> {
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  const canManageRoles = Boolean(me?.permissions.has(PermissionFlagsBits.ManageRoles));
  await guild.roles.fetch().catch(() => {});

  const stored = getGuildLevelRoleMap(db, guild.id);
  const roleMap = new Map<number, string>();
  const created: string[] = [];
  const existing: string[] = [];

  for (const milestone of LEVEL_MILESTONES) {
    const savedId = stored.get(milestone.level);
    if (savedId && guild.roles.cache.has(savedId)) {
      roleMap.set(milestone.level, savedId);
      existing.push(milestone.roleName);
      continue;
    }

    const matchedId = findMatchingMilestoneRoleId(guild, milestone);
    if (matchedId) {
      upsertGuildLevelRole(db, guild.id, milestone.level, matchedId);
      roleMap.set(milestone.level, matchedId);
      existing.push(milestone.roleName);
      continue;
    }

    if (!canManageRoles) {
      continue;
    }

    try {
      const canSetRoleIcon = guild.features.includes("ROLE_ICONS");
      let iconBuf: Buffer | undefined;
      if (canSetRoleIcon) {
        iconBuf = await fs
          .readFile(path.resolve(process.cwd(), "public", "ranks", `tier_${milestone.id}.png`))
          .catch(() => undefined);
      }
      const createdRole = await guild.roles.create({
        name: milestone.roleName,
        color: milestone.colorInt,
        icon: iconBuf,
        hoist: milestone.level >= 30,
        mentionable: false,
        reason: `KAGERA Level ${milestone.level} (${milestone.title}) prestige milestone role`,
      });
      upsertGuildLevelRole(db, guild.id, milestone.level, createdRole.id);
      roleMap.set(milestone.level, createdRole.id);
      created.push(milestone.roleName);
    } catch {
      // Role creation can fail if role limit hit or perms changed mid-run
    }
  }

  return {
    roleMap,
    created,
    existing,
    skippedReason: canManageRoles ? undefined : "Bot lacks Manage Roles permission",
  };
}

/**
 * Grants the member's highest unlocked milestone role (5/10/15/30/45/50) and
 * cleans up lower milestone roles so the member cleanly wears their current rank tier.
 */
export async function syncMemberMilestoneRole(
  db: KageraDatabase,
  member: GuildMember,
  level: number
): Promise<{ assignedRoleName: string | null }> {
  const targetTier = getTierForLevel(level);
  if (targetTier.level <= 0) {
    return { assignedRoleName: null };
  }

  const me = member.guild.members.me ?? (await member.guild.members.fetchMe().catch(() => null));
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return { assignedRoleName: null };
  }

  let roleMap = getGuildLevelRoleMap(db, member.guild.id);
  if (!roleMap.has(targetTier.level)) {
    const ensured = await ensureGuildLevelRoles(db, member.guild);
    roleMap = ensured.roleMap;
  }

  const targetRoleId = roleMap.get(targetTier.level);
  if (!targetRoleId) {
    return { assignedRoleName: null };
  }

  const targetRole =
    member.guild.roles.cache.get(targetRoleId) ??
    (await member.guild.roles.fetch(targetRoleId).catch(() => null));
  if (!targetRole || targetRole.position >= me.roles.highest.position) {
    return { assignedRoleName: null };
  }

  try {
    if (!member.roles.cache.has(targetRole.id)) {
      await member.roles.add(
        targetRole,
        `KAGERA reached Level ${level} (${targetTier.roleName})`
      );
    }
    // Remove superseded lower milestone roles so profiles stay crisp
    for (const [mLevel, roleId] of roleMap.entries()) {
      if (mLevel !== targetTier.level && member.roles.cache.has(roleId)) {
        const lowerRole = member.guild.roles.cache.get(roleId);
        if (lowerRole && lowerRole.position < me.roles.highest.position) {
          await member.roles.remove(lowerRole, `Superseded by ${targetTier.roleName}`).catch(() => {});
        }
      }
    }
    return { assignedRoleName: targetRole.name };
  } catch {
    return { assignedRoleName: null };
  }
}

export interface HandleRankCommandOptions {
  guildId: string;
  guildName: string;
  userId: string;
  viewerUserId?: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  allowRemoteAvatar?: boolean;
}

export async function handleRankCommand(
  db: KageraDatabase,
  options: HandleRankCommandOptions
): Promise<DiscordCommandReply> {
  const viewerId = options.viewerUserId ?? options.userId;
  const isSelf = viewerId === options.userId;
  const privacy = getUserPrivacySettings(db, options.userId);
  if (!isSelf && privacy.hideProfile) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(0xd9383a)
        .setTitle("🔒 Private Profile")
        .setDescription(`<@${options.userId}> has set their **Profile & Rank** to private.`),
    };
  }

  const profile = getMemberXpProfile(db, options.guildId, options.userId);
  const { progress } = profile;
  const { tier } = progress;

  const pngBuffer = await renderRankCardPng({
    profile,
    displayName: options.displayName,
    username: options.username,
    guildName: options.guildName,
    avatarUrl: options.avatarUrl,
    allowRemoteAvatar: options.allowRemoteAvatar,
  });

  const filename = `kagera-rank-${options.userId}.png`;
  const emojiMap = getGuildLevelEmojiMap(db, options.guildId);
  const badgeIcon = emojiMap.get(tier.level) ?? tier.symbol;
  const nextIcon = progress.nextMilestone
    ? (emojiMap.get(progress.nextMilestone.level) ?? progress.nextMilestone.symbol)
    : "";
  const nextMilestoneText = progress.nextMilestone
    ? `${nextIcon} **${progress.nextMilestone.roleName}** in \`${progress.xpToNextMilestone.toLocaleString("en-US")} XP\``
    : "**Max Prestige Tier Reached!**";

  const embed = new EmbedBuilder()
    .setColor(tier.colorInt)
    .setTitle(`${options.displayName} · Level ${progress.level} (${tier.title})`)
    .setDescription(
      [
        `${badgeIcon} **${tier.roleName}** · Server Rank **#${profile.rank}** · **${profile.xp.toLocaleString("en-US")} Total XP**`,
        `Chat: **${profile.chatXp.toLocaleString("en-US")} XP** (${profile.messagesCounted} msgs) · Voice: **${profile.voiceXp.toLocaleString("en-US")} XP** (${formatVoiceDuration(profile.voiceMinutes)})`,
        `Next Milestone: ${nextMilestoneText}`,
      ].join("\n")
    )
    .setImage(`attachment://${filename}`)
    .setFooter({
      text:
        isSelf && privacy.hideProfile
          ? "🔒 Private · Others can't view your profile or rank"
          : "Earn XP by chatting & hanging out in voice calls · Run /levels or klevels to view all tiers",
    });

  return {
    ephemeral: isSelf && privacy.hideProfile,
    embed,
    attachment: {
      buffer: pngBuffer,
      filename,
    },
  };
}

export async function handleLevelsCommand(
  db: KageraDatabase,
  options: {
    guildId: string;
    guildName: string;
    viewerUserId?: string;
  }
): Promise<DiscordCommandReply> {
  const leaderboard = getGuildXpLeaderboard(db, options.guildId, 10);
  const hiddenIds = getHiddenLeaderboardUserIds(db);
  const roleMap = getGuildLevelRoleMap(db, options.guildId);
  const emojiMap = getGuildLevelEmojiMap(db, options.guildId);
  const showcaseBuf = await renderLevelTiersShowcasePng(options.guildName);
  const filename = "kagera-level-tiers.png";

  const tierLines = LEVEL_MILESTONES.map((m) => {
    const roleId = roleMap.get(m.level);
    const icon = emojiMap.get(m.level) ?? m.symbol;
    const roleDisplay = roleId ? `<@&${roleId}>` : `**${m.roleName}**`;
    return `${icon} **Lv.${m.level}** — ${roleDisplay} · *${m.tagline}*`;
  });

  const lbLines =
    leaderboard.length > 0
      ? leaderboard.map((entry) => {
          const medal =
            entry.rank === 1
              ? "🥇"
              : entry.rank === 2
                ? "🥈"
                : entry.rank === 3
                  ? "🥉"
                  : `\`#${entry.rank}\``;
          const voiceNote =
            entry.voiceMinutes > 0 ? ` · 🎙️ ${formatVoiceDuration(entry.voiceMinutes)}` : "";
          const tierIcon = emojiMap.get(entry.tier.level) ?? entry.tier.symbol;
          const isHidden = hiddenIds.has(entry.userId);
          const youTag = isHidden && entry.userId === options.viewerUserId ? " (You)" : "";
          const nameDisplay = isHidden ? `*Anonymous Collector*${youTag}` : `<@${entry.userId}>`;
          return `${medal} ${nameDisplay} — **Lv.${entry.level}** (${tierIcon} ${entry.tier.title}) · \`${entry.xp.toLocaleString("en-US")} XP\`${voiceNote}`;
        })
      : ["*No XP recorded yet — start chatting or join a voice channel to claim `#1`!*"];

  const embed = new EmbedBuilder()
    .setColor(0xf5c84c)
    .setTitle(`♛ ${options.guildName} · Server Levels & Prestige Tiers`)
    .setDescription(
      [
        "**Prestige Milestone Roles** *(unlocked automatically)*",
        ...tierLines,
        "",
        "**How to Earn XP**",
        `• **Chatting:** \`${CHAT_XP_MIN}–${CHAT_XP_MAX} XP\` per message (${Math.round(CHAT_XP_COOLDOWN_MS / 1000)}s anti-spam cooldown)`,
        `• **Voice Calls:** \`${VOICE_XP_SOLO_PER_MIN} XP/min\` solo · \`${VOICE_XP_GROUP_PER_MIN} XP/min\` in group calls (un-deafened)`,
        "",
        "**Top Server Collectors (XP Leaderboard)**",
        ...lbLines,
      ].join("\n")
    )
    .setImage(`attachment://${filename}`)
    .setFooter({ text: "Check your own rank card anytime with /rank or kr" });

  return {
    embed,
    attachment: {
      buffer: showcaseBuf,
      filename,
    },
  };
}

export async function buildLevelUpAnnouncementPayload(options: {
  userId: string;
  displayName: string;
  username: string;
  previousLevel: number;
  newLevel: number;
  unlockedMilestone: LevelTierDef | null;
  assignedRoleId?: string | null;
  source: "chat" | "voice";
  avatarUrl?: string | null;
  allowRemoteAvatar?: boolean;
}): Promise<{
  content: string;
  embed: EmbedBuilder;
  attachment: { buffer: Buffer; filename: string };
}> {
  const pngBuffer = await renderLevelUpCardPng({
    displayName: options.displayName,
    username: options.username,
    previousLevel: options.previousLevel,
    newLevel: options.newLevel,
    unlockedMilestone: options.unlockedMilestone,
    source: options.source,
    avatarUrl: options.avatarUrl,
    allowRemoteAvatar: options.allowRemoteAvatar,
  });

  const filename = `kagera-levelup-${options.userId}-${options.newLevel}.png`;
  const activeTier = options.unlockedMilestone ?? getTierForLevel(options.newLevel);

  const milestoneLine = options.unlockedMilestone
    ? `\n🏆 **New Prestige Tier Unlocked:** ${
        options.assignedRoleId
          ? `<@&${options.assignedRoleId}>`
          : `**${options.unlockedMilestone.roleName}**`
      }`
    : "";

  const embed = new EmbedBuilder()
    .setColor(activeTier.colorInt)
    .setDescription(
      `${activeTier.symbol} <@${options.userId}> ascended to **Level ${options.newLevel}**!${milestoneLine}`
    )
    .setImage(`attachment://${filename}`);

  const content = options.unlockedMilestone
    ? `🎉 Congratulations <@${options.userId}> on reaching **Level ${options.newLevel}** and unlocking **${options.unlockedMilestone.roleName}**!`
    : `✨ <@${options.userId}> leveled up to **Level ${options.newLevel}**!`;

  return {
    content,
    embed,
    attachment: {
      buffer: pngBuffer,
      filename,
    },
  };
}

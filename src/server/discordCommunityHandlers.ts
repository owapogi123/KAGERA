import { EmbedBuilder } from "discord.js";
import fs from "node:fs/promises";
import path from "node:path";
import type { KageraDatabase } from "./db";
import {
  type AnnouncementPingMode,
  type AnnouncementStyle,
  type BuiltAnnouncementPayload,
  type GuildSettings,
  type GuildSettingsPatch,
  buildAnnouncementPayload,
  buildWelcomeEmbed,
  getGuildSettings,
  sanitizeAnnouncementImageUrl,
  upsertGuildSettings,
} from "./communityService";
import type { ServerOrganizationReport } from "./serverOrganizer";
import { renderWelcomeCardPng } from "./welcomeCardRenderer";

const COLOR_CRIMSON = 0xd91b24;
const COLOR_BONE = 0xefece4;
const COLOR_SUCCESS = 0x4cc99b;
const COLOR_ERROR = 0xd9485b;

export interface CommunityCommandReply {
  content?: string;
  embed: EmbedBuilder;
  attachment?: {
    buffer: Buffer;
    filename: string;
  };
  ephemeral?: boolean;
}

export function formatGuildSettingsSummary(settings: GuildSettings): string {
  const welcomeStatus = settings.welcomeEnabled ? "**Enabled**" : "**Disabled**";
  const welcomeCh = settings.welcomeChannelId
    ? `<#${settings.welcomeChannelId}>`
    : "Auto-detect `#welcome` (or run `/welcome set-channel`)";
  const announceCh = settings.announcementChannelId
    ? `<#${settings.announcementChannelId}>`
    : "Not configured (pass `channel` or run `/welcome set-announcements`)";
  const logsCh = settings.logsChannelId ? `<#${settings.logsChannelId}>` : "Not configured";
  const autoRole = settings.autoRoleId ? `<@&${settings.autoRoleId}>` : "None";
  const pingRole = settings.dropPingRoleId ? `<@&${settings.dropPingRoleId}>` : "None";

  return [
    `• **Auto-Welcome:** ${welcomeStatus}`,
    `• **Welcome Channel:** ${welcomeCh}`,
    `• **Announcements Channel:** ${announceCh}`,
    `• **Join Logs Channel:** ${logsCh}`,
    `• **Starter Auto-Role:** ${autoRole}`,
    `• **Announcement Ping Role:** ${pingRole}`,
  ].join("\n");
}

export interface WelcomeRuntimeStatus {
  memberIntentActive?: boolean;
  systemChannelId?: string | null;
  systemJoinMessagesEnabled?: boolean;
}

export function handleWelcomeStatusCommand(
  db: KageraDatabase,
  guildId: string,
  runtimeStatus?: WelcomeRuntimeStatus
): CommunityCommandReply {
  const settings = getGuildSettings(db, guildId);
  const lines = [formatGuildSettingsSummary(settings)];

  if (runtimeStatus) {
    const modeLabel = runtimeStatus.memberIntentActive
      ? "**Direct** (`Server Members Intent` active)"
      : "**Fallback** (intercepts Discord join notices & forwards to `#welcome`)";
    lines.push(`• **Join Trigger Mode:** ${modeLabel}`);

    if (
      runtimeStatus.systemJoinMessagesEnabled &&
      runtimeStatus.systemChannelId &&
      runtimeStatus.systemChannelId !== settings.welcomeChannelId
    ) {
      lines.push(
        `• **Discord System Joins:** Active in <#${runtimeStatus.systemChannelId}> *(KAGERA auto-deletes them after posting to \`#welcome\`; turn off in Server Settings → Overview → System Messages once Server Members Intent is enabled)*`
      );
    }
  }

  const embed = new EmbedBuilder()
    .setColor(COLOR_BONE)
    .setAuthor({ name: "✦ KAGERA // SERVER COMMUNITY CONFIG" })
    .setTitle("Welcome & Announcement Settings")
    .setDescription(lines.join("\n"))
    .setFooter({
      text: "Use /welcome test to preview the banner · /announce to broadcast news",
    });

  return { embed, ephemeral: true };
}

export function handleWelcomeConfigUpdate(
  db: KageraDatabase,
  guildId: string,
  patch: GuildSettingsPatch,
  headline: string,
  now: number = Date.now()
): CommunityCommandReply {
  const updated = upsertGuildSettings(db, guildId, patch, now);
  const embed = new EmbedBuilder()
    .setColor(COLOR_SUCCESS)
    .setAuthor({ name: "✦ KAGERA // CONFIG UPDATED" })
    .setTitle(headline)
    .setDescription(formatGuildSettingsSummary(updated))
    .setTimestamp(now);

  return { embed, ephemeral: true };
}

export interface WelcomeTestOptions {
  guildId: string;
  guildName: string;
  userId: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  memberCount: number;
  rulesChannelId?: string | null;
  arenaChannelId?: string | null;
  announcementsChannelId?: string | null;
  generalChannelId?: string | null;
  assignedRoleName?: string | null;
  allowRemoteAvatar?: boolean;
  now?: number;
}

const WELCOME_POSTER_PATH = path.resolve(process.cwd(), "public", "brand", "kagera-welcome-poster.jpg");
let cachedWelcomePosterBuf: Buffer | null | undefined;

async function loadBundledWelcomePoster(): Promise<Buffer | null> {
  if (cachedWelcomePosterBuf !== undefined) return cachedWelcomePosterBuf;
  try {
    const buf = await fs.readFile(WELCOME_POSTER_PATH);
    cachedWelcomePosterBuf = buf.byteLength > 0 ? buf : null;
  } catch {
    cachedWelcomePosterBuf = null;
  }
  return cachedWelcomePosterBuf;
}

export async function buildWelcomeMessagePayload(
  db: KageraDatabase,
  options: WelcomeTestOptions
): Promise<CommunityCommandReply> {
  const settings = getGuildSettings(db, options.guildId);
  const posterBuf = await loadBundledWelcomePoster();
  const filename = posterBuf ? "kagera-welcome-poster.jpg" : "kagera-welcome.png";
  const buffer =
    posterBuf ??
    (await renderWelcomeCardPng({
      displayName: options.displayName,
      username: options.username,
      guildName: options.guildName,
      memberCount: options.memberCount,
      avatarUrl: options.avatarUrl,
      allowRemoteAvatar: options.allowRemoteAvatar,
    }));

  const { content, embed } = buildWelcomeEmbed({
    userId: options.userId,
    displayName: options.displayName,
    guildName: options.guildName,
    memberCount: options.memberCount,
    rulesChannelId: options.rulesChannelId,
    arenaChannelId: options.arenaChannelId,
    announcementsChannelId: settings.announcementChannelId ?? options.announcementsChannelId,
    generalChannelId: options.generalChannelId,
    assignedRoleName: options.assignedRoleName,
    customWelcomeMessage: settings.welcomeMessage,
    bannerFilename: filename,
    now: options.now,
  });

  return {
    content,
    embed,
    attachment: { buffer, filename },
  };
}

export interface PrepareAnnouncementOptions {
  guildId: string;
  guildName: string;
  title: string;
  message: string;
  style?: AnnouncementStyle;
  pingMode?: AnnouncementPingMode;
  customRoleId?: string | null;
  imageUrl?: string | null;
  authorTag: string;
  authorAvatarUrl?: string | null;
  now?: number;
}

export function prepareAnnouncementCommand(
  db: KageraDatabase,
  options: PrepareAnnouncementOptions
):
  | { ok: true; payload: BuiltAnnouncementPayload; settings: GuildSettings }
  | { ok: false; errorReply: CommunityCommandReply } {
  const settings = getGuildSettings(db, options.guildId);

  if (options.imageUrl && options.imageUrl.trim() && !sanitizeAnnouncementImageUrl(options.imageUrl)) {
    return {
      ok: false,
      errorReply: {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setTitle("Invalid Image URL")
          .setDescription(
            "The optional `image_url` must be a valid `https://` or `http://` link to an image."
          ),
      },
    };
  }

  const payload = buildAnnouncementPayload({
    title: options.title,
    message: options.message,
    style: options.style,
    pingMode: options.pingMode,
    dropPingRoleId: settings.dropPingRoleId,
    customRoleId: options.customRoleId,
    imageUrl: options.imageUrl,
    authorTag: options.authorTag,
    authorAvatarUrl: options.authorAvatarUrl,
    guildName: options.guildName,
    now: options.now,
  });

  return { ok: true, payload, settings };
}

export function buildSetupServerReportEmbed(report: ServerOrganizationReport): EmbedBuilder {
  const lines: string[] = [
    `Organized **${report.guildName}** cleanly while preserving all existing channels and chat history.`,
    "",
  ];

  if (report.rolesCreated.length > 0) {
    lines.push(`**Roles Created:** ${report.rolesCreated.map((r) => `\`@${r}\``).join(", ")}`);
  }
  if (report.rolesReused.length > 0) {
    lines.push(`**Roles Reused:** ${report.rolesReused.map((r) => `\`@${r}\``).join(", ")}`);
  }
  if (report.categoriesCreated.length > 0) {
    lines.push(`**Categories Created:** ${report.categoriesCreated.join(" · ")}`);
  }
  if (report.categoriesRenamed.length > 0) {
    lines.push(`**Categories Upgraded:** ${report.categoriesRenamed.join(" · ")}`);
  }
  if (report.channelsCreated.length > 0) {
    lines.push(`**Channels Created:** ${report.channelsCreated.join(", ")}`);
  }
  if (report.channelsMoved.length > 0) {
    lines.push(`**Channels Organized:** ${report.channelsMoved.join(", ")}`);
  }
  if (report.starterMessagesPosted.length > 0) {
    lines.push(`**Starter Posts Seeded:** ${report.starterMessagesPosted.join(", ")}`);
  }

  lines.push("", "**Active Bot Routing**", formatGuildSettingsSummary(report.settings));

  if (report.warnings.length > 0) {
    lines.push(
      "",
      "**Notes**",
      ...report.warnings.slice(0, 5).map((w) => `• ${w}`)
    );
  }

  return new EmbedBuilder()
    .setColor(COLOR_CRIMSON)
    .setAuthor({ name: "✦ KAGERA // SERVER ORGANIZED" })
    .setTitle("Server Architecture Ready")
    .setDescription(lines.join("\n").slice(0, 4000))
    .setFooter({ text: "Run /welcome test to preview the welcome banner · /announce to post news" })
    .setTimestamp();
}

export function buildMissingPermissionsEmbed(missing: string[]): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(COLOR_ERROR)
    .setAuthor({ name: "✦ KAGERA // PERMISSIONS REQUIRED" })
    .setTitle("Bot Needs Server Organization Permissions")
    .setDescription(
      [
        `KAGERA is missing: **${missing.join(", ")}**.`,
        "",
        "**How to enable in 10 seconds:**",
        "1. Open **Server Settings → Roles → Kagera**.",
        "2. Toggle ON **Administrator** *(or both **Manage Channels** & **Manage Roles**)* and save.",
        "3. Run `/setup-server` again.",
      ].join("\n")
    );
}

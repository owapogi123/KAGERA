import { EmbedBuilder, type MessageMentionOptions } from "discord.js";
import type { KageraDatabase } from "./db";

export interface GuildSettings {
  guildId: string;
  welcomeChannelId: string | null;
  announcementChannelId: string | null;
  logsChannelId: string | null;
  autoRoleId: string | null;
  dropPingRoleId: string | null;
  welcomeEnabled: boolean;
  welcomeMessage: string | null;
  updatedAt: number;
}

export interface GuildSettingsPatch {
  welcomeChannelId?: string | null;
  announcementChannelId?: string | null;
  logsChannelId?: string | null;
  autoRoleId?: string | null;
  dropPingRoleId?: string | null;
  welcomeEnabled?: boolean;
  welcomeMessage?: string | null;
}

interface GuildSettingsRow {
  guild_id: string;
  welcome_channel_id: string | null;
  announcement_channel_id: string | null;
  logs_channel_id: string | null;
  auto_role_id: string | null;
  drop_ping_role_id: string | null;
  welcome_enabled: number;
  welcome_message: string | null;
  updated_at: number;
}

export type AnnouncementStyle = "announcement" | "update" | "event" | "giveaway" | "alert";
export type AnnouncementPingMode = "none" | "drop_ping" | "here" | "everyone";

export interface AnnouncementStyleMeta {
  id: AnnouncementStyle;
  label: string;
  kicker: string;
  color: number;
}

export const ANNOUNCEMENT_STYLES: Record<AnnouncementStyle, AnnouncementStyleMeta> = {
  announcement: {
    id: "announcement",
    label: "Official Announcement",
    kicker: "✦ KAGERA // OFFICIAL ANNOUNCEMENT",
    color: 0xd91b24,
  },
  update: {
    id: "update",
    label: "Patch Update",
    kicker: "✦ KAGERA // PATCH UPDATE",
    color: 0xefece4,
  },
  event: {
    id: "event",
    label: "Limited Event",
    kicker: "✦ KAGERA // LIMITED EVENT",
    color: 0xf5c84c,
  },
  giveaway: {
    id: "giveaway",
    label: "Giveaway Drop",
    kicker: "✦ KAGERA // GIVEAWAY DROP",
    color: 0x00d4ff,
  },
  alert: {
    id: "alert",
    label: "System Alert",
    kicker: "✦ KAGERA // SYSTEM ALERT",
    color: 0xf59e0b,
  },
};

export function getGuildSettings(db: KageraDatabase, guildId: string): GuildSettings {
  const row = db
    .prepare(
      `SELECT guild_id, welcome_channel_id, announcement_channel_id, logs_channel_id,
              auto_role_id, drop_ping_role_id, welcome_enabled, welcome_message, updated_at
       FROM guild_settings
       WHERE guild_id = ?`
    )
    .get(guildId) as GuildSettingsRow | undefined;

  if (!row) {
    return {
      guildId,
      welcomeChannelId: null,
      announcementChannelId: null,
      logsChannelId: null,
      autoRoleId: null,
      dropPingRoleId: null,
      welcomeEnabled: true,
      welcomeMessage: null,
      updatedAt: 0,
    };
  }

  return {
    guildId: row.guild_id,
    welcomeChannelId: row.welcome_channel_id,
    announcementChannelId: row.announcement_channel_id,
    logsChannelId: row.logs_channel_id,
    autoRoleId: row.auto_role_id,
    dropPingRoleId: row.drop_ping_role_id,
    welcomeEnabled: row.welcome_enabled === 1,
    welcomeMessage: row.welcome_message,
    updatedAt: row.updated_at,
  };
}

export function upsertGuildSettings(
  db: KageraDatabase,
  guildId: string,
  patch: GuildSettingsPatch,
  now: number = Date.now()
): GuildSettings {
  const current = getGuildSettings(db, guildId);
  const next: GuildSettings = {
    guildId,
    welcomeChannelId:
      patch.welcomeChannelId !== undefined ? patch.welcomeChannelId : current.welcomeChannelId,
    announcementChannelId:
      patch.announcementChannelId !== undefined
        ? patch.announcementChannelId
        : current.announcementChannelId,
    logsChannelId:
      patch.logsChannelId !== undefined ? patch.logsChannelId : current.logsChannelId,
    autoRoleId: patch.autoRoleId !== undefined ? patch.autoRoleId : current.autoRoleId,
    dropPingRoleId:
      patch.dropPingRoleId !== undefined ? patch.dropPingRoleId : current.dropPingRoleId,
    welcomeEnabled:
      patch.welcomeEnabled !== undefined ? patch.welcomeEnabled : current.welcomeEnabled,
    welcomeMessage:
      patch.welcomeMessage !== undefined ? patch.welcomeMessage : current.welcomeMessage,
    updatedAt: now,
  };

  db.prepare(
    `INSERT INTO guild_settings (
       guild_id, welcome_channel_id, announcement_channel_id, logs_channel_id,
       auto_role_id, drop_ping_role_id, welcome_enabled, welcome_message, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET
       welcome_channel_id = excluded.welcome_channel_id,
       announcement_channel_id = excluded.announcement_channel_id,
       logs_channel_id = excluded.logs_channel_id,
       auto_role_id = excluded.auto_role_id,
       drop_ping_role_id = excluded.drop_ping_role_id,
       welcome_enabled = excluded.welcome_enabled,
       welcome_message = excluded.welcome_message,
       updated_at = excluded.updated_at`
  ).run(
    next.guildId,
    next.welcomeChannelId,
    next.announcementChannelId,
    next.logsChannelId,
    next.autoRoleId,
    next.dropPingRoleId,
    next.welcomeEnabled ? 1 : 0,
    next.welcomeMessage,
    next.updatedAt
  );

  return next;
}

export function sanitizeAnnouncementImageUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface BuildAnnouncementOptions {
  title: string;
  message: string;
  style?: AnnouncementStyle;
  pingMode?: AnnouncementPingMode;
  dropPingRoleId?: string | null;
  customRoleId?: string | null;
  imageUrl?: string | null;
  authorTag: string;
  authorAvatarUrl?: string | null;
  guildName?: string;
  now?: number;
}

export interface BuiltAnnouncementPayload {
  content?: string;
  embed: EmbedBuilder;
  allowedMentions: MessageMentionOptions;
  styleMeta: AnnouncementStyleMeta;
}

export function buildAnnouncementPayload(
  options: BuildAnnouncementOptions
): BuiltAnnouncementPayload {
  const styleKey: AnnouncementStyle =
    options.style && options.style in ANNOUNCEMENT_STYLES ? options.style : "announcement";
  const styleMeta = ANNOUNCEMENT_STYLES[styleKey];

  const expandedBody = options.message.replace(/\\n/g, "\n").trim();
  const cleanTitle = options.title.trim().slice(0, 240);
  const safeImageUrl = sanitizeAnnouncementImageUrl(options.imageUrl);

  const embed = new EmbedBuilder()
    .setColor(styleMeta.color)
    .setAuthor({
      name: styleMeta.kicker,
      iconURL: options.authorAvatarUrl ?? undefined,
    })
    .setTitle(cleanTitle)
    .setDescription(expandedBody)
    .setFooter({
      text: `${options.guildName ? `${options.guildName} · ` : ""}Posted by ${options.authorTag}`,
    })
    .setTimestamp(options.now ?? Date.now());

  if (safeImageUrl) {
    embed.setImage(safeImageUrl);
  }

  let content: string | undefined;
  let allowedMentions: MessageMentionOptions = { parse: [] };

  if (options.customRoleId) {
    content = `<@&${options.customRoleId}>`;
    allowedMentions = { roles: [options.customRoleId] };
  } else if (options.pingMode === "everyone") {
    content = "@everyone";
    allowedMentions = { parse: ["everyone"] };
  } else if (options.pingMode === "here") {
    content = "@here";
    allowedMentions = { parse: ["everyone"] };
  } else if (options.pingMode === "drop_ping" && options.dropPingRoleId) {
    content = `<@&${options.dropPingRoleId}>`;
    allowedMentions = { roles: [options.dropPingRoleId] };
  }

  return {
    content,
    embed,
    allowedMentions,
    styleMeta,
  };
}

export interface BuildWelcomeEmbedOptions {
  userId: string;
  displayName: string;
  guildName: string;
  memberCount: number;
  rulesChannelId?: string | null;
  arenaChannelId?: string | null;
  announcementsChannelId?: string | null;
  generalChannelId?: string | null;
  assignedRoleName?: string | null;
  customWelcomeMessage?: string | null;
  bannerFilename?: string;
  now?: number;
}

export function buildWelcomeEmbed(options: BuildWelcomeEmbedOptions): {
  content: string;
  embed: EmbedBuilder;
} {
  const bannerName = options.bannerFilename ?? "kagera-welcome-poster.jpg";
  const rulesLink = options.rulesChannelId ? `<#${options.rulesChannelId}>` : "`#rules-and-info`";
  const arenaLink = options.arenaChannelId ? `<#${options.arenaChannelId}>` : "`#kagera-1`";
  const announceLink = options.announcementsChannelId
    ? `<#${options.announcementsChannelId}>`
    : "`#announcements`";
  const generalLink = options.generalChannelId ? `<#${options.generalChannelId}>` : "`#general`";

  const customLine = options.customWelcomeMessage?.trim()
    ? `${options.customWelcomeMessage.trim()}\n\n`
    : "";

  const quickStartLines = [
    `${customLine}A warm welcome to **${options.guildName}**, <@${options.userId}>! Thank you for joining our community — you are **Collector #${options.memberCount.toLocaleString("en-US")}**.`,
    "",
    "Please make yourself at home and explore at your own pace:",
    `• **Community Guidelines** — Take a moment to read ${rulesLink} to help keep the server welcoming for everyone.`,
    `• **Begin Your Collection** — Drop by ${arenaLink} and type \`kd\` or \`/drop\` to pull your first full-art cards, and \`/daily\` for your daily Gold.`,
    `• **Updates & Hangout** — Follow ${announceLink} for new frames & events, and feel free to say hello in ${generalLink}.`,
  ];

  if (options.assignedRoleName) {
    quickStartLines.push(`• **Starter Role Granted** — **@${options.assignedRoleName}**`);
  }

  quickStartLines.push(
    "",
    "If you ever have questions or need a hand, our staff and fellow collectors are always happy to help. Enjoy your stay!"
  );

  const embed = new EmbedBuilder()
    .setColor(0xd91b24)
    .setAuthor({ name: "✦ WELCOME TO KAGERA" })
    .setDescription(quickStartLines.join("\n"))
    .setImage(`attachment://${bannerName}`)
    .setFooter({ text: `${options.guildName} · Collector #${options.memberCount.toLocaleString("en-US")}` })
    .setTimestamp(options.now ?? Date.now());

  return {
    content: `Welcome to **${options.guildName}**, <@${options.userId}>! We're glad to have you here.`,
    embed,
  };
}

export interface JoinWelcomeDeduplicator {
  tryClaim(guildId: string, userId: string, now?: number): boolean;
  release(guildId: string, userId: string): void;
}

export function createJoinWelcomeDeduplicator(
  ttlMs: number = 60_000
): JoinWelcomeDeduplicator {
  const seen = new Map<string, number>();

  const prune = (now: number) => {
    for (const [key, expiresAt] of seen.entries()) {
      if (expiresAt <= now) {
        seen.delete(key);
      }
    }
  };

  return {
    tryClaim(guildId: string, userId: string, now: number = Date.now()): boolean {
      prune(now);
      const key = `${guildId}:${userId}`;
      const existing = seen.get(key);
      if (existing !== undefined && existing > now) {
        return false;
      }
      seen.set(key, now + ttlMs);
      return true;
    },
    release(guildId: string, userId: string): void {
      seen.delete(`${guildId}:${userId}`);
    },
  };
}

export function shouldSuppressSystemJoinMessage(options: {
  messageChannelId: string;
  welcomeChannelId: string | null;
  welcomeHandled: boolean;
}): boolean {
  if (!options.welcomeHandled || !options.welcomeChannelId) {
    return false;
  }
  return options.messageChannelId !== options.welcomeChannelId;
}

export interface BuildJoinLogOptions {
  userId: string;
  username: string;
  displayName: string;
  accountCreatedAtMs: number;
  memberCount: number;
  autoRoleStatus: string;
  welcomeDelivered: boolean;
  avatarUrl?: string | null;
  now?: number;
}

export function buildJoinLogEmbed(options: BuildJoinLogOptions): EmbedBuilder {
  const createdUnix = Math.floor(options.accountCreatedAtMs / 1000);
  return new EmbedBuilder()
    .setColor(0xefece4)
    .setAuthor({
      name: "✦ KAGERA // MEMBER JOIN LOG",
      iconURL: options.avatarUrl ?? undefined,
    })
    .setDescription(
      [
        `**Member:** <@${options.userId}> (\`${options.username}\` · \`${options.userId}\`)`,
        `**Collector Count:** #${options.memberCount.toLocaleString("en-US")}`,
        `**Account Created:** <t:${createdUnix}:R>`,
        `**Auto-Role:** ${options.autoRoleStatus}`,
        `**Welcome Card:** ${options.welcomeDelivered ? "Posted to welcome channel" : "Skipped / channel unavailable"}`,
      ].join("\n")
    )
    .setTimestamp(options.now ?? Date.now());
}

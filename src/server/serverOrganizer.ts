import {
  ChannelType,
  EmbedBuilder,
  GatewayIntentBits,
  type Guild,
  type NonThreadGuildBasedChannel,
  type OverwriteResolvable,
  PermissionFlagsBits,
  type Role,
  SystemChannelFlagsBitField,
  type TextChannel,
} from "discord.js";
import type { KageraDatabase } from "./db";
import { type GuildSettings, upsertGuildSettings } from "./communityService";

export interface RoleBlueprint {
  key: "founder" | "moderator" | "vip" | "collector" | "drop_ping";
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
}

export interface ChannelBlueprint {
  key: string;
  name: string;
  type: ChannelType.GuildText | ChannelType.GuildVoice;
  topic?: string;
  readOnlyForEveryone?: boolean;
  staffOnly?: boolean;
  matchExistingNames?: string[];
}

export interface CategoryBlueprint {
  key: "information" | "community" | "arena" | "voice" | "staff";
  name: string;
  matchExistingNames: string[];
  staffOnly?: boolean;
  adoptDropChannels?: boolean;
  adoptVoiceChannels?: boolean;
  channels: ChannelBlueprint[];
}

export const KAGERA_ROLE_BLUEPRINTS: readonly RoleBlueprint[] = [
  {
    key: "founder",
    name: "Founder",
    color: 0xd91b24,
    hoist: true,
    mentionable: false,
  },
  {
    key: "moderator",
    name: "Moderator",
    color: 0xe67e22,
    hoist: true,
    mentionable: false,
  },
  {
    key: "vip",
    name: "VIP Collector",
    color: 0xf5c84c,
    hoist: true,
    mentionable: false,
  },
  {
    key: "collector",
    name: "Collector",
    color: 0xefece4,
    hoist: false,
    mentionable: false,
  },
  {
    key: "drop_ping",
    name: "Drop Ping",
    color: 0x00d4ff,
    hoist: false,
    mentionable: true,
  },
];

export const KAGERA_CATEGORY_BLUEPRINTS: readonly CategoryBlueprint[] = [
  {
    key: "information",
    name: "✦ ── INFORMATION ── ✦",
    matchExistingNames: ["information", "info", "welcome"],
    channels: [
      {
        key: "welcome",
        name: "welcome",
        type: ChannelType.GuildText,
        topic: "New collectors arrive here · Automatic KAGERA welcome banners.",
        readOnlyForEveryone: true,
        matchExistingNames: ["welcome", "arrivals", "joins"],
      },
      {
        key: "announcements",
        name: "announcements",
        type: ChannelType.GuildText,
        topic: "Official KAGERA server announcements, events & limited drops.",
        readOnlyForEveryone: true,
        matchExistingNames: ["announcements", "announcement", "news"],
      },
      {
        key: "rules",
        name: "rules-and-info",
        type: ChannelType.GuildText,
        topic: "Server rules, starter guide & KAGERA command overview.",
        readOnlyForEveryone: true,
        matchExistingNames: ["rules-and-info", "rules", "info", "guide"],
      },
      {
        key: "updates",
        name: "updates",
        type: ChannelType.GuildText,
        topic: "Bot patch notes, new character rosters & signature frame releases.",
        readOnlyForEveryone: true,
        matchExistingNames: ["updates", "changelog", "patch-notes"],
      },
    ],
  },
  {
    key: "community",
    name: "✦ ── COMMUNITY ── ✦",
    matchExistingNames: ["community", "lounge"],
    channels: [
      {
        key: "general",
        name: "general",
        type: ChannelType.GuildText,
        topic: "Main hangout for KAGERA collectors.",
        matchExistingNames: ["general", "chat", "lounge"],
      },
      {
        key: "flex",
        name: "flex",
        type: ChannelType.GuildText,
        topic: "Showcase your 5★ Natural Mints, low prints (#1–#10) & custom frames.",
        matchExistingNames: ["flex", "showcase", "pulls"],
      },
      {
        key: "trades",
        name: "trades",
        type: ChannelType.GuildText,
        topic: "Live collector-to-collector card trades using /trade or k!t.",
        matchExistingNames: ["trades", "trading", "trade"],
      },
      {
        key: "marketplace",
        name: "marketplace",
        type: ChannelType.GuildText,
        topic: "List, browse, and buy cards using /market and /sell.",
        matchExistingNames: ["marketplace", "market", "shop-chat"],
      },
      {
        key: "bot_commands",
        name: "bot-commands",
        type: ChannelType.GuildText,
        topic: "Run /collection, /inventory, /shop, /work, /minigame & /leaderboard here.",
        matchExistingNames: ["bot-commands", "commands", "bot"],
      },
      {
        key: "suggestions",
        name: "suggestions",
        type: ChannelType.GuildText,
        topic: "Share your ideas for KAGERA cards, frames, bot features & events! Vote with 👍 / 👎 and discuss in threads.",
        matchExistingNames: ["suggestions", "ideas", "feedback"],
      },
    ],
  },
  {
    key: "arena",
    name: "✦ ── KAGERA ARENA ── ✦",
    matchExistingNames: ["kagera arena", "channels", "drops", "arena", "kagera"],
    adoptDropChannels: true,
    channels: [
      {
        key: "kagera_1",
        name: "kagera-1",
        type: ChannelType.GuildText,
        topic: "Drop Arena · Type /drop or k!d to pull 3 full-art KAGERA cards.",
        matchExistingNames: ["kagera-1"],
      },
      {
        key: "kagera_2",
        name: "kagera-2",
        type: ChannelType.GuildText,
        topic: "Drop Arena · Type /drop or k!d to pull 3 full-art KAGERA cards.",
        matchExistingNames: ["kagera-2"],
      },
      {
        key: "kagera_3",
        name: "kagera-3",
        type: ChannelType.GuildText,
        topic: "Drop Arena · Type /drop or k!d to pull 3 full-art KAGERA cards.",
        matchExistingNames: ["kagera-3"],
      },
    ],
  },
  {
    key: "voice",
    name: "✦ ── VOICE LOUNGE ── ✦",
    matchExistingNames: ["voice lounge", "vc's", "vcs", "voice", "voice channels"],
    adoptVoiceChannels: true,
    channels: [
      {
        key: "music_commands",
        name: "music-commands",
        type: ChannelType.GuildText,
        topic: "Queue tracks & control music bots here (/play, /skip, /queue) for call-1 to call-3.",
        matchExistingNames: ["music-commands", "music", "music-requests"],
      },
      {
        key: "call_1",
        name: "call-1",
        type: ChannelType.GuildVoice,
        matchExistingNames: ["call-1", "general"],
      },
    ],
  },
  {
    key: "staff",
    name: "✦ ── STAFF ── ✦",
    matchExistingNames: ["staff", "admin", "moderation"],
    staffOnly: true,
    channels: [
      {
        key: "admin",
        name: "admin",
        type: ChannelType.GuildText,
        topic: "Staff HQ · Run /announce, /welcome & /setup-server from here.",
        staffOnly: true,
        matchExistingNames: ["admin", "staff-chat", "mod-chat"],
      },
      {
        key: "bot_logs",
        name: "bot-logs",
        type: ChannelType.GuildText,
        topic: "Automated KAGERA member join logs & announcement audit trail.",
        staffOnly: true,
        matchExistingNames: ["bot-logs", "logs", "audit-logs"],
      },
    ],
  },
];

export function normalizeDiscordNameKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeChannelSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[^a-z0-9]+/i, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export interface OrganizerPermissionCheck {
  ok: boolean;
  missing: string[];
}

export function checkOrganizerPermissions(guild: Guild): OrganizerPermissionCheck {
  const me = guild.members.me;
  if (!me) {
    return {
      ok: false,
      missing: ["Manage Channels", "Manage Roles", "Send Messages", "Embed Links"],
    };
  }

  const perms = me.permissions;
  if (perms.has(PermissionFlagsBits.Administrator)) {
    return { ok: true, missing: [] };
  }

  const required: Array<[bigint, string]> = [
    [PermissionFlagsBits.ManageChannels, "Manage Channels"],
    [PermissionFlagsBits.ManageRoles, "Manage Roles"],
    [PermissionFlagsBits.SendMessages, "Send Messages"],
    [PermissionFlagsBits.EmbedLinks, "Embed Links"],
  ];

  const missing = required
    .filter(([bit]) => !perms.has(bit))
    .map(([, label]) => label);

  return {
    ok: missing.length === 0,
    missing,
  };
}

export interface ServerOrganizationReport {
  guildId: string;
  guildName: string;
  rolesCreated: string[];
  rolesReused: string[];
  categoriesCreated: string[];
  categoriesRenamed: string[];
  categoriesReused: string[];
  channelsCreated: string[];
  channelsMoved: string[];
  channelsReused: string[];
  emptyLegacyCategoriesCleaned: string[];
  starterMessagesPosted: string[];
  warnings: string[];
  settings: GuildSettings;
}

export interface OrganizeServerOptions {
  includeStarterMessages?: boolean;
  now?: number;
}

function buildStaffOverwrites(
  guild: Guild,
  staffRoleIds: string[],
  botId: string
): OverwriteResolvable[] {
  const overwrites: OverwriteResolvable[] = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
  ];

  const uniqueRoleIds = new Set(staffRoleIds.filter(Boolean));
  for (const roleId of uniqueRoleIds) {
    overwrites.push({
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
      ],
    });
  }

  return overwrites;
}

function buildReadOnlyOverwrites(
  guild: Guild,
  staffRoleIds: string[],
  botId: string
): OverwriteResolvable[] {
  const overwrites: OverwriteResolvable[] = [
    {
      id: guild.roles.everyone.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AddReactions,
      ],
      deny: [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.CreatePrivateThreads,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.MentionEveryone,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
  ];

  const uniqueRoleIds = new Set(staffRoleIds.filter(Boolean));
  for (const roleId of uniqueRoleIds) {
    overwrites.push({
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageMessages,
      ],
    });
  }

  return overwrites;
}

export function buildStarterRulesEmbed(guildName: string): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xd91b24)
    .setAuthor({ name: "✦ KAGERA // SERVER RULES & CONDUCT" })
    .setTitle(`Welcome to ${guildName}`)
    .setDescription(
      [
        "**01 · Respect Every Collector**",
        "No harassment, hate speech, slurs, or personal attacks anywhere in text or voice channels.",
        "",
        "**02 · Fair Trading & Anti-Scam**",
        "Always use KAGERA's built-in `/trade` window (`k!t`) or `/market` for every deal. Scamming, alt-farming, or macro automation results in an immediate ban.",
        "",
        "**03 · Keep Channels Organized**",
        "Drop cards inside the **KAGERA ARENA** (`#kagera-1`–`#kagera-10`), showcase pulls in `#flex`, trade in `#trades`, and run general commands in `#bot-commands`.",
        "",
        "**04 · Zero Spam & SFW Only**",
        "No unsolicited invites, phishing links, excessive pings, or NSFW content.",
        "",
        "**05 · Listen to Staff**",
        "Admins and Moderators keep the archive running smoothly. Decisions made in good faith are final.",
      ].join("\n")
    )
    .setFooter({ text: "KAGERA ARCHIVE · Enjoy the hunt" });
}

export function buildStarterGuideEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xefece4)
    .setAuthor({ name: "✦ KAGERA // COLLECTOR QUICK-START" })
    .setTitle("How to Play KAGERA")
    .setDescription(
      [
        "**Pull & Claim Cards**",
        "`/drop` or `k!d` — Spawn 3 full-art anime cards and click **Claim #1–#3**.",
        "",
        "**Inspect & Manage Your Vault**",
        "`/collection` (`k!c`) — Browse owned cards sorted by lowest print or highest stars.",
        "`/view <code>` (`k!v`) — Render a full 600×840 showcase card with frames & auras.",
        "`/lock <code>` — Protect rare 5★ Natural Mints from accidental burns or trades.",
        "",
        "**Earn Gold, Ink & Tickets**",
        "`/daily` (`k!daily`) — Claim your daily Gold stipend with up to 2.5× streak scaling.",
        "`/work` (`k!w`) & `/jobboard` — Assign 5 cards to earn passive Gold shifts.",
        "`/minigame` (`k!mg`) — Win anime trivia for bonus Gold every 10 minutes.",
        "`/vote` (`k!vote`) — Earn free Drop Tickets every 12 hours.",
        "",
        "**Customize & Trade**",
        "`/shop` · `/frame` · `/useframe` · `/morph` · `/aura` · `/trade` · `/market`",
        "Type `/help` anytime for the full interactive command index.",
      ].join("\n")
    )
    .setFooter({ text: "KAGERA BOT · Slash (/) & k! Prefix Commands Supported" });
}

export function buildInauguralAnnouncementEmbed(guildName: string): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xd91b24)
    .setAuthor({ name: "✦ KAGERA // OFFICIAL ANNOUNCEMENT" })
    .setTitle(`${guildName} Archive is Now Organized & Live`)
    .setDescription(
      [
        "The server layout has been upgraded for KAGERA collectors:",
        "",
        "• **Information Hub** — Automatic custom welcome banners in `#welcome`, official drops & news in `#announcements`, rules in `#rules-and-info`, and bot patch notes in `#updates`.",
        "• **Community Hub** — Hang out in `#general`, flex rare pulls in `#flex`, trade in `#trades`, browse `#marketplace`, and check stats in `#bot-commands`.",
        "• **KAGERA Arena** — Dedicated `#kagera-1`–`#kagera-10` drop channels preserved with all history intact.",
        "",
        "Staff can post styled updates anytime with `/announce`, preview or configure welcome banners with `/welcome`, and re-sync the layout with `/setup-server`.",
      ].join("\n")
    )
    .setFooter({ text: "KAGERA BOT · Official Server System" })
    .setTimestamp();
}

export async function organizeKageraServer(
  guild: Guild,
  db: KageraDatabase,
  options: OrganizeServerOptions = {}
): Promise<ServerOrganizationReport> {
  const permCheck = checkOrganizerPermissions(guild);
  if (!permCheck.ok) {
    throw new Error(
      `Missing Discord permissions to organize server: ${permCheck.missing.join(", ")}`
    );
  }

  const now = options.now ?? Date.now();
  const includeStarterMessages = options.includeStarterMessages !== false;
  const botId = guild.client.user?.id ?? guild.members.me?.id ?? "";

  const report: ServerOrganizationReport = {
    guildId: guild.id,
    guildName: guild.name,
    rolesCreated: [],
    rolesReused: [],
    categoriesCreated: [],
    categoriesRenamed: [],
    categoriesReused: [],
    channelsCreated: [],
    channelsMoved: [],
    channelsReused: [],
    emptyLegacyCategoriesCleaned: [],
    starterMessagesPosted: [],
    warnings: [],
    settings: upsertGuildSettings(db, guild.id, {}, now),
  };

  // 1. Fetch and ensure KAGERA roles (non-destructive; never touches Admin or bot managed role)
  const rolesCollection = await guild.roles.fetch();
  const roleByKey = new Map<string, Role>();
  const existingAdminRole = rolesCollection.find(
    (r) => !r.managed && normalizeDiscordNameKey(r.name) === "admin"
  );

  for (const spec of KAGERA_ROLE_BLUEPRINTS) {
    const existing = rolesCollection.find(
      (r) => !r.managed && normalizeDiscordNameKey(r.name) === normalizeDiscordNameKey(spec.name)
    );
    if (existing) {
      roleByKey.set(spec.key, existing);
      report.rolesReused.push(existing.name);
    } else {
      try {
        const created = await guild.roles.create({
          name: spec.name,
          colors: { primaryColor: spec.color },
          hoist: spec.hoist,
          mentionable: spec.mentionable,
          reason: "KAGERA Server Organizer",
        });
        roleByKey.set(spec.key, created);
        report.rolesCreated.push(created.name);
      } catch (err) {
        report.warnings.push(
          `Could not create role "${spec.name}": ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  const staffRoleIds = [
    existingAdminRole?.id,
    roleByKey.get("founder")?.id,
    roleByKey.get("moderator")?.id,
  ].filter((id): id is string => Boolean(id));

  // 2. Fetch existing channels cleanly
  const channelsCollection = await guild.channels.fetch();
  const allChannels: NonThreadGuildBasedChannel[] = [...channelsCollection.values()].filter(
    (c): c is NonThreadGuildBasedChannel => c !== null
  );
  const existingCategories = allChannels.filter(
    (c) => c.type === ChannelType.GuildCategory
  );
  const usedCategoryIds = new Set<string>();
  const categoryByKey = new Map<string, NonThreadGuildBasedChannel>();

  // 3. Create or reuse/rename categories in clean vertical order
  for (let catIndex = 0; catIndex < KAGERA_CATEGORY_BLUEPRINTS.length; catIndex++) {
    const spec = KAGERA_CATEGORY_BLUEPRINTS[catIndex];
    const targetNorm = normalizeDiscordNameKey(spec.name);
    const matchNorms = new Set([
      targetNorm,
      ...spec.matchExistingNames.map(normalizeDiscordNameKey),
    ]);

    const found = existingCategories.find((c) => {
      if (usedCategoryIds.has(c.id)) return false;
      const norm = normalizeDiscordNameKey(c.name);
      return c.name === spec.name || matchNorms.has(norm);
    });

    const staffOverwrites = spec.staffOnly
      ? buildStaffOverwrites(guild, staffRoleIds, botId)
      : undefined;

    if (found) {
      usedCategoryIds.add(found.id);
      categoryByKey.set(spec.key, found);
      try {
        if (found.name !== spec.name) {
          const oldName = found.name;
          await found.edit({
            name: spec.name,
            position: catIndex,
            permissionOverwrites: staffOverwrites,
            reason: "KAGERA Server Organizer",
          });
          report.categoriesRenamed.push(`${oldName} → ${spec.name}`);
        } else {
          if (staffOverwrites) {
            await found.edit({
              position: catIndex,
              permissionOverwrites: staffOverwrites,
              reason: "KAGERA Server Organizer",
            });
          } else if ("setPosition" in found && typeof found.setPosition === "function") {
            await found.setPosition(catIndex).catch(() => {});
          }
          report.categoriesReused.push(found.name);
        }
      } catch (err) {
        report.warnings.push(
          `Could not update category "${spec.name}": ${err instanceof Error ? err.message : String(err)}`
        );
      }
    } else {
      const created = await guild.channels.create({
        name: spec.name,
        type: ChannelType.GuildCategory,
        position: catIndex,
        permissionOverwrites: staffOverwrites,
        reason: "KAGERA Server Organizer",
      });
      usedCategoryIds.add(created.id);
      categoryByKey.set(spec.key, created);
      report.categoriesCreated.push(created.name);
    }
  }

  // 4. Re-home existing channels or create missing channels (ZERO channel deletion!)
  const claimedChannelIds = new Set<string>();
  const resolvedChannelByKey = new Map<string, NonThreadGuildBasedChannel>();

  const findExistingChannel = (
    spec: ChannelBlueprint
  ): NonThreadGuildBasedChannel | undefined => {
    const candidates = new Set([
      normalizeChannelSlug(spec.name),
      ...(spec.matchExistingNames ?? []).map(normalizeChannelSlug),
    ]);
    return allChannels.find((c) => {
      if (claimedChannelIds.has(c.id)) return false;
      if (c.type !== spec.type) return false;
      return candidates.has(normalizeChannelSlug(c.name));
    });
  };

  for (const catSpec of KAGERA_CATEGORY_BLUEPRINTS) {
    const parentCat = categoryByKey.get(catSpec.key);
    if (!parentCat) continue;

    // For KAGERA ARENA: preserve & adopt all existing #kagera-* channels first!
    if (catSpec.adoptDropChannels) {
      const existingDrops = allChannels
        .filter(
          (c) =>
            !claimedChannelIds.has(c.id) &&
            c.type === ChannelType.GuildText &&
            /^kagera-\d+$/i.test(normalizeChannelSlug(c.name))
        )
        .sort((a, b) => {
          const numA = Number(normalizeChannelSlug(a.name).split("-")[1] ?? "0");
          const numB = Number(normalizeChannelSlug(b.name).split("-")[1] ?? "0");
          return numA - numB;
        });

      if (existingDrops.length > 0) {
        for (let i = 0; i < existingDrops.length; i++) {
          const dropCh = existingDrops[i];
          claimedChannelIds.add(dropCh.id);
          if (i === 0) {
            resolvedChannelByKey.set("kagera_1", dropCh);
          }
          try {
            const textDrop = dropCh as TextChannel;
            const needsMove = textDrop.parentId !== parentCat.id;
            const desiredTopic =
              "Drop Arena · Type /drop or k!d to pull 3 full-art KAGERA cards.";
            if (needsMove || textDrop.topic !== desiredTopic) {
              await textDrop.edit({
                parent: parentCat.id,
                topic: desiredTopic,
                position: i,
                reason: "KAGERA Server Organizer",
              });
            }
            if (needsMove) {
              report.channelsMoved.push(`#${dropCh.name} → ${catSpec.name}`);
            } else {
              report.channelsReused.push(`#${dropCh.name}`);
            }
          } catch (err) {
            report.warnings.push(
              `Could not organize #${dropCh.name}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
        continue;
      }
    }

    // For VOICE LOUNGE: preserve & adopt all existing voice channels cleanly (still process text channels like #music-commands below)
    let adoptedExistingVoice = false;
    if (catSpec.adoptVoiceChannels) {
      const existingVoice = allChannels
        .filter((c) => !claimedChannelIds.has(c.id) && c.type === ChannelType.GuildVoice)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      if (existingVoice.length > 0) {
        adoptedExistingVoice = true;
        for (let i = 0; i < existingVoice.length; i++) {
          const vc = existingVoice[i];
          claimedChannelIds.add(vc.id);
          try {
            const needsMove = vc.parentId !== parentCat.id;
            if (needsMove && "setParent" in vc && typeof vc.setParent === "function") {
              await vc.setParent(parentCat.id, { lockPermissions: false, reason: "KAGERA Server Organizer" });
              report.channelsMoved.push(`🔊 ${vc.name} → ${catSpec.name}`);
            } else {
              report.channelsReused.push(`🔊 ${vc.name}`);
            }
          } catch (err) {
            report.warnings.push(
              `Could not organize voice channel "${vc.name}": ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }
      }
    }

    // Standard channels in this category
    for (let chIdx = 0; chIdx < catSpec.channels.length; chIdx++) {
      const chSpec = catSpec.channels[chIdx];
      if (adoptedExistingVoice && chSpec.type === ChannelType.GuildVoice) {
        continue;
      }
      const existing = findExistingChannel(chSpec);

      let overwrites: OverwriteResolvable[] | undefined;
      if (chSpec.staffOnly || catSpec.staffOnly) {
        overwrites = buildStaffOverwrites(guild, staffRoleIds, botId);
      } else if (chSpec.readOnlyForEveryone) {
        overwrites = buildReadOnlyOverwrites(guild, staffRoleIds, botId);
      }

      if (existing) {
        claimedChannelIds.add(existing.id);
        resolvedChannelByKey.set(chSpec.key, existing);
        try {
          const needsMove = existing.parentId !== parentCat.id;
          if (existing.type === ChannelType.GuildText) {
            const textCh = existing as TextChannel;
            await textCh.edit({
              parent: parentCat.id,
              position: chIdx,
              topic: chSpec.topic ?? textCh.topic ?? undefined,
              permissionOverwrites: overwrites,
              reason: "KAGERA Server Organizer",
            });
          } else if (needsMove && "setParent" in existing && typeof existing.setParent === "function") {
            await existing.setParent(parentCat.id, {
              lockPermissions: false,
              reason: "KAGERA Server Organizer",
            });
          }

          if (needsMove) {
            report.channelsMoved.push(`#${existing.name} → ${catSpec.name}`);
          } else {
            report.channelsReused.push(`#${existing.name}`);
          }
        } catch (err) {
          report.warnings.push(
            `Could not update channel #${existing.name}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      } else {
        try {
          const created = await guild.channels.create({
            name: chSpec.name,
            type: chSpec.type,
            parent: parentCat.id,
            position: chIdx,
            topic: chSpec.type === ChannelType.GuildText ? chSpec.topic : undefined,
            permissionOverwrites: overwrites,
            reason: "KAGERA Server Organizer",
          });
          claimedChannelIds.add(created.id);
          resolvedChannelByKey.set(chSpec.key, created);
          report.channelsCreated.push(
            chSpec.type === ChannelType.GuildVoice ? `🔊 ${created.name}` : `#${created.name}`
          );
        } catch (err) {
          report.warnings.push(
            `Could not create channel #${chSpec.name}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }
  }

  // 5. Safely clean up default empty legacy categories (e.g. "Text Channels") ONLY if 0 channels remain inside
  const refreshedChannels = await guild.channels.fetch();
  const refreshedList: NonThreadGuildBasedChannel[] = [...refreshedChannels.values()].filter(
    (c): c is NonThreadGuildBasedChannel => c !== null
  );
  for (const cat of existingCategories) {
    if (usedCategoryIds.has(cat.id)) continue;
    const norm = normalizeDiscordNameKey(cat.name);
    if (norm !== "text channels" && norm !== "voice channels") continue;
    const remainingChildren = refreshedList.filter((c) => c.parentId === cat.id);
    if (remainingChildren.length === 0) {
      try {
        await cat.delete("KAGERA Server Organizer: removed empty default category");
        report.emptyLegacyCategoriesCleaned.push(cat.name);
      } catch {
        // Non-fatal
      }
    }
  }

  // 6. Persist live server settings to SQLite guild_settings
  const welcomeChannel = resolvedChannelByKey.get("welcome");
  const announcementChannel = resolvedChannelByKey.get("announcements");
  const logsChannel = resolvedChannelByKey.get("bot_logs");
  const collectorRole = roleByKey.get("collector");
  const dropPingRole = roleByKey.get("drop_ping");

  report.settings = upsertGuildSettings(
    db,
    guild.id,
    {
      welcomeChannelId: welcomeChannel?.id ?? undefined,
      announcementChannelId: announcementChannel?.id ?? undefined,
      logsChannelId: logsChannel?.id ?? undefined,
      autoRoleId: collectorRole?.id ?? undefined,
      dropPingRoleId: dropPingRole?.id ?? undefined,
      welcomeEnabled: true,
    },
    now
  );

  // 6b. Disable Discord's native join messages in #general when Server Members Intent is active
  // (when Server Members Intent is off, KAGERA intercepts & deletes those system join notices automatically)
  const hasGuildMembersIntent = guild.client.options.intents.has(GatewayIntentBits.GuildMembers);
  const nativeJoinMessagesEnabled =
    Boolean(guild.systemChannelId) &&
    !guild.systemChannelFlags.has(SystemChannelFlagsBitField.Flags.SuppressJoinNotifications);
  const canManageGuild = Boolean(
    guild.members.me?.permissions.has(PermissionFlagsBits.Administrator) ||
      guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)
  );
  if (nativeJoinMessagesEnabled && welcomeChannel && guild.systemChannelId !== welcomeChannel.id) {
    if (hasGuildMembersIntent && canManageGuild) {
      try {
        await guild.edit({
          systemChannelFlags: guild.systemChannelFlags.add(
            SystemChannelFlagsBitField.Flags.SuppressJoinNotifications
          ),
          reason: "KAGERA Server Organizer: route join welcomes exclusively to #welcome",
        });
      } catch (err) {
        report.warnings.push(
          `Could not disable Discord's built-in join messages in <#${guild.systemChannelId}>: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    } else if (!hasGuildMembersIntent) {
      report.warnings.push(
        `Discord's default join notices are still active in <#${guild.systemChannelId}>. KAGERA will auto-intercept them, post the welcome card in #welcome, and delete them from <#${guild.systemChannelId}>. For native GuildMemberAdd, enable Server Members Intent in Discord Developer Portal and disable System Welcome Messages in Server Settings.`
      );
    }
  }

  // 7. Seed starter embeds ONLY into empty info/announcement channels (never duplicates!)
  if (includeStarterMessages) {
    const rulesChannel = resolvedChannelByKey.get("rules");
    if (rulesChannel && rulesChannel.type === ChannelType.GuildText) {
      try {
        const recent = await rulesChannel.messages.fetch({ limit: 3 });
        if (recent.size === 0) {
          const rulesMsg = await rulesChannel.send({
            embeds: [buildStarterRulesEmbed(guild.name), buildStarterGuideEmbed()],
          });
          await rulesMsg.pin().catch(() => {});
          report.starterMessagesPosted.push("#rules-and-info (Rules & Quick-Start Guide)");
        }
      } catch (err) {
        report.warnings.push(
          `Could not seed #rules-and-info: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    if (announcementChannel && announcementChannel.type === ChannelType.GuildText) {
      try {
        const recent = await announcementChannel.messages.fetch({ limit: 3 });
        if (recent.size === 0) {
          await announcementChannel.send({
            embeds: [buildInauguralAnnouncementEmbed(guild.name)],
          });
          report.starterMessagesPosted.push("#announcements (Launch Announcement)");
        }
      } catch (err) {
        report.warnings.push(
          `Could not seed #announcements: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  return report;
}

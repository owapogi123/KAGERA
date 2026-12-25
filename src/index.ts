import "dotenv/config";
import {
  type AttachmentBuilder,
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  type Guild,
  type GuildMember,
  type Interaction,
  type Message,
  MessageFlags,
  MessageType,
  PermissionFlagsBits,
  REST,
  Routes,
  SystemChannelFlagsBitField,
  type TextBasedChannel,
  type User,
} from "discord.js";
import os from "node:os";
import { getSharedKageraDatabase } from "./server/db";
import {
  adminRecordBotRuntimeStats,
  markMemberLeftGuild,
  sampleCurrentProcessCpuPct,
  syncGuildMemberPresence,
  upsertMemberTelemetry,
} from "./admin/adminService";
import {
  BACKUP_INTERVAL_MS,
  createCompressedDatabaseBackup,
  getConfiguredBackupChannelIds,
  getLastBackupTimestamp,
} from "./server/dbBackupService";
import { settleCompletedWeeksTx } from "./server/weeklyEventService";
import {
  recordChannelChatActivity,
  setGiveawayMessageRef,
  settleExpiredGiveawaysTx,
} from "./server/giveawayRainService";
import {
  type CachedInviteInfo,
  buildInviteLogEmbed,
  diffInviteSnapshots,
  recordGuildInviteJoinTx,
} from "./server/inviteTrackerService";
import {
  type AnnouncementPingMode,
  type AnnouncementStyle,
  buildJoinLogEmbed,
  createJoinWelcomeDeduplicator,
  getGuildSettings,
  shouldSuppressSystemJoinMessage,
} from "./server/communityService";
import {
  buildMissingPermissionsEmbed,
  buildSetupServerReportEmbed,
  buildWelcomeMessagePayload,
  handleWelcomeConfigUpdate,
  handleWelcomeStatusCommand,
  prepareAnnouncementCommand,
} from "./server/discordCommunityHandlers";
import {
  getUserPrivacySettings,
} from "./server/codexProfileService";
import {
  ROAMING_CHIBI_MAX_INTERVAL_MS,
  ROAMING_CHIBI_MIN_INTERVAL_MS,
  advancePlazaStrollPositionsTx,
  createRoamingChibiSpawnTx,
  expireStaleRoamingSpawnsTx,
  getActiveRoamingSpawnForGuild,
  getChibiPlazaState,
  listActivePlazaMembers,
  setRoamingSpawnMessageRef,
  upsertChibiPlazaState,
} from "./server/chibiPlazaService";
import {
  QUEST_CLAIM_BUTTON_PREFIX,
  handleAlbumCommand,
  handleBannerCommand,
  handleQuestClaimButton,
  handleQuestsCommand,
} from "./server/discordProgressionHandlers";
import {
  buildLevelUpAnnouncementPayload,
  ensureGuildLevelRoles,
  handleLevelsCommand,
  handleRankCommand,
  syncMemberMilestoneRole,
} from "./server/discordLevelHandlers";
import {
  VOICE_XP_INTERVAL_MS,
  awardChatXpTx,
  awardVoiceXpTx,
  getGuildLevelRoleMap,
} from "./server/levelService";
import {
  checkOrganizerPermissions,
  normalizeChannelSlug,
  organizeKageraServer,
} from "./server/serverOrganizer";
import {
  configureDiscordNetworkDefaults,
  createDiscordRestAgent,
  extractErrorCode,
  formatDiscordNetworkErrorHelp,
  isTransientDiscordNetworkError,
  loginDiscordWithRetry,
  resolveDiscordNetworkConfig,
} from "./server/discordNetwork";
import {
  settleExpiredAuctionsTx,
  settleExpiredBlackMarketTx,
} from "./server/competitiveEconomyService";
import { expireAndRefundStaleBountiesTx } from "./server/bountyLegacyService";
import { refundExpiredDuelWagersTx } from "./server/gameplayService";
import {
  ALBUM_AUTOFILL_BUTTON_PREFIX,
  AUCTION_ACTION_BUTTON_PREFIX,
  BLACK_MARKET_BUTTON_PREFIX,
  BOUNTY_CLAIM_BUTTON_PREFIX,
  BURN_BUTTON_PREFIX,
  CHIBI_PLAZA_BUTTON_PREFIX,
  CHIBI_SELECT_PREFIX,
  CLAIM_BUTTON_PREFIX,
  CLAN_ACTION_BUTTON_PREFIX,
  CODEX_CLAIM_BUTTON_PREFIX,
  COLLECTION_NAV_PREFIX,
  type CollectionSortMode,
  DAILY_HUB_BUTTON_PREFIX,
  type DiscordCommandReply,
  DROP_CONTEST_WINDOW_MS,
  DROP_EXPIRATION_MS,
  DUEL_ACTION_BUTTON_PREFIX,
  DUEL_CARD_SELECT_PREFIX,
  DUEL_REMATCH_BUTTON_PREFIX,
  FRAME_DISMANTLE_BUTTON_PREFIX,
  GIVEAWAY_BUTTON_PREFIX,
  HELP_TAB_PREFIX,
  INVENTORY_TAB_PREFIX,
  type InventoryTab,
  GIVE_BUTTON_PREFIX,
  JOBBOARD_AUTOFILL_BUTTON_PREFIX,
  LEADERBOARD_TAB_PREFIX,
  LOOKUP_SELECT_PREFIX,
  MINIGAME_BUTTON_PREFIX,
  MULTIBURN_BUTTON_PREFIX,
  MYSTIC_DYE_BUTTON_PREFIX,
  PRIVACY_BUTTON_PREFIX,
  RAID_ACTION_BUTTON_PREFIX,
  RELIC_INVOKE_BUTTON_PREFIX,
  REMINDER_BUTTON_PREFIX,
  ROAMING_CHIBI_BUTTON_PREFIX,
  type ReminderTarget,
  SHOP_TAB_PREFIX,
  SLASH_COMMANDS,
  STARTER_CLAIM_BUTTON_PREFIX,
  SWAP_BUTTON_PREFIX,
  TEAM_ACTION_BUTTON_PREFIX,
  THEME_SELECT_PREFIX,
  TITLE_SELECT_PREFIX,
  type ShopSectionTab,
  TRADE_BUTTON_PREFIX,
  MORPH_BUTTON_PREFIX,
  USEFRAME_BUTTON_PREFIX,
  USEFRAME_SELECT_PREFIX,
  VALUE_SELECT_PREFIX,
  VISIT_SCENE_BUTTON_PREFIX,
  VOTE_BUTTON_PREFIX,
  WEEKLY_EVENT_BUTTON_PREFIX,
  WISHLIST_SELECT_PREFIX,
  attachShopRelicsShowcaseGif,
  attachTradeSessionImage,
  buildDiscordActionRow,
  buildDueReminderMessage,
  buildGiveawayReply,
  buildChibiPlazaStageReply,
  buildReplyComponents,
  buildRoamingChibiReply,
  buildSettledGiveawayEmbed,
  getEffectiveUserPrefix,
  handleAlbumAutoFillButton,
  handleAuctionActionButton,
  handleAuctionCommand,
  handleAuraCommand,
  handleBidCommand,
  handleBioCommand,
  handleBountyActionButton,
  handleBountyCommand,
  handleLegacyCommand,
  handleSignCommand,
  handleWantedCommand,
  handleBlackMarketButton,
  handleBlackMarketCommand,
  handleBurnButton,
  handleMysticDyeButton,
  handleBurnCommand,
  handleBuyCommand,
  handleCharInfoCommand,
  handleChibiCommand,
  handleChibiPlazaButton,
  handleChibiSelectMenu,
  handleClaimButton,
  handleClanActionButton,
  handleClanCommand,
  handleCodexClaimButton,
  handleCodexCommand,
  handleCollectionCommand,
  handleCollectionNavButton,
  handleCooldownCommand,
  handleDailyCommand,
  handleDailyHubButton,
  handleDropCommand,
  handleDuelActionButton,
  handleDuelCardSelectMenu,
  handleDuelCommand,
  handleDuelRematchButton,
  handleFrameCommand,
  handleFrameDismantleButton,
  handleFramesVaultCommand,
  handleGiveButton,
  handleGiveCommand,
  handleGiveawayButton,
  handleGiveawayCommand,
  handleHelpCommand,
  handleHelpTabButton,
  handleInventoryCommand,
  handleInventoryTabButton,
  handleInvitesCommand,
  handleInvokeFrameRelicCommand,
  handleJobBoardAutoFillButton,
  handleJobBoardCommand,
  handleLeaderboardCommand,
  handleLeaderboardTabButton,
  handleLimitedEventCommand,
  handleLiveTradeChatMessage,
  handleLockCommand,
  handleLookupCommand,
  handleLookupSelectMenu,
  handleMarketBuyCommand,
  handleMarketCancelCommand,
  handleMarketCommand,
  handleMinigameButton,
  handleMinigameCommand,
  handleMorphButton,
  handleMorphCommand,
  handleMostWishlistedCommand,
  handleMultiBurnButton,
  handleMultiBurnCommand,
  handlePrefixCommand,
  handlePrefixMessage,
  handlePrivacyButton,
  handlePrivacyCommand,
  handleProfileThemeCommand,
  handleProfileThemeSelectMenu,
  handleRaidActionButton,
  handleRaidCommand,
  handleRainCommand,
  handleRelicInvokeButton,
  handleReminderButton,
  handleRemindersCommand,
  handleResolveDropContest,
  handleRoamingChibiButton,
  handleSellCommand,
  handleShopCommand,
  handleShopTabButton,
  handleStartCommand,
  handleStarterClaimButton,
  handleSwapButton,
  handleSwapCommand,
  handleTagCommand,
  handleTeamActionButton,
  handleTeamCommand,
  handleTesterGiftCommand,
  handleTitleCommand,
  handleTitleSelectMenu,
  handleTradeButton,
  handleTradeCommand,
  handleTransferHistoryCommand,
  handleUpgradeCommand,
  handleUseFrameButton,
  handleUseFrameCommand,
  handleUseFrameSelectMenu,
  handleUserInfoCommand,
  handleValueCommand,
  handleValueSelectMenu,
  handleViewCommand,
  handleVisitCommand,
  handleVisitSceneButton,
  handleVoteButton,
  handleVoteCommand,
  handleWeeklyEventCommand,
  handleWeeklyEventTabButton,
  handleWishlistAddCommand,
  handleWishlistListCommand,
  handleWishlistRemoveCommand,
  handleWishlistSelectMenu,
  handleWorkCommand,
  handleWorkerInfoCommand,
  matchCharactersForWishlist,
  parseBuyQueryWithQuantity,
  parsePrefixCommandForUser,
  toDiscordAttachment,
} from "./server/discordHandlers";
import {
  type LeaderboardCategory,
  getTradeById,
  setTradeMessageRef,
} from "./server/socialService";
import {
  KAGERA_MAIN_GUILD_ID,
  KAGERA_TESTER_ROLE_ID,
  TESTER_XMAS_SNAPSHOT_IDS,
  TESTER_XMAS_UNLOCK_AT,
  grantTesterMidnightTitlesBatchTx,
  hasDispatchedTesterMidnightRoles,
  markTesterMidnightRolesDispatched,
} from "./server/codexProfileService";
import { getFrameRelicById } from "./web/engine/frameGacha";
import { CHARACTERS } from "./web/data/characters";
import {
  collectDueRemindersTx,
  getFullState,
  recordReminderChannel,
} from "./server/economyService";

const DROP_BUTTON_EDIT_THROTTLE_MS = 400;
const activeDropContests = new Map<string, { timer: NodeJS.Timeout; lastEditAt: number }>();
const lastDropMessageEditAt = new Map<string, number>();
const guildInviteCache = new Map<string, Map<string, CachedInviteInfo>>();
const memberTelemetrySeenCache = new Map<string, { at: number; locale: string | null }>();

function memberHasTesterRole(
  member: unknown,
  guild: { roles?: { cache?: Map<string, { name: string }> } } | null | undefined
): boolean {
  if (!member || typeof member !== "object") return false;
  const roles = (member as { roles?: unknown }).roles;
  if (!roles) return false;
  if (typeof roles === "object" && "cache" in roles) {
    const cache = (roles as { cache?: Map<string, { name: string }> }).cache;
    if (cache) {
      for (const role of cache.values()) {
        if (role.name.trim().toLowerCase() === "tester") return true;
      }
    }
  }
  if (Array.isArray(roles) && guild?.roles?.cache) {
    for (const roleId of roles) {
      const role = guild.roles.cache.get(String(roleId));
      if (role && role.name.trim().toLowerCase() === "tester") return true;
    }
  }
  return false;
}

function captureMemberTelemetryThrottled(
  db: ReturnType<typeof getSharedKageraDatabase>,
  input: {
    userId: string;
    guildId?: string | null;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
    locale?: string | null;
    inviteCode?: string | null;
    inviterId?: string | null;
    joinedAt?: number | null;
    force?: boolean;
  }
): void {
  try {
    const now = Date.now();
    const prev = memberTelemetrySeenCache.get(input.userId);
    const hasNewLocale = Boolean(input.locale && input.locale !== prev?.locale);
    if (!input.force && !hasNewLocale && prev && now - prev.at < 5 * 60_000) {
      return;
    }
    upsertMemberTelemetry(db, { ...input, now });
    memberTelemetrySeenCache.set(input.userId, {
      at: now,
      locale: input.locale ?? prev?.locale ?? null,
    });
  } catch {
    // Non-fatal telemetry capture
  }
}

async function refreshGuildInviteSnapshot(guild: Guild): Promise<{
  snapshot: Map<string, CachedInviteInfo> | null;
  missingPerm: boolean;
}> {
  try {
    const invites = await guild.invites.fetch();
    const snap = new Map<string, CachedInviteInfo>();
    for (const inv of invites.values()) {
      snap.set(inv.code, {
        code: inv.code,
        inviterId: inv.inviterId ?? inv.inviter?.id ?? null,
        uses: inv.uses ?? 0,
      });
    }
    guildInviteCache.set(guild.id, snap);
    return { snapshot: snap, missingPerm: false };
  } catch {
    return { snapshot: null, missingPerm: true };
  }
}

async function fetchLiveInviteTotalsByUser(guild: Guild | null): Promise<Map<string, number> | null> {
  if (!guild) return null;
  const { snapshot } = await refreshGuildInviteSnapshot(guild);
  if (!snapshot) return null;
  const totals = new Map<string, number>();
  for (const inv of snapshot.values()) {
    if (!inv.inviterId) continue;
    totals.set(inv.inviterId, (totals.get(inv.inviterId) ?? 0) + inv.uses);
  }
  return totals;
}

async function resolveGuildInviteLogsChannel(guild: Guild): Promise<TextBasedChannel | null> {
  const findSlug = (
    channels: Iterable<{ type: ChannelType; name: string; isTextBased: () => boolean }>
  ) => {
    for (const ch of channels) {
      if (
        ch.type === ChannelType.GuildText &&
        ["invite-logs", "invite-tracker", "invites"].includes(normalizeChannelSlug(ch.name)) &&
        ch.isTextBased()
      ) {
        return ch as unknown as TextBasedChannel;
      }
    }
    return null;
  };
  const cached = findSlug(guild.channels.cache.values());
  if (cached) return cached;
  const fetched = await guild.channels.fetch().catch(() => null);
  if (!fetched) return null;
  return findSlug(
    [...fetched.values()].filter((c): c is NonNullable<typeof c> => c !== null)
  );
}

async function trackAndLogGuildInviteJoin(
  db: ReturnType<typeof getSharedKageraDatabase>,
  guild: Guild,
  joinedUser: User
): Promise<void> {
  try {
    const before = guildInviteCache.get(guild.id) ?? new Map<string, CachedInviteInfo>();
    const { snapshot: after, missingPerm } = await refreshGuildInviteSnapshot(guild);
    const matched = after ? diffInviteSnapshots(before, after) : null;

    let inviterLiveTotal: number | null = null;
    if (matched?.inviterId && after) {
      let sum = 0;
      for (const inv of after.values()) {
        if (inv.inviterId === matched.inviterId) sum += inv.uses;
      }
      inviterLiveTotal = sum;
    }

    const recorded = recordGuildInviteJoinTx(db, {
      guildId: guild.id,
      joinedUserId: joinedUser.id,
      inviterUserId: matched?.inviterId ?? null,
      inviteCode: matched?.code ?? null,
      accountCreatedAt: joinedUser.createdTimestamp || null,
    });

    captureMemberTelemetryThrottled(db, {
      userId: joinedUser.id,
      guildId: guild.id,
      username: joinedUser.username,
      displayName: joinedUser.displayName || joinedUser.username,
      avatarUrl: joinedUser.displayAvatarURL({ extension: "png", size: 128 }),
      inviteCode: matched?.code ?? null,
      inviterId: matched?.inviterId ?? null,
      joinedAt: Date.now(),
      force: true,
    });

    const logCh = await resolveGuildInviteLogsChannel(guild);
    if (logCh && "send" in logCh) {
      const embed = buildInviteLogEmbed({
        joinedUserId: joinedUser.id,
        joinedUsername: joinedUser.username,
        inviterUserId: matched?.inviterId ?? null,
        inviteCode: matched?.code ?? null,
        accountCreatedAt: joinedUser.createdTimestamp || null,
        isSuspiciousAlt: recorded.isSuspiciousAlt,
        alreadyTracked: !recorded.inserted,
        inviterValidTotal: recorded.inviterValidTotal,
        inviterLiveTotal,
        missingManageGuildPerm: missingPerm,
      });
      await logCh.send({ embeds: [embed] }).catch(() => {});
    }
  } catch (err) {
    console.error("[KAGERA Invite Tracker] Failed to log join:", err);
  }
}

async function resolveTradeParticipantNames(
  client: Client,
  guild: Guild | null,
  tradeId: string,
  db: ReturnType<typeof getSharedKageraDatabase>
): Promise<{ initiatorName?: string; partnerName?: string }> {
  const trade = getTradeById(db, tradeId);
  if (!trade) return {};
  const resolveOne = async (uid: string): Promise<string> => {
    const member = guild?.members.cache.get(uid);
    if (member) return member.displayName;
    const cachedUser = client.users.cache.get(uid);
    if (cachedUser) return cachedUser.displayName || cachedUser.username;
    try {
      const fetched = await client.users.fetch(uid);
      return fetched.displayName || fetched.username;
    } catch {
      return `Collector #${uid.slice(-4)}`;
    }
  };
  const [initiatorName, partnerName] = await Promise.all([
    resolveOne(trade.initiatorId),
    resolveOne(trade.partnerId),
  ]);
  return { initiatorName, partnerName };
}

function scheduleDropButtonExpiration(
  buttons: readonly { customId: string; label: string }[] | undefined,
  editMessage: (components: ReturnType<typeof buildDiscordActionRow>[]) => Promise<unknown>
): void {
  if (!buttons || buttons.length === 0) return;
  if (!buttons[0].customId.startsWith(`${CLAIM_BUTTON_PREFIX}:`)) return;
  const expiredButtons = buttons.map((b) => ({
    customId: b.customId,
    label: b.label,
    disabled: true,
    style: "secondary" as const,
  }));
  const timer = setTimeout(() => {
    void editMessage([buildDiscordActionRow(expiredButtons)]).catch(() => {});
  }, DROP_EXPIRATION_MS);
  timer.unref();
}

function scheduleDelayedFinalReply(
  delayed: DiscordCommandReply["delayedFinalReply"],
  editMessage: (payload: {
    embeds: [DiscordCommandReply["embed"]];
    files: AttachmentBuilder[];
    attachments: [];
    components: ReturnType<typeof buildReplyComponents>;
  }) => Promise<unknown>
): void {
  if (!delayed) return;
  const delayMs = Math.max(500, Math.min(10_000, delayed.delayMs));
  const timer = setTimeout(() => {
    const components =
      delayed.buttons && delayed.buttons.length > 0
        ? [buildDiscordActionRow(delayed.buttons)]
        : [];
    void editMessage({
      embeds: [delayed.embed],
      files: delayed.attachment ? [toDiscordAttachment(delayed.attachment)] : [],
      attachments: [],
      components,
    }).catch(() => {});
  }, delayMs);
  timer.unref();
}

// Per-user sliding-window anti-spam throttle (prevents macro flooding & race-condition abuse)
const userActionRateBuckets = new Map<string, number[]>();
const RATE_LIMIT_CLEANUP_INTERVAL = setInterval(() => {
  if (userActionRateBuckets.size === 0) return;
  const cutoff = Date.now() - 15_000;
  for (const [key, stamps] of userActionRateBuckets) {
    const fresh = stamps.filter((t) => t > cutoff);
    if (fresh.length === 0) userActionRateBuckets.delete(key);
    else userActionRateBuckets.set(key, fresh);
  }
}, 120_000);
RATE_LIMIT_CLEANUP_INTERVAL.unref();

function isExpiredInteractionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: number | string }).code;
  return code === 10062 || code === 40060 || code === "10062" || code === "40060";
}

function isUserRateLimited(
  userId: string,
  bucket: "prefix" | "component",
  maxActions: number,
  windowMs: number
): boolean {
  const key = `${bucket}:${userId}`;
  const now = Date.now();
  const cutoff = now - windowMs;
  const fresh = (userActionRateBuckets.get(key) ?? []).filter((t) => t > cutoff);
  if (fresh.length >= maxActions) {
    userActionRateBuckets.set(key, fresh);
    return true;
  }
  fresh.push(now);
  userActionRateBuckets.set(key, fresh);
  return false;
}

async function registerSlashCommands(
  token: string,
  applicationId: string,
  guildId?: string,
  restOptions?: { timeout: number; retries: number; agent?: unknown }
): Promise<void> {
  const rest = new REST({
    version: "10",
    timeout: restOptions?.timeout,
    retries: restOptions?.retries,
    // @ts-expect-error undici Dispatcher is supported at runtime by @discordjs/rest
    agent: restOptions?.agent,
  }).setToken(token);
  if (guildId) {
    await rest.put(Routes.applicationGuildCommands(applicationId, guildId), {
      body: SLASH_COMMANDS,
    });
    console.log(
      `Registered ${SLASH_COMMANDS.length} KAGERA slash commands to guild ${guildId}.`
    );
  } else {
    await rest.put(Routes.applicationCommands(applicationId), {
      body: SLASH_COMMANDS,
    });
    console.log(`Registered ${SLASH_COMMANDS.length} global KAGERA slash commands.`);
  }
}

// Tracks most recently active human chat channel per guild for natural roaming chibi visits
const ROAMING_EXCLUDED_CHANNEL_SLUGS = new Set([
  "rules",
  "rules-and-info",
  "announcements",
  "announcement",
  "updates",
  "welcome",
  "arrivals",
  "upcoming-cards",
  "bot-logs",
  "invite-logs",
  "invite-tracker",
  "suggestions",
  "giveaway",
  "giveaways",
  "chibi-plaza",
]);
const lastActiveRoamChannelByGuild = new Map<string, { channelId: string; at: number }>();
const nextRoamIntervalByGuild = new Map<string, number>();
const lastPlazaAutoStrollByGuild = new Map<string, number>();

async function refreshTrackedChibiPlazaMessage(
  client: Client,
  db: ReturnType<typeof getSharedKageraDatabase>,
  guildId: string,
  stageReply: DiscordCommandReply
): Promise<void> {
  const state = getChibiPlazaState(db, guildId);
  if (!state.channelId || !state.messageId) return;
  try {
    const ch = await client.channels.fetch(state.channelId).catch(() => null);
    if (!ch || !ch.isTextBased() || !("messages" in ch)) return;
    const msg = await ch.messages.fetch(state.messageId).catch(() => null);
    if (!msg || !msg.editable) return;
    await msg.edit({
      embeds: [stageReply.embed],
      files: stageReply.attachment ? [toDiscordAttachment(stageReply.attachment)] : [],
      attachments: [],
      components: buildReplyComponents(stageReply),
    });
  } catch {
    // Non-fatal if original stage message was deleted
  }
}

async function handleInteraction(interaction: Interaction): Promise<void> {
  const db = getSharedKageraDatabase();

  // Passively capture real Discord profile + interaction locale for the Founder Globe (throttled)
  if (!interaction.user.bot) {
    const memberObj = interaction.inGuild() ? interaction.guild?.members.cache.get(interaction.user.id) : null;
    captureMemberTelemetryThrottled(db, {
      userId: interaction.user.id,
      guildId: interaction.guildId ?? null,
      username: interaction.user.username,
      displayName: memberObj?.displayName || interaction.user.displayName || interaction.user.username,
      avatarUrl: interaction.user.displayAvatarURL({ extension: "png", size: 128 }),
      locale: interaction.locale ?? null,
      joinedAt: memberObj?.joinedTimestamp ?? null,
    });
  }

  if (interaction.isAutocomplete()) {
    if (interaction.commandName !== "wishlist" && interaction.commandName !== "lookup") return;
    const sub =
      interaction.commandName === "wishlist" ? interaction.options.getSubcommand(false) : null;
    const focused = interaction.options.getFocused();
    const pool =
      interaction.commandName === "wishlist" && sub === "remove"
        ? (() => {
            const state = getFullState(db, interaction.user.id);
            return CHARACTERS.filter((ch) => state.wishlistedCharacterIds.includes(ch.id));
          })()
        : CHARACTERS;

    const { exact, candidates } = matchCharactersForWishlist(focused, pool);
    const items = exact ? [exact] : candidates.slice(0, 25);
    await interaction.respond(
      items.map((ch) => ({
        name: `${ch.name} (${ch.series})`.slice(0, 100),
        value: ch.name,
      }))
    );
    return;
  }

  if (interaction.isStringSelectMenu()) {
    if (interaction.customId.startsWith(`${CHIBI_SELECT_PREFIX}:`)) {
      const selectedChibiId = interaction.values[0] ?? "";
      await interaction.deferUpdate();
      const memberObj = interaction.inGuild()
        ? interaction.guild?.members.cache.get(interaction.user.id)
        : undefined;
      const result = await handleChibiSelectMenu(db, {
        clickingUserId: interaction.user.id,
        displayName:
          memberObj?.displayName ?? interaction.user.displayName ?? interaction.user.username,
        guildName: interaction.guild?.name ?? "Kagera",
        customId: interaction.customId,
        selectedChibiId,
      });
      if (!result.ok || !result.embed) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not switch chibi.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.embed],
        components: [],
      });
      if (result.guildId && result.updatedStageReply) {
        void refreshTrackedChibiPlazaMessage(
          interaction.client,
          db,
          result.guildId,
          result.updatedStageReply
        );
      }
      return;
    }

    if (interaction.customId.startsWith(`${DUEL_CARD_SELECT_PREFIX}:`)) {
      const selectedCardCode = interaction.values[0] ?? "";
      await interaction.deferUpdate();
      const challengeId = interaction.customId.split(":")[1] ?? "";
      let challengerName: string | undefined;
      try {
        const row = db
          .prepare(`SELECT challenger_id FROM duel_challenges WHERE id = ?`)
          .get(challengeId) as { challenger_id?: string } | undefined;
        if (row?.challenger_id) {
          const cachedMember = interaction.guild?.members.cache.get(row.challenger_id);
          const cachedUser =
            cachedMember?.user ??
            interaction.client.users.cache.get(row.challenger_id) ??
            (await interaction.client.users.fetch(row.challenger_id).catch(() => undefined));
          challengerName =
            cachedMember?.displayName ?? cachedUser?.displayName ?? cachedUser?.username;
        }
      } catch {
        // Fallback inside handler
      }
      const opponentMember = interaction.guild?.members.cache.get(interaction.user.id);
      const result = await handleDuelCardSelectMenu(
        db,
        interaction.user.id,
        interaction.customId,
        selectedCardCode,
        {
          challengerName,
          opponentName:
            opponentMember?.displayName ?? interaction.user.displayName ?? interaction.user.username,
        }
      );
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not accept 1v1 duel with selected card.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      scheduleDelayedFinalReply(result.reply.delayedFinalReply, (payload) =>
        interaction.editReply(payload)
      );
      return;
    }

    if (interaction.customId.startsWith(`${USEFRAME_SELECT_PREFIX}:`)) {
      const selectedInstanceId = interaction.values[0] ?? "";
      await interaction.deferUpdate();
      const result = await handleUseFrameSelectMenu(
        db,
        interaction.user.id,
        interaction.customId,
        selectedInstanceId,
        { prefix: getEffectiveUserPrefix(db, interaction.user.id) }
      );
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to preview selected frame.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${TITLE_SELECT_PREFIX}:`)) {
      const selectedVal = interaction.values[0] ?? "";
      const isBooster = Boolean(
        interaction.inGuild() &&
          interaction.member &&
          "premiumSince" in interaction.member &&
          interaction.member.premiumSince
      );
      const isTesterRole = Boolean(
        interaction.inGuild() && memberHasTesterRole(interaction.member, interaction.guild)
      );
      const result = handleTitleSelectMenu(
        db,
        interaction.user.id,
        interaction.customId,
        selectedVal,
        { isServerBooster: isBooster, isTesterRole }
      );
      if (!result.ok) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to equip title.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: result.embed ? [result.embed] : [],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${THEME_SELECT_PREFIX}:`)) {
      const selectedTheme = interaction.values[0] ?? "";
      const result = handleProfileThemeSelectMenu(
        db,
        interaction.user.id,
        interaction.customId,
        selectedTheme
      );
      if (!result.ok) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to update profile theme.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: result.embed ? [result.embed] : [],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${VALUE_SELECT_PREFIX}:`)) {
      const selectedId = interaction.values[0] ?? "";
      const result = handleValueSelectMenu(
        db,
        interaction.user.id,
        interaction.customId,
        selectedId
      );
      if (!result.ok) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to check market value.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: result.embed ? [result.embed] : [],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${LOOKUP_SELECT_PREFIX}:`)) {
      const selectedId = interaction.values[0] ?? "";
      await interaction.deferUpdate();
      const result = await handleLookupSelectMenu(
        db,
        interaction.user.id,
        interaction.customId,
        selectedId
      );
      if (!result.ok) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to look up character.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.editReply({
        embeds: result.embed ? [result.embed] : [],
        files: result.attachment ? [toDiscordAttachment(result.attachment)] : [],
        components: [],
      });
      return;
    }

    if (!interaction.customId.startsWith(`${WISHLIST_SELECT_PREFIX}:`)) return;
    const selectedId = interaction.values[0] ?? "";
    const result = handleWishlistSelectMenu(
      db,
      interaction.user.id,
      interaction.customId,
      selectedId
    );
    if (!result.ok) {
      await interaction.reply({
        content: result.ephemeralMessage ?? "Unable to update wishlist.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.update({
      embeds: result.embed ? [result.embed] : [],
      components: [],
    });
    return;
  }

  if (interaction.isButton()) {
    if (
      !interaction.customId.startsWith(`${CLAIM_BUTTON_PREFIX}:`) &&
      isUserRateLimited(interaction.user.id, "component", 15, 10_000)
    ) {
      await interaction.reply({
        content: "You're clicking too fast. Wait a few seconds and try again.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.customId.startsWith(`${SWAP_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = await handleSwapButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to complete cosmetic swap.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${GIVEAWAY_BUTTON_PREFIX}:`)) {
      const result = handleGiveawayButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to update giveaway.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      if (result.feedbackMessage) {
        await interaction
          .followUp({
            content: result.feedbackMessage,
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
      }
      return;
    }

    if (interaction.customId.startsWith(`${CODEX_CLAIM_BUTTON_PREFIX}:`)) {
      const result = handleCodexClaimButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to claim series codex rewards.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${WEEKLY_EVENT_BUTTON_PREFIX}:`)) {
      const result = handleWeeklyEventTabButton(db, interaction.user.id, interaction.customId);
      if (!result.ok) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to update event view.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (result.claimLimited) {
        await interaction.deferReply();
        const limitedReply = await handleLimitedEventCommand(db, interaction.user.id);
        await interaction.editReply({
          embeds: [limitedReply.embed],
          files: limitedReply.attachment ? [toDiscordAttachment(limitedReply.attachment)] : [],
          components: buildReplyComponents(limitedReply),
        });
        return;
      }
      if (result.claimTesterXmas) {
        const isTesterRole = Boolean(
          interaction.inGuild() && memberHasTesterRole(interaction.member, interaction.guild)
        );
        const giftReply = handleTesterGiftCommand(db, interaction.user.id, {
          isTesterRole,
          prefix: getEffectiveUserPrefix(db, interaction.user.id),
        });
        await interaction.reply({
          embeds: [giftReply.embed],
          files: giftReply.attachment ? [toDiscordAttachment(giftReply.attachment)] : [],
          flags: giftReply.ephemeral ? MessageFlags.Ephemeral : undefined,
        });
        return;
      }
      if (result.reply) {
        await interaction.update({
          embeds: [result.reply.embed],
          files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
          attachments: result.reply.attachment ? undefined : [],
          components: buildReplyComponents(result.reply),
        });
      }
      return;
    }

    if (interaction.customId.startsWith(`${QUEST_CLAIM_BUTTON_PREFIX}:`)) {
      const result = handleQuestClaimButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to claim quest rewards.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${REMINDER_BUTTON_PREFIX}:`)) {
      const result = handleReminderButton(db, interaction.user.id, interaction.customId, {
        channelId: interaction.channelId,
      });
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to toggle reminder.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${MINIGAME_BUTTON_PREFIX}:`)) {
      recordReminderChannel(db, interaction.user.id, interaction.channelId);
      const result = handleMinigameButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to submit answer.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${BURN_BUTTON_PREFIX}:`)) {
      const result = handleBurnButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to process burn action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${MULTIBURN_BUTTON_PREFIX}:`)) {
      const result = handleMultiBurnButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to process multi-burn action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${STARTER_CLAIM_BUTTON_PREFIX}:`)) {
      const result = handleStarterClaimButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to claim starter reward.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${GIVE_BUTTON_PREFIX}:`)) {
      const result = handleGiveButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to process card gift.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${MORPH_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = await handleMorphButton(db, interaction.user.id, interaction.customId, {
        allowRemoteAutoFetch: true,
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to process morph action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        attachments: [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${USEFRAME_BUTTON_PREFIX}:`)) {
      // Always deferUpdate BEFORE rendering the 16-frame animated GIF so Discord's 3s deadline never expires!
      await interaction.deferUpdate();
      const result = await handleUseFrameButton(db, interaction.user.id, interaction.customId, {
        allowRemoteAutoFetch: true,
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to process frame action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        attachments: [],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${TRADE_BUTTON_PREFIX}:`)) {
      const result = handleTradeButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to update trade.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferUpdate();
      if (result.reply.tradeId) {
        const names = await resolveTradeParticipantNames(
          interaction.client,
          interaction.guild,
          result.reply.tradeId,
          db
        );
        await attachTradeSessionImage(db, result.reply, names);
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        attachments: [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${RELIC_INVOKE_BUTTON_PREFIX}:`)) {
      await interaction.deferReply();
      const result = await handleRelicInvokeButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.editReply({
          content: result.ephemeralMessage ?? "Unable to invoke frame relic.",
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${SHOP_TAB_PREFIX}:`)) {
      const shopResult = handleShopTabButton(db, interaction.user.id, interaction.customId);
      if (!shopResult.ok || !shopResult.reply) {
        await interaction.reply({
          content: shopResult.ephemeralMessage ?? "Invalid shop section.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const tab = (interaction.customId.split(":")[2] ?? "gems") as ShopSectionTab;
      if (tab === "frames") {
        await interaction.deferUpdate();
        const withGif = await attachShopRelicsShowcaseGif(shopResult.reply, tab);
        await interaction.editReply({
          embeds: [withGif.embed],
          files: withGif.attachment ? [toDiscordAttachment(withGif.attachment)] : [],
          components: buildReplyComponents(withGif),
        });
      } else {
        await interaction.update({
          embeds: [shopResult.reply.embed],
          files: [],
          attachments: [],
          components: buildReplyComponents(shopResult.reply),
        });
      }
      return;
    }

    if (interaction.customId.startsWith(`${VOTE_BUTTON_PREFIX}:`)) {
      const result = handleVoteButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to claim vote reward.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${LEADERBOARD_TAB_PREFIX}:`)) {
      const lbResult = handleLeaderboardTabButton(db, interaction.user.id, interaction.customId);
      if (!lbResult.ok || !lbResult.reply) {
        await interaction.reply({
          content: lbResult.ephemeralMessage ?? "Invalid leaderboard category.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [lbResult.reply.embed],
        components: buildReplyComponents(lbResult.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${HELP_TAB_PREFIX}:`)) {
      const helpResult = handleHelpTabButton(db, interaction.user.id, interaction.customId);
      if (!helpResult.ok || !helpResult.reply) {
        await interaction.reply({
          content: helpResult.ephemeralMessage ?? "Invalid help category.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [helpResult.reply.embed],
        components: buildReplyComponents(helpResult.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${DAILY_HUB_BUTTON_PREFIX}:`)) {
      const action = interaction.customId.split(":")[2];
      if (action === "drop") {
        await interaction.deferReply();
        const result = await handleDailyHubButton(db, interaction.user.id, interaction.customId);
        if (!result.ok || !result.reply) {
          await interaction.editReply({
            content: result.ephemeralMessage ?? "Drop is currently on cooldown.",
          });
          return;
        }
        await interaction.editReply({
          content: result.reply.content,
          embeds: [result.reply.embed],
          files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
          components: buildReplyComponents(result.reply),
        });
        return;
      }

      const result = await handleDailyHubButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Action is currently on cooldown.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (result.mode === "new_reply") {
        await interaction.reply({
          embeds: [result.reply.embed],
          components: buildReplyComponents(result.reply),
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${COLLECTION_NAV_PREFIX}:`)) {
      const result = handleCollectionNavButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to switch collection page.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${JOBBOARD_AUTOFILL_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = await handleJobBoardAutoFillButton(db, interaction.user.id, interaction.customId, {
        ownerDisplayName: interaction.user.displayName ?? interaction.user.username,
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to auto-fill Job Board.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${ALBUM_AUTOFILL_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = await handleAlbumAutoFillButton(db, interaction.user.id, interaction.customId, {
        ownerDisplayName: interaction.user.displayName ?? interaction.user.username,
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to auto-fill album.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${FRAME_DISMANTLE_BUTTON_PREFIX}:`)) {
      const result = handleFrameDismantleButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "No spare duplicate frames to dismantle.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${VISIT_SCENE_BUTTON_PREFIX}:`)) {
      const parts = interaction.customId.split(":");
      if (parts.length !== 4 || interaction.user.id !== parts[1]) {
        await interaction.reply({
          content: "Open your own `kvisit` to bond with your cards.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferUpdate();
      const result = await handleVisitSceneButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not complete Affinity Visit.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${BOUNTY_CLAIM_BUTTON_PREFIX}:`)) {
      const result = handleBountyActionButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Could not claim bounty.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: [],
      });
      return;
    }

    if (interaction.customId.startsWith(`${DUEL_ACTION_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const challengeId = interaction.customId.split(":")[1] ?? "";
      let challengerName: string | undefined;
      try {
        const row = db
          .prepare(`SELECT challenger_id FROM duel_challenges WHERE id = ?`)
          .get(challengeId) as { challenger_id?: string } | undefined;
        if (row?.challenger_id) {
          const cachedMember = interaction.guild?.members.cache.get(row.challenger_id);
          const cachedUser =
            cachedMember?.user ??
            interaction.client.users.cache.get(row.challenger_id) ??
            (await interaction.client.users.fetch(row.challenger_id).catch(() => undefined));
          challengerName =
            cachedMember?.displayName ?? cachedUser?.displayName ?? cachedUser?.username;
        }
      } catch {
        // Fallback to default challenger label inside handler
      }
      const opponentMember = interaction.guild?.members.cache.get(interaction.user.id);
      const result = await handleDuelActionButton(db, interaction.user.id, interaction.customId, {
        challengerName,
        opponentName:
          opponentMember?.displayName ?? interaction.user.displayName ?? interaction.user.username,
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not resolve Duel action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      scheduleDelayedFinalReply(result.reply.delayedFinalReply, (payload) =>
        interaction.editReply(payload)
      );
      return;
    }

    if (interaction.customId.startsWith(`${DUEL_REMATCH_BUTTON_PREFIX}:`)) {
      await interaction.deferReply();
      const clickerMember = interaction.guild?.members.cache.get(interaction.user.id);
      const result = await handleDuelRematchButton(db, interaction.user.id, interaction.customId, {
        channelId: interaction.channelId,
        challengerName:
          clickerMember?.displayName ?? interaction.user.displayName ?? interaction.user.username,
      });
      if (!result.ok || !result.reply) {
        await interaction.deleteReply().catch(() => {});
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to start rematch.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        content: result.reply.content,
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      scheduleDelayedFinalReply(result.reply.delayedFinalReply, (payload) =>
        interaction.editReply(payload)
      );
      return;
    }

    if (interaction.customId.startsWith(`${TEAM_ACTION_BUTTON_PREFIX}:`)) {
      const result = handleTeamActionButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to update Duel Loadout.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${PRIVACY_BUTTON_PREFIX}:`)) {
      const result = handlePrivacyButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to update privacy settings.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${CHIBI_PLAZA_BUTTON_PREFIX}:`)) {
      const parts = interaction.customId.split(":");
      const action = parts[2] ?? "";
      const memberObj = interaction.inGuild()
        ? interaction.guild?.members.cache.get(interaction.user.id)
        : undefined;
      const displayName =
        memberObj?.displayName ?? interaction.user.displayName ?? interaction.user.username;

      if (action === "switch") {
        const pickerResult = await handleChibiPlazaButton(db, {
          clickingUserId: interaction.user.id,
          displayName,
          guildName: interaction.guild?.name ?? "Kagera",
          customId: interaction.customId,
        });
        if (!pickerResult.ok || !pickerResult.openPickerReply) {
          await interaction.reply({
            content: pickerResult.ephemeralMessage ?? "Unable to open chibi picker.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await interaction.reply({
          embeds: [pickerResult.openPickerReply.embed],
          components: buildReplyComponents(pickerResult.openPickerReply),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferUpdate();
      const result = await handleChibiPlazaButton(db, {
        clickingUserId: interaction.user.id,
        displayName,
        guildName: interaction.guild?.name ?? "Kagera",
        customId: interaction.customId,
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Unable to update Chibi Plaza.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        attachments: [],
        components: buildReplyComponents(result.reply),
      });
      if (interaction.guildId && interaction.message) {
        upsertChibiPlazaState(db, interaction.guildId, {
          channelId: interaction.channelId,
          messageId: interaction.message.id,
        });
      }
      return;
    }

    if (interaction.customId.startsWith(`${ROAMING_CHIBI_BUTTON_PREFIX}:`)) {
      const result = handleRoamingChibiButton(db, interaction.user.id, interaction.customId);
      if (!result.ok) {
        await interaction.reply({
          content: result.ephemeralMessage,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply({
        content: result.ephemeralMessage,
        flags: MessageFlags.Ephemeral,
      });
      if (result.updatedEmbed && result.updatedButtons) {
        await interaction.message
          .edit({
            embeds: [result.updatedEmbed],
            components: [buildDiscordActionRow(result.updatedButtons)],
          })
          .catch(() => {});
      }
      return;
    }

    if (interaction.customId.startsWith(`${RAID_ACTION_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = await handleRaidActionButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not process Raid action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${CLAN_ACTION_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = await handleClanActionButton(db, interaction.user.id, interaction.customId, {
        memberNames: {
          [interaction.user.id]: interaction.user.displayName ?? interaction.user.username,
        },
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not process Clan action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${AUCTION_ACTION_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = handleAuctionActionButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not place auction bid.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${BLACK_MARKET_BUTTON_PREFIX}:`)) {
      await interaction.deferUpdate();
      const result = await handleBlackMarketButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not refresh Black Market.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${MYSTIC_DYE_BUTTON_PREFIX}:`)) {
      const parts = interaction.customId.split(":");
      if (parts.length !== 4 || interaction.user.id !== parts[2]) {
        await interaction.reply({
          content: "Only the card owner can use these Mystic Dye controls.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferUpdate();
      const result = await handleMysticDyeButton(db, interaction.user.id, interaction.customId, {
        allowRemoteAutoFetch: true,
      });
      if (!result.ok || !result.reply) {
        await interaction.followUp({
          content: result.ephemeralMessage ?? "Could not process Mystic Dye action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.editReply({
        embeds: [result.reply.embed],
        files: result.reply.attachment
          ? [{ attachment: result.reply.attachment.buffer, name: result.reply.attachment.filename }]
          : [],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${INVENTORY_TAB_PREFIX}:`)) {
      const invResult = handleInventoryTabButton(db, interaction.user.id, interaction.customId);
      if (!invResult.ok || !invResult.reply) {
        await interaction.reply({
          content: invResult.ephemeralMessage ?? "Invalid inventory tab.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [invResult.reply.embed],
        components: buildReplyComponents(invResult.reply),
      });
      return;
    }

    if (!interaction.customId.startsWith(`${CLAIM_BUTTON_PREFIX}:`)) return;

    const result = handleClaimButton(db, interaction.user.id, interaction.customId, Date.now(), {
      contestWindowMs: DROP_CONTEST_WINDOW_MS,
    });

    if (result.status === "contested") {
      recordReminderChannel(db, interaction.user.id, interaction.channelId);

      await interaction.reply({
        content: result.ephemeralMessage ?? "Grab attempt registered!",
        flags: MessageFlags.Ephemeral,
      });

      const contestKey = result.contestKey;
      const nowMs = Date.now();
      const messageKey = interaction.message.id;
      const prevEdit = lastDropMessageEditAt.get(messageKey) ?? 0;

      if (
        result.updatedButtons &&
        (result.isNewContest || nowMs - prevEdit >= DROP_BUTTON_EDIT_THROTTLE_MS)
      ) {
        lastDropMessageEditAt.set(messageKey, nowMs);
        await interaction.message
          .edit({ components: [buildDiscordActionRow(result.updatedButtons)] })
          .catch(() => {});
      }

      if (
        result.isNewContest &&
        contestKey &&
        result.dropOwnerId &&
        result.slotIndex !== undefined &&
        result.cardCode &&
        !activeDropContests.has(contestKey)
      ) {
        const delayMs = Math.max(
          150,
          (result.resolvesAt ?? nowMs + DROP_CONTEST_WINDOW_MS) - nowMs
        );
        const dropOwnerId = result.dropOwnerId;
        const slotIndex = result.slotIndex;
        const cardCode = result.cardCode;
        const dropMessage = interaction.message;
        const targetChannel = interaction.channel;

        const timer = setTimeout(() => {
          activeDropContests.delete(contestKey);
          try {
            const resolved = handleResolveDropContest(
              db,
              dropOwnerId,
              slotIndex,
              cardCode,
              Date.now()
            );

            if (resolved.updatedButtons) {
              lastDropMessageEditAt.set(messageKey, Date.now());
              void dropMessage
                .edit({ components: [buildDiscordActionRow(resolved.updatedButtons)] })
                .catch(() => {});
            }

            if (resolved.resolved && resolved.publicAnnouncement) {
              if (targetChannel && targetChannel.isTextBased() && "send" in targetChannel) {
                void targetChannel
                  .send({
                    content: resolved.publicAnnouncement,
                    allowedMentions: { parse: [] },
                  })
                  .catch(() => {});
              }
            }
          } catch (err) {
            console.error("Error resolving KAGERA drop contest:", err);
          }
        }, delayMs);

        activeDropContests.set(contestKey, { timer, lastEditAt: nowMs });
      }
      return;
    }

    if (!result.ok) {
      if (
        (result.status === "already_claimed" || result.status === "expired") &&
        result.updatedButtons
      ) {
        const nowMs = Date.now();
        const messageKey = interaction.message.id;
        const prevEdit = lastDropMessageEditAt.get(messageKey) ?? 0;
        if (result.status === "expired" || nowMs - prevEdit >= DROP_BUTTON_EDIT_THROTTLE_MS) {
          lastDropMessageEditAt.set(messageKey, nowMs);
          void interaction.message
            .edit({ components: [buildDiscordActionRow(result.updatedButtons)] })
            .catch(() => {});
        }
      }
      await interaction.reply({
        content: result.ephemeralMessage ?? "Unable to claim this card.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    recordReminderChannel(db, interaction.user.id, interaction.channelId);
    const components = result.updatedButtons
      ? [buildDiscordActionRow(result.updatedButtons)]
      : undefined;

    await interaction.update({ components });
    await interaction.followUp({
      content: result.publicAnnouncement,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  const userId = interaction.user.id;
  const cmd = interaction.commandName;
  recordReminderChannel(db, userId, interaction.channelId);

  if (cmd === "drop") {
    await interaction.deferReply();
    const useDropPass = interaction.options.getBoolean("use_drop_pass") ?? false;
    const reply = await handleDropCommand(db, userId, { useDropPass });
    await interaction.editReply({
      content: reply.content,
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    scheduleDropButtonExpiration(reply.buttons, (components) =>
      interaction.editReply({ components })
    );
    return;
  }

  if (cmd === "view") {
    await interaction.deferReply();
    const code = interaction.options.getString("code", true);
    const reply = await handleViewCommand(db, userId, code);
    await interaction.editReply({
      content: reply.content,
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }

  if (cmd === "collection") {
    const rawSort = interaction.options.getString("sort");
    const rawFilter = interaction.options.getString("filter") ?? "";
    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    const sort: CollectionSortMode =
      rawSort === "stars" || rawSort === "effort" || rawSort === "recent" ? rawSort : "print";
    const reply = handleCollectionCommand(db, targetUser.id, {
      sort,
      filter: rawFilter,
      viewerUserId: userId,
    });
    await interaction.reply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "burn") {
    const code = interaction.options.getString("code", true);
    const reply = handleBurnCommand(db, userId, code);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "inventory") {
    const rawTab = interaction.options.getString("tab");
    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    const tab: InventoryTab =
      rawTab === "materials" || rawTab === "items" || rawTab === "cosmetics"
        ? rawTab
        : "wallet";
    const reply = handleInventoryCommand(db, targetUser.id, Date.now(), tab, {
      viewerUserId: userId,
    });
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "daily") {
    const reply = handleDailyCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "event") {
    const tab = (interaction.options.getString("tab") ?? "").trim().toLowerCase();
    if (tab === "limited") {
      await interaction.deferReply();
      const reply = await handleLimitedEventCommand(db, userId);
      await interaction.editReply({
        embeds: [reply.embed],
        files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
        components: buildReplyComponents(reply),
      });
      return;
    }
    const reply = handleWeeklyEventCommand(db, userId, tab);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "value") {
    const query = interaction.options.getString("character") ?? "";
    const reply = handleValueCommand(db, userId, query, {
      prefix: getEffectiveUserPrefix(db, userId),
    });
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "history") {
    const reply = handleTransferHistoryCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "giveaway") {
    const prize = interaction.options.getString("prize") ?? "";
    const duration = interaction.options.getString("duration") ?? "";
    const reply = handleGiveawayCommand(db, userId, `${prize} ${duration}`.trim(), {
      guildId: interaction.guildId ?? null,
      channelId: interaction.channelId,
    });
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    if (reply.giveawayId && !reply.ephemeral) {
      const sentMsg = await interaction.fetchReply().catch(() => null);
      if (sentMsg) {
        setGiveawayMessageRef(db, reply.giveawayId, sentMsg.channelId, sentMsg.id);
      }
    }
    return;
  }

  if (cmd === "codex") {
    const series = interaction.options.getString("series") ?? "";
    const reply = handleCodexCommand(db, userId, series);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "title") {
    const name = interaction.options.getString("name") ?? "";
    const isBooster = Boolean(
      interaction.inGuild() &&
        interaction.member &&
        "premiumSince" in interaction.member &&
        interaction.member.premiumSince
    );
    const isTesterRole = Boolean(
      interaction.inGuild() && memberHasTesterRole(interaction.member, interaction.guild)
    );
    const reply = handleTitleCommand(db, userId, name, {
      isServerBooster: isBooster,
      isTesterRole,
    });
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "tester") {
    const isTesterRole = Boolean(
      interaction.inGuild() && memberHasTesterRole(interaction.member, interaction.guild)
    );
    const reply = handleTesterGiftCommand(db, userId, { isTesterRole, prefix: "/" });
    await interaction.reply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "bio") {
    const text = interaction.options.getString("text") ?? "";
    const reply = handleBioCommand(db, userId, text);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "theme") {
    const name = interaction.options.getString("name") ?? "";
    const reply = handleProfileThemeCommand(db, userId, name);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "rain") {
    const amount = interaction.options.getString("amount") ?? "";
    const isAdmin = Boolean(
      interaction.inGuild() &&
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    );
    const reply = handleRainCommand(db, userId, amount, {
      guildId: interaction.guildId ?? null,
      channelId: interaction.channelId,
      isAdmin,
    });
    await interaction.reply({
      content: reply.content,
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "invites") {
    const liveTotals = await fetchLiveInviteTotalsByUser(interaction.guild);
    const reply = handleInvitesCommand(db, interaction.guildId ?? "global", userId, {
      liveTotalsByUserId: liveTotals,
    });
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "swap") {
    const fromCode = interaction.options.getString("from") ?? "";
    const toCode = interaction.options.getString("to") ?? "";
    await interaction.deferReply();
    const reply = await handleSwapCommand(db, userId, fromCode, toCode, {
      prefix: getEffectiveUserPrefix(db, userId),
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "mostwished") {
    const reply = handleMostWishlistedCommand(db, 15);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "wishlist") {
    const sub = interaction.options.getSubcommand();
    if (sub === "add") {
      const query = interaction.options.getString("character") ?? "";
      const reply = handleWishlistAddCommand(db, userId, query);
      await interaction.reply({
        embeds: [reply.embed],
        components: buildReplyComponents(reply),
        flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
      });
      return;
    }
    if (sub === "remove") {
      const query = interaction.options.getString("character") ?? "";
      const reply = handleWishlistRemoveCommand(db, userId, query);
      await interaction.reply({
        embeds: [reply.embed],
        components: buildReplyComponents(reply),
        flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
      });
      return;
    }
    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    const reply = handleWishlistListCommand(db, targetUser.id, Date.now(), {
      viewerUserId: userId,
    });
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "cooldown") {
    const reply = handleCooldownCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "userinfo") {
    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    const reply = handleUserInfoCommand(db, targetUser.id, {
      displayName: targetUser.displayName ?? targetUser.username,
      avatarUrl: targetUser.displayAvatarURL({ extension: "png", size: 256 }),
      guildId: interaction.guildId,
      isSelf: targetUser.id === interaction.user.id,
    });
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "prefix") {
    const setVal = interaction.options.getString("set");
    const reset = interaction.options.getBoolean("reset") ?? false;
    const reply = handlePrefixCommand(db, userId, { set: setVal, reset });
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "privacy") {
    const action = interaction.options.getString("action") ?? "";
    const reply = handlePrivacyCommand(db, userId, action);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "chibi") {
    const action = interaction.options.getString("action") ?? "";
    const character = interaction.options.getString("character") ?? "";
    const say = interaction.options.getString("say") ?? "";
    const rawArgs = say
      ? `say ${say}`
      : [action === "view" ? "" : action, character].filter(Boolean).join(" ");
    const isAdmin = Boolean(
      interaction.inGuild() &&
        (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
          interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))
    );
    const memberObj = interaction.inGuild()
      ? interaction.guild?.members.cache.get(userId)
      : undefined;
    const displayName =
      memberObj?.displayName ?? interaction.user.displayName ?? interaction.user.username;

    await interaction.deferReply();
    const reply = await handleChibiCommand(db, {
      guildId: interaction.guildId ?? "global",
      guildName: interaction.guild?.name ?? "Kagera",
      userId,
      displayName,
      rawArgs,
      channelId: interaction.channelId,
      isAdmin,
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    const sentMsg = await interaction.fetchReply().catch(() => null);
    if (sentMsg && reply.roamingSpawnId) {
      setRoamingSpawnMessageRef(db, reply.roamingSpawnId, sentMsg.id);
    } else if (sentMsg && reply.isPlazaStage && interaction.guildId) {
      const chName =
        interaction.channel && "name" in interaction.channel && typeof interaction.channel.name === "string"
          ? normalizeChannelSlug(interaction.channel.name)
          : "";
      if (chName === "chibi-plaza") {
        upsertChibiPlazaState(db, interaction.guildId, {
          channelId: sentMsg.channelId,
          messageId: sentMsg.id,
        });
      } else {
        void refreshTrackedChibiPlazaMessage(interaction.client, db, interaction.guildId, reply);
      }
    }
    return;
  }

  if (cmd === "charinfo") {
    const code = interaction.options.getString("code") ?? "";
    await interaction.deferReply();
    const reply = await handleCharInfoCommand(db, userId, code);
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }

  if (cmd === "workerinfo") {
    const code = interaction.options.getString("code") ?? "";
    await interaction.deferReply();
    const reply = await handleWorkerInfoCommand(db, userId, code);
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }

  if (cmd === "lookup") {
    const query = interaction.options.getString("character") ?? "";
    await interaction.deferReply();
    const reply = await handleLookupCommand(db, userId, query);
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "reminders") {
    const rawAction = interaction.options.getString("action") ?? "view";
    const target = rawAction as ReminderTarget;
    const reply = handleRemindersCommand(db, userId, target, {
      channelId: interaction.channelId,
    });
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "work") {
    const reply = await handleWorkCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "minigame") {
    const reply = handleMinigameCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "help") {
    const query = interaction.options.getString("query") ?? "";
    const reply = handleHelpCommand(db, userId, query);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "multiburn") {
    const cards = interaction.options.getString("cards", true);
    const reply = handleMultiBurnCommand(db, userId, cards);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "lock") {
    const code = interaction.options.getString("code", true);
    const unlock = interaction.options.getBoolean("unlock") ?? false;
    const reply = handleLockCommand(db, userId, code, !unlock);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "tag") {
    const code = interaction.options.getString("code", true);
    const tag = interaction.options.getString("tag") ?? "";
    const reply = handleTagCommand(db, userId, code, tag);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "jobboard") {
    const sub = interaction.options.getSubcommand();
    let args = "";
    if (sub === "auto") args = "auto";
    else if (sub === "set") {
      args = `set ${interaction.options.getInteger("slot", true)} ${interaction.options.getString("code", true)}`;
    } else if (sub === "remove") {
      args = `remove ${interaction.options.getInteger("slot", true)}`;
    }
    await interaction.deferReply();
    const reply = await handleJobBoardCommand(db, userId, args, {
      ownerDisplayName: interaction.user.displayName ?? interaction.user.username,
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "give") {
    const targetUser = interaction.options.getUser("user", true);
    const item = interaction.options.getString("item", true);
    const reply = handleGiveCommand(db, userId, targetUser.id, item);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "trade") {
    const sub = interaction.options.getSubcommand();
    let reply;
    if (sub === "start") {
      const targetUser = interaction.options.getUser("user", true);
      reply = handleTradeCommand(db, userId, "", targetUser.id, Date.now(), interaction.channelId);
    } else if (sub === "add") {
      reply = handleTradeCommand(
        db,
        userId,
        `add ${interaction.options.getString("code", true)}`,
        null,
        Date.now(),
        interaction.channelId
      );
    } else if (sub === "remove") {
      reply = handleTradeCommand(
        db,
        userId,
        `remove ${interaction.options.getString("code", true)}`,
        null,
        Date.now(),
        interaction.channelId
      );
    } else if (sub === "gold") {
      reply = handleTradeCommand(
        db,
        userId,
        `gold ${interaction.options.getInteger("amount", true)}`,
        null,
        Date.now(),
        interaction.channelId
      );
    } else if (sub === "tickets") {
      reply = handleTradeCommand(
        db,
        userId,
        `tickets ${interaction.options.getInteger("amount", true)}`,
        null,
        Date.now(),
        interaction.channelId
      );
    } else {
      reply = handleTradeCommand(db, userId, sub, null, Date.now(), interaction.channelId);
    }
    if (reply.tradeId && !reply.ephemeral) {
      await interaction.deferReply();
      const names = await resolveTradeParticipantNames(
        interaction.client,
        interaction.guild,
        reply.tradeId,
        db
      );
      await attachTradeSessionImage(db, reply, names);
      await interaction.editReply({
        embeds: [reply.embed],
        files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
        components: buildReplyComponents(reply),
      });
      const sent = await interaction.fetchReply().catch(() => null);
      if (sent) {
        setTradeMessageRef(db, reply.tradeId, sent.channelId, sent.id);
      }
      return;
    }
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "shop") {
    const rawSection = interaction.options.getString("section");
    const section: ShopSectionTab =
      rawSection === "gem_shop" ||
      rawSection === "frames" ||
      rawSection === "consumables" ||
      rawSection === "boosters"
        ? rawSection
        : "gems";
    if (section === "frames") {
      await interaction.deferReply();
      const reply = await attachShopRelicsShowcaseGif(
        handleShopCommand(db, userId, section),
        section
      );
      await interaction.editReply({
        embeds: [reply.embed],
        files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
        components: buildReplyComponents(reply),
      });
      return;
    }
    const reply = handleShopCommand(db, userId, section);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "vote") {
    const reply = handleVoteCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "buy") {
    const item = interaction.options.getString("item", true);
    const amount = interaction.options.getInteger("amount");
    const parsedBuy = parseBuyQueryWithQuantity(item, amount);
    if (getFrameRelicById(parsedBuy.itemQuery)) {
      await interaction.deferReply();
      const reply = await handleInvokeFrameRelicCommand(
        db,
        userId,
        parsedBuy.itemQuery,
        Date.now(),
        parsedBuy.quantity
      );
      await interaction.editReply({
        embeds: [reply.embed],
        files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      });
      return;
    }
    const reply = handleBuyCommand(db, userId, item, Date.now(), amount);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "upgrade") {
    const code = interaction.options.getString("code", true);
    const reply = handleUpgradeCommand(db, userId, code);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "frame") {
    const code = interaction.options.getString("code", true);
    const frame = interaction.options.getString("frame") ?? "";
    await interaction.deferReply();
    const reply = await handleFrameCommand(db, userId, code, frame, {
      prefix: getEffectiveUserPrefix(db, userId),
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "useframe") {
    const code = interaction.options.getString("code", true);
    const frame = interaction.options.getString("frame") ?? "";
    await interaction.deferReply();
    const reply = await handleUseFrameCommand(db, userId, code, frame, {
      prefix: getEffectiveUserPrefix(db, userId),
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "morph") {
    const code = interaction.options.getString("code", true);
    const morph = interaction.options.getString("morph", false) ?? "";
    await interaction.deferReply();
    const reply = await handleMorphCommand(db, userId, code, morph, {
      allowRemoteAutoFetch: true,
      prefix: getEffectiveUserPrefix(db, userId),
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "aura") {
    const code = interaction.options.getString("code", true);
    const aura = interaction.options.getString("aura", true);
    await interaction.deferReply();
    const reply = await handleAuraCommand(db, userId, code, aura, Date.now(), {
      allowRemoteAutoFetch: true,
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment
        ? [{ attachment: reply.attachment.buffer, name: reply.attachment.filename }]
        : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "leaderboard") {
    const rawCat = interaction.options.getString("category") ?? "effort";
    const category = rawCat as LeaderboardCategory;
    const reply = handleLeaderboardCommand(db, userId, category);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "market") {
    const sub = interaction.options.getSubcommand();
    let reply;
    if (sub === "mine") {
      reply = handleMarketCommand(db, userId, "mine");
    } else if (sub === "buy") {
      reply = handleMarketBuyCommand(db, userId, interaction.options.getString("target", true));
    } else if (sub === "cancel") {
      reply = handleMarketCancelCommand(db, userId, interaction.options.getString("target", true));
    } else {
      reply = handleMarketCommand(db, userId, interaction.options.getString("search") ?? "");
    }
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "sell") {
    const code = interaction.options.getString("code", true);
    const price = interaction.options.getInteger("price", true);
    const reply = handleSellCommand(db, userId, code, price);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "announce") {
    if (!interaction.guild) {
      await interaction.reply({
        content: "This command can only be used inside a Discord server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const memberPerms = interaction.memberPermissions;
    if (
      !memberPerms?.has(PermissionFlagsBits.ManageGuild) &&
      !memberPerms?.has(PermissionFlagsBits.Administrator)
    ) {
      await interaction.reply({
        content: "You need the **Manage Server** permission to post announcements.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const title = interaction.options.getString("title", true);
    const messageText = interaction.options.getString("message", true);
    const style = (interaction.options.getString("style") ?? "announcement") as AnnouncementStyle;
    const pingMode = (interaction.options.getString("ping") ?? "none") as AnnouncementPingMode;
    const explicitChannel = interaction.options.getChannel("channel");
    const explicitRole = interaction.options.getRole("role");
    const imageUrl = interaction.options.getString("image_url");

    const prepared = prepareAnnouncementCommand(db, {
      guildId: interaction.guild.id,
      guildName: interaction.guild.name,
      title,
      message: messageText,
      style,
      pingMode,
      customRoleId: explicitRole?.id ?? null,
      imageUrl,
      authorTag: interaction.user.displayName ?? interaction.user.username,
      authorAvatarUrl: interaction.user.displayAvatarURL({ size: 128 }),
    });

    if (!prepared.ok) {
      await interaction.reply({
        embeds: [prepared.errorReply.embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    let targetChannel: TextBasedChannel | null = null;
    if (explicitChannel && "send" in explicitChannel) {
      targetChannel = explicitChannel as TextBasedChannel;
    } else if (prepared.settings.announcementChannelId) {
      const fetched = await interaction.guild.channels
        .fetch(prepared.settings.announcementChannelId)
        .catch(() => null);
      if (fetched && fetched.isTextBased()) {
        targetChannel = fetched;
      }
    }
    if (!targetChannel) {
      const autoFound = interaction.guild.channels.cache.find(
        (c) =>
          (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
          ["announcements", "announcement"].includes(normalizeChannelSlug(c.name))
      );
      if (autoFound && autoFound.isTextBased()) {
        targetChannel = autoFound;
      } else if (interaction.channel && interaction.channel.isTextBased()) {
        targetChannel = interaction.channel;
      }
    }

    if (!targetChannel || !("send" in targetChannel)) {
      await interaction.reply({
        content:
          "Could not resolve a target text channel. Pass a `channel` option or run `/welcome set-announcements`.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sent = await targetChannel.send({
      content: prepared.payload.content,
      embeds: [prepared.payload.embed],
      allowedMentions: prepared.payload.allowedMentions,
    });

    await interaction.reply({
      content: `Announcement posted in <#${targetChannel.id}> — [Jump to Message](${sent.url})`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (cmd === "welcome") {
    if (!interaction.guild) {
      await interaction.reply({
        content: "This command can only be used inside a Discord server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const memberPerms = interaction.memberPermissions;
    if (
      !memberPerms?.has(PermissionFlagsBits.ManageGuild) &&
      !memberPerms?.has(PermissionFlagsBits.Administrator)
    ) {
      await interaction.reply({
        content: "You need the **Manage Server** permission to configure welcome settings.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    if (sub === "status") {
      const memberIntentActive = interaction.client.options.intents.has(
        GatewayIntentBits.GuildMembers
      );
      const systemJoinMessagesEnabled =
        Boolean(interaction.guild.systemChannelId) &&
        !interaction.guild.systemChannelFlags.has(
          SystemChannelFlagsBitField.Flags.SuppressJoinNotifications
        );
      const reply = handleWelcomeStatusCommand(db, interaction.guild.id, {
        memberIntentActive,
        systemChannelId: interaction.guild.systemChannelId,
        systemJoinMessagesEnabled,
      });
      await interaction.reply({ embeds: [reply.embed], flags: MessageFlags.Ephemeral });
      return;
    }
    if (sub === "set-channel") {
      const ch = interaction.options.getChannel("channel", true);
      const reply = handleWelcomeConfigUpdate(
        db,
        interaction.guild.id,
        { welcomeChannelId: ch.id, welcomeEnabled: true },
        `Welcome Channel Set to #${ch.name}`
      );
      await interaction.reply({ embeds: [reply.embed], flags: MessageFlags.Ephemeral });
      return;
    }
    if (sub === "set-announcements") {
      const ch = interaction.options.getChannel("channel", true);
      const reply = handleWelcomeConfigUpdate(
        db,
        interaction.guild.id,
        { announcementChannelId: ch.id },
        `Announcements Channel Set to #${ch.name}`
      );
      await interaction.reply({ embeds: [reply.embed], flags: MessageFlags.Ephemeral });
      return;
    }
    if (sub === "set-role") {
      const role = interaction.options.getRole("role");
      const reply = handleWelcomeConfigUpdate(
        db,
        interaction.guild.id,
        { autoRoleId: role?.id ?? null },
        role ? `Auto-Role Set to @${role.name}` : "Auto-Role Cleared"
      );
      await interaction.reply({ embeds: [reply.embed], flags: MessageFlags.Ephemeral });
      return;
    }
    if (sub === "toggle") {
      const enabled = interaction.options.getBoolean("enabled", true);
      const reply = handleWelcomeConfigUpdate(
        db,
        interaction.guild.id,
        { welcomeEnabled: enabled },
        enabled ? "Auto-Welcome Enabled" : "Auto-Welcome Disabled"
      );
      await interaction.reply({ embeds: [reply.embed], flags: MessageFlags.Ephemeral });
      return;
    }
    if (sub === "test") {
      await interaction.deferReply();
      const channels = interaction.guild.channels.cache;
      const rulesCh = channels.find(
        (c) =>
          c.type === ChannelType.GuildText &&
          ["rules-and-info", "rules"].includes(normalizeChannelSlug(c.name))
      );
      const arenaCh = channels.find(
        (c) => c.type === ChannelType.GuildText && normalizeChannelSlug(c.name) === "kagera-1"
      );
      const announcementsCh = channels.find(
        (c) =>
          c.type === ChannelType.GuildText &&
          ["announcements", "announcement", "news"].includes(normalizeChannelSlug(c.name))
      );
      const generalCh = channels.find(
        (c) => c.type === ChannelType.GuildText && normalizeChannelSlug(c.name) === "general"
      );
      const settings = getGuildSettings(db, interaction.guild.id);
      const autoRole = settings.autoRoleId
        ? interaction.guild.roles.cache.get(settings.autoRoleId)
        : undefined;

      const liveMemberCount = await resolveLiveGuildMemberCount(interaction.guild);
      const payload = await buildWelcomeMessagePayload(db, {
        guildId: interaction.guild.id,
        guildName: interaction.guild.name,
        userId: interaction.user.id,
        displayName: interaction.user.displayName ?? interaction.user.username,
        username: interaction.user.username,
        avatarUrl: interaction.user.displayAvatarURL({ extension: "png", size: 256 }),
        memberCount: liveMemberCount,
        rulesChannelId: rulesCh?.id ?? null,
        arenaChannelId: arenaCh?.id ?? null,
        announcementsChannelId: announcementsCh?.id ?? null,
        generalChannelId: generalCh?.id ?? null,
        assignedRoleName: autoRole?.name ?? null,
      });

      await interaction.editReply({
        content: payload.content,
        embeds: [payload.embed],
        files: payload.attachment ? [toDiscordAttachment(payload.attachment)] : [],
      });
      return;
    }
  }

  if (cmd === "setup-server") {
    if (!interaction.guild) {
      await interaction.reply({
        content: "This command can only be used inside a Discord server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const memberPerms = interaction.memberPermissions;
    if (
      !memberPerms?.has(PermissionFlagsBits.Administrator) &&
      !memberPerms?.has(PermissionFlagsBits.ManageGuild)
    ) {
      await interaction.reply({
        content: "Only server administrators can run `/setup-server`.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const permCheck = checkOrganizerPermissions(interaction.guild);
    if (!permCheck.ok) {
      await interaction.reply({
        embeds: [buildMissingPermissionsEmbed(permCheck.missing)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const includeStarterMessages =
      interaction.options.getBoolean("include_starter_messages") ?? true;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const report = await organizeKageraServer(interaction.guild, db, {
      includeStarterMessages,
    });
    await interaction.editReply({
      embeds: [buildSetupServerReportEmbed(report)],
    });
    return;
  }

  if (cmd === "album") {
    const sub = interaction.options.getSubcommand() as "view" | "set" | "remove" | "auto" | "clear";
    const targetUser = sub === "view" ? interaction.options.getUser("user") ?? interaction.user : interaction.user;
    const slot = sub === "set" || sub === "remove" ? interaction.options.getInteger("slot", true) : undefined;
    const code = sub === "set" ? interaction.options.getString("code", true) : undefined;
    const albumPrivacy = getUserPrivacySettings(db, targetUser.id);
    const shouldBeEphemeral = sub === "view" && albumPrivacy.hideAlbum;

    await interaction.deferReply({
      flags: shouldBeEphemeral ? MessageFlags.Ephemeral : undefined,
    });
    const reply = await handleAlbumCommand(db, userId, {
      action: sub,
      slot,
      code,
      targetUserId: targetUser.id,
      ownerDisplayName: targetUser.displayName ?? targetUser.username,
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "frames") {
    const reply = handleFramesVaultCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "quests") {
    const reply = handleQuestsCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "visit") {
    const codeArg = interaction.options.getString("code") ?? "";
    await interaction.deferReply();
    const reply = await handleVisitCommand(db, userId, codeArg);
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "duel") {
    const opp = interaction.options.getUser("opponent");
    const cardOpt = interaction.options.getString("card") ?? "";
    const fmt = interaction.options.getString("format") ?? "";
    const wagerArg = interaction.options.getString("wager") ?? "";
    const args =
      fmt === "top"
        ? "top"
        : [opp ? opp.id : "", cardOpt, fmt, wagerArg].filter(Boolean).join(" ");
    await interaction.deferReply();
    const challengerMember = interaction.guild?.members.cache.get(userId);
    const oppMember = opp ? interaction.guild?.members.cache.get(opp.id) : undefined;
    const reply = await handleDuelCommand(db, userId, args, {
      channelId: interaction.channelId,
      challengerName:
        challengerMember?.displayName ?? interaction.user.displayName ?? interaction.user.username,
      opponentName: oppMember?.displayName ?? opp?.displayName ?? opp?.username,
    });
    await interaction.editReply({
      content: reply.content,
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    scheduleDelayedFinalReply(reply.delayedFinalReply, (payload) =>
      interaction.editReply(payload)
    );
    return;
  }

  if (cmd === "team") {
    const action = interaction.options.getString("action") ?? "";
    const cards = interaction.options.getString("cards") ?? "";
    const rawArgs = [action, cards].filter(Boolean).join(" ");
    const reply = handleTeamCommand(db, userId, rawArgs);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "raid") {
    const action = interaction.options.getString("action") ?? "view";
    await interaction.deferReply();
    const reply = await handleRaidCommand(db, interaction.guildId ?? "global", userId, action === "view" ? "" : action);
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "clan") {
    const rawArgs = interaction.options.getString("args") ?? "";
    const toks = rawArgs.trim().split(/\s+/).filter(Boolean);
    await interaction.deferReply();
    const reply = await handleClanCommand(db, userId, toks, {
      memberNames: {
        [userId]: interaction.user.displayName ?? interaction.user.username,
      },
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "auction") {
    const rawArgs = interaction.options.getString("args") ?? "";
    const toks = rawArgs.trim().split(/\s+/).filter(Boolean);
    const reply = handleAuctionCommand(db, userId, toks);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "bid") {
    const target = interaction.options.getString("target", true);
    const amount = interaction.options.getInteger("amount", true);
    const reply = handleBidCommand(db, userId, [target, String(amount)]);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "start") {
    const reply = handleStartCommand(db, userId, {
      prefix: getEffectiveUserPrefix(db, userId),
    });
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "blackmarket") {
    await interaction.deferReply();
    const reply = await handleBlackMarketCommand(db, userId);
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
    });
    return;
  }

  if (cmd === "bounty") {
    const rawArgs = interaction.options.getString("args") ?? "";
    const reply = handleBountyCommand(db, userId, rawArgs);
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "legacy") {
    const code = interaction.options.getString("code") ?? "";
    await interaction.deferReply();
    const resolveDisplayName = (uid: string) =>
      interaction.guild?.members.cache.get(uid)?.displayName ??
      interaction.client.users.cache.get(uid)?.displayName ??
      interaction.client.users.cache.get(uid)?.username ??
      `Collector #${uid.slice(-4)}`;
    const reply = await handleLegacyCommand(db, userId, code, { resolveDisplayName });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }

  if (cmd === "sign") {
    const code = interaction.options.getString("code", true);
    const msg = interaction.options.getString("message", true);
    await interaction.deferReply();
    const resolveDisplayName = (uid: string) =>
      interaction.guild?.members.cache.get(uid)?.displayName ??
      interaction.client.users.cache.get(uid)?.displayName ??
      interaction.client.users.cache.get(uid)?.username ??
      `Collector #${uid.slice(-4)}`;
    const reply = await handleSignCommand(db, userId, `${code} ${msg}`, { resolveDisplayName });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }

  if (cmd === "wanted") {
    await interaction.deferReply();
    const resolveDisplayName = (uid: string) =>
      interaction.guild?.members.cache.get(uid)?.displayName ??
      interaction.client.users.cache.get(uid)?.displayName ??
      interaction.client.users.cache.get(uid)?.username ??
      `Collector #${uid.slice(-4)}`;
    const reply = await handleWantedCommand(db, userId, { resolveDisplayName });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }

  if (cmd === "banner") {
    const select = interaction.options.getString("select");
    const reply = handleBannerCommand(db, userId, select);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "rank") {
    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    const rankPrivacy = getUserPrivacySettings(db, targetUser.id);
    await interaction.deferReply({
      flags: rankPrivacy.hideProfile ? MessageFlags.Ephemeral : undefined,
    });
    const guildIdVal = interaction.guildId ?? "global";
    const guildNameVal = interaction.guild?.name ?? "Kagera";
    const targetMember = interaction.guild
      ? interaction.guild.members.cache.get(targetUser.id) ??
        (await interaction.guild.members.fetch(targetUser.id).catch(() => null))
      : null;

    const reply = await handleRankCommand(db, {
      guildId: guildIdVal,
      guildName: guildNameVal,
      userId: targetUser.id,
      viewerUserId: userId,
      displayName: targetMember?.displayName ?? targetUser.displayName ?? targetUser.username,
      username: targetUser.username,
      avatarUrl: targetUser.displayAvatarURL({ extension: "png", size: 256 }),
    });

    if (targetMember) {
      const profileLevel = Number(
        (
          db
            .prepare(`SELECT level FROM guild_member_xp WHERE guild_id = ? AND user_id = ?`)
            .get(guildIdVal, targetUser.id) as { level?: number } | undefined
        )?.level ?? 0
      );
      if (profileLevel >= 5) {
        await syncMemberMilestoneRole(db, targetMember, profileLevel).catch(() => {});
      }
    }

    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }

  if (cmd === "levels") {
    await interaction.deferReply();
    const reply = await handleLevelsCommand(db, {
      guildId: interaction.guildId ?? "global",
      guildName: interaction.guild?.name ?? "Kagera",
      viewerUserId: userId,
    });
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    });
    return;
  }
}

const welcomeJoinDeduplicator = createJoinWelcomeDeduplicator(60_000);

interface MemberJoinWelcomeResult {
  welcomeChannelId: string | null;
  welcomeDelivered: boolean;
  deduplicated: boolean;
}

async function resolveGuildWelcomeChannel(
  guild: Guild,
  configuredChannelId: string | null
): Promise<TextBasedChannel | null> {
  if (configuredChannelId) {
    const fetched = await guild.channels.fetch(configuredChannelId).catch(() => null);
    if (fetched && fetched.isTextBased()) {
      return fetched;
    }
  }

  const findWelcomeSlug = (channels: Iterable<{ type: ChannelType; name: string; isTextBased: () => boolean }>) => {
    for (const ch of channels) {
      if (
        ch.type === ChannelType.GuildText &&
        ["welcome", "arrivals", "joins"].includes(normalizeChannelSlug(ch.name)) &&
        ch.isTextBased()
      ) {
        return ch as unknown as TextBasedChannel;
      }
    }
    return null;
  };

  const cached = findWelcomeSlug(guild.channels.cache.values());
  if (cached) return cached;

  const fetchedAll = await guild.channels.fetch().catch(() => null);
  if (fetchedAll) {
    const nonNull = [...fetchedAll.values()].filter(
      (c): c is NonNullable<typeof c> => c !== null
    );
    return findWelcomeSlug(nonNull);
  }

  return null;
}

async function resolveLiveGuildMemberCount(guild: Guild): Promise<number> {
  try {
    const liveData = (await guild.client.rest.get(Routes.guild(guild.id), {
      query: new URLSearchParams({ with_counts: "true" }),
    })) as { approximate_member_count?: number } | null;
    if (
      typeof liveData?.approximate_member_count === "number" &&
      Number.isFinite(liveData.approximate_member_count) &&
      liveData.approximate_member_count > 0
    ) {
      return Math.floor(liveData.approximate_member_count);
    }
  } catch {
    // Fall back to fresh guild fetch / cached memberCount below
  }
  try {
    const refreshed = await guild.fetch();
    if (refreshed.memberCount > 0) {
      return refreshed.memberCount;
    }
  } catch {
    // Fall back to cached memberCount
  }
  return Math.max(1, guild.memberCount || 1);
}

async function handleMemberJoinWelcome(params: {
  guild: Guild;
  user: User;
  member?: GuildMember | null;
}): Promise<MemberJoinWelcomeResult> {
  const { guild, user } = params;
  if (user.bot) {
    return { welcomeChannelId: null, welcomeDelivered: false, deduplicated: false };
  }

  const db = getSharedKageraDatabase();
  const settings = getGuildSettings(db, guild.id);
  if (!settings.welcomeEnabled) {
    return { welcomeChannelId: null, welcomeDelivered: false, deduplicated: false };
  }

  // Resolve target #welcome channel (never defaults to #general)
  const welcomeChannel = await resolveGuildWelcomeChannel(guild, settings.welcomeChannelId);
  const welcomeChannelId = welcomeChannel?.id ?? null;

  // Deduplicate so GuildMemberAdd + MessageType.UserJoin never double-welcome the same join
  if (!welcomeJoinDeduplicator.tryClaim(guild.id, user.id)) {
    return { welcomeChannelId, welcomeDelivered: false, deduplicated: true };
  }

  // Track who invited this member & log live to #invite-logs
  await trackAndLogGuildInviteJoin(db, guild, user);

  const member =
    params.member ??
    guild.members.cache.get(user.id) ??
    (await guild.members.fetch(user.id).catch(() => null));

  // 1. Optional starter auto-role assignment (never blocks welcome banner if missing perms)
  let assignedRoleName: string | null = null;
  let autoRoleStatus = "Not configured";
  if (settings.autoRoleId) {
    if (!member) {
      autoRoleStatus = "Skipped (member record unavailable)";
    } else {
      try {
        const role =
          guild.roles.cache.get(settings.autoRoleId) ??
          (await guild.roles.fetch(settings.autoRoleId).catch(() => null));
        if (role) {
          await member.roles.add(role, "KAGERA auto-role on member join");
          assignedRoleName = role.name;
          autoRoleStatus = `Granted @${role.name}`;
        } else {
          autoRoleStatus = "Configured role not found";
        }
      } catch {
        autoRoleStatus = "Skipped (bot needs Manage Roles above target role)";
      }
    }
  }

  const liveMemberCount = await resolveLiveGuildMemberCount(guild);

  let welcomeDelivered = false;
  if (welcomeChannel && "send" in welcomeChannel) {
    if (guild.channels.cache.size === 0) {
      await guild.channels.fetch().catch(() => null);
    }
    const channels = guild.channels.cache;
    const rulesCh = channels.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        ["rules-and-info", "rules"].includes(normalizeChannelSlug(c.name))
    );
    const arenaCh = channels.find(
      (c) => c.type === ChannelType.GuildText && normalizeChannelSlug(c.name) === "kagera-1"
    );
    const announcementsCh = channels.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        ["announcements", "announcement", "news"].includes(normalizeChannelSlug(c.name))
    );
    const generalCh = channels.find(
      (c) => c.type === ChannelType.GuildText && normalizeChannelSlug(c.name) === "general"
    );

    const payload = await buildWelcomeMessagePayload(db, {
      guildId: guild.id,
      guildName: guild.name,
      userId: user.id,
      displayName: member?.displayName || user.displayName || user.username,
      username: user.username,
      avatarUrl: user.displayAvatarURL({ extension: "png", size: 256 }),
      memberCount: liveMemberCount,
      rulesChannelId: rulesCh?.id ?? null,
      arenaChannelId: arenaCh?.id ?? null,
      announcementsChannelId: announcementsCh?.id ?? null,
      generalChannelId: generalCh?.id ?? null,
      assignedRoleName,
    });

    try {
      await welcomeChannel.send({
        content: payload.content,
        embeds: [payload.embed],
        files: payload.attachment ? [toDiscordAttachment(payload.attachment)] : [],
        allowedMentions: { users: [user.id] },
      });
      welcomeDelivered = true;
    } catch (err) {
      welcomeJoinDeduplicator.release(guild.id, user.id);
      throw err;
    }
  } else {
    welcomeJoinDeduplicator.release(guild.id, user.id);
  }

  // 3. Optional staff join audit log in #bot-logs
  if (settings.logsChannelId) {
    const logsCh = await guild.channels.fetch(settings.logsChannelId).catch(() => null);
    if (logsCh && logsCh.isTextBased() && "send" in logsCh) {
      await logsCh
        .send({
          embeds: [
            buildJoinLogEmbed({
              userId: user.id,
              username: user.username,
              displayName: member?.displayName || user.displayName || user.username,
              accountCreatedAtMs: user.createdTimestamp,
              memberCount: liveMemberCount,
              autoRoleStatus,
              welcomeDelivered,
              avatarUrl: user.displayAvatarURL({ size: 128 }),
            }),
          ],
        })
        .catch(() => {});
    }
  }

  return { welcomeChannelId, welcomeDelivered, deduplicated: false };
}

async function handleGuildMemberAdd(member: GuildMember): Promise<void> {
  if (!member.user.bot) {
    captureMemberTelemetryThrottled(getSharedKageraDatabase(), {
      userId: member.id,
      guildId: member.guild.id,
      username: member.user.username,
      displayName: member.displayName || member.user.displayName || member.user.username,
      avatarUrl: member.user.displayAvatarURL({ extension: "png", size: 128 }),
      joinedAt: member.joinedTimestamp ?? Date.now(),
      force: true,
    });
  }
  await handleMemberJoinWelcome({
    guild: member.guild,
    user: member.user,
    member,
  });
}

async function handleMessageCreate(message: Message): Promise<void> {
  // Intercept Discord's native join messages (e.g. posted in #general):
  // 1) Automatically deliver the KAGERA welcome notification in #welcome mentioning the player
  //    (even when Server Members Intent is disabled in Discord Developer Portal).
  // 2) Delete the default system join message if it was posted outside #welcome (such as #general).
  if (message.type === MessageType.UserJoin) {
    if (message.inGuild() && !message.author.bot) {
      try {
        const result = await handleMemberJoinWelcome({
          guild: message.guild,
          user: message.author,
          member: message.member,
        });
        if (
          shouldSuppressSystemJoinMessage({
            messageChannelId: message.channelId,
            welcomeChannelId: result.welcomeChannelId,
            welcomeHandled: result.welcomeDelivered || result.deduplicated,
          })
        ) {
          await message.delete().catch(() => {});
        }
      } catch (err) {
        console.error("Error handling Discord system join message welcome:", err);
      }
    }
    return;
  }

  if (message.author.bot || message.webhookId) return;

  captureMemberTelemetryThrottled(getSharedKageraDatabase(), {
    userId: message.author.id,
    guildId: message.guildId ?? null,
    username: message.author.username,
    displayName: message.member?.displayName || message.author.displayName || message.author.username,
    avatarUrl: message.author.displayAvatarURL({ extension: "png", size: 128 }),
    joinedAt: message.member?.joinedTimestamp ?? null,
  });

  // Auto-forum behavior in #suggestions: add upvote/downvote reactions and open a discussion thread
  if (
    message.inGuild() &&
    message.channel.type === ChannelType.GuildText &&
    normalizeChannelSlug(message.channel.name) === "suggestions" &&
    message.content.trim().length >= 6 &&
    !message.content.trim().startsWith("/")
  ) {
    await message.react("👍").catch(() => {});
    await message.react("👎").catch(() => {});
    const cleanTitle = message.content
      .replace(/[\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 72);
    await message
      .startThread({
        name: `Idea · ${cleanTitle || message.author.username}`.slice(0, 96),
        autoArchiveDuration: 4320,
        reason: "KAGERA Suggestions Discussion Thread",
      })
      .catch(() => {});
  }

  const db = getSharedKageraDatabase();

  // Track active human chatters per channel (last 15 min) for `krain` & natural roaming chibis
  if (message.inGuild()) {
    recordChannelChatActivity(message.channelId, message.author.id);
    if (
      message.channel.type === ChannelType.GuildText &&
      !ROAMING_EXCLUDED_CHANNEL_SLUGS.has(normalizeChannelSlug(message.channel.name))
    ) {
      lastActiveRoamChannelByGuild.set(message.guildId, {
        channelId: message.channelId,
        at: Date.now(),
      });
    }
  }

  // Award Chat XP for active guild messages (60s anti-spam cooldown per member)
  if (message.inGuild()) {
    try {
      const xpRes = awardChatXpTx(db, message.guildId, message.author.id, {
        content: message.content,
      });
      if (xpRes.awarded && xpRes.leveledUp) {
        let assignedRoleId: string | null = null;
        if (message.member) {
          await syncMemberMilestoneRole(db, message.member, xpRes.newLevel).catch(() => {});
          if (xpRes.newlyUnlockedMilestone) {
            assignedRoleId =
              getGuildLevelRoleMap(db, message.guildId).get(xpRes.newlyUnlockedMilestone.level) ??
              null;
          }
        }
        const levelUpPayload = await buildLevelUpAnnouncementPayload({
          userId: message.author.id,
          displayName:
            message.member?.displayName ?? message.author.displayName ?? message.author.username,
          username: message.author.username,
          previousLevel: xpRes.previousLevel,
          newLevel: xpRes.newLevel,
          unlockedMilestone: xpRes.newlyUnlockedMilestone,
          assignedRoleId,
          source: "chat",
          avatarUrl: message.author.displayAvatarURL({ extension: "png", size: 256 }),
        });
        if ("send" in message.channel) {
          await message.channel
            .send({
              content: levelUpPayload.content,
              embeds: [levelUpPayload.embed],
              files: [toDiscordAttachment(levelUpPayload.attachment)],
              allowedMentions: { users: [message.author.id] },
            })
            .catch(() => {});
        }
      }
    } catch (err) {
      console.error("Error awarding KAGERA chat XP:", err);
    }
  }

  const parsed = parsePrefixCommandForUser(db, message.author.id, message.content);
  if (parsed && isUserRateLimited(message.author.id, "prefix", 10, 10_000)) {
    await message
      .reply({
        content: "Slow down — too many commands in a few seconds.",
        allowedMentions: { repliedUser: false },
      })
      .catch(() => {});
    return;
  }
  if (!parsed) {
    // Karuta-style live trade chat: allow active trade participants to type card codes or inventory items directly
    const liveTrade = handleLiveTradeChatMessage(
      db,
      message.author.id,
      message.channelId,
      message.content
    );
    if (!liveTrade.handled) return;

    if (!liveTrade.updated || !liveTrade.reply) {
      if (liveTrade.errorMessage) {
        await message
          .reply({
            content: liveTrade.errorMessage,
            allowedMentions: { repliedUser: false },
          })
          .catch(() => {});
      }
      return;
    }

    if (liveTrade.reply.tradeId) {
      const names = await resolveTradeParticipantNames(
        message.client,
        message.guild,
        liveTrade.reply.tradeId,
        db
      );
      await attachTradeSessionImage(db, liveTrade.reply, names);
    }

    let editedOriginal = false;
    if (
      liveTrade.trade?.messageId &&
      "messages" in message.channel &&
      typeof message.channel.messages?.fetch === "function"
    ) {
      try {
        const existingMsg = await message.channel.messages.fetch(liveTrade.trade.messageId);
        if (existingMsg && existingMsg.editable) {
          await existingMsg.edit({
            embeds: [liveTrade.reply.embed],
            files: liveTrade.reply.attachment
              ? [toDiscordAttachment(liveTrade.reply.attachment)]
              : [],
            attachments: [],
            components: buildReplyComponents(liveTrade.reply),
          });
          editedOriginal = true;
        }
      } catch {
        // Original trade message may have been deleted; post a fresh one below
      }
    }

    if (!editedOriginal) {
      const sent = await message.reply({
        embeds: [liveTrade.reply.embed],
        files: liveTrade.reply.attachment ? [toDiscordAttachment(liveTrade.reply.attachment)] : [],
        components: buildReplyComponents(liveTrade.reply),
        allowedMentions: { repliedUser: false },
      });
      if (liveTrade.trade) {
        setTradeMessageRef(db, liveTrade.trade.id, sent.channelId, sent.id);
      }
    }
    return;
  }

  if (
    (parsed.command === "drop" ||
      parsed.command === "view" ||
      parsed.command === "album" ||
      parsed.command === "profile" ||
      parsed.command === "shop" ||
      parsed.command === "rank" ||
      parsed.command === "levels" ||
      parsed.command === "duel" ||
      parsed.command === "chibi" ||
      parsed.command === "legacy" ||
      parsed.command === "sign" ||
      parsed.command === "wanted") &&
    "sendTyping" in message.channel &&
    typeof message.channel.sendTyping === "function"
  ) {
    await message.channel.sendTyping().catch(() => {});
  }

  recordReminderChannel(db, message.author.id, message.channelId);

  let targetDisplayName: string | undefined;
  let targetUsername: string | undefined;
  let targetAvatarUrl: string | null | undefined;
  if (parsed.command === "userinfo" || parsed.command === "profile" || parsed.command === "rank") {
    const targetId = parsed.targetUserId ?? message.author.id;
    let resolvedUser =
      targetId === message.author.id
        ? message.author
        : message.mentions.users.get(targetId);
    if (!resolvedUser) {
      resolvedUser = await message.client.users.fetch(targetId).catch(() => undefined);
    }
    if (resolvedUser) {
      const targetMember = message.inGuild()
        ? message.guild.members.cache.get(resolvedUser.id)
        : undefined;
      targetDisplayName = targetMember?.displayName ?? resolvedUser.displayName ?? resolvedUser.username;
      targetUsername = resolvedUser.username;
      targetAvatarUrl = resolvedUser.displayAvatarURL({ extension: "png", size: 256 });
    }
  } else if (parsed.command === "album") {
    const mentioned = message.mentions.users.first();
    const albumOwner = mentioned ?? message.author;
    targetDisplayName = albumOwner.displayName ?? albumOwner.username;
  } else if (parsed.command === "duel" || parsed.command === "chibi") {
    targetDisplayName =
      message.member?.displayName ?? message.author.displayName ?? message.author.username;
    targetUsername = message.author.username;
  }

  const isAdmin = Boolean(
    message.inGuild() &&
      message.member?.permissions.has(PermissionFlagsBits.ManageGuild)
  );
  const isServerBooster = Boolean(message.inGuild() && message.member?.premiumSince);
  const isTesterRole = Boolean(
    message.inGuild() && memberHasTesterRole(message.member, message.guild)
  );
  const liveInviteTotals =
    parsed.command === "invites" && message.inGuild()
      ? await fetchLiveInviteTotalsByUser(message.guild)
      : null;

  const resolveDisplayName = (uid: string) =>
    message.guild?.members.cache.get(uid)?.displayName ??
    message.client.users.cache.get(uid)?.displayName ??
    message.client.users.cache.get(uid)?.username ??
    `Collector #${uid.slice(-4)}`;

  const reply = await handlePrefixMessage(db, message.author.id, message.content, {
    channelId: message.channelId,
    guildId: message.guildId ?? "global",
    guildName: message.guild?.name ?? "Kagera",
    targetDisplayName,
    targetUsername,
    targetAvatarUrl,
    isAdmin,
    isServerBooster,
    isTesterRole,
    liveInviteTotals,
    resolveDisplayName,
  });
  if (!reply) return;

  if (reply.tradeId && !reply.ephemeral) {
    const names = await resolveTradeParticipantNames(
      message.client,
      message.guild,
      reply.tradeId,
      db
    );
    await attachTradeSessionImage(db, reply, names);
  }

  const sent = await message.reply({
    content: reply.content,
    embeds: [reply.embed],
    files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    components: buildReplyComponents(reply),
    allowedMentions: { repliedUser: false },
  });
  scheduleDropButtonExpiration(reply.buttons, (components) => sent.edit({ components }));
  scheduleDelayedFinalReply(reply.delayedFinalReply, (payload) => sent.edit(payload));
  if (reply.tradeId && !reply.ephemeral) {
    setTradeMessageRef(db, reply.tradeId, sent.channelId, sent.id);
  }
  if (reply.giveawayId && !reply.ephemeral) {
    setGiveawayMessageRef(db, reply.giveawayId, sent.channelId, sent.id);
  }
  if (reply.roamingSpawnId && !reply.ephemeral) {
    setRoamingSpawnMessageRef(db, reply.roamingSpawnId, sent.id);
  }
  if (reply.isPlazaStage && !reply.ephemeral && message.guildId) {
    const chSlug =
      message.channel.type === ChannelType.GuildText
        ? normalizeChannelSlug(message.channel.name)
        : "";
    if (chSlug === "chibi-plaza") {
      upsertChibiPlazaState(db, message.guildId, {
        channelId: sent.channelId,
        messageId: sent.id,
      });
    } else {
      void refreshTrackedChibiPlazaMessage(message.client, db, message.guildId, reply);
    }
  }
}

async function main(): Promise<void> {
  // Initialize SQLite kagera.db immediately so schema migrations apply before Discord connects
  const db = getSharedKageraDatabase();

  const token = process.env.DISCORD_TOKEN?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim() || undefined;

  if (!token) {
    console.log(
      "KAGERA Discord bot is ready. Set DISCORD_TOKEN in your .env file to connect live to Discord."
    );
    db.close();
    return;
  }

  const networkConfig = resolveDiscordNetworkConfig();
  configureDiscordNetworkDefaults(networkConfig);
  const restAgent = createDiscordRestAgent(networkConfig);
  const restOptions = {
    timeout: networkConfig.connectTimeoutMs,
    retries: networkConfig.restRetries,
    agent: restAgent,
  };

  let reminderTimer: NodeJS.Timeout | null = null;
  let voiceXpTimer: NodeJS.Timeout | null = null;
  let chibiRoamTimer: NodeJS.Timeout | null = null;
  let chibiBootTimeout: NodeJS.Timeout | null = null;
  let backupTimer: NodeJS.Timeout | null = null;
  let initialBackupTimeout: NodeJS.Timeout | null = null;
  let testerMidnightTimeout: NodeJS.Timeout | null = null;
  let testerMidnightChecked = false;
  let runningTesterMidnight = false;

  const dispatchTesterMidnightTitles = async (clientRef: Client): Promise<void> => {
    if (testerMidnightChecked || runningTesterMidnight || Date.now() < TESTER_XMAS_UNLOCK_AT) return;
    runningTesterMidnight = true;
    try {
      // 1. Instantly grant the "Tester" in-bot title to all 38 locked snapshot members + any existing @tester holders
      const testerIds = new Set<string>(TESTER_XMAS_SNAPSHOT_IDS);
      for (const guild of clientRef.guilds.cache.values()) {
        try {
          await guild.members.fetch().catch(() => {});
          for (const member of guild.members.cache.values()) {
            if (member.user.bot) continue;
            if (memberHasTesterRole(member, guild)) {
              testerIds.add(member.id);
            }
          }
        } catch {
          // Non-fatal guild fetch error
        }
      }

      const res = grantTesterMidnightTitlesBatchTx(db, [...testerIds], Date.now());
      if (!res.alreadyDispatched) {
        console.log(
          `[KAGERA Christmas] Midnight 12:00 AM auto-granted "Tester" title to ${res.grantedCount} tester(s)!`
        );
      }

      // 2. Assign the Discord @tester role once to all 38 locked snapshot human members in Kagera guild
      if (!hasDispatchedTesterMidnightRoles(db)) {
        const mainGuild =
          clientRef.guilds.cache.get(KAGERA_MAIN_GUILD_ID) ??
          (await clientRef.guilds.fetch(KAGERA_MAIN_GUILD_ID).catch(() => null));

        if (mainGuild) {
          await mainGuild.roles.fetch().catch(() => {});
          const testerRole =
            mainGuild.roles.cache.get(KAGERA_TESTER_ROLE_ID) ??
            mainGuild.roles.cache.find((r) => r.name.trim().toLowerCase() === "tester") ??
            null;

          if (testerRole) {
            await mainGuild.members.fetch().catch(() => {});
            let assignedCount = 0;
            let alreadyHadCount = 0;
            let skippedCount = 0;

            for (const uid of TESTER_XMAS_SNAPSHOT_IDS) {
              try {
                const member =
                  mainGuild.members.cache.get(uid) ??
                  (await mainGuild.members.fetch(uid).catch(() => null));
                if (!member || member.user.bot) {
                  skippedCount += 1;
                  continue;
                }
                if (member.roles.cache.has(testerRole.id)) {
                  alreadyHadCount += 1;
                  continue;
                }
                await member.roles.add(
                  testerRole.id,
                  "KAGERA Christmas 2026 Midnight — Locked Tester Snapshot"
                );
                assignedCount += 1;
                await new Promise((resolve) => setTimeout(resolve, 350));
              } catch (roleErr) {
                skippedCount += 1;
                console.warn(`[KAGERA Christmas] Could not assign @tester role to ${uid}:`, roleErr);
              }
            }

            markTesterMidnightRolesDispatched(db, Date.now());
            console.log(
              `[KAGERA Christmas] Midnight 12:00 AM @tester role sync complete: +${assignedCount} assigned, ${alreadyHadCount} already had it, ${skippedCount} skipped/left.`
            );
          } else {
            console.warn("[KAGERA Christmas] @tester role not found in main Kagera guild.");
          }
        }
      }

      if (hasDispatchedTesterMidnightRoles(db)) {
        testerMidnightChecked = true;
      }
    } catch (err) {
      console.error("[KAGERA Christmas] Midnight Tester reward grant error:", err);
    } finally {
      runningTesterMidnight = false;
    }
  };
  let pollingReminders = false;
  let pollingVoiceXp = false;
  let pollingChibiRoam = false;
  let runningBackup = false;

  const createBotClient = (includeGuildMembersIntent: boolean): Client => {
    const intents = [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildInvites,
    ];
    if (includeGuildMembersIntent) {
      intents.push(GatewayIntentBits.GuildMembers);
    }

    const nextClient = new Client({
      intents,
      rest: {
        timeout: restOptions.timeout,
        retries: restOptions.retries,
        // @ts-expect-error undici Dispatcher is supported at runtime by @discordjs/rest
        agent: restOptions.agent,
      },
    });

    const botStartedAt = Date.now();
    const runtimeCpuHistory: number[] = [];
    const runtimePingHistory: number[] = [];
    let runtimeHostCountry: string | null = null;
    let runtimeHostColo: string | null = null;

    // Resolve the running bot server's true physical edge country ONCE via Cloudflare's public trace endpoint (zero API keys)
    void (async () => {
      try {
        const ctrl = new AbortController();
        const tId = setTimeout(() => ctrl.abort(), 3500);
        const res = await fetch("https://1.1.1.1/cdn-cgi/trace", { signal: ctrl.signal });
        clearTimeout(tId);
        if (!res.ok) return;
        const txt = await res.text();
        const locMatch = /^loc=([A-Z]{2})$/m.exec(txt);
        const coloMatch = /^colo=([A-Z]{3})$/m.exec(txt);
        if (locMatch?.[1]) runtimeHostCountry = locMatch[1];
        if (coloMatch?.[1]) runtimeHostColo = coloMatch[1];
      } catch {
        // Non-fatal if offline/firewalled
      }
    })();

    const recordRuntimeHeartbeat = () => {
      try {
        let totalHumans = 0;
        const connectedGuilds: Array<{
          id: string;
          name: string;
          memberCount: number;
          humanCount: number;
          iconUrl: string | null;
        }> = [];
        for (const g of nextClient.guilds.cache.values()) {
          const cachedHumans = g.members.cache.filter((m) => !m.user.bot).size;
          const humanCount = cachedHumans > 0 ? cachedHumans : Math.max(0, (g.memberCount || 0) - 1);
          totalHumans += humanCount;
          connectedGuilds.push({
            id: g.id,
            name: g.name,
            memberCount: g.memberCount || humanCount,
            humanCount,
            iconUrl: g.iconURL({ extension: "png", size: 64 }) ?? null,
          });
        }
        connectedGuilds.sort((a, b) => b.memberCount - a.memberCount);
        const cpuNow = sampleCurrentProcessCpuPct();
        const pingNow = Number.isFinite(nextClient.ws.ping) ? Math.max(0, Math.round(nextClient.ws.ping)) : 0;
        runtimeCpuHistory.push(cpuNow);
        if (runtimeCpuHistory.length > 16) runtimeCpuHistory.shift();
        if (pingNow > 0) {
          runtimePingHistory.push(pingNow);
          if (runtimePingHistory.length > 16) runtimePingHistory.shift();
        }
        adminRecordBotRuntimeStats(db, {
          startedAt: botStartedAt,
          cpuPct: cpuNow,
          rssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
          memLimitMb: Number(process.env.SERVER_MEMORY) || 512,
          pingMs: pingNow,
          guildCount: nextClient.guilds.cache.size,
          memberCount: totalHumans,
          guilds: connectedGuilds,
          hostNode: process.env.P_SERVER_LOCATION || os.hostname(),
          hostCountry: runtimeHostCountry,
          hostColo: runtimeHostColo,
          cpuHistory: [...runtimeCpuHistory],
          pingHistory: [...runtimePingHistory],
          updatedAt: Date.now(),
        });
      } catch {
        // Non-fatal heartbeat update
      }
    };

    let reminderSweepTick = 0;
    const dispatchDueReminders = async () => {
      if (pollingReminders) return;
      pollingReminders = true;
      try {
        const now = Date.now();
        recordRuntimeHeartbeat();
        reminderSweepTick += 1;
        // Run heavier economy expiry sweepers once per minute (every 2nd 30s tick) to minimize idle CPU
        if (reminderSweepTick === 1 || reminderSweepTick % 2 === 0) {
          settleExpiredAuctionsTx(db, now);
          settleExpiredBlackMarketTx(db, now);
          refundExpiredDuelWagersTx(db, now);
          expireAndRefundStaleBountiesTx(db, now);
          const settledGiveaways = settleExpiredGiveawaysTx(db, now);
          for (const report of settledGiveaways) {
            const chId = report.giveaway.channelId;
            if (!chId) continue;
            try {
              const channel = await nextClient.channels.fetch(chId);
              if (channel && channel.isTextBased() && "send" in channel) {
                if (report.giveaway.messageId && "messages" in channel) {
                  const origMsg = await channel.messages
                    .fetch(report.giveaway.messageId)
                    .catch(() => null);
                  if (origMsg) {
                    const closedReply = buildGiveawayReply(report.giveaway);
                    await origMsg
                      .edit({ embeds: [closedReply.embed], components: [] })
                      .catch(() => {});
                  }
                }
                await channel
                  .send({
                    content: report.winnerId ? `<@${report.winnerId}>` : undefined,
                    embeds: [buildSettledGiveawayEmbed(report)],
                  })
                  .catch(() => {});
              }
            } catch {
              // Channel inaccessible; prize transfer is already safely committed in SQLite
            }
          }
        }
        const dueList = collectDueRemindersTx(db, now);
        for (const due of dueList) {
          const text = buildDueReminderMessage(due, getEffectiveUserPrefix(db, due.userId));
          let delivered = false;
          if (due.channelId) {
            try {
              const channel = await nextClient.channels.fetch(due.channelId);
              if (channel && channel.isTextBased() && "send" in channel) {
                await channel.send({ content: text });
                delivered = true;
              }
            } catch {
              // Fall back to DM below if channel is inaccessible
            }
          }
          if (!delivered && /^\d{15,22}$/.test(due.userId)) {
            try {
              const user = await nextClient.users.fetch(due.userId);
              await user.send({ content: text });
            } catch {
              // User has DMs disabled or is unreachable; skip silently
            }
          }
        }
      } catch (err) {
        console.error("Error dispatching KAGERA cooldown reminders:", err);
      } finally {
        pollingReminders = false;
      }
    };

    const dispatchVoiceCallXp = async () => {
      if (pollingVoiceXp) return;
      pollingVoiceXp = true;
      try {
        for (const guild of nextClient.guilds.cache.values()) {
          // Group active non-bot un-deafened members by voice channel (excluding AFK channel)
          const channelActiveMembers = new Map<string, GuildMember[]>();
          for (const vs of guild.voiceStates.cache.values()) {
            const channelId = vs.channelId;
            if (!channelId || channelId === guild.afkChannelId) continue;
            if (vs.deaf || vs.selfDeaf) continue;
            const member =
              vs.member ?? (await guild.members.fetch(vs.id).catch(() => null));
            if (!member || member.user.bot) continue;
            const list = channelActiveMembers.get(channelId) ?? [];
            list.push(member);
            channelActiveMembers.set(channelId, list);
          }

          for (const [channelId, members] of channelActiveMembers.entries()) {
            const activeHumans = members.length;
            const voiceCh = guild.channels.cache.get(channelId);
            for (const member of members) {
              const xpRes = awardVoiceXpTx(db, guild.id, member.id, {
                minutes: 1,
                activeHumansInChannel: activeHumans,
              });
              if (!xpRes.awarded || !xpRes.leveledUp) continue;

              await syncMemberMilestoneRole(db, member, xpRes.newLevel).catch(() => {});
              const assignedRoleId = xpRes.newlyUnlockedMilestone
                ? (getGuildLevelRoleMap(db, guild.id).get(xpRes.newlyUnlockedMilestone.level) ??
                  null)
                : null;

              const levelUpPayload = await buildLevelUpAnnouncementPayload({
                userId: member.id,
                displayName: member.displayName ?? member.user.displayName ?? member.user.username,
                username: member.user.username,
                previousLevel: xpRes.previousLevel,
                newLevel: xpRes.newLevel,
                unlockedMilestone: xpRes.newlyUnlockedMilestone,
                assignedRoleId,
                source: "voice",
                avatarUrl: member.user.displayAvatarURL({ extension: "png", size: 256 }),
              });

              // Announce in voice channel's built-in text chat, else #bot-commands or #general
              const fallbackCh = guild.channels.cache.find(
                (c) =>
                  c.type === ChannelType.GuildText &&
                  ["bot-commands", "general"].includes(normalizeChannelSlug(c.name))
              );
              const targetCh =
                voiceCh && voiceCh.isTextBased() && "send" in voiceCh
                  ? voiceCh
                  : fallbackCh && fallbackCh.isTextBased() && "send" in fallbackCh
                    ? fallbackCh
                    : null;

              if (targetCh) {
                await targetCh
                  .send({
                    content: levelUpPayload.content,
                    embeds: [levelUpPayload.embed],
                    files: [toDiscordAttachment(levelUpPayload.attachment)],
                    allowedMentions: { users: [member.id] },
                  })
                  .catch(() => {});
              }
            }
          }
        }
      } catch (err) {
        console.error("Error dispatching KAGERA voice XP:", err);
      } finally {
        pollingVoiceXp = false;
      }
    };

    const dispatchScheduledBackup = async (force = false) => {
      if (runningBackup) return;
      runningBackup = true;
      try {
        const lastAt = getLastBackupTimestamp(db);
        if (!force && lastAt > 0 && Date.now() - lastAt < BACKUP_INTERVAL_MS - 60_000) {
          return;
        }
        const backup = await createCompressedDatabaseBackup(db);
        const kb = (backup.compressedBytes / 1024).toFixed(1);
        console.log(
          `[KAGERA Backup] Snapshot saved: ${backup.filename} (${kb} KB · ${backup.userCount} users, ${backup.cardCount} cards)`
        );
        const channelIds = getConfiguredBackupChannelIds(db);
        for (const chId of channelIds) {
          const ch = await nextClient.channels.fetch(chId).catch(() => null);
          if (ch && ch.isTextBased() && "send" in ch) {
            await ch
              .send({
                content: `KAGERA DB Backup · \`${backup.filename}\` (${kb} KB · **${backup.userCount}** users · **${backup.cardCount}** cards)`,
                files: [{ attachment: backup.buffer, name: backup.filename }],
              })
              .catch((err) => {
                console.warn(`[KAGERA Backup] Failed to upload backup to channel ${chId}:`, err);
              });
          }
        }
      } catch (err) {
        console.error("[KAGERA Backup] Failed to create scheduled backup:", err);
      } finally {
        runningBackup = false;
      }
    };

    nextClient.once(Events.ClientReady, async (readyClient) => {
      console.log(
        `KAGERA Discord bot online as ${readyClient.user.tag} (Auto-Welcome: ${
          includeGuildMembersIntent ? "ACTIVE (GuildMembers intent)" : "ACTIVE (System-Join fallback)"
        }, Voice XP: ACTIVE)`
      );
      try {
        await registerSlashCommands(token, readyClient.application.id, guildId, restOptions);
      } catch (err) {
        console.error("Failed to register KAGERA slash commands:", err);
      }
      for (const guild of readyClient.guilds.cache.values()) {
        await ensureGuildLevelRoles(db, guild).catch(() => {});
        await refreshGuildInviteSnapshot(guild).catch(() => {});
        // Sync ALL real human Discord members into member_telemetry on boot (no 100-member cap!)
        try {
          const members = await guild.members.fetch().catch(() => guild.members.cache);
          const activeHumanIds: string[] = [];
          for (const m of members.values()) {
            if (m.user.bot) continue;
            activeHumanIds.push(m.id);
            captureMemberTelemetryThrottled(db, {
              userId: m.id,
              guildId: guild.id,
              username: m.user.username,
              displayName: m.displayName || m.user.displayName || m.user.username,
              avatarUrl: m.user.displayAvatarURL({ extension: "png", size: 128 }),
              joinedAt: m.joinedTimestamp ?? Date.now(),
              force: true,
            });
          }
          if (activeHumanIds.length > 0) {
            syncGuildMemberPresence(db, guild.id, activeHumanIds);
          }
        } catch {
          // Non-fatal if GuildMembers intent is unavailable
        }
      }
      recordRuntimeHeartbeat();
      const guildSummary = [...readyClient.guilds.cache.values()]
        .map((g) => `${g.name} (${g.memberCount})`)
        .join(", ");
      if (guildSummary) {
        console.log(`[KAGERA] Active Discord Servers (${readyClient.guilds.cache.size}): ${guildSummary}`);
      }
      nextClient.on(Events.InviteCreate, (invite) => {
        if (!invite.guild || !("id" in invite.guild)) return;
        const map = guildInviteCache.get(invite.guild.id) ?? new Map<string, CachedInviteInfo>();
        map.set(invite.code, {
          code: invite.code,
          inviterId: invite.inviterId ?? invite.inviter?.id ?? null,
          uses: invite.uses ?? 0,
        });
        guildInviteCache.set(invite.guild.id, map);
      });
      nextClient.on(Events.InviteDelete, (invite) => {
        if (!invite.guild || !("id" in invite.guild)) return;
        guildInviteCache.get(invite.guild.id)?.delete(invite.code);
      });
      reminderTimer = setInterval(() => {
        void dispatchDueReminders();
        void dispatchTesterMidnightTitles(readyClient);
      }, 30_000);
      const msUntilMidnight = TESTER_XMAS_UNLOCK_AT - Date.now();
      if (msUntilMidnight <= 0) {
        void dispatchTesterMidnightTitles(readyClient);
      } else {
        testerMidnightTimeout = setTimeout(() => {
          void dispatchTesterMidnightTitles(readyClient);
        }, msUntilMidnight + 500);
        testerMidnightTimeout.unref();
      }
      voiceXpTimer = setInterval(() => {
        void dispatchVoiceCallXp();
      }, VOICE_XP_INTERVAL_MS);
      backupTimer = setInterval(() => {
        void dispatchScheduledBackup(false);
        try {
          const settled = settleCompletedWeeksTx(db);
          if (settled.length > 0) {
            console.log(
              `[KAGERA Weekly Events] Automatically distributed ${settled.length} weekly race prize(s).`
            );
          }
        } catch (err) {
          console.error("[KAGERA Weekly Events] Settlement error:", err);
        }
      }, 60 * 60 * 1000); // Checks hourly; snapshots every 12h + settles completed weekly races
      try {
        const settled = settleCompletedWeeksTx(db);
        if (settled.length > 0) {
          console.log(
            `[KAGERA Weekly Events] Settled ${settled.length} completed weekly race prize(s) on boot.`
          );
        }
      } catch (err) {
        console.error("[KAGERA Weekly Events] Startup settlement error:", err);
      }
      const ensureChibiPlazaStagesOnBoot = async () => {
        for (const guild of readyClient.guilds.cache.values()) {
          try {
            const plazaCh = guild.channels.cache.find(
              (c) =>
                c.type === ChannelType.GuildText &&
                normalizeChannelSlug(c.name) === "chibi-plaza"
            );
            if (!plazaCh || !plazaCh.isTextBased() || !("send" in plazaCh)) continue;

            const state = getChibiPlazaState(db, guild.id);
            let existingOk = false;
            if (state.channelId === plazaCh.id && state.messageId) {
              const existingMsg = await plazaCh.messages.fetch(state.messageId).catch(() => null);
              if (existingMsg && existingMsg.editable) {
                existingOk = true;
              }
            }
            if (!existingOk) {
              const stageReply = await buildChibiPlazaStageReply(db, {
                guildId: guild.id,
                guildName: guild.name,
              });
              const sentStage = await plazaCh.send({
                embeds: [stageReply.embed],
                files: stageReply.attachment ? [toDiscordAttachment(stageReply.attachment)] : [],
                components: buildReplyComponents(stageReply),
              });
              upsertChibiPlazaState(db, guild.id, {
                channelId: plazaCh.id,
                messageId: sentStage.id,
              });
              console.log(`[KAGERA Chibi Plaza] Live animated stage seeded in #${plazaCh.name} (${guild.name}).`);
            }
          } catch (err) {
            console.warn(`[KAGERA Chibi Plaza] Boot check failed for ${guild.name}:`, err);
          }
        }
      };

      const dispatchChibiRoamingAndStroll = async () => {
        if (pollingChibiRoam) return;
        pollingChibiRoam = true;
        try {
          const now = Date.now();
          // 1. Depart any expired roaming chibis cleanly
          const departed = expireStaleRoamingSpawnsTx(db, now);
          for (const spawn of departed) {
            if (!spawn.messageId) continue;
            try {
              const ch = await readyClient.channels.fetch(spawn.channelId).catch(() => null);
              if (!ch || !ch.isTextBased() || !("messages" in ch)) continue;
              const msg = await ch.messages.fetch(spawn.messageId).catch(() => null);
              if (!msg || !msg.editable) continue;
              const byeReply = await buildRoamingChibiReply(spawn, { includeGif: false });
              await msg.edit({
                embeds: [byeReply.embed],
                components: buildReplyComponents(byeReply),
              });
            } catch {
              // Message may have been deleted
            }
          }

          // 2. Spawn natural roaming chibis into active servers (25–40 min cooldown, only when recently active)
          for (const guild of readyClient.guilds.cache.values()) {
            const state = getChibiPlazaState(db, guild.id);
            if (!state.roamEnabled) continue;

            const recent = lastActiveRoamChannelByGuild.get(guild.id);
            const hasRecentActivity = Boolean(recent && now - recent.at <= 45 * 60_000);
            if (hasRecentActivity && recent) {
              let intervalMs = nextRoamIntervalByGuild.get(guild.id);
              if (!intervalMs) {
                intervalMs =
                  ROAMING_CHIBI_MIN_INTERVAL_MS +
                  Math.floor(Math.random() * (ROAMING_CHIBI_MAX_INTERVAL_MS - ROAMING_CHIBI_MIN_INTERVAL_MS));
                nextRoamIntervalByGuild.set(guild.id, intervalMs);
              }
              const activeSpawn = getActiveRoamingSpawnForGuild(db, guild.id, now);
              if (!activeSpawn && now - state.lastRoamAt >= intervalMs) {
                const targetCh = await readyClient.channels.fetch(recent.channelId).catch(() => null);
                if (targetCh && targetCh.isTextBased() && "send" in targetCh) {
                  const spawn = createRoamingChibiSpawnTx(db, {
                    guildId: guild.id,
                    channelId: targetCh.id,
                    now,
                  });
                  const roamReply = await buildRoamingChibiReply(spawn);
                  const sent = await targetCh
                    .send({
                      embeds: [roamReply.embed],
                      files: roamReply.attachment ? [toDiscordAttachment(roamReply.attachment)] : [],
                      components: buildReplyComponents(roamReply),
                    })
                    .catch(() => null);
                  if (sent) {
                    setRoamingSpawnMessageRef(db, spawn.id, sent.id);
                  }
                  // Pick a fresh natural randomized interval for the next visit
                  nextRoamIntervalByGuild.set(
                    guild.id,
                    ROAMING_CHIBI_MIN_INTERVAL_MS +
                      Math.floor(Math.random() * (ROAMING_CHIBI_MAX_INTERVAL_MS - ROAMING_CHIBI_MIN_INTERVAL_MS))
                  );
                }
              }
            }

            // 3. Gentle stroll animation refresh on #chibi-plaza every ~8 min if residents are active
            const lastStroll = lastPlazaAutoStrollByGuild.get(guild.id) ?? 0;
            if (state.channelId && state.messageId && now - lastStroll >= 8 * 60_000) {
              const activeMembers = listActivePlazaMembers(db, guild.id, now);
              const recentlyInteracted = activeMembers.some((m) => now - m.lastActiveAt <= 25 * 60_000);
              if (activeMembers.length > 0 && recentlyInteracted) {
                lastPlazaAutoStrollByGuild.set(guild.id, now);
                advancePlazaStrollPositionsTx(db, guild.id, now);
                const refreshed = await buildChibiPlazaStageReply(db, {
                  guildId: guild.id,
                  guildName: guild.name,
                  now,
                });
                await refreshTrackedChibiPlazaMessage(readyClient, db, guild.id, refreshed);
              }
            }
          }
        } catch (err) {
          console.error("[KAGERA Chibi Roam] Tick error:", err);
        } finally {
          pollingChibiRoam = false;
        }
      };

      chibiBootTimeout = setTimeout(() => {
        void ensureChibiPlazaStagesOnBoot();
      }, 6_000);
      chibiBootTimeout.unref();

      chibiRoamTimer = setInterval(() => {
        void dispatchChibiRoamingAndStroll();
      }, 60_000);

      initialBackupTimeout = setTimeout(() => {
        void dispatchScheduledBackup(false);
      }, 60_000);
      initialBackupTimeout.unref();
      void dispatchDueReminders();
    });

    nextClient.on(Events.InteractionCreate, async (interaction) => {
      try {
        await handleInteraction(interaction);
      } catch (err) {
        if (isExpiredInteractionError(err)) {
          console.warn("[KAGERA] Ignored expired/duplicate Discord interaction token (10062/40060).");
          return;
        }
        console.error("Error handling Discord interaction:", err);
        if (interaction.isRepliable()) {
          const message = "Something went wrong while processing that command. Please try again.";
          if (interaction.deferred || interaction.replied) {
            await interaction
              .followUp({ content: message, flags: MessageFlags.Ephemeral })
              .catch(() => {});
          } else {
            await interaction
              .reply({ content: message, flags: MessageFlags.Ephemeral })
              .catch(() => {});
          }
        }
      }
    });

    nextClient.on(Events.MessageCreate, async (message) => {
      try {
        await handleMessageCreate(message);
      } catch (err) {
        console.error("Error handling Discord prefix message:", err);
        await message
          .reply({
            content: "Something went wrong while processing that command. Please try again.",
            allowedMentions: { repliedUser: false },
          })
          .catch(() => {});
      }
    });

    if (includeGuildMembersIntent) {
      nextClient.on(Events.GuildMemberAdd, async (member) => {
        try {
          await handleGuildMemberAdd(member);
          recordRuntimeHeartbeat();
        } catch (err) {
          console.error("Error handling Discord member join welcome:", err);
        }
      });
      nextClient.on(Events.GuildMemberRemove, (member) => {
        try {
          if (member.user && !member.user.bot) {
            markMemberLeftGuild(db, member.id, member.guild.id);
            recordRuntimeHeartbeat();
          }
        } catch {
          // Non-fatal leave tracking
        }
      });
    }

    return nextClient;
  };

  const wantsMemberIntent =
    process.env.DISCORD_ENABLE_MEMBER_INTENT?.trim().toLowerCase() !== "false";
  let activeClient = createBotClient(wantsMemberIntent);

  const shutdown = () => {
    if (reminderTimer) {
      clearInterval(reminderTimer);
      reminderTimer = null;
    }
    if (voiceXpTimer) {
      clearInterval(voiceXpTimer);
      voiceXpTimer = null;
    }
    if (chibiRoamTimer) {
      clearInterval(chibiRoamTimer);
      chibiRoamTimer = null;
    }
    if (chibiBootTimeout) {
      clearTimeout(chibiBootTimeout);
      chibiBootTimeout = null;
    }
    if (backupTimer) {
      clearInterval(backupTimer);
      backupTimer = null;
    }
    if (initialBackupTimeout) {
      clearTimeout(initialBackupTimeout);
      initialBackupTimeout = null;
    }
    if (testerMidnightTimeout) {
      clearTimeout(testerMidnightTimeout);
      testerMidnightTimeout = null;
    }
    for (const contest of activeDropContests.values()) {
      clearTimeout(contest.timer);
    }
    activeDropContests.clear();
    lastDropMessageEditAt.clear();
    activeClient.destroy();
    try {
      db.close();
    } catch {
      // Ignore close errors during shutdown
    }
    process.exit(0);
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  const onRetry = (attempt: number, maxAttempts: number, delayMs: number, err: unknown) => {
    const code = extractErrorCode(err) ?? "TIMEOUT";
    console.warn(
      `Discord connection attempt ${attempt}/${maxAttempts} failed (${code}). Retrying in ${Math.round(
        delayMs / 1000
      )}s...`
    );
  };

  try {
    await loginDiscordWithRetry(() => activeClient.login(token), { onRetry });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const errCode = extractErrorCode(err);
    const isDisallowedIntent =
      errCode === "DisallowedIntents" ||
      /disallowed intents|4014/i.test(errMsg);

    if (wantsMemberIntent && isDisallowedIntent) {
      console.warn(
        [
          "",
          "[KAGERA] Server Members Intent is not enabled yet in Discord Developer Portal.",
          "  -> Auto-Welcome is still ACTIVE via System-Join fallback (intercepts join notices, posts to #welcome, cleans #general).",
          "  -> For direct GuildMemberAdd without Discord system messages:",
          "     1) Discord Developer Portal -> Your App -> Bot -> Privileged Gateway Intents -> Enable 'Server Members Intent'.",
          "     2) Server Settings -> Overview -> System Messages -> Turn OFF 'Send a random welcome message when someone joins'.",
          "  -> Continuing startup now with all slash commands (/announce, /setup-server, /welcome test, /drop, etc.)...",
          "",
        ].join("\n")
      );
      activeClient.destroy();
      activeClient = createBotClient(false);
      await loginDiscordWithRetry(() => activeClient.login(token), { onRetry });
    } else {
      throw err;
    }
  }
}

main().catch((err) => {
  console.error("Fatal error starting KAGERA Discord bot:", err);
  if (isTransientDiscordNetworkError(err)) {
    console.error("\n" + formatDiscordNetworkErrorHelp(err));
  }
  process.exit(1);
});
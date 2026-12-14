import "dotenv/config";
import {
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  type GuildMember,
  type Interaction,
  type Message,
  MessageFlags,
  PermissionFlagsBits,
  REST,
  Routes,
  type TextBasedChannel,
} from "discord.js";
import { getSharedKageraDatabase } from "./server/db";
import {
  type AnnouncementPingMode,
  type AnnouncementStyle,
  buildJoinLogEmbed,
  getGuildSettings,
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
  QUEST_CLAIM_BUTTON_PREFIX,
  handleAlbumCommand,
  handleBannerCommand,
  handleQuestClaimButton,
  handleQuestsCommand,
} from "./server/discordProgressionHandlers";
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
  BURN_BUTTON_PREFIX,
  CLAIM_BUTTON_PREFIX,
  type CollectionSortMode,
  DROP_CONTEST_WINDOW_MS,
  HELP_TAB_PREFIX,
  INVENTORY_TAB_PREFIX,
  type InventoryTab,
  LEADERBOARD_TAB_PREFIX,
  LOOKUP_SELECT_PREFIX,
  MINIGAME_BUTTON_PREFIX,
  MULTIBURN_BUTTON_PREFIX,
  REMINDER_BUTTON_PREFIX,
  type ReminderTarget,
  SHOP_TAB_PREFIX,
  SLASH_COMMANDS,
  type ShopSectionTab,
  TRADE_BUTTON_PREFIX,
  USEFRAME_BUTTON_PREFIX,
  VOTE_BUTTON_PREFIX,
  WISHLIST_SELECT_PREFIX,
  buildDiscordActionRow,
  buildDueReminderMessage,
  buildReplyComponents,
  getEffectiveUserPrefix,
  handleAuraCommand,
  handleBurnButton,
  handleBurnCommand,
  handleBuyCommand,
  handleCharInfoCommand,
  handleClaimButton,
  handleCollectionCommand,
  handleCooldownCommand,
  handleDailyCommand,
  handleDropCommand,
  handleFrameCommand,
  handleGiveCommand,
  handleHelpCommand,
  handleHelpTabButton,
  handleInventoryCommand,
  handleInventoryTabButton,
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
  handleMorphCommand,
  handleMultiBurnButton,
  handleMultiBurnCommand,
  handlePrefixCommand,
  handlePrefixMessage,
  handleReminderButton,
  handleRemindersCommand,
  handleResolveDropContest,
  handleSellCommand,
  handleShopCommand,
  handleShopTabButton,
  handleTagCommand,
  handleTradeButton,
  handleTradeCommand,
  handleUpgradeCommand,
  handleUseFrameButton,
  handleUseFrameCommand,
  handleUserInfoCommand,
  handleViewCommand,
  handleVoteButton,
  handleVoteCommand,
  handleWishlistAddCommand,
  handleWishlistListCommand,
  handleWishlistRemoveCommand,
  handleWishlistSelectMenu,
  handleWorkCommand,
  handleWorkerInfoCommand,
  matchCharactersForWishlist,
  parsePrefixCommandForUser,
  toDiscordAttachment,
} from "./server/discordHandlers";
import { type LeaderboardCategory, setTradeMessageRef } from "./server/socialService";
import { CHARACTERS } from "./web/data/characters";
import {
  collectDueRemindersTx,
  getFullState,
  recordReminderChannel,
} from "./server/economyService";

const DROP_BUTTON_EDIT_THROTTLE_MS = 400;
const activeDropContests = new Map<string, { timer: NodeJS.Timeout; lastEditAt: number }>();
const lastDropMessageEditAt = new Map<string, number>();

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

async function handleInteraction(interaction: Interaction): Promise<void> {
  const db = getSharedKageraDatabase();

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
    if (interaction.customId.startsWith(`${LOOKUP_SELECT_PREFIX}:`)) {
      const selectedId = interaction.values[0] ?? "";
      const result = handleLookupSelectMenu(
        db,
        interaction.user.id,
        interaction.customId,
        selectedId
      );
      if (!result.ok) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to look up character.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.update({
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

    if (interaction.customId.startsWith(`${USEFRAME_BUTTON_PREFIX}:`)) {
      const result = await handleUseFrameButton(db, interaction.user.id, interaction.customId);
      if (!result.ok || !result.reply) {
        await interaction.reply({
          content: result.ephemeralMessage ?? "Unable to process frame action.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [result.reply.embed],
        files: result.reply.attachment ? [toDiscordAttachment(result.reply.attachment)] : [],
        attachments: result.reply.attachment ? undefined : [],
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
      await interaction.update({
        embeds: [result.reply.embed],
        components: buildReplyComponents(result.reply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${SHOP_TAB_PREFIX}:`)) {
      const shopReply = handleShopTabButton(db, interaction.customId);
      if (!shopReply) {
        await interaction.reply({
          content: "Invalid shop section.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [shopReply.embed],
        components: buildReplyComponents(shopReply),
      });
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
      const lbReply = handleLeaderboardTabButton(db, interaction.customId);
      if (!lbReply) {
        await interaction.reply({
          content: "Invalid leaderboard category.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [lbReply.embed],
        components: buildReplyComponents(lbReply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${HELP_TAB_PREFIX}:`)) {
      const helpReply = handleHelpTabButton(db, interaction.customId);
      if (!helpReply) {
        await interaction.reply({
          content: "Invalid help category.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [helpReply.embed],
        components: buildReplyComponents(helpReply),
      });
      return;
    }

    if (interaction.customId.startsWith(`${INVENTORY_TAB_PREFIX}:`)) {
      const invReply = handleInventoryTabButton(db, interaction.customId);
      if (!invReply) {
        await interaction.reply({
          content: "Invalid inventory tab.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.update({
        embeds: [invReply.embed],
        components: buildReplyComponents(invReply),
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
                void targetChannel.send({ content: resolved.publicAnnouncement }).catch(() => {});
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
      if (result.status === "already_claimed" && result.updatedButtons) {
        const nowMs = Date.now();
        const messageKey = interaction.message.id;
        const prevEdit = lastDropMessageEditAt.get(messageKey) ?? 0;
        if (nowMs - prevEdit >= DROP_BUTTON_EDIT_THROTTLE_MS) {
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
    const sort: CollectionSortMode =
      rawSort === "stars" || rawSort === "recent" ? rawSort : "print";
    const reply = handleCollectionCommand(db, userId, { sort, filter: rawFilter });
    await interaction.reply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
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
    const tab: InventoryTab =
      rawTab === "materials" || rawTab === "items" || rawTab === "cosmetics"
        ? rawTab
        : "wallet";
    const reply = handleInventoryCommand(db, userId, Date.now(), tab);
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
    await interaction.deferReply();
    const reply = await handleLimitedEventCommand(db, userId);
    await interaction.editReply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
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
    const reply = handleWishlistListCommand(db, userId);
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
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "userinfo") {
    const targetUser = interaction.options.getUser("user") ?? interaction.user;
    const reply = handleUserInfoCommand(db, targetUser.id, {
      displayName: targetUser.displayName ?? targetUser.username,
      avatarUrl: targetUser.displayAvatarURL({ size: 256 }),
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

  if (cmd === "charinfo") {
    const code = interaction.options.getString("code") ?? "";
    const reply = handleCharInfoCommand(db, userId, code);
    await interaction.reply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "workerinfo") {
    const code = interaction.options.getString("code") ?? "";
    const reply = handleWorkerInfoCommand(db, userId, code);
    await interaction.reply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "lookup") {
    const query = interaction.options.getString("character") ?? "";
    const reply = handleLookupCommand(db, userId, query);
    await interaction.reply({
      embeds: [reply.embed],
      files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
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
    const reply = handleWorkCommand(db, userId);
    await interaction.reply({
      embeds: [reply.embed],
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
    const reply = handleJobBoardCommand(db, userId, args);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "give") {
    const targetUser = interaction.options.getUser("user", true);
    const item = interaction.options.getString("item", true);
    const reply = handleGiveCommand(db, userId, targetUser.id, item);
    await interaction.reply({
      embeds: [reply.embed],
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
    await interaction.reply({
      embeds: [reply.embed],
      components: buildReplyComponents(reply),
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    if (reply.tradeId && !reply.ephemeral) {
      const sent = await interaction.fetchReply().catch(() => null);
      if (sent) {
        setTradeMessageRef(db, reply.tradeId, sent.channelId, sent.id);
      }
    }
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
    const reply = handleBuyCommand(db, userId, item);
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
    const morph = interaction.options.getString("morph", true);
    const reply = handleMorphCommand(db, userId, code, morph);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "aura") {
    const code = interaction.options.getString("code", true);
    const aura = interaction.options.getString("aura", true);
    const reply = handleAuraCommand(db, userId, code, aura);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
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
      const reply = handleWelcomeStatusCommand(db, interaction.guild.id);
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
      const settings = getGuildSettings(db, interaction.guild.id);
      const autoRole = settings.autoRoleId
        ? interaction.guild.roles.cache.get(settings.autoRoleId)
        : undefined;

      const payload = await buildWelcomeMessagePayload(db, {
        guildId: interaction.guild.id,
        guildName: interaction.guild.name,
        userId: interaction.user.id,
        displayName: interaction.user.displayName ?? interaction.user.username,
        username: interaction.user.username,
        avatarUrl: interaction.user.displayAvatarURL({ extension: "png", size: 256 }),
        memberCount: interaction.guild.memberCount || 1,
        rulesChannelId: rulesCh?.id ?? null,
        arenaChannelId: arenaCh?.id ?? null,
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

    await interaction.deferReply();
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

  if (cmd === "banner") {
    const select = interaction.options.getString("select");
    const reply = handleBannerCommand(db, userId, select);
    await interaction.reply({
      embeds: [reply.embed],
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }
}

async function handleGuildMemberAdd(member: GuildMember): Promise<void> {
  if (member.user.bot) return;
  const db = getSharedKageraDatabase();
  const settings = getGuildSettings(db, member.guild.id);
  if (!settings.welcomeEnabled) return;

  // 1. Optional starter auto-role assignment (never blocks welcome banner if missing perms)
  let assignedRoleName: string | null = null;
  let autoRoleStatus = "Not configured";
  if (settings.autoRoleId) {
    try {
      const role =
        member.guild.roles.cache.get(settings.autoRoleId) ??
        (await member.guild.roles.fetch(settings.autoRoleId).catch(() => null));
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

  // 2. Resolve welcome channel (explicit setting -> auto-detect #welcome)
  let welcomeChannel: TextBasedChannel | null = null;
  if (settings.welcomeChannelId) {
    const fetched = await member.guild.channels
      .fetch(settings.welcomeChannelId)
      .catch(() => null);
    if (fetched && fetched.isTextBased()) {
      welcomeChannel = fetched;
    }
  }
  if (!welcomeChannel) {
    const fallback = member.guild.channels.cache.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        ["welcome", "arrivals"].includes(normalizeChannelSlug(c.name))
    );
    if (fallback && fallback.isTextBased()) {
      welcomeChannel = fallback;
    }
  }

  let welcomeDelivered = false;
  if (welcomeChannel && "send" in welcomeChannel) {
    const channels = member.guild.channels.cache;
    const rulesCh = channels.find(
      (c) =>
        c.type === ChannelType.GuildText &&
        ["rules-and-info", "rules"].includes(normalizeChannelSlug(c.name))
    );
    const arenaCh = channels.find(
      (c) => c.type === ChannelType.GuildText && normalizeChannelSlug(c.name) === "kagera-1"
    );

    const payload = await buildWelcomeMessagePayload(db, {
      guildId: member.guild.id,
      guildName: member.guild.name,
      userId: member.id,
      displayName: member.displayName || member.user.username,
      username: member.user.username,
      avatarUrl: member.user.displayAvatarURL({ extension: "png", size: 256 }),
      memberCount: member.guild.memberCount || 1,
      rulesChannelId: rulesCh?.id ?? null,
      arenaChannelId: arenaCh?.id ?? null,
      assignedRoleName,
    });

    await welcomeChannel.send({
      content: payload.content,
      embeds: [payload.embed],
      files: payload.attachment ? [toDiscordAttachment(payload.attachment)] : [],
      allowedMentions: { users: [member.id] },
    });
    welcomeDelivered = true;
  }

  // 3. Optional staff join audit log in #bot-logs
  if (settings.logsChannelId) {
    const logsCh = await member.guild.channels.fetch(settings.logsChannelId).catch(() => null);
    if (logsCh && logsCh.isTextBased() && "send" in logsCh) {
      await logsCh
        .send({
          embeds: [
            buildJoinLogEmbed({
              userId: member.id,
              username: member.user.username,
              displayName: member.displayName || member.user.username,
              accountCreatedAtMs: member.user.createdTimestamp,
              memberCount: member.guild.memberCount || 1,
              autoRoleStatus,
              welcomeDelivered,
              avatarUrl: member.user.displayAvatarURL({ size: 128 }),
            }),
          ],
        })
        .catch(() => {});
    }
  }
}

async function handleMessageCreate(message: Message): Promise<void> {
  if (message.author.bot || message.webhookId) return;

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
  const parsed = parsePrefixCommandForUser(db, message.author.id, message.content);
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
    (parsed.command === "drop" || parsed.command === "view") &&
    "sendTyping" in message.channel &&
    typeof message.channel.sendTyping === "function"
  ) {
    await message.channel.sendTyping().catch(() => {});
  }

  recordReminderChannel(db, message.author.id, message.channelId);

  let targetDisplayName: string | undefined;
  let targetAvatarUrl: string | null | undefined;
  if (parsed.command === "userinfo") {
    const targetId = parsed.targetUserId ?? message.author.id;
    let resolvedUser =
      targetId === message.author.id
        ? message.author
        : message.mentions.users.get(targetId);
    if (!resolvedUser) {
      resolvedUser = await message.client.users.fetch(targetId).catch(() => undefined);
    }
    if (resolvedUser) {
      targetDisplayName = resolvedUser.displayName ?? resolvedUser.username;
      targetAvatarUrl = resolvedUser.displayAvatarURL({ size: 256 });
    }
  }

  const reply = await handlePrefixMessage(db, message.author.id, message.content, {
    channelId: message.channelId,
    targetDisplayName,
    targetAvatarUrl,
  });
  if (!reply) return;

  const sent = await message.reply({
    content: reply.content,
    embeds: [reply.embed],
    files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    components: buildReplyComponents(reply),
    allowedMentions: { repliedUser: false },
  });
  if (reply.tradeId && !reply.ephemeral) {
    setTradeMessageRef(db, reply.tradeId, sent.channelId, sent.id);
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
  let pollingReminders = false;

  const createBotClient = (includeGuildMembersIntent: boolean): Client => {
    const intents = [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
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

    const dispatchDueReminders = async () => {
      if (pollingReminders) return;
      pollingReminders = true;
      try {
        const dueList = collectDueRemindersTx(db, Date.now());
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

    nextClient.once(Events.ClientReady, async (readyClient) => {
      console.log(
        `KAGERA Discord bot online as ${readyClient.user.tag} (Auto-Welcome intent: ${
          includeGuildMembersIntent ? "ACTIVE" : "DISABLED"
        })`
      );
      try {
        await registerSlashCommands(token, readyClient.application.id, guildId, restOptions);
      } catch (err) {
        console.error("Failed to register KAGERA slash commands:", err);
      }
      reminderTimer = setInterval(() => {
        void dispatchDueReminders();
      }, 10_000);
      void dispatchDueReminders();
    });

    nextClient.on(Events.InteractionCreate, async (interaction) => {
      try {
        await handleInteraction(interaction);
      } catch (err) {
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
        } catch (err) {
          console.error("Error handling Discord member join welcome:", err);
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
          "  -> To enable automatic player join welcome cards & auto-roles:",
          "     Discord Developer Portal -> Your App -> Bot -> Privileged Gateway Intents -> Enable 'Server Members Intent'.",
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
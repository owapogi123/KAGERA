import "dotenv/config";
import {
  Client,
  Events,
  GatewayIntentBits,
  type Interaction,
  type Message,
  MessageFlags,
  REST,
  Routes,
} from "discord.js";
import { getSharedKageraDatabase } from "./server/db";
import {
  BURN_BUTTON_PREFIX,
  CLAIM_BUTTON_PREFIX,
  type CollectionSortMode,
  HELP_TAB_PREFIX,
  INVENTORY_TAB_PREFIX,
  type InventoryTab,
  LOOKUP_SELECT_PREFIX,
  MINIGAME_BUTTON_PREFIX,
  REMINDER_BUTTON_PREFIX,
  type ReminderTarget,
  SLASH_COMMANDS,
  WISHLIST_SELECT_PREFIX,
  buildDiscordActionRow,
  buildDueReminderMessage,
  buildReplyComponents,
  getEffectiveUserPrefix,
  handleBurnButton,
  handleBurnCommand,
  handleCharInfoCommand,
  handleClaimButton,
  handleCollectionCommand,
  handleCooldownCommand,
  handleDailyCommand,
  handleDropCommand,
  handleHelpCommand,
  handleHelpTabButton,
  handleInventoryCommand,
  handleInventoryTabButton,
  handleLookupCommand,
  handleLookupSelectMenu,
  handleMinigameButton,
  handleMinigameCommand,
  handlePrefixCommand,
  handlePrefixMessage,
  handleReminderButton,
  handleRemindersCommand,
  handleUserInfoCommand,
  handleViewCommand,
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
import { CHARACTERS } from "./web/data/characters";
import {
  collectDueRemindersTx,
  getFullState,
  recordReminderChannel,
} from "./server/economyService";

async function registerSlashCommands(
  token: string,
  applicationId: string,
  guildId?: string
): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(token);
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

    const result = handleClaimButton(db, interaction.user.id, interaction.customId);
    if (!result.ok) {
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
      embeds: result.embed ? [result.embed] : undefined,
      content: result.embed ? undefined : result.publicAnnouncement,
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
    const sort: CollectionSortMode =
      rawSort === "stars" || rawSort === "recent" ? rawSort : "print";
    const reply = handleCollectionCommand(db, userId, { sort });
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
  }
}

async function handleMessageCreate(message: Message): Promise<void> {
  if (message.author.bot || message.webhookId) return;
  const db = getSharedKageraDatabase();
  const parsed = parsePrefixCommandForUser(db, message.author.id, message.content);
  if (!parsed) return;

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

  await message.reply({
    content: reply.content,
    embeds: [reply.embed],
    files: reply.attachment ? [toDiscordAttachment(reply.attachment)] : [],
    components: buildReplyComponents(reply),
    allowedMentions: { repliedUser: false },
  });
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

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  let reminderTimer: NodeJS.Timeout | null = null;
  let pollingReminders = false;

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
            const channel = await client.channels.fetch(due.channelId);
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
            const user = await client.users.fetch(due.userId);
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

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`KAGERA Discord bot online as ${readyClient.user.tag}`);
    try {
      await registerSlashCommands(token, readyClient.application.id, guildId);
    } catch (err) {
      console.error("Failed to register KAGERA slash commands:", err);
    }
    reminderTimer = setInterval(() => {
      void dispatchDueReminders();
    }, 10_000);
    void dispatchDueReminders();
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      await handleInteraction(interaction);
    } catch (err) {
      console.error("Error handling Discord interaction:", err);
      if (interaction.isRepliable()) {
        const message = "Something went wrong while processing that command. Please try again.";
        if (interaction.deferred || interaction.replied) {
          await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
        } else {
          await interaction.reply({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
        }
      }
    }
  });

  client.on(Events.MessageCreate, async (message) => {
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

  const shutdown = () => {
    if (reminderTimer) {
      clearInterval(reminderTimer);
      reminderTimer = null;
    }
    client.destroy();
    try {
      db.close();
    } catch {
      // Ignore close errors during shutdown
    }
    process.exit(0);
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await client.login(token);
}

main().catch((err) => {
  console.error("Fatal error starting KAGERA Discord bot:", err);
  process.exit(1);
});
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
  CLAIM_BUTTON_PREFIX,
  type CollectionSortMode,
  INVENTORY_TAB_PREFIX,
  type InventoryTab,
  SLASH_COMMANDS,
  WISHLIST_SELECT_PREFIX,
  buildDiscordActionRow,
  buildReplyComponents,
  handleBurnCommand,
  handleClaimButton,
  handleCollectionCommand,
  handleDailyCommand,
  handleDropCommand,
  handleInventoryCommand,
  handleInventoryTabButton,
  handlePrefixMessage,
  handleViewCommand,
  handleWishlistAddCommand,
  handleWishlistListCommand,
  handleWishlistRemoveCommand,
  handleWishlistSelectMenu,
  matchCharactersForWishlist,
  parsePrefixCommand,
  toDiscordAttachment,
} from "./server/discordHandlers";
import { CHARACTERS } from "./web/data/characters";
import { getFullState } from "./server/economyService";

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
    if (interaction.commandName !== "wishlist") return;
    const sub = interaction.options.getSubcommand(false);
    const focused = interaction.options.getFocused();
    const pool =
      sub === "remove"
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
      flags: reply.ephemeral ? MessageFlags.Ephemeral : undefined,
    });
    return;
  }

  if (cmd === "burn") {
    const code = interaction.options.getString("code", true);
    const reply = handleBurnCommand(db, userId, code);
    await interaction.reply({
      embeds: [reply.embed],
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
  }
}

async function handleMessageCreate(message: Message): Promise<void> {
  if (message.author.bot || message.webhookId) return;
  const parsed = parsePrefixCommand(message.content);
  if (!parsed) return;

  if (
    (parsed.command === "drop" || parsed.command === "view") &&
    "sendTyping" in message.channel &&
    typeof message.channel.sendTyping === "function"
  ) {
    await message.channel.sendTyping().catch(() => {});
  }

  const db = getSharedKageraDatabase();
  const reply = await handlePrefixMessage(db, message.author.id, message.content);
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

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`KAGERA Discord bot online as ${readyClient.user.tag}`);
    try {
      await registerSlashCommands(token, readyClient.application.id, guildId);
    } catch (err) {
      console.error("Failed to register KAGERA slash commands:", err);
    }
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
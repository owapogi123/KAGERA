import "dotenv/config";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  ComponentType,
  Events,
  GatewayIntentBits,
} from "discord.js";
import db from "./db";
import {
  DROP_TTL_MS,
  addToWishlist,
  claimDropCard,
  createDrop,
  formatCollectionLines,
  formatWishlistLines,
  getUserCollection,
  getUserWishlist,
  removeFromWishlist,
} from "./game";
import { renderDropImage } from "./render";
import { createWebServer } from "./server";

const PORT = 3000;
const HOST = "0.0.0.0";

const webServer = createWebServer(db);
webServer.listen(PORT, HOST, () => {
  console.log(`Kagera web console listening on http://${HOST}:${PORT}`);
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Kagera is online as ${readyClient.user.tag}`);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;
  const raw = message.content.trim();
  const cmd = raw.toLowerCase();

  if (cmd === "k!ping") {
    await message.reply("Kagera is online and ready.");
    return;
  }

  // 3-Card Drop
  if (cmd === "k!d") {
    const dropCards = createDrop(db, message.author.id);
    const imageBuffer = await renderDropImage(dropCards);
    const attachment = new AttachmentBuilder(imageBuffer, { name: "kagera-drop.png" });

    const claimed = new Set<number>();
    const buildRow = (disabledAll = false) =>
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        dropCards.map((_, idx) =>
          new ButtonBuilder()
            .setCustomId(`grab_${idx}`)
            .setLabel(`${idx + 1}`)
            .setStyle(claimed.has(idx) ? ButtonStyle.Secondary : ButtonStyle.Danger)
            .setDisabled(disabledAll || claimed.has(idx))
        )
      );

    const wishedNames = dropCards.filter((c) => c.isWishlisted).map((c) => `**${c.name}**`);
    const wishNote =
      wishedNames.length > 0 ? `\n♥ Wishlist drop: ${wishedNames.join(", ")}!` : "";

    const dropMsg = await message.reply({
      content: `${message.author} is dropping 3 cards!${wishNote}`,
      files: [attachment],
      components: [buildRow()],
    });

    const collector = dropMsg.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: DROP_TTL_MS,
    });

    collector.on("collect", async (interaction) => {
      const idx = Number(interaction.customId.split("_")[1]);
      if (claimed.has(idx)) {
        await interaction.reply({ content: "That card was already claimed.", ephemeral: true });
        return;
      }

      claimed.add(idx);
      const card = dropCards[idx];
      claimDropCard(db, interaction.user.id, card);

      await interaction.update({ components: [buildRow()] });
      await interaction.followUp(
        `${interaction.user} took **${card.name}** (#${card.printNumber} · ♥ ${card.wishlistCount}) — \`${card.code}\``
      );
    });

    collector.on("end", async () => {
      await dropMsg.edit({ components: [buildRow(true)] }).catch(() => {});
    });
    return;
  }

  // View Collection
  if (cmd === "k!c") {
    const rows = getUserCollection(db, message.author.id, 10);

    if (rows.length === 0) {
      await message.reply("Your collection is empty. Use `k!d` to drop cards!");
      return;
    }

    const lines = formatCollectionLines(rows);
    await message.reply(`**${message.author.username}'s Collection**\n${lines.join("\n")}`);
    return;
  }

  // View Wishlist
  if (cmd === "k!wl") {
    const rows = getUserWishlist(db, message.author.id);
    if (rows.length === 0) {
      await message.reply("Your wishlist is empty. Use `k!wl add <character>` to add one!");
      return;
    }
    const lines = formatWishlistLines(rows);
    await message.reply(`**${message.author.username}'s Wishlist**\n${lines.join("\n")}`);
    return;
  }

  // Add to Wishlist
  if (cmd.startsWith("k!wl add ") || cmd.startsWith("k!wla ")) {
    const query = raw.replace(/^k!(?:wl add|wla)\s+/i, "");
    const result = addToWishlist(db, message.author.id, query);
    if (!result.ok) {
      await message.reply(
        result.reason === "empty_query"
          ? "Specify a character name, e.g. `k!wl add Satoru Gojo`."
          : `No character matching \`${query}\` found.`
      );
      return;
    }
    await message.reply(
      result.alreadyPresent
        ? `**${result.character.name}** is already on your wishlist (♥ ${result.wishlistCount}).`
        : `Added **${result.character.name}** to your wishlist (♥ ${result.wishlistCount} wishlists).`
    );
    return;
  }

  // Remove from Wishlist
  if (cmd.startsWith("k!wl remove ") || cmd.startsWith("k!wlr ")) {
    const query = raw.replace(/^k!(?:wl remove|wlr)\s+/i, "");
    const result = removeFromWishlist(db, message.author.id, query);
    if (!result.ok) {
      await message.reply(
        result.reason === "not_in_wishlist"
          ? "That character is not on your wishlist."
          : `No character matching \`${query}\` found.`
      );
      return;
    }
    await message.reply(
      `Removed **${result.character.name}** from your wishlist (♥ ${result.wishlistCount} wishlists).`
    );
  }
});

const discordToken = process.env.DISCORD_TOKEN?.trim();
if (discordToken) {
  client.login(discordToken).catch((err) => {
    console.error("Discord login failed:", err instanceof Error ? err.message : err);
  });
} else {
  console.log("DISCORD_TOKEN not set — running local web console without Discord gateway.");
}

function shutdown() {
  webServer.close(() => {
    client.destroy();
    process.exit(0);
  });
  webServer.closeAllConnections();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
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
import { DropCard, renderDropImage } from "./render";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

function generateCode(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function ensureUser(userId: string) {
  db.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (?)").run(userId);
}

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Kagera is online as ${readyClient.user.tag}`);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;
  const cmd = message.content.trim().toLowerCase();

  if (cmd === "k!ping") {
    await message.reply("Kagera is online and ready.");
    return;
  }

  // 3-Card Drop
  if (cmd === "k!d") {
    ensureUser(message.author.id);

    const picked = db
      .prepare("SELECT id, name, series, total_prints FROM characters ORDER BY RANDOM() LIMIT 3")
      .all() as { id: number; name: string; series: string; total_prints: number }[];

    const dropCards: DropCard[] = picked.map((char) => {
      const nextPrint = char.total_prints + 1;
      db.prepare("UPDATE characters SET total_prints = ? WHERE id = ?").run(nextPrint, char.id);
      return {
        characterId: char.id,
        name: char.name,
        series: char.series,
        printNumber: nextPrint,
        condition: Math.floor(Math.random() * 5),
        code: generateCode(),
      };
    });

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

    const dropMsg = await message.reply({
      content: `${message.author} is dropping 3 cards!`,
      files: [attachment],
      components: [buildRow()],
    });

    const collector = dropMsg.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 60_000,
    });

    collector.on("collect", async (interaction) => {
      const idx = Number(interaction.customId.split("_")[1]);
      if (claimed.has(idx)) {
        await interaction.reply({ content: "That card was already claimed.", ephemeral: true });
        return;
      }

      claimed.add(idx);
      ensureUser(interaction.user.id);
      const card = dropCards[idx];

      db.prepare(
        "INSERT INTO cards (code, character_id, owner_id, print_number, condition, dropped_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(card.code, card.characterId, interaction.user.id, card.printNumber, card.condition, Date.now());

      await interaction.update({ components: [buildRow()] });
      await interaction.followUp(
        `${interaction.user} took **${card.name}** (#${card.printNumber}) — \`${card.code}\``
      );
    });

    collector.on("end", async () => {
      await dropMsg.edit({ components: [buildRow(true)] }).catch(() => {});
    });
    return;
  }

  // View Collection
  if (cmd === "k!c") {
    const rows = db
      .prepare(
        `SELECT c.code, c.print_number, c.condition, ch.name, ch.series
         FROM cards c
         JOIN characters ch ON c.character_id = ch.id
         WHERE c.owner_id = ?
         ORDER BY c.dropped_at DESC
         LIMIT 10`
      )
      .all(message.author.id) as {
      code: string;
      print_number: number;
      condition: number;
      name: string;
      series: string;
    }[];

    if (rows.length === 0) {
      await message.reply("Your collection is empty. Use `k!d` to drop cards!");
      return;
    }

    const lines = rows.map(
      (r) => `\`${r.code}\` · **${r.name}** (#${r.print_number}) — *${r.series}*`
    );
    await message.reply(`**${message.author.username}'s Collection**\n${lines.join("\n")}`);
  }
});

client.login(process.env.DISCORD_TOKEN);
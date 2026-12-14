import "dotenv/config";
import { Client, Events, GatewayIntentBits, REST, Routes } from "discord.js";
import { getSharedKageraDatabase } from "../src/server/db";
import { SLASH_COMMANDS } from "../src/server/discordHandlers";
import {
  configureDiscordNetworkDefaults,
  createDiscordRestAgent,
  loginDiscordWithRetry,
  resolveDiscordNetworkConfig,
} from "../src/server/discordNetwork";
import {
  checkOrganizerPermissions,
  organizeKageraServer,
} from "../src/server/serverOrganizer";

async function run(): Promise<void> {
  const token = process.env.DISCORD_TOKEN?.trim();
  if (!token) {
    console.error("Missing DISCORD_TOKEN in .env — cannot connect to Discord.");
    process.exit(1);
  }

  const targetGuildArg = process.argv[2]?.trim() || process.env.DISCORD_GUILD_ID?.trim() || "";
  const db = getSharedKageraDatabase();

  const networkConfig = resolveDiscordNetworkConfig();
  configureDiscordNetworkDefaults(networkConfig);
  const restAgent = createDiscordRestAgent(networkConfig);
  const restOptions = {
    timeout: networkConfig.connectTimeoutMs,
    retries: networkConfig.restRetries,
    agent: restAgent,
  };

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
    rest: {
      timeout: restOptions.timeout,
      retries: restOptions.retries,
      // @ts-expect-error undici Dispatcher is supported at runtime by @discordjs/rest
      agent: restOptions.agent,
    },
  });

  await new Promise<void>((resolve, reject) => {
    client.once(Events.ClientReady, async (readyClient) => {
      try {
        console.log(`Connected as ${readyClient.user.tag}`);

        // Always sync the latest 38 slash commands (including /announce, /welcome, /setup-server)
        const rest = new REST({
          version: "10",
          timeout: restOptions.timeout,
          retries: restOptions.retries,
          // @ts-expect-error undici Dispatcher is supported at runtime by @discordjs/rest
          agent: restOptions.agent,
        }).setToken(token);

        const guild = targetGuildArg
          ? await readyClient.guilds.fetch(targetGuildArg).catch(() => null)
          : readyClient.guilds.cache.first() ?? null;

        if (!guild) {
          console.error(
            targetGuildArg
              ? `Bot is not in guild ${targetGuildArg}.`
              : "Bot is not currently in any Discord server."
          );
          process.exitCode = 1;
          resolve();
          return;
        }

        await rest.put(Routes.applicationGuildCommands(readyClient.application.id, guild.id), {
          body: SLASH_COMMANDS,
        });
        console.log(`Synced ${SLASH_COMMANDS.length} slash commands to "${guild.name}" (${guild.id}).`);

        const permCheck = checkOrganizerPermissions(guild);
        if (!permCheck.ok) {
          console.error(
            `\nCannot organize "${guild.name}" yet — missing permissions: ${permCheck.missing.join(", ")}`
          );
          console.error(
            "Enable Administrator (or Manage Channels + Manage Roles) on the Kagera role in Server Settings -> Roles, then re-run: npm run organize-server"
          );
          process.exitCode = 2;
          resolve();
          return;
        }

        const report = await organizeKageraServer(guild, db, {
          includeStarterMessages: true,
        });

        console.log(`\nSuccessfully organized "${report.guildName}" (${report.guildId})!`);
        console.log(`  Roles created:      ${report.rolesCreated.join(", ") || "(none)"}`);
        console.log(`  Roles reused:       ${report.rolesReused.join(", ") || "(none)"}`);
        console.log(`  Categories created: ${report.categoriesCreated.join(" | ") || "(none)"}`);
        console.log(`  Categories renamed: ${report.categoriesRenamed.join(" | ") || "(none)"}`);
        console.log(`  Channels created:   ${report.channelsCreated.join(", ") || "(none)"}`);
        console.log(`  Channels moved:     ${report.channelsMoved.join(", ") || "(none)"}`);
        console.log(
          `  Starter embeds:     ${report.starterMessagesPosted.join(", ") || "(already present)"}`
        );
        console.log(`  Saved welcome ch:   ${report.settings.welcomeChannelId ?? "none"}`);
        console.log(`  Saved announce ch:  ${report.settings.announcementChannelId ?? "none"}`);
        console.log(`  Saved auto-role:    ${report.settings.autoRoleId ?? "none"}`);
        if (report.warnings.length > 0) {
          console.warn("  Warnings:");
          for (const w of report.warnings) console.warn(`   - ${w}`);
        }
        resolve();
      } catch (err) {
        reject(err);
      }
    });

    void loginDiscordWithRetry(() => client.login(token)).catch(reject);
  }).finally(() => {
    client.destroy();
    try {
      db.close();
    } catch {
      // ignore
    }
  });
}

run().catch((err) => {
  console.error("Failed to organize Discord server:", err);
  process.exit(1);
});

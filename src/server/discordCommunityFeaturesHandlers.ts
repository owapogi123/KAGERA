import fs from "node:fs";
import path from "node:path";
import { EmbedBuilder } from "discord.js";
import { renderSingleCardPng } from "../render";
import { getCharacterById } from "../web/data/characters";
import { AURAS, FRAMES, getMorphById } from "../web/data/cosmetics";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
  DiscordSelectMenuResult,
  DiscordSelectMenuSpec,
} from "./discordHandlers";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  getCardByCode,
  getEffectiveRosterConfig,
  getItemQty,
} from "./economyService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import { assertCardTransferable, swapCardCosmeticsTx } from "./socialService";
import {
  DROP_PARTY_COST_GOLD,
  DROP_PARTY_GOLD_BONUS,
  type GiveawayRecord,
  type SettledGiveawayReport,
  cancelGiveawayTx,
  createGiveawayTx,
  executeRainTx,
  formatGiveawayPrizeLabel,
  getActiveDropParty,
  getRecentChannelChatters,
  joinGiveawayTx,
  parseGiveawayDurationMs,
  startDropPartyTx,
} from "./giveawayRainService";
import {
  MAX_PROFILE_BIO_LENGTH,
  PROFILE_THEMES,
  type PrivacyCategory,
  type UserPrivacySettings,
  buyOrEquipProfileThemeTx,
  claimCompletedCodexSeriesTx,
  claimTesterChristmasGiftTx,
  equipUserTitleTx,
  getUserCodexOverview,
  getUserCodexSeriesDetail,
  getUserPrivacySettings,
  getUserProfileCustomization,
  setAllUserPrivacyTx,
  setUserProfileBioTx,
  syncAndListUserTitlesTx,
  toggleUserPrivacyTx,
} from "./codexProfileService";

export const GIVEAWAY_BUTTON_PREFIX = "kgr_gw";
export const CODEX_CLAIM_BUTTON_PREFIX = "kgr_cdx";
export const SWAP_BUTTON_PREFIX = "kgr_swap";
export const PRIVACY_BUTTON_PREFIX = "kgr_priv";
export const TITLE_SELECT_PREFIX = "kagera_title_select";
export const THEME_SELECT_PREFIX = "kagera_theme_select";

const COLOR_PRIMARY = 0xd9383a;
const COLOR_GOLD = 0xe6c267;
const COLOR_MINT = 0x52d6a0;
const COLOR_ERROR = 0xc92a2a;

function errReply(title: string, description: string): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder().setColor(COLOR_ERROR).setTitle(title).setDescription(description),
  };
}

function formatMention(userId: string): string {
  if (userId === DEFAULT_PLAYER_ID) return "Web Studio";
  return /^\d{15,22}$/.test(userId) ? `<@${userId}>` : `**${userId}**`;
}

// ===========================================================================
// 1. INTERACTIVE GIVEAWAYS (`kgiveaway` / `kgw` / `/giveaway`)
// ===========================================================================

function parsePrizeToken(token: string): { cardCode?: string; gold?: number; tickets?: number } {
  const clean = token.trim();
  const goldMatch = /^(\d+)\s*(g|gold)$/i.exec(clean);
  if (goldMatch) {
    return { gold: Number.parseInt(goldMatch[1], 10) };
  }
  const ticketMatch = /^(\d+)\s*(t|ticket|tickets)$/i.exec(clean);
  if (ticketMatch) {
    return { tickets: Number.parseInt(ticketMatch[1], 10) };
  }
  return { cardCode: clean };
}

export function buildGiveawayReply(gw: GiveawayRecord): DiscordCommandReply {
  const prizeLabel = formatGiveawayPrizeLabel(gw);
  const endsSec = Math.floor(gw.endsAt / 1000);
  const isActive = gw.status === "active";

  const lines = [
    `Prize: ${prizeLabel}`,
    `Host: ${formatMention(gw.hostId)}`,
    isActive
      ? `Ends: <t:${endsSec}:R> · Entries: **${gw.entryCount}**`
      : gw.status === "completed" && gw.winnerId
        ? `Winner: ${formatMention(gw.winnerId)} (from **${gw.entryCount}** entr${gw.entryCount === 1 ? "y" : "ies"})`
        : gw.status === "cancelled"
          ? "Status: **Cancelled** (refunded to host)"
          : "Status: **Ended** (no entries — refunded to host)",
  ];

  const embed = new EmbedBuilder()
    .setColor(isActive ? COLOR_GOLD : gw.status === "completed" ? COLOR_MINT : COLOR_PRIMARY)
    .setTitle(isActive ? "Giveaway" : "Giveaway · Ended")
    .setDescription(lines.join("\n"))
    .setFooter({ text: gw.id });

  const buttons: DiscordButtonSpec[] | undefined = isActive
    ? [
        {
          customId: `${GIVEAWAY_BUTTON_PREFIX}:join:${gw.id}`,
          label: `Join Giveaway (${gw.entryCount})`,
          disabled: false,
          style: "primary",
        },
        {
          customId: `${GIVEAWAY_BUTTON_PREFIX}:cancel:${gw.id}`,
          label: "Cancel",
          disabled: false,
          style: "danger",
        },
      ]
    : undefined;

  return { embed, buttons };
}

export function buildSettledGiveawayEmbed(report: SettledGiveawayReport): EmbedBuilder {
  const gw = report.giveaway;
  if (report.status === "completed" && report.winnerId) {
    return new EmbedBuilder()
      .setColor(COLOR_MINT)
      .setTitle("Giveaway Winner Drawn!")
      .setDescription(
        `${formatMention(report.winnerId)} won ${report.prizeLabel} hosted by ${formatMention(gw.hostId)}! (${report.entryCount} entr${report.entryCount === 1 ? "y" : "ies"})`
      )
      .setFooter({ text: `ID: ${gw.id}` });
  }
  return new EmbedBuilder()
    .setColor(COLOR_PRIMARY)
    .setTitle("Giveaway Ended · No Entries")
    .setDescription(
      `No one entered ${formatMention(gw.hostId)}'s giveaway for ${report.prizeLabel}. Prize was returned to the host.`
    )
    .setFooter({ text: `ID: ${gw.id}` });
}

export function handleGiveawayCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  options: { guildId?: string | null; channelId?: string | null; now?: number } = {}
): DiscordCommandReply & { giveawayId?: string } {
  const now = options.now ?? Date.now();
  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return errReply(
      "Host a Giveaway",
      "Usage: `kgiveaway <cardCode | 5000g | 5t> [duration]`\nExamples: `kgiveaway k7m 10m` · `kgiveaway 2000g 1h` · `kgiveaway 5t 30m`"
    );
  }

  try {
    const prize = parsePrizeToken(tokens[0]);
    const durationMs = tokens[1] ? parseGiveawayDurationMs(tokens[1]) : undefined;
    const gw = createGiveawayTx(
      db,
      userId,
      {
        ...prize,
        durationMs,
        guildId: options.guildId ?? null,
        channelId: options.channelId ?? null,
      },
      now
    );
    return {
      ...buildGiveawayReply(gw),
      giveawayId: gw.id,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errReply("Giveaway Unavailable", err.message);
    }
    throw err;
  }
}

export function handleGiveawayButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult & { feedbackMessage?: string } {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== GIVEAWAY_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid giveaway button." };
  }
  const [, action, giveawayId] = parts;

  try {
    if (action === "join") {
      const res = joinGiveawayTx(db, giveawayId, actorUserId, now);
      return {
        ok: true,
        reply: buildGiveawayReply(res.giveaway),
        feedbackMessage: res.alreadyEntered
          ? `You're already entered in this giveaway (**${res.giveaway.entryCount}** entries).`
          : `You entered the giveaway! (**${res.giveaway.entryCount}** total entries)`,
      };
    }
    if (action === "cancel") {
      const gw = cancelGiveawayTx(db, giveawayId, actorUserId, now);
      return {
        ok: true,
        reply: buildGiveawayReply(gw),
      };
    }
    return { ok: false, ephemeralMessage: "Unknown giveaway action." };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ===========================================================================
// 2. SERIES COMPLETION CODEX (`kcodex` / `kseries` / `/codex`)
// ===========================================================================

export function handleCodexCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = "",
  options: { now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const trimmed = rawQuery.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "claim") {
    const res = claimCompletedCodexSeriesTx(db, userId, now);
    if (res.claimedSeries.length === 0) {
      return errReply(
        "No Rewards Ready",
        "You have no unclaimed completed series yet. Run `kcodex` to track your progress."
      );
    }
    const rewardParts = [
      `**+${res.totalGold.toLocaleString()} Gold**`,
      res.totalInkEssence > 0 ? `**+${res.totalInkEssence} Ink Essence**` : "",
      res.totalDust > 0 ? `**+${res.totalDust} Star Dust**` : "",
      res.totalGlassStars > 0 ? `**+${res.totalGlassStars} Glass Star${res.totalGlassStars === 1 ? "" : "s"}**` : "",
    ].filter(Boolean);
    const titleLines = res.claimedSeries.map((c) => `• **${c.series}** — *${c.title}*`);
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_MINT)
        .setTitle(`Codex Claimed (${res.claimedSeries.length})`)
        .setDescription(`${rewardParts.join(" · ")}\n\n${titleLines.join("\n")}`),
    };
  }

  if (trimmed.length > 0) {
    const detail = getUserCodexSeriesDetail(db, userId, trimmed);
    if (!detail) {
      return errReply(
        "Series Not Found",
        `No anime/manga series matched \`${trimmed}\`. Try \`kcodex jjk\`, \`kcodex chainsaw man\`, or \`kcodex\`.`
      );
    }
    const pct = Math.round((detail.ownedCount / Math.max(1, detail.totalCount)) * 100);
    const shown = detail.characters.slice(0, 18);
    const charLines = shown.map((c) => `${c.owned ? "✓" : "○"} ${c.owned ? `**${c.name}**` : c.name}`);
    if (detail.characters.length > shown.length) {
      charLines.push(`*…and ${detail.characters.length - shown.length} more characters*`);
    }
    const rewardSummary = [
      `${detail.reward.gold.toLocaleString()}g`,
      `${detail.reward.inkEssence} Ink`,
      `${detail.reward.dust} Dust`,
      detail.reward.glassStars > 0 ? `${detail.reward.glassStars} Glass Star${detail.reward.glassStars === 1 ? "" : "s"}` : "",
      `*${detail.reward.title}*`,
    ]
      .filter(Boolean)
      .join(" · ");

    const statusLine = detail.claimed
      ? "Status: **Completed & Claimed**"
      : detail.completed
        ? "Status: **Completed — Ready to Claim!**"
        : `Reward: ${rewardSummary}`;

    const buttons: DiscordButtonSpec[] | undefined =
      detail.completed && !detail.claimed
        ? [
            {
              customId: `${CODEX_CLAIM_BUTTON_PREFIX}:${userId}:claim`,
              label: "Claim Series Reward",
              disabled: false,
              style: "success",
            },
          ]
        : undefined;

    return {
      embed: new EmbedBuilder()
        .setColor(detail.completed ? COLOR_MINT : COLOR_GOLD)
        .setTitle(`Series Codex · ${detail.series}`)
        .setDescription(
          `Progress: **${detail.ownedCount}/${detail.totalCount}** (${pct}%)\n${statusLine}\n\n${charLines.join("\n")}`
        ),
      buttons,
    };
  }

  const overview = getUserCodexOverview(db, userId);
  const lines: string[] = [
    `Completed Series: **${overview.completedSeries}** / **${overview.totalSeries}**`,
  ];

  if (overview.unclaimedCompleted.length > 0) {
    lines.push(
      "",
      `**Ready to Claim (${overview.unclaimedCompleted.length})**`,
      ...overview.unclaimedCompleted
        .slice(0, 5)
        .map((s) => `• **${s.series}** (${s.ownedCount}/${s.totalCount}) → ${s.reward.gold}g · ${s.reward.inkEssence} Ink · ${s.reward.dust} Dust`)
    );
  }

  if (overview.inProgress.length > 0) {
    lines.push(
      "",
      "**Closest to Completion**",
      ...overview.inProgress.slice(0, 8).map((s) => {
        const pct = Math.round((s.ownedCount / s.totalCount) * 100);
        return `• **${s.series}** — **${s.ownedCount}/${s.totalCount}** (${pct}%)`;
      })
    );
  } else if (overview.completedList.length === 0) {
    lines.push("", "Start collecting cards with `kd` to fill your Series Codex!");
  }

  const buttons: DiscordButtonSpec[] | undefined =
    overview.unclaimedCompleted.length > 0
      ? [
          {
            customId: `${CODEX_CLAIM_BUTTON_PREFIX}:${userId}:claim`,
            label: `Claim ${overview.unclaimedCompleted.length} Series Reward${overview.unclaimedCompleted.length === 1 ? "" : "s"}`,
            disabled: false,
            style: "success",
          },
        ]
      : undefined;

  return {
    embed: new EmbedBuilder()
      .setColor(overview.unclaimedCompleted.length > 0 ? COLOR_MINT : COLOR_GOLD)
      .setTitle("Series Completion Codex")
      .setDescription(lines.join("\n"))
      .setFooter({ text: "Run kcodex <series> to inspect missing characters" }),
    buttons,
  };
}

export function handleCodexClaimButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== CODEX_CLAIM_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid codex button." };
  }
  const [, ownerId] = parts;
  if (actorUserId !== ownerId) {
    return { ok: false, ephemeralMessage: "Run `kcodex` to claim your own series rewards." };
  }
  return {
    ok: true,
    reply: handleCodexCommand(db, actorUserId, "claim", { now }),
  };
}

// ===========================================================================
// 3. PROFILE TITLES, BIOS & HEIRLOOM THEMES (`ktitle`, `kbio`, `ktheme`)
// ===========================================================================

export function handleTitleCommand(
  db: KageraDatabase,
  userId: string,
  rawArg: string = "",
  options: { isServerBooster?: boolean; isTesterRole?: boolean; now?: number } = {}
): DiscordCommandReply {
  const trimmed = rawArg.trim();
  if (trimmed) {
    try {
      const res = equipUserTitleTx(db, userId, trimmed, options);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_MINT)
          .setTitle("Collector Title Updated")
          .setDescription(
            res.activeTitle
              ? `Equipped title: **✦ ${res.activeTitle}** (shown on \`kprofile\` and \`kui\`).`
              : "Cleared your equipped collector title."
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Title Unavailable", err.message);
      throw err;
    }
  }

  const synced = syncAndListUserTitlesTx(db, userId, options);
  if (synced.titles.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle("Collector Titles")
        .setDescription(
          "No titles unlocked yet.\nUnlock titles by winning weekly races (`kevent`), completing an anime series (`kcodex`), collecting 10+ cards, or boosting the server!"
        ),
    };
  }

  const lines = [
    `Equipped: **${synced.activeTitle ? `✦ ${synced.activeTitle}` : "None"}**`,
    "",
    ...synced.titles
      .slice(0, 15)
      .map(
        (t, idx) =>
          `\`${idx + 1}.\` ${t.title === synced.activeTitle ? "✓ " : ""}**${t.title}**`
      ),
  ];

  const selectMenu: DiscordSelectMenuSpec = {
    customId: `${TITLE_SELECT_PREFIX}:${userId}`,
    placeholder: "Select a title to equip...",
    options: [
      ...synced.titles.slice(0, 24).map((t) => ({
        label: t.title.slice(0, 100),
        value: t.title.slice(0, 100),
        description: t.title === synced.activeTitle ? "Currently equipped" : "Equip this title",
      })),
      {
        label: "Clear Title",
        value: "__clear__",
        description: "Remove equipped title from profile",
      },
    ],
  };

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle("Collector Titles")
      .setDescription(lines.join("\n"))
      .setFooter({ text: "Pick from the menu or run ktitle <name | clear>" }),
    selectMenu,
  };
}

export function handleTitleSelectMenu(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  selectedValue: string,
  options: { isServerBooster?: boolean; isTesterRole?: boolean; now?: number } = {}
): DiscordSelectMenuResult {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== TITLE_SELECT_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid title selector." };
  }
  if (actorUserId !== parts[1]) {
    return { ok: false, ephemeralMessage: "Run `ktitle` to change your own title." };
  }
  try {
    const query = selectedValue === "__clear__" ? "clear" : selectedValue;
    const res = equipUserTitleTx(db, actorUserId, query, options);
    return {
      ok: true,
      embed: new EmbedBuilder()
        .setColor(COLOR_MINT)
        .setTitle("Collector Title Updated")
        .setDescription(
          res.activeTitle
            ? `Equipped title: **✦ ${res.activeTitle}** (shown on \`kprofile\` and \`kui\`).`
            : "Cleared your equipped collector title."
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function handleTesterGiftCommand(
  db: KageraDatabase,
  userId: string,
  options: { isTesterRole?: boolean; prefix?: string; now?: number } = {}
): DiscordCommandReply {
  const p = options.prefix ?? "k";
  try {
    const res = claimTesterChristmasGiftTx(db, userId, {
      isTesterRole: options.isTesterRole,
      now: options.now,
    });
    const frameFilePath = path.resolve(process.cwd(), "public", "frames", "lim_arcane_jinx.png");
    const hasPreview = fs.existsSync(frameFilePath);
    const attachment = hasPreview
      ? { filename: "arcane_jinx_frame.png", buffer: fs.readFileSync(frameFilePath) }
      : undefined;

    const embed = new EmbedBuilder()
      .setColor(0xf72585)
      .setTitle(
        res.alreadyClaimed
          ? "✦ Arcane · Jinx — Tester Vault"
          : "✦ Advance Christmas Gift Claimed"
      )
      .setDescription(
        res.alreadyClaimed
          ? [
              `You already claimed your exclusive **Tester** Advance Christmas gift.`,
              `Frame: **${res.frameName}**`,
              `Title: **✦ ${res.title}**`,
              ``,
              `Equip with \`${p}useframe <code> jinx\` & \`${p}title\`.`,
            ].join("\n")
          : [
              `Thank you for testing **KAGERA** early — here is your unobtainable Advance Christmas reward:`,
              ``,
              `**Super Limited Frame:** ${res.frameName}`,
              `**Limited Title:** ✦ ${res.title}${res.autoEquippedTitle ? " *(equipped)*" : ""}`,
              ``,
              `Equip frame: \`${p}useframe <code> jinx\` · Switch title: \`${p}title\``,
            ].join("\n")
      )
      .setFooter({ text: "Tester Exclusive · Never sold in Shop or Relics" });

    if (hasPreview) {
      embed.setImage("attachment://arcane_jinx_frame.png");
    }

    return { embed, attachment };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errReply("Tester Exclusive", err.message);
    }
    throw err;
  }
}

export function handleBioCommand(
  db: KageraDatabase,
  userId: string,
  rawBio: string = "",
  now: number = Date.now()
): DiscordCommandReply {
  if (!rawBio.trim()) {
    const custom = getUserProfileCustomization(db, userId);
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle("Collector Motto")
        .setDescription(
          `Current Bio: ${custom.bio ? `*“${custom.bio}”*` : "None"}\nSet with \`kbio <text>\` (max ${MAX_PROFILE_BIO_LENGTH} chars) or \`kbio clear\`.`
        ),
    };
  }
  try {
    const res = setUserProfileBioTx(db, userId, rawBio, now);
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_MINT)
        .setTitle("Collector Motto Updated")
        .setDescription(
          res.bio
            ? `Bio set to *“${res.bio}”* — run \`kprofile\` to see it live!`
            : "Cleared your collector bio."
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Bio Too Long", err.message);
    throw err;
  }
}

export function handleProfileThemeCommand(
  db: KageraDatabase,
  userId: string,
  rawArg: string = "",
  options: { now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const trimmed = rawArg.trim();

  if (trimmed) {
    const payWithGems = /\bgems?\b/i.test(trimmed);
    const cleanedQuery = trimmed.replace(/\bgems?\b/gi, "").trim();
    try {
      const res = buyOrEquipProfileThemeTx(db, userId, cleanedQuery, { payWithGems, now });
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_MINT)
          .setTitle(`Profile Theme · ${res.theme.name}`)
          .setDescription(
            res.purchased
              ? `Unlocked & equipped **${res.theme.name}** (${res.paidLabel}). Run \`kprofile\` to see it!`
              : `Equipped **${res.theme.name}**. Run \`kprofile\` to view your updated card!`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Theme Unavailable", err.message);
      throw err;
    }
  }

  const custom = getUserProfileCustomization(db, userId);
  const unlockedSet = new Set(custom.unlockedThemeIds);
    const lines = PROFILE_THEMES.map((t) => {
      const isActive = t.id === custom.activeTheme.id;
      const isOwned = unlockedSet.has(t.id);
      const priceTag = isActive
        ? "**Equipped**"
        : isOwned
          ? "Owned"
          : t.costGems
            ? `**${t.costGold.toLocaleString()} Gold** / **${t.costGems} Gems**`
            : `**${t.costGold.toLocaleString()} Gold**`;
      return `• **${t.name}** — ${priceTag}`;
    });

    const selectMenu: DiscordSelectMenuSpec = {
      customId: `${THEME_SELECT_PREFIX}:${userId}`,
      placeholder: "Choose a profile theme...",
      options: PROFILE_THEMES.map((t) => {
        const owned = unlockedSet.has(t.id);
        return {
          label: t.name,
          value: t.id,
          description:
            t.id === custom.activeTheme.id
              ? "Equipped"
              : owned
                ? "Owned"
                : `${t.costGold.toLocaleString()} Gold`,
        };
      }),
    };

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Profile Themes")
        .setDescription(lines.join("\n")),
      selectMenu,
    };
}

export function handleProfileThemeSelectMenu(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  selectedThemeId: string,
  now: number = Date.now()
): DiscordSelectMenuResult {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== THEME_SELECT_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid theme selector." };
  }
  if (actorUserId !== parts[1]) {
    return { ok: false, ephemeralMessage: "Run `ktheme` to customize your own profile." };
  }
  try {
    const res = buyOrEquipProfileThemeTx(db, actorUserId, selectedThemeId, { now });
    return {
      ok: true,
      embed: new EmbedBuilder()
        .setColor(COLOR_MINT)
        .setTitle(`Profile Theme · ${res.theme.name}`)
        .setDescription(
          res.purchased
            ? `Unlocked & equipped **${res.theme.name}** (${res.paidLabel}). Run \`kprofile\` to see it!`
            : `Equipped **${res.theme.name}**. Run \`kprofile\` to view your card!`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ===========================================================================
// 4. SERVER RAIN & DROP PARTIES (`krain` / `kparty` / `/rain`)
// ===========================================================================

export function handleRainCommand(
  db: KageraDatabase,
  userId: string,
  rawArg: string = "",
  options: {
    guildId?: string | null;
    channelId?: string | null;
    isAdmin?: boolean;
    now?: number;
  } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const trimmed = rawArg.trim();
  const lower = trimmed.toLowerCase();

  if (!trimmed) {
    const activeParty = getActiveDropParty(db, options.guildId ?? null, now);
    const partyStatus = activeParty
      ? `\n\n**Drop Party:** LIVE · Ends <t:${Math.floor(activeParty.endsAt / 1000)}:R>`
      : "";
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Rain & Drop Party")
        .setDescription(
          `• \`krain 1000g\` / \`krain 5t\` — Split across recent chatters\n• \`krain party\` — 30m Drop Party (${DROP_PARTY_COST_GOLD.toLocaleString()}g)${partyStatus}`
        ),
    };
  }

  if (lower === "party" || lower === "dropparty" || lower === "start") {
    try {
      const party = startDropPartyTx(db, options.guildId ?? "global", userId, {
        channelId: options.channelId ?? null,
        freeForAdmin: Boolean(options.isAdmin),
        now,
      });
      const endsSec = Math.floor(party.endsAt / 1000);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_MINT)
          .setTitle("Drop Party Live")
          .setDescription(
            `Started by ${formatMention(userId)} · Ends <t:${endsSec}:R>\n+100% Wishlist Luck · +${DROP_PARTY_GOLD_BONUS} Gold per \`kd\``
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Drop Party Unavailable", err.message);
      throw err;
    }
  }

  const parsed = parsePrizeToken(trimmed.split(/\s+/)[0] ?? "");
  if (parsed.cardCode && !parsed.gold && !parsed.tickets) {
    // Allow plain number as Gold (e.g., `krain 500`)
    if (/^\d+$/.test(parsed.cardCode)) {
      parsed.gold = Number.parseInt(parsed.cardCode, 10);
      delete parsed.cardCode;
    } else {
      return errReply(
        "Invalid Rain Amount",
        "Specify Gold (`krain 1000g`), Drop Tickets (`krain 5t`), or `krain party`."
      );
    }
  }

  const channelId = options.channelId ?? "";
  const candidates = getRecentChannelChatters(channelId, userId, 10, now);

  try {
    const res = executeRainTx(
      db,
      userId,
      candidates,
      { gold: parsed.gold, tickets: parsed.tickets },
      now
    );
    const unit = res.kind === "tickets" ? (res.perRecipient === 1 ? "Ticket" : "Tickets") : "Gold";
    const totalUnit = res.kind === "tickets" ? "Drop Tickets" : "Gold";
    const mentions = res.recipients.map((id) => formatMention(id)).join(" ");
    return {
      content: mentions,
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Make It Rain!")
        .setDescription(
          `${formatMention(userId)} rained **${res.totalDistributed.toLocaleString()} ${totalUnit}** across **${res.recipients.length}** active chatter${res.recipients.length === 1 ? "" : "s"} (**+${res.perRecipient.toLocaleString()} ${unit}** each)!`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Rain Unavailable", err.message);
    throw err;
  }
}

// ===========================================================================
// 5. CARD COSMETIC TRANSFER / SWAP (`kswap <fromCode> <toCode>` / `/swap`)
// ===========================================================================

function describeCardCosmetics(card: {
  cosmetics: { frame: string; morph: string; aura: string };
}): string {
  const parts: string[] = [];
  if (card.cosmetics.frame !== "common_silver") {
    const f = FRAMES.find((x) => x.id === card.cosmetics.frame);
    parts.push(`Frame: **${f?.name ?? card.cosmetics.frame}**`);
  }
  if (card.cosmetics.morph !== "default_silver") {
    const m = getMorphById(card.cosmetics.morph);
    parts.push(`Morph: **${m?.name ?? card.cosmetics.morph}**`);
  }
  if (card.cosmetics.aura !== "none") {
    const a = AURAS.find((x) => x.id === card.cosmetics.aura);
    parts.push(`Glow: **${a?.name ?? card.cosmetics.aura}**`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Base (No cosmetics)";
}

export async function handleSwapCommand(
  db: KageraDatabase,
  userId: string,
  rawFromCode: string,
  rawToCode: string,
  options: { allowRemoteAutoFetch?: boolean; prefix?: string } = {}
): Promise<DiscordCommandReply> {
  const fromClean = rawFromCode.trim();
  const toClean = rawToCode.trim();
  const prefix = options.prefix ?? "k";

  if (!fromClean || !toClean) {
    return errReply(
      "Card Cosmetic Swap",
      `Usage: \`${prefix}swap <fromCode> <toCode>\`\nTransfers/swaps Frame, Morph, and Glow between two of your cards (**1× Swap Orb**).`
    );
  }
  if (fromClean.toLowerCase() === toClean.toLowerCase()) {
    return errReply("Invalid Swap", "Pick two different card codes.");
  }

  try {
    assertCardTransferable(db, fromClean, userId);
    assertCardTransferable(db, toClean, userId);
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Swap Blocked", err.message);
    throw err;
  }

  const fromLookup = getCardByCode(db, fromClean)!;
  const toLookup = getCardByCode(db, toClean)!;

  const hasAny =
    fromLookup.card.frameInstanceId !== null ||
    toLookup.card.frameInstanceId !== null ||
    fromLookup.card.auraInstanceId !== null ||
    toLookup.card.auraInstanceId !== null ||
    fromLookup.card.cosmetics.morph !== "default_silver" ||
    toLookup.card.cosmetics.morph !== "default_silver";

  if (!hasAny) {
    return errReply(
      "Nothing to Swap",
      `Neither \`[${fromLookup.card.code}]\` nor \`[${toLookup.card.code}]\` has a custom Frame, Morph, or Glow.`
    );
  }

  const orbs = getItemQty(db, userId, "swap_orb");
  if (orbs < 1) {
    return errReply(
      "Swap Orb Required",
      `Swapping card cosmetics costs **1× Swap Orb** (you own **0**). Craft one in \`${prefix}shop consumables\`.`
    );
  }

  // Render live preview of destination card wearing the incoming cosmetics!
  const previewCard = {
    ...toLookup.card,
    cosmetics: {
      ...toLookup.card.cosmetics,
      frame: fromLookup.card.cosmetics.frame,
      morph: fromLookup.card.cosmetics.morph,
      aura: fromLookup.card.cosmetics.aura,
    },
  };
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    previewCard.characterId,
    rosterArtUrls,
    rosterArtCrops,
    previewCard.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );
  const pngBuffer = await renderSingleCardPng({
    card: previewCard,
    wishlistCount: toLookup.wishlistCount,
    isWishlisted: toLookup.isOwnerWishlisted,
    artwork: resolved.artwork,
    crop: resolved.crop,
    timeSec: 0.9,
  });
  const filename = `kagera-swap-${fromLookup.card.code}-${toLookup.card.code}.png`;

  const fromCh = getCharacterById(fromLookup.card.characterId);
  const toCh = getCharacterById(toLookup.card.characterId);

  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle("Confirm Cosmetic Swap")
    .setDescription(
      [
        `**${fromCh.name}** \`[${fromLookup.card.code}]\` (#${fromLookup.card.printNumber}) ⇄ **${toCh.name}** \`[${toLookup.card.code}]\` (#${toLookup.card.printNumber})`,
        `Incoming on \`[${toLookup.card.code}]\`: ${describeCardCosmetics(fromLookup.card)}`,
        `Cost: **1× Swap Orb** (you own **${orbs}**)`,
      ].join("\n")
    )
    .setImage(`attachment://${filename}`);

  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${SWAP_BUTTON_PREFIX}:confirm:${userId}:${fromLookup.card.code}:${toLookup.card.code}`,
      label: "Confirm Swap (1 Orb)",
      disabled: false,
      style: "success",
    },
    {
      customId: `${SWAP_BUTTON_PREFIX}:cancel:${userId}:${fromLookup.card.code}:${toLookup.card.code}`,
      label: "Cancel",
      disabled: false,
      style: "secondary",
    },
  ];

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
    buttons,
  };
}

export async function handleSwapButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  options: { allowRemoteAutoFetch?: boolean; now?: number } = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 5 || parts[0] !== SWAP_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid swap confirmation button." };
  }
  const [, action, ownerId, fromCode, toCode] = parts;
  if (actorUserId !== ownerId) {
    return { ok: false, ephemeralMessage: "Only the card owner can confirm this swap." };
  }
  if (action === "cancel") {
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(COLOR_PRIMARY)
          .setTitle("Cosmetic Swap Cancelled")
          .setDescription("No cosmetics or Swap Orbs were changed."),
      },
    };
  }
  if (action !== "confirm") {
    return { ok: false, ephemeralMessage: "Unknown swap action." };
  }

  try {
    const res = swapCardCosmeticsTx(db, actorUserId, fromCode, toCode, options.now ?? Date.now());
    const toLookup = getCardByCode(db, res.toCard.code)!;
    const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, actorUserId);
    const resolved = await resolveAndLoadServerCardArtwork(
      db,
      res.toCard.characterId,
      rosterArtUrls,
      rosterArtCrops,
      res.toCard.customPortraitUrl,
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
    const pngBuffer = await renderSingleCardPng({
      card: res.toCard,
      wishlistCount: toLookup.wishlistCount,
      isWishlisted: toLookup.isOwnerWishlisted,
      artwork: resolved.artwork,
      crop: resolved.crop,
      timeSec: 0.9,
    });
    const filename = `kagera-swapped-${res.toCard.code}.png`;
    const fromCh = getCharacterById(res.fromCard.characterId);
    const toCh = getCharacterById(res.toCard.characterId);

    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(COLOR_MINT)
          .setTitle("Cosmetic Swap Complete")
          .setDescription(
            [
              `Swapped cosmetics between **${fromCh.name}** \`[${res.fromCard.code}]\` and **${toCh.name}** \`[${res.toCard.code}]\`.`,
              `Now on \`[${res.toCard.code}]\`: ${describeCardCosmetics(res.toCard)}`,
            ].join("\n")
          )
          .setImage(`attachment://${filename}`),
        attachment: { buffer: pngBuffer, filename },
      },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ===========================================================================
// 8. PLAYER PRIVACY SETTINGS (`kprivate` / `kprivacy` / `/privacy`)
// ===========================================================================

const PRIVACY_CATEGORY_META: ReadonlyArray<{
  key: PrivacyCategory;
  label: string;
  shortLabel: string;
  hint: string;
  getFlag: (s: UserPrivacySettings) => boolean;
}> = [
  {
    key: "inventory",
    label: "Inventory",
    shortLabel: "Inventory",
    hint: "`kinv` & wallet stats",
    getFlag: (s) => s.hideInventory,
  },
  {
    key: "collection",
    label: "Collection",
    shortLabel: "Collection",
    hint: "`kc` card vault",
    getFlag: (s) => s.hideCollection,
  },
  {
    key: "profile",
    label: "Profile & Rank",
    shortLabel: "Profile",
    hint: "`kui`, `kprofile`, `krank`",
    getFlag: (s) => s.hideProfile,
  },
  {
    key: "wishlist",
    label: "Wishlist",
    shortLabel: "Wishlist",
    hint: "`kwl` characters",
    getFlag: (s) => s.hideWishlist,
  },
  {
    key: "album",
    label: "Showcase Album",
    shortLabel: "Album",
    hint: "`kalbum` 3×3 binder",
    getFlag: (s) => s.hideAlbum,
  },
  {
    key: "leaderboard",
    label: "Leaderboard",
    shortLabel: "Leaderboard",
    hint: "Anonymous on `klb` & `klevels`",
    getFlag: (s) => s.hideLeaderboard,
  },
];

function parsePrivacyCategoryArg(
  raw: string
): PrivacyCategory | "all_private" | "all_public" | null {
  const q = raw.trim().toLowerCase();
  if (!q || q === "view" || q === "status") return null;
  if (q === "all" || q === "on" || q === "lock" || q === "private" || q === "all_private") {
    return "all_private";
  }
  if (q === "off" || q === "none" || q === "public" || q === "unlock" || q === "all_public") {
    return "all_public";
  }
  if (q === "inv" || q === "inventory" || q === "bag" || q === "wallet" || q === "bal") {
    return "inventory";
  }
  if (q === "col" || q === "coll" || q === "collection" || q === "cards" || q === "vault" || q === "c") {
    return "collection";
  }
  if (q === "prof" || q === "profile" || q === "ui" || q === "userinfo" || q === "rank" || q === "level") {
    return "profile";
  }
  if (q === "wl" || q === "wish" || q === "wishlist") {
    return "wishlist";
  }
  if (q === "alb" || q === "album" || q === "binder") {
    return "album";
  }
  if (q === "lb" || q === "top" || q === "leaderboard" || q === "ranks") {
    return "leaderboard";
  }
  return null;
}

function buildPrivacyPanelReply(
  userId: string,
  settings: UserPrivacySettings,
  statusNote?: string
): DiscordCommandReply {
  const privateCount = PRIVACY_CATEGORY_META.filter((m) => m.getFlag(settings)).length;
  const allPrivate = privateCount === PRIVACY_CATEGORY_META.length;
  const allPublic = privateCount === 0;

  const lines = PRIVACY_CATEGORY_META.map((m) => {
    const isPriv = m.getFlag(settings);
    const icon = isPriv ? "🔒" : "🔓";
    const state = isPriv ? "**Private**" : "Public";
    return `${icon} **${m.label}** — ${state} · ${m.hint}`;
  });

  const makeToggleBtn = (cat: PrivacyCategory): DiscordButtonSpec => {
    const meta = PRIVACY_CATEGORY_META.find((m) => m.key === cat)!;
    const isPriv = meta.getFlag(settings);
    return {
      customId: `${PRIVACY_BUTTON_PREFIX}:${userId}:${cat}`,
      label: `${isPriv ? "🔒" : "🔓"} ${meta.shortLabel}`,
      disabled: false,
      style: isPriv ? "primary" : "secondary",
    };
  };

  const row1: DiscordButtonSpec[] = [
    makeToggleBtn("inventory"),
    makeToggleBtn("collection"),
    makeToggleBtn("profile"),
    makeToggleBtn("wishlist"),
  ];
  const row2: DiscordButtonSpec[] = [
    makeToggleBtn("album"),
    makeToggleBtn("leaderboard"),
    {
      customId: `${PRIVACY_BUTTON_PREFIX}:${userId}:all_private`,
      label: "Private All",
      disabled: allPrivate,
      style: "danger",
    },
    {
      customId: `${PRIVACY_BUTTON_PREFIX}:${userId}:all_public`,
      label: "Public All",
      disabled: allPublic,
      style: "success",
    },
  ];

  const footer = statusNote
    ? `${statusNote} · ${privateCount}/${PRIVACY_CATEGORY_META.length} Private`
    : `${privateCount}/${PRIVACY_CATEGORY_META.length} Private · Slash commands auto-hide private views`;

  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(privateCount > 0 ? COLOR_PRIMARY : COLOR_MINT)
      .setTitle("Privacy Settings")
      .setDescription(lines.join("\n"))
      .setFooter({ text: footer }),
    buttonRows: [row1, row2],
  };
}

export function handlePrivacyCommand(
  db: KageraDatabase,
  userId: string,
  rawArg: string = "",
  now: number = Date.now()
): DiscordCommandReply {
  const parsed = parsePrivacyCategoryArg(rawArg);
  if (parsed === "all_private") {
    const settings = setAllUserPrivacyTx(db, userId, true, now);
    return buildPrivacyPanelReply(userId, settings, "All categories set to Private");
  }
  if (parsed === "all_public") {
    const settings = setAllUserPrivacyTx(db, userId, false, now);
    return buildPrivacyPanelReply(userId, settings, "All categories set to Public");
  }
  if (parsed) {
    const res = toggleUserPrivacyTx(db, userId, parsed, now);
    const meta = PRIVACY_CATEGORY_META.find((m) => m.key === parsed)!;
    return buildPrivacyPanelReply(
      userId,
      res.settings,
      `${meta.label} is now ${res.isNowPrivate ? "Private" : "Public"}`
    );
  }

  const settings = getUserPrivacySettings(db, userId);
  return buildPrivacyPanelReply(userId, settings);
}

export function handlePrivacyButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== PRIVACY_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid privacy toggle button." };
  }
  const [, ownerId, rawAction] = parts;
  if (ownerId !== clickingUserId) {
    return {
      ok: false,
      ephemeralMessage: "Run `kprivate` or `/privacy` to manage your own privacy settings.",
    };
  }
  const parsed = parsePrivacyCategoryArg(rawAction);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Unknown privacy action." };
  }
  return {
    ok: true,
    reply: handlePrivacyCommand(db, clickingUserId, rawAction, now),
  };
}

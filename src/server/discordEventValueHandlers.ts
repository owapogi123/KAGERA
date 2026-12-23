import { EmbedBuilder } from "discord.js";
import {
  CHARACTERS,
  type CharacterDef,
  KAGERA_DEC_2026_ID,
  getCharacterById,
} from "../web/data/characters";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
  DiscordSelectMenuResult,
  DiscordSelectMenuSpec,
} from "./discordHandlers";
import { DEFAULT_PLAYER_ID } from "./economyService";
import {
  type CharacterMarketValueReport,
  getCharacterMarketValue,
  getMostWishlistedCharacters,
  getUserTransferHistory,
} from "./marketValueService";
import {
  WEEKLY_PRIZE_TIERS,
  getWeeklyEventSnapshot,
} from "./weeklyEventService";

export const VALUE_SELECT_PREFIX = "kagera_val_select";
export const WEEKLY_EVENT_BUTTON_PREFIX = "kgr_evt";

const COLOR_PRIMARY = 0xd9383a;
const COLOR_GOLD = 0xe6c267;
const COLOR_MINT = 0x52d6a0;
const COLOR_ERROR = 0xc92a2a;

function formatUserLabel(userId: string): string {
  if (userId === DEFAULT_PLAYER_ID) return "Web Studio";
  if (userId === "BLACK_MARKET") return "Black Market";
  return /^\d{15,22}$/.test(userId) ? `<@${userId}>` : `\`${userId.slice(0, 18)}\``;
}

function matchCharactersByQuery(query: string): {
  exact: CharacterDef | null;
  candidates: CharacterDef[];
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { exact: null, candidates: CHARACTERS.slice(0, 25) };
  }

  const exact =
    CHARACTERS.find(
      (ch) =>
        ch.id.toLowerCase() === q ||
        ch.name.toLowerCase() === q ||
        ch.shortName.toLowerCase() === q
    ) ?? null;

  if (exact) {
    return { exact, candidates: [exact] };
  }

  const startsWith: CharacterDef[] = [];
  const wordStarts: CharacterDef[] = [];
  const contains: CharacterDef[] = [];

  for (const ch of CHARACTERS) {
    const nameLower = ch.name.toLowerCase();
    const seriesLower = ch.series.toLowerCase();
    const idLower = ch.id.toLowerCase();
    if (nameLower.startsWith(q) || idLower.startsWith(q)) {
      startsWith.push(ch);
    } else if (
      nameLower.split(/\s+/).some((word) => word.startsWith(q)) ||
      seriesLower.startsWith(q)
    ) {
      wordStarts.push(ch);
    } else if (nameLower.includes(q) || seriesLower.includes(q) || idLower.includes(q)) {
      contains.push(ch);
    }
  }

  return {
    exact: null,
    candidates: [...startsWith, ...wordStarts, ...contains],
  };
}

// ===========================================================================
// 1. MARKET PRICE TRACKER (`kvalue <character>` / `/value`)
// ===========================================================================

function buildMarketValueEmbed(report: CharacterMarketValueReport): EmbedBuilder {
  const ch = report.character;
  const lines: string[] = [
    `*${ch.series}* · **${report.tierLabel}** · ♥ **${report.wishlistCount.toLocaleString()}** · **${report.totalClaimed.toLocaleString()}** Claimed`,
    "",
    "**Estimated Value (Gold)**",
    `Print #1–#9: **${report.estimatedLowPrintGold.toLocaleString()} Gold**`,
    `Print #10–#99: **${report.estimatedMidPrintGold.toLocaleString()} Gold**`,
    `Print #100+: **${report.estimatedHighPrintGold.toLocaleString()} Gold**`,
  ];

  if (report.totalSales > 0) {
    lines.push(
      "",
      `**Server Sales (${report.totalSales.toLocaleString()})**`,
      `Avg: **${(report.avgSaleGold ?? 0).toLocaleString()} Gold** · Low: **${(report.minSaleGold ?? 0).toLocaleString()}** · High: **${(report.maxSaleGold ?? 0).toLocaleString()}**`
    );
    const recentLines = report.recentSales.slice(0, 3).map((s) => {
      const tag =
        s.source === "auction"
          ? "Auction"
          : s.source === "black_market"
            ? "Black Market"
            : "Market";
      const sec = Math.floor(s.soldAt / 1000);
      return `• **${s.priceGold.toLocaleString()} Gold** · #${s.printNumber} · ${s.stars}★ · ${tag} · <t:${sec}:R>`;
    });
    lines.push(...recentLines);
  } else {
    lines.push("", "**Server Sales**", "No completed Market or Auction sales yet.");
  }

  const liveParts: string[] = [];
  if (report.activeMarketCount > 0 && report.lowestMarketAskGold != null) {
    liveParts.push(
      `Market: **${report.activeMarketCount}** listed from **${report.lowestMarketAskGold.toLocaleString()} Gold**`
    );
  }
  if (report.activeAuctionCount > 0 && report.highestAuctionBidGold != null) {
    liveParts.push(
      `Auctions: **${report.activeAuctionCount}** live (top **${report.highestAuctionBidGold.toLocaleString()} Gold**)`
    );
  }
  if (liveParts.length > 0) {
    lines.push("", liveParts.join(" · "));
  }

  return new EmbedBuilder()
    .setColor(report.totalSales > 0 ? COLOR_GOLD : COLOR_PRIMARY)
    .setTitle(`${ch.name} · Market Value`)
    .setDescription(lines.join("\n"))
    .setFooter({
      text: "Prices auto-update from completed Marketplace & Auction sales",
    });
}

export function handleValueCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = "",
  options: { prefix?: string } = {}
): DiscordCommandReply {
  const trimmed = rawQuery.trim();
  const prefix = options.prefix ?? "k";
  if (!trimmed) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle("Market Value Lookup")
        .setDescription(
          `Provide a character name to check market value.\nExample: \`${prefix}value gojo\``
        ),
    };
  }

  const { exact, candidates } = matchCharactersByQuery(trimmed);
  if (exact) {
    const report = getCharacterMarketValue(db, exact.id);
    return { embed: buildMarketValueEmbed(report) };
  }
  if (candidates.length === 1) {
    const report = getCharacterMarketValue(db, candidates[0].id);
    return { embed: buildMarketValueEmbed(report) };
  }
  if (candidates.length === 0) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(COLOR_ERROR)
        .setTitle("Character Not Found")
        .setDescription(`No character matched \`${trimmed}\`. Try another name or \`${prefix}lu\`.`),
    };
  }

  const topList = candidates.slice(0, 25);
  const preview = topList
    .slice(0, 10)
    .map((ch, idx) => `\`${String(idx + 1).padStart(2, " ")}.\` **${ch.name}** · *${ch.series}*`)
    .join("\n");

  const selectMenu: DiscordSelectMenuSpec = {
    customId: `${VALUE_SELECT_PREFIX}:${userId}`,
    placeholder: "Pick a character to check Market Value...",
    options: topList.map((ch) => ({
      label: ch.name.slice(0, 100),
      value: ch.id,
      description: ch.series.slice(0, 100),
    })),
  };

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_PRIMARY)
      .setTitle(`Market Value · "${trimmed}"`)
      .setDescription(`Select a character below:\n\n${preview}`),
    selectMenu,
  };
}

export function handleValueSelectMenu(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  selectedCharacterId: string
): DiscordSelectMenuResult {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== VALUE_SELECT_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid value selector." };
  }
  const ownerUserId = parts[1];
  if (actorUserId !== ownerUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the collector who ran `kvalue` can choose from this menu.",
    };
  }
  const character = CHARACTERS.find((c) => c.id === selectedCharacterId);
  if (!character) {
    return { ok: false, ephemeralMessage: "Selected character was not found." };
  }
  const report = getCharacterMarketValue(db, character.id);
  return {
    ok: true,
    embed: buildMarketValueEmbed(report),
  };
}

export function handleMostWishlistedCommand(
  db: KageraDatabase,
  limit = 15
): DiscordCommandReply {
  const rows = getMostWishlistedCharacters(db, limit);
  if (rows.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle("Most-Wishlisted Characters")
        .setDescription("No characters have been wishlisted yet. Run `kwa <character>` to start!"),
    };
  }

  const lines = rows.map((r) => {
    const medal =
      r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `\`${String(r.rank).padStart(2, " ")}.\``;
    return `${medal} **${r.character.name}** (*${r.character.series}*) — ♥ **${r.wishlistCount}** · ~**${r.estimatedLowPrintGold.toLocaleString()}g** (#1–#9)`;
  });

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle(`Most-Wishlisted Characters (Top ${rows.length})`)
      .setDescription(lines.join("\n"))
      .setFooter({ text: "Run kvalue <character> for full price breakdown" }),
  };
}

// ===========================================================================
// 2. PERSONAL TRADE, GIFT & MARKET HISTORY (`khistory` / `/history`)
// ===========================================================================

export function handleTransferHistoryCommand(
  db: KageraDatabase,
  userId: string
): DiscordCommandReply {
  const entries = getUserTransferHistory(db, userId, 10);
  if (entries.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle("Trade & Gift History")
        .setDescription("No completed trades, gifts, or market sales recorded yet."),
    };
  }

  const lines = entries.map((e) => {
    const sec = Math.floor(e.createdAt / 1000);
    const otherId = e.fromUserId === userId ? e.toUserId : e.fromUserId;
    const arrow = e.kind === "trade" ? "⇄" : e.fromUserId === userId ? "→" : "←";
    return `• ${e.summary} ${arrow} ${formatUserLabel(otherId)} · <t:${sec}:R>`;
  });

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle("Recent Trade & Gift History")
      .setDescription(lines.join("\n"))
      .setFooter({ text: `Showing latest ${entries.length} transfers` }),
  };
}

// ===========================================================================
// 3. WEEKLY SERVER EVENTS & WEEKEND 2× BOOSTS (`kevent` / `/event`)
// ===========================================================================

export type WeeklyEventTab = "drops" | "duels" | "winners";

function isLimitedDec2026Claimable(db: KageraDatabase, userId: string, now: number): boolean {
  const ch = getCharacterById(KAGERA_DEC_2026_ID);
  const meta = ch.limitedEdition;
  if (!meta) return false;
  if (now < meta.startsAt || now >= meta.endsAt) return false;
  const claimed = db
    .prepare(`SELECT 1 FROM limited_claims WHERE user_id = ? AND event_id = ?`)
    .get(userId, KAGERA_DEC_2026_ID);
  return !claimed;
}

function buildWeeklyEventReply(
  db: KageraDatabase,
  userId: string,
  tab: WeeklyEventTab,
  now: number
): DiscordCommandReply {
  const snap = getWeeklyEventSnapshot(db, userId, now);
  const resetSec = Math.floor(snap.week.endsAt / 1000);

  const weekendLine = snap.weekend.active
    ? `**Weekend Boost: LIVE** · **2× Wishlist Luck** & **15% Bonus Glass Star** on \`kd\` · Ends <t:${Math.floor((snap.weekend.endsAt ?? now) / 1000)}:R>`
    : `**Weekend Boost:** Starts <t:${Math.floor((snap.weekend.nextStartsAt ?? now) / 1000)}:R> (**2× Wishlist Luck** & **Bonus Glass Stars**)`;

  const lines: string[] = [
    weekendLine,
    `Week **${snap.week.weekKey}** · Resets <t:${resetSec}:R>`,
    "",
  ];

  const p1 = WEEKLY_PRIZE_TIERS[0];
  const p2 = WEEKLY_PRIZE_TIERS[1];
  const p3 = WEEKLY_PRIZE_TIERS[2];

  if (tab === "drops") {
    lines.push("**Weekly Top Droppers**");
    if (snap.dropTop.length === 0) {
      lines.push("No drops recorded yet this week. Run `kd` to take #1!");
    } else {
      for (const row of snap.dropTop) {
        lines.push(
          `**#${row.rank}** ${formatUserLabel(row.userId)} — **${row.score.toLocaleString()}** drops`
        );
      }
    }
    const yourPos =
      snap.userDropRank != null
        ? `Your Rank: **#${snap.userDropRank}** (**${snap.userDrops}** drops)`
        : "Your Rank: Unranked (**0** drops)";
    lines.push(
      "",
      yourPos,
      `Prizes: **#1** ${p1.gold.toLocaleString()}g · ${p1.tickets}t · ${p1.glassStars} Glass Stars + *${p1.titleDrops}* · **#2** ${p2.gold}g · ${p2.tickets}t · ${p2.glassStars} Glass Star · **#3** ${p3.gold}g · ${p3.tickets}t`
    );
  } else if (tab === "duels") {
    lines.push("**Weekly Top Duellists**");
    if (snap.duelTop.length === 0) {
      lines.push("No duel wins recorded yet this week. Run `kduel` to take #1!");
    } else {
      for (const row of snap.duelTop) {
        lines.push(
          `**#${row.rank}** ${formatUserLabel(row.userId)} — **${row.score.toLocaleString()}** wins`
        );
      }
    }
    const yourPos =
      snap.userDuelRank != null
        ? `Your Rank: **#${snap.userDuelRank}** (**${snap.userDuelWins}** wins)`
        : "Your Rank: Unranked (**0** wins)";
    lines.push(
      "",
      yourPos,
      `Prizes: **#1** ${p1.gold.toLocaleString()}g · ${p1.tickets}t · ${p1.glassStars} Glass Stars + *${p1.titleDuels}* · **#2** ${p2.gold}g · ${p2.tickets}t · ${p2.glassStars} Glass Star · **#3** ${p3.gold}g · ${p3.tickets}t`
    );
  } else {
    if (!snap.lastSettledWeekKey || snap.lastWeekAwards.length === 0) {
      lines.push(
        "**Previous Week Champions**",
        "No weeks have finished yet — current week prizes distribute automatically on Monday 00:00 UTC."
      );
    } else {
      lines.push(`**Champions · ${snap.lastSettledWeekKey}**`);
      const dropWinners = snap.lastWeekAwards.filter((a) => a.category === "drops");
      const duelWinners = snap.lastWeekAwards.filter((a) => a.category === "duels");
      if (dropWinners.length > 0) {
        lines.push(
          "**Drop Race:** " +
            dropWinners
              .map((w) => `#${w.rank} ${formatUserLabel(w.userId)} (${w.score})`)
              .join(" · ")
        );
      }
      if (duelWinners.length > 0) {
        lines.push(
          "**Duel Race:** " +
            duelWinners
              .map((w) => `#${w.rank} ${formatUserLabel(w.userId)} (${w.score})`)
              .join(" · ")
        );
      }
    }
  }

  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${WEEKLY_EVENT_BUTTON_PREFIX}:${userId}:drops`,
      label: "Drop Race",
      disabled: tab === "drops",
      style: tab === "drops" ? "primary" : "secondary",
    },
    {
      customId: `${WEEKLY_EVENT_BUTTON_PREFIX}:${userId}:duels`,
      label: "Duel Race",
      disabled: tab === "duels",
      style: tab === "duels" ? "primary" : "secondary",
    },
    {
      customId: `${WEEKLY_EVENT_BUTTON_PREFIX}:${userId}:winners`,
      label: "Last Winners",
      disabled: tab === "winners",
      style: tab === "winners" ? "primary" : "secondary",
    },
  ];

  if (isLimitedDec2026Claimable(db, userId, now)) {
    buttons.push({
      customId: `${WEEKLY_EVENT_BUTTON_PREFIX}:${userId}:limited`,
      label: "Claim Dec 2026",
      disabled: false,
      style: "success",
    });
  }

  const embed = new EmbedBuilder()
    .setColor(snap.weekend.active ? COLOR_MINT : COLOR_GOLD)
    .setTitle("KAGERA Weekly Events & Weekend Boosts")
    .setDescription(lines.join("\n"))
    .setFooter({
      text: snap.userEventTitle
        ? `Your Event Title: ${snap.userEventTitle} · Prizes pay out automatically every Monday`
        : "Prizes pay out automatically every Monday 00:00 UTC",
    });

  return { embed, buttons };
}

export function handleWeeklyEventCommand(
  db: KageraDatabase,
  userId: string,
  rawSub: string = "",
  options: { now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const sub = rawSub.trim().toLowerCase();
  const tab: WeeklyEventTab =
    sub === "duel" || sub === "duels" || sub === "pvp"
      ? "duels"
      : sub === "winner" || sub === "winners" || sub === "history" || sub === "last"
        ? "winners"
        : "drops";
  return buildWeeklyEventReply(db, userId, tab, now);
}

export function handleWeeklyEventTabButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  options: { now?: number } = {}
): DiscordInteractiveButtonResult & { claimLimited?: boolean } {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== WEEKLY_EVENT_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid event button." };
  }
  const [, ownerId, action] = parts;
  if (actorUserId !== ownerId) {
    return {
      ok: false,
      ephemeralMessage: "Run `kevent` yourself to switch event tabs.",
    };
  }
  if (action === "limited") {
    return { ok: true, claimLimited: true };
  }
  if (action !== "drops" && action !== "duels" && action !== "winners") {
    return { ok: false, ephemeralMessage: "Unknown event tab." };
  }
  const now = options.now ?? Date.now();
  return {
    ok: true,
    reply: buildWeeklyEventReply(db, actorUserId, action, now),
  };
}

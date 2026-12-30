import { EmbedBuilder } from "discord.js";
import { getCharacterById } from "../web/data/characters";
import {
  BLACK_MARKET_SLOTS,
  CLAN_CREATION_COST_GOLD,
  CLAN_CREATION_COST_TICKETS,
  CLAN_CREST_IDS,
  CLAN_LEVEL_SPECS,
  type BlackMarketSlotLetter,
  type ClanCrestId,
  type ClanSummary,
  cancelCardAuctionTx,
  createCardAuctionTx,
  createClanTx,
  donateToClanTx,
  formatCurrencyLabel,
  getActiveCardAuctions,
  getClanByQuery,
  getClanLeaderboard,
  getOrRefreshBlackMarketTx,
  getUserClanSummary,
  joinClanTx,
  leaveClanTx,
  parseDurationMs,
  payClanUpkeepTx,
  placeBlackMarketBidTx,
  placeCardAuctionBidTx,
  setClanCrestTx,
  settleExpiredAuctionsTx,
  upgradeClanTx,
} from "./competitiveEconomyService";
import {
  type BlackMarketRenderSlotItem,
  renderBlackMarketShowcasePng,
  renderClanDossierPng,
} from "./competitiveEconomyRenderer";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
} from "./discordHandlers";
import { handleClanWarCommand } from "./discordEconomyProgressionHandlers";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
} from "./economyService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";

export const CLAN_ACTION_BUTTON_PREFIX = "kgr_clan";
export const AUCTION_ACTION_BUTTON_PREFIX = "kgr_auc";
export const BLACK_MARKET_BUTTON_PREFIX = "kgr_bm";

const COLOR_GOLD = 0xe6c267;
const COLOR_CRIMSON = 0xa42522;
const COLOR_MINT = 0x52d6a0;
const COLOR_ERROR = 0xc92a2a;

function errReply(title: string, description: string): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder().setColor(COLOR_ERROR).setTitle(title).setDescription(description),
  };
}

function formatMention(userId: string): string {
  return /^\d{15,22}$/.test(userId) ? `<@${userId}>` : `**${userId}**`;
}

function formatShortName(userId: string, names?: Record<string, string>): string {
  if (names?.[userId]) return names[userId];
  return /^\d{15,22}$/.test(userId) ? `Collector #${userId.slice(-4)}` : userId;
}

// ===========================================================================
// 1. COLLECTOR CLANS (kclan / /clan)
// ===========================================================================

export interface ClanCommandOptions {
  now?: number;
  memberNames?: Record<string, string>;
}

async function buildClanDossierReply(
  db: KageraDatabase,
  clan: ClanSummary,
  options: ClanCommandOptions & { headlineNote?: string | null } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const leaderboard = getClanLeaderboard(db, 100, now);
  const rankIdx = leaderboard.findIndex((c) => c.clanId === clan.id);
  const rank = rankIdx >= 0 ? rankIdx + 1 : null;

  const memberNames: Record<string, string> = { ...(options.memberNames ?? {}) };
  const missingIds = clan.members.map((m) => m.userId).filter((id) => !memberNames[id]);
  if (missingIds.length > 0) {
    try {
      const placeholders = missingIds.map(() => "?").join(", ");
      const teleRows = db
        .prepare(
          `SELECT user_id, display_name, username FROM member_telemetry WHERE user_id IN (${placeholders})`
        )
        .all(...missingIds) as { user_id: string; display_name: string; username: string }[];
      for (const r of teleRows) {
        const label = (r.display_name || r.username || "").trim();
        if (label) memberNames[r.user_id] = label;
      }
    } catch {
      // Fallback safely if telemetry unavailable
    }
  }
  for (const m of clan.members) {
    if (!memberNames[m.userId]) {
      memberNames[m.userId] = formatShortName(m.userId);
    }
  }

  const png = await renderClanDossierPng({
    clan,
    memberNames,
    rank,
    now,
  });

  const upkeepSec = Math.floor(clan.upkeepPaidUntil / 1000);
  const upkeepLine = clan.upkeepActive
    ? `Active until <t:${upkeepSec}:R> (**${clan.weeklyUpkeepGold.toLocaleString()} Gold/wk**)`
    : `**DORMANT** — Pay **${clan.weeklyUpkeepGold.toLocaleString()} Gold** from Treasury to re-activate perks`;

  const perkText = `+${clan.perks.workGoldBonusPct}% Work Gold · +${clan.perks.workInkBonus} Work Ink · -${clan.perks.auctionFeeDiscountPct}% Auction Fee`;
  const descLines = [
    options.headlineNote ? `✦ ${options.headlineNote}\n` : "",
    `**[${clan.tag}] ${clan.name}** · Lv.${clan.level} *${clan.levelTitle}* (${clan.memberCount}/${clan.maxMembers})`,
    `Active Perks: **${perkText}**`,
    `Upkeep Seal: ${upkeepLine}`,
    `Treasury: **${clan.treasuryGold.toLocaleString()} Gold** · **${clan.treasuryInk.toLocaleString()} Ink Essence**`,
  ].filter(Boolean);

  const embed = new EmbedBuilder()
    .setColor(clan.upkeepActive ? COLOR_GOLD : COLOR_CRIMSON)
    .setTitle(`Collector Clan · [${clan.tag}] ${clan.name}`)
    .setDescription(descLines.join("\n"))
    .setImage("attachment://kagera-clan-dossier.png")
    .setFooter({
      text: "kclan war · kclan donate <gold> [ink] · kclan upkeep · kclan upgrade · kclan crest <id> · kclan top",
    });

  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${CLAN_ACTION_BUTTON_PREFIX}:war:${clan.id}`,
      label: "Clan War",
      disabled: false,
      style: "primary",
    },
    {
      customId: `${CLAN_ACTION_BUTTON_PREFIX}:upkeep:${clan.id}`,
      label: `Pay Upkeep (${clan.weeklyUpkeepGold.toLocaleString()}g)`,
      disabled: false,
      style: clan.upkeepActive ? "secondary" : "primary",
    },
    {
      customId: `${CLAN_ACTION_BUTTON_PREFIX}:refresh:${clan.id}`,
      label: "Refresh Dossier",
      disabled: false,
      style: "secondary",
    },
  ];

  return {
    embed,
    attachment: { filename: "kagera-clan-dossier.png", buffer: png },
    buttons,
  };
}

export async function handleClanCommand(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  args: string[] = [],
  options: ClanCommandOptions = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const sub = (args[0] ?? "").trim().toLowerCase();

  try {
    // kclan war / wars
    if (sub === "war" || sub === "wars") {
      return handleClanWarCommand(db, userId, now);
    }

    // kclan top / lb / leaderboard
    if (sub === "top" || sub === "lb" || sub === "leaderboard") {
      const top = getClanLeaderboard(db, 10, now);
      if (top.length === 0) {
        return {
          embed: new EmbedBuilder()
            .setColor(COLOR_GOLD)
            .setTitle("Collector Clan Leaderboard")
            .setDescription(
              `No Collector Clans have been founded yet.\nFound the first House with \`kclan create <TAG> <Name>\` (**${CLAN_CREATION_COST_GOLD.toLocaleString()} Gold + ${CLAN_CREATION_COST_TICKETS} Tickets**).`
            ),
        };
      }

      const lines = top.map((c) => {
        const seal = c.upkeepActive ? "✦" : "○";
        return `**#${c.rank}** ${seal} **[${c.tag}] ${c.name}** (Lv.${c.level} · ${c.memberCount}/${c.maxMembers})\n↳ Score: **${c.clanScore.toLocaleString()}** · Effort: **${c.pooledEffort.toLocaleString()}** · Weekly Drops: **${c.weeklyDrops}**`;
      });

      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_GOLD)
          .setTitle("Collector Clan Leaderboard")
          .setDescription(lines.join("\n\n"))
          .setFooter({
            text: "Clan Score = Pooled Top-5 Effort + Weekly Drops × 35 + Tier × 250 · ✦ = Active Upkeep",
          }),
      };
    }

    // kclan create <TAG> <Name...>
    if (sub === "create" || sub === "found") {
      const tag = args[1];
      const name = args.slice(2).join(" ").trim();
      if (!tag || !name) {
        return errReply(
          "Clan Founding Usage",
          `Use \`kclan create <TAG> <Name>\` (e.g. \`kclan create KGR Crimson Pine\`).\nFounding Fee (burned): **${CLAN_CREATION_COST_GOLD.toLocaleString()} Gold + ${CLAN_CREATION_COST_TICKETS} Drop Tickets**.`
        );
      }
      const clan = createClanTx(db, userId, tag, name, "kamon_pine", now);
      return buildClanDossierReply(db, clan, {
        ...options,
        now,
        headlineNote: `Founded **[${clan.tag}] ${clan.name}**! (${CLAN_CREATION_COST_GOLD.toLocaleString()} Gold + ${CLAN_CREATION_COST_TICKETS} Tickets burned · 7d upkeep included)`,
      });
    }

    // kclan join <TAG|Name>
    if (sub === "join") {
      const target = args.slice(1).join(" ").trim();
      if (!target) {
        return errReply("Join a Clan", "Specify a Clan tag or name: `kclan join <TAG>`.");
      }
      const clan = joinClanTx(db, userId, target, now);
      return buildClanDossierReply(db, clan, {
        ...options,
        now,
        headlineNote: `${formatMention(userId)} joined **[${clan.tag}] ${clan.name}**!`,
      });
    }

    // kclan leave
    if (sub === "leave" || sub === "disband") {
      const res = leaveClanTx(db, userId, now);
      const note = res.disbanded
        ? `**[${res.clanTag}] ${res.clanName}** had no remaining members and was disbanded.`
        : res.newLeaderId
          ? `You left **[${res.clanTag}] ${res.clanName}**. Leadership transferred to ${formatMention(res.newLeaderId)}.`
          : `You left **[${res.clanTag}] ${res.clanName}**.`;
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_CRIMSON)
          .setTitle("Departed Collector Clan")
          .setDescription(note),
      };
    }

    // kclan donate <gold> [ink] OR kclan donate <amt> ink
    if (sub === "donate" || sub === "deposit") {
      const arg1 = args[1];
      const arg2 = args[2]?.toLowerCase();
      let gold = 0;
      let ink = 0;
      if (arg2 === "ink" || arg2 === "ink_essence") {
        ink = Number.parseInt(arg1 ?? "0", 10) || 0;
      } else {
        gold = Number.parseInt(arg1 ?? "0", 10) || 0;
        ink = Number.parseInt(arg2 ?? "0", 10) || 0;
      }
      if (gold <= 0 && ink <= 0) {
        return errReply(
          "Clan Treasury Donation",
          "Usage: `kclan donate <gold> [ink]` or `kclan donate <amount> ink`."
        );
      }
      const res = donateToClanTx(db, userId, gold, ink, now);
      const parts = [
        res.donatedGold > 0 ? `**${res.donatedGold.toLocaleString()} Gold**` : "",
        res.donatedInk > 0 ? `**${res.donatedInk.toLocaleString()} Ink Essence**` : "",
      ].filter(Boolean);
      return buildClanDossierReply(db, res.clan, {
        ...options,
        now,
        headlineNote: `${formatMention(userId)} donated ${parts.join(" + ")} to the Clan Treasury!`,
      });
    }

    // kclan upkeep
    if (sub === "upkeep" || sub === "pay") {
      const res = payClanUpkeepTx(db, userId, now);
      return buildClanDossierReply(db, res.clan, {
        ...options,
        now,
        headlineNote: `Upkeep extended +7 days (**${res.goldBurned.toLocaleString()} Gold** burned from Treasury).`,
      });
    }

    // kclan upgrade
    if (sub === "upgrade" || sub === "levelup") {
      const res = upgradeClanTx(db, userId, now);
      return buildClanDossierReply(db, res.clan, {
        ...options,
        now,
        headlineNote: `Clan ascended to **Lv.${res.newLevel} ${res.clan.levelTitle}**! (${res.goldBurned.toLocaleString()} Gold + ${res.inkBurned} Ink burned)`,
      });
    }

    // kclan crest <pine|crane|eclipse|katana|lotus|star>
    if (sub === "crest" || sub === "emblem") {
      const raw = (args[1] ?? "").trim().toLowerCase();
      const normalized = (raw.startsWith("kamon_") ? raw : `kamon_${raw}`) as ClanCrestId;
      if (!CLAN_CREST_IDS.includes(normalized)) {
        return errReply(
          "Choose a Kamon Crest",
          `Available crests: ${CLAN_CREST_IDS.map((c) => `\`${c.replace("kamon_", "")}\``).join(" · ")}\nExample: \`kclan crest eclipse\``
        );
      }
      const clan = setClanCrestTx(db, userId, normalized, now);
      return buildClanDossierReply(db, clan, {
        ...options,
        now,
        headlineNote: `Updated Clan Kamon Crest to **${raw.replace("kamon_", "").toUpperCase()}**.`,
      });
    }

    // kclan view <TAG|Name>
    if (sub === "view" || sub === "info") {
      const query = args.slice(1).join(" ").trim();
      const clan = query ? getClanByQuery(db, query, now) : getUserClanSummary(db, userId, now);
      if (!clan) {
        return errReply(
          "Clan Not Found",
          query ? `No Clan matched \`${query}\`.` : "You are not in a Clan yet. Use `kclan top` or `kclan create <TAG> <Name>`."
        );
      }
      return buildClanDossierReply(db, clan, { ...options, now });
    }

    // Default: show own Clan Dossier (or lookup by tag if passed, else onboarding card)
    const ownClan =
      sub.length > 0 ? getClanByQuery(db, args.join(" "), now) : getUserClanSummary(db, userId, now);
    if (ownClan) {
      return buildClanDossierReply(db, ownClan, { ...options, now });
    }

    const tierLines = CLAN_LEVEL_SPECS.map(
      (s) =>
        `• **Lv.${s.level} ${s.title}** (${s.maxMembers} seats): **+${s.workGoldBonusPct}% Work Gold**${s.workInkBonus > 0 ? ` · **+${s.workInkBonus} Ink**` : ""}${s.auctionFeeDiscountPct > 0 ? ` · **-${s.auctionFeeDiscountPct}% Auction Fee**` : ""} · Upkeep: ${s.weeklyUpkeepGold.toLocaleString()}g/wk`
    );

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Collector Clans · Houses of Kagera")
        .setDescription(
          [
            "Pool weekly **Effort & Drops**, climb the **Clan Leaderboard**, display your `[TAG]` crest on `kui` profiles, and unlock shared economy perks!",
            "",
            "**Clan Tiers & Shared Perks**",
            ...tierLines,
            "",
            `**Found a Clan:** \`kclan create <TAG> <Name>\` *(burns ${CLAN_CREATION_COST_GOLD.toLocaleString()} Gold + ${CLAN_CREATION_COST_TICKETS} Tickets)*`,
            "**Join a Clan:** `kclan join <TAG>` · **Rankings:** `kclan top`",
          ].join("\n")
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Collector Clan", err.message);
    throw err;
  }
}

export async function handleClanActionButton(
  db: KageraDatabase,
  userId: string,
  customId: string,
  options: ClanCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  const action = parts[1];
  const clanId = parts[2];
  const now = options.now ?? Date.now();

  try {
    if (action === "war") {
      return { ok: true, reply: handleClanWarCommand(db, userId, now) };
    }

    if (action === "upkeep") {
      const res = payClanUpkeepTx(db, userId, now);
      const reply = await buildClanDossierReply(db, res.clan, {
        ...options,
        now,
        headlineNote: `${formatMention(userId)} extended Clan Upkeep +7d (**${res.goldBurned.toLocaleString()} Gold** burned)!`,
      });
      return { ok: true, reply };
    }

    const clan =
      (clanId ? getClanByQuery(db, clanId, now) : null) ?? getUserClanSummary(db, userId, now);
    if (!clan) {
      return { ok: false, ephemeralMessage: "Clan no longer exists." };
    }
    const reply = await buildClanDossierReply(db, clan, { ...options, now });
    return { ok: true, reply };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ===========================================================================
// 2. PLAYER CARD AUCTIONS (kauction / kauc / /auction)
// ===========================================================================

function buildAuctionHouseListReply(
  db: KageraDatabase,
  now: number,
  headlineNote?: string | null
): DiscordCommandReply {
  const auctions = getActiveCardAuctions(db, now);
  if (auctions.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Kagera Card Auction House")
        .setDescription(
          [
            headlineNote ? `✦ ${headlineNote}\n` : "",
            "There are no active player card auctions right now.",
            "",
            "**List a Card:** `kauction <code> <startPrice> [duration]`",
            "*Example:* `kauction a1b2 500 6h` *(5% non-refundable listing fee · 5% settlement tax · 2m anti-snipe overtime)*",
          ]
            .filter(Boolean)
            .join("\n")
        ),
    };
  }

  const lines = auctions.slice(0, 8).map((a) => {
    const ch = getCharacterById(a.card.characterId);
    const stars = "★".repeat(a.card.stars);
    const endsSec = Math.floor(a.endsAt / 1000);
    const bidStatus =
      a.currentBid > 0
        ? `Current Bid: **${a.currentBid.toLocaleString()} Gold** by ${formatMention(a.highestBidderId!)} (${a.bidCount} bid${a.bidCount === 1 ? "" : "s"})`
        : `Opening Bid: **${a.startPrice.toLocaleString()} Gold** *(No bids yet)*`;
    const otTag = a.overtimeCount > 0 ? ` · **OT×${a.overtimeCount}**` : "";
    return [
      `\`${a.id}\` · **${ch?.name ?? a.card.characterId}** \`#${a.card.printNumber}\` ${stars} [\`${a.cardCode}\`]`,
      `↳ ${bidStatus} · Min Next: **${a.minNextBid.toLocaleString()}g** · Ends <t:${endsSec}:R>${otTag}`,
    ].join("\n");
  });

  const featured = auctions[0];
  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${AUCTION_ACTION_BUTTON_PREFIX}:quickbid:${featured.id}:${featured.minNextBid}`,
      label: `Bid ${featured.minNextBid.toLocaleString()}g on ${featured.id}`,
      disabled: false,
      style: "primary",
    },
    {
      customId: `${AUCTION_ACTION_BUTTON_PREFIX}:refresh`,
      label: "Refresh Auctions",
      disabled: false,
      style: "secondary",
    },
  ];

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle(`Kagera Card Auction House · ${auctions.length} Live`)
      .setDescription([headlineNote ? `✦ ${headlineNote}\n` : "", ...lines].filter(Boolean).join("\n\n"))
      .setFooter({
        text: "Bid: kbid <auctionId|code> <gold> · List: kauction <code> <price> [duration] · Anti-snipe +2m overtime",
      }),
    buttons,
  };
}

export function handleAuctionCommand(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  args: string[] = [],
  options: { now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const sub = (args[0] ?? "").trim().toLowerCase();

  try {
    if (!sub || sub === "list" || sub === "browse" || sub === "view") {
      return buildAuctionHouseListReply(db, now);
    }

    if (sub === "settle") {
      const settled = settleExpiredAuctionsTx(db, now);
      const note =
        settled.length > 0
          ? `Settled **${settled.length}** ended auction${settled.length === 1 ? "" : "s"}.`
          : "No auctions were ready to settle.";
      return buildAuctionHouseListReply(db, now, note);
    }

    if (sub === "cancel") {
      const target = args[1];
      if (!target) {
        return errReply("Cancel Auction", "Usage: `kauction cancel <auctionId|cardCode>`.");
      }
      const res = cancelCardAuctionTx(db, userId, target, now);
      return buildAuctionHouseListReply(
        db,
        now,
        `Cancelled auction \`${res.auctionId}\` — card [\`${res.cardCode}\`] returned to your collection (listing fee non-refundable).`
      );
    }

    // kauction <code> <startPrice> [duration]
    const cardCode = args[0];
    const startPrice = Number.parseInt(args[1] ?? "", 10);
    if (!cardCode || !Number.isFinite(startPrice)) {
      return errReply(
        "Card Auction Usage",
        [
          "**List a card:** `kauction <code> <startPrice> [duration]` *(e.g. `kauction a1b2 500 6h`)*",
          "**Browse live auctions:** `kauction`",
          "**Place a bid:** `kbid <auctionId|code> <gold>`",
          "**Cancel (0 bids only):** `kauction cancel <auctionId|code>`",
        ].join("\n")
      );
    }

    const durationMs = parseDurationMs(args[2]);
    const res = createCardAuctionTx(db, userId, cardCode, startPrice, durationMs, now);
    const ch = getCharacterById(res.auction.card.characterId);
    const endsSec = Math.floor(res.auction.endsAt / 1000);
    const discountNote =
      res.clanDiscountPct > 0 ? ` *(Clan -${res.clanDiscountPct}% discount applied)*` : "";

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle(`Card Auction Opened · ${res.auction.id}`)
        .setDescription(
          [
            `${formatMention(userId)} put **${ch?.name ?? res.auction.card.characterId}** \`#${res.auction.card.printNumber}\` (${"★".repeat(res.auction.card.stars)}) [\`${res.auction.cardCode}\`] up for auction!`,
            "",
            `• Opening Bid: **${res.auction.startPrice.toLocaleString()} Gold**`,
            `• Listing Fee Burned: **${res.listingFeeBurned.toLocaleString()} Gold**${discountNote}`,
            `• Closes: <t:${endsSec}:F> (<t:${endsSec}:R>)`,
            `• Anti-Snipe Shield: Bids inside the final **2 minutes** extend the timer by +2m`,
            `• Escrow Lock: Card is safely locked until auction closes (5% settlement tax on sale)`,
          ].join("\n")
        )
        .setFooter({ text: `Bid with: kbid ${res.auction.id} ${res.auction.minNextBid}` }),
      buttons: [
        {
          customId: `${AUCTION_ACTION_BUTTON_PREFIX}:quickbid:${res.auction.id}:${res.auction.minNextBid}`,
          label: `Quick Bid (${res.auction.minNextBid.toLocaleString()}g)`,
          disabled: false,
          style: "primary",
        },
      ],
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Card Auction", err.message);
    throw err;
  }
}

export function handleAuctionActionButton(
  db: KageraDatabase,
  userId: string,
  customId: string,
  options: { now?: number } = {}
): DiscordInteractiveButtonResult {
  const now = options.now ?? Date.now();
  const parts = customId.split(":");
  const action = parts[1];

  try {
    if (action === "quickbid") {
      const auctionId = parts[2];
      const amount = Number.parseInt(parts[3] ?? "0", 10);
      const res = placeCardAuctionBidTx(db, userId, auctionId, amount, now);
      const otText = res.overtimeTriggered ? " · **ANTI-SNIPE OVERTIME (+2m)!**" : "";
      const refundText =
        res.previousBidderId && res.refundedAmount > 0
          ? ` (${formatMention(res.previousBidderId)} refunded **${res.refundedAmount.toLocaleString()} Gold**)`
          : "";
      const reply = buildAuctionHouseListReply(
        db,
        now,
        `${formatMention(userId)} bid **${res.auction.currentBid.toLocaleString()} Gold** on \`${res.auction.id}\`${refundText}${otText}`
      );
      return { ok: true, reply };
    }

    return { ok: true, reply: buildAuctionHouseListReply(db, now) };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ===========================================================================
// 3. GLOBAL BLACK MARKET (kbm / kblackmarket / /blackmarket)
// ===========================================================================

export interface BlackMarketCommandOptions {
  now?: number;
  allowRemoteAutoFetch?: boolean;
  bidderNames?: Record<string, string>;
  randomFn?: () => number;
}

export const BLACK_MARKET_LOCKED = false;

export function isBlackMarketLocked(): boolean {
  return BLACK_MARKET_LOCKED && process.env.KAGERA_UNLOCK_BLACK_MARKET?.trim().toLowerCase() !== "true";
}

function buildBlackMarketLockedReply(): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(COLOR_CRIMSON)
      .setTitle("🔒 Black Market Locked")
      .setDescription(
        "The **KAGERA Black Market (`kbm`)** is currently locked.\nPlayer auctions (`kauction`) and the marketplace (`kmarket`) remain open."
      ),
  };
}

export async function handleBlackMarketCommand(
  db: KageraDatabase,
  userId: string = DEFAULT_PLAYER_ID,
  options: BlackMarketCommandOptions = {}
): Promise<DiscordCommandReply> {
  if (isBlackMarketLocked()) {
    return buildBlackMarketLockedReply();
  }
  const now = options.now ?? Date.now();
  const { slots, settledPrevious } = getOrRefreshBlackMarketTx(db, {
    now,
    randomFn: options.randomFn,
  });

  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);
  const renderItems: BlackMarketRenderSlotItem[] = await Promise.all(
    slots.map(async (slot) => {
      const resolved = await resolveAndLoadServerCardArtwork(
        db,
        slot.characterId,
        rosterArtUrls,
        rosterArtCrops,
        undefined,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch ?? false }
      );
      const wishlistCount = getCharacterWishlistCountFromDb(db, slot.characterId);
      return {
        slot,
        artwork: resolved.artwork,
        crop: resolved.crop,
        wishlistCount,
        highestBidderName: slot.highestBidderId
          ? formatShortName(slot.highestBidderId, options.bidderNames)
          : null,
      };
    })
  );

  const png = await renderBlackMarketShowcasePng({ items: renderItems, now });

  const slotLines = slots.map((s) => {
    const endsSec = Math.floor(s.endsAt / 1000);
    const curLabel = formatCurrencyLabel(s.currency);
    const leadText =
      s.highestBidderId && s.currentBid > 0
        ? `**${s.currentBid.toLocaleString()} ${curLabel}** by ${formatMention(s.highestBidderId)} (${s.bidCount} bid${s.bidCount === 1 ? "" : "s"})`
        : `Min **${s.minBid.toLocaleString()} ${curLabel}** *(Open)*`;
    const otBadge = s.overtimeCount > 0 ? ` · **OT×${s.overtimeCount}**` : "";
    return `**Slot ${s.slotLetter}** · ${s.character.name} \`#${s.printNumber}\` (${"★".repeat(s.stars)}) — ${leadText} · Min Next: **${s.minNextBid.toLocaleString()} ${curLabel}** · <t:${endsSec}:R>${otBadge}`;
  });

  const settledNote =
    settledPrevious.filter((r) => r.winnerId).length > 0
      ? `\n*Previous rotation delivered ${settledPrevious.filter((r) => r.winnerId).length} minted vault card(s).*`
      : "";

  const embed = new EmbedBuilder()
    .setColor(COLOR_CRIMSON)
    .setTitle("Kagera Black Market · 6-Hour Curated Vault")
    .setDescription(
      [
        "100% of winning bids are **permanently burned** to keep Gold, Gems, and Ink scarce. Outbid funds return instantaneously.",
        "",
        ...slotLines,
        settledNote,
      ]
        .filter(Boolean)
        .join("\n")
    )
    .setImage("attachment://kagera-black-market.png")
    .setFooter({
      text: "Bid: kbid <A|B|C|D> <amount>  ·  2-minute anti-snipe overtime active on every slot",
    });

  return {
    embed,
    attachment: { filename: "kagera-black-market.png", buffer: png },
    buttons: [
      {
        customId: `${BLACK_MARKET_BUTTON_PREFIX}:refresh`,
        label: "Refresh Black Market",
        disabled: false,
        style: "secondary",
      },
    ],
  };
}

export async function handleBlackMarketButton(
  db: KageraDatabase,
  userId: string,
  _customId: string,
  options: BlackMarketCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  if (isBlackMarketLocked()) {
    return {
      ok: false,
      ephemeralMessage: "🔒 The Black Market (`kbm`) is currently locked.",
    };
  }
  const reply = await handleBlackMarketCommand(db, userId, options);
  return { ok: true, reply };
}

// ===========================================================================
// 4. UNIFIED BIDDING COMMAND (kbid / /bid)
//    Routes A-D -> Black Market | auctionId/cardCode -> Player Card Auction
// ===========================================================================

export function handleBidCommand(
  db: KageraDatabase,
  bidderId: string = DEFAULT_PLAYER_ID,
  args: string[] = [],
  options: { now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const target = (args[0] ?? "").trim();
  const amount = Number.parseInt(args[1] ?? "", 10);

  if (!target || !Number.isFinite(amount) || amount <= 0) {
    return errReply(
      "Bid Usage",
      [
        "**Black Market Bid:** `kbid <A|B|C|D> <amount>` *(e.g. `kbid A 150`)*",
        "**Player Auction Bid:** `kbid <auctionId|cardCode> <gold>` *(e.g. `kbid auc_1a2b3c 600`)*",
      ].join("\n")
    );
  }

  try {
    const upperTarget = target.toUpperCase() as BlackMarketSlotLetter;
    if (BLACK_MARKET_SLOTS.includes(upperTarget)) {
      if (isBlackMarketLocked()) {
        return errReply(
          "🔒 Black Market Locked",
          "Bidding on Black Market slots (`A–D`) is currently locked.\nPlayer auctions (`kbid <auctionId> <gold>`) remain open."
        );
      }
      const res = placeBlackMarketBidTx(db, bidderId, upperTarget, amount, now);
      const curLabel = formatCurrencyLabel(res.slot.currency);
      const endsSec = Math.floor(res.slot.endsAt / 1000);
      const lines = [
        `${formatMention(bidderId)} now leads **Black Market Slot ${res.slot.slotLetter}** (**${res.slot.character.name} #${res.slot.printNumber}**) with **${res.slot.currentBid.toLocaleString()} ${curLabel}**!`,
        res.previousBidderId && res.refundedAmount > 0
          ? `↩️ ${formatMention(res.previousBidderId)} was instantaneously refunded **${res.refundedAmount.toLocaleString()} ${curLabel}**.`
          : "",
        res.overtimeTriggered
          ? `⏱️ **ANTI-SNIPE OVERTIME TRIGGERED!** Slot ${res.slot.slotLetter} extended to <t:${endsSec}:R>.`
          : `Closes <t:${endsSec}:R> · Min Next Bid: **${res.slot.minNextBid.toLocaleString()} ${curLabel}**`,
      ].filter(Boolean);

      return {
        embed: new EmbedBuilder()
          .setColor(res.overtimeTriggered ? COLOR_CRIMSON : COLOR_MINT)
          .setTitle(`Black Market Bid Placed · Slot ${res.slot.slotLetter}`)
          .setDescription(lines.join("\n")),
      };
    }

    // Otherwise route to Player Card Auction
    const res = placeCardAuctionBidTx(db, bidderId, target, amount, now);
    const ch = getCharacterById(res.auction.card.characterId);
    const endsSec = Math.floor(res.auction.endsAt / 1000);
    const lines = [
      `${formatMention(bidderId)} now leads Auction \`${res.auction.id}\` (**${ch?.name ?? res.auction.card.characterId} #${res.auction.card.printNumber}** [\`${res.auction.cardCode}\`]) with **${res.auction.currentBid.toLocaleString()} Gold**!`,
      res.previousBidderId && res.refundedAmount > 0
        ? `↩️ ${formatMention(res.previousBidderId)} was instantaneously refunded **${res.refundedAmount.toLocaleString()} Gold**.`
        : "",
      res.overtimeTriggered
        ? `⏱️ **ANTI-SNIPE OVERTIME TRIGGERED!** Auction extended to <t:${endsSec}:R>.`
        : `Closes <t:${endsSec}:R> · Min Next Bid: **${res.auction.minNextBid.toLocaleString()} Gold**`,
    ].filter(Boolean);

    return {
      embed: new EmbedBuilder()
        .setColor(res.overtimeTriggered ? COLOR_CRIMSON : COLOR_MINT)
        .setTitle(`Auction Bid Placed · ${res.auction.id}`)
        .setDescription(lines.join("\n"))
        .setFooter({ text: `Instant atomic escrow · Outbid funds return automatically` }),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Bid Rejected", err.message);
    throw err;
  }
}

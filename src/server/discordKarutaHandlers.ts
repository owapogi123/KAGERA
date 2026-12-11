import { EmbedBuilder } from "discord.js";
import { renderAlbumPagePng, renderTripleDropSpreadPng } from "../render";
import { getCharacterById } from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
import {
  BOND_REQUIRED_AFFECTION,
  type DateBoardState,
  type DateDirection,
  DATE_TILE_INFO,
  renderDateBoardAscii,
} from "../web/engine/dateEngine";
import type { DyeTier } from "../web/engine/dyeUtils";
import {
  CARD_ALIAS_INK_COST,
  CLAN_CREATE_GOLD_COST,
  CLAN_MAX_PERK_LEVEL,
  CLAN_PERK_BASE_COST,
} from "../web/engine/economy";
import type { ActiveDropSlot, OwnedCard } from "../web/engine/gacha";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
} from "./discordHandlers";
import {
  type DropWishlistMatch,
  EconomyError,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
  getFullState,
} from "./economyService";
import {
  type BlackMarketCurrency,
  SERVER_DROP_MIN_INTERVAL_MINUTES,
  attemptServerDropSlotTx,
  bondCardTx,
  clearAlbumSlotTx,
  configureServerDropChannelTx,
  createAlbumTx,
  createClanTx,
  deleteAlbumTx,
  donateToClanTx,
  equipDyeOnCardTx,
  finishDateVisitTx,
  getAlbumCardsForRender,
  getBlackMarketOverview,
  getClanDetail,
  getClanLeaderboard,
  joinClanTx,
  leaveClanTx,
  listCardOnBlackMarketTx,
  moveDateVisitTx,
  placeBlackMarketBidTx,
  removeDyeFromCardTx,
  resolveServerDropContestTx,
  rollDyeBottleTx,
  setAlbumSlotTx,
  setCardAliasTx,
  spawnBurnedCardAuctionTx,
  startDateVisitTx,
  triggerServerDropTx,
  upgradeClanPerkTx,
} from "./karutaService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import { multiTagCardsTx } from "./socialService";

export const DATE_BUTTON_PREFIX = "kagera_date";
export const SERVER_DROP_CLAIM_PREFIX = "kagera_sdrop";

const COLOR_PRIMARY = 0xe04f5f;
const COLOR_GOLD = 0xf5c84c;
const COLOR_SUCCESS = 0x4cc99b;
const COLOR_ERROR = 0xd9485b;

function formatUserRef(userId: string): string {
  if (/^\d{15,22}$/.test(userId)) return `<@${userId}>`;
  if (userId === "local_player") return "Web Vault";
  return `\`${userId.slice(0, 24)}\``;
}

function formatStarsText(stars: number): string {
  return "★".repeat(stars) + "☆".repeat(Math.max(0, 5 - stars));
}

function formatRemaining(ms: number): string {
  const safe = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function errorReply(title: string, description: string): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(COLOR_ERROR)
      .setTitle(title)
      .setDescription(description),
  };
}

// ---------------------------------------------------------------------------
// 1. WISHLIST DROP PINGS
// ---------------------------------------------------------------------------

export function formatWishlistPingContent(
  wishlistMatches: readonly DropWishlistMatch[],
  isServerDrop: boolean = false
): string | undefined {
  if (!wishlistMatches || wishlistMatches.length === 0) return undefined;

  const lines: string[] = [];
  for (const match of wishlistMatches) {
    const ch = getCharacterById(match.characterId);
    const mentions = match.userIds
      .filter((uid) => uid !== "local_player")
      .slice(0, 15)
      .map((uid) => formatUserRef(uid));
    if (mentions.length === 0) continue;
    lines.push(`**${ch.name}** (${mentions.join(" ")})`);
  }

  if (lines.length === 0) return undefined;
  const header = isServerDrop ? "Server Drop wishlist:" : "Wishlist drop:";
  return `${header} ${lines.join(" · ")}`.slice(0, 1900);
}

// ---------------------------------------------------------------------------
// 2. MULTI-TAG (k!mt <tag|clear> <code1> <code2> ...)
// ---------------------------------------------------------------------------

export function handleMultiTagCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string,
  now: number = Date.now()
): DiscordCommandReply {
  const tokens = rawArgs.trim().split(/[\s,]+/).filter(Boolean);
  if (tokens.length < 2) {
    return errorReply(
      "Usage",
      "Use `k!mt <tag|clear> <code1> <code2> ...` (example: `k!mt fav k7m ab3 cd9`)."
    );
  }

  const rawTag = tokens[0];
  const codes = tokens.slice(1);
  const clearMode = rawTag.toLowerCase() === "clear" || rawTag.toLowerCase() === "none";

  try {
    const res = multiTagCardsTx(db, userId, clearMode ? null : rawTag, codes, now);
    const codeList = res.updatedCodes.map((c) => `\`${c}\``).join(", ");
    const description = res.tag
      ? `${formatUserRef(userId)} tagged **${res.updatedCodes.length}** card${res.updatedCodes.length === 1 ? "" : "s"} as \`#${res.tag}\`: ${codeList}`
      : `${formatUserRef(userId)} cleared tags from **${res.updatedCodes.length}** card${res.updatedCodes.length === 1 ? "" : "s"}: ${codeList}`;

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setTitle("Multi-Tag Updated")
        .setDescription(description),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply("Multi-Tag Failed", err.message);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 3. CARD ALIAS (k!alias <code> <nickname|clear>)
// ---------------------------------------------------------------------------

export function handleAliasCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawAlias: string,
  now: number = Date.now()
): DiscordCommandReply {
  const code = rawCode.trim();
  const aliasArg = rawAlias.trim();
  if (!code || !aliasArg) {
    return errorReply(
      "Usage",
      `Use \`k!alias <code> <nickname>\` (costs ${CARD_ALIAS_INK_COST} Ink Essence) or \`k!alias <code> clear\` (free).`
    );
  }

  try {
    const res = setCardAliasTx(db, userId, code, aliasArg, now);
    const ch = getCharacterById(res.card.characterId);
    const description = res.alias
      ? `${formatUserRef(userId)} set alias **${res.alias}** on **${ch.name}** \`[${res.card.code}]\` (-${res.inkSpent} Ink Essence).`
      : `${formatUserRef(userId)} cleared the alias on **${ch.name}** \`[${res.card.code}]\`.`;

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setTitle(res.alias ? "Card Alias Set" : "Card Alias Cleared")
        .setDescription(description),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply("Alias Failed", err.message);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 4. RANDOM DYES & MYSTIC DYES (k!dye / k!dyes / k!rolldye)
// ---------------------------------------------------------------------------

export function handleDyeCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string,
  options: { now?: number; randomFn?: () => number; forceList?: boolean; forceRoll?: boolean } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  const first = (tokens[0] ?? "").toLowerCase();

  // List owned dyes
  if (options.forceList || (!options.forceRoll && (!first || first === "list" || first === "ls"))) {
    const state = getFullState(db, userId, now);
    const dyes = state.dyes ?? [];
    const lines =
      dyes.length === 0
        ? [
            "You have no uncorked dyes yet.",
            `Bottles owned: **${state.inventory.dye_bottle}** Random Dye Bottle · **${state.inventory.mystic_dye_bottle}** Mystic Dye Bottle.`,
            "Run `k!dye roll` or `k!dye roll mystic` to uncork a bottle.",
          ]
        : dyes.slice(0, 15).map((d, idx) => {
            const hexText = d.secondaryHex ? `${d.hexColor} -> ${d.secondaryHex}` : d.hexColor;
            const status = d.equippedCardCode ? `on \`${d.equippedCardCode}\`` : "unequipped";
            return `\`${idx + 1}.\` \`${d.id}\` · **${d.name}** (\`${hexText}\`) · ${d.rarityLabel} · ${status}`;
          });

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(`Dyes · ${dyes.length}`)
        .setDescription(lines.join("\n"))
        .setFooter({
          text: `Bottles: ${state.inventory.dye_bottle} Standard, ${state.inventory.mystic_dye_bottle} Mystic · Apply: k!dye <code> <dye_id>`,
        }),
    };
  }

  // Roll a new random dye from bottle
  if (options.forceRoll || first === "roll" || first === "uncork" || first === "open") {
    const tierArg = options.forceRoll ? first : (tokens[1] ?? "").toLowerCase();
    const tier: DyeTier = tierArg === "mystic" || tierArg === "m" ? "mystic" : "standard";
    try {
      const res = rollDyeBottleTx(db, userId, tier, { now, randomFn: options.randomFn });
      const hexDisplay = res.dye.secondaryHex
        ? `\`${res.dye.hexColor}\` -> \`${res.dye.secondaryHex}\``
        : `\`${res.dye.hexColor}\``;
      const colorInt = Number.parseInt(res.dye.hexColor.replace("#", ""), 16);
      return {
        embed: new EmbedBuilder()
          .setColor(Number.isFinite(colorInt) ? colorInt : COLOR_GOLD)
          .setTitle(tier === "mystic" ? "Mystic Dye Rolled" : "Random Dye Rolled")
          .setDescription(
            `${formatUserRef(userId)} uncorked **${res.dye.name}** (${res.dye.rarityLabel})\n` +
              `Hex: ${hexDisplay} · ID: \`${res.dye.id}\`\n` +
              `Apply with \`k!dye <card_code> ${res.dye.id}\`.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) {
        return errorReply("Roll Dye Failed", err.message);
      }
      throw err;
    }
  }

  // Remove dye from card: k!dye remove <code> OR k!dye <code> remove
  if (first === "remove" || first === "unbind" || (tokens[1] ?? "").toLowerCase() === "remove") {
    const code = first === "remove" || first === "unbind" ? tokens[1] ?? "" : tokens[0] ?? "";
    if (!code) {
      return errorReply("Usage", "Use `k!dye remove <code>` to unbind an equipped dye (uses 1 Swap Orb).");
    }
    try {
      const res = removeDyeFromCardTx(db, userId, code, now);
      const ch = getCharacterById(res.card.characterId);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Dye Removed")
          .setDescription(
            `${formatUserRef(userId)} unbound the dye from **${ch.name}** \`[${res.card.code}]\`. The dye returned to your vault.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) {
        return errorReply("Remove Dye Failed", err.message);
      }
      throw err;
    }
  }

  // Equip dye on card: k!dye <code> <dyeId>
  const cardCode = tokens[0] ?? "";
  const dyeId = tokens[1] ?? "";
  if (!cardCode || !dyeId) {
    return errorReply(
      "Usage",
      "Use `k!dye roll [mystic]`, `k!dyes`, `k!dye <code> <dye_id>`, or `k!dye remove <code>`."
    );
  }

  try {
    const res = equipDyeOnCardTx(db, userId, cardCode, dyeId, now);
    const ch = getCharacterById(res.card.characterId);
    const hexDisplay = res.dye.secondaryHex
      ? `${res.dye.hexColor} -> ${res.dye.secondaryHex}`
      : res.dye.hexColor;
    const colorInt = Number.parseInt(res.dye.hexColor.replace("#", ""), 16);
    return {
      embed: new EmbedBuilder()
        .setColor(Number.isFinite(colorInt) ? colorInt : COLOR_SUCCESS)
        .setTitle("Dye Applied")
        .setDescription(
          `${formatUserRef(userId)} applied **${res.dye.name}** (\`${hexDisplay}\`) to **${ch.name}** \`[${res.card.code}]\`.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply("Apply Dye Failed", err.message);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 5. ALBUMS (k!album / k!ka)
// ---------------------------------------------------------------------------

export async function handleAlbumCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const trimmed = rawArgs.trim();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const sub = (tokens[0] ?? "").toLowerCase();

  // List albums
  if (!sub || sub === "list" || sub === "ls") {
    const state = getFullState(db, userId, now);
    const albums = state.albums ?? [];
    if (albums.length === 0) {
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_PRIMARY)
          .setTitle("Albums · 0")
          .setDescription(
            `${formatUserRef(userId)}, you have no albums yet.\n` +
              "Create one with `k!album create <name> [obsidian|crimson|gold|jade|cobalt]`."
          ),
      };
    }

    const lines = albums.map((a, idx) => {
      const filled = a.slots.filter(Boolean).length;
      return `\`${idx + 1}.\` **${a.name}** · ${filled}/8 cards · Theme: \`${a.theme}\``;
    });

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(`Albums · ${albums.length}`)
        .setDescription(lines.join("\n"))
        .setFooter({
          text: "View: k!album view <name> · Add: k!album add <name> <slot 1-8> <code>",
        }),
    };
  }

  // Create album: k!album create <name> [theme]
  if (sub === "create" || sub === "new") {
    const restTokens = tokens.slice(1);
    if (restTokens.length === 0) {
      return errorReply(
        "Usage",
        "Use `k!album create <name> [obsidian|crimson|gold|jade|cobalt]`."
      );
    }
    const lastLower = restTokens[restTokens.length - 1].toLowerCase();
    const validThemes = new Set(["obsidian", "crimson", "gold", "jade", "cobalt"]);
    let theme = "obsidian";
    let nameTokens = restTokens;
    if (restTokens.length >= 2 && validThemes.has(lastLower)) {
      theme = lastLower;
      nameTokens = restTokens.slice(0, -1);
    }
    const name = nameTokens.join(" ");
    try {
      const res = createAlbumTx(db, userId, name, theme, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Album Created")
          .setDescription(
            `${formatUserRef(userId)} created album **${res.album.name}** (theme: \`${res.album.theme}\`).\n` +
              `Add cards with \`k!album add ${res.album.name} 1 <code>\`.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Create Album Failed", err.message);
      throw err;
    }
  }

  // Add card to slot: k!album add <albumName> <slot1-8> <code>
  if (sub === "add" || sub === "set" || sub === "put") {
    if (tokens.length < 4) {
      return errorReply("Usage", "Use `k!album add <album_name> <slot 1-8> <code>`.");
    }
    const cardCode = tokens[tokens.length - 1];
    const slotNum = Number(tokens[tokens.length - 2]);
    const albumName = tokens.slice(1, -2).join(" ");
    if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > 8) {
      return errorReply("Invalid Slot", "Slot number must be between 1 and 8.");
    }
    try {
      const res = setAlbumSlotTx(db, userId, albumName, slotNum - 1, cardCode, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Album Slot Updated")
          .setDescription(
            `Placed \`[${cardCode}]\` in **${res.album.name}** slot **#${slotNum}**.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Album Update Failed", err.message);
      throw err;
    }
  }

  // Remove slot: k!album remove <albumName> <slot1-8>
  if (sub === "remove" || sub === "clear" || sub === "rm") {
    if (tokens.length < 3) {
      return errorReply("Usage", "Use `k!album remove <album_name> <slot 1-8>`.");
    }
    const slotNum = Number(tokens[tokens.length - 1]);
    const albumName = tokens.slice(1, -1).join(" ");
    if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > 8) {
      return errorReply("Invalid Slot", "Slot number must be between 1 and 8.");
    }
    try {
      const res = clearAlbumSlotTx(db, userId, albumName, slotNum - 1, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Album Slot Cleared")
          .setDescription(`Cleared slot **#${slotNum}** in **${res.album.name}**.`),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Album Update Failed", err.message);
      throw err;
    }
  }

  // Delete album: k!album delete <albumName>
  if (sub === "delete" || sub === "del") {
    const albumName = tokens.slice(1).join(" ");
    if (!albumName) {
      return errorReply("Usage", "Use `k!album delete <album_name>`.");
    }
    try {
      const res = deleteAlbumTx(db, userId, albumName, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Album Deleted")
          .setDescription(`Deleted album **${res.deletedName}**. Your cards remain in your vault.`),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Delete Album Failed", err.message);
      throw err;
    }
  }

  // View album PNG: k!album view <name> OR k!album <name>
  const targetName = sub === "view" || sub === "show" ? tokens.slice(1).join(" ") : trimmed;
  if (!targetName) {
    return errorReply("Usage", "Use `k!album view <album_name>`.");
  }

  try {
    const { album, cards } = getAlbumCardsForRender(db, userId, targetName);
    const state = getFullState(db, userId, now);
    const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);

    const renderSlots = await Promise.all(
      cards.map(async (card, idx) => {
        if (!card) return null;
        const resolved = await resolveAndLoadServerCardArtwork(
          db,
          card.characterId,
          rosterArtUrls,
          rosterArtCrops,
          card.customPortraitUrl,
          { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
        );
        return {
          card,
          wishlistCount: getCharacterWishlistCountFromDb(db, card.characterId),
          isWishlisted: state.wishlistedCharacterIds.includes(card.characterId),
          artwork: resolved.artwork,
          crop: resolved.crop,
          timeSec: 0.9 + idx * 0.2,
        };
      })
    );

    const pngBuffer = await renderAlbumPagePng({
      albumName: album.name,
      theme: album.theme,
      slots: renderSlots,
    });
    const safeSlug = album.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "album";
    const filename = `kagera-album-${safeSlug}.png`;
    const filled = cards.filter(Boolean).length;

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle(`Album · ${album.name}`)
        .setDescription(
          `${formatUserRef(userId)} · ${filled}/8 slots filled · Theme: \`${album.theme}\``
        )
        .setImage(`attachment://${filename}`),
      attachment: { buffer: pngBuffer, filename },
    };
  } catch (err) {
    if (err instanceof EconomyError) return errorReply("Album Not Found", err.message);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 6. BLACK MARKET AUCTIONS (k!bm)
// ---------------------------------------------------------------------------

export function handleBlackMarketCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string,
  now: number = Date.now()
): DiscordCommandReply {
  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  const sub = (tokens[0] ?? "").toLowerCase();

  // List a card for auction: k!bm list <code> <startingBid> [gold|tickets] [minutes]
  if (sub === "list" || sub === "sell" || sub === "auction") {
    const code = tokens[1] ?? "";
    const bidNum = Number(tokens[2]);
    if (!code || !Number.isInteger(bidNum) || bidNum < 1) {
      return errorReply(
        "Usage",
        "Use `k!bm list <code> <starting_bid> [gold|tickets] [duration_mins]`."
      );
    }
    const rawCurrency = (tokens[3] ?? "gold").toLowerCase();
    const currency: BlackMarketCurrency =
      rawCurrency === "t" || rawCurrency === "ticket" || rawCurrency === "tickets"
        ? "tickets"
        : "gold";
    const durationMin = tokens[4] ? Number(tokens[4]) : 60;

    try {
      const res = listCardOnBlackMarketTx(db, userId, code, bidNum, currency, durationMin, now);
      const ch = getCharacterById(res.auction.characterId);
      const unit = res.auction.currency === "tickets" ? "Tickets" : "Gold";
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_GOLD)
          .setTitle("Black Market Auction Listed")
          .setDescription(
            `${formatUserRef(userId)} listed **${ch.name}** \`[${res.auction.cardCode}]\` (#${res.auction.printNumber} · ${formatStarsText(res.auction.stars)})\n` +
              `Auction ID: \`${res.auction.id}\` · Starting Bid: **${res.auction.startingBid.toLocaleString()} ${unit}**\n` +
              `Ends <t:${Math.floor(res.auction.endsAt / 1000)}:R>. Bid with \`k!bm bid ${res.auction.id} <amount>\`.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Black Market List Failed", err.message);
      throw err;
    }
  }

  // Bid on an auction: k!bm bid <auctionId> <amount>
  if (sub === "bid") {
    const auctionId = tokens[1] ?? "";
    const amount = Number(tokens[2]);
    if (!auctionId || !Number.isInteger(amount) || amount < 1) {
      return errorReply("Usage", "Use `k!bm bid <auction_id> <amount>`.");
    }
    try {
      const res = placeBlackMarketBidTx(db, userId, auctionId, amount, now);
      const ch = getCharacterById(res.auction.characterId);
      const unit = res.auction.currency === "tickets" ? "Tickets" : "Gold";
      const outbidNote =
        res.previousBidderId && res.previousBidRefunded > 0
          ? `\nRefunded **${res.previousBidRefunded.toLocaleString()} ${unit}** to ${formatUserRef(res.previousBidderId)}.`
          : "";
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Bid Placed")
          .setDescription(
            `${formatUserRef(userId)} bid **${res.auction.currentBid.toLocaleString()} ${unit}** on **${ch.name}** \`[${res.auction.cardCode}]\` (\`${res.auction.id}\`).${outbidNote}\n` +
              `Ends <t:${Math.floor(res.auction.endsAt / 1000)}:R>.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Bid Failed", err.message);
      throw err;
    }
  }

  // Spawn real burned-card archive auction: k!bm spawn [duration_mins]
  if (sub === "spawn" || sub === "burned" || sub === "archive") {
    const durationMin = tokens[1] ? Number(tokens[1]) : 60;
    try {
      const res = spawnBurnedCardAuctionTx(db, { durationMinutes: durationMin, now });
      const ch = getCharacterById(res.auction.characterId);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_GOLD)
          .setTitle("Burned Card Recovered for Auction")
          .setDescription(
            `**${ch.name}** \`[${res.auction.cardCode}]\` (#${res.auction.printNumber} · ${formatStarsText(res.auction.stars)}) entered the Black Market from the burned archive.\n` +
              `Auction ID: \`${res.auction.id}\` · Starting Bid: **${res.auction.startingBid.toLocaleString()} Gold**\n` +
              `Ends <t:${Math.floor(res.auction.endsAt / 1000)}:R>. Bid with \`k!bm bid ${res.auction.id} <amount>\`.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Archive Empty", err.message);
      throw err;
    }
  }

  // Default: view active Black Market auctions
  const overview = getBlackMarketOverview(db, now);
  if (overview.activeAuctions.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle("Black Market · 0 Active Auctions")
        .setDescription(
          `No active auctions right now.\n` +
            `Burned Vault Archive: **${overview.burnedArchiveCount}** card${overview.burnedArchiveCount === 1 ? "" : "s"} waiting.\n\n` +
            `List a card: \`k!bm list <code> <bid> [gold|tickets]\`${overview.burnedArchiveCount > 0 ? "\nRecover burned card: `k!bm spawn`" : ""}`
        ),
    };
  }

  const lines = overview.activeAuctions.slice(0, 12).map((a) => {
    const ch = getCharacterById(a.characterId);
    const unit = a.currency === "tickets" ? "Tickets" : "Gold";
    const bidStr =
      a.currentBid > 0
        ? `**${a.currentBid.toLocaleString()} ${unit}** (${a.bidCount} bid${a.bidCount === 1 ? "" : "s"})`
        : `Start **${a.startingBid.toLocaleString()} ${unit}**`;
    const tag = a.source === "burned" ? "[Burned]" : "[Player]";
    return `\`${a.id}\` ${tag} · **${ch.name}** \`[${a.cardCode}]\` #${a.printNumber} ${formatStarsText(a.stars)} · ${bidStr} · ${formatRemaining(a.endsAt - now)}`;
  });

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle(`Black Market · ${overview.activeAuctions.length} Active`)
      .setDescription(lines.join("\n"))
      .setFooter({
        text: `Archive: ${overview.burnedArchiveCount} burned · Bid: k!bm bid <id> <amount> · List: k!bm list <code> <bid>`,
      }),
  };
}

// ---------------------------------------------------------------------------
// 7. DATING / VISIT MINIGAME & KOIBITO BOND (k!visit / k!bond)
// ---------------------------------------------------------------------------

function buildDateBoardReply(
  userId: string,
  board: DateBoardState,
  card: OwnedCard | undefined,
  banner?: string
): DiscordCommandReply {
  const ch = card ? getCharacterById(card.characterId) : null;
  const titleName = card?.alias?.trim() || ch?.name || board.cardCode;
  const ascii = renderDateBoardAscii(board);
  const recentLog = board.events.slice(-2).join("\n");
  const legend =
    "`@` You · `C` Cafe (+6) · `H` Shrine (+9) · `G` Boutique (+8) · `F` Florist (+5) · `P` Park (+4) · `T` Tea (+3, +2 steps) · `R` Rain (-2, -1 step)";

  const descParts = [
    `${formatUserRef(userId)} visiting **${titleName}** \`[${board.cardCode}]\``,
    banner ? `> ${banner}` : null,
    `Steps left: **${board.stepsLeft}** · Visit Affection: **+${board.affectionEarned}**`,
    `\`\`\`\n${ascii}\n\`\`\``,
    recentLog,
    legend,
  ].filter((x): x is string => Boolean(x));

  const canUp = board.playerY > 0;
  const canDown = board.playerY < board.size - 1;
  const canLeft = board.playerX > 0;
  const canRight = board.playerX < board.size - 1;

  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${DATE_BUTTON_PREFIX}:${userId}:up`,
      label: "Up",
      disabled: !canUp,
      style: "primary",
    },
    {
      customId: `${DATE_BUTTON_PREFIX}:${userId}:down`,
      label: "Down",
      disabled: !canDown,
      style: "primary",
    },
    {
      customId: `${DATE_BUTTON_PREFIX}:${userId}:left`,
      label: "Left",
      disabled: !canLeft,
      style: "primary",
    },
    {
      customId: `${DATE_BUTTON_PREFIX}:${userId}:right`,
      label: "Right",
      disabled: !canRight,
      style: "primary",
    },
    {
      customId: `${DATE_BUTTON_PREFIX}:${userId}:finish`,
      label: "Finish",
      disabled: false,
      style: "secondary",
    },
  ];

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_PRIMARY)
      .setTitle(`Visit · ${titleName}`)
      .setDescription(descParts.join("\n")),
    buttons,
  };
}

export function handleVisitCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  options: { now?: number; randomFn?: () => number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  try {
    const res = startDateVisitTx(db, userId, rawCode, { now, randomFn: options.randomFn });
    const card = res.state.cards.find((c) => c.code === res.board.cardCode);
    return buildDateBoardReply(
      userId,
      res.board,
      card,
      res.resumed ? "Resumed active visit." : undefined
    );
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply("Visit Unavailable", err.message);
    }
    throw err;
  }
}

export function handleDateButton(
  db: KageraDatabase,
  clickerId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== DATE_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid visit control." };
  }
  const [, ownerId, action] = parts;
  if (clickerId !== ownerId) {
    return { ok: false, ephemeralMessage: "Only the player on this visit can control it." };
  }

  try {
    if (action === "finish") {
      const res = finishDateVisitTx(db, ownerId, now);
      const card = res.state.cards.find((c) => c.code === res.cardCode);
      const ch = card ? getCharacterById(card.characterId) : null;
      const bondHint =
        card && !card.isBonded && res.totalCardAffection >= BOND_REQUIRED_AFFECTION
          ? `\nReady to Bond: run \`k!bond ${res.cardCode}\`.`
          : "";
      return {
        ok: true,
        reply: {
          embed: new EmbedBuilder()
            .setColor(COLOR_SUCCESS)
            .setTitle("Visit Complete")
            .setDescription(
              `${formatUserRef(ownerId)} finished visiting **${ch?.name ?? res.cardCode}** \`[${res.cardCode}]\`.\n` +
                `Earned **+${res.affectionEarned} Affection** (Total: **${res.totalCardAffection}**).${bondHint}`
            ),
        },
      };
    }

    if (!["up", "down", "left", "right"].includes(action)) {
      return { ok: false, ephemeralMessage: "Invalid direction." };
    }

    const res = moveDateVisitTx(db, ownerId, action as DateDirection, now);
    const card = res.state.cards.find((c) => c.code === res.board.cardCode);

    if (res.finished) {
      const ch = card ? getCharacterById(card.characterId) : null;
      const effort = card ? computeCardStats(card).effort : 0;
      const bondHint =
        card && !card.isBonded && res.totalCardAffection >= BOND_REQUIRED_AFFECTION
          ? `\nReady to Bond: run \`k!bond ${res.board.cardCode}\`.`
          : "";
      return {
        ok: true,
        reply: {
          embed: new EmbedBuilder()
            .setColor(COLOR_GOLD)
            .setTitle("Visit Complete")
            .setDescription(
              `${res.message}\n\n` +
                `${formatUserRef(ownerId)} earned **+${res.board.affectionEarned} Affection** with **${ch?.name ?? res.board.cardCode}** \`[${res.board.cardCode}]\`.\n` +
                `Total Affection: **${res.totalCardAffection}** · Card Effort: **${effort}**${bondHint}`
            ),
        },
      };
    }

    return {
      ok: true,
      reply: buildDateBoardReply(ownerId, res.board, card, res.message),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function handleBondCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  now: number = Date.now()
): DiscordCommandReply {
  const code = rawCode.trim();
  if (!code) {
    return errorReply(
      "Usage",
      `Use \`k!bond <code>\` once a card reaches ${BOND_REQUIRED_AFFECTION}+ Affection.`
    );
  }
  try {
    const res = bondCardTx(db, userId, code, now);
    const ch = getCharacterById(res.card.characterId);
    const stats = computeCardStats(res.card);
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Bond Sealed")
        .setDescription(
          `${formatUserRef(userId)} sealed a Koibito Bond with **${res.card.alias?.trim() || ch.name}** \`[${res.card.code}]\`.\n` +
            `Affection: **${res.card.affection ?? 0}** · Effort: **${stats.effort}** (+${stats.affectionEffortBonus} Affection & Bond bonus).`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply("Bond Failed", err.message);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 8. CLANS / GUILDS (k!clan / k!guild)
// ---------------------------------------------------------------------------

export function handleClanCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string,
  now: number = Date.now()
): DiscordCommandReply {
  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  const sub = (tokens[0] ?? "").toLowerCase();

  // Leaderboard: k!clan top
  if (sub === "top" || sub === "lb" || sub === "ranks" || sub === "list") {
    const entries = getClanLeaderboard(db, 15);
    if (entries.length === 0) {
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_PRIMARY)
          .setTitle("Clan Rankings")
          .setDescription(
            `No clans exist yet. Found the first clan for **${CLAN_CREATE_GOLD_COST} Gold** with \`k!clan create <TAG> <Name>\`.`
          ),
      };
    }

    const lines = entries.map(
      (e) =>
        `\`#${String(e.rank).padStart(2, " ")}\` **[${e.tag}] ${e.name}** · Lv.${e.level} · Effort **${e.totalEffort.toLocaleString()}** · ${e.memberCount} mem · Treasury ${e.treasuryGold.toLocaleString()}g`
    );

    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Clan Leaderboard")
        .setDescription(lines.join("\n")),
    };
  }

  // Create clan: k!clan create <TAG> <Name...>
  if (sub === "create" || sub === "found") {
    const tag = tokens[1] ?? "";
    const name = tokens.slice(2).join(" ");
    if (!tag || !name) {
      return errorReply(
        "Usage",
        `Use \`k!clan create <TAG> <Clan Name>\` (costs ${CLAN_CREATE_GOLD_COST} Gold, tag 2–5 chars).`
      );
    }
    try {
      const res = createClanTx(db, userId, name, tag, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_GOLD)
          .setTitle("Clan Founded")
          .setDescription(
            `${formatUserRef(userId)} founded **[${res.clan.tag}] ${res.clan.name}** (-${CLAN_CREATE_GOLD_COST} Gold).\n` +
              `Others can join with \`k!clan join ${res.clan.tag}\`.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Create Clan Failed", err.message);
      throw err;
    }
  }

  // Join clan: k!clan join <tag|name>
  if (sub === "join") {
    const query = tokens.slice(1).join(" ");
    if (!query) return errorReply("Usage", "Use `k!clan join <tag_or_name>`.");
    try {
      const res = joinClanTx(db, userId, query, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Joined Clan")
          .setDescription(
            `${formatUserRef(userId)} joined **[${res.clan.tag}] ${res.clan.name}** (${res.clan.memberCount} members).`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Join Clan Failed", err.message);
      throw err;
    }
  }

  // Leave clan
  if (sub === "leave" || sub === "quit") {
    try {
      const res = leaveClanTx(db, userId, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_PRIMARY)
          .setTitle(res.disbanded ? "Clan Disbanded" : "Left Clan")
          .setDescription(
            res.disbanded
              ? `${formatUserRef(userId)} left **${res.clanName}** as the final member; the clan was disbanded.`
              : `${formatUserRef(userId)} left **${res.clanName}**.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Leave Clan Failed", err.message);
      throw err;
    }
  }

  // Donate Gold: k!clan donate <amount>
  if (sub === "donate" || sub === "deposit") {
    const amount = Number(tokens[1]);
    if (!Number.isInteger(amount) || amount < 1) {
      return errorReply("Usage", "Use `k!clan donate <gold_amount>`.");
    }
    try {
      const res = donateToClanTx(db, userId, amount, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_SUCCESS)
          .setTitle("Clan Donation")
          .setDescription(
            `${formatUserRef(userId)} donated **${res.amountDonated.toLocaleString()} Gold** to **[${res.clan.tag}] ${res.clan.name}**.\n` +
              `Treasury: **${res.clan.treasuryGold.toLocaleString()} Gold** · Level **${res.clan.level}**.`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Donation Failed", err.message);
      throw err;
    }
  }

  // Upgrade perk: k!clan upgrade <work|drop>
  if (sub === "upgrade" || sub === "perk" || sub === "up") {
    const perkArg = (tokens[1] ?? "").toLowerCase();
    const perk: "work" | "drop" | null =
      perkArg === "work" || perkArg === "gold"
        ? "work"
        : perkArg === "drop" || perkArg === "cd" || perkArg === "cooldown"
          ? "drop"
          : null;
    if (!perk) {
      return errorReply(
        "Usage",
        "Use `k!clan upgrade work` (+5% Work Gold/lvl) or `k!clan upgrade drop` (-15s Drop cooldown/lvl)."
      );
    }
    try {
      const res = upgradeClanPerkTx(db, userId, perk, now);
      const label = perk === "work" ? "Work Boost (+5% Gold/lvl)" : "Drop Boost (-15s cooldown/lvl)";
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_GOLD)
          .setTitle("Clan Perk Upgraded")
          .setDescription(
            `**[${res.clan.tag}] ${res.clan.name}** upgraded **${label}** to Level **${res.newLevel}/${CLAN_MAX_PERK_LEVEL}** (-${res.costGold.toLocaleString()} Treasury Gold).`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errorReply("Upgrade Failed", err.message);
      throw err;
    }
  }

  // Default: view your clan or instructions
  const state = getFullState(db, userId, now);
  if (!state.clan) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle("Clans")
        .setDescription(
          `${formatUserRef(userId)}, you are not in a clan.\n\n` +
            `Create: \`k!clan create <TAG> <Name>\` (${CLAN_CREATE_GOLD_COST} Gold)\n` +
            `Join: \`k!clan join <TAG>\`\n` +
            `Rankings: \`k!clan top\``
        ),
    };
  }

  const detail = getClanDetail(db, state.clan.clanId);
  if (!detail) {
    return errorReply("Clan Not Found", "Unable to load clan details.");
  }

  const nextWorkCost =
    detail.workBoostLevel < CLAN_MAX_PERK_LEVEL
      ? `${(CLAN_PERK_BASE_COST * (detail.workBoostLevel + 1)).toLocaleString()}g`
      : "MAX";
  const nextDropCost =
    detail.dropBoostLevel < CLAN_MAX_PERK_LEVEL
      ? `${(CLAN_PERK_BASE_COST * (detail.dropBoostLevel + 1)).toLocaleString()}g`
      : "MAX";

  const memberLines = detail.members
    .slice(0, 10)
    .map(
      (m) =>
        `${formatUserRef(m.userId)} (${m.role}) · Donated ${m.donatedGold.toLocaleString()}g`
    );

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle(`[${detail.tag}] ${detail.name} · Lv.${detail.level}`)
      .setDescription(
        `Members: **${detail.memberCount}/30** · Total Effort: **${detail.totalEffort.toLocaleString()}**\n` +
          `Treasury: **${detail.treasuryGold.toLocaleString()} Gold**\n` +
          `Work Boost: **Lv.${detail.workBoostLevel}/${CLAN_MAX_PERK_LEVEL}** (+${detail.workBoostLevel * 5}% Gold · Next: ${nextWorkCost})\n` +
          `Drop Boost: **Lv.${detail.dropBoostLevel}/${CLAN_MAX_PERK_LEVEL}** (-${detail.dropBoostLevel * 15}s CD · Next: ${nextDropCost})\n\n` +
          `**Roster**\n${memberLines.join("\n")}`
      )
      .setFooter({
        text: "k!clan donate <gold> · k!clan upgrade <work|drop> · k!clan top · k!clan leave",
      }),
  };
}

// ---------------------------------------------------------------------------
// 9. SERVER DROPS (NO DROPPER PRIORITY) (k!sdrop)
// ---------------------------------------------------------------------------

export function buildServerDropButtonCustomId(
  channelId: string,
  slotIndex: number,
  cardCode: string
): string {
  return `${SERVER_DROP_CLAIM_PREFIX}:${channelId}:${slotIndex}:${cardCode}`;
}

export function parseServerDropButtonCustomId(
  customId: string
): { channelId: string; slotIndex: number; cardCode: string } | null {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== SERVER_DROP_CLAIM_PREFIX) return null;
  const [, channelId, slotRaw, cardCode] = parts;
  if (!channelId || !/^[0-2]$/.test(slotRaw) || !cardCode) return null;
  return { channelId, slotIndex: Number(slotRaw), cardCode };
}

export function buildServerDropButtonSpecs(
  channelId: string,
  slots: readonly ActiveDropSlot[]
): DiscordButtonSpec[] {
  return slots.map((slot) => {
    const slotNum = slot.slotIndex + 1;
    const attempts = slot.attemptCount ?? 0;
    if (slot.claimed) {
      return {
        customId: buildServerDropButtonCustomId(channelId, slot.slotIndex, slot.card.code),
        label: attempts > 1 ? `Claimed #${slotNum} (${attempts})` : `Claimed #${slotNum}`,
        disabled: true,
        style: "secondary",
      };
    }
    if (slot.contestResolvesAt && attempts > 0) {
      return {
        customId: buildServerDropButtonCustomId(channelId, slot.slotIndex, slot.card.code),
        label: `Claim #${slotNum} (${attempts} fighting)`,
        disabled: false,
        style: "danger",
      };
    }
    return {
      customId: buildServerDropButtonCustomId(channelId, slot.slotIndex, slot.card.code),
      label: `Claim #${slotNum}`,
      disabled: false,
      style: "primary",
    };
  });
}

export async function buildServerDropReply(
  db: KageraDatabase,
  channelId: string,
  options: {
    now?: number;
    randomFn?: () => number;
    allowRemoteAutoFetch?: boolean;
    enforceCooldown?: boolean;
  } = {}
): Promise<DiscordCommandReply> {
  const result = triggerServerDropTx(db, channelId, {
    now: options.now,
    randomFn: options.randomFn,
    enforceCooldown: options.enforceCooldown,
  });

  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, "local_player");
  const renderInputs = await Promise.all(
    result.drop.map(async (slot) => {
      const resolved = await resolveAndLoadServerCardArtwork(
        db,
        slot.card.characterId,
        rosterArtUrls,
        rosterArtCrops,
        slot.card.customPortraitUrl,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      return {
        card: slot.card,
        wishlistCount: getCharacterWishlistCountFromDb(db, slot.card.characterId),
        isWishlisted: result.wishlistMatches.some((m) => m.characterId === slot.card.characterId),
        artwork: resolved.artwork,
        crop: resolved.crop,
        timeSec: 0.75 + slot.slotIndex * 0.45,
      };
    })
  );

  const pngBuffer = await renderTripleDropSpreadPng(renderInputs);
  const filename = `kagera-sdrop-${result.drop.map((s) => s.card.code).join("-")}.png`;
  const hasHighValue = result.drop.some((s) => s.card.printNumber <= 9 || s.card.stars === 5);

  return {
    content: formatWishlistPingContent(result.wishlistMatches, true),
    embed: new EmbedBuilder()
      .setColor(hasHighValue ? COLOR_GOLD : COLOR_PRIMARY)
      .setDescription("Server drop! 3 cards appeared (no dropper priority — fastest grab wins).")
      .setImage(`attachment://${filename}`),
    attachment: { buffer: pngBuffer, filename },
    buttons: buildServerDropButtonSpecs(channelId, result.drop),
  };
}

export async function handleServerDropCommand(
  db: KageraDatabase,
  userId: string,
  channelId: string,
  guildId: string | null,
  rawArgs: string,
  options: { now?: number; randomFn?: () => number; allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  const sub = (tokens[0] ?? "").toLowerCase();

  if (sub === "on" || sub === "enable") {
    const mins = tokens[1] ? Number(tokens[1]) : 15;
    const cfg = configureServerDropChannelTx(db, channelId, guildId, userId, true, mins, now);
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_SUCCESS)
        .setTitle("Server Drops Enabled")
        .setDescription(
          `Automatic Server Drops enabled in this channel every **${cfg.intervalMinutes} minutes** (no dropper priority).`
        ),
    };
  }

  if (sub === "off" || sub === "disable") {
    configureServerDropChannelTx(db, channelId, guildId, userId, false, 15, now);
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_PRIMARY)
        .setTitle("Server Drops Disabled")
        .setDescription("Automatic Server Drops disabled for this channel."),
    };
  }

  try {
    return await buildServerDropReply(db, channelId, {
      now,
      randomFn: options.randomFn,
      allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      enforceCooldown: sub !== "now" && sub !== "force",
    });
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply(
        "Server Drop Unavailable",
        `${err.message}\nConfigure auto-drops with \`k!sdrop on [${SERVER_DROP_MIN_INTERVAL_MINUTES}-720]\`.`
      );
    }
    throw err;
  }
}

export interface ServerDropClaimButtonResult {
  ok: boolean;
  status?: "claimed" | "contested" | "already_claimed";
  ephemeralMessage?: string;
  publicAnnouncement?: string;
  updatedButtons?: DiscordButtonSpec[];
  contestKey?: string;
  resolvesAt?: number | null;
  isNewContest?: boolean;
  channelId?: string;
  slotIndex?: number;
  cardCode?: string;
}

export function handleServerDropClaimButton(
  db: KageraDatabase,
  claimerUserId: string,
  customId: string,
  now: number = Date.now(),
  options: { contestWindowMs?: number } = {}
): ServerDropClaimButtonResult {
  const parsed = parseServerDropButtonCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid server drop button." };
  }

  try {
    const res = attemptServerDropSlotTx(
      db,
      parsed.channelId,
      claimerUserId,
      parsed.slotIndex,
      parsed.cardCode,
      { now, contestWindowMs: options.contestWindowMs ?? 0 }
    );
    const updatedButtons = buildServerDropButtonSpecs(parsed.channelId, res.slots);
    const ch = getCharacterById(res.characterId);

    if (res.status === "already_claimed") {
      return {
        ok: false,
        status: "already_claimed",
        ephemeralMessage: `**${ch.name}** \`[${res.cardCode}]\` was already claimed${res.claimedBy ? ` by ${formatUserRef(res.claimedBy)}` : ""}.`,
        updatedButtons,
      };
    }

    if (res.status === "contested") {
      return {
        ok: true,
        status: "contested",
        ephemeralMessage: `Fighting for #${parsed.slotIndex + 1} **${ch.name}** (${res.attemptCount} fighting).`,
        updatedButtons,
        contestKey: `sdrop:${parsed.channelId}:${parsed.slotIndex}:${res.cardCode.toLowerCase()}`,
        resolvesAt: res.resolvesAt,
        isNewContest: res.isNewContest,
        channelId: parsed.channelId,
        slotIndex: parsed.slotIndex,
        cardCode: res.cardCode,
      };
    }

    const announcement =
      res.attemptCount > 1
        ? `**${res.attemptCount} players** fought for **${ch.name}** — ${formatUserRef(claimerUserId)} took \`${res.cardCode}\`.`
        : `${formatUserRef(claimerUserId)} took **${ch.name}** \`${res.cardCode}\`.`;

    return {
      ok: true,
      status: "claimed",
      publicAnnouncement: announcement,
      updatedButtons,
      channelId: parsed.channelId,
      slotIndex: parsed.slotIndex,
      cardCode: res.cardCode,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function handleResolveServerDropContest(
  db: KageraDatabase,
  channelId: string,
  slotIndex: number,
  cardCode: string,
  now: number = Date.now()
): {
  resolved: boolean;
  publicAnnouncement?: string;
  updatedButtons?: DiscordButtonSpec[];
} {
  const res = resolveServerDropContestTx(db, channelId, slotIndex, cardCode, now);
  const updatedButtons =
    res.slots.length > 0 ? buildServerDropButtonSpecs(channelId, res.slots) : undefined;

  if (!res.resolved || !res.claimedCard || !res.winnerUserId) {
    return { resolved: false, updatedButtons };
  }

  const ch = getCharacterById(res.claimedCard.characterId);
  const announcement =
    res.attemptCount > 1
      ? `**${res.attemptCount} players** fought for **${ch.name}** — ${formatUserRef(res.winnerUserId)} took \`${res.claimedCard.code}\`.`
      : `${formatUserRef(res.winnerUserId)} took **${ch.name}** \`${res.claimedCard.code}\`.`;

  return {
    resolved: true,
    publicAnnouncement: announcement,
    updatedButtons,
  };
}

export { DATE_TILE_INFO };

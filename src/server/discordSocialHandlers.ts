import { EmbedBuilder } from "discord.js";
import { renderFrameTransitionGif } from "../render";
import { getCharacterById } from "../web/data/characters";
import {
  AURAS,
  type AuraId,
  FRAMES,
  type FrameId,
  type FrameOption,
  MORPHS,
  type MorphId,
} from "../web/data/cosmetics";
import { isOgCode } from "../web/engine/codes";
import type { FrameTransitionMode } from "../web/engine/frameEffects";
import {
  type AggregatedBurnPayout,
  type DustSlug,
  GEM_STORE_PACKS,
  type GemStorePackDef,
  ITEM_CATALOG_MAP,
  type ItemSlug,
  JOB_BOARD_SLOT_COUNT,
  SHOP_CATALOG,
  type ShopItemDef,
  calculateMultiBurnPayout,
  getStarUpgradeCost,
} from "../web/engine/economy";
import {
  type OwnedCard,
  type StarTier,
  getStarLabel,
  selectLowStarDuplicateBurnTargets,
} from "../web/engine/gacha";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
} from "./discordHandlers";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  applyWorkshopActionTx,
  burnCardsTx,
  getCardByCode,
  getEffectiveRosterConfig,
  getFullState,
  purchaseShopItemTx,
  upgradeCardStarTx,
} from "./economyService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import {
  type LeaderboardCategory,
  type TradeOfferedItems,
  type TradeRecord,
  assignJobBoardSlotTx,
  autoFillJobBoardTx,
  buyMarketListingTx,
  cancelMarketListingTx,
  cancelTradeTx,
  clearJobBoardSlotTx,
  confirmTradeTx,
  createPendingBurnTx,
  createTradeTx,
  deletePendingBurn,
  getActiveMarketListings,
  getJobBoardSummary,
  getLeaderboard,
  getOpenTradeForUser,
  getOpenTradeForUserInChannel,
  getPendingBurn,
  getTradeById,
  giveGiftTx,
  listCardOnMarketTx,
  setCardLockTx,
  setCardTagTx,
  updateTradeOfferTx,
} from "./socialService";
import { parseTradeChatInput } from "./tradeChatParser";

export const MULTIBURN_BUTTON_PREFIX = "kagera_mburn";
export const USEFRAME_BUTTON_PREFIX = "kagera_uframe";
export const TRADE_BUTTON_PREFIX = "kagera_trade";
export const SHOP_TAB_PREFIX = "kagera_shop";
export const LEADERBOARD_TAB_PREFIX = "kagera_lb";

export type ShopSectionTab = "gems" | "gem_shop" | "frames" | "consumables" | "boosters";

const EMBED_COLOR_PRIMARY = 0xe04f5f;
const EMBED_COLOR_GOLD = 0xf5c84c;
const EMBED_COLOR_SUCCESS = 0x4cc99b;
const EMBED_COLOR_ERROR = 0xd9485b;

function formatStars(stars: StarTier): string {
  return "★".repeat(stars) + "☆".repeat(5 - stars);
}

function formatOwner(ownerId: string): string {
  if (ownerId === DEFAULT_PLAYER_ID) return "Web Studio Vault";
  if (/^\d{15,22}$/.test(ownerId)) return `<@${ownerId}>`;
  return `Collector \`${ownerId.slice(0, 24)}\``;
}

function errReply(title: string, description: string): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_ERROR)
      .setTitle(title)
      .setDescription(description),
  };
}

function formatDustSummary(payout: AggregatedBurnPayout): string {
  const entries = (Object.entries(payout.dust) as [DustSlug, number][]).filter(
    ([, qty]) => qty > 0
  );
  if (entries.length === 0) return "None";
  return entries
    .map(([slug, qty]) => `**+${qty}×** ${ITEM_CATALOG_MAP[slug].shortName}`)
    .join(" · ");
}

function parseUserMentionOrId(raw: string): string | null {
  const trimmed = raw.trim();
  const mention = /^<@!?(\d{15,22})>$/.exec(trimmed);
  if (mention) return mention[1];
  const rawId = /^(\d{15,22})$/.exec(trimmed);
  if (rawId) return rawId[1];
  return null;
}

// ---------------------------------------------------------------------------
// 1. Card Lock & Tag (k!lock, k!unlock, k!tag)
// ---------------------------------------------------------------------------

export function handleLockCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  locked: boolean,
  now: number = Date.now()
): DiscordCommandReply {
  if (!rawCode.trim()) {
    return errReply(
      "Missing Code",
      `Specify a card code (for example \`k!${locked ? "lock" : "unlock"} k7m\`).`
    );
  }
  try {
    const { card } = setCardLockTx(db, userId, rawCode, locked, now);
    const ch = getCharacterById(card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(locked ? EMBED_COLOR_GOLD : EMBED_COLOR_SUCCESS)
        .setTitle(locked ? "Card Locked" : "Card Unlocked")
        .setDescription(
          locked
            ? `🔒 Locked **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}.\nThis card is now protected from burning, trading, gifting, and Marketplace listings.`
            : `🔓 Unlocked **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Update Lock", err.message);
    throw err;
  }
}

export function handleTagCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawTag: string,
  now: number = Date.now()
): DiscordCommandReply {
  if (!rawCode.trim()) {
    return errReply("Missing Code", "Specify a card code and tag (e.g. `k!tag k7m fav` or `k!tag k7m clear`).");
  }
  try {
    const { card, tag } = setCardTagTx(db, userId, rawCode, rawTag || null, now);
    const ch = getCharacterById(card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle(tag ? "Card Tagged" : "Card Tag Cleared")
        .setDescription(
          tag
            ? `🏷️ Tagged **${ch.name}** \`[${card.code}]\` with \`#${tag}\`.\nFilter your collection with \`k!c tag:${tag}\`.`
            : `Cleared the tag from **${ch.name}** \`[${card.code}]\`.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Update Tag", err.message);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 2. Job Board / Worker Slots (k!jb / k!jobboard)
// ---------------------------------------------------------------------------

export function handleJobBoardCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  now: number = Date.now()
): DiscordCommandReply {
  const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] ?? "").toLowerCase();

  let actionBanner: string | null = null;

  try {
    if (sub === "auto" || sub === "fill" || sub === "best") {
      const res = autoFillJobBoardTx(db, userId, now);
      actionBanner = `Auto-assigned your top **${res.jobBoard.assignedCount}** highest-Effort cards!`;
    } else if (sub === "set" || sub === "assign") {
      const slotNum = Number(parts[1]);
      const cardCode = parts[2] ?? "";
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > JOB_BOARD_SLOT_COUNT || !cardCode) {
        return errReply("Invalid Syntax", "Use `k!jb set <1-5> <code>` (for example `k!jb set 1 k7m`).");
      }
      assignJobBoardSlotTx(db, userId, slotNum - 1, cardCode, now);
      actionBanner = `Assigned \`[${cardCode}]\` to Worker Slot **#${slotNum}**.`;
    } else if (sub === "remove" || sub === "clear" || sub === "rm") {
      const slotNum = Number(parts[1]);
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > JOB_BOARD_SLOT_COUNT) {
        return errReply("Invalid Syntax", "Use `k!jb remove <1-5>` (for example `k!jb remove 1`).");
      }
      clearJobBoardSlotTx(db, userId, slotNum - 1, now);
      actionBanner = `Cleared Worker Slot **#${slotNum}**.`;
    } else if (/^[1-5]$/.test(sub) && parts[1]) {
      // Shortcut: `k!jb 1 k7m`
      const slotNum = Number(sub);
      assignJobBoardSlotTx(db, userId, slotNum - 1, parts[1], now);
      actionBanner = `Assigned \`[${parts[1]}]\` to Worker Slot **#${slotNum}**.`;
    }
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Job Board Error", err.message);
    throw err;
  }

  const jb = getJobBoardSummary(db, userId, now);
  const slotLines = jb.slots.map((slot) => {
    const label = `**Slot #${slot.slotIndex + 1}**`;
    if (!slot.card) {
      return `${label} — *Empty*`;
    }
    const ch = getCharacterById(slot.card.characterId);
    return `${label} — **${ch.name}** \`[${slot.card.code}]\` · ${formatStars(slot.card.stars)} · **${slot.effort} Effort** (${slot.grade})`;
  });

  const desc = [
    actionBanner ? `${actionBanner}\n` : null,
    `${formatOwner(userId)}'s 5-Slot Worker Team`,
    "",
    slotLines.join("\n"),
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`💼 Job Board · ${jb.assignedCount}/${JOB_BOARD_SLOT_COUNT} Workers`)
    .setDescription(desc)
    .addFields(
      { name: "Team Effort", value: `**${jb.totalEffort.toLocaleString()}** Effort`, inline: true },
      {
        name: "Worker Shift Bonus",
        value: `+${jb.projectedPayout.workerBonusGold} Gold · +${jb.projectedPayout.workerBonusInk} Ink`,
        inline: true,
      },
      {
        name: "Projected k!work Payout",
        value: `🪙 **${jb.projectedPayout.gold} Gold** · 🖋️ **${jb.projectedPayout.inkEssence} Ink Essence**`,
        inline: false,
      }
    )
    .setFooter({ text: "Use k!jb auto · k!jb set <1-5> <code> · k!jb remove <1-5>" });

  return { embed };
}

// ---------------------------------------------------------------------------
// 3. Player Gifting & Two-Sided Trading (k!give, k!trade)
// ---------------------------------------------------------------------------

export function handleGiveCommand(
  db: KageraDatabase,
  senderId: string,
  targetUserId: string | null,
  rawItemArg: string,
  now: number = Date.now()
): DiscordCommandReply {
  if (!targetUserId) {
    return errReply(
      "Missing Recipient",
      "Mention a collector to gift to (e.g. `k!give @user k7m` or `k!give @user 250g`)."
    );
  }
  const arg = rawItemArg.trim();
  if (!arg) {
    return errReply(
      "Missing Item",
      "Specify a card code, Gold (`250g`), or Drop Tickets (`2t`)."
    );
  }

  const goldMatch = /^(\d+)\s*(?:g|gold)$/i.exec(arg);
  const ticketMatch = /^(\d+)\s*(?:t|ticket|tickets)$/i.exec(arg);

  try {
    const result = giveGiftTx(
      db,
      senderId,
      targetUserId,
      goldMatch
        ? { gold: Number(goldMatch[1]) }
        : ticketMatch
          ? { tickets: Number(ticketMatch[1]) }
          : { cardCode: arg },
      now
    );

    if (result.kind === "card" && result.card) {
      const ch = getCharacterById(result.card.characterId);
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle("🎁 Card Gifted")
          .setDescription(
            `${formatOwner(senderId)} gifted **${ch.name}** \`[${result.card.code}]\` · #${result.card.printNumber} · ${formatStars(result.card.stars)} to ${formatOwner(targetUserId)}!`
          ),
      };
    }

    const label = result.kind === "gold" ? "🪙 Gold" : "🎟️ Drop Tickets";
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("🎁 Gift Sent")
        .setDescription(
          `${formatOwner(senderId)} gifted **${(result.amount ?? 0).toLocaleString()} ${label}** to ${formatOwner(targetUserId)}!`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Send Gift", err.message);
    throw err;
  }
}

const TRADE_ITEM_EMOJI: Readonly<Record<ItemSlug, string>> = {
  gold: "🪙",
  tickets: "🎟️",
  gems: "💎",
  ink_essence: "🖋️",
  dust_1: "✨",
  dust_2: "✨",
  dust_3: "✨",
  dust_4: "✨",
  dust_5: "✨",
  morph_vial_standard: "🧪",
  morph_vial_mystic: "🧪",
  aura_scroll: "📜",
  swap_orb: "🔮",
  drop_pass: "🎫",
  wishlist_charm: "💖",
};

function formatTradeSideOffer(
  db: KageraDatabase,
  ownerId: string,
  cards: readonly string[],
  gold: number,
  tickets: number,
  items: TradeOfferedItems,
  confirmed: boolean
): string {
  const lines: string[] = [formatOwner(ownerId)];
  let offerCount = 0;

  if (cards.length > 0) {
    for (const code of cards) {
      offerCount += 1;
      const lookup = getCardByCode(db, code);
      if (lookup) {
        const ch = getCharacterById(lookup.card.characterId);
        lines.push(`• **${ch.name}** \`[${code}]\` · #${lookup.card.printNumber} · ${formatStars(lookup.card.stars)}`);
      } else {
        lines.push(`• \`[${code}]\``);
      }
    }
  }
  if (gold > 0) {
    offerCount += 1;
    lines.push(`• 🪙 **${gold.toLocaleString()} Gold**`);
  }
  if (tickets > 0) {
    offerCount += 1;
    lines.push(`• 🎟️ **${tickets} Drop Ticket${tickets === 1 ? "" : "s"}**`);
  }
  for (const [slug, qty] of Object.entries(items) as [ItemSlug, number][]) {
    if (!qty || qty <= 0) continue;
    offerCount += 1;
    const meta = ITEM_CATALOG_MAP[slug];
    const emoji = TRADE_ITEM_EMOJI[slug] ?? "📦";
    lines.push(`• ${emoji} **${qty.toLocaleString()}× ${meta.name}**`);
  }

  if (offerCount === 0) lines.push("*Nothing offered yet*");
  lines.push(confirmed ? "\n✅ **Confirmed**" : "\n⏳ *Waiting for confirmation*");
  return lines.join("\n");
}

function buildTradeReply(
  db: KageraDatabase,
  trade: TradeRecord,
  note?: string
): DiscordCommandReply {
  const title =
    trade.status === "completed"
      ? "🤝 Trade Completed"
      : trade.status === "cancelled"
        ? "Trade Cancelled"
        : `🤝 Trade Window · \`${trade.id}\``;
  const color =
    trade.status === "completed"
      ? EMBED_COLOR_SUCCESS
      : trade.status === "cancelled"
        ? EMBED_COLOR_ERROR
        : EMBED_COLOR_GOLD;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(
      [
        note ?? null,
        `Between ${formatOwner(trade.initiatorId)} and ${formatOwner(trade.partnerId)}`,
        trade.status === "open"
          ? [
              "**Type directly in this channel to add to your offer:**",
              "• Card code: `xtg2` *(or `xtg2, f97`)*",
              "• Inventory: `250 gold` · `3 tickets` · `10 ink` · `1 drop pass` · `2 4* dust`",
              "• Remove: `-xtg2` · `remove xtg2` · `0 gold`",
            ].join("\n")
          : null,
      ]
        .filter((s): s is string => s !== null)
        .join("\n")
    )
    .addFields(
      {
        name: "Initiator Offer",
        value: formatTradeSideOffer(
          db,
          trade.initiatorId,
          trade.initiatorCards,
          trade.initiatorGold,
          trade.initiatorTickets,
          trade.initiatorItems,
          trade.initiatorConfirmed
        ),
        inline: true,
      },
      {
        name: "Partner Offer",
        value: formatTradeSideOffer(
          db,
          trade.partnerId,
          trade.partnerCards,
          trade.partnerGold,
          trade.partnerTickets,
          trade.partnerItems,
          trade.partnerConfirmed
        ),
        inline: true,
      }
    )
    .setFooter({
      text:
        trade.status === "open"
          ? "Both players must click Confirm Trade. Editing an offer resets both confirmations."
          : `Trade ${trade.id} · ${trade.status}`,
    });

  if (trade.status !== "open") {
    return { embed, tradeId: trade.id };
  }

  return {
    embed,
    tradeId: trade.id,
    buttons: [
      {
        customId: `${TRADE_BUTTON_PREFIX}:${trade.id}:confirm`,
        label: "Confirm Trade",
        disabled: false,
        style: "success",
      },
      {
        customId: `${TRADE_BUTTON_PREFIX}:${trade.id}:cancel`,
        label: "Cancel Trade",
        disabled: false,
        style: "danger",
      },
    ],
  };
}

export interface LiveTradeChatResult {
  handled: boolean;
  updated?: boolean;
  trade?: TradeRecord;
  reply?: DiscordCommandReply;
  errorMessage?: string;
}

function getCurrentTradeItemQty(
  trade: TradeRecord,
  actorId: string,
  slug: ItemSlug
): number {
  const isInitiator = trade.initiatorId === actorId;
  if (slug === "gold") return isInitiator ? trade.initiatorGold : trade.partnerGold;
  if (slug === "tickets") return isInitiator ? trade.initiatorTickets : trade.partnerTickets;
  const map = isInitiator ? trade.initiatorItems : trade.partnerItems;
  return map[slug] ?? 0;
}

function applyParsedTradeActions(
  db: KageraDatabase,
  trade: TradeRecord,
  actorId: string,
  rawText: string,
  now: number
): { matched: boolean; trade?: TradeRecord; summary?: string; error?: string } {
  const state = getFullState(db, actorId, now);
  const ownedCardCodes = new Set(state.cards.map((c) => c.code));
  const isInitiator = trade.initiatorId === actorId;
  const offeredCardCodes = new Set(isInitiator ? trade.initiatorCards : trade.partnerCards);

  const parsed = parseTradeChatInput(rawText, { ownedCardCodes, offeredCardCodes });
  if (!parsed.matched) {
    return { matched: false };
  }
  if (parsed.actions.length === 0) {
    return {
      matched: true,
      error: parsed.errors[0] ?? "Could not update your trade offer.",
    };
  }

  const addCardCodes: string[] = [];
  const removeCardCodes: string[] = [];
  const items: Partial<Record<ItemSlug, number>> = {};
  const summaryParts: string[] = [];

  for (const action of parsed.actions) {
    if (action.kind === "add_card") {
      if (!addCardCodes.includes(action.code)) {
        addCardCodes.push(action.code);
        summaryParts.push(`added \`[${action.code}]\``);
      }
    } else if (action.kind === "remove_card") {
      if (!removeCardCodes.includes(action.code)) {
        removeCardCodes.push(action.code);
        summaryParts.push(`removed \`[${action.code}]\``);
      }
    } else if (action.kind === "set_item") {
      items[action.slug] = action.quantity;
      const meta = ITEM_CATALOG_MAP[action.slug];
      summaryParts.push(
        action.quantity === 0
          ? `cleared ${meta.shortName}`
          : `set ${action.quantity.toLocaleString()} ${meta.shortName}`
      );
    } else if (action.kind === "delta_item") {
      const current = items[action.slug] ?? getCurrentTradeItemQty(trade, actorId, action.slug);
      const next = Math.max(0, current + action.delta);
      items[action.slug] = next;
      const meta = ITEM_CATALOG_MAP[action.slug];
      summaryParts.push(
        next === 0
          ? `cleared ${meta.shortName}`
          : `set ${next.toLocaleString()} ${meta.shortName}`
      );
    }
  }

  try {
    const updated = updateTradeOfferTx(
      db,
      trade.id,
      actorId,
      { addCardCodes, removeCardCodes, items },
      now
    );
    return {
      matched: true,
      trade: updated,
      summary: `${formatOwner(actorId)} ${summaryParts.join(", ")}.`,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { matched: true, error: err.message };
    }
    throw err;
  }
}

export function handleLiveTradeChatMessage(
  db: KageraDatabase,
  userId: string,
  channelId: string,
  rawContent: string,
  now: number = Date.now()
): LiveTradeChatResult {
  const active = getOpenTradeForUserInChannel(db, userId, channelId);
  if (!active) {
    return { handled: false };
  }

  const applied = applyParsedTradeActions(db, active, userId, rawContent, now);
  if (!applied.matched) {
    return { handled: false };
  }
  if (applied.error || !applied.trade) {
    return {
      handled: true,
      updated: false,
      trade: active,
      errorMessage: applied.error ?? "Unable to update your trade offer.",
    };
  }

  return {
    handled: true,
    updated: true,
    trade: applied.trade,
    reply: buildTradeReply(db, applied.trade, applied.summary),
  };
}

export function handleTradeCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string,
  explicitPartnerId?: string | null,
  now: number = Date.now(),
  channelId?: string | null
): DiscordCommandReply {
  const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] ?? "").toLowerCase();

  try {
    if (explicitPartnerId) {
      const trade = createTradeTx(db, userId, explicitPartnerId, now, { channelId });
      return buildTradeReply(db, trade, "Trade window opened!");
    }

    const mentionedPartner = parts[0] ? parseUserMentionOrId(parts[0]) : null;
    if (mentionedPartner) {
      const trade = createTradeTx(db, userId, mentionedPartner, now, { channelId });
      return buildTradeReply(db, trade, "Trade window opened!");
    }

    const active = getOpenTradeForUser(db, userId);
    if (!active) {
      return errReply(
        "No Active Trade",
        "Start a trade with `k!trade @user` (or `/trade start`). Once opened, just type card codes like `xtg2` or inventory items like `250 gold` directly in chat!"
      );
    }

    if (!sub || sub === "view" || sub === "status") {
      return buildTradeReply(db, active);
    }
    if (sub === "add" && parts[1]) {
      const updated = updateTradeOfferTx(db, active.id, userId, { addCardCode: parts[1] }, now);
      return buildTradeReply(db, updated, `Added card \`[${parts[1]}]\` to your offer.`);
    }
    if ((sub === "remove" || sub === "rm") && parts[1]) {
      const rest = parts.slice(1).join(" ");
      const applied = applyParsedTradeActions(db, active, userId, `remove ${rest}`, now);
      if (applied.trade) {
        return buildTradeReply(db, applied.trade, applied.summary);
      }
      return errReply("Trade Error", applied.error ?? `\`${rest}\` is not in your offer.`);
    }
    if ((sub === "gold" || sub === "g") && parts[1]) {
      const amt = Number(parts[1]);
      const updated = updateTradeOfferTx(db, active.id, userId, { gold: amt }, now);
      return buildTradeReply(db, updated, `Updated your Gold offer to **${amt.toLocaleString()} Gold**.`);
    }
    if ((sub === "tickets" || sub === "ticket" || sub === "t") && parts[1]) {
      const amt = Number(parts[1]);
      const updated = updateTradeOfferTx(db, active.id, userId, { tickets: amt }, now);
      return buildTradeReply(db, updated, `Updated your Drop Tickets offer to **${amt}**.`);
    }
    if (sub === "confirm" || sub === "accept") {
      const { trade, completed } = confirmTradeTx(db, active.id, userId, now);
      return buildTradeReply(
        db,
        trade,
        completed ? "Both collectors confirmed — items swapped atomically!" : "You confirmed the trade."
      );
    }
    if (sub === "cancel") {
      const cancelled = cancelTradeTx(db, active.id, userId, now);
      return buildTradeReply(db, cancelled, `${formatOwner(userId)} cancelled the trade.`);
    }

    // Fallback: allow shorthand like `k!trade xtg2` or `k!trade 2 drop pass`
    const directApplied = applyParsedTradeActions(db, active, userId, rawArgs, now);
    if (directApplied.matched) {
      if (directApplied.trade) {
        return buildTradeReply(db, directApplied.trade, directApplied.summary);
      }
      return errReply("Trade Error", directApplied.error ?? "Unable to update trade offer.");
    }

    return errReply(
      "Trade Usage",
      "Start with `k!trade @user`, then type card codes (`xtg2`) or inventory items (`250 gold`, `3 tickets`, `1 drop pass`) directly in chat — or click Confirm / Cancel."
    );
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Trade Error", err.message);
    throw err;
  }
}

export function handleTradeButton(
  db: KageraDatabase,
  clickerId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== TRADE_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid trade button." };
  }
  const [, tradeId, action] = parts;
  const existing = getTradeById(db, tradeId);
  if (!existing) {
    return { ok: false, ephemeralMessage: "This trade no longer exists." };
  }
  if (existing.initiatorId !== clickerId && existing.partnerId !== clickerId) {
    return { ok: false, ephemeralMessage: "Only the two players in this trade can click these buttons." };
  }

  try {
    if (action === "cancel") {
      const cancelled = cancelTradeTx(db, tradeId, clickerId, now);
      return {
        ok: true,
        reply: buildTradeReply(db, cancelled, `${formatOwner(clickerId)} cancelled the trade.`),
      };
    }
    if (action === "confirm") {
      const { trade, completed } = confirmTradeTx(db, tradeId, clickerId, now);
      return {
        ok: true,
        reply: buildTradeReply(
          db,
          trade,
          completed
            ? "Both collectors confirmed — all cards & currencies swapped!"
            : `${formatOwner(clickerId)} confirmed. Waiting for the other collector.`
        ),
      };
    }
    return { ok: false, ephemeralMessage: "Unknown trade action." };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 4. Discord Shop, Upgrade & Cosmetics (k!shop, k!buy, k!upgrade, k!frame, k!morph, k!aura)
// ---------------------------------------------------------------------------

function buildShopTabButtons(userId: string, active: ShopSectionTab): DiscordButtonSpec[] {
  const tabs: { id: ShopSectionTab; label: string }[] = [
    { id: "gems", label: "💎 Gems ($)" },
    { id: "gem_shop", label: "🎟️ Ink & Tickets" },
    { id: "frames", label: "Frames" },
    { id: "consumables", label: "Vials & Orbs" },
    { id: "boosters", label: "Boosters" },
  ];
  return tabs.map((t) => ({
    customId: `${SHOP_TAB_PREFIX}:${userId}:${t.id}`,
    label: t.label,
    disabled: t.id === active,
    style: t.id === active ? "primary" : "secondary",
  }));
}

function formatShopCosts(item: ShopItemDef): string {
  return item.costs
    .map((c) => `${c.quantity.toLocaleString()} ${ITEM_CATALOG_MAP[c.slug].shortName}`)
    .join(" + ");
}

function matchGemPack(rawQuery: string): GemStorePackDef | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;
  const exact = GEM_STORE_PACKS.find(
    (pack) => pack.id.toLowerCase() === q || pack.name.toLowerCase() === q
  );
  if (exact) return exact;
  if (q === "gem" || q === "gems" || q === "gem pack") {
    return GEM_STORE_PACKS[0];
  }
  return (
    GEM_STORE_PACKS.find(
      (pack) =>
        pack.name.toLowerCase().includes(q) ||
        pack.id.toLowerCase().includes(q) ||
        `${pack.gems} gems`.includes(q) ||
        pack.priceUsdLabel.toLowerCase() === q
    ) ?? null
  );
}

export function handleShopCommand(
  db: KageraDatabase,
  userId: string,
  section: ShopSectionTab = "gems",
  now: number = Date.now()
): DiscordCommandReply {
  const state = getFullState(db, userId, now);
  const balanceLine = `Your Balance: 🪙 **${state.inventory.gold.toLocaleString()} Gold** · 💎 **${state.inventory.gems.toLocaleString()} Gems** · 🖋️ **${state.inventory.ink_essence.toLocaleString()} Ink** · 🎟️ **${state.inventory.tickets.toLocaleString()} Tickets**`;

  if (section === "gems") {
    const storeUrl = process.env.KAGERA_STORE_URL?.trim();
    const packLines = GEM_STORE_PACKS.map((pack) => {
      const badge = pack.bonusLabel ? ` *(${pack.bonusLabel})*` : "";
      return `• 💎 **${pack.name}** — **${pack.gems.toLocaleString()} Gems** · \`${pack.priceUsdLabel} USD\`${badge}\n  ${pack.description}`;
    });
    const checkoutHint = storeUrl
      ? `Purchase Gems with real money (USD) at ${storeUrl}`
      : "Purchase Gems with real money (USD) in the **KAGERA Web Shop → Gem Store**.";

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_GOLD)
      .setTitle("💎 KAGERA Shop · Gem Store (Real Money · USD)")
      .setDescription(
        `${balanceLine}\n\n${packLines.join("\n\n")}\n\n💳 ${checkoutHint}\nℹ️ *Ink Essence is Gems-only. Drop Tickets come only from \`k!vote\` (every 12h) or Gems.*`
      )
      .setFooter({ text: "Switch to 🎟️ Ink & Tickets to spend Gems, or run k!vote for a free Drop Ticket." });

    return {
      embed,
      buttons: buildShopTabButtons(userId, section),
    };
  }

  const items = SHOP_CATALOG.filter((item) => item.section === section);
  const sectionLabel =
    section === "gem_shop"
      ? "Ink Essence & Drop Tickets (Gems Only)"
      : section === "frames"
        ? "Collector Frames"
        : section === "consumables"
          ? "Morph Vials, Aura Scrolls & Swap Orbs"
          : "Drop Passes & Wishlist Charms";

  const lines = items.map(
    (item) =>
      `• **${item.name}** — \`${formatShopCosts(item)}\`\n  ${item.description}\n  Buy: \`k!buy ${item.id}\``
  );

  const footerNote =
    section === "gem_shop"
      ? "Ink Essence is Gems-only · Drop Tickets can also be earned free via k!vote every 12h."
      : "Run k!buy <item name or id> to purchase immediately.";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`🛒 KAGERA Shop · ${sectionLabel}`)
    .setDescription(`${balanceLine}\n\n${lines.join("\n\n")}`)
    .setFooter({ text: footerNote });

  return {
    embed,
    buttons: buildShopTabButtons(userId, section),
  };
}

export function handleShopTabButton(
  db: KageraDatabase,
  customId: string,
  now: number = Date.now()
): DiscordCommandReply | null {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== SHOP_TAB_PREFIX) return null;
  const [, userId, rawTab] = parts;
  if (
    rawTab !== "gems" &&
    rawTab !== "gem_shop" &&
    rawTab !== "frames" &&
    rawTab !== "consumables" &&
    rawTab !== "boosters"
  ) {
    return null;
  }
  return handleShopCommand(db, userId, rawTab, now);
}

function matchShopItem(rawQuery: string): ShopItemDef | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;
  const exact = SHOP_CATALOG.find(
    (item) => item.id.toLowerCase() === q || item.name.toLowerCase() === q
  );
  if (exact) return exact;
  if (q === "ink" || q === "ink essence" || q === "essence") {
    return SHOP_CATALOG.find((item) => item.id === "buy_ink_small") ?? null;
  }
  if (q === "ticket" || q === "tickets" || q === "drop ticket") {
    return SHOP_CATALOG.find((item) => item.id === "buy_ticket_single") ?? null;
  }
  return (
    SHOP_CATALOG.find(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
    ) ?? null
  );
}

export function handleBuyCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string,
  now: number = Date.now()
): DiscordCommandReply {
  const gemPack = matchGemPack(rawQuery);
  if (gemPack) {
    const storeUrl = process.env.KAGERA_STORE_URL?.trim();
    const checkoutNote = storeUrl
      ? `Complete real-money checkout (${gemPack.priceUsdLabel} USD) at: ${storeUrl}`
      : `Complete real-money checkout (**${gemPack.priceUsdLabel} USD**) inside the **KAGERA Web Shop → Gem Store**.`;
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle(`💎 Real-Money Checkout · ${gemPack.name}`)
        .setDescription(
          `**${gemPack.gems.toLocaleString()} Gems** costs **${gemPack.priceUsdLabel} USD** (real money) and cannot be claimed for free in chat.\n\n💳 ${checkoutNote}`
        )
        .setFooter({ text: "Once Gems are credited, spend them in k!shop gem_shop for Ink Essence or Drop Tickets." }),
    };
  }

  const matched = matchShopItem(rawQuery);
  if (!matched) {
    return errReply(
      "Item Not Found",
      `No shop item matched \`${rawQuery.trim() || "(blank)"}\`. Run \`k!shop\` to see available items.`
    );
  }
  try {
    const { state, createdInstanceId } = purchaseShopItemTx(db, userId, matched.id, now);
    const extra = createdInstanceId
      ? `\nMinted physical frame instance \`${createdInstanceId}\` — equip it with \`k!useframe <code>\`.`
      : "";
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("🛒 Purchase Complete")
        .setDescription(
          `Bought **${matched.name}** for \`${formatShopCosts(matched)}\`!${extra}\n\nRemaining Balance: 🪙 **${state.inventory.gold.toLocaleString()} Gold** · 💎 **${state.inventory.gems.toLocaleString()} Gems** · 🖋️ **${state.inventory.ink_essence.toLocaleString()} Ink** · 🎟️ **${state.inventory.tickets.toLocaleString()} Tickets**`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Purchase Item", err.message);
    throw err;
  }
}

export function handleUpgradeCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  now: number = Date.now()
): DiscordCommandReply {
  const cleaned = rawCode.trim();
  if (!cleaned) {
    return errReply("Missing Code", "Specify a card code to polish (e.g. `k!upgrade k7m`).");
  }
  const existing = getCardByCode(db, cleaned);
  if (!existing || existing.ownerId !== userId) {
    return errReply("Card Not Found", `Card [${cleaned}] was not found in your collection.`);
  }
  const cost = getStarUpgradeCost(existing.card.stars);
  if (!cost) {
    return errReply("Already Max Stars", `Card [${existing.card.code}] is already at 5★ quality.`);
  }

  try {
    const { card, state } = upgradeCardStarTx(db, userId, existing.card.code, now);
    const ch = getCharacterById(card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle("✨ Card Star Quality Polished")
        .setDescription(
          `Polished **${ch.name}** \`[${card.code}]\` from **${cost.fromStars}★** to **${card.stars}★ ${getStarLabel(card.stars, card.isNaturalMint)}**!`
        )
        .addFields(
          {
            name: "Materials Spent",
            value: `${cost.gold} Gold · ${cost.dustQty}× ${ITEM_CATALOG_MAP[cost.dustSlug].shortName}${cost.inkEssence > 0 ? ` · ${cost.inkEssence} Ink` : ""}`,
            inline: false,
          },
          {
            name: "Remaining Balance",
            value: `🪙 **${state.inventory.gold.toLocaleString()} Gold** · 🖋️ **${state.inventory.ink_essence.toLocaleString()} Ink**`,
            inline: false,
          }
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Polish Card", err.message);
    throw err;
  }
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function getFrameShortKeyword(frameId: FrameId): string {
  switch (frameId) {
    case "retro_rpg":
      return "gold";
    case "arcade_cabinet":
      return "bracket";
    case "glitch_crt":
      return "obsidian";
    case "pixel_shrine":
      return "shrine";
    case "common_silver":
    default:
      return "borderless";
  }
}

export function matchFrameOption(
  rawQuery: string,
  pool: readonly FrameOption[] = FRAMES
): FrameOption | null {
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return null;

  // 1. Exact ID or exact display name match
  const exact = pool.find(
    (f) => f.id.toLowerCase() === q || f.name.toLowerCase() === q
  );
  if (exact) return exact;

  // 2. Direct substring match on ID, name, or short keyword
  const substring = pool.find((f) => {
    const kw = getFrameShortKeyword(f.id);
    return (
      f.id.toLowerCase().includes(q) ||
      f.name.toLowerCase().includes(q) ||
      kw === q ||
      (q.length >= 3 && kw.includes(q))
    );
  });
  if (substring) return substring;

  // 3. Typo-tolerant token fuzzy match (handles e.g. "corner bracker collector slab")
  const queryTokens = q
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  if (queryTokens.length === 0) return null;

  let bestFrame: FrameOption | null = null;
  let bestScore = 0;

  for (const frame of pool) {
    const candidateTokens = `${frame.name} ${frame.id.replace(/_/g, " ")} ${getFrameShortKeyword(frame.id)}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);

    let matched = 0;
    for (const qt of queryTokens) {
      const hit = candidateTokens.some((ct) => {
        if (ct === qt || ct.includes(qt) || qt.includes(ct)) return true;
        const maxDist = qt.length >= 7 ? 2 : qt.length >= 4 ? 1 : 0;
        if (maxDist === 0) return false;
        return levenshteinDistance(qt, ct) <= maxDist;
      });
      if (hit) matched += 1;
    }

    const ratio = matched / queryTokens.length;
    if (matched > 0 && ratio >= 0.5 && ratio > bestScore) {
      bestScore = ratio;
      bestFrame = frame;
    }
  }

  return bestFrame;
}

function formatFrameCatalogSummary(): string {
  return FRAMES.filter((f) => f.id !== "common_silver")
    .map((f) => `• **${f.name}** (\`${getFrameShortKeyword(f.id)}\`) — ${f.tagline}`)
    .join("\n");
}

function formatShopCostForFrame(frameId: FrameId): string | null {
  const shopItem = SHOP_CATALOG.find(
    (item) => item.reward.kind === "frame_instance" && item.reward.presetId === frameId
  );
  if (!shopItem) return null;
  return shopItem.costs
    .map((c) => {
      const meta = ITEM_CATALOG_MAP[c.slug];
      return `**${c.quantity.toLocaleString()} ${meta?.name ?? c.slug}**`;
    })
    .join(" + ");
}

async function renderCardFrameTransitionAttachment(
  db: KageraDatabase,
  card: OwnedCard,
  ownerId: string,
  wishlistCount: number,
  isOwnerWishlisted: boolean,
  fromFrame: FrameId,
  toFrame: FrameId,
  mode: FrameTransitionMode,
  label: string,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<{ buffer: Buffer; filename: string }> {
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, ownerId);
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    card.characterId,
    rosterArtUrls,
    rosterArtCrops,
    card.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const buffer = await renderFrameTransitionGif({
    card,
    wishlistCount,
    isWishlisted: isOwnerWishlisted,
    artwork: resolved.artwork,
    crop: resolved.crop,
    fromFrame,
    toFrame,
    mode,
  });

  return {
    buffer,
    filename: `kagera-frame-${label}-${card.code}-${toFrame}.gif`,
  };
}

export function buildUseFrameCustomId(
  action: "apply" | "remove" | "cancel",
  userId: string,
  cardCode: string,
  targetId: string
): string {
  return `${USEFRAME_BUTTON_PREFIX}:${action}:${userId}:${cardCode}:${targetId}`;
}

export function parseUseFrameCustomId(customId: string): {
  action: "apply" | "remove" | "cancel";
  userId: string;
  cardCode: string;
  targetId: string;
} | null {
  const parts = customId.split(":");
  if (parts.length !== 5 || parts[0] !== USEFRAME_BUTTON_PREFIX) return null;
  const [, action, userId, cardCode, targetId] = parts;
  if (action !== "apply" && action !== "remove" && action !== "cancel") return null;
  if (!userId || userId.length > 64) return null;
  if (!cardCode || cardCode.length > 16) return null;
  if (!targetId || targetId.length > 32) return null;
  return { action, userId, cardCode, targetId };
}

/**
 * `k!frame <code> [frame name]` — Non-destructive 600×840 frame preview.
 * Lets players check how any frame fits a card before applying with `k!useframe` / `k!uf`.
 */
export async function handleFrameCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawFrameQuery: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean; prefix?: string } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const prefix = options.prefix ?? "k!";
  const code = rawCode.trim();
  if (!code) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("🖼️ Frame Preview")
        .setDescription(
          `Preview how a frame fits any card without consuming it:\n\`${prefix}frame <code> <frame name>\`\n\n**Available Frames:**\n${formatFrameCatalogSummary()}\n\nReady to apply a frame you own? Use \`${prefix}uf <code> <frame name>\` (with Apply / Cancel confirmation).`
        ),
    };
  }

  const existing = getCardByCode(db, code);
  if (!existing) {
    return errReply("Card Not Found", `No card with code \`[${code}]\` exists in the KAGERA vault.`);
  }

  const state = getFullState(db, userId, now);
  const unequippedFrames = state.cosmeticInstances.filter(
    (inst) => inst.type === "frame" && inst.equippedCardCode === null
  );

  const query = rawFrameQuery.trim();
  let matchedFrame: FrameOption | null = null;

  if (query) {
    // Allow matching by owned cosmetic instance ID too
    const ownedById = unequippedFrames.find(
      (inst) => inst.id.toLowerCase() === query.toLowerCase()
    );
    if (ownedById) {
      matchedFrame = FRAMES.find((f) => f.id === ownedById.presetId) ?? null;
    } else {
      matchedFrame = matchFrameOption(query, FRAMES);
    }

    if (!matchedFrame) {
      return errReply(
        "Frame Not Found",
        `No frame matched \`${query}\`.\n\n**Available Frames to Preview:**\n${formatFrameCatalogSummary()}`
      );
    }
  } else {
    // Blank frame query: auto-preview their first unequipped frame if they own one,
    // otherwise show available frames to preview
    if (unequippedFrames.length > 0) {
      matchedFrame = FRAMES.find((f) => f.id === unequippedFrames[0].presetId) ?? null;
    }
    if (!matchedFrame) {
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle(`🖼️ Frame Preview · [${existing.card.code}]`)
          .setDescription(
            `Choose a frame to preview on \`[${existing.card.code}]\`:\n\n${formatFrameCatalogSummary()}\n\nExample: \`${prefix}frame ${existing.card.code} bracket\` or \`${prefix}frame ${existing.card.code} gold\``
          ),
      };
    }
  }

  const attachment = await renderCardFrameTransitionAttachment(
    db,
    existing.card,
    existing.ownerId,
    existing.wishlistCount,
    existing.isOwnerWishlisted,
    existing.card.cosmetics.frame,
    matchedFrame.id,
    "preview",
    "preview",
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const ch = getCharacterById(existing.card.characterId);
  const ownedCount = unequippedFrames.filter((inst) => inst.presetId === matchedFrame!.id).length;
  const shortKw = getFrameShortKeyword(matchedFrame.id);
  const isCardOwner = existing.ownerId === userId;

  let statusLine: string;
  if (matchedFrame.id === "common_silver") {
    statusLine = "Base borderless look (no collector frame equipped).";
  } else if (!isCardOwner) {
    statusLine = `Previewing on ${formatOwner(existing.ownerId)}'s card. You can only apply frames to cards you own.`;
  } else if (ownedCount > 0) {
    statusLine = `✅ You own **${ownedCount}** unequipped copy — run \`${prefix}uf ${existing.card.code} ${shortKw}\` to apply it!`;
  } else {
    const costText = formatShopCostForFrame(matchedFrame.id);
    statusLine = costText
      ? `🛒 Not in your inventory yet — craft it for ${costText} with \`${prefix}buy ${shortKw}\`, then run \`${prefix}uf ${existing.card.code} ${shortKw}\`.`
      : `🛒 Not in your inventory yet — craft it in \`${prefix}shop frames\`.`;
  }

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`🖼️ Frame Preview — ${matchedFrame.name}`)
    .setDescription(
      `**${ch.name}** \`[${existing.card.code}]\` · **#${existing.card.printNumber}** · ${formatStars(existing.card.stars)}\n*${matchedFrame.tagline}*\n\n${statusLine}`
    )
    .setImage(`attachment://${attachment.filename}`)
    .setFooter({
      text: `Preview only — nothing was applied or consumed. Use ${prefix}useframe (${prefix}uf) to apply with confirmation.`,
    });

  return {
    embed,
    attachment,
  };
}

/**
 * `k!useframe <code> [frame name | remove]` / `k!uf <code> [frame name | remove]`
 * Shows a 600×840 preview and asks the player to confirm with Apply Frame / Cancel buttons.
 */
export async function handleUseFrameCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawFrameQuery: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean; prefix?: string } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const prefix = options.prefix ?? "k!";
  const code = rawCode.trim();
  if (!code) {
    return errReply(
      "Missing Code",
      `Use \`${prefix}uf <code> [frame name | remove]\` to apply or remove a frame with confirmation.\nTip: preview any frame first with \`${prefix}frame <code> <frame name>\`.`
    );
  }

  const existing = getCardByCode(db, code);
  if (!existing || existing.ownerId !== userId) {
    return errReply("Card Not Found", `Card \`[${code}]\` was not found in your collection.`);
  }

  const state = getFullState(db, userId, now);
  const ch = getCharacterById(existing.card.characterId);
  const query = rawFrameQuery.trim().toLowerCase();

  // Remove / unbind flow with confirmation
  if (query === "remove" || query === "unbind" || query === "clear") {
    if (!existing.card.frameInstanceId) {
      return errReply("No Frame Equipped", `Card \`[${existing.card.code}]\` doesn't have a frame equipped.`);
    }
    if (state.inventory.swap_orb < 1) {
      return errReply(
        "Swap Orb Required",
        `Unbinding a frame costs **1× Swap Orb**, and you currently own **0**. Craft one in \`${prefix}shop consumables\`.`
      );
    }

    const currentFrameDef =
      FRAMES.find((f) => f.id === existing.card.cosmetics.frame) ?? FRAMES[0];
    const attachment = await renderCardFrameTransitionAttachment(
      db,
      existing.card,
      existing.ownerId,
      existing.wishlistCount,
      existing.isOwnerWishlisted,
      existing.card.cosmetics.frame,
      "common_silver",
      "remove",
      "remove-preview",
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle("🖼️ Confirm Remove Frame")
      .setDescription(
        `Remove **${currentFrameDef.name}** from **${ch.name}** \`[${existing.card.code}]\`?\n\n• **Cost:** 1× Swap Orb (you own **${state.inventory.swap_orb}**)\n• The frame will return to your Cosmetics inventory unequipped.`
      )
      .setImage(`attachment://${attachment.filename}`)
      .setFooter({ text: "Click Remove Frame to confirm or Cancel to keep your current frame." });

    const buttons: DiscordButtonSpec[] = [
      {
        customId: buildUseFrameCustomId("remove", userId, existing.card.code, "remove"),
        label: "Remove Frame",
        emoji: "🗑️",
        disabled: false,
        style: "danger",
      },
      {
        customId: buildUseFrameCustomId("cancel", userId, existing.card.code, "remove"),
        label: "Cancel",
        emoji: "✖️",
        disabled: false,
        style: "secondary",
      },
    ];

    return { embed, attachment, buttons };
  }

  // Apply owned frame flow with confirmation
  const unequippedFrames = state.cosmeticInstances.filter(
    (inst) => inst.type === "frame" && inst.equippedCardCode === null
  );
  if (unequippedFrames.length === 0) {
    return errReply(
      "No Unequipped Frames",
      `You don't have any unequipped frames in your inventory. Craft one in \`${prefix}shop frames\` — or preview how frames look first with \`${prefix}frame ${existing.card.code} <name>\`!`
    );
  }

  let chosen = unequippedFrames[0];
  if (query) {
    const ownedById = unequippedFrames.find((inst) => inst.id.toLowerCase() === query);
    if (ownedById) {
      chosen = ownedById;
    } else {
      const ownedFrameDefs = unequippedFrames
        .map((inst) => FRAMES.find((f) => f.id === inst.presetId))
        .filter((f): f is FrameOption => Boolean(f));
      const matchedOwnedDef = matchFrameOption(query, ownedFrameDefs);
      if (matchedOwnedDef) {
        chosen = unequippedFrames.find((inst) => inst.presetId === matchedOwnedDef.id)!;
      } else {
        const matchedAnyDef = matchFrameOption(query, FRAMES);
        const avail = unequippedFrames
          .map((f) => `\`${FRAMES.find((d) => d.id === f.presetId)?.name ?? f.presetId}\``)
          .join(", ");
        if (matchedAnyDef) {
          return errReply(
            "Frame Not Owned",
            `You don't own an unequipped **${matchedAnyDef.name}** yet.\nCraft one in \`${prefix}shop frames\`, or use one of your unequipped frames: ${avail}`
          );
        }
        return errReply(
          "Frame Not Found",
          `No unequipped frame matched \`${rawFrameQuery.trim()}\`. Available in your inventory: ${avail}`
        );
      }
    }
  }

  const targetFrameDef = FRAMES.find((f) => f.id === chosen.presetId) ?? FRAMES[0];
  const replacingExisting = existing.card.frameInstanceId !== null;
  if (replacingExisting && state.inventory.swap_orb < 1) {
    const currentDef = FRAMES.find((f) => f.id === existing.card.cosmetics.frame) ?? FRAMES[0];
    return errReply(
      "Swap Orb Required",
      `Card \`[${existing.card.code}]\` already has **${currentDef.name}** equipped. Replacing a frame requires **1× Swap Orb** (you currently own **0**).`
    );
  }

  const attachment = await renderCardFrameTransitionAttachment(
    db,
    existing.card,
    existing.ownerId,
    existing.wishlistCount,
    existing.isOwnerWishlisted,
    existing.card.cosmetics.frame,
    targetFrameDef.id,
    "preview",
    "confirm",
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const replaceNote = replacingExisting
    ? `\n• ⚠️ Replaces currently equipped **${FRAMES.find((f) => f.id === existing.card.cosmetics.frame)?.name ?? "Frame"}** (uses **1× Swap Orb**, you own **${state.inventory.swap_orb}**).`
    : `\n• **Cost:** Free to equip (binds this frame instance to \`[${existing.card.code}]\`).`;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle("🖼️ Confirm Apply Frame")
    .setDescription(
      `Apply **${targetFrameDef.name}** onto **${ch.name}** \`[${existing.card.code}]\` · **#${existing.card.printNumber}** · ${formatStars(existing.card.stars)}?${replaceNote}`
    )
    .setImage(`attachment://${attachment.filename}`)
    .setFooter({ text: "Click Apply Frame to confirm or Cancel to abort." });

  const buttons: DiscordButtonSpec[] = [
    {
      customId: buildUseFrameCustomId("apply", userId, existing.card.code, chosen.id),
      label: "Apply Frame",
      emoji: "✅",
      disabled: false,
      style: "success",
    },
    {
      customId: buildUseFrameCustomId("cancel", userId, existing.card.code, chosen.id),
      label: "Cancel",
      emoji: "✖️",
      disabled: false,
      style: "secondary",
    },
  ];

  return { embed, attachment, buttons };
}

export async function handleUseFrameButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordInteractiveButtonResult> {
  const now = options.now ?? Date.now();
  const parsed = parseUseFrameCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid frame confirmation payload." };
  }

  if (parsed.userId !== clickerUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the player who started this frame action can confirm or cancel it.",
    };
  }

  if (parsed.action === "cancel") {
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle("Frame Action Cancelled")
          .setDescription(
            `Cancelled frame change for \`[${parsed.cardCode}]\`. Nothing was applied or consumed.`
          ),
      },
    };
  }

  try {
    const previousFrameId: FrameId =
      getCardByCode(db, parsed.cardCode)?.card.cosmetics.frame ?? "common_silver";

    if (parsed.action === "remove") {
      const { card } = applyWorkshopActionTx(
        db,
        parsed.userId,
        parsed.cardCode,
        { action: "remove_frame" },
        now
      );
      const lookup = getCardByCode(db, card.code);
      const ch = getCharacterById(card.characterId);
      const attachment = lookup
        ? await renderCardFrameTransitionAttachment(
            db,
            lookup.card,
            lookup.ownerId,
            lookup.wishlistCount,
            lookup.isOwnerWishlisted,
            previousFrameId,
            "common_silver",
            "remove",
            "removed",
            { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
          )
        : undefined;
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("🖼️ Frame Removed")
        .setDescription(
          `Unbound the frame from **${ch.name}** \`[${card.code}]\` using **1× Swap Orb**. The frame is back in your Cosmetics inventory.`
        );
      if (attachment) {
        embed.setImage(`attachment://${attachment.filename}`);
      }
      return {
        ok: true,
        reply: {
          embed,
          attachment,
        },
      };
    }

    const { card } = applyWorkshopActionTx(
      db,
      parsed.userId,
      parsed.cardCode,
      { action: "equip_frame", instanceId: parsed.targetId },
      now
    );

    const lookup = getCardByCode(db, card.code);
    const ch = getCharacterById(card.characterId);
    const frameDef = FRAMES.find((f) => f.id === card.cosmetics.frame) ?? FRAMES[0];

    const attachment = lookup
      ? await renderCardFrameTransitionAttachment(
          db,
          lookup.card,
          lookup.ownerId,
          lookup.wishlistCount,
          lookup.isOwnerWishlisted,
          previousFrameId,
          frameDef.id,
          "apply",
          "applied",
          { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
        )
      : undefined;

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_SUCCESS)
      .setTitle("🖼️ Frame Applied!")
      .setDescription(
        `Applied **${frameDef.name}** onto **${ch.name}** \`[${card.code}]\` · **#${card.printNumber}** · ${formatStars(card.stars)}!`
      )
      .setFooter({ text: `Run /view ${card.code} anytime to showcase your framed card.` });

    if (attachment) {
      embed.setImage(`attachment://${attachment.filename}`);
    }

    return {
      ok: true,
      reply: {
        embed,
        attachment,
      },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function handleMorphCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawMorphQuery: string,
  now: number = Date.now()
): DiscordCommandReply {
  const code = rawCode.trim();
  const query = rawMorphQuery.trim().toLowerCase();
  if (!code || !query) {
    const names = MORPHS.map((m) => `\`${m.name}\``).join(", ");
    return errReply("Morph Usage", `Use \`k!morph <code> <preset>\`.\nAvailable morphs: ${names}`);
  }
  const existing = getCardByCode(db, code);
  if (!existing || existing.ownerId !== userId) {
    return errReply("Card Not Found", `Card [${code}] was not found in your collection.`);
  }

  const matched = MORPHS.find(
    (m) => m.id.toLowerCase() === query || m.name.toLowerCase().includes(query) || m.id.toLowerCase().includes(query)
  );
  if (!matched) {
    const names = MORPHS.map((m) => `\`${m.name}\``).join(", ");
    return errReply("Morph Not Found", `No morph matched \`${query}\`. Available: ${names}`);
  }

  try {
    applyWorkshopActionTx(
      db,
      userId,
      existing.card.code,
      { action: "apply_morph", morphId: matched.id as MorphId },
      now
    );
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("🧪 Color Morph Applied")
        .setDescription(
          `Applied **${matched.name}** morph to \`[${existing.card.code}]\`! Run \`k!v ${existing.card.code}\` to see the new trim.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Morph Error", err.message);
    throw err;
  }
}

export function handleAuraCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawAuraQuery: string,
  now: number = Date.now()
): DiscordCommandReply {
  const code = rawCode.trim();
  const query = rawAuraQuery.trim().toLowerCase();
  if (!code) {
    const names = AURAS.filter((a) => a.id !== "none").map((a) => `\`${a.name}\``).join(", ");
    return errReply("Aura Usage", `Use \`k!aura <code> <aura | remove>\`.\nAuras: ${names}`);
  }
  const existing = getCardByCode(db, code);
  if (!existing || existing.ownerId !== userId) {
    return errReply("Card Not Found", `Card [${code}] was not found in your collection.`);
  }

  try {
    if (query === "remove" || query === "unbind" || query === "clear") {
      applyWorkshopActionTx(db, userId, existing.card.code, { action: "remove_aura" }, now);
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle("✨ Aura Unbound")
          .setDescription(`Unbound the aura from \`[${existing.card.code}]\` using 1 Swap Orb.`),
      };
    }

    const state = getFullState(db, userId, now);
    const unequippedAuras = state.cosmeticInstances.filter(
      (inst) => inst.type === "aura" && inst.equippedCardCode === null
    );

    const ownedMatch = unequippedAuras.find((inst) => {
      const def = AURAS.find((a) => a.id === inst.presetId);
      return (
        !query ||
        inst.id.toLowerCase() === query ||
        inst.presetId.toLowerCase().includes(query) ||
        (def?.name.toLowerCase().includes(query) ?? false)
      );
    });

    if (ownedMatch) {
      applyWorkshopActionTx(
        db,
        userId,
        existing.card.code,
        { action: "equip_aura_instance", instanceId: ownedMatch.id },
        now
      );
      const auraName = AURAS.find((a) => a.id === ownedMatch.presetId)?.name ?? ownedMatch.presetId;
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle("✨ Aura Equipped")
          .setDescription(`Equipped owned **${auraName}** onto \`[${existing.card.code}]\`.`),
      };
    }

    const auraDef = AURAS.find(
      (a) =>
        a.id !== "none" &&
        (a.id.toLowerCase() === query ||
          a.name.toLowerCase().includes(query) ||
          a.id.toLowerCase().includes(query))
    );
    if (!auraDef || auraDef.id === "none") {
      const names = AURAS.filter((a) => a.id !== "none").map((a) => `\`${a.name}\``).join(", ");
      return errReply("Aura Not Found", `Specify an aura preset to inscribe with an Aura Scroll: ${names}`);
    }

    applyWorkshopActionTx(
      db,
      userId,
      existing.card.code,
      { action: "inscribe_aura", auraId: auraDef.id as Exclude<AuraId, "none"> },
      now
    );
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("📜 Aura Inscribed")
        .setDescription(
          `Used 1 Aura Scroll to inscribe **${auraDef.name}** onto \`[${existing.card.code}]\`!`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Aura Error", err.message);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 5. Discord Multi-Burn & Quick-Burn Dupes (k!mb, k!qburn, k!burn dupes)
// ---------------------------------------------------------------------------

export function handleMultiBurnCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string,
  now: number = Date.now()
): DiscordCommandReply {
  const tokens = rawArgs
    .trim()
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return errReply(
      "Missing Cards",
      "Pass multiple codes (`k!mb abc def`) or run `k!mb dupes` to melt all 1★–2★ duplicates."
    );
  }

  const isDupesMode =
    tokens.length === 1 &&
    ["dupes", "dupe", "duplicates", "low", "quick"].includes(tokens[0].toLowerCase());

  const state = getFullState(db, userId, now);
  let targetCards = state.cards.filter((c) =>
    tokens.some((t) => t.toLowerCase() === c.code.toLowerCase())
  );

  if (isDupesMode) {
    const selection = selectLowStarDuplicateBurnTargets(state.cards);
    targetCards = selection.targets;
    if (targetCards.length === 0) {
      return errReply(
        "No Eligible 1★–2★ Duplicates",
        "You have no unequipped, unlocked 1★ or 2★ duplicate cards to melt. Your best copy of every character is always protected!"
      );
    }
  } else {
    // Validate every requested code explicitly
    for (const token of tokens) {
      const found = targetCards.find((c) => c.code.toLowerCase() === token.toLowerCase());
      if (!found) {
        return errReply("Card Not Found", `Card \`[${token}]\` was not found in your collection.`);
      }
      if (found.isLocked) {
        return errReply("Card Locked", `Card \`[${found.code}]\` is locked. Unlock it first.`);
      }
      if (found.isListedOnMarket) {
        return errReply(
          "Card Listed on Market",
          `Card \`[${found.code}]\` is listed on the Marketplace. Cancel its listing first.`
        );
      }
      if (found.frameInstanceId || found.auraInstanceId) {
        return errReply(
          "Equipped Cosmetics",
          `Card \`[${found.code}]\` has an equipped Frame or Aura. Unbind it with a Swap Orb first.`
        );
      }
    }
  }

  const payout = calculateMultiBurnPayout(targetCards);
  const pending = createPendingBurnTx(
    db,
    userId,
    targetCards.map((c) => c.code),
    isDupesMode ? "dupes" : "multi",
    now
  );

  const hasValuable = targetCards.some(
    (c) => c.printNumber <= 9 || c.stars === 5 || isOgCode(c.code)
  );
  const previewLines = targetCards.slice(0, 10).map((card) => {
    const ch = getCharacterById(card.characterId);
    return `• **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}`;
  });
  if (targetCards.length > 10) {
    previewLines.push(`*…and ${targetCards.length - 10} more card(s)*`);
  }

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(
      isDupesMode
        ? `Confirm Quick-Burn · ${targetCards.length} Dupes`
        : `Confirm Multi-Burn · ${targetCards.length} Cards`
    )
    .setDescription(
      [
        isDupesMode
          ? `Melt **${targetCards.length}** unequipped, unlocked 1★–2★ duplicate card${targetCards.length === 1 ? "" : "s"}? Your best copy of every character stays safe.`
          : `Permanently burn **${targetCards.length}** selected card${targetCards.length === 1 ? "" : "s"}?`,
        hasValuable
          ? "⚠️ **Warning:** Selection includes a valuable low-print, 5★, or OG 3-char card!"
          : null,
        "",
        previewLines.join("\n"),
      ]
        .filter((s): s is string => s !== null)
        .join("\n")
    )
    .addFields(
      { name: "Gold Payout", value: `+${payout.gold.toLocaleString()} Gold`, inline: true },
      { name: "Star Dust", value: formatDustSummary(payout), inline: true }
    )
    .setFooter({ text: "Click Burn to confirm, or Cancel to keep your cards." });

  return {
    embed,
    buttons: [
      {
        customId: `${MULTIBURN_BUTTON_PREFIX}:${pending.id}:confirm`,
        label: `Burn ${targetCards.length} Cards`,
        disabled: false,
        style: "danger",
      },
      {
        customId: `${MULTIBURN_BUTTON_PREFIX}:${pending.id}:cancel`,
        label: "Cancel",
        disabled: false,
        style: "secondary",
      },
    ],
  };
}

export function handleMultiBurnButton(
  db: KageraDatabase,
  clickerId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== MULTIBURN_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid multi-burn payload." };
  }
  const [, burnId, action] = parts;
  const pending = getPendingBurn(db, burnId);
  if (!pending) {
    return { ok: false, ephemeralMessage: "This burn confirmation has already expired or finished." };
  }
  if (pending.ownerId !== clickerId) {
    return { ok: false, ephemeralMessage: "Only the owner who initiated this burn can confirm or cancel it." };
  }

  if (action === "cancel") {
    deletePendingBurn(db, burnId);
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle("Burn Cancelled")
          .setDescription(`Cancelled burning **${pending.codes.length}** card(s). Your collection is untouched.`),
      },
    };
  }

  try {
    const { state, burnedCodes, payout } = burnCardsTx(db, clickerId, pending.codes, now);
    deletePendingBurn(db, burnId);
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle(
            pending.mode === "dupes"
              ? `Melted ${burnedCodes.length} Duplicate Cards`
              : `Burned ${burnedCodes.length} Cards`
          )
          .setDescription(
            `Permanently burned **${burnedCodes.length}** card${burnedCodes.length === 1 ? "" : "s"}.`
          )
          .addFields(
            { name: "Gold Earned", value: `+${payout.gold.toLocaleString()} Gold`, inline: true },
            { name: "Star Dust", value: formatDustSummary(payout), inline: true },
            {
              name: "Updated Vault Balance",
              value: `Gold: **${state.inventory.gold.toLocaleString()}** · Cards Left: **${state.cards.length}**`,
              inline: false,
            }
          ),
      },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: true, reply: errReply("Cannot Complete Burn", err.message) };
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 6. Leaderboards (k!lb / k!top / /leaderboard)
// ---------------------------------------------------------------------------

const LEADERBOARD_META: Record<LeaderboardCategory, { label: string; emoji: string }> = {
  effort: { label: "Total Effort", emoji: "⚡" },
  mints: { label: "5★ Natural Mints", emoji: "✦" },
  gold: { label: "Richest Gold", emoji: "🪙" },
  streak: { label: "Daily Streaks", emoji: "🔥" },
  cards: { label: "Largest Vaults", emoji: "🃏" },
};

function buildLeaderboardButtons(
  userId: string,
  active: LeaderboardCategory
): DiscordButtonSpec[] {
  const cats: LeaderboardCategory[] = ["effort", "mints", "gold", "streak", "cards"];
  return cats.map((cat) => ({
    customId: `${LEADERBOARD_TAB_PREFIX}:${userId}:${cat}`,
    label: LEADERBOARD_META[cat].label.replace("Total ", "").replace("Richest ", "").replace("Largest ", ""),
    disabled: cat === active,
    style: cat === active ? "primary" : "secondary",
  }));
}

export function handleLeaderboardCommand(
  db: KageraDatabase,
  userId: string,
  category: LeaderboardCategory = "effort",
  now: number = Date.now()
): DiscordCommandReply {
  const entries = getLeaderboard(db, category, { limit: 10, now });
  const meta = LEADERBOARD_META[category];
  const medals = ["🥇", "🥈", "🥉"];

  const lines =
    entries.length === 0
      ? ["*No ranked collectors yet. Start dropping cards and claiming dailies!*"]
      : entries.map((e) => {
          const rankBadge = medals[e.rank - 1] ?? `\`#${e.rank}\``;
          const youTag = e.userId === userId ? " *(You)*" : "";
          return `${rankBadge} ${formatOwner(e.userId)}${youTag} — **${e.summaryText}**`;
        });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`${meta.emoji} KAGERA Leaderboard · ${meta.label}`)
    .setDescription(lines.join("\n"))
    .setFooter({ text: "Switch ranking category with the buttons below." });

  return {
    embed,
    buttons: buildLeaderboardButtons(userId, category),
  };
}

export function handleLeaderboardTabButton(
  db: KageraDatabase,
  customId: string,
  now: number = Date.now()
): DiscordCommandReply | null {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== LEADERBOARD_TAB_PREFIX) return null;
  const [, userId, rawCat] = parts;
  const valid: LeaderboardCategory[] = ["effort", "mints", "gold", "streak", "cards"];
  if (!valid.includes(rawCat as LeaderboardCategory)) return null;
  return handleLeaderboardCommand(db, userId, rawCat as LeaderboardCategory, now);
}

// ---------------------------------------------------------------------------
// 7. Player Marketplace (k!market, k!sell, k!mbuy, k!mcancel)
// ---------------------------------------------------------------------------

export function handleMarketCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = ""
): DiscordCommandReply {
  const q = rawQuery.trim().toLowerCase();
  const mineOnly = q === "mine" || q === "my" || q === "selling";
  let listings = getActiveMarketListings(db, {
    sellerId: mineOnly ? userId : undefined,
    limit: 50,
  });

  if (q && !mineOnly) {
    listings = listings.filter((entry) => {
      const ch = getCharacterById(entry.card.characterId);
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.series.toLowerCase().includes(q) ||
        entry.cardCode.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q)
      );
    });
  }

  const shown = listings.slice(0, 12);
  const lines =
    shown.length === 0
      ? [
          mineOnly
            ? "*You have no active Marketplace listings. List a card with `k!sell <code> <price>`.*"
            : "*No active Marketplace listings match right now. List a card with `k!sell <code> <price>`!*",
        ]
      : shown.map((entry) => {
          const ch = getCharacterById(entry.card.characterId);
          return `• \`${entry.id}\` · **${ch.name}** \`[${entry.cardCode}]\` · #${entry.card.printNumber} · ${formatStars(entry.card.stars)} · ⚡${entry.effort} — 🪙 **${entry.priceGold.toLocaleString()} Gold** *(by ${formatOwner(entry.sellerId)})*`;
        });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle(
      mineOnly
        ? `🏪 Your Market Listings (${listings.length})`
        : `🏪 KAGERA Player Marketplace (${listings.length} Active)`
    )
    .setDescription(lines.join("\n"))
    .setFooter({
      text: "Sell: k!sell <code> <gold> · Buy: k!mbuy <code|id> · Cancel: k!mcancel <code|id>",
    });

  return { embed };
}

export function handleSellCommand(
  db: KageraDatabase,
  sellerId: string,
  rawCode: string,
  rawPrice: string | number,
  now: number = Date.now()
): DiscordCommandReply {
  const price = Number(rawPrice);
  if (!rawCode.trim() || !Number.isFinite(price)) {
    return errReply("Sell Usage", "Use `k!sell <code> <price_gold>` (for example `k!sell k7m 450`).");
  }
  try {
    const { listing } = listCardOnMarketTx(db, sellerId, rawCode, price, now);
    const ch = getCharacterById(listing.card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle("🏪 Card Listed on Marketplace")
        .setDescription(
          `Listed **${ch.name}** \`[${listing.cardCode}]\` · #${listing.card.printNumber} · ${formatStars(listing.card.stars)} for 🪙 **${listing.priceGold.toLocaleString()} Gold**!\nListing ID: \`${listing.id}\` · Cancel anytime with \`k!mcancel ${listing.cardCode}\`.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot List Card", err.message);
    throw err;
  }
}

export function handleMarketBuyCommand(
  db: KageraDatabase,
  buyerId: string,
  listingIdOrCode: string,
  now: number = Date.now()
): DiscordCommandReply {
  if (!listingIdOrCode.trim()) {
    return errReply("Buy Usage", "Use `k!mbuy <listing_id | card_code>` (e.g. `k!mbuy k7m`).");
  }
  try {
    const { listing, state } = buyMarketListingTx(db, buyerId, listingIdOrCode, now);
    const ch = getCharacterById(listing.card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("🎉 Marketplace Purchase Complete")
        .setDescription(
          `${formatOwner(buyerId)} bought **${ch.name}** \`[${listing.cardCode}]\` · #${listing.card.printNumber} · ${formatStars(listing.card.stars)} from ${formatOwner(listing.sellerId)} for 🪙 **${listing.priceGold.toLocaleString()} Gold**!\nRemaining Gold: **${state.inventory.gold.toLocaleString()}**`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Buy Listing", err.message);
    throw err;
  }
}

export function handleMarketCancelCommand(
  db: KageraDatabase,
  sellerId: string,
  listingIdOrCode: string,
  now: number = Date.now()
): DiscordCommandReply {
  if (!listingIdOrCode.trim()) {
    return errReply("Cancel Usage", "Use `k!mcancel <listing_id | card_code>`.");
  }
  try {
    const { cardCode, cancelledId } = cancelMarketListingTx(db, sellerId, listingIdOrCode, now);
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Listing Cancelled")
        .setDescription(
          `Cancelled Marketplace listing \`${cancelledId}\`. Card \`[${cardCode}]\` has been returned to your vault.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Cancel Listing", err.message);
    throw err;
  }
}

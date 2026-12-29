import { EmbedBuilder } from "discord.js";
import { renderFrameTransitionGif, renderSingleCardPng } from "../render";
import { getHiddenLeaderboardUserIds } from "./codexProfileService";
import { renderTradeSessionPng, type RenderTradeSessionOptions } from "./tradeSessionRenderer";
import { getCharacterById } from "../web/data/characters";
import {
  AURAS,
  type AuraId,
  FRAMES,
  type FrameId,
  type FrameOption,
  MORPHS,
  type MorphId,
  type MorphPalette,
  getMorphById,
} from "../web/data/cosmetics";
import {
  formatMorphHexSummary,
  formatMorphRarityBadge,
} from "../web/data/morphColors";
import {
  CARD_GLOWS,
  type GlowTier,
  getCardGlowById,
  getCardGlowsByTier,
  isCardGlowAuraId,
} from "../web/engine/cardGlows";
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
  computeGlassStarDropOdds,
  getRequiredGlassStarEntitiesForMorph,
  getStarUpgradeCost,
} from "../web/engine/economy";
import {
  type OwnedCard,
  type StarTier,
  getStarLabel,
  selectSafeDuplicateBurnTargets,
} from "../web/engine/gacha";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
  DiscordSelectMenuSpec,
} from "./discordHandlers";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  MORPH_SESSION_MAX_ROLLS,
  addItemQty,
  applyWorkshopActionTx,
  burnCardsTx,
  discardMorphSessionTx,
  ensureUserExists,
  getCardByCode,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
  getFullState,
  getLatestCardForUser,
  keepMorphSessionTx,
  purchaseShopItemTx,
  rerollMorphSessionTx,
  rollMysticDyeTx,
  startMorphSessionTx,
  upgradeCardStarTx,
  upgradeCardToMaxTx,
} from "./economyService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import { markUserForgeVisited } from "./economyProgressionService";
import { renderJobBoardPng } from "./jobBoardRenderer";
import {
  FRAME_RARITY_LABELS,
  type FrameRelicId,
  getFrameRarityBand,
  getFrameRelicById,
} from "../web/engine/frameGacha";
import {
  renderFrameRelicsShopShowcaseGif,
  renderRelicInvocationRevealGif,
} from "./frameGachaRenderer";
import {
  getAllDynamicRelicOdds,
  getLimitedFrameSupplyStatus,
  invokeFrameRelicTx,
} from "./progressionService";
import {
  type LeaderboardCategory,
  type MarketListingEntry,
  type TradeOfferedItems,
  type TradeRecord,
  assertCardTransferable,
  assignJobBoardSlotTx,
  autoFillJobBoardTx,
  buyMarketListingTx,
  cancelMarketListingTx,
  cancelTradeTx,
  clearJobBoardSlotTx,
  computeMarketSaleFee,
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
  parseMarketPriceSpec,
  setCardLockTx,
  setCardTagTx,
  updateTradeOfferTx,
} from "./socialService";
import { parseTradeChatInput } from "./tradeChatParser";

export const MULTIBURN_BUTTON_PREFIX = "kagera_mburn";
export const USEFRAME_BUTTON_PREFIX = "kagera_uframe";
export const USEFRAME_SELECT_PREFIX = "kagera_uf_select";
export const MORPH_BUTTON_PREFIX = "kagera_morph";
export const GIVE_BUTTON_PREFIX = "kagera_give";
export const STARTER_CLAIM_BUTTON_PREFIX = "kagera_start";
export const TRADE_BUTTON_PREFIX = "kagera_trade";
export const SHOP_TAB_PREFIX = "kagera_shop";
export const RELIC_INVOKE_BUTTON_PREFIX = "kagera_relic";
export const JOBBOARD_AUTOFILL_BUTTON_PREFIX = "kagera_jbauto";
export const LEADERBOARD_TAB_PREFIX = "kagera_lb";
export const MARKET_PAGE_BUTTON_PREFIX = "kagera_mktp";
export const MARKET_BUY_BUTTON_PREFIX = "kagera_mktb";
export const MARKET_PICK_SELECT_PREFIX = "kagera_mkts";

export type ShopSectionTab = "gems" | "gem_shop" | "frames" | "glows" | "consumables" | "boosters";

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
  const trimmed = rawCode.trim();
  // Zero-code shorthand: `klock` / `kunlock` auto-targets your most recently grabbed card!
  if (!trimmed) {
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply(
        "No Cards Found",
        "You don't own any cards yet. Run `k!d` to drop cards first!"
      );
    }
    const { card } = setCardLockTx(db, userId, latest.card.code, locked, now);
    const ch = getCharacterById(card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(locked ? EMBED_COLOR_GOLD : EMBED_COLOR_SUCCESS)
        .setTitle(locked ? "Latest Card Locked" : "Latest Card Unlocked")
        .setDescription(
          `${locked ? "Locked" : "Unlocked"} **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}.`
        ),
    };
  }

  const tokens = trimmed.split(/[\s,]+/).filter(Boolean);
  const firstLower = tokens[0].toLowerCase();
  const starMatch = tokens.length === 1 ? /^([1-5])(?:\*|★)?$/.exec(firstLower) : null;
  const isBulkFilter =
    tokens.length === 1 &&
    (Boolean(starMatch) ||
      ["lp", "lowprint", "low", "mint", "natural", "framed", "frame", "og"].includes(firstLower));

  if (isBulkFilter) {
    const state = getFullState(db, userId, now);
    let matches: OwnedCard[] = [];
    let filterLabel = firstLower;
    if (starMatch) {
      const starTier = Number(starMatch[1]) as StarTier;
      matches = state.cards.filter((c) => c.stars === starTier);
      filterLabel = `${starTier}★`;
    } else if (firstLower === "lp" || firstLower === "lowprint" || firstLower === "low") {
      matches = state.cards.filter((c) => c.printNumber <= 9);
      filterLabel = "Low-Print (#1–#9)";
    } else if (firstLower === "mint" || firstLower === "natural") {
      matches = state.cards.filter((c) => Boolean(c.isNaturalMint));
      filterLabel = "5★ Natural Mint";
    } else if (firstLower === "framed" || firstLower === "frame") {
      matches = state.cards.filter((c) => Boolean(c.frameInstanceId));
      filterLabel = "Framed";
    } else if (firstLower === "og") {
      matches = state.cards.filter((c) => isOgCode(c.code));
      filterLabel = "OG 3-Char";
    }

    const toChange = matches.filter((c) => Boolean(c.isLocked) !== locked);
    if (toChange.length === 0) {
      return errReply(
        locked ? "Nothing to Lock" : "Nothing to Unlock",
        matches.length === 0
          ? `No cards in your vault matched filter **${filterLabel}**.`
          : `All **${matches.length}** **${filterLabel}** card(s) are already ${locked ? "locked" : "unlocked"}.`
      );
    }

    for (const c of toChange) {
      setCardLockTx(db, userId, c.code, locked, now);
    }
    return {
      embed: new EmbedBuilder()
        .setColor(locked ? EMBED_COLOR_GOLD : EMBED_COLOR_SUCCESS)
        .setTitle(locked ? `Bulk Locked (${toChange.length})` : `Bulk Unlocked (${toChange.length})`)
        .setDescription(
          `${locked ? "Locked" : "Unlocked"} **${toChange.length}** **${filterLabel}** card${toChange.length === 1 ? "" : "s"} in one shot!`
        ),
    };
  }

  // Multiple card codes at once: `klock c1 c2 c3`
  if (tokens.length > 1) {
    const updated: string[] = [];
    const failed: string[] = [];
    for (const tok of tokens.slice(0, 25)) {
      try {
        const { card } = setCardLockTx(db, userId, tok, locked, now);
        updated.push(`\`[${card.code}]\``);
      } catch {
        failed.push(`\`[${tok}]\``);
      }
    }
    if (updated.length === 0) {
      return errReply("Cannot Update Lock", `None of those codes were found in your collection.`);
    }
    return {
      embed: new EmbedBuilder()
        .setColor(locked ? EMBED_COLOR_GOLD : EMBED_COLOR_SUCCESS)
        .setTitle(locked ? `Locked ${updated.length} Cards` : `Unlocked ${updated.length} Cards`)
        .setDescription(
          `${locked ? "Locked" : "Unlocked"} ${updated.join(", ")}.${failed.length > 0 ? `\nNot found: ${failed.join(", ")}` : ""}`
        ),
    };
  }

  try {
    const { card } = setCardLockTx(db, userId, trimmed, locked, now);
    const ch = getCharacterById(card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(locked ? EMBED_COLOR_GOLD : EMBED_COLOR_SUCCESS)
        .setTitle(locked ? "Card Locked" : "Card Unlocked")
        .setDescription(
          locked
            ? `Locked **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}.`
            : `Unlocked **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}.`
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
    return errReply(
      "Missing Code",
      "Specify a card code and tag (`k!tag k7m fav`) or bulk tag (`k!tag fav c1 c2 c3`)."
    );
  }

  // Bulk tag syntax: `k!tag fav c1 c2 c3` (when first token is NOT an owned card code and rest contains multiple codes)
  const restTokens = rawTag.trim().split(/[\s,]+/).filter(Boolean);
  const firstLookup = getCardByCode(db, rawCode.trim());
  const firstIsOwnedCard = Boolean(firstLookup && firstLookup.ownerId === userId);
  if (!firstIsOwnedCard && restTokens.length >= 1) {
    const ownedTargets = restTokens.filter((tok) => {
      const found = getCardByCode(db, tok);
      return Boolean(found && found.ownerId === userId);
    });
    if (ownedTargets.length >= 1) {
      const tagValue = rawCode.trim().replace(/^#/, "");
      const taggedCodes: string[] = [];
      let normalizedTag: string | null = null;
      try {
        for (const code of ownedTargets.slice(0, 25)) {
          const res = setCardTagTx(db, userId, code, tagValue || null, now);
          taggedCodes.push(`\`[${res.card.code}]\``);
          normalizedTag = res.tag;
        }
      } catch (err) {
        if (err instanceof EconomyError) return errReply("Cannot Update Tag", err.message);
        throw err;
      }
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle(
            normalizedTag
              ? `Bulk Tagged ${taggedCodes.length} Card${taggedCodes.length === 1 ? "" : "s"}`
              : `Cleared Tags (${taggedCodes.length})`
          )
          .setDescription(
            normalizedTag
              ? `Tagged ${taggedCodes.join(", ")} with \`#${normalizedTag}\`.`
              : `Cleared tags from ${taggedCodes.join(", ")}.`
          ),
      };
    }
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
            ? `Tagged **${ch.name}** \`[${card.code}]\` with \`#${tag}\`.`
            : `Cleared tag from **${ch.name}** \`[${card.code}]\`.`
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

export interface HandleJobBoardOptions {
  now?: number;
  ownerDisplayName?: string;
  allowRemoteAutoFetch?: boolean;
}

export async function handleJobBoardCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  nowOrOptions: number | HandleJobBoardOptions = Date.now()
): Promise<DiscordCommandReply> {
  const opts: HandleJobBoardOptions =
    typeof nowOrOptions === "number" ? { now: nowOrOptions } : nowOrOptions;
  const now = opts.now ?? Date.now();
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
  const fullState = getFullState(db, userId, now);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);

  const renderSlots = await Promise.all(
    jb.slots.map(async (slot) => {
      if (!slot.card) {
        return {
          slotIndex: slot.slotIndex,
          card: null,
          effort: 0,
          grade: null,
          wishlistCount: 0,
          isWishlisted: false,
          artwork: null,
        };
      }
      const resolved = await resolveAndLoadServerCardArtwork(
        db,
        slot.card.characterId,
        rosterArtUrls,
        rosterArtCrops,
        slot.card.customPortraitUrl,
        { allowRemoteAutoFetch: opts.allowRemoteAutoFetch }
      );
      return {
        slotIndex: slot.slotIndex,
        card: slot.card,
        effort: slot.effort,
        grade: slot.grade,
        wishlistCount: getCharacterWishlistCountFromDb(db, slot.card.characterId),
        isWishlisted: fullState.wishlistedCharacterIds.includes(slot.card.characterId),
        artwork: resolved.artwork,
        crop: resolved.crop,
      };
    })
  );

  const displayName = opts.ownerDisplayName?.trim() || "Collector";
  const pngBuffer = await renderJobBoardPng({
    ownerDisplayName: displayName,
    assignedCount: jb.assignedCount,
    totalEffort: jb.totalEffort,
    projectedPayout: jb.projectedPayout,
    slots: renderSlots,
  });
  const filename = `kagera-jobboard-${userId}.png`;

  const desc = [
    actionBanner ? `${actionBanner}\n` : null,
    `${formatOwner(userId)}'s 5-Slot Worker Commission · \`kjb set <1-5> <code>\` · \`kjb remove <1-5>\``,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const glassOdds = computeGlassStarDropOdds(jb.totalEffort);
  const glassOddsField =
    jb.assignedCount === 0
      ? "Assign at least **1 card** to unlock `kwork` & Glass Star Entity drops."
      : `**${Math.round(glassOdds.dropChance * 100)}%** Drop · **${Math.round(glassOdds.bulkChance * 100)}%** Bulk Surge (**${glassOdds.minYield}×–${glassOdds.maxBulkYield}×**) · *${glassOdds.tierLabel}*`;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`Job Board · ${jb.assignedCount}/${JOB_BOARD_SLOT_COUNT}`)
    .setDescription(desc)
    .setImage(`attachment://${filename}`)
    .addFields(
      { name: "Job Board Power", value: `**${jb.totalEffort.toLocaleString()}** Power`, inline: true },
      {
        name: "Shift Bonus",
        value: `+${jb.projectedPayout.workerBonusGold} Gold · +${jb.projectedPayout.workerBonusInk} Ink`,
        inline: true,
      },
      {
        name: "Glass Star Entity Yield (kwork)",
        value: glassOddsField,
        inline: false,
      }
    );

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
    buttons: [
      {
        customId: `${JOBBOARD_AUTOFILL_BUTTON_PREFIX}:${userId}`,
        label: jb.assignedCount === 0 ? "Auto-Fill Best 5 Workers" : "Refresh Best 5 Workers",
        disabled: false,
        style: "primary",
      },
    ],
  };
}

export async function handleJobBoardAutoFillButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  nowOrOptions: number | HandleJobBoardOptions = Date.now()
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== JOBBOARD_AUTOFILL_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Job Board button." };
  }
  const ownerId = parts[1];
  if (ownerId !== clickingUserId) {
    return { ok: false, ephemeralMessage: "Open your own `kjb` or `/jobboard` to auto-fill your workers." };
  }
  const reply = await handleJobBoardCommand(db, clickingUserId, "auto", nowOrOptions);
  if (reply.ephemeral) {
    return {
      ok: false,
      ephemeralMessage: reply.embed.toJSON().description ?? "Could not auto-fill Job Board.",
    };
  }
  return { ok: true, reply };
}

// ---------------------------------------------------------------------------
// 3. Player Gifting & Two-Sided Trading (k!give, k!trade)
// ---------------------------------------------------------------------------

export function buildGiveCustomId(
  action: "confirm" | "cancel",
  senderId: string,
  recipientId: string,
  cardCode: string
): string {
  return `${GIVE_BUTTON_PREFIX}:${action}:${senderId}:${recipientId}:${cardCode}`;
}

export function parseGiveCustomId(customId: string): {
  action: "confirm" | "cancel";
  senderId: string;
  recipientId: string;
  cardCode: string;
} | null {
  const parts = customId.split(":");
  if (parts.length !== 5 || parts[0] !== GIVE_BUTTON_PREFIX) return null;
  const [, action, senderId, recipientId, cardCode] = parts;
  if (action !== "confirm" && action !== "cancel") return null;
  if (!senderId || senderId.length > 32) return null;
  if (!recipientId || recipientId.length > 32) return null;
  if (!cardCode || cardCode.length > 16) return null;
  return { action, senderId, recipientId, cardCode };
}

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
      "Mention a collector to gift to (e.g. `kgive @user k7m` or `kgive @user 250g`)."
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
    // Cards require an explicit confirmation button before transferring ownership
    if (!goldMatch && !ticketMatch) {
      if (targetUserId.trim() === senderId) {
        return errReply("Cannot Send Gift", "You cannot gift items or cards to yourself.");
      }
      const lookup = getCardByCode(db, arg);
      if (!lookup || lookup.ownerId !== senderId) {
        return errReply("Cannot Send Gift", `Card \`[${arg}]\` was not found in your collection.`);
      }
      assertCardTransferable(db, lookup.card.code, senderId);
      const ch = getCharacterById(lookup.card.characterId);
      const cardLine = ch.limitedEdition?.hideStarsAndPrint
        ? `**${ch.name}** \`[${lookup.card.code}]\` · ${ch.limitedEdition.editionLabel}`
        : `**${ch.name}** \`[${lookup.card.code}]\` · #${lookup.card.printNumber} · ${formatStars(lookup.card.stars)}`;
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_GOLD)
          .setTitle("Confirm Card Gift")
          .setDescription(`Give ${cardLine} to ${formatOwner(targetUserId)}?`),
        buttons: [
          {
            customId: buildGiveCustomId("confirm", senderId, targetUserId.trim(), lookup.card.code),
            label: "Confirm Give",
            disabled: false,
            style: "success",
          },
          {
            customId: buildGiveCustomId("cancel", senderId, targetUserId.trim(), lookup.card.code),
            label: "Cancel",
            disabled: false,
            style: "secondary",
          },
        ],
      };
    }

    const result = giveGiftTx(
      db,
      senderId,
      targetUserId,
      goldMatch ? { gold: Number(goldMatch[1]) } : { tickets: Number(ticketMatch![1]) },
      now
    );

    const label = result.kind === "gold" ? "Gold" : "Drop Tickets";
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("Gift Sent")
        .setDescription(
          `${formatOwner(senderId)} gifted **${(result.amount ?? 0).toLocaleString()} ${label}** to ${formatOwner(targetUserId)}.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Send Gift", err.message);
    throw err;
  }
}

export function handleGiveButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parsed = parseGiveCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid gift confirmation." };
  }
  if (parsed.senderId !== clickerUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the sender can confirm or cancel this card gift.",
    };
  }

  if (parsed.action === "cancel") {
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle("Card Gift Cancelled")
          .setDescription(`Cancelled gifting \`[${parsed.cardCode}]\`.`),
      },
    };
  }

  try {
    const result = giveGiftTx(
      db,
      parsed.senderId,
      parsed.recipientId,
      { cardCode: parsed.cardCode },
      now
    );
    const card = result.card!;
    const ch = getCharacterById(card.characterId);
    const cardLine = ch.limitedEdition?.hideStarsAndPrint
      ? `**${ch.name}** \`[${card.code}]\` · ${ch.limitedEdition.editionLabel}`
      : `**${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}`;
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle("Card Gifted")
          .setDescription(
            `${formatOwner(parsed.senderId)} gifted ${cardLine} to ${formatOwner(parsed.recipientId)}.`
          ),
      },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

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
    lines.push(`• **${gold.toLocaleString()} Gold**`);
  }
  if (tickets > 0) {
    offerCount += 1;
    lines.push(`• **${tickets} Drop Ticket${tickets === 1 ? "" : "s"}**`);
  }
  for (const [slug, qty] of Object.entries(items) as [ItemSlug, number][]) {
    if (!qty || qty <= 0) continue;
    offerCount += 1;
    const meta = ITEM_CATALOG_MAP[slug];
    lines.push(`• **${qty.toLocaleString()}× ${meta.name}**`);
  }

  if (offerCount === 0) lines.push("*Nothing offered*");
  lines.push(confirmed ? "\n**Confirmed**" : "\n*Waiting*");
  return lines.join("\n");
}

function buildTradeReply(
  db: KageraDatabase,
  trade: TradeRecord,
  note?: string
): DiscordCommandReply {
  const title =
    trade.status === "completed"
      ? "Trade Completed"
      : trade.status === "cancelled"
        ? "Trade Cancelled"
        : `Trade · \`${trade.id}\``;
  const color =
    trade.status === "completed"
      ? EMBED_COLOR_SUCCESS
      : trade.status === "cancelled"
        ? EMBED_COLOR_ERROR
        : EMBED_COLOR_GOLD;

  const statusLine =
    note?.trim() ||
    (trade.status === "open"
      ? `Between ${formatOwner(trade.initiatorId)} and ${formatOwner(trade.partnerId)}`
      : `${formatOwner(trade.initiatorId)} ⇄ ${formatOwner(trade.partnerId)}`);

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(
      trade.status === "open" && note?.trim()
        ? `${formatOwner(trade.initiatorId)} ⇄ ${formatOwner(trade.partnerId)} · ${note.trim()}`
        : statusLine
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
          ? "Both players must confirm · Editing an offer resets both locks"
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
      {
        customId: `${TRADE_BUTTON_PREFIX}:${trade.id}:help`,
        label: "Trade Help",
        disabled: false,
        style: "secondary",
      },
    ],
  };
}

export async function attachTradeSessionImage(
  db: KageraDatabase,
  reply: DiscordCommandReply,
  options: RenderTradeSessionOptions = {}
): Promise<DiscordCommandReply> {
  if (!reply.tradeId || reply.ephemeral) return reply;
  const trade = getTradeById(db, reply.tradeId);
  if (!trade) return reply;
  try {
    const png = await renderTradeSessionPng(db, trade, options);
    // Strip redundant text offer fields now that the full visual Trade Session UI is rendered
    reply.embed.setFields([]);
    reply.embed.setImage("attachment://kagera-trade-session.png");
    reply.attachment = {
      filename: "kagera-trade-session.png",
      buffer: png,
    };
  } catch (err) {
    console.warn("Trade session PNG render failed, falling back to embed fields:", err);
  }
  return reply;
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
  if (action === "help") {
    return {
      ok: false,
      ephemeralMessage: [
        "**Live Trade Chat Shortcuts** (type directly in this channel):",
        "• **Add cards:** `rc84` or `rc84, f97`",
        "• **Add currency / items:** `250 gold` · `3 tickets` · `10 ink` · `5 glass star` · `1 drop pass` · `2 4* dust`",
        "• **Remove from offer:** `-rc84` · `remove rc84` · `0 gold`",
        "• Both collectors must click **Confirm Trade** — editing an offer automatically resets both locks.",
      ].join("\n"),
    };
  }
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

function buildShopTabButtonRows(userId: string, active: ShopSectionTab): DiscordButtonSpec[][] {
  const row1Tabs: { id: ShopSectionTab; label: string }[] = [
    { id: "gems", label: "Gems ($)" },
    { id: "gem_shop", label: "Ink & Tickets" },
    { id: "frames", label: "Frames (Gems)" },
  ];
  const row2Tabs: { id: ShopSectionTab; label: string }[] = [
    { id: "glows", label: "Glows (Gems)" },
    { id: "consumables", label: "Vials & Orbs" },
    { id: "boosters", label: "Boosters" },
  ];
  const toSpec = (t: { id: ShopSectionTab; label: string }): DiscordButtonSpec => ({
    customId: `${SHOP_TAB_PREFIX}:${userId}:${t.id}`,
    label: t.label,
    disabled: t.id === active,
    style: t.id === active ? "primary" : "secondary",
  });
  return [row1Tabs.map(toSpec), row2Tabs.map(toSpec)];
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

const ICON_GOLD = "<:kagera_gold:1584477360026296372>";
const ICON_TICKET = "<:kagera_ticket:1584477362870030439>";
const ICON_GEM = "<:kagera_gem:1584477365600526418>";

export function handleShopCommand(
  db: KageraDatabase,
  userId: string,
  section: ShopSectionTab = "gems",
  now: number = Date.now()
): DiscordCommandReply {
  const state = getFullState(db, userId, now);
  const balanceLine = `${ICON_GOLD} **${state.inventory.gold.toLocaleString()}** · ${ICON_GEM} **${state.inventory.gems.toLocaleString()}** · ${ICON_TICKET} **${state.inventory.tickets.toLocaleString()}** · **${state.inventory.ink_essence.toLocaleString()} Ink**`;

  if (section === "gems") {
    const storeUrl = process.env.KAGERA_STORE_URL?.trim();
    const packLines = GEM_STORE_PACKS.map((pack) => {
      const badge = pack.bonusLabel ? ` *(${pack.bonusLabel})*` : "";
      return `**${pack.name}** — **${pack.gems.toLocaleString()} Gems** · \`${pack.priceUsdLabel}\`${badge}`;
    });

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_GOLD)
      .setTitle("Shop · Gem Store")
      .setDescription(
        [
          balanceLine,
          "",
          ...packLines,
          ...(storeUrl ? ["", `Checkout: ${storeUrl}`] : []),
        ].join("\n")
      )
      .setFooter({
        text: storeUrl ? "Verified store checkout" : "Gems are currently granted via events & verified support",
      });

    return {
      embed,
      buttonRows: buildShopTabButtonRows(userId, section),
    };
  }

  if (section === "glows") {
    const embed = new EmbedBuilder()
      .setColor(0x2dffc4)
      .setTitle("Shop · Card Glows & Mystic Dye")
      .setDescription(
        [
          `${balanceLine} · **${state.inventory.mystic_dye.toLocaleString()} Dyes**`,
          "",
          "**Mystic Dye (1×)** — `65 Gems` · `kbuy mystic dye`",
          "**Mystic Dye (5×)** — `290 Gems` · `kbuy mystic dye bundle`",
        ].join("\n")
      )
      .setFooter({ text: "Use kdye <code> to roll a glow · kglow to browse" });

    return {
      embed,
      buttonRows: buildShopTabButtonRows(userId, section),
    };
  }

  if (section === "frames") {
    const relicOdds = getAllDynamicRelicOdds(db, userId);
    const relicLines = relicOdds.map((summary) => {
      const r = summary.relic;
      const costText =
        r.cost.slug === "gold"
          ? `${r.cost.quantity.toLocaleString("en-US")} Gold`
          : `${r.cost.quantity.toLocaleString("en-US")} Gems`;
      const tierTitle =
        r.tierLabel === "COMMON"
          ? "Common"
          : r.tierLabel === "LEGENDARY"
            ? "Legendary"
            : "Mythic";
      const cmdAlias = r.id.replace("relic_", "");
      return `**${tierTitle}** — \`${costText}\` · \`kbuy ${cmdAlias}\``;
    });

    const limitedSupply = getLimitedFrameSupplyStatus(db);
    const embed = new EmbedBuilder()
      .setColor(0xd91b24)
      .setTitle("Shop · Celestial Frame Relics")
      .setDescription(
        [
          balanceLine,
          "",
          ...relicLines,
          "",
          `1/1 Limiteds: **${limitedSupply.remaining}/${limitedSupply.total}** left`,
        ].join("\n")
      )
      .setImage("attachment://kagera-relics-shop.gif")
      .setFooter({ text: "Click Invoke below or use kbuy common / legendary / mythic" });

    const invokeRow: DiscordButtonSpec[] = [
      {
        customId: `${RELIC_INVOKE_BUTTON_PREFIX}:${userId}:relic_common`,
        label: "Invoke Common (450g)",
        disabled: false,
        style: "secondary",
      },
      {
        customId: `${RELIC_INVOKE_BUTTON_PREFIX}:${userId}:relic_legendary`,
        label: "Invoke Legendary (150 Gems)",
        disabled: false,
        style: "primary",
      },
      {
        customId: `${RELIC_INVOKE_BUTTON_PREFIX}:${userId}:relic_mythic`,
        label: "Invoke Mythic (290 Gems)",
        disabled: false,
        style: "danger",
      },
    ];

    return {
      embed,
      buttonRows: [...buildShopTabButtonRows(userId, section), invokeRow],
    };
  }

  const items = SHOP_CATALOG.filter(
    (item) =>
      item.section === section &&
      !(section === "gem_shop" && (item.id === "buy_mystic_dye" || item.id === "buy_mystic_dye_bundle"))
  );
  const sectionLabel =
    section === "gem_shop"
      ? "Ink & Tickets (Gems)"
      : section === "consumables"
        ? "Vials & Orbs"
        : "Boosters";

  const SHOP_SHORT_BUY_LABEL: Readonly<Record<string, string>> = {
    buy_ink_small: "ink",
    buy_ink_bundle: "ink bundle",
    buy_ink_vault: "ink vault",
    buy_ticket_single: "ticket",
    buy_ticket_bundle: "ticket bundle",
    buy_mystic_dye: "mystic dye",
    buy_mystic_dye_bundle: "mystic dye bundle",
    buy_aura_scroll: "aura scroll",
    buy_swap_orb: "swap orb",
    buy_drop_pass: "drop pass",
    buy_wishlist_charm: "wishlist charm",
  };

  const lines = items.map((item) => {
    const cmd = SHOP_SHORT_BUY_LABEL[item.id] ?? item.id;
    return `**${item.name}** — \`${formatShopCosts(item)}\` · \`kbuy ${cmd}\``;
  });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`Shop · ${sectionLabel}`)
    .setDescription(`${balanceLine}\n\n${lines.join("\n")}`)
    .setFooter({ text: "Bulk buy: kbuy <item> <amount> or max" });

  return {
    embed,
    buttonRows: buildShopTabButtonRows(userId, section),
  };
}

export async function attachShopRelicsShowcaseGif(
  reply: DiscordCommandReply,
  section: ShopSectionTab
): Promise<DiscordCommandReply> {
  if (section !== "frames") return reply;
  const gifBuf = await renderFrameRelicsShopShowcaseGif();
  return {
    ...reply,
    attachment: {
      buffer: gifBuf,
      filename: "kagera-relics-shop.gif",
    },
  };
}

const MAX_RELIC_BATCH_INVOKE = 10;

const BAND_RANK: Record<string, number> = {
  standard: 1,
  refined: 2,
  signature: 3,
  crown_mythic: 4,
  sovereign_1of1: 5,
};

export interface ParsedBuyQuery {
  itemQuery: string;
  quantity: number | "max";
}

function parseQtyToken(token: string): number | "max" | null {
  const lower = token.trim().toLowerCase();
  if (lower === "max" || lower === "all") return "max";
  const match = /^x?(\d+)x?$/i.exec(lower);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses universal bulk purchase syntax across all shop items & Frame Relics:
 * - "drop pass 100", "ticket 50", "drop_pass x25", "ink 10x"
 * - "100 drop pass", "50x ticket", "x10 aura scroll"
 * - "drop pass max", "ticket all", "common 5"
 */
export function parseBuyQueryWithQuantity(
  rawQuery: string,
  explicitAmount?: number | null
): ParsedBuyQuery {
  const trimmed = rawQuery.trim();
  if (explicitAmount !== undefined && explicitAmount !== null) {
    return { itemQuery: trimmed, quantity: Math.floor(explicitAmount) };
  }
  if (!trimmed) return { itemQuery: "", quantity: 1 };

  // If the full string directly matches a catalog ID/name, Gem Pack, or Relic, keep qty = 1
  if (getFrameRelicById(trimmed) || matchGemPack(trimmed) || matchShopItemExactOrAlias(trimmed)) {
    return { itemQuery: trimmed, quantity: 1 };
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    // Trailing quantity: "drop pass 100", "ticket 100", "common 5", "drop pass max"
    const tailQty = parseQtyToken(tokens[tokens.length - 1]);
    if (tailQty !== null) {
      return {
        itemQuery: tokens.slice(0, -1).join(" "),
        quantity: tailQty,
      };
    }
    // Leading quantity: "100 drop pass", "100x ticket", "max drop pass"
    const headQty = parseQtyToken(tokens[0]);
    if (headQty !== null) {
      return {
        itemQuery: tokens.slice(1).join(" "),
        quantity: headQty,
      };
    }
  }

  return { itemQuery: trimmed, quantity: 1 };
}

function formatTotalShopCosts(item: ShopItemDef, qty: number): string {
  return item.costs
    .map((c) => `${(c.quantity * qty).toLocaleString()} ${ITEM_CATALOG_MAP[c.slug].shortName}`)
    .join(" + ");
}

function computeMaxAffordableShopQty(
  db: KageraDatabase,
  userId: string,
  item: ShopItemDef,
  now: number
): number {
  const state = getFullState(db, userId, now);
  let maxQty = 500;
  for (const cost of item.costs) {
    const have = state.inventory[cost.slug] ?? 0;
    const afford = cost.quantity > 0 ? Math.floor(have / cost.quantity) : 0;
    if (afford < maxQty) maxQty = afford;
  }
  return Math.max(0, maxQty);
}

export async function handleInvokeFrameRelicCommand(
  db: KageraDatabase,
  userId: string,
  rawRelicId: FrameRelicId | string,
  now: number = Date.now(),
  explicitAmount?: number | "max" | null
): Promise<DiscordCommandReply> {
  const parsed =
    explicitAmount === "max"
      ? { itemQuery: String(rawRelicId).trim(), quantity: "max" as const }
      : parseBuyQueryWithQuantity(String(rawRelicId), explicitAmount);
  const relic = getFrameRelicById(parsed.itemQuery);
  if (!relic) {
    return errReply("Relic Not Found", `No Frame Relic matched \`${parsed.itemQuery || "(blank)"}\`.`);
  }

  let count: number;
  if (parsed.quantity === "max") {
    const state = getFullState(db, userId, now);
    const have = state.inventory[relic.cost.slug] ?? 0;
    const affordable = Math.floor(have / relic.cost.quantity);
    if (affordable < 1) {
      return errReply(
        "Relic Invocation Failed",
        `Not enough ${ITEM_CATALOG_MAP[relic.cost.slug].name} (need ${relic.cost.quantity.toLocaleString()}, have ${have.toLocaleString()}).`
      );
    }
    count = Math.min(MAX_RELIC_BATCH_INVOKE, affordable);
  } else {
    count = parsed.quantity;
  }

  if (!Number.isFinite(count) || count < 1) {
    return errReply("Invalid Amount", "Invocation amount must be at least 1.");
  }
  if (count > MAX_RELIC_BATCH_INVOKE) {
    return errReply(
      "Amount Too Large",
      `You can invoke up to **${MAX_RELIC_BATCH_INVOKE}×** Relics in one batch so live dynamic scarcity odds stay transparent.`
    );
  }

  // Upfront balance check so multi-invoke fails cleanly without partial deduction
  const preState = getFullState(db, userId, now);
  const totalCost = relic.cost.quantity * count;
  const haveCost = preState.inventory[relic.cost.slug] ?? 0;
  if (haveCost < totalCost) {
    return errReply(
      "Relic Invocation Failed",
      `Not enough ${ITEM_CATALOG_MAP[relic.cost.slug].name} for **${count}× ${relic.name}** (need **${totalCost.toLocaleString()}**, have **${haveCost.toLocaleString()}**).`
    );
  }

  try {
    const results = [];
    for (let i = 0; i < count; i++) {
      results.push(invokeFrameRelicTx(db, userId, relic.id, { now: now + i }));
    }
    const last = results[results.length - 1];
    // Highlight the rarest frame pulled in the batch for the animated Reveal GIF!
    const highlight = results.reduce((best, cur) =>
      (BAND_RANK[cur.rolled.band] ?? 0) > (BAND_RANK[best.rolled.band] ?? 0) ? cur : best
    );

    const gifBuf = await renderRelicInvocationRevealGif({
      relic: highlight.relic,
      frameId: highlight.rolled.frameId,
      band: highlight.rolled.band,
      chancePct: highlight.rolled.chancePct,
    });
    const filename = `kagera-relic-${highlight.rollId}.gif`;
    const color =
      highlight.rolled.band === "crown_mythic"
        ? EMBED_COLOR_GOLD
        : highlight.rolled.band === "signature"
          ? 0xa855f7
          : highlight.rolled.band === "refined"
            ? 0x60a5fa
            : EMBED_COLOR_PRIMARY;

    if (count === 1) {
      const res = highlight;
      const embed = new EmbedBuilder()
        .setColor(color)
        .setAuthor({ name: `✦ KAGERA // ${res.relic.tierLabel} RELIC INVOKED` })
        .setTitle(`${res.frameName} Unlocked!`)
        .setDescription(
          [
            `${formatOwner(userId)} invoked **${res.relic.name}** and pulled a **${FRAME_RARITY_LABELS[res.rolled.band]}** frame!`,
            "",
            `• **Frame:** **${res.frameName}** (\`${res.createdInstanceId}\`)`,
            `• **Dynamic Pull Odds:** \`${res.rolled.chancePct.toFixed(2)}%\``,
            `• **Remaining Balance:** **${res.state.inventory.gold.toLocaleString()} Gold** · **${res.state.inventory.gems.toLocaleString()} Gems**`,
            "",
            `Equip it onto any card with \`/useframe code:<code> frame:${res.rolled.frameId.replace("sig_", "")}\` or trade it in \`#trades\`!`,
          ].join("\n")
        )
        .setImage(`attachment://${filename}`)
        .setFooter({ text: res.updatedOdds.scarcityNote });

      return {
        embed,
        attachment: { buffer: gifBuf, filename },
      };
    }

    const rollLines = results.map(
      (r, idx) =>
        `\`${idx + 1}.\` **${r.frameName}** — *${FRAME_RARITY_LABELS[r.rolled.band]}* (\`${r.rolled.chancePct.toFixed(2)}%\` · \`${r.createdInstanceId}\`)`
    );
    const embed = new EmbedBuilder()
      .setColor(color)
      .setAuthor({ name: `✦ KAGERA // ${count}× ${relic.tierLabel} RELICS INVOKED` })
      .setTitle(`Pulled ${count} Frames · Highlight: ${highlight.frameName}`)
      .setDescription(
        [
          `${formatOwner(userId)} invoked **${count}× ${relic.name}** for \`${totalCost.toLocaleString()} ${ITEM_CATALOG_MAP[relic.cost.slug].shortName}\`:`,
          "",
          ...rollLines,
          "",
          `• **Remaining Balance:** **${last.state.inventory.gold.toLocaleString()} Gold** · **${last.state.inventory.gems.toLocaleString()} Gems**`,
        ].join("\n")
      )
      .setImage(`attachment://${filename}`)
      .setFooter({ text: last.updatedOdds.scarcityNote });

    return {
      embed,
      attachment: { buffer: gifBuf, filename },
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Relic Invocation Failed", err.message);
    throw err;
  }
}

export async function handleRelicInvokeButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now()
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== RELIC_INVOKE_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid frame relic button." };
  }
  const [, ownerId, relicId] = parts;
  if (ownerId !== clickingUserId) {
    return {
      ok: false,
      ephemeralMessage: "Open your own `kshop` or `/shop frames` to invoke a Celestial Relic.",
    };
  }
  const reply = await handleInvokeFrameRelicCommand(db, clickingUserId, relicId, now);
  if (reply.ephemeral) {
    return {
      ok: false,
      ephemeralMessage: reply.embed.toJSON().description ?? "Could not invoke relic.",
    };
  }
  return { ok: true, reply };
}

export function handleShopTabButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== SHOP_TAB_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid shop section." };
  }
  const [, ownerId, rawTab] = parts;
  if (ownerId !== actorUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the player who opened this Shop menu can switch its tabs.",
    };
  }
  if (
    rawTab !== "gems" &&
    rawTab !== "gem_shop" &&
    rawTab !== "frames" &&
    rawTab !== "glows" &&
    rawTab !== "consumables" &&
    rawTab !== "boosters"
  ) {
    return { ok: false, ephemeralMessage: "Invalid shop section." };
  }
  return { ok: true, reply: handleShopCommand(db, ownerId, rawTab, now) };
}

const SHOP_ITEM_EXACT_ALIASES: Readonly<Record<string, string>> = {
  ink: "buy_ink_small",
  "ink essence": "buy_ink_small",
  "ink bundle": "buy_ink_bundle",
  "ink vault": "buy_ink_vault",
  essence: "buy_ink_small",
  ticket: "buy_ticket_single",
  tickets: "buy_ticket_single",
  "drop ticket": "buy_ticket_single",
  "drop tickets": "buy_ticket_single",
  pass: "buy_drop_pass",
  passes: "buy_drop_pass",
  droppass: "buy_drop_pass",
  "drop pass": "buy_drop_pass",
  "drop passes": "buy_drop_pass",
  drop_pass: "buy_drop_pass",
  charm: "buy_wishlist_charm",
  charms: "buy_wishlist_charm",
  "wishlist charm": "buy_wishlist_charm",
  "wishlist charms": "buy_wishlist_charm",
  wishlist_charm: "buy_wishlist_charm",
  dye: "buy_mystic_dye",
  dyes: "buy_mystic_dye",
  mdye: "buy_mystic_dye",
  mysticdye: "buy_mystic_dye",
  mysticdyes: "buy_mystic_dye",
  "mystic dye": "buy_mystic_dye",
  "mystic dyes": "buy_mystic_dye",
  "dye bundle": "buy_mystic_dye_bundle",
  "mystic dye bundle": "buy_mystic_dye_bundle",
  aura: "buy_aura_scroll",
  scroll: "buy_aura_scroll",
  scrolls: "buy_aura_scroll",
  "aura scroll": "buy_aura_scroll",
  "aura scrolls": "buy_aura_scroll",
  orb: "buy_swap_orb",
  orbs: "buy_swap_orb",
  swap: "buy_swap_orb",
  "swap orb": "buy_swap_orb",
  "swap orbs": "buy_swap_orb",
};

function matchShopItemExactOrAlias(rawQuery: string): ShopItemDef | null {
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return null;
  const exact = SHOP_CATALOG.find(
    (item) => item.id.toLowerCase() === q || item.name.toLowerCase() === q
  );
  if (exact) return exact;
  const aliasId = SHOP_ITEM_EXACT_ALIASES[q];
  if (aliasId) {
    return SHOP_CATALOG.find((item) => item.id === aliasId) ?? null;
  }
  return null;
}

function matchShopItem(rawQuery: string): ShopItemDef | null {
  const direct = matchShopItemExactOrAlias(rawQuery);
  if (direct) return direct;
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return null;
  const underscored = q.replace(/\s+/g, "_");
  return (
    SHOP_CATALOG.find(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(underscored)
    ) ?? null
  );
}

export function handleBuyCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string,
  now: number = Date.now(),
  explicitAmount?: number | null
): DiscordCommandReply {
  const parsed = parseBuyQueryWithQuantity(rawQuery, explicitAmount);
  const relic = getFrameRelicById(parsed.itemQuery);
  if (relic) {
    let count: number;
    if (parsed.quantity === "max") {
      const state = getFullState(db, userId, now);
      const affordable = Math.floor((state.inventory[relic.cost.slug] ?? 0) / relic.cost.quantity);
      if (affordable < 1) {
        return errReply(
          "Relic Invocation Failed",
          `Not enough ${ITEM_CATALOG_MAP[relic.cost.slug].name} for **${relic.name}**.`
        );
      }
      count = Math.min(MAX_RELIC_BATCH_INVOKE, affordable);
    } else {
      count = parsed.quantity;
    }
    if (!Number.isFinite(count) || count < 1) {
      return errReply("Invalid Amount", "Invocation amount must be at least 1.");
    }
    if (count > MAX_RELIC_BATCH_INVOKE) {
      return errReply("Amount Too Large", `Invoke up to **${MAX_RELIC_BATCH_INVOKE}×** Relics at once.`);
    }
    try {
      const results = [];
      for (let i = 0; i < count; i++) {
        results.push(invokeFrameRelicTx(db, userId, relic.id, { now: now + i }));
      }
      const last = results[results.length - 1];
      if (count === 1) {
        const res = results[0];
        return {
          embed: new EmbedBuilder()
            .setColor(res.rolled.band === "crown_mythic" ? EMBED_COLOR_GOLD : EMBED_COLOR_SUCCESS)
            .setTitle(`${res.relic.tierLabel} Relic · ${res.frameName}`)
            .setDescription(
              [
                `Invoked **${res.relic.name}** and pulled **${res.frameName}** (**${FRAME_RARITY_LABELS[res.rolled.band]}** · \`${res.rolled.chancePct.toFixed(2)}%\` dynamic odds)!`,
                `Instance \`${res.createdInstanceId}\` added to your Cosmetics inventory.`,
                `Balance: **${res.state.inventory.gold.toLocaleString()} Gold** · **${res.state.inventory.gems.toLocaleString()} Gems**`,
              ].join("\n")
            ),
        };
      }
      const rollLines = results.map(
        (r, idx) =>
          `\`${idx + 1}.\` **${r.frameName}** (*${FRAME_RARITY_LABELS[r.rolled.band]}* · \`${r.rolled.chancePct.toFixed(2)}%\`)`
      );
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_GOLD)
          .setTitle(`Invoked ${count}× ${relic.name}`)
          .setDescription(
            [
              ...rollLines,
              "",
              `Balance: **${last.state.inventory.gold.toLocaleString()} Gold** · **${last.state.inventory.gems.toLocaleString()} Gems**`,
            ].join("\n")
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Relic Invocation Failed", err.message);
      throw err;
    }
  }

  const gemPack = matchGemPack(parsed.itemQuery);
  if (gemPack) {
    const storeUrl = process.env.KAGERA_STORE_URL?.trim();
    const checkoutNote = storeUrl
      ? `Complete verified checkout (**${gemPack.priceUsdLabel} USD**) at: ${storeUrl}`
      : `Direct web Gem checkout is currently offline. Earn rewards via \`k!daily\`, \`k!quests\`, \`k!frames\` duplicate dismantle, or official server events.`;
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle(`Gem Store · ${gemPack.name}`)
        .setDescription(
          `**${gemPack.gems.toLocaleString()} Gems** (${gemPack.priceUsdLabel} USD).\n\n${checkoutNote}`
        ),
    };
  }

  // Hard anti-bypass guard: reject any attempt to directly buy a Frame instead of invoking Sumi-e Relics
  // (Always check legitimate SHOP_CATALOG items first so e.g. `k!buy ink` resolves to Ink Essence, not `exp_ink_vortex`!)
  if (parsed.itemQuery.toLowerCase().startsWith("craft_frame_")) {
    return errReply(
      "Relics Required for Frames",
      `Collector Frames cannot be bought directly.\nInvoke **Sumi-e Celestial Frame Relics** in \`k!shop frames\` (\`k!buy common\`, \`k!buy legendary\`, or \`k!buy mythic\`).`
    );
  }

  const matched = matchShopItem(parsed.itemQuery);
  if (!matched) {
    if (Boolean(matchFrameOption(parsed.itemQuery, FRAMES.filter((f) => f.id !== "common_silver")))) {
      return errReply(
        "Relics Required for Frames",
        `Collector Frames cannot be bought directly.\nInvoke **Sumi-e Celestial Frame Relics** in \`k!shop frames\` (\`k!buy common\`, \`k!buy legendary\`, or \`k!buy mythic\`).`
      );
    }
    return errReply(
      "Item Not Found",
      `No shop item matched \`${rawQuery.trim() || "(blank)"}\`.\nTip: You can specify amounts like \`k!buy drop pass 10\`, \`k!buy ticket 100\`, or \`k!buy drop pass max\`.`
    );
  }

  let quantity: number;
  if (parsed.quantity === "max") {
    quantity = computeMaxAffordableShopQty(db, userId, matched, now);
    if (quantity < 1) {
      return errReply(
        "Cannot Purchase Item",
        `You don't have enough currency to buy even 1× **${matched.name}** (\`${formatShopCosts(matched)}\`).`
      );
    }
  } else {
    quantity = parsed.quantity;
  }

  try {
    const { state, createdInstanceId, createdInstanceIds } = purchaseShopItemTx(
      db,
      userId,
      matched.id,
      now,
      quantity
    );
    const qtyLabel = quantity > 1 ? `**${quantity.toLocaleString()}× ${matched.name}**` : `**${matched.name}**`;
    const receivedNote =
      matched.reward.kind === "stackable" && quantity > 1
        ? ` (+${(matched.reward.quantity * quantity).toLocaleString()} ${ITEM_CATALOG_MAP[matched.reward.slug].shortName})`
        : "";
    const extra =
      createdInstanceIds.length > 1
        ? `\nCreated **${createdInstanceIds.length}** frame instances (\`${createdInstanceIds.slice(0, 4).join("`, `")}${createdInstanceIds.length > 4 ? "`, ..." : "`"}).`
        : createdInstanceId
          ? `\nInstance \`${createdInstanceId}\` added.`
          : "";
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle(quantity > 1 ? `Bulk Purchase Complete (${quantity.toLocaleString()}×)` : "Purchase Complete")
        .setDescription(
          `Bought ${qtyLabel}${receivedNote} for \`${formatTotalShopCosts(matched, quantity)}\`.${extra}\nBalance: **${state.inventory.gold.toLocaleString()} Gold** · **${state.inventory.gems.toLocaleString()} Gems** · **${state.inventory.ink_essence.toLocaleString()} Ink** · **${state.inventory.tickets.toLocaleString()} Tickets**`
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
  const tokens = rawCode.trim().split(/\s+/).filter(Boolean);
  let targetCode = "";
  let toMax = false;

  if (tokens.length === 0) {
    // Zero-code shorthand: `kup` targets latest card!
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply("No Cards Found", "You don't own any cards yet. Run `k!d` first!");
    }
    targetCode = latest.card.code;
  } else if (tokens.length === 1 && ["max", "all", "5", "5*"].includes(tokens[0].toLowerCase())) {
    // `kup max` polishes latest card to max affordable stars!
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply("No Cards Found", "You don't own any cards yet. Run `k!d` first!");
    }
    targetCode = latest.card.code;
    toMax = true;
  } else {
    targetCode = tokens[0];
    if (tokens[1] && ["max", "all", "5", "5*"].includes(tokens[1].toLowerCase())) {
      toMax = true;
    }
  }

  const existing = getCardByCode(db, targetCode);
  if (!existing || existing.ownerId !== userId) {
    return errReply("Card Not Found", `Card [${targetCode}] was not found in your collection.`);
  }

  if (toMax) {
    try {
      const res = upgradeCardToMaxTx(db, userId, existing.card.code, now);
      const ch = getCharacterById(res.card.characterId);
      const dustLine = (Object.entries(res.dustSpent) as [DustSlug, number][])
        .filter(([, qty]) => qty > 0)
        .map(([slug, qty]) => `${qty}× ${ITEM_CATALOG_MAP[slug].shortName}`)
        .join(" · ");
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_GOLD)
          .setTitle(res.toStars === 5 ? "Card Max-Polished (5★)" : `Card Polished (${res.stepsCompleted}×)`)
          .setDescription(
            `Polished **${ch.name}** \`[${res.card.code}]\` from **${res.fromStars}★** → **${res.toStars}★** in **${res.stepsCompleted}** step${res.stepsCompleted === 1 ? "" : "s"}!`
          )
          .addFields(
            {
              name: "Total Spent",
              value: `${res.totalGold.toLocaleString()} Gold${dustLine ? ` · ${dustLine}` : ""}${res.totalInk > 0 ? ` · ${res.totalInk} Ink` : ""}`,
              inline: false,
            },
            {
              name: "Balance",
              value: `**${res.state.inventory.gold.toLocaleString()} Gold** · **${res.state.inventory.ink_essence.toLocaleString()} Ink**`,
              inline: false,
            }
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Cannot Polish Card", err.message);
      throw err;
    }
  }

  const cost = getStarUpgradeCost(existing.card.stars);
  if (!cost) {
    return errReply("Already Max Stars", `Card [${existing.card.code}] is already 5★.`);
  }

  try {
    const { card, state } = upgradeCardStarTx(db, userId, existing.card.code, now);
    const ch = getCharacterById(card.characterId);
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle("Card Polished")
        .setDescription(
          `Polished **${ch.name}** \`[${card.code}]\` from **${cost.fromStars}★** to **${card.stars}★**.`
        )
        .addFields(
          {
            name: "Spent",
            value: `${cost.gold} Gold · ${cost.dustQty}× ${ITEM_CATALOG_MAP[cost.dustSlug].shortName}${cost.inkEssence > 0 ? ` · ${cost.inkEssence} Ink` : ""}`,
            inline: false,
          },
          {
            name: "Balance",
            value: `**${state.inventory.gold.toLocaleString()} Gold** · **${state.inventory.ink_essence.toLocaleString()} Ink**`,
            inline: false,
          }
        )
        .setFooter({ text: "Tip: Use kup <code> max (or kup max) to polish straight to 5★!" }),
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
  if (frameId.startsWith("sig_")) {
    return frameId.slice(4);
  }
  switch (frameId) {
    case "retro_rpg":
      return "gold";
    case "arcade_cabinet":
      return "bracket";
    case "glitch_crt":
      return "obsidian";
    case "pixel_shrine":
      return "shrine";
    case "col_twilight_pagoda":
      return "pagoda";
    case "col_twilight_urushi":
      return "urushi";
    case "col_nocturne_sapphire":
      return "reliquary";
    case "col_nocturne_bloodmoon":
      return "bloodmoon";
    case "col_seraph_amethyst":
      return "amethyst";
    case "col_seraph_valkyrie":
      return "valkyrie";
    case "col_seraph_twinwing":
      return "twinwing";
    case "col_baroque_monarch":
      return "monarch";
    case "lim_midnight_clockwork_rose":
      return "midnightrose";
    case "lim_crimson_cathedral_shatter":
      return "cathedral";
    case "lim_eclipse_duality_sovereign":
      return "duality";
    case "lim_prism_horizon_rift":
      return "prismrift";
    case "lim_void_canvas_vortex":
      return "voidcanvas";
    case "lim_kitsune_iridescent_shrine":
      return "kitsuneshrine";
    case "lim_arcane_jinx":
      return "jinx";
    case "exp_celestial_weaver":
      return "celestial";
    case "exp_golden_eclipse_eye":
      return "goldeye";
    case "exp_nightmoth_pyre":
      return "nightmoth";
    case "exp_raven_sakura":
      return "ravensakura";
    case "exp_void_cathedral_1of1":
      return "voidaltar";
    case "exp_monarch_nebula_1of1":
      return "nebulabutterfly";
    case "exp_eclipse_katana_1of1":
      return "eclipsekatana";
    case "exp_hannya_ravens_1of1":
      return "hannya";
    case "myth_bloodmoon_wisteria":
      return "wisteria";
    case "myth_qilin_gilded_mist":
      return "gildedqilin";
    case "myth_qilin_obsidian_gold":
      return "obsidianqilin";
    case "myth_qilin_azure_spirit":
      return "azureqilin";
    case "myth_obsidian_lotus":
      return "obsidianlotus";
    case "myth_opera_dragon":
      return "operadragon";
    case "myth_sumie_brush":
      return "sumiebrush";
    case "myth_yinyang_siren":
      return "yinyang";
    case "myth_abyssal_drift":
      return "abyssaldrift";
    case "myth_crimson_covenant":
      return "crimsoncovenant";
    case "myth_gilded_mahakala":
      return "peacockdeity";
    case "myth_kitsune_ghostfire":
      return "ghostfire";
    case "myth_astral_chronosphere":
      return "chronosphere";
    case "myth_nocturne_starwhale":
      return "starwhale";
    case "myth_scarlet_citadel":
      return "scarletinferno";
    case "myth_crimson_spiderlily":
      return "spiderlily";
    case "myth_baroque_starlight":
      return "baroquestar";
    case "myth_sovereign_ribbon":
      return "velvetcrown";
    case "myth_iridescent_leviathan":
      return "opalkoi";
    case "myth_jade_goldleaf_dragon":
      return "jadedragon";
    case "cls_sterling_filigree":
      return "sterling";
    case "cls_aged_bronze_rivet":
      return "bronze";
    case "cls_ivory_porcelain":
      return "ivory";
    case "cls_slate_stone":
      return "basalt";
    case "cls_crimson_lacquer":
      return "lacquer";
    case "cls_cobalt_enamel":
      return "enamel";
    case "leg_magenta_hellfire":
      return "hellfire";
    case "leg_void_briar":
      return "voidbriar";
    case "leg_sakura_plume":
      return "sakuraplume";
    case "leg_jade_phoenix":
      return "jadephoenix";
    case "leg_gilded_fenrir":
      return "gildedwolf";
    case "leg_ink_lotus":
      return "inklotus";
    case "leg_indigo_pavilion":
      return "pavilion";
    case "leg_frostfire_ring":
      return "frostfire";
    case "leg_prism_glitch":
      return "prismglitch";
    case "leg_valkyrie_laurel":
      return "crystalwing";
    case "leg_opal_tide":
      return "opaltide";
    case "leg_amethyst_lotus":
      return "starlotus";
    case "leg_lilac_crescent":
      return "lilaccrescent";
    case "leg_seraph_tiara":
      return "angeltiara";
    case "leg_frost_seraph":
      return "frostseraph";
    case "leg_diamond_sovereign":
      return "diamondcrown";
    case "leg_glacial_mandala":
      return "glacialhalo";
    case "leg_lumina_butterflies":
      return "luminafly";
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

  // 1. Exact ID, exact display name, or exact short keyword match
  const exact = pool.find(
    (f) =>
      f.id.toLowerCase() === q ||
      f.name.toLowerCase() === q ||
      getFrameShortKeyword(f.id) === q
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
  const basics = FRAMES.filter(
    (f) =>
      f.id !== "common_silver" &&
      !f.isSignature &&
      !f.id.startsWith("col_") &&
      !f.id.startsWith("lim_") &&
      !f.id.startsWith("exp_") &&
      !f.id.startsWith("myth_") &&
      !f.id.startsWith("leg_")
  );
  const sigs = FRAMES.filter((f) => f.isSignature);
  const legs = FRAMES.filter((f) => f.id.startsWith("leg_"));
  const myths = FRAMES.filter((f) => (f.id.startsWith("col_") || f.id.startsWith("exp_") || f.id.startsWith("myth_")) && !f.maxGlobalSupply);
  const lims = FRAMES.filter((f) => typeof f.maxGlobalSupply === "number");
  const fmt = (arr: readonly FrameOption[]) =>
    arr.map((f) => `\`${getFrameShortKeyword(f.id)}\``).join(" · ");
  return [
    `**Classic 2D/3D Frames (${basics.length}):** ${fmt(basics)}`,
    `**Character Signatures (${sigs.length}):** ${fmt(sigs)}`,
    `**Legendary 2D/3D Collection (${legs.length}):** ${fmt(legs)}`,
    `**Crown Mythic Masterworks (${myths.length}):** ${fmt(myths)}`,
    `**Sovereign 1/1 Limiteds (${lims.length}):** ${fmt(lims)}`,
  ].join("\n");
}

function formatRelicSourceForFrame(frameId: FrameId): string {
  const band = getFrameRarityBand(frameId);
  switch (band) {
    case "sovereign_1of1":
      return "**1/1 Sovereign Limited** · **Sovereign Eclipse** (`k!buy mythic`) — Strictly 1 copy globally!";
    case "crown_mythic":
      return "Crown Mythic · **Sovereign Eclipse** (`k!buy mythic`) or **Higanbana Mirror** (`k!buy legendary`)";
    case "signature":
      return "Signature · **Higanbana Mirror** (`k!buy legendary`) or **Sovereign Eclipse** (`k!buy mythic`)";
    case "refined":
      return "Refined · **Astral Orrery** (`k!buy common`) or **Higanbana Mirror** (`k!buy legendary`)";
    case "standard":
    default:
      return "Common · **Astral Orrery** (`k!buy common`)";
  }
}

async function renderCardFramePreviewPngAttachment(
  db: KageraDatabase,
  card: OwnedCard,
  ownerId: string,
  wishlistCount: number,
  isOwnerWishlisted: boolean,
  toFrame: FrameId,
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

  const previewCard: OwnedCard = {
    ...card,
    cosmetics: {
      ...card.cosmetics,
      frame: toFrame,
    },
  };

  const buffer = await renderSingleCardPng({
    card: previewCard,
    wishlistCount,
    isWishlisted: isOwnerWishlisted,
    artwork: resolved.artwork,
    crop: resolved.crop,
    timeSec: 1.1,
  });

  return {
    buffer,
    filename: `kagera-frame-preview-${card.code}-${toFrame}.png`,
  };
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
 * Smart order-agnostic parser for `kframe` / `kuseframe`:
 * Accepts BOTH `<code> <frame name>` AND `<frame name> <code>` AND `<frame name>` (auto-targets newest card).
 */
function resolveSmartCardAndFrameQuery(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawFrameQuery: string,
  requireOwner: boolean
): { code: string; frameQuery: string } {
  const first = rawCode.trim();
  const rest = rawFrameQuery.trim();
  if (!first) return { code: "", frameQuery: "" };

  const isMatchingCard = (candidate: string): boolean => {
    const found = getCardByCode(db, candidate);
    if (!found) return false;
    return requireOwner ? found.ownerId === userId : true;
  };

  if (isMatchingCard(first)) {
    return { code: first, frameQuery: rest };
  }

  const full = rest ? `${first} ${rest}` : first;
  const tokens = full.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    const lastToken = tokens[tokens.length - 1];
    if (isMatchingCard(lastToken)) {
      return {
        code: lastToken,
        frameQuery: tokens.slice(0, -1).join(" "),
      };
    }
  }

  const lowerFull = full.toLowerCase();
  if (
    lowerFull === "remove" ||
    lowerFull === "unbind" ||
    lowerFull === "clear" ||
    matchFrameOption(full)
  ) {
    const latest = getLatestCardForUser(db, userId);
    if (latest) {
      return { code: latest.card.code, frameQuery: full };
    }
  }

  return { code: first, frameQuery: rest };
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
  markUserForgeVisited(db, userId, now);
  if (!rawCode.trim()) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Frame Preview")
        .setDescription(
          `\`${prefix}frame [code] <frame name>\` *(works in either order, or omit code to preview on your newest card!)*\n\n**Frames:**\n${formatFrameCatalogSummary()}`
        ),
    };
  }
  const smart = resolveSmartCardAndFrameQuery(db, userId, rawCode, rawFrameQuery, false);
  const code = smart.code;
  rawFrameQuery = smart.frameQuery;

  const existing = getCardByCode(db, code);
  if (!existing) {
    return errReply("Card Not Found", `Card \`[${code}]\` not found.`);
  }

  const state = getFullState(db, userId, now);
  const unequippedFrames = state.cosmeticInstances.filter(
    (inst) => inst.type === "frame" && inst.equippedCardCode === null
  );

  const query = rawFrameQuery.trim();
  let matchedFrame: FrameOption | null = null;

  if (query) {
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
        `No frame matched \`${query}\`.\n\n**Frames:**\n${formatFrameCatalogSummary()}`
      );
    }
  } else {
    if (unequippedFrames.length > 0) {
      matchedFrame = FRAMES.find((f) => f.id === unequippedFrames[0].presetId) ?? null;
    }
    if (!matchedFrame) {
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle(`Frame Preview · [${existing.card.code}]`)
          .setDescription(
            `Select a frame for \`[${existing.card.code}]\`:\n\n${formatFrameCatalogSummary()}`
          ),
      };
    }
  }

  const attachment = await renderCardFramePreviewPngAttachment(
    db,
    existing.card,
    existing.ownerId,
    existing.wishlistCount,
    existing.isOwnerWishlisted,
    matchedFrame.id,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const ch = getCharacterById(existing.card.characterId);
  const ownedCount = unequippedFrames.filter((inst) => inst.presetId === matchedFrame!.id).length;
  const shortKw = getFrameShortKeyword(matchedFrame.id);
  const isCardOwner = existing.ownerId === userId;

  let statusLine: string;
  if (matchedFrame.id === "common_silver") {
    statusLine = "Base borderless frame.";
  } else if (!isCardOwner) {
    statusLine = `Preview on ${formatOwner(existing.ownerId)}'s card.`;
  } else if (ownedCount > 0) {
    statusLine = `Owned (${ownedCount}) · \`${prefix}uf ${existing.card.code} ${shortKw}\``;
  } else if (typeof matchedFrame.maxGlobalSupply === "number") {
    const limStatus = getLimitedFrameSupplyStatus(db).entries.find((e) => e.frameId === matchedFrame!.id);
    if (limStatus && limStatus.mintedCount >= limStatus.maxGlobalSupply) {
      const holder = limStatus.ownerUserId ? `<@${limStatus.ownerUserId}>` : "another collector";
      statusLine = `**1/1 LIMITED · CLAIMED FOREVER** by ${holder} (0/1 remaining)`;
    } else {
      statusLine = `**1/1 LIMITED · 1/1 AVAILABLE** · Exclusive to **Sovereign Eclipse** (\`${prefix}shop frames\`)`;
    }
  } else {
    statusLine = `Not owned · ${formatRelicSourceForFrame(matchedFrame.id)} · \`${prefix}shop frames\``;
  }

  const cardLine = ch.limitedEdition?.hideStarsAndPrint
    ? `**${ch.name}** \`[${existing.card.code}]\` · ${ch.limitedEdition.editionLabel}`
    : `**${ch.name}** \`[${existing.card.code}]\` · #${existing.card.printNumber} · ${formatStars(existing.card.stars)}`;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`Frame Preview — ${matchedFrame.name}`)
    .setDescription(`${cardLine}\n${statusLine}`)
    .setImage(`attachment://${attachment.filename}`);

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
  markUserForgeVisited(db, userId, now);
  let code = rawCode.trim();
  if (!code) {
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply(
        "Missing Code",
        `Use \`${prefix}uf [code] [frame name | remove]\` to apply or remove a frame with confirmation.`
      );
    }
    code = latest.card.code;
    rawFrameQuery = "";
  } else {
    const smart = resolveSmartCardAndFrameQuery(db, userId, code, rawFrameQuery, true);
    code = smart.code;
    rawFrameQuery = smart.frameQuery;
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
      .setTitle("Confirm Remove Frame")
      .setDescription(
        `Remove **${currentFrameDef.name}** from **${ch.name}** \`[${existing.card.code}]\`? (1× Swap Orb)`
      )
      .setImage(`attachment://${attachment.filename}`);

    const buttons: DiscordButtonSpec[] = [
      {
        customId: buildUseFrameCustomId("remove", userId, existing.card.code, "remove"),
        label: "Remove Frame",
        disabled: false,
        style: "danger",
      },
      {
        customId: buildUseFrameCustomId("cancel", userId, existing.card.code, "remove"),
        label: "Cancel",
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
      `You don't have any unequipped frames in your inventory. Buy one with Gems in \`${prefix}shop frames\` — or preview how frames look first with \`${prefix}frame ${existing.card.code} <name>\`!`
    );
  }

  // 1-Click Dropdown Picker when user owns 2+ distinct unequipped frames and didn't specify a name (or typed `pick`/`list`)
  const distinctByPreset = new Map<
    string,
    { instanceId: string; presetId: string; name: string; count: number }
  >();
  for (const inst of unequippedFrames) {
    const existingGroup = distinctByPreset.get(inst.presetId);
    if (existingGroup) {
      existingGroup.count += 1;
    } else {
      const def = FRAMES.find((f) => f.id === inst.presetId);
      distinctByPreset.set(inst.presetId, {
        instanceId: inst.id,
        presetId: inst.presetId,
        name: def?.name ?? inst.presetId,
        count: 1,
      });
    }
  }

  const wantsPicker =
    query === "pick" ||
    query === "list" ||
    (!query && distinctByPreset.size >= 2);
  if (wantsPicker) {
    const groups = Array.from(distinctByPreset.values()).slice(0, 25);
    const lines = groups
      .slice(0, 12)
      .map(
        (g, idx) =>
          `\`${idx + 1}.\` **${g.name}**${g.count > 1 ? ` (×${g.count})` : ""}`
      );
    const selectMenu: DiscordSelectMenuSpec = {
      customId: `${USEFRAME_SELECT_PREFIX}:${userId}:${existing.card.code}`,
      placeholder: "Pick a frame from your inventory to apply...",
      options: groups.map((g) => ({
        label: g.name.slice(0, 100),
        value: g.instanceId,
        description:
          g.count > 1
            ? `Owned ×${g.count} — preview & apply to [${existing.card.code}]`
            : `Preview & apply to [${existing.card.code}]`,
      })),
    };
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle(`Pick a Frame · ${ch.name} [${existing.card.code}]`)
        .setDescription(
          `Choose an unequipped frame from your inventory below:\n\n${lines.join("\n")}`
        ),
      selectMenu,
    };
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
            `You don't own an unequipped **${matchedAnyDef.name}** yet.\nBuy one with Gems in \`${prefix}shop frames\`, or use one of your unequipped frames: ${avail}`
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
    ? `\nReplaces **${FRAMES.find((f) => f.id === existing.card.cosmetics.frame)?.name ?? "Frame"}** (1× Swap Orb).`
    : "";

  const applyCardLine = ch.limitedEdition?.hideStarsAndPrint
    ? `**${ch.name}** \`[${existing.card.code}]\` · ${ch.limitedEdition.editionLabel}`
    : `**${ch.name}** \`[${existing.card.code}]\` · #${existing.card.printNumber} · ${formatStars(existing.card.stars)}`;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle("Confirm Apply Frame")
    .setDescription(`Apply **${targetFrameDef.name}** to ${applyCardLine}?${replaceNote}`)
    .setImage(`attachment://${attachment.filename}`);

  const buttons: DiscordButtonSpec[] = [
    {
      customId: buildUseFrameCustomId("apply", userId, existing.card.code, chosen.id),
      label: "Apply Frame",
      disabled: false,
      style: "success",
    },
    {
      customId: buildUseFrameCustomId("cancel", userId, existing.card.code, chosen.id),
      label: "Cancel",
      disabled: false,
      style: "secondary",
    },
  ];

  return { embed, attachment, buttons };
}

export async function handleUseFrameSelectMenu(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  selectedInstanceId: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean; prefix?: string } = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== USEFRAME_SELECT_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid frame picker." };
  }
  const [, ownerId, cardCode] = parts;
  if (actorUserId !== ownerId) {
    return { ok: false, ephemeralMessage: "Only the card owner can pick a frame here." };
  }
  const reply = await handleUseFrameCommand(db, actorUserId, cardCode, selectedInstanceId, options);
  return { ok: true, reply };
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
        .setTitle("Frame Removed")
        .setDescription(
          `Removed frame from **${ch.name}** \`[${card.code}]\` (1× Swap Orb).`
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

    const appliedLine = ch.limitedEdition?.hideStarsAndPrint
      ? `**${ch.name}** \`[${card.code}]\` · ${ch.limitedEdition.editionLabel}`
      : `**${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}`;

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_SUCCESS)
      .setTitle("Frame Applied")
      .setDescription(`Applied **${frameDef.name}** to ${appliedLine}.`);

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

export function buildMorphCustomId(
  action: "start" | "roll" | "keep" | "discard" | "reset" | "cancel",
  userId: string,
  target: string
): string {
  return `${MORPH_BUTTON_PREFIX}:${action}:${userId}:${target}`;
}

export function parseMorphCustomId(customId: string): {
  action: "start" | "roll" | "keep" | "discard" | "reset" | "cancel";
  userId: string;
  target: string;
} | null {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== MORPH_BUTTON_PREFIX) return null;
  const [, action, userId, target] = parts;
  if (
    action !== "start" &&
    action !== "roll" &&
    action !== "keep" &&
    action !== "discard" &&
    action !== "reset" &&
    action !== "cancel"
  ) {
    return null;
  }
  if (!userId || userId.length > 64) return null;
  if (!target || target.length > 32) return null;
  return { action, userId, target };
}

function parseMorphEmbedColor(morph: MorphPalette): number {
  if (morph.rarity === "super_rare") return EMBED_COLOR_GOLD;
  const hex = (morph.stops[0] ?? morph.mid).replace("#", "");
  const num = parseInt(hex, 16);
  return Number.isNaN(num) ? EMBED_COLOR_PRIMARY : num;
}

function buildMorphSessionRollButtons(
  userId: string,
  sessionId: string,
  rollsUsed: number,
  maxRolls: number
): DiscordButtonSpec[] {
  const remaining = Math.max(0, maxRolls - rollsUsed);
  return [
    {
      customId: buildMorphCustomId("roll", userId, sessionId),
      label: remaining > 0 ? `Roll Again (${remaining} left)` : "No Rolls Left",
      disabled: remaining <= 0,
      style: remaining > 0 ? "primary" : "secondary",
    },
    {
      customId: buildMorphCustomId("keep", userId, sessionId),
      label: "Keep Morph",
      disabled: false,
      style: "success",
    },
    {
      customId: buildMorphCustomId("discard", userId, sessionId),
      label: "Discard",
      disabled: false,
      style: "secondary",
    },
  ];
}

async function renderCardMorphPreviewPngAttachment(
  db: KageraDatabase,
  card: OwnedCard,
  ownerId: string,
  wishlistCount: number,
  isOwnerWishlisted: boolean,
  toMorph: MorphId,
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

  const previewCard: OwnedCard = {
    ...card,
    cosmetics: {
      ...card.cosmetics,
      morph: toMorph,
    },
  };

  const buffer = await renderSingleCardPng({
    card: previewCard,
    wishlistCount,
    isWishlisted: isOwnerWishlisted,
    artwork: resolved.artwork,
    crop: resolved.crop,
    timeSec: 1.1,
  });

  return {
    buffer,
    filename: `kagera-morph-${label}-${card.code}-${toMorph}.png`,
  };
}

export async function handleMorphCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawMorphQuery: string,
  nowOrOptions: number | { now?: number; allowRemoteAutoFetch?: boolean; prefix?: string } = Date.now()
): Promise<DiscordCommandReply> {
  const now = typeof nowOrOptions === "number" ? nowOrOptions : (nowOrOptions.now ?? Date.now());
  const allowRemoteAutoFetch =
    typeof nowOrOptions === "number" ? false : (nowOrOptions.allowRemoteAutoFetch ?? false);
  const prefix = typeof nowOrOptions === "number" ? "k" : (nowOrOptions.prefix ?? "k");

  let code = rawCode.trim();
  let query = rawMorphQuery.trim().toLowerCase();

  // No args -> concise Morph guide + Glass Star Entity balance
  if (!code || (code.toLowerCase() === "list" && !query)) {
    const state = getFullState(db, userId, now);
    const entities = state.inventory.glass_star_entity;
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Color Morphs")
        .setDescription(
          [
            `Glass Star Entities: **${entities.toLocaleString()}**`,
            `Cost: **1× Glass Star Entity** → **${MORPH_SESSION_MAX_ROLLS} Color Hunt Rolls**`,
            `Super Rare: **Pure Solid Black** & **Pure Solid White** *(0.10% each)*`,
            "",
            `Roll: \`${prefix}morph <code>\` · Reset: \`${prefix}morph <code> clear\``,
          ].join("\n")
        ),
    };
  }

  // Allow `kmorph clear` targeting latest owned card
  if (
    !query &&
    (code.toLowerCase() === "clear" ||
      code.toLowerCase() === "reset" ||
      code.toLowerCase() === "remove")
  ) {
    const latest = getLatestCardForUser(db, userId);
    if (latest) {
      query = code.toLowerCase();
      code = latest.card.code;
    }
  }

  const existing = getCardByCode(db, code);
  if (!existing || existing.ownerId !== userId) {
    return errReply("Card Not Found", `Card \`[${code}]\` was not found in your collection.`);
  }

  const ch = getCharacterById(existing.card.characterId);
  const cardLine = ch.limitedEdition?.hideStarsAndPrint
    ? `**${ch.name}** \`[${existing.card.code}]\` · ${ch.limitedEdition.editionLabel}`
    : `**${ch.name}** \`[${existing.card.code}]\` · #${existing.card.printNumber} · ${formatStars(existing.card.stars)}`;

  // Free reset flow: `kmorph <code> clear`
  if (query === "clear" || query === "reset" || query === "remove" || query === "default") {
    if (existing.card.cosmetics.morph === "default_silver") {
      return errReply("Already Default", `Card \`[${existing.card.code}]\` has no Color Morph applied.`);
    }
    const attachment = await renderCardMorphPreviewPngAttachment(
      db,
      existing.card,
      existing.ownerId,
      existing.wishlistCount,
      existing.isOwnerWishlisted,
      "default_silver",
      "reset-preview",
      { allowRemoteAutoFetch }
    );
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_GOLD)
      .setTitle("Confirm Reset Morph")
      .setDescription(`${cardLine}\nReset to default border (**Free**)`)
      .setImage(`attachment://${attachment.filename}`);
    return {
      embed,
      attachment,
      buttons: [
        {
          customId: buildMorphCustomId("reset", userId, existing.card.code),
          label: "Reset Morph",
          disabled: false,
          style: "success",
        },
        {
          customId: buildMorphCustomId("cancel", userId, existing.card.code),
          label: "Cancel",
          disabled: false,
          style: "secondary",
        },
      ],
    };
  }

  // Standard 10-roll Color Hunt Morph confirmation prompt (BEFORE spending 1× Glass Star Entity!)
  const state = getFullState(db, userId, now);
  const ownedEntities = state.inventory.glass_star_entity;
  if (ownedEntities < 1) {
    return errReply(
      "Not Enough Glass Star Entities",
      `Starting a Morph session requires **1× Glass Star Entity** (you own **0**).\nEarn them from \`${prefix}work\`.`
    );
  }

  const currentMorph = getMorphById(existing.card.cosmetics.morph);
  const currentNote =
    currentMorph.id !== "default_silver"
      ? `\nCurrent: **${currentMorph.name}** (${formatMorphHexSummary(currentMorph)})`
      : "";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle("Start Morph Session")
    .setDescription(
      `${cardLine}${currentNote}\nSpend **1× Glass Star Entity** for **${MORPH_SESSION_MAX_ROLLS} Color Hunt Rolls** *(Owned: ${ownedEntities.toLocaleString()})*`
    );

  return {
    embed,
    buttons: [
      {
        customId: buildMorphCustomId("start", userId, existing.card.code),
        label: `Start Morphing (${MORPH_SESSION_MAX_ROLLS} Rolls)`,
        disabled: false,
        style: "success",
      },
      {
        customId: buildMorphCustomId("cancel", userId, existing.card.code),
        label: "Cancel",
        disabled: false,
        style: "secondary",
      },
    ],
  };
}

export async function handleMorphButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean; randomFn?: () => number } = {}
): Promise<DiscordInteractiveButtonResult> {
  const now = options.now ?? Date.now();
  const parsed = parseMorphCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid morph action." };
  }

  if (parsed.userId !== clickerUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the collector who started this morph can use these buttons.",
    };
  }

  if (parsed.action === "cancel") {
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle("Morph Cancelled")
          .setDescription(`No changes made to \`[${parsed.target}]\` — **0** Glass Star Entities spent.`),
      },
    };
  }

  try {
    if (parsed.action === "reset") {
      const after = applyWorkshopActionTx(
        db,
        parsed.userId,
        parsed.target,
        { action: "apply_morph", morphId: "default_silver" },
        now
      );
      const lookup = getCardByCode(db, after.card.code);
      const ch = getCharacterById(after.card.characterId);
      const attachment = lookup
        ? await renderCardMorphPreviewPngAttachment(
            db,
            lookup.card,
            lookup.ownerId,
            lookup.wishlistCount,
            lookup.isOwnerWishlisted,
            "default_silver",
            "reset",
            { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
          )
        : undefined;
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("Morph Reset")
        .setDescription(`**${ch.name}** \`[${after.card.code}]\` restored to default border.`);
      if (attachment) embed.setImage(`attachment://${attachment.filename}`);
      return { ok: true, reply: { embed, attachment } };
    }

    if (parsed.action === "start") {
      const { session, morph, remainingEntities } = startMorphSessionTx(
        db,
        parsed.userId,
        parsed.target,
        now,
        options.randomFn
      );
      const lookup = getCardByCode(db, session.cardCode);
      if (!lookup) {
        return { ok: false, ephemeralMessage: `Card [${session.cardCode}] not found.` };
      }
      const ch = getCharacterById(lookup.card.characterId);
      const attachment = await renderCardMorphPreviewPngAttachment(
        db,
        lookup.card,
        lookup.ownerId,
        lookup.wishlistCount,
        lookup.isOwnerWishlisted,
        morph.id,
        `roll-${session.rollsUsed}`,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      const title =
        morph.rarity === "super_rare"
          ? `✦ SUPER RARE · ${morph.name} (${session.rollsUsed}/${session.maxRolls})`
          : `Morph Roll ${session.rollsUsed}/${session.maxRolls} · ${morph.name}`;
      const embed = new EmbedBuilder()
        .setColor(parseMorphEmbedColor(morph))
        .setTitle(title)
        .setDescription(
          `**${ch.name}** \`[${lookup.card.code}]\` · ${formatMorphRarityBadge(morph.rarity)} · ${formatMorphHexSummary(morph)}\nGlass Star Entities left: **${remainingEntities.toLocaleString()}**`
        )
        .setImage(`attachment://${attachment.filename}`);

      return {
        ok: true,
        reply: {
          embed,
          attachment,
          buttons: buildMorphSessionRollButtons(
            parsed.userId,
            session.id,
            session.rollsUsed,
            session.maxRolls
          ),
        },
      };
    }

    if (parsed.action === "roll") {
      const { session, morph } = rerollMorphSessionTx(
        db,
        parsed.userId,
        parsed.target,
        now,
        options.randomFn
      );
      const lookup = getCardByCode(db, session.cardCode);
      if (!lookup) {
        return { ok: false, ephemeralMessage: `Card [${session.cardCode}] not found.` };
      }
      const ch = getCharacterById(lookup.card.characterId);
      const attachment = await renderCardMorphPreviewPngAttachment(
        db,
        lookup.card,
        lookup.ownerId,
        lookup.wishlistCount,
        lookup.isOwnerWishlisted,
        morph.id,
        `roll-${session.rollsUsed}`,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      const title =
        morph.rarity === "super_rare"
          ? `✦ SUPER RARE · ${morph.name} (${session.rollsUsed}/${session.maxRolls})`
          : `Morph Roll ${session.rollsUsed}/${session.maxRolls} · ${morph.name}`;
      const embed = new EmbedBuilder()
        .setColor(parseMorphEmbedColor(morph))
        .setTitle(title)
        .setDescription(
          `**${ch.name}** \`[${lookup.card.code}]\` · ${formatMorphRarityBadge(morph.rarity)} · ${formatMorphHexSummary(morph)}`
        )
        .setImage(`attachment://${attachment.filename}`);

      return {
        ok: true,
        reply: {
          embed,
          attachment,
          buttons: buildMorphSessionRollButtons(
            parsed.userId,
            session.id,
            session.rollsUsed,
            session.maxRolls
          ),
        },
      };
    }

    if (parsed.action === "keep") {
      const { morph, card } = keepMorphSessionTx(db, parsed.userId, parsed.target);
      const lookup = getCardByCode(db, card.code);
      const ch = getCharacterById(card.characterId);
      const attachment = lookup
        ? await renderCardMorphPreviewPngAttachment(
            db,
            lookup.card,
            lookup.ownerId,
            lookup.wishlistCount,
            lookup.isOwnerWishlisted,
            morph.id,
            "kept",
            { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
          )
        : undefined;
      const embed = new EmbedBuilder()
        .setColor(morph.rarity === "super_rare" ? EMBED_COLOR_GOLD : EMBED_COLOR_SUCCESS)
        .setTitle(
          morph.rarity === "super_rare"
            ? `✦ SUPER RARE Morph Kept · ${morph.name}`
            : `Morph Kept · ${morph.name}`
        )
        .setDescription(
          `**${ch.name}** \`[${card.code}]\` · ${formatMorphRarityBadge(morph.rarity)} · ${formatMorphHexSummary(morph)}`
        );
      if (attachment) embed.setImage(`attachment://${attachment.filename}`);
      return { ok: true, reply: { embed, attachment } };
    }

    // discard
    const { session } = discardMorphSessionTx(db, parsed.userId, parsed.target);
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle("Morph Discarded")
          .setDescription(`Session ended — \`[${session.cardCode}]\` kept its previous morph.`),
      },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export const MYSTIC_DYE_BUTTON_PREFIX = "kgr_dye";

function buildMysticDyeButtons(
  userId: string,
  cardCode: string,
  remainingDyes: number,
  locked = false
): DiscordButtonSpec[] {
  return [
    {
      customId: `${MYSTIC_DYE_BUTTON_PREFIX}:roll:${userId}:${cardCode}`,
      label: locked
        ? "Glow Kept"
        : remainingDyes > 0
          ? `Roll Again (1× Mystic Dye · ${remainingDyes} left)`
          : "Out of Mystic Dyes (kbuy mysticdye)",
      style: locked ? "secondary" : remainingDyes > 0 ? "primary" : "secondary",
      disabled: locked || remainingDyes <= 0,
    },
    {
      customId: `${MYSTIC_DYE_BUTTON_PREFIX}:keep:${userId}:${cardCode}`,
      label: locked ? "Locked In ✓" : "Keep Glow",
      style: "success",
      disabled: locked,
    },
  ];
}

export async function handleMysticDyeRollCommand(
  db: KageraDatabase,
  userId: string,
  rawCardCode: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean; randomFn?: () => number } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  let code = rawCardCode.trim().toLowerCase().replace(/^\[|\]$/g, "");

  if (!code) {
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply(
        "No Cards Owned",
        "Claim a card first with `k!drop` before using a **Mystic Dye**."
      );
    }
    code = latest.card.code;
  }

  try {
    const res = rollMysticDyeTx(db, userId, code, { now, randomFn: options.randomFn });
    const char = getCharacterById(res.card.characterId);
    const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);
    const resolved = await resolveAndLoadServerCardArtwork(
      db,
      res.card.characterId,
      rosterArtUrls,
      rosterArtCrops,
      res.card.customPortraitUrl,
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
    const wlCount = res.state.wishlistedCharacterIds.includes(res.card.characterId) ? 1 : 0;
    const png = await renderSingleCardPng({
      card: res.card,
      wishlistCount: wlCount,
      isWishlisted: wlCount > 0,
      artwork: resolved.artwork,
      crop: resolved.crop,
      timeSec: 1.35,
    });
    const fileName = `kagera_dye_${res.card.code}_${res.rolledGlow.shortKeyword}.png`;

    const tierColor =
      res.rolledGlow.tier === "mythic"
        ? EMBED_COLOR_GOLD
        : res.rolledGlow.tier === "legendary"
          ? 0xec4899
          : 0x60a5fa;

    const embed = new EmbedBuilder()
      .setColor(tierColor)
      .setTitle(`✦ Mystic Dye Rolled · ${res.rolledGlow.tierLabel} Glow!`)
      .setDescription(
        [
          `Dyed **${char.name}** \`[${res.card.code}]\` with **${res.rolledGlow.name}**`,
          `Style: **${res.rolledGlow.kind === "solid" ? "Solid" : "Gradient"}** · Palette: \`${res.rolledGlow.gradientHexes.join(" → ")}\``,
          `Remaining: **${res.remainingDyes}× Mystic Dye** · Live Odds: Common **${res.tierChancePct.common}%** · Legendary **${res.tierChancePct.legendary}%** · Mythic **${res.tierChancePct.mythic}%**`,
          res.replacedPreviousGlow
            ? "*Your previous glow/aura was safely returned to your Cosmetic Vault.*"
            : "",
        ]
          .filter(Boolean)
          .join("\n")
      )
      .setImage(`attachment://${fileName}`)
      .setFooter({ text: "Mystic Dyes are exclusively obtainable with Gems (k!buy mysticdye · 65 Gems)." });

    return {
      embed,
      attachment: { buffer: png, filename: fileName },
      buttons: buildMysticDyeButtons(userId, res.card.code, res.remainingDyes, false),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Mystic Dye Error", err.message);
    throw err;
  }
}

export async function handleMysticDyeButton(
  db: KageraDatabase,
  clickerId: string,
  customId: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== MYSTIC_DYE_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Mystic Dye button payload." };
  }
  const [, action, ownerId, cardCode] = parts;
  if (clickerId !== ownerId) {
    return { ok: false, ephemeralMessage: "Only the card owner can use these Mystic Dye controls." };
  }

  if (action === "keep") {
    const existing = getCardByCode(db, cardCode);
    if (!existing || existing.ownerId !== ownerId) {
      return { ok: false, ephemeralMessage: `Card [${cardCode}] was not found.` };
    }
    const glow = getCardGlowById(existing.card.cosmetics.aura);
    const char = getCharacterById(existing.card.characterId);
    const state = getFullState(db, ownerId, options.now ?? Date.now());
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle("✦ Optical Glow Locked In")
          .setDescription(
            `**${char.name}** \`[${existing.card.code}]\` kept **${glow?.name ?? existing.card.cosmetics.aura}**!\nRemaining: **${state.inventory.mystic_dye}× Mystic Dye**.`
          ),
        buttons: buildMysticDyeButtons(ownerId, existing.card.code, state.inventory.mystic_dye, true),
      },
    };
  }

  if (action === "roll") {
    const reply = await handleMysticDyeRollCommand(db, ownerId, cardCode, options);
    return { ok: true, reply };
  }

  return { ok: false, ephemeralMessage: "Unknown Mystic Dye action." };
}

export async function handleAuraCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  rawAuraQuery: string,
  now: number = Date.now(),
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  let code = rawCode.trim().toLowerCase().replace(/^\[|\]$/g, "");
  let query = rawAuraQuery.trim().toLowerCase();

  // If called with no arguments (or "list" / tier name), show organized Tiered Card Glow & Aura Catalog
  const tierArg = code.toLowerCase();
  const isCatalogQuery =
    !code ||
    ((tierArg === "list" || tierArg === "common" || tierArg === "legendary" || tierArg === "mythic") &&
      !query);
  if (isCatalogQuery) {
    const state = getFullState(db, userId, now);
    const dyes = state.inventory.mystic_dye;
    const scrolls = state.inventory.aura_scroll;
    const orbs = state.inventory.swap_orb;
    const storedAuras = state.cosmeticInstances.filter(
      (inst) => inst.type === "aura" && inst.equippedCardCode === null
    ).length;

    const formatTierBlock = (tier: GlowTier, heading: string) => {
      const list = getCardGlowsByTier(tier);
      return [
        heading,
        ...list.map(
          (g) =>
            `• \`${g.shortKeyword}\` — **${g.name.replace(/^(Common|Legendary|Mythic)\s*·\s*/i, "")}** [${g.kind === "solid" ? "Solid" : "Gradient"}] (\`${g.gradientHexes.join(" → ")}\`)`
        ),
      ].join("\n");
    };

    const sections: string[] = [
      `Owned: **${dyes}× Mystic Dyes** *(Gems-only · 65 Gems)* · **${scrolls}× Aura Scrolls** · **${orbs}× Swap Orbs** · **${storedAuras} Stored**`,
      "",
    ];

    if (tierArg === "common" || tierArg === "legendary" || tierArg === "mythic") {
      const label =
        tierArg === "common"
          ? `**Tier I · Common Glows (${getCardGlowsByTier("common").length} · Crisp Tight Optical Halo)**`
          : tierArg === "legendary"
            ? `**Tier II · Legendary Glows (${getCardGlowsByTier("legendary").length} · Solid & Color Hunt Gradients)**`
            : `**Tier III · Mythic Glows (${getCardGlowsByTier("mythic").length} · Full 3-Layer Figma Volumetric Bloom)**`;
      sections.push(formatTierBlock(tierArg, label));
    } else {
      const commonList = getCardGlowsByTier("common");
      const legList = getCardGlowsByTier("legendary");
      const mythList = getCardGlowsByTier("mythic");
      sections.push(
        `**Tier I · Common Glows (${commonList.length}):** ${commonList.map((g) => `\`${g.shortKeyword}\``).join(" · ")}`,
        "",
        `**Tier II · Legendary Glows (${legList.length}):** ${legList.map((g) => `\`${g.shortKeyword}\``).join(" · ")}`,
        "",
        `**Tier III · Mythic Glows (${mythList.length}):** ${mythList.map((g) => `\`${g.shortKeyword}\``).join(" · ")}`,
        "",
        `**Classic Auras (4):** \`holographic\` · \`embers\` · \`lightning\` · \`sakura\``,
        "",
        "Inspect full palettes: `kglow common` · `kglow legendary` · `kglow mythic`"
      );
    }

    sections.push(
      "",
      "**How to obtain Glows:** Buy **Mystic Dye** with Gems (`kbuy mysticdye` · 65 Gems), then roll onto any card with `kdye <code>`!",
      "Equip stored vault glow: `kglow <code> <keyword>` · Remove: `kglow <code> remove` (1× Swap Orb)"
    );

    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Cosmetics · Optical Card Glows & Mystic Dye")
        .setDescription(sections.join("\n")),
    };
  }

  // Direct `kglow <code>` (no second arg) or `kglow <code> roll|dye` rolls a Mystic Dye!
  if (code && (!query || query === "roll" || query === "dye" || query === "mysticdye")) {
    const directCard = getCardByCode(db, code);
    if (directCard && directCard.ownerId === userId) {
      return handleMysticDyeRollCommand(db, userId, code, {
        now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    }
    if (code === "roll" || code === "dye" || code === "mysticdye") {
      return handleMysticDyeRollCommand(db, userId, "", {
        now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    }
    const latest = getLatestCardForUser(db, userId);
    if (latest) {
      query = code.toLowerCase();
      code = latest.card.code;
    }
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
          .setTitle("Glow / Aura Unbound")
          .setDescription(`Removed glow/aura from \`[${existing.card.code}]\` (1× Swap Orb) and returned it to your Vault.`),
      };
    }

    const state = getFullState(db, userId, now);
    const unequippedAuras = state.cosmeticInstances.filter(
      (inst) => inst.type === "aura" && inst.equippedCardCode === null
    );

    const ownedMatch = unequippedAuras.find((inst) => {
      const def = AURAS.find((a) => a.id === inst.presetId);
      const glowMeta = getCardGlowById(inst.presetId);
      return (
        !query ||
        inst.id.toLowerCase() === query ||
        inst.presetId.toLowerCase() === query ||
        (glowMeta?.shortKeyword.toLowerCase() === query) ||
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
          .setTitle("Stored Glow / Aura Equipped")
          .setDescription(`Equipped **${auraName}** from your Vault onto \`[${existing.card.code}]\`.`),
      };
    }

    const glowByKeyword = CARD_GLOWS.find(
      (g) =>
        g.shortKeyword.toLowerCase() === query ||
        g.id.toLowerCase() === query ||
        g.name.toLowerCase().includes(query)
    );
    if (glowByKeyword && isCardGlowAuraId(glowByKeyword.id)) {
      return errReply(
        "Mystic Dye Required",
        `**${glowByKeyword.name}** is an Optical Card Glow and cannot be inscribed directly.\nGlows can **only** be obtained by rolling a **Mystic Dye** (Gems-only): buy via \`kbuy mysticdye\` (65 Gems), then run \`kdye ${existing.card.code}\`!`
      );
    }

    const auraDef = AURAS.find(
      (a) =>
        a.id !== "none" &&
        !isCardGlowAuraId(a.id) &&
        (a.id.toLowerCase() === query ||
          a.name.toLowerCase().includes(query) ||
          a.id.toLowerCase().includes(query))
    );
    if (!auraDef || auraDef.id === "none") {
      return errReply(
        "Glow / Aura Not Found",
        `Roll a random Optical Card Glow with \`kdye ${existing.card.code}\` (1× Mystic Dye · 65 Gems), browse with \`kglow common|legendary|mythic\`, or use a Classic Aura (\`holographic\`, \`embers\`, \`lightning\`, \`sakura\`).`
      );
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
        .setTitle("Classic Aura Inscribed")
        .setDescription(
          `Inscribed **${auraDef.name}** onto \`[${existing.card.code}]\` (1× Aura Scroll).`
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
  const starBurnMatch =
    tokens.length === 1 ? /^([1-3])(?:\*|★)$/.exec(tokens[0].toLowerCase()) : null;

  const state = getFullState(db, userId, now);
  let targetCards = state.cards.filter((c) =>
    tokens.some((t) => t.toLowerCase() === c.code.toLowerCase())
  );

  if (isDupesMode) {
    const wishRows = db
      .prepare(`SELECT character_id FROM user_wishlists WHERE user_id = ?`)
      .all(userId) as Array<{ character_id: string }>;
    const wishlistedCharacterIds = new Set(wishRows.map((r) => r.character_id));

    const escrowedCardCodes = new Set<string>();
    const activeAucRows = db
      .prepare(`SELECT card_code FROM card_auctions WHERE seller_id = ? AND status = 'active'`)
      .all(userId) as Array<{ card_code: string }>;
    for (const r of activeAucRows) escrowedCardCodes.add(r.card_code.toLowerCase());
    const openTrades = db
      .prepare(
        `SELECT initiator_cards_json, partner_cards_json FROM trades
         WHERE status = 'open' AND (initiator_id = ? OR partner_id = ?)`
      )
      .all(userId, userId) as Array<{ initiator_cards_json: string; partner_cards_json: string }>;
    for (const tr of openTrades) {
      for (const rawJson of [tr.initiator_cards_json, tr.partner_cards_json]) {
        try {
          const parsed = JSON.parse(rawJson);
          if (Array.isArray(parsed)) {
            for (const c of parsed) escrowedCardCodes.add(String(c).toLowerCase());
          }
        } catch {
          // Ignore malformed trade JSON
        }
      }
    }

    const selection = selectSafeDuplicateBurnTargets(state.cards, {
      wishlistedCharacterIds,
      escrowedCardCodes,
      maxLowPrintProtect: 25,
    });
    targetCards = selection.targets;
    if (targetCards.length === 0) {
      return errReply(
        "No Safe Duplicates to Burn",
        "No unprotected duplicates found.\n*Auto-protected: Best copy per character · Locked · #1–#25 · 5★ · Wishlisted · Framed/Morphed.*"
      );
    }
  } else if (starBurnMatch) {
    const tier = Number(starBurnMatch[1]) as StarTier;
    targetCards = state.cards.filter(
      (c) =>
        c.stars === tier &&
        !c.isLocked &&
        !c.isListedOnMarket &&
        !c.frameInstanceId &&
        !c.auraInstanceId
    );
    if (targetCards.length === 0) {
      return errReply(
        `No Eligible ${tier}★ Cards`,
        `You have no unlocked, unequipped ${tier}★ cards to burn.`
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
        ? `Safe Burn · ${targetCards.length} Dupe${targetCards.length === 1 ? "" : "s"}`
        : `Confirm Multi-Burn · ${targetCards.length} Cards`
    )
    .setDescription(
      [
        isDupesMode
          ? `Melt **${targetCards.length}** safe duplicate${targetCards.length === 1 ? "" : "s"}?\n*Protected: Best copies · Locked · #1–#25 · 5★ · Wishlisted · Framed/Morphed*`
          : `Permanently burn **${targetCards.length}** selected card${targetCards.length === 1 ? "" : "s"}?`,
        !isDupesMode && hasValuable
          ? "**Warning:** Selection includes a low-print, 5★, or OG card."
          : null,
        "",
        previewLines.join("\n"),
      ]
        .filter((s): s is string => s !== null)
        .join("\n")
    )
    .addFields(
      { name: "Gold", value: `+${payout.gold.toLocaleString()} Gold`, inline: true },
      { name: "Star Dust", value: formatDustSummary(payout), inline: true }
    );

  return {
    embed,
    buttons: [
      {
        customId: `${MULTIBURN_BUTTON_PREFIX}:${pending.id}:confirm`,
        label: `Confirm Burn (${targetCards.length})`,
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
          .setDescription(`Cancelled burning **${pending.codes.length}** card(s).`),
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
            `Burned **${burnedCodes.length}** card${burnedCodes.length === 1 ? "" : "s"}.`
          )
          .addFields(
            { name: "Gold", value: `+${payout.gold.toLocaleString()} Gold`, inline: true },
            { name: "Star Dust", value: formatDustSummary(payout), inline: true },
            {
              name: "Balance",
              value: `Gold: **${state.inventory.gold.toLocaleString()}** · Cards: **${state.cards.length}**`,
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

const LEADERBOARD_META: Record<LeaderboardCategory, { label: string }> = {
  effort: { label: "Total Effort" },
  mints: { label: "5★ Natural Mints" },
  gold: { label: "Richest Gold" },
  streak: { label: "Daily Streaks" },
  cards: { label: "Largest Vaults" },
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
  const hiddenIds = getHiddenLeaderboardUserIds(db);
  const meta = LEADERBOARD_META[category];

  const lines =
    entries.length === 0
      ? ["*No ranked collectors yet.*"]
      : entries.map((e) => {
          const rankBadge = `\`#${e.rank}\``;
          const youTag = e.userId === userId ? " (You)" : "";
          const nameDisplay = hiddenIds.has(e.userId)
            ? "*Anonymous Collector*"
            : formatOwner(e.userId);
          return `${rankBadge} ${nameDisplay}${youTag} — **${e.summaryText}**`;
        });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle(`Leaderboard · ${meta.label}`)
    .setDescription(lines.join("\n"));

  return {
    embed,
    buttons: buildLeaderboardButtons(userId, category),
  };
}

export function handleLeaderboardTabButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== LEADERBOARD_TAB_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid leaderboard category." };
  }
  const [, ownerId, rawCat] = parts;
  if (ownerId !== actorUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the player who opened this Leaderboard can switch its tabs.",
    };
  }
  const valid: LeaderboardCategory[] = ["effort", "mints", "gold", "streak", "cards"];
  if (!valid.includes(rawCat as LeaderboardCategory)) {
    return { ok: false, ephemeralMessage: "Invalid leaderboard category." };
  }
  return { ok: true, reply: handleLeaderboardCommand(db, ownerId, rawCat as LeaderboardCategory, now) };
}

// ---------------------------------------------------------------------------
// 7. Dual-Currency Offline Player Card Market (kmarket, klist/ksell, kmbuy, kmcancel)
// ---------------------------------------------------------------------------

function formatMarketPrice(entry: Pick<MarketListingEntry, "currency" | "priceGold" | "priceTickets">): string {
  if (entry.currency === "tickets") {
    return `${entry.priceTickets.toLocaleString()} Ticket${entry.priceTickets === 1 ? "" : "s"}`;
  }
  return `${entry.priceGold.toLocaleString()} Gold`;
}

function formatMarketCosmeticBadges(entry: MarketListingEntry): string {
  const tags: string[] = [];
  if (entry.card.cosmetics.frame && entry.card.cosmetics.frame !== "common_silver") {
    tags.push("FRAMED");
  }
  if (entry.card.cosmetics.morph && entry.card.cosmetics.morph !== "default_silver") {
    tags.push(
      entry.card.cosmetics.morph === "pure_black"
        ? "PURE BLACK"
        : entry.card.cosmetics.morph === "pure_white"
          ? "PURE WHITE"
          : "MORPHED"
    );
  }
  if ((entry.card.awakenedTier ?? 0) > 0) tags.push(`AWK ${entry.card.awakenedTier}`);
  return tags.length > 0 ? ` · [${tags.join(" · ")}]` : "";
}

function filterAndSortMarketListings(
  listings: MarketListingEntry[],
  rawQuery: string
): { filtered: MarketListingEntry[]; sortLabel: string } {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  let sortMode: "newest" | "price" | "effort" | "print" = "newest";
  const textTerms: string[] = [];
  let currencyFilter: "gold" | "tickets" | null = null;
  let minStars: number | null = null;
  let exactStars: number | null = null;
  let maxPrint: number | null = null;
  let onlyFramed = false;
  let onlyMorphed = false;
  let onlyAwakened = false;

  for (const tok of tokens) {
    if (tok === "mine" || tok === "my" || tok === "selling") continue;
    if (tok === "gold" || tok === "g") {
      currencyFilter = "gold";
      continue;
    }
    if (tok === "tickets" || tok === "ticket" || tok === "t") {
      currencyFilter = "tickets";
      continue;
    }
    if (tok === "framed" || tok === "frame") {
      onlyFramed = true;
      continue;
    }
    if (tok === "morphed" || tok === "morph") {
      onlyMorphed = true;
      continue;
    }
    if (tok === "awakened" || tok === "awk") {
      onlyAwakened = true;
      continue;
    }
    const sortMatch = /^sort:(price|effort|print|newest)$/.exec(tok);
    if (sortMatch) {
      sortMode = sortMatch[1] as "newest" | "price" | "effort" | "print";
      continue;
    }
    const sEq = /^s:([1-5])$/.exec(tok);
    if (sEq) {
      exactStars = Number.parseInt(sEq[1], 10);
      continue;
    }
    const sMin = /^s>=([1-5])$/.exec(tok);
    if (sMin) {
      minStars = Number.parseInt(sMin[1], 10);
      continue;
    }
    const pLt = /^p<(=)?(\d+)$/.exec(tok);
    if (pLt) {
      const n = Number.parseInt(pLt[2], 10);
      maxPrint = pLt[1] ? n : n - 1;
      continue;
    }
    textTerms.push(tok);
  }

  let out = listings.filter((entry) => {
    if (currencyFilter && entry.currency !== currencyFilter) return false;
    if (exactStars !== null && entry.card.stars !== exactStars) return false;
    if (minStars !== null && entry.card.stars < minStars) return false;
    if (maxPrint !== null && entry.card.printNumber > maxPrint) return false;
    if (onlyFramed && (!entry.card.cosmetics.frame || entry.card.cosmetics.frame === "common_silver")) {
      return false;
    }
    if (
      onlyMorphed &&
      (!entry.card.cosmetics.morph || entry.card.cosmetics.morph === "default_silver")
    ) {
      return false;
    }
    if (onlyAwakened && (entry.card.awakenedTier ?? 0) <= 0) return false;
    if (textTerms.length > 0) {
      const ch = getCharacterById(entry.card.characterId);
      const hay = `${ch.name} ${ch.series} ${entry.cardCode} ${entry.id}`.toLowerCase();
      if (!textTerms.every((term) => hay.includes(term))) return false;
    }
    return true;
  });

  const finalSort: "newest" | "price" | "effort" | "print" = sortMode;
  if (finalSort === "price") {
    out = [...out].sort((a, b) => {
      const aVal = a.currency === "tickets" ? a.priceTickets * 1_000 : a.priceGold;
      const bVal = b.currency === "tickets" ? b.priceTickets * 1_000 : b.priceGold;
      return aVal - bVal;
    });
  } else if (finalSort === "effort") {
    out = [...out].sort((a, b) => b.effort - a.effort);
  } else if (finalSort === "print") {
    out = [...out].sort((a, b) => a.card.printNumber - b.card.printNumber);
  }

  return { filtered: out, sortLabel: finalSort };
}

export function handleMarketCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = "",
  options: { page?: number } = {}
): DiscordCommandReply {
  const trimmed = rawQuery.trim();
  const qLower = trimmed.toLowerCase();
  const mineOnly = qLower === "mine" || qLower === "my" || qLower === "selling" || qLower.startsWith("mine ");
  const allListings = getActiveMarketListings(db, {
    sellerId: mineOnly ? userId : undefined,
    limit: 100,
  });
  const { filtered } = filterAndSortMarketListings(allListings, trimmed);

  const pageSize = 8;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(totalPages, Math.max(1, options.page ?? 1));
  const slice = filtered.slice((page - 1) * pageSize, page * pageSize);

  const lines =
    slice.length === 0
      ? [
          mineOnly
            ? "*No active listings. List a card with `klist <code> <price>g` or `klist <code> <price>t`.*"
            : "*No matching active listings.*",
        ]
      : slice.map((entry) => {
          const ch = getCharacterById(entry.card.characterId);
          const badges = formatMarketCosmeticBadges(entry);
          return `\`[${entry.cardCode}]\` **${ch.name}** · #${entry.card.printNumber} · ${formatStars(entry.card.stars)} · ${entry.effort} Effort${badges}\n↳ **${formatMarketPrice(entry)}** · Seller ${formatOwner(entry.sellerId)} (\`${entry.id}\`)`;
        });

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle(
      mineOnly
        ? `Your Card Market Listings (${filtered.length})`
        : `KAGERA Card Exchange (${filtered.length} Active)`
    )
    .setDescription(lines.join("\n\n"))
    .setFooter({
      text: `Page ${page}/${totalPages} · List: klist <code> 2500g or 15t · Fees: 5% Gold · 0% (1–19t) / 1t (20t+) · Filters: s:5 p<25 framed morphed tickets`,
    });

  const encodedQuery = encodeURIComponent(trimmed.slice(0, 32));
  const buttons: DiscordButtonSpec[] = [];
  if (totalPages > 1) {
    buttons.push(
      {
        customId: `${MARKET_PAGE_BUTTON_PREFIX}:${userId}:${Math.max(1, page - 1)}:${encodedQuery}`,
        label: "Prev",
        disabled: page <= 1,
        style: "secondary",
      },
      {
        customId: `${MARKET_PAGE_BUTTON_PREFIX}:${userId}:${Math.min(totalPages, page + 1)}:${encodedQuery}`,
        label: "Next",
        disabled: page >= totalPages,
        style: "secondary",
      }
    );
  }
  buttons.push(
    {
      customId: `${MARKET_PAGE_BUTTON_PREFIX}:${userId}:1:${encodeURIComponent(qLower === "gold" ? "" : "gold")}`,
      label: qLower === "gold" ? "All Listings" : "Gold Only",
      disabled: false,
      style: qLower === "gold" ? "primary" : "secondary",
    },
    {
      customId: `${MARKET_PAGE_BUTTON_PREFIX}:${userId}:1:${encodeURIComponent(qLower === "tickets" ? "" : "tickets")}`,
      label: qLower === "tickets" ? "All Listings" : "Tickets Only",
      disabled: false,
      style: qLower === "tickets" ? "primary" : "secondary",
    }
  );

  const buyable = slice.filter((entry) => entry.sellerId !== userId);
  const selectMenu: DiscordSelectMenuSpec | undefined =
    buyable.length > 0
      ? {
          customId: `${MARKET_PICK_SELECT_PREFIX}:${userId}:${page}`,
          placeholder: "Select a card on this page to inspect & buy...",
          options: buyable.slice(0, 8).map((entry) => {
            const ch = getCharacterById(entry.card.characterId);
            return {
              label: `${ch.name.slice(0, 42)} [${entry.cardCode}] — ${formatMarketPrice(entry)}`,
              value: entry.id,
              description: `#${entry.card.printNumber} · ${entry.card.stars}★ · ${entry.effort} Effort`,
            };
          }),
        }
      : undefined;

  return { embed, buttons, selectMenu };
}

export function handleMarketPageButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length < 4 || parts[0] !== MARKET_PAGE_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid market navigation button." };
  }
  const ownerId = parts[1];
  const page = Number.parseInt(parts[2], 10) || 1;
  const query = decodeURIComponent(parts.slice(3).join(":"));
  if (ownerId !== clickerUserId) {
    return { ok: false, ephemeralMessage: "Run `kmarket` to browse with your own controls." };
  }
  return { ok: true, reply: handleMarketCommand(db, ownerId, query, { page }) };
}

export function handleMarketPickSelect(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  selectedListingId: string
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length < 2 || parts[0] !== MARKET_PICK_SELECT_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid market selection." };
  }
  const ownerId = parts[1];
  if (ownerId !== clickerUserId) {
    return { ok: false, ephemeralMessage: "Run `kmarket` to purchase from your own menu." };
  }
  const listing = getActiveMarketListings(db, { limit: 100 }).find(
    (l) => l.id === selectedListingId
  );
  if (!listing) {
    return { ok: false, ephemeralMessage: "That listing was already sold or cancelled." };
  }
  if (listing.sellerId === clickerUserId) {
    return { ok: false, ephemeralMessage: "You cannot buy your own listing." };
  }
  const ch = getCharacterById(listing.card.characterId);
  const price = listing.currency === "tickets" ? listing.priceTickets : listing.priceGold;
  const { fee, sellerNet } = computeMarketSaleFee(listing.currency, price);
  const feeLine =
    fee > 0
      ? listing.currency === "tickets"
        ? `Market Fee: **${fee} Ticket burned** (seller nets ${sellerNet}t)`
        : `Market Fee: **5% (${fee.toLocaleString()}g burned)** (seller nets ${sellerNet.toLocaleString()}g)`
      : "Market Fee: **0% (exempt)**";

  return {
    ok: true,
    reply: {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle(`Confirm Market Purchase · ${ch.name}`)
        .setDescription(
          [
            `Card: **${ch.name}** \`[${listing.cardCode}]\` · #${listing.card.printNumber} · ${formatStars(listing.card.stars)}`,
            `Series: **${ch.series}** · Effort: **${listing.effort}**${formatMarketCosmeticBadges(listing)}`,
            `Seller: ${formatOwner(listing.sellerId)}`,
            `Price: **${formatMarketPrice(listing)}**`,
            feeLine,
          ].join("\n")
        ),
      buttons: [
        {
          customId: `${MARKET_BUY_BUTTON_PREFIX}:confirm:${clickerUserId}:${listing.id}`,
          label: `Confirm Buy (${formatMarketPrice(listing)})`,
          disabled: false,
          style: "success",
        },
        {
          customId: `${MARKET_PAGE_BUTTON_PREFIX}:${clickerUserId}:1:`,
          label: "Back to Market",
          disabled: false,
          style: "secondary",
        },
      ],
    },
  };
}

export function handleMarketBuyButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== MARKET_BUY_BUTTON_PREFIX || parts[1] !== "confirm") {
    return { ok: false, ephemeralMessage: "Invalid market purchase confirmation." };
  }
  const buyerId = parts[2];
  const listingId = parts[3];
  if (buyerId !== clickerUserId) {
    return { ok: false, ephemeralMessage: "Run `kmarket` to buy cards under your own account." };
  }
  const reply = handleMarketBuyCommand(db, clickerUserId, listingId, now);
  if (reply.ephemeral) {
    return {
      ok: false,
      ephemeralMessage: reply.embed.toJSON().description ?? "Cannot complete purchase.",
    };
  }
  return { ok: true, reply };
}

export function handleSellCommand(
  db: KageraDatabase,
  sellerId: string,
  rawCode: string,
  rawPrice: string | number,
  now: number = Date.now()
): DiscordCommandReply {
  const spec = parseMarketPriceSpec(rawPrice);
  if (!rawCode.trim() || !spec) {
    return errReply(
      "List Card Usage",
      "Use `klist <code> <price>g` (Gold) or `klist <code> <price>t` (Tickets).\nExamples: `klist abc 2500g` · `klist abc 15t`"
    );
  }
  try {
    const { listing } = listCardOnMarketTx(db, sellerId, rawCode, spec, now);
    const ch = getCharacterById(listing.card.characterId);
    const price = listing.currency === "tickets" ? listing.priceTickets : listing.priceGold;
    const { fee, sellerNet } = computeMarketSaleFee(listing.currency, price);
    const feeNote =
      fee > 0
        ? listing.currency === "tickets"
          ? `Whale Tax: **1 Ticket burned** · You net **${sellerNet.toLocaleString()}t** when sold.`
          : `Market Tax: **5% (${fee.toLocaleString()}g burned)** · You net **${sellerNet.toLocaleString()}g** when sold.`
        : `Market Tax: **0%** · You net **${sellerNet.toLocaleString()}t** when sold.`;

    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_GOLD)
        .setTitle("Card Listed on Exchange")
        .setDescription(
          [
            `**${ch.name}** \`[${listing.cardCode}]\` · #${listing.card.printNumber} · ${formatStars(listing.card.stars)} · **${listing.effort} Effort**`,
            `Price: **${formatMarketPrice(listing)}** (\`${listing.id}\`)`,
            feeNote,
          ].join("\n")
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
    return errReply("Buy Usage", "Use `kmbuy <card_code | listing_id>` or select directly inside `kmarket`.");
  }
  try {
    const { listing, state, feeBurned, sellerNet } = buyMarketListingTx(
      db,
      buyerId,
      listingIdOrCode,
      now
    );
    const ch = getCharacterById(listing.card.characterId);
    const balLine =
      listing.currency === "tickets"
        ? `Remaining Tickets: **${state.inventory.tickets.toLocaleString()}**`
        : `Remaining Gold: **${state.inventory.gold.toLocaleString()}**`;
    const feeLine =
      feeBurned > 0
        ? listing.currency === "tickets"
          ? `Fee Burned: **${feeBurned} Ticket** · Seller received **${sellerNet.toLocaleString()}t**`
          : `Fee Burned: **${feeBurned.toLocaleString()} Gold (5%)** · Seller received **${sellerNet.toLocaleString()}g**`
        : `Seller received **${sellerNet.toLocaleString()}t** (0% fee)`;

    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("Exchange Purchase Complete")
        .setDescription(
          [
            `${formatOwner(buyerId)} bought **${ch.name}** \`[${listing.cardCode}]\` from ${formatOwner(listing.sellerId)} for **${formatMarketPrice(listing)}**.`,
            feeLine,
            balLine,
          ].join("\n")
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
    return errReply("Cancel Usage", "Use `kmcancel <card_code | listing_id>`.");
  }
  try {
    const { cardCode, cancelledId } = cancelMarketListingTx(db, sellerId, listingIdOrCode, now);
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Listing Cancelled")
        .setDescription(
          `Cancelled Exchange listing \`${cancelledId}\`. Card \`[${cardCode}]\` has been returned to your vault.`
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Cannot Cancel Listing", err.message);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// 8. Collector Onboarding Checklist (kstart / /start) — Zero Ticket Inflation
// ---------------------------------------------------------------------------

export const STARTER_REWARD_GOLD = 250;
export const STARTER_REWARD_INK = 40;
export const STARTER_REWARD_TICKETS = 0; // Strict Ticket Law: Tickets ONLY from Global kcrown & kvote!
export const STARTER_REWARD_GLASS_STARS = 1;

function getStarterProgress(db: KageraDatabase, userId: string, now: number) {
  const state = getFullState(db, userId, now);
  const jb = getJobBoardSummary(db, userId, now);
  const row = db
    .prepare(
      `SELECT starter_claimed, grabs_count, works_count, forge_visited FROM users WHERE user_id = ?`
    )
    .get(userId) as
    | { starter_claimed?: number; grabs_count?: number; works_count?: number; forge_visited?: number }
    | undefined;
  const wishRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_wishlists WHERE user_id = ?`)
    .get(userId) as { cnt?: number } | undefined;

  const grabsCount = row?.grabs_count ?? 0;
  const worksCount = row?.works_count ?? 0;
  const hasCard = state.cards.length > 0 || grabsCount > 0;
  const hasWishlist = (wishRow?.cnt ?? 0) > 0;
  const hasWorked = (jb.assignedCount > 0 && worksCount > 0) || worksCount > 0;
  const hasCraftedOrInspected =
    (row?.forge_visited ?? 0) === 1 ||
    state.cards.some(
      (c) =>
        (c.cosmetics.frame && c.cosmetics.frame !== "common_silver") ||
        (c.cosmetics.morph && c.cosmetics.morph !== "default_silver")
    );
  const claimed = (row?.starter_claimed ?? 0) === 1;
  const completedCount =
    (hasCard ? 1 : 0) +
    (hasWishlist ? 1 : 0) +
    (hasWorked ? 1 : 0) +
    (hasCraftedOrInspected ? 1 : 0);
  return {
    hasCard,
    hasWishlist,
    hasWorked,
    hasCraftedOrInspected,
    claimed,
    completedCount,
    readyToClaim: completedCount === 4 && !claimed,
  };
}

export function handleStartCommand(
  db: KageraDatabase,
  userId: string,
  options: { now?: number; prefix?: string } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const prefix = options.prefix ?? "k";
  const prog = getStarterProgress(db, userId, now);

  const check = (done: boolean) => (done ? "`[✓]`" : "`[ ]`");
  const lines = [
    `${check(prog.hasCard)} **1. Drop & Claim a Card** — \`${prefix}d\` then click \`1\`, \`2\`, or \`3\``,
    `${check(prog.hasWishlist)} **2. Wishlist a Favorite Character** — \`${prefix}wa gojo\``,
    `${check(prog.hasWorked)} **3. Assign Job Board & Run a Shift** — \`${prefix}jb auto\` then \`${prefix}work\``,
    `${check(prog.hasCraftedOrInspected)} **4. Open Card Forge or Preview a Frame** — \`${prefix}forge\` or \`${prefix}frame\``,
    "",
    prog.claimed
      ? "Starter Craft Kit: **Claimed**"
      : `Reward: **+${STARTER_REWARD_GOLD} Gold** · **+${STARTER_REWARD_INK} Ink Essence** · **+${STARTER_REWARD_GLASS_STARS} Glass Star Entity**`,
  ];

  const embed = new EmbedBuilder()
    .setColor(prog.claimed ? EMBED_COLOR_SUCCESS : prog.readyToClaim ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY)
    .setTitle(`Collector Starter Guide (${prog.completedCount}/4)`)
    .setDescription(lines.join("\n"));

  const buttons: DiscordButtonSpec[] | undefined = prog.claimed
    ? undefined
    : [
        {
          customId: `${STARTER_CLAIM_BUTTON_PREFIX}:claim:${userId}`,
          label: prog.readyToClaim
            ? "Claim Starter Craft Kit"
            : `Complete All 4 Steps (${prog.completedCount}/4)`,
          disabled: !prog.readyToClaim,
          style: prog.readyToClaim ? "success" : "secondary",
        },
      ];

  return { embed, buttons };
}

export function handleStarterClaimButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== STARTER_CLAIM_BUTTON_PREFIX || parts[1] !== "claim") {
    return { ok: false, ephemeralMessage: "Invalid starter reward payload." };
  }
  const ownerId = parts[2];
  if (ownerId !== clickerUserId) {
    return { ok: false, ephemeralMessage: "Run `kstart` to claim your own Starter Craft Kit." };
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, ownerId, now);
    const prog = getStarterProgress(db, ownerId, now);
    if (prog.claimed) {
      throw new EconomyError(400, "You have already claimed your Starter Craft Kit.");
    }
    if (!prog.readyToClaim) {
      throw new EconomyError(400, `Complete all 4 collector steps first (${prog.completedCount}/4 done).`);
    }
    const upd = db
      .prepare(`UPDATE users SET starter_claimed = 1 WHERE user_id = ? AND starter_claimed = 0`)
      .run(ownerId);
    if (upd.changes !== 1) {
      throw new EconomyError(400, "You have already claimed your Starter Craft Kit.");
    }
    addItemQty(db, ownerId, "gold", STARTER_REWARD_GOLD);
    addItemQty(db, ownerId, "ink_essence", STARTER_REWARD_INK);
    addItemQty(db, ownerId, "glass_star_entity", STARTER_REWARD_GLASS_STARS);
  });

  try {
    tx();
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle("Starter Craft Kit Claimed")
          .setDescription(
            `${formatOwner(ownerId)} received **+${STARTER_REWARD_GOLD} Gold** · **+${STARTER_REWARD_INK} Ink Essence** · **+${STARTER_REWARD_GLASS_STARS} Glass Star Entity**.\nNext: craft your favorite card in \`kforge\` or browse \`kmarket\`.`
          ),
      },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

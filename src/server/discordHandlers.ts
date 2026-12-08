import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
} from "discord.js";
import { renderSingleCardPng, renderTripleDropSpreadPng } from "../render";
import { getCharacterById } from "../web/data/characters";
import { AURAS, FRAMES, getMorphById } from "../web/data/cosmetics";
import { isOgCode } from "../web/engine/codes";
import {
  type AggregatedBurnPayout,
  DAILY_COOLDOWN_MS,
  DAILY_REWARD,
  DROP_COOLDOWN_MS,
  type DustSlug,
  type ItemSlug,
} from "../web/engine/economy";
import {
  type ActiveDropSlot,
  type OwnedCard,
  type StarTier,
  getPrintTier,
} from "../web/engine/gacha";
import { ART_FINISHES } from "../web/engine/painterlyPost";
import type { KageraDatabase } from "./db";
import {
  DEFAULT_PLAYER_ID,
  EconomyError,
  burnCardsTx,
  claimDailyReward,
  claimDiscordDropSlotTx,
  getCardByCode,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
  getFullState,
  performThreeCardDropTx,
} from "./economyService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";

export const CLAIM_BUTTON_PREFIX = "kagera_claim";

const EMBED_COLOR_PRIMARY = 0xe04f5f;
const EMBED_COLOR_GOLD = 0xf5c84c;
const EMBED_COLOR_SUCCESS = 0x4cc99b;
const EMBED_COLOR_ERROR = 0xd9485b;

export interface DiscordButtonSpec {
  customId: string;
  label: string;
  disabled: boolean;
  style: "primary" | "secondary" | "success";
}

export interface DiscordCommandReply {
  content?: string;
  embed: EmbedBuilder;
  attachment?: {
    buffer: Buffer;
    filename: string;
  };
  buttons?: DiscordButtonSpec[];
  ephemeral?: boolean;
}

export interface DiscordClaimButtonResult {
  ok: boolean;
  ephemeralMessage?: string;
  publicAnnouncement?: string;
  embed?: EmbedBuilder;
  updatedButtons?: DiscordButtonSpec[];
  claimedCard?: OwnedCard;
}

export type CollectionSortMode = "print" | "stars" | "recent";

export const SLASH_COMMANDS = [
  new SlashCommandBuilder()
    .setName("drop")
    .setDescription("Drop 3 full-art KAGERA cards with interactive claim buttons")
    .addBooleanOption((opt) =>
      opt
        .setName("use_drop_pass")
        .setDescription("Consume 1 Drop Pass to bypass the active drop cooldown")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("view")
    .setDescription("Inspect any KAGERA card by its unique short code")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code (e.g. k7m)")
        .setRequired(true)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("collection")
    .setDescription("Browse your owned KAGERA cards")
    .addStringOption((opt) =>
      opt
        .setName("sort")
        .setDescription("How to sort your cards")
        .setRequired(false)
        .addChoices(
          { name: "Lowest Print (#1 first)", value: "print" },
          { name: "Highest Stars (5★ first)", value: "stars" },
          { name: "Most Recent", value: "recent" }
        )
    ),
  new SlashCommandBuilder()
    .setName("burn")
    .setDescription("Permanently burn an unequipped card you own for Star Dust, Gold & Ink")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code to burn (e.g. k7m)")
        .setRequired(true)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("inventory")
    .setDescription("View your Gold, Tickets, Gems, Star Dust, consumables & owned cosmetics"),
  new SlashCommandBuilder()
    .setName("daily")
    .setDescription("Claim your 24-hour Gold, Drop Tickets & Ink Essence stipend"),
].map((cmd) => cmd.toJSON());

export function formatStars(stars: StarTier): string {
  return "★".repeat(stars) + "☆".repeat(5 - stars);
}

export function formatPrintTierTag(printNumber: number): string {
  const tier = getPrintTier(printNumber);
  if (tier === "gold") return `#${printNumber} (Gold Low-Print)`;
  if (tier === "silver") return `#${printNumber} (Silver Chrome)`;
  return `#${printNumber}`;
}

export function formatDurationMs(ms: number): string {
  const safe = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function formatOwnerDisplay(ownerId: string): string {
  if (ownerId === DEFAULT_PLAYER_ID) {
    return "Web Studio Vault";
  }
  if (/^\d{15,22}$/.test(ownerId)) {
    return `<@${ownerId}>`;
  }
  return `Collector \`${ownerId.slice(0, 24)}\``;
}

export function buildClaimCustomId(
  dropOwnerId: string,
  slotIndex: number,
  cardCode: string
): string {
  return `${CLAIM_BUTTON_PREFIX}:${dropOwnerId}:${slotIndex}:${cardCode}`;
}

export function parseClaimCustomId(
  customId: string
): { dropOwnerId: string; slotIndex: number; cardCode: string } | null {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== CLAIM_BUTTON_PREFIX) return null;
  const [, dropOwnerId, slotRaw, cardCode] = parts;
  if (!dropOwnerId || dropOwnerId.length > 64) return null;
  if (!/^[0-2]$/.test(slotRaw)) return null;
  if (!cardCode || !/^[a-z0-9]{2,16}$/i.test(cardCode)) return null;
  return {
    dropOwnerId,
    slotIndex: Number(slotRaw),
    cardCode,
  };
}

export function buildClaimButtonSpecs(
  dropOwnerId: string,
  slots: readonly ActiveDropSlot[]
): DiscordButtonSpec[] {
  return slots.map((slot) => ({
    customId: buildClaimCustomId(dropOwnerId, slot.slotIndex, slot.card.code),
    label: slot.claimed ? `Claimed #${slot.slotIndex + 1}` : `Claim #${slot.slotIndex + 1}`,
    disabled: slot.claimed,
    style: slot.claimed ? "secondary" : "primary",
  }));
}

export function buildDiscordActionRow(
  buttons: readonly DiscordButtonSpec[]
): ActionRowBuilder<ButtonBuilder> {
  const row = new ActionRowBuilder<ButtonBuilder>();
  for (const spec of buttons) {
    const style =
      spec.style === "success"
        ? ButtonStyle.Success
        : spec.style === "secondary"
          ? ButtonStyle.Secondary
          : ButtonStyle.Primary;
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(spec.customId)
        .setLabel(spec.label)
        .setStyle(style)
        .setDisabled(spec.disabled)
    );
  }
  return row;
}

export function toDiscordAttachment(attachment: {
  buffer: Buffer;
  filename: string;
}): AttachmentBuilder {
  return new AttachmentBuilder(attachment.buffer, { name: attachment.filename });
}

function errorReply(title: string, description: string): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_ERROR)
      .setTitle(title)
      .setDescription(description),
  };
}

function formatDustPayout(payout: AggregatedBurnPayout): string {
  const entries = (Object.entries(payout.dust) as [DustSlug, number][]).filter(
    ([, qty]) => qty > 0
  );
  if (entries.length === 0) return "None";
  return entries
    .map(([slug, qty]) => {
      const starNum = slug.replace("dust_", "");
      return `**+${qty}×** ${starNum}★ Star Dust`;
    })
    .join(" · ");
}

export async function handleDropCommand(
  db: KageraDatabase,
  userId: string,
  options: {
    useDropPass?: boolean;
    now?: number;
    randomFn?: () => number;
    allowRemoteAutoFetch?: boolean;
  } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const useDropPass = Boolean(options.useDropPass);

  let slots: ActiveDropSlot[];
  let dropState: ReturnType<typeof performThreeCardDropTx>["state"];
  try {
    const result = performThreeCardDropTx(db, userId, {
      useDropPass,
      now,
      randomFn: options.randomFn,
    });
    slots = result.drop;
    dropState = result.state;
  } catch (err) {
    if (err instanceof EconomyError) {
      const state = getFullState(db, userId, now);
      const remainingMs =
        state.lastDropAt !== null
          ? Math.max(0, state.lastDropAt + DROP_COOLDOWN_MS - now)
          : 0;
      const hint =
        remainingMs > 0 && state.inventory.drop_pass > 0
          ? `\nYou own **${state.inventory.drop_pass}** Drop Pass(es) — run \`/drop use_drop_pass:true\` to bypass the **${formatDurationMs(remainingMs)}** cooldown.`
          : remainingMs > 0
            ? `\nNext free drop ready in **${formatDurationMs(remainingMs)}**.`
            : "";
      return errorReply("Drop Unavailable", `${err.message}${hint}`);
    }
    throw err;
  }

  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);

  const renderInputs = await Promise.all(
    slots.map(async (slot) => {
      const resolved = await resolveAndLoadServerCardArtwork(
        db,
        slot.card.characterId,
        rosterArtUrls,
        rosterArtCrops,
        slot.card.customPortraitUrl,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      const wishlistCount = getCharacterWishlistCountFromDb(db, slot.card.characterId);
      const isWishlisted = dropState.wishlistedCharacterIds.includes(slot.card.characterId);
      return {
        card: slot.card,
        wishlistCount,
        isWishlisted,
        artwork: resolved.artwork,
        crop: resolved.crop,
        timeSec: 0.75 + slot.slotIndex * 0.45,
      };
    })
  );

  const pngBuffer = await renderTripleDropSpreadPng(renderInputs);
  const filename = `kagera-drop-${slots.map((s) => s.card.code).join("-")}.png`;

  const lines = slots.map((slot) => {
    const ch = getCharacterById(slot.card.characterId);
    const ogTag = isOgCode(slot.card.code) ? " `OG`" : "";
    const mintTag = slot.card.isNaturalMint ? " · Natural Mint" : "";
    return `**#${slot.slotIndex + 1}** — **${ch.name}** (${ch.series})\n\`[${slot.card.code}]\`${ogTag} · **${formatPrintTierTag(slot.card.printNumber)}** · ${formatStars(slot.card.stars)}${mintTag}`;
  });

  const hasLowPrintOrMint = slots.some(
    (s) => s.card.printNumber <= 9 || s.card.stars === 5
  );
  const charmActive =
    dropState.wishlistCharmUntil !== null && dropState.wishlistCharmUntil > now;

  const embed = new EmbedBuilder()
    .setColor(hasLowPrintOrMint ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY)
    .setTitle("KAGERA · 3-Card Drop")
    .setDescription(
      `${formatOwnerDisplay(userId)} dropped 3 cards!${useDropPass ? " *(Drop Pass used)*" : ""}${charmActive ? " *(Wishlist Charm 3× active)*" : ""}\n\n${lines.join("\n\n")}`
    )
    .setImage(`attachment://${filename}`)
    .setFooter({ text: "Click Claim #1, #2, or #3 below to claim a card into your vault." });

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
    buttons: buildClaimButtonSpecs(userId, slots),
  };
}

export function handleClaimButton(
  db: KageraDatabase,
  claimerUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordClaimButtonResult {
  const parsed = parseClaimCustomId(customId);
  if (!parsed) {
    return {
      ok: false,
      ephemeralMessage: "Invalid claim button payload.",
    };
  }

  try {
    const result = claimDiscordDropSlotTx(
      db,
      parsed.dropOwnerId,
      claimerUserId,
      parsed.slotIndex,
      parsed.cardCode,
      now
    );

    const ch = getCharacterById(result.claimedCard.characterId);
    const ogTag = isOgCode(result.claimedCard.code) ? " `OG`" : "";
    const mintTag = result.claimedCard.isNaturalMint ? " · **Natural Mint**" : "";

    const announcement = `${formatOwnerDisplay(claimerUserId)} claimed **${ch.name}** \`[${result.claimedCard.code}]\`${ogTag} · **#${result.claimedCard.printNumber}** · ${formatStars(result.claimedCard.stars)}${mintTag}!`;

    const embed = new EmbedBuilder()
      .setColor(
        result.claimedCard.printNumber <= 9 || result.claimedCard.stars === 5
          ? EMBED_COLOR_GOLD
          : EMBED_COLOR_SUCCESS
      )
      .setTitle("Card Claimed")
      .setDescription(announcement)
      .setFooter({ text: `Run /view ${result.claimedCard.code} to inspect the full 600×840 card.` });

    return {
      ok: true,
      publicAnnouncement: announcement,
      embed,
      updatedButtons: buildClaimButtonSpecs(parsed.dropOwnerId, result.slots),
      claimedCard: result.claimedCard,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return {
        ok: false,
        ephemeralMessage: err.message,
      };
    }
    throw err;
  }
}

export async function handleViewCommand(
  db: KageraDatabase,
  viewerUserId: string,
  rawCode: string,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const cleaned = rawCode.trim();
  if (!cleaned) {
    return errorReply("Missing Code", "Provide a card code to view (for example `/view k7m`).");
  }

  const lookup = getCardByCode(db, cleaned);
  if (!lookup) {
    return errorReply(
      "Card Not Found",
      `No card with code \`[${cleaned}]\` exists in the KAGERA vault.`
    );
  }

  const { card, ownerId, wishlistCount, isOwnerWishlisted } = lookup;
  const character = getCharacterById(card.characterId);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, ownerId);

  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    card.characterId,
    rosterArtUrls,
    rosterArtCrops,
    card.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const pngBuffer = await renderSingleCardPng({
    card,
    wishlistCount,
    isWishlisted: isOwnerWishlisted,
    artwork: resolved.artwork,
    crop: resolved.crop,
    timeSec: 1.1,
  });

  const filename = `kagera-card-${card.code}.png`;
  const frameDef = FRAMES.find((f) => f.id === card.cosmetics.frame) ?? FRAMES[0];
  const morphDef = getMorphById(card.cosmetics.morph);
  const auraDef = AURAS.find((a) => a.id === card.cosmetics.aura) ?? AURAS[0];
  const finishDef =
    ART_FINISHES.find((f) => f.id === card.cosmetics.artFinish) ?? ART_FINISHES[0];

  const conditionText =
    card.stars === 5
      ? card.isNaturalMint
        ? "★★★★★ · Natural Mint (Original 5★ Pull)"
        : "★★★★★ · Polished Mint (Upgraded)"
      : `${formatStars(card.stars)} (${card.stars}★ Condition)`;

  const codeDisplay = isOgCode(card.code)
    ? `\`[${card.code}]\` · OG 3-Char`
    : `\`[${card.code}]\``;

  const embed = new EmbedBuilder()
    .setColor(
      card.printNumber <= 9 || card.stars === 5 ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY
    )
    .setTitle(`${character.name} · ${character.series}`)
    .setDescription(
      `Owner: ${formatOwnerDisplay(ownerId)}${ownerId === viewerUserId ? " *(You)*" : ""}`
    )
    .addFields(
      { name: "Card Code", value: codeDisplay, inline: true },
      { name: "Print Number", value: formatPrintTierTag(card.printNumber), inline: true },
      { name: "Wishlists", value: `♥ ${wishlistCount.toLocaleString()}`, inline: true },
      { name: "Quality", value: conditionText, inline: false },
      {
        name: "Cosmetics",
        value: `Frame: **${card.frameInstanceId ? frameDef.name : "Default Silver"}** · Morph: **${morphDef.name}** · Aura: **${card.auraInstanceId ? auraDef.name : "None"}** · Finish: **${finishDef.name}**`,
        inline: false,
      }
    )
    .setImage(`attachment://${filename}`);

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
  };
}

export function handleCollectionCommand(
  db: KageraDatabase,
  userId: string,
  options: { sort?: CollectionSortMode; now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const sort: CollectionSortMode = options.sort ?? "print";
  const state = getFullState(db, userId, now);

  if (state.cards.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("KAGERA Collection · 0 Cards")
        .setDescription(
          `${formatOwnerDisplay(userId)}, your vault is currently empty.\nRun \`/drop\` to pull 3 full-art cards or \`/daily\` to claim your daily Gold & Drop Tickets.`
        ),
    };
  }

  const sorted = [...state.cards].sort((a, b) => {
    if (sort === "print") {
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      if (b.stars !== a.stars) return b.stars - a.stars;
      return b.droppedAt - a.droppedAt;
    }
    if (sort === "stars") {
      if (b.stars !== a.stars) return b.stars - a.stars;
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      return b.droppedAt - a.droppedAt;
    }
    return b.droppedAt - a.droppedAt;
  });

  const displaySlice = sorted.slice(0, 15);
  const lines = displaySlice.map((card, idx) => {
    const ch = getCharacterById(card.characterId);
    const ogTag = isOgCode(card.code) ? " `OG`" : "";
    const mintTag = card.isNaturalMint ? " ✦" : "";
    const printBadge = card.printNumber <= 9 ? `**#${card.printNumber}**` : `#${card.printNumber}`;
    const cosmeticsCount =
      (card.frameInstanceId ? 1 : 0) +
      (card.auraInstanceId ? 1 : 0) +
      (card.cosmetics.morph !== "default_silver" ? 1 : 0);
    const cosmeticTag = cosmeticsCount > 0 ? ` · ✧${cosmeticsCount}` : "";
    return `\`${String(idx + 1).padStart(2, " ")}.\` \`[${card.code}]\`${ogTag} · ${printBadge} · ${formatStars(card.stars)}${mintTag} — **${ch.name}** *(${ch.series})*${cosmeticTag}`;
  });

  const sortLabel =
    sort === "print" ? "Lowest Print" : sort === "stars" ? "Highest Stars" : "Most Recent";
  const footerNote =
    state.cards.length > displaySlice.length
      ? `Showing top ${displaySlice.length} of ${state.cards.length} cards (${sortLabel}) · Use /view <code> to inspect any card`
      : `${state.cards.length} card${state.cards.length === 1 ? "" : "s"} (${sortLabel}) · ✦ = Natural Mint · Use /view <code>`;

  return {
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle(`KAGERA Collection · ${state.cards.length} Card${state.cards.length === 1 ? "" : "s"}`)
      .setDescription(lines.join("\n"))
      .setFooter({ text: footerNote }),
  };
}

export function handleBurnCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  now: number = Date.now()
): DiscordCommandReply {
  const cleaned = rawCode.trim();
  if (!cleaned) {
    return errorReply("Missing Code", "Specify the card code you want to burn (e.g. `/burn k7m`).");
  }

  // Look up card name before permanent deletion for clear confirmation feedback
  const existing = getCardByCode(db, cleaned);
  const charName = existing ? getCharacterById(existing.card.characterId).name : null;
  const printNumber = existing ? existing.card.printNumber : null;
  const stars = existing ? existing.card.stars : null;

  try {
    const { state, burnedCodes, payout } = burnCardsTx(db, userId, [cleaned], now);
    const burnedCode = burnedCodes[0] ?? cleaned;

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_SUCCESS)
      .setTitle("Card Burned")
      .setDescription(
        `Permanently burned **${charName ?? "Card"}** \`[${burnedCode}]\`${printNumber ? ` · #${printNumber}` : ""}${stars ? ` · ${formatStars(stars)}` : ""}.`
      )
      .addFields(
        { name: "Gold Earned", value: `+${payout.gold.toLocaleString()} Gold`, inline: true },
        { name: "Ink Essence", value: `+${payout.inkEssence.toLocaleString()} Ink`, inline: true },
        { name: "Star Dust", value: formatDustPayout(payout), inline: false },
        {
          name: "Updated Vault Balance",
          value: `Gold: **${state.inventory.gold.toLocaleString()}** · Ink: **${state.inventory.ink_essence.toLocaleString()}** · Cards Left: **${state.cards.length}**`,
          inline: false,
        }
      );

    return { embed };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply("Cannot Burn Card", err.message);
    }
    throw err;
  }
}

export function handleInventoryCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DiscordCommandReply {
  const state = getFullState(db, userId, now);
  const inv = state.inventory;

  const dustLines = ([1, 2, 3, 4, 5] as const).map((tier) => {
    const slug = `dust_${tier}` as ItemSlug;
    return `${tier}★ Dust: **${inv[slug].toLocaleString()}**`;
  });

  const charmRemainingMs =
    state.wishlistCharmUntil !== null && state.wishlistCharmUntil > now
      ? state.wishlistCharmUntil - now
      : 0;

  const boosterLines = [
    `Drop Passes: **${inv.drop_pass.toLocaleString()}**`,
    `Wishlist Charms: **${inv.wishlist_charm.toLocaleString()}**${charmRemainingMs > 0 ? ` *(Active: ${formatDurationMs(charmRemainingMs)} left)*` : ""}`,
  ];

  const consumableLines = [
    `Standard Morph Vials: **${inv.morph_vial_standard.toLocaleString()}**`,
    `Mystic Morph Vials: **${inv.morph_vial_mystic.toLocaleString()}**`,
    `Aura Scrolls: **${inv.aura_scroll.toLocaleString()}**`,
    `Swap Orbs: **${inv.swap_orb.toLocaleString()}**`,
  ];

  const physicalCosmetics =
    state.cosmeticInstances.length === 0
      ? "None owned yet."
      : state.cosmeticInstances
          .slice(0, 12)
          .map((inst) => {
            const frameName =
              FRAMES.find((f) => f.id === inst.presetId)?.name ?? inst.presetId;
            const auraName =
              AURAS.find((a) => a.id === inst.presetId)?.name ?? inst.presetId;
            const label =
              inst.type === "frame"
                ? `Frame · **${frameName}**`
                : `Aura · **${auraName}**`;
            const status = inst.equippedCardCode
              ? `Equipped on \`[${inst.equippedCardCode}]\``
              : "Unequipped";
            return `• ${label} — ${status}`;
          })
          .join("\n") +
        (state.cosmeticInstances.length > 12
          ? `\n*…and ${state.cosmeticInstances.length - 12} more*`
          : "");

  const dailyReady =
    state.lastDailyAt === null || now - state.lastDailyAt >= DAILY_COOLDOWN_MS;
  const dailyCountdown =
    state.lastDailyAt !== null
      ? Math.max(0, state.lastDailyAt + DAILY_COOLDOWN_MS - now)
      : 0;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle("KAGERA Inventory")
    .setDescription(
      `Collector: ${formatOwnerDisplay(userId)} · Owned Cards: **${state.cards.length}**`
    )
    .addFields(
      {
        name: "Currencies",
        value: `Gold: **${inv.gold.toLocaleString()}** · Tickets: **${inv.tickets.toLocaleString()}** · Gems: **${inv.gems.toLocaleString()}**`,
        inline: false,
      },
      {
        name: "Upgrade Materials",
        value: `${dustLines.join(" · ")}\nInk Essence: **${inv.ink_essence.toLocaleString()}**`,
        inline: false,
      },
      {
        name: "Cosmetic Consumables",
        value: consumableLines.join("\n"),
        inline: true,
      },
      {
        name: "Boosters",
        value: boosterLines.join("\n"),
        inline: true,
      },
      {
        name: `Owned Physical Cosmetics (${state.cosmeticInstances.length})`,
        value: physicalCosmetics,
        inline: false,
      }
    )
    .setFooter({
      text: dailyReady
        ? "Daily stipend ready! Run /daily to claim."
        : `Next /daily available in ${formatDurationMs(dailyCountdown)}`,
    });

  return { embed };
}

export function handleDailyCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DiscordCommandReply {
  try {
    const { state } = claimDailyReward(db, userId, now);
    const goldReward = DAILY_REWARD.gold ?? 0;
    const ticketReward = DAILY_REWARD.tickets ?? 0;
    const inkReward = DAILY_REWARD.ink_essence ?? 0;
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_GOLD)
      .setTitle("Daily Stipend Claimed")
      .setDescription(
        `${formatOwnerDisplay(userId)} claimed their 24-hour collector stipend!`
      )
      .addFields(
        { name: "Gold", value: `+${goldReward.toLocaleString()}`, inline: true },
        { name: "Drop Tickets", value: `+${ticketReward}`, inline: true },
        { name: "Ink Essence", value: `+${inkReward}`, inline: true },
        {
          name: "Current Balances",
          value: `Gold: **${state.inventory.gold.toLocaleString()}** · Tickets: **${state.inventory.tickets.toLocaleString()}** · Ink: **${state.inventory.ink_essence.toLocaleString()}**`,
          inline: false,
        }
      )
      .setFooter({ text: "Next daily stipend unlocks in 24h 0m 0s." });

    return { embed };
  } catch (err) {
    if (err instanceof EconomyError) {
      const state = getFullState(db, userId, now);
      const remainingMs =
        state.lastDailyAt !== null
          ? Math.max(0, state.lastDailyAt + DAILY_COOLDOWN_MS - now)
          : 0;
      return errorReply(
        "Daily On Cooldown",
        `You have already claimed your daily stipend. Next claim available in **${formatDurationMs(remainingMs)}**.`
      );
    }
    throw err;
  }
}

export const PREFIX_COMMAND_TOKEN = "k!";

export type ParsedPrefixCommand =
  | { command: "drop"; useDropPass: boolean }
  | { command: "collection"; sort: CollectionSortMode }
  | { command: "view"; code: string }
  | { command: "burn"; code: string }
  | { command: "inventory" }
  | { command: "daily" };

export function parsePrefixCommand(rawContent: string): ParsedPrefixCommand | null {
  if (typeof rawContent !== "string") return null;
  const trimmed = rawContent.trim();
  if (trimmed.length < 3 || trimmed.length > 256) return null;

  const match = /^k!([a-z]+)(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (!match) return null;

  const alias = match[1].toLowerCase();
  const rest = (match[2] ?? "").trim();
  const firstArg = rest.split(/\s+/)[0] ?? "";

  switch (alias) {
    case "d":
    case "drop": {
      const argLower = firstArg.toLowerCase();
      const useDropPass =
        argLower === "pass" || argLower === "drop_pass" || argLower === "droppass";
      return { command: "drop", useDropPass };
    }
    case "c":
    case "collection": {
      const argLower = firstArg.toLowerCase();
      const sort: CollectionSortMode =
        argLower === "stars" || argLower === "recent" || argLower === "print"
          ? argLower
          : "print";
      return { command: "collection", sort };
    }
    case "v":
    case "view":
      return { command: "view", code: firstArg.slice(0, 16) };
    case "b":
    case "burn":
      return { command: "burn", code: firstArg.slice(0, 16) };
    case "i":
    case "inventory":
      return { command: "inventory" };
    case "daily":
      return { command: "daily" };
    default:
      return null;
  }
}

export async function handlePrefixMessage(
  db: KageraDatabase,
  userId: string,
  rawContent: string,
  options: {
    now?: number;
    randomFn?: () => number;
    allowRemoteAutoFetch?: boolean;
  } = {}
): Promise<DiscordCommandReply | null> {
  const parsed = parsePrefixCommand(rawContent);
  if (!parsed) return null;

  switch (parsed.command) {
    case "drop":
      return handleDropCommand(db, userId, {
        useDropPass: parsed.useDropPass,
        now: options.now,
        randomFn: options.randomFn,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "collection":
      return handleCollectionCommand(db, userId, {
        sort: parsed.sort,
        now: options.now,
      });
    case "view":
      return handleViewCommand(db, userId, parsed.code, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "burn":
      return handleBurnCommand(db, userId, parsed.code, options.now);
    case "inventory":
      return handleInventoryCommand(db, userId, options.now);
    case "daily":
      return handleDailyCommand(db, userId, options.now);
  }
}


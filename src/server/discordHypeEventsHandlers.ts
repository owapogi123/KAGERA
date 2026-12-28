import { EmbedBuilder } from "discord.js";
import { renderSingleCardPng } from "../render";
import { DEFAULT_COSMETICS, type OwnedCard } from "../web/engine/gacha";
import { DEFAULT_ART_FINISH } from "../web/engine/painterlyPost";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
} from "./discordHandlers";
import {
  EconomyError,
  getCardByCode,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
  getLatestCardForUser,
} from "./economyService";
import { renderCursedCrownCardPng } from "./hypeEventsRenderer";
import {
  AWAKENING_TIERS,
  AWAKEN_MIN_BOND_LEVEL,
  AWAKEN_MIN_DUEL_KOS,
  AWAKEN_MIN_STARS,
  type ActiveSurgeEventRecord,
  CROWN_CHAMPION_TITLE,
  CROWN_DEFENSE_BOUNTY_GOLD,
  CROWN_FIVE_STAR_LUCK_MULT,
  CROWN_GOLD_BONUS_PCT,
  CROWN_JACKPOT_GLASS_STARS,
  CROWN_JACKPOT_GOLD,
  CROWN_JACKPOT_TICKETS,
  type ResolvedSurgeResult,
  SURGE_DROP_THRESHOLD,
  type SettledCrownReport,
  awakenCardTx,
  claimOrStealCursedCrownTx,
  getActiveSurgeForGuild,
  getAwakeningTierSpec,
  getGuildCursedCrown,
  getGuildSurgeProgress,
  inspectCardAwakening,
  snatchSurgeCardTx,
  spawnSurgeEventTx,
} from "./hypeEventsService";
import { draftDuelSquad } from "./gameplayService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";

export const CROWN_BUTTON_PREFIX = "kgr_crown";
export const SURGE_SNATCH_BUTTON_PREFIX = "kgr_surge";
export const AWAKEN_BUTTON_PREFIX = "kgr_awaken";

const COLOR_CROWN = 0xb91c3c;
const COLOR_GOLD = 0xe6c267;
const COLOR_SURGE = 0xf59e0b;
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

function buildProgressBar(current: number, max: number, width: number = 14): string {
  const ratio = Math.max(0, Math.min(1, max > 0 ? current / max : 0));
  const filled = Math.round(ratio * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

// ===========================================================================
// 1. THE CURSED CROWN (kcrown / /crown)
// ===========================================================================

export interface CrownHandlerOptions {
  guildId: string | null;
  guildName?: string;
  channelId?: string | null;
  now?: number;
  allowRemoteAutoFetch?: boolean;
  resolveUserProfile?: (
    userId: string
  ) => Promise<{ displayName: string; avatarUrl: string | null } | null>;
}

async function loadHolderAceCardForCrown(
  db: KageraDatabase,
  holderId: string,
  now: number,
  allowRemoteAutoFetch?: boolean
) {
  let topCard: OwnedCard | undefined;
  try {
    const squad = draftDuelSquad(db, holderId, "1v1", now);
    topCard = squad[0];
  } catch {
    return null;
  }
  if (!topCard) return null;
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, holderId);
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    topCard.characterId,
    rosterArtUrls,
    rosterArtCrops,
    topCard.customPortraitUrl,
    { allowRemoteAutoFetch }
  );
  const wishlistCount = getCharacterWishlistCountFromDb(db, topCard.characterId);
  const ownerWish = db
    .prepare(`SELECT 1 FROM user_wishlists WHERE user_id = ? AND character_id = ?`)
    .get(holderId, topCard.characterId);

  return {
    card: topCard,
    wishlistCount,
    isWishlisted: Boolean(ownerWish),
    artwork: resolved.artwork,
    crop: resolved.crop,
  };
}

async function buildCrownViewReply(
  db: KageraDatabase,
  options: CrownHandlerOptions & { headlineBanner?: string | null }
): Promise<DiscordCommandReply> {
  if (!options.guildId) {
    return errReply(
      "Server-Only Artifact",
      "The **Cursed Crown** can only be contested inside a Discord server!"
    );
  }

  const now = options.now ?? Date.now();
  const crown = getGuildCursedCrown(db, options.guildId, now);
  const isHeld = Boolean(crown.holderId && crown.endsAt > now);

  let holderDisplayName: string | null = null;
  let holderAvatarUrl: string | null = null;
  let lastWinnerDisplayName: string | null = null;

  if (crown.holderId && options.resolveUserProfile) {
    const profile = await options.resolveUserProfile(crown.holderId).catch(() => null);
    if (profile) {
      holderDisplayName = profile.displayName;
      holderAvatarUrl = profile.avatarUrl;
    }
  }
  if (crown.holderId && !holderDisplayName) {
    holderDisplayName = /^\d{15,22}$/.test(crown.holderId)
      ? `Collector #${crown.holderId.slice(-4)}`
      : crown.holderId;
  }

  if (crown.lastWinnerId && options.resolveUserProfile) {
    const profile = await options.resolveUserProfile(crown.lastWinnerId).catch(() => null);
    if (profile) lastWinnerDisplayName = profile.displayName;
  }
  if (crown.lastWinnerId && !lastWinnerDisplayName) {
    lastWinnerDisplayName = /^\d{15,22}$/.test(crown.lastWinnerId)
      ? `Collector #${crown.lastWinnerId.slice(-4)}`
      : crown.lastWinnerId;
  }

  const holderAceCard =
    isHeld && crown.holderId
      ? await loadHolderAceCardForCrown(db, crown.holderId, now, options.allowRemoteAutoFetch)
      : null;

  const pngBuffer = await renderCursedCrownCardPng({
    crown,
    guildName: options.guildName ?? "KAGERA SERVER",
    holderDisplayName,
    holderAvatarUrl,
    lastWinnerDisplayName,
    holderAceCard,
    now,
  });

  const filename = `kagera-cursed-crown-r${crown.reignNumber}.png`;
  const endsUnix = Math.floor(crown.endsAt / 1000);

  const lines: string[] = [];
  if (options.headlineBanner) {
    lines.push(options.headlineBanner);
  }
  if (isHeld && crown.holderId) {
    lines.push(`Sovereign: ${formatMention(crown.holderId)} · Ends <t:${endsUnix}:R>`);
  } else {
    lines.push(`Throne vacant · Reign #${crown.reignNumber}`);
  }

  const embed = new EmbedBuilder()
    .setColor(isHeld ? COLOR_CROWN : COLOR_GOLD)
    .setDescription(lines.join("\n"))
    .setImage(`attachment://${filename}`);

  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${CROWN_BUTTON_PREFIX}:steal:${options.guildId}`,
      label: isHeld ? "Steal Crown" : "Claim Throne",
      disabled: false,
      style: isHeld ? "danger" : "success",
    },
    {
      customId: `${CROWN_BUTTON_PREFIX}:refresh:${options.guildId}`,
      label: "Refresh",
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

export async function handleCrownCommand(
  db: KageraDatabase,
  _userId: string,
  options: CrownHandlerOptions
): Promise<DiscordCommandReply> {
  return buildCrownViewReply(db, options);
}

export async function handleCrownActionButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: CrownHandlerOptions & { randomFn?: () => number }
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length < 3 || parts[0] !== CROWN_BUTTON_PREFIX) {
    return {
      ok: false,
      ephemeralMessage: "Invalid Cursed Crown action button.",
    };
  }
  const [, action, guildId] = parts;
  const effectiveGuildId = options.guildId ?? guildId;

  if (action === "refresh") {
    const view = await buildCrownViewReply(db, { ...options, guildId: effectiveGuildId });
    return {
      ok: true,
      reply: view,
    };
  }

  if (action !== "steal") {
    return { ok: false, ephemeralMessage: "Unknown Cursed Crown action." };
  }

  try {
    const outcome = claimOrStealCursedCrownTx(db, {
      guildId: effectiveGuildId,
      challengerId: clickingUserId,
      channelId: options.channelId ?? null,
      now: options.now,
      randomFn: options.randomFn,
    });

    let headline = "";
    let publicAnnouncement = "";

    if (outcome.kind === "claimed_empty") {
      headline = `${formatMention(clickingUserId)} claimed the Throne.`;
      publicAnnouncement = `**Cursed Crown** — ${formatMention(clickingUserId)} claimed the Throne (Reign #${outcome.crown.reignNumber}).`;
    } else if (outcome.kind === "stolen") {
      const overtimeNote = outcome.overtimeExtended ? " (+30m overtime)" : "";
      headline = `${formatMention(clickingUserId)} stole the Crown from ${formatMention(outcome.previousHolderId!)}${overtimeNote}.`;
      publicAnnouncement = `**Throne Stolen** — ${formatMention(clickingUserId)} took the Crown from ${formatMention(outcome.previousHolderId!)}${overtimeNote}.`;
    } else {
      const bounty = outcome.defenseBountyGold ?? CROWN_DEFENSE_BOUNTY_GOLD;
      headline = `${formatMention(outcome.previousHolderId!)} held off ${formatMention(clickingUserId)} (+${bounty}g).`;
      publicAnnouncement = `**Throne Defended** — ${formatMention(outcome.previousHolderId!)} held off ${formatMention(clickingUserId)} (+${bounty}g).`;
    }

    const view = await buildCrownViewReply(db, {
      ...options,
      guildId: effectiveGuildId,
      headlineBanner: headline,
    });

    return {
      ok: true,
      reply: view,
      publicAnnouncement,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function buildCrownSettledEmbed(report: SettledCrownReport): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(`Reign #${report.reignNumber} Winner`)
    .setDescription(
      [
        `${formatMention(report.winnerId)} held the Cursed Crown for 24h.`,
        `Jackpot: **+${report.goldAwarded.toLocaleString()}g** · **+${report.ticketsAwarded} Tickets** · **+${report.glassStarsAwarded} Glass Stars** · Title: **${report.titleAwarded}**`,
      ].join("\n")
    );
}

// ===========================================================================
// 2. 100-DROP SERVER SURGE — "HOT-POTATO SNATCH" BOSS DROP (ksurge / /surge)
// ===========================================================================

function buildPreviewCardForSurge(surge: ActiveSurgeEventRecord): OwnedCard {
  return {
    code: "SURGE",
    characterId: surge.characterId,
    printNumber: surge.printNumber,
    stars: 5,
    isNaturalMint: true,
    droppedAt: surge.startedAt,
    frameInstanceId: null,
    auraInstanceId: null,
    cosmetics: {
      ...DEFAULT_COSMETICS,
      artFinish: DEFAULT_ART_FINISH,
    },
  };
}

export function buildSurgeEmbed(surge: ActiveSurgeEventRecord): EmbedBuilder {
  const holderLine = surge.holderId
    ? `Holding: ${formatMention(surge.holderId)} · Snatches: \`${surge.snatchCount}\``
    : `Unclaimed · Click **Snatch Card** before the hidden fuse blows.`;

  return new EmbedBuilder()
    .setColor(COLOR_SURGE)
    .setTitle("100-Drop Server Surge")
    .setDescription(
      [
        `**${surge.characterName}** *(${surge.series})* · 5★ Natural Mint · **#${surge.printNumber}**`,
        holderLine,
      ].join("\n")
    )
    .setFooter({ text: "Hidden fuse · Last holder keeps the card · 3s cooldown" });
}

export function buildSurgeSnatchButtons(
  surgeId: string,
  snatchCount: number,
  disabled: boolean = false
): DiscordButtonSpec[] {
  return [
    {
      customId: `${SURGE_SNATCH_BUTTON_PREFIX}:snatch:${surgeId}`,
      label: disabled
        ? `Fuse Blown (${snatchCount})`
        : snatchCount > 0
          ? `Snatch Card (${snatchCount})`
          : "Snatch Card",
      style: disabled ? "secondary" : "danger",
      disabled,
    },
  ];
}

export async function buildSurgeMessageReply(
  db: KageraDatabase,
  surge: ActiveSurgeEventRecord,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const previewCard = buildPreviewCardForSurge(surge);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, "server_surge");
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    surge.characterId,
    rosterArtUrls,
    rosterArtCrops,
    undefined,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );
  const wishlistCount = getCharacterWishlistCountFromDb(db, surge.characterId);
  const pngBuffer = await renderSingleCardPng({
    card: previewCard,
    wishlistCount,
    isWishlisted: false,
    artwork: resolved.artwork,
    crop: resolved.crop,
    timeSec: 1.2,
  });

  const filename = `kagera-surge-${surge.id}.png`;
  const embed = buildSurgeEmbed(surge).setImage(`attachment://${filename}`);

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
    buttons: buildSurgeSnatchButtons(surge.id, surge.snatchCount, surge.status !== "active"),
  };
}

export async function handleSurgeCommand(
  db: KageraDatabase,
  options: {
    guildId: string | null;
    channelId?: string | null;
    triggerRequested?: boolean;
    isStaff?: boolean;
    now?: number;
    allowRemoteAutoFetch?: boolean;
  }
): Promise<DiscordCommandReply & { spawnedSurge?: ActiveSurgeEventRecord }> {
  if (!options.guildId) {
    return errReply(
      "Server-Only Event",
      "The **100-Drop Server Surge** tracks drops across a Discord server!"
    );
  }

  const now = options.now ?? Date.now();

  if (options.triggerRequested) {
    if (!options.isStaff) {
      return errReply(
        "Staff Only",
        "Only server moderators (**Manage Server**) can manually trigger a Surge drop. Otherwise it fires automatically every **100 `kd` drops**!"
      );
    }
    try {
      const surge = spawnSurgeEventTx(db, {
        guildId: options.guildId,
        channelId: options.channelId ?? "manual",
        now,
      });
      const reply = await buildSurgeMessageReply(db, surge, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
      return { ...reply, spawnedSurge: surge };
    } catch (err) {
      if (err instanceof EconomyError) {
        return errReply("Surge Unavailable", err.message);
      }
      throw err;
    }
  }

  const progress = getGuildSurgeProgress(db, options.guildId);
  const active = getActiveSurgeForGuild(db, options.guildId);
  const bar = buildProgressBar(progress.dropsSinceSurge, progress.threshold, 16);
  const remaining = Math.max(0, progress.threshold - progress.dropsSinceSurge);

  const descLines = [
    `\`${bar}\` **${progress.dropsSinceSurge} / ${progress.threshold}** drops`,
    remaining === 0
      ? `Next \`kd\` triggers a 5★ Natural Mint Surge drop.`
      : `**${remaining}** more \`kd\` drop${remaining === 1 ? "" : "s"} until the next 5★ Boss Drop · Total Surges: \`${progress.totalSurges}\``,
  ];

  if (active) {
    descLines.push(
      `Active now: **${active.characterName}** \`#${active.printNumber}\` (${active.snatchCount} snatches · ${active.holderId ? formatMention(active.holderId) : "Unclaimed"})`
    );
  }

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_SURGE)
      .setTitle("Server Surge")
      .setDescription(descLines.join("\n")),
  };
}

export interface SurgeSnatchButtonResult {
  ephemeralMessage: string;
  updatedSurge?: ActiveSurgeEventRecord;
  updatedEmbed?: EmbedBuilder;
  updatedButtons?: DiscordButtonSpec[];
}

export function handleSurgeSnatchButton(
  db: KageraDatabase,
  userId: string,
  customId: string,
  now: number = Date.now()
): SurgeSnatchButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== SURGE_SNATCH_BUTTON_PREFIX || parts[1] !== "snatch") {
    return { ephemeralMessage: "Invalid Surge button." };
  }
  const surgeId = parts[2];

  try {
    const res = snatchSurgeCardTx(db, surgeId, userId, now);
    const filename = `kagera-surge-${res.surge.id}.png`;
    const updatedEmbed = buildSurgeEmbed(res.surge).setImage(`attachment://${filename}`);
    const updatedButtons = buildSurgeSnatchButtons(res.surge.id, res.surge.snatchCount, false);
    const snatchedFrom = res.previousHolderId
      ? ` from ${formatMention(res.previousHolderId)}`
      : "";
    return {
      ephemeralMessage: `Snatched **${res.surge.characterName}** \`#${res.surge.printNumber}\`${snatchedFrom}. Hold on until the fuse blows.`,
      updatedSurge: res.surge,
      updatedEmbed,
      updatedButtons,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function buildSurgeResolvedEmbed(result: ResolvedSurgeResult): EmbedBuilder {
  const { surge, winnerId, mintedCard } = result;
  if (!winnerId || !mintedCard) {
    return new EmbedBuilder()
      .setColor(0x64748b)
      .setTitle("Server Surge Expired")
      .setDescription(`Nobody claimed **${surge.characterName}** \`#${surge.printNumber}\`.`);
  }

  return new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(`Surge Winner — ${surge.characterName}`)
    .setDescription(
      `${formatMention(winnerId)} won \`[${mintedCard.code}]\` **${surge.characterName}** · 5★ Natural Mint · **#${surge.printNumber}** (${surge.snatchCount} snatches).`
    );
}

// ===========================================================================
// 3. MYTHIC CARD AWAKENING (kawaken <code> / /awaken)
// ===========================================================================

export async function handleAwakenCommand(
  db: KageraDatabase,
  userId: string,
  rawCardCode: string,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const trimmed = rawCardCode.trim();
  let code = trimmed;
  if (!code) {
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply(
        "No Card Specified",
        "Pass a card code to inspect or awaken it — e.g. `kawaken <code>`."
      );
    }
    code = latest.card.code;
  }

  try {
    const check = inspectCardAwakening(db, userId, code);
    const { card } = check;
    const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);
    const resolved = await resolveAndLoadServerCardArtwork(
      db,
      card.characterId,
      rosterArtUrls,
      rosterArtCrops,
      card.customPortraitUrl,
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
    const wishlistCount = getCharacterWishlistCountFromDb(db, card.characterId);
    const pngBuffer = await renderSingleCardPng({
      card,
      wishlistCount,
      isWishlisted: false,
      artwork: resolved.artwork,
      crop: resolved.crop,
      timeSec: 1.1,
    });
    const filename = `kagera-awaken-preview-${card.code}.png`;

    if (check.isMaxTier || !check.nextTier) {
      const embed = new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle(`MYTHIC IV (MAX) · ${check.characterName}`)
        .setDescription(
          `\`[${card.code}]\` **${check.targetAwakenedTitle}** · **${check.currentEffort} Effort** (+30% max).`
        )
        .setImage(`attachment://${filename}`);

      return {
        embed,
        attachment: { buffer: pngBuffer, filename },
      };
    }

    const nextSpec = check.nextTier;
    const ratePct = Math.round(nextSpec.successRate * 100);
    const mark = (ok: boolean) => (ok ? "[x]" : "[ ]");

    const checklistLines: string[] = [];
    if (check.currentTier === 0) {
      checklistLines.push(
        `\`${mark(check.starsOk)}\` 5★ Quality (${card.stars}★)`,
        `\`${mark(check.duelKosOk)}\` ${AWAKEN_MIN_DUEL_KOS} Duel KOs (${check.duelKos}/${AWAKEN_MIN_DUEL_KOS})`,
        `\`${mark(check.bondOk)}\` Bond Lv.${AWAKEN_MIN_BOND_LEVEL} (Lv.${check.bondLevel}/${AWAKEN_MIN_BOND_LEVEL})`
      );
    }
    checklistLines.push(
      `\`${mark(check.ticketsOk)}\` ${check.ticketsRequired} Drop Tickets (have ${check.ticketsOwned.toLocaleString()})`
    );

    const embed = new EmbedBuilder()
      .setColor(check.canEnhance ? COLOR_GOLD : 0x475569)
      .setTitle(`Awakening · ${check.characterName} [${card.code}]`)
      .setDescription(
        [
          `Title: **${check.targetAwakenedTitle}** · Next: **${nextSpec.name}** (${ratePct}% · 0% downgrade)`,
          `Effort: \`${check.currentEffort}\` → **\`${check.projectedEffort}\`** (+${check.effortGain} · +${nextSpec.effortBonusPct}% total)`,
          "",
          checklistLines.join("\n"),
        ].join("\n")
      )
      .setThumbnail(`attachment://${filename}`)
      .setFooter({
        text: "Costs: 5 → 10 → 15 → 25 Tickets · Rates: 100% → 65% → 40% → 20%",
      });

    const buttons: DiscordButtonSpec[] | undefined = check.canEnhance
      ? [
          {
            customId: `${AWAKEN_BUTTON_PREFIX}:confirm:${userId}:${card.code}`,
            label:
              nextSpec.tier === 1
                ? `Awaken Tier I (${nextSpec.ticketCost} Tickets)`
                : `Enhance ${nextSpec.name} (${nextSpec.ticketCost} Tickets · ${ratePct}%)`,
            disabled: false,
            style: nextSpec.tier === 4 ? "danger" : "success",
          },
          {
            customId: `${AWAKEN_BUTTON_PREFIX}:cancel:${userId}:${card.code}`,
            label: "Cancel",
            disabled: false,
            style: "secondary",
          },
        ]
      : undefined;

    return {
      embed,
      attachment: { buffer: pngBuffer, filename },
      buttons,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errReply("Awakening Unavailable", err.message);
    }
    throw err;
  }
}

export async function handleAwakenConfirmButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: { now?: number; allowRemoteAutoFetch?: boolean; randomFn?: () => number } = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== AWAKEN_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Awakening button." };
  }
  const [, action, ownerUserId, cardCode] = parts;

  if (clickingUserId !== ownerUserId) {
    return { ok: false, ephemeralMessage: "Only the card owner can confirm this Awakening enhancement." };
  }

  if (action === "cancel") {
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(0x64748b)
          .setTitle("Awakening Cancelled")
          .setDescription(`No Drop Tickets were spent on \`[${cardCode}]\`.`),
        buttons: [],
      },
    };
  }

  if (action !== "confirm") {
    return { ok: false, ephemeralMessage: "Unknown Awakening action." };
  }

  try {
    const res = awakenCardTx(
      db,
      clickingUserId,
      cardCode,
      options.now ?? Date.now(),
      options.randomFn
    );
    const lookup = getCardByCode(db, res.card.code)!;
    const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, clickingUserId);
    const resolved = await resolveAndLoadServerCardArtwork(
      db,
      res.card.characterId,
      rosterArtUrls,
      rosterArtCrops,
      res.card.customPortraitUrl,
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
    const pngBuffer = await renderSingleCardPng({
      card: res.card,
      wishlistCount: lookup.wishlistCount,
      isWishlisted: lookup.isOwnerWishlisted,
      artwork: resolved.artwork,
      crop: resolved.crop,
      timeSec: 1.2,
    });
    const filename = `kagera-awakened-${res.card.code}-t${res.newTier}.png`;
    const ratePct = Math.round(res.attemptedTier.successRate * 100);

    if (!res.succeeded) {
      const canRetry = res.ticketsRemaining >= res.attemptedTier.ticketCost;
      const currentSpec = getAwakeningTierSpec(res.newTier);
      const failEmbed = new EmbedBuilder()
        .setColor(COLOR_CROWN)
        .setTitle(`Enhancement Failed · ${res.attemptedTier.name}`)
        .setDescription(
          [
            `${formatMention(clickingUserId)} missed the **${ratePct}%** roll on **${res.characterName}** \`[${res.card.code}]\`.`,
            `Tier safe at **${currentSpec?.name ?? "Unawakened"}** · Tickets left: **${res.ticketsRemaining.toLocaleString()}**`,
          ].join("\n")
        )
        .setThumbnail(`attachment://${filename}`);

      const retryButtons: DiscordButtonSpec[] = canRetry
        ? [
            {
              customId: `${AWAKEN_BUTTON_PREFIX}:confirm:${clickingUserId}:${res.card.code}`,
              label: `Try Again (${res.attemptedTier.ticketCost} Tickets · ${ratePct}%)`,
              disabled: false,
              style: res.attemptedTier.tier === 4 ? "danger" : "primary",
            },
            {
              customId: `${AWAKEN_BUTTON_PREFIX}:cancel:${clickingUserId}:${res.card.code}`,
              label: "Stop",
              disabled: false,
              style: "secondary",
            },
          ]
        : [];

      return {
        ok: true,
        reply: {
          embed: failEmbed,
          attachment: { buffer: pngBuffer, filename },
          buttons: retryButtons,
        },
      };
    }

    const nextAfterSuccess = getAwakeningTierSpec(res.newTier + 1);
    const canPushNext =
      Boolean(nextAfterSuccess) && res.ticketsRemaining >= (nextAfterSuccess?.ticketCost ?? 999);
    const nextButtons: DiscordButtonSpec[] =
      nextAfterSuccess && canPushNext
        ? [
            {
              customId: `${AWAKEN_BUTTON_PREFIX}:confirm:${clickingUserId}:${res.card.code}`,
              label: `Enhance ${nextAfterSuccess.name} (${nextAfterSuccess.ticketCost} Tickets · ${Math.round(nextAfterSuccess.successRate * 100)}%)`,
              disabled: false,
              style: nextAfterSuccess.tier === 4 ? "danger" : "success",
            },
          ]
        : [];

    const isMax = res.newTier >= 4;
    const embed = new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle(
        isMax
          ? `MYTHIC IV MAX · ${res.characterName}`
          : `${res.attemptedTier.name} · ${res.characterName}`
      )
      .setDescription(
        [
          `${formatMention(clickingUserId)} · \`[${res.card.code}]\` **${res.awakenedTitle}**`,
          `Effort: \`${res.previousEffort}\` → **\`${res.newEffort}\`** (+${res.attemptedTier.effortBonusPct}%) · Tickets left: **${res.ticketsRemaining.toLocaleString()}**`,
        ].join("\n")
      )
      .setImage(`attachment://${filename}`);

    const broadcast =
      res.newTier === 4
        ? `**MYTHIC IV** — ${formatMention(clickingUserId)} maxed **${res.characterName}** \`[${res.card.code}]\` (**${res.awakenedTitle}** · ${res.newEffort} Effort).`
        : res.newTier === 1
          ? `**Awakened** — ${formatMention(clickingUserId)} awakened **${res.characterName}** \`[${res.card.code}]\` (**${res.awakenedTitle}**).`
          : undefined;

    return {
      ok: true,
      reply: {
        embed,
        attachment: { buffer: pngBuffer, filename },
        buttons: nextButtons,
      },
      publicAnnouncement: broadcast,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

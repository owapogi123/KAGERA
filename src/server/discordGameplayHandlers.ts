import { EmbedBuilder } from "discord.js";
import { getCharacterById } from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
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
  getCardByCode,
  getEffectiveRosterConfig,
  getFullState,
  getLatestCardForUser,
} from "./economyService";
import {
  renderDuelRecapMedia,
  renderRaidBossPosterPng,
  renderVisitDossierPng,
} from "./gameplayRenderer";
import {
  type DuelFormat,
  type DuelResolutionResult,
  type DuelWagerCurrency,
  MAX_SAVED_DUEL_TEAM_SLOTS,
  VISIT_SCENES,
  type VisitSceneId,
  acceptDuelChallengeTx,
  claimGuildRaidSpoilsTx,
  clearSavedDuelTeamTx,
  createDuelChallengeTx,
  declineDuelChallengeTx,
  getCardBondSummary,
  getDuelLeaderboard,
  getDuelProfile,
  getOrSpawnGuildRaidTx,
  getSavedDuelTeam,
  getVisitEnergyState,
  performCardVisitTx,
  runAiDuelTx,
  setCardBondTitleTx,
  setSavedDuelTeamTx,
  strikeGuildRaidTx,
} from "./gameplayService";
import { type LoadedNodeArtwork, resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import type { ArtCropConfig } from "../web/engine/cardLayout";

export const VISIT_SCENE_BUTTON_PREFIX = "kgr_visit";
export const DUEL_ACTION_BUTTON_PREFIX = "kgr_duel";
export const DUEL_CARD_SELECT_PREFIX = "kgr_duel_card";
export const DUEL_REMATCH_BUTTON_PREFIX = "kgr_rematch";
export const TEAM_ACTION_BUTTON_PREFIX = "kgr_team";
export const RAID_ACTION_BUTTON_PREFIX = "kgr_raid";

const COLOR_GOLD = 0xe6c267;
const COLOR_CRIMSON = 0xd91b24;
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

function parseUserMentionOrId(token: string | undefined): string | null {
  if (!token) return null;
  const m = token.trim().match(/^<@!?(\d{15,22})>$/) ?? token.trim().match(/^(\d{15,22})$/);
  return m ? m[1] : null;
}

// ===========================================================================
// 1. AFFINITY / VISIT SYSTEM (kvisit / kdate / /visit)
// ===========================================================================

export interface VisitCommandOptions {
  now?: number;
  allowRemoteAutoFetch?: boolean;
  randomFn?: () => number;
}

async function buildVisitReplyForCard(
  db: KageraDatabase,
  userId: string,
  cardCode: string,
  options: {
    now?: number;
    allowRemoteAutoFetch?: boolean;
    statusBanner?: string | null;
    lastMomentNote?: string | null;
    xpGained?: number | null;
  } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const lookup = getCardByCode(db, cardCode);
  if (!lookup) {
    return errReply("Card Not Found", `No card with code \`[${cardCode}]\` exists in the archive.`);
  }
  if (lookup.ownerId !== userId) {
    return errReply("Not Your Card", "You can only bond with cards in your own collection.");
  }

  const { card, wishlistCount } = lookup;
  const ch = getCharacterById(card.characterId);
  const state = getFullState(db, userId, now);
  const bond = getCardBondSummary(db, card.code);
  const energy = getVisitEnergyState(db, userId, now);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);

  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    card.characterId,
    rosterArtUrls,
    rosterArtCrops,
    card.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const png = await renderVisitDossierPng({
    card,
    bond,
    energy,
    wishlistCount,
    isWishlisted: state.wishlistedCharacterIds.includes(card.characterId),
    artwork: resolved.artwork,
    crop: resolved.crop,
    lastMomentNote: options.lastMomentNote,
    xpGained: options.xpGained,
  });
  const filename = `kagera-visit-${card.code}.png`;

  const regenText =
    energy.energy < energy.maxEnergy
      ? ` · Next charge in **${Math.max(1, Math.ceil(energy.nextRegenInMs / 60_000))}m**`
      : " · Full";

  const desc = [
    options.statusBanner ? `${options.statusBanner}\n` : null,
    `**${ch.name}** \`[${card.code}]\` · Bond **Lv.${bond.bondLevel}** (« ${bond.activeDisplayTitle} ») · **+${bond.effortBonus} Permanent Effort**`,
    `Visit Energy: **${energy.energy}/${energy.maxEnergy}**${regenText}`,
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  const embed = new EmbedBuilder()
    .setColor(bond.bondLevel >= 5 ? COLOR_GOLD : COLOR_MINT)
    .setTitle(`Affinity Visit · ${ch.name}`)
    .setDescription(desc)
    .setImage(`attachment://${filename}`)
    .setFooter({
      text: bond.customTitleUnlocked
        ? `Custom Title unlocked! Use kvisit title ${card.code} <your title>`
        : `Reach Bond Lv.5 to unlock custom titles · +3 permanent Effort per level (up to +30)`,
    });

  const buttons: DiscordButtonSpec[] = VISIT_SCENES.map((scene) => ({
    customId: `${VISIT_SCENE_BUTTON_PREFIX}:${userId}:${card.code}:${scene.id}`,
    label: scene.label,
    disabled: energy.energy <= 0,
    style: scene.id === "sparring_trial" ? "danger" : "primary",
  }));

  return {
    embed,
    attachment: { buffer: png, filename },
    buttons,
  };
}

export async function handleVisitCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  options: VisitCommandOptions = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const trimmed = rawArgs.trim();
  const parts = trimmed.split(/\s+/).filter(Boolean);

  // `kvisit title <code> <new title...>`
  if (parts[0]?.toLowerCase() === "title") {
    const code = parts[1] ?? "";
    const titleText = parts.slice(2).join(" ");
    if (!code || !titleText) {
      return errReply("Invalid Syntax", "Use `kvisit title <code> <custom title>` (unlocks at Bond Lv.5).");
    }
    try {
      const updated = setCardBondTitleTx(db, userId, code, titleText, now);
      return buildVisitReplyForCard(db, userId, updated.cardCode, {
        now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        statusBanner: `✦ Inscribed custom Bond Title: **« ${updated.activeDisplayTitle} »**`,
      });
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Bond Title Error", err.message);
      throw err;
    }
  }

  let targetCode = parts[0] ?? "";
  if (!targetCode) {
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply("No Cards Yet", "Claim a card with `kd` first before going on a visit!");
    }
    targetCode = latest.card.code;
  }

  return buildVisitReplyForCard(db, userId, targetCode, {
    now,
    allowRemoteAutoFetch: options.allowRemoteAutoFetch,
  });
}

export async function handleVisitSceneButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: VisitCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== VISIT_SCENE_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Visit button." };
  }
  const [, ownerId, cardCode, sceneId] = parts;
  if (ownerId !== clickingUserId) {
    return { ok: false, ephemeralMessage: "Open your own `kvisit` to bond with your cards." };
  }

  try {
    const res = performCardVisitTx(db, clickingUserId, cardCode, sceneId as VisitSceneId, {
      now: options.now,
      randomFn: options.randomFn,
    });
    const levelBanner = res.leveledUp
      ? `✦ **BOND LEVEL UP! Lv.${res.previousLevel} → Lv.${res.newLevel}** (+${res.bond.effortBonus} Permanent Effort · Bonus: +${res.levelUpGoldBonus} Gold, +${res.levelUpInkBonus} Ink)`
      : `✦ **${res.scene.label}** — Gained **+${res.xpGained} Affinity XP**${res.wasGreatMoment ? " (Cherished Moment!)" : ""}`;

    const reply = await buildVisitReplyForCard(db, clickingUserId, res.card.code, {
      now: options.now,
      allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      statusBanner: levelBanner,
      lastMomentNote: res.narrative,
      xpGained: res.xpGained,
    });
    return { ok: true, reply };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ===========================================================================
// 2. CARD DUELS / PvP & ARCHIVE CHAMPION AI (kduel / /duel)
// ===========================================================================

export interface DuelCommandOptions {
  now?: number;
  channelId?: string | null;
  challengerName?: string;
  opponentName?: string;
  allowRemoteAutoFetch?: boolean;
  randomFn?: () => number;
  isRematch?: boolean;
}

async function renderDuelResolutionReply(
  db: KageraDatabase,
  res: DuelResolutionResult,
  nameA: string,
  nameB: string,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const { recap } = res;
  const artMap = new Map<string, { artwork: LoadedNodeArtwork | null; crop?: ArtCropConfig }>();
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, res.challengerId);

  const uniqueCharIds = Array.from(
    new Set([...recap.teamA.map((f) => f.characterId), ...recap.teamB.map((f) => f.characterId)])
  );
  await Promise.all(
    uniqueCharIds.map(async (cid) => {
      const loaded = await resolveAndLoadServerCardArtwork(
        db,
        cid,
        rosterArtUrls,
        rosterArtCrops,
        undefined,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      artMap.set(cid, { artwork: loaded.artwork, crop: loaded.crop });
    })
  );

  const profA = getDuelProfile(db, res.challengerId);
  const profB = res.isAiOpponent
    ? { ...profA, rating: res.opponentRatingAfter }
    : getDuelProfile(db, res.opponentId);

  const { gifBuffer, finalPngBuffer, totalDurationMs } = await renderDuelRecapMedia({
    recap,
    nameA,
    nameB,
    tierA: profA.rankTier,
    tierB: profB.rankTier,
    ratingDeltaA: res.challengerDelta,
    isAiOpponent: res.isAiOpponent,
    artMap,
  });
  const liveFilename = `kagera-duel-${res.recap.format}-live.gif`;
  const finalFilename = `kagera-duel-${res.recap.format}-result.png`;

  const winnerLabel =
    recap.winnerSide === "A"
      ? formatMention(res.challengerId)
      : res.isAiOpponent
        ? "**Archive Champion AI**"
        : formatMention(res.opponentId);
  const isPlayerDefeat = res.isAiOpponent && recap.winnerSide === "B";
  const winnerPlainName = recap.winnerSide === "A" ? nameA : nameB;

  const signA = res.challengerDelta >= 0 ? "+" : "";
  const rewardLineA =
    res.challengerGold > 0
      ? ` · +${res.challengerGold}g${res.challengerInk > 0 ? ` · +${res.challengerInk} Ink` : ""}`
      : "";

  const lines = [
    `${winnerLabel} won in **${recap.totalTurns} turns** · MVP: **${recap.mvpName}** (${recap.mvpDamage.toLocaleString()} DMG)`,
    `${formatMention(res.challengerId)}: **${res.challengerRatingAfter} ELO** (\`${signA}${res.challengerDelta}\` · ${profA.rankTier.name})${rewardLineA}`,
  ];

  if (!res.isAiOpponent) {
    const signB = res.opponentDelta >= 0 ? "+" : "";
    const rewardLineB =
      res.opponentGold > 0
        ? ` · +${res.opponentGold}g${res.opponentInk > 0 ? ` · +${res.opponentInk} Ink` : ""}`
        : "";
    lines.push(
      `${formatMention(res.opponentId)}: **${res.opponentRatingAfter} ELO** (\`${signB}${res.opponentDelta}\` · ${profB.rankTier.name})${rewardLineB}`
    );
  }

  if (res.wagerCurrency && res.wagerPot && res.wagerPot > 0) {
    const unit = res.wagerCurrency === "gold" ? "Gold" : res.wagerPot === 1 ? "Ticket" : "Tickets";
    lines.push(`**Wager Pot:** ${winnerLabel} claimed **+${res.wagerPot.toLocaleString()} ${unit}**!`);
  }
  if (res.dethronedUserId && res.claimedWantedGold && res.claimedWantedGold > 0) {
    lines.push(
      `**DETHRONED!** ${winnerLabel} ended ${formatMention(res.dethronedUserId)}'s **${res.dethronedStreak}-win streak** and claimed the **+${res.claimedWantedGold.toLocaleString()}g WANTED Bounty**!`
    );
  }
  if (res.winnerWantedIssued) {
    lines.push(
      `**WANTED:** ${winnerLabel} is on a **${res.winnerWantedIssued.streakCount}-win streak** (**${res.winnerWantedIssued.bountyGold.toLocaleString()}g** bounty — \`kwanted\`)!`
    );
  }

  // 1) Initial live battle embed (NO SPOILER while the play-once duel GIF plays!)
  const liveEmbed = new EmbedBuilder()
    .setColor(0x3b4252)
    .setTitle(`Arena Duel · ${recap.format.toUpperCase()}`)
    .setDescription(`**${nameA}** vs **${nameB}** — *Match in progress...*`)
    .setImage(`attachment://${liveFilename}`);

  // 2) Final static result embed swapped in right as the match finishes (stops all looping permanently!)
  const finalTitle = res.isAiOpponent
    ? `${isPlayerDefeat ? "DEFEATED" : "VICTORY"} · ${recap.format.toUpperCase()}`
    : `VICTORY · ${winnerPlainName} (${recap.format.toUpperCase()})`;

  const finalEmbed = new EmbedBuilder()
    .setColor(isPlayerDefeat ? COLOR_CRIMSON : COLOR_GOLD)
    .setTitle(finalTitle)
    .setDescription(lines.join("\n"))
    .setImage(`attachment://${finalFilename}`);

  // Swap right after the final hit lands on the K.O. frame (typically ~3.5s–4.8s)
  const swapDelayMs = Math.min(5400, Math.max(2800, totalDurationMs - 1000));

  const wagerTok =
    !res.isAiOpponent && res.wagerCurrency && res.wagerAmount && res.wagerAmount > 0
      ? res.wagerCurrency === "gold"
        ? `${res.wagerAmount}g`
        : `${res.wagerAmount}t`
      : "0";
  const rematchCustomId = res.isAiOpponent
    ? `${DUEL_REMATCH_BUTTON_PREFIX}:ai:${res.challengerId}:${recap.format}`
    : `${DUEL_REMATCH_BUTTON_PREFIX}:pvp:${res.challengerId}:${res.opponentId}:${recap.format}:${wagerTok}`;
  const rematchLabel =
    wagerTok !== "0"
      ? `Rematch (${recap.format.toUpperCase()} · ${wagerTok})`
      : `Rematch (${recap.format.toUpperCase()})`;

  const rematchButtons: DiscordButtonSpec[] = [
    {
      customId: rematchCustomId,
      label: rematchLabel,
      disabled: false,
      style: "primary",
    },
  ];

  return {
    embed: liveEmbed,
    attachment: { buffer: gifBuffer, filename: liveFilename },
    delayedFinalReply: {
      delayMs: swapDelayMs,
      embed: finalEmbed,
      attachment: { buffer: finalPngBuffer, filename: finalFilename },
      buttons: rematchButtons,
    },
  };
}

export async function handleDuelCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  options: DuelCommandOptions = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
  const firstLower = (parts[0] ?? "").toLowerCase();

  // `kduel top` / `kduel lb` / `kduel rank` -> Seasonal Duel Leaderboard
  if (firstLower === "top" || firstLower === "lb" || firstLower === "leaderboard" || firstLower === "rank") {
    const top = getDuelLeaderboard(db, 10);
    const mine = getDuelProfile(db, userId, now);
    const rows =
      top.length === 0
        ? "*No ranked duels recorded yet. Run `kduel` or `kduel @user` to claim #1!*"
        : top
            .map(
              (p, i) =>
                `\`#${String(i + 1).padStart(2, " ")}\` ${formatMention(p.userId)} — **${p.rating} ELO** (${p.rankTier.name}) · ${p.wins}W–${p.losses}L`
            )
            .join("\n");

    const embed = new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle("Seasonal Duel Arena Rankings")
      .setDescription(
        [
          `Your Standing: **${mine.rating} ELO** (${mine.rankTier.name}) · **${mine.wins}W – ${mine.losses}L** · Best Streak: **${mine.bestStreak}**`,
          "",
          rows,
        ].join("\n")
      )
      .setFooter({ text: "Run kduel @player [3v3|5v5] for PvP or kduel [3v3|5v5] vs Archive Champion AI!" });

    return { embed };
  }

  // Detect format (1v1/3v3/5v5), optional opponent mention, optional wager (2000g/5t), and optional specific card code!
  let explicitFormat: DuelFormat | null = null;
  let targetOpponentId: string | null = null;
  let wager: { currency: DuelWagerCurrency; amount: number } | null = null;
  let cardCode: string | null = null;

  for (const tok of parts) {
    const low = tok.toLowerCase().replace(/,/g, "");
    if (low === "1v1" || low === "1") {
      explicitFormat = "1v1";
      continue;
    }
    if (low === "5v5" || low === "5") {
      explicitFormat = "5v5";
      continue;
    }
    if (low === "3v3" || low === "3") {
      explicitFormat = "3v3";
      continue;
    }
    if (low === "ai" || low === "solo") {
      continue;
    }
    const parsedId = parseUserMentionOrId(tok);
    if (parsedId) {
      targetOpponentId = parsedId;
      continue;
    }
    const gMatch = low.match(/^(\d+(?:\.\d+)?)(k)?(?:g|gold)$/);
    if (gMatch) {
      const val = Math.round(Number.parseFloat(gMatch[1]) * (gMatch[2] === "k" ? 1000 : 1));
      if (val > 0) wager = { currency: "gold", amount: val };
      continue;
    }
    const tMatch = low.match(/^(\d+)(?:t|ticket|tickets)$/);
    if (tMatch) {
      const val = Number.parseInt(tMatch[1], 10);
      if (val > 0) wager = { currency: "tickets", amount: val };
      continue;
    }
    if (/^\d+$/.test(low) && targetOpponentId) {
      const val = Number.parseInt(low, 10);
      if (val >= 100) {
        wager = { currency: "gold", amount: val };
        continue;
      }
    }
    // Check if token is a card code (alphanumeric 2–12 chars)
    if (!cardCode && /^[a-z0-9-]{2,12}$/i.test(tok)) {
      const lookup = getCardByCode(db, tok);
      if (lookup) {
        if (lookup.ownerId !== userId) {
          return errReply("Not Your Card", `You do not own card \`[${lookup.card.code}]\`.`);
        }
        cardCode = lookup.card.code;
        continue;
      }
      // If user explicitly typed a non-existent code (and not a known keyword), inform cleanly!
      return errReply(
        "Card Not Found",
        `No card with code \`[${tok}]\` was found in your vault.\nUse \`kduel <code>\` (1v1), \`kduel @player <code> [wager]\`, or \`kduel [1v1|3v3|5v5]\`.`
      );
    }
  }

  // Passing a specific card code defaults to 1v1 single-card duel unless 3v3/5v5 was explicitly requested!
  const format: DuelFormat = explicitFormat ?? (cardCode ? "1v1" : "3v3");

  // PvP Challenge Flow (`kduel @user [code] [1v1|3v3|5v5] [2000g|5t]`)
  if (targetOpponentId) {
    try {
      const challenge = createDuelChallengeTx(
        db,
        userId,
        targetOpponentId,
        format,
        options.channelId ?? null,
        now,
        wager,
        cardCode,
        Boolean(options.isRematch)
      );
      const wagerLabel =
        challenge.wagerCurrency && challenge.wagerAmount > 0
          ? challenge.wagerCurrency === "gold"
            ? `${challenge.wagerAmount.toLocaleString()}g`
            : `${challenge.wagerAmount}t`
          : null;
      const potLabel =
        challenge.wagerCurrency && challenge.wagerAmount > 0
          ? challenge.wagerCurrency === "gold"
            ? `${(challenge.wagerAmount * 2).toLocaleString()} Gold`
            : `${challenge.wagerAmount * 2} Tickets`
          : null;

      let fighterLine: string | null = null;
      if (challenge.challengerCardCode) {
        const picked = getCardByCode(db, challenge.challengerCardCode);
        if (picked) {
          const ch = getCharacterById(picked.card.characterId);
          fighterLine = `**Challenger's Fighter:** **${ch.name}** \`[${picked.card.code}]\` (#${picked.card.printNumber} · ${picked.card.stars}★)`;
        }
      }

      const descLines = [
        `${formatMention(userId)} challenged ${formatMention(targetOpponentId)} to a **${format.toUpperCase()} Arena Duel**!`,
        fighterLine,
        wagerLabel ? `**Escrow Wager:** **${wagerLabel}** each (Winner takes **${potLabel}**)` : null,
      ].filter((l): l is string => l !== null);

      const embed = new EmbedBuilder()
        .setColor(wagerLabel ? COLOR_GOLD : COLOR_CRIMSON)
        .setTitle(
          wagerLabel
            ? `Wager Duel Challenge · ${format.toUpperCase()} (${wagerLabel})`
            : `Duel Challenge · ${format.toUpperCase()}`
        )
        .setDescription(descLines.join("\n"))
        .setFooter({
          text:
            format === "1v1"
              ? "Click Accept (uses your top card) or pick a specific counter-card below · Expires in 3m"
              : "Expires in 3m · Escrowed wager auto-refunds if declined or expired.",
        });

      // For 1v1 PvP challenges, offer a 1-click dropdown of the opponent's top 15 cards so they can pick ANY fighter!
      let selectMenu: DiscordSelectMenuSpec | undefined;
      if (format === "1v1") {
        const oppCards = getFullState(db, targetOpponentId, now)
          .cards.slice()
          .sort((a, b) => computeCardStats(b).effort - computeCardStats(a).effort || a.printNumber - b.printNumber)
          .slice(0, 15);
        if (oppCards.length >= 2) {
          selectMenu = {
            customId: `${DUEL_CARD_SELECT_PREFIX}:${challenge.id}`,
            placeholder: "Or pick a specific card to accept this 1v1 duel...",
            options: oppCards.map((c) => {
              const ch = getCharacterById(c.characterId);
              const eff = computeCardStats(c).effort;
              return {
                label: `${ch.name} [${c.code}]`.slice(0, 100),
                value: c.code,
                description: `#${c.printNumber} · ${c.stars}★ · ${eff} Effort`,
              };
            }),
          };
        }
      }

      return {
        content: formatMention(targetOpponentId),
        embed,
        selectMenu,
        buttons: [
          {
            customId: `${DUEL_ACTION_BUTTON_PREFIX}:${challenge.id}:accept`,
            label: wagerLabel ? `Accept (${wagerLabel} Wager)` : `Accept ${format.toUpperCase()} Duel`,
            disabled: false,
            style: "success",
          },
          {
            customId: `${DUEL_ACTION_BUTTON_PREFIX}:${challenge.id}:decline`,
            label: "Decline",
            disabled: false,
            style: "danger",
          },
        ],
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Duel Error", err.message);
      throw err;
    }
  }

  // Solo Archive Champion AI Duel (`kduel [code] [1v1|3v3|5v5]`)
  try {
    const res = runAiDuelTx(db, userId, format, {
      now,
      randomFn: options.randomFn,
      cardCode,
      isRematch: Boolean(options.isRematch),
    });
    return renderDuelResolutionReply(
      db,
      res,
      options.challengerName?.trim() || "Challenger",
      "Archive Champion",
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Duel Error", err.message);
    throw err;
  }
}

export async function handleDuelActionButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: DuelCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== DUEL_ACTION_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Duel button." };
  }
  const [, challengeId, action] = parts;

  try {
    if (action === "decline") {
      const info = declineDuelChallengeTx(db, challengeId, clickingUserId);
      const refundNote =
        info.refundedWagerCurrency && info.refundedWagerAmount > 0
          ? ` (Refunded **${info.refundedWagerAmount.toLocaleString()} ${info.refundedWagerCurrency === "gold" ? "Gold" : "Tickets"}** to ${formatMention(info.challengerId)}.)`
          : "";
      return {
        ok: true,
        reply: {
          embed: new EmbedBuilder()
            .setColor(0x52525b)
            .setTitle("Duel Declined")
            .setDescription(
              `${formatMention(clickingUserId)} closed the duel challenge between ${formatMention(info.challengerId)} and ${formatMention(info.opponentId)}.${refundNote}`
            ),
        },
      };
    }

    if (action === "accept") {
      const res = acceptDuelChallengeTx(db, challengeId, clickingUserId, {
        now: options.now,
        randomFn: options.randomFn,
      });
      const reply = await renderDuelResolutionReply(
        db,
        res,
        options.challengerName?.trim() || `Collector ${res.challengerId.slice(-4)}`,
        options.opponentName?.trim() || `Collector ${res.opponentId.slice(-4)}`,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      return { ok: true, reply };
    }

    return { ok: false, ephemeralMessage: "Unknown duel action." };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export async function handleDuelCardSelectMenu(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  selectedCardCode: string,
  options: DuelCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== DUEL_CARD_SELECT_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Duel card selector." };
  }
  const challengeId = parts[1];
  try {
    const res = acceptDuelChallengeTx(db, challengeId, clickingUserId, {
      now: options.now,
      randomFn: options.randomFn,
      opponentCardCode: selectedCardCode,
    });
    const reply = await renderDuelResolutionReply(
      db,
      res,
      options.challengerName?.trim() || `Collector ${res.challengerId.slice(-4)}`,
      options.opponentName?.trim() || `Collector ${res.opponentId.slice(-4)}`,
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
    return { ok: true, reply };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export async function handleDuelRematchButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: DuelCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts[0] !== DUEL_REMATCH_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Rematch button." };
  }

  const mode = parts[1];
  if (mode === "ai" && parts.length === 4) {
    const [, , ownerId, rawFmt] = parts;
    if (clickingUserId !== ownerId) {
      return { ok: false, ephemeralMessage: "Only the duelist from this match can click Rematch." };
    }
    const fmt: DuelFormat = rawFmt === "1v1" || rawFmt === "5v5" ? rawFmt : "3v3";
    const reply = await handleDuelCommand(db, clickingUserId, fmt, { ...options, isRematch: true });
    if (reply.ephemeral) {
      return {
        ok: false,
        ephemeralMessage: reply.embed.toJSON().description ?? "Unable to start rematch right now.",
      };
    }
    return { ok: true, reply };
  }

  if (mode === "pvp" && parts.length === 6) {
    const [, , userA, userB, rawFmt, wagerTok] = parts;
    if (clickingUserId !== userA && clickingUserId !== userB) {
      return { ok: false, ephemeralMessage: "Only the two duelists from this match can request a rematch." };
    }
    const opponentId = clickingUserId === userA ? userB : userA;
    const fmt: DuelFormat = rawFmt === "1v1" || rawFmt === "5v5" ? rawFmt : "3v3";
    const args = [opponentId, fmt, wagerTok !== "0" ? wagerTok : ""].filter(Boolean).join(" ");
    const reply = await handleDuelCommand(db, clickingUserId, args, { ...options, isRematch: true });
    if (reply.ephemeral) {
      return {
        ok: false,
        ephemeralMessage: reply.embed.toJSON().description ?? "Unable to start rematch right now.",
      };
    }
    return { ok: true, reply };
  }

  return { ok: false, ephemeralMessage: "Invalid Rematch payload." };
}

// ===========================================================================
// 2B. SAVED DUEL LOADOUTS (`kteam` / `/team`)
// ===========================================================================

function buildSavedTeamReply(
  db: KageraDatabase,
  userId: string,
  now: number,
  headline?: string | null
): DiscordCommandReply {
  const team = getSavedDuelTeam(db, userId, now);

  if (team.resolvedCards.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Saved Duel Loadout")
        .setDescription(
          [
            headline ? `${headline}\n` : "",
            "No custom loadout saved — `kduel` automatically uses your Job Board / strongest cards.",
            "",
            "**Save up to 3 cards:** `kteam set <code1> [code2] [code3]`",
            "• Slot 1 leads **1v1** duels · Slots 1–3 lead **3v3** duels",
          ]
            .filter(Boolean)
            .join("\n")
        ),
    };
  }

  const slotLines = team.resolvedCards.map((card, i) => {
    const ch = getCharacterById(card.characterId);
    const eff = computeCardStats(card).effort;
    const roleTag = i === 0 ? " *(1v1 Lead)*" : "";
    return `\`#${i + 1}\` \`[${card.code}]\` **${ch.name}** · #${card.printNumber} · ${card.stars}★ · **${eff} Eff**${roleTag}`;
  });

  const missingNote =
    team.missingCodes.length > 0
      ? `\n*Skipped missing/traded: ${team.missingCodes.map((c) => `\`[${c}]\``).join(", ")}*`
      : "";

  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(`Saved Duel Loadout · ${team.resolvedCards.length}/${MAX_SAVED_DUEL_TEAM_SLOTS}`)
    .setDescription(
      [
        headline ? `${headline}\n` : "",
        slotLines.join("\n"),
        missingNote,
        "",
        `Total Loadout Effort: **${team.totalEffort.toLocaleString()}**`,
      ]
        .filter((s) => s !== "")
        .join("\n")
    )
    .setFooter({ text: "Auto-loaded in kduel 1v1 / 3v3 & Rematches · Update: kteam set <codes>" });

  return {
    embed,
    buttons: [
      {
        customId: `${TEAM_ACTION_BUTTON_PREFIX}:${userId}:clear`,
        label: "Clear Loadout",
        disabled: false,
        style: "secondary",
      },
    ],
  };
}

export function handleTeamCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  options: { now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const tokens = rawArgs
    .trim()
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0 || tokens[0].toLowerCase() === "view" || tokens[0].toLowerCase() === "show") {
    return buildSavedTeamReply(db, userId, now);
  }

  const first = tokens[0].toLowerCase();
  if (first === "clear" || first === "reset" || first === "remove" || first === "auto") {
    clearSavedDuelTeamTx(db, userId, now);
    return buildSavedTeamReply(db, userId, now, "Loadout cleared.");
  }

  const codes = first === "set" || first === "save" || first === "equip" ? tokens.slice(1) : tokens;
  try {
    setSavedDuelTeamTx(db, userId, codes, now);
    return buildSavedTeamReply(db, userId, now, "Duel loadout saved.");
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Duel Loadout", err.message);
    throw err;
  }
}

export function handleTeamActionButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== TEAM_ACTION_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Team button." };
  }
  const [, ownerId, action] = parts;
  if (clickingUserId !== ownerId) {
    return { ok: false, ephemeralMessage: "Run `kteam` yourself to manage your Duel Loadout." };
  }
  if (action === "clear") {
    clearSavedDuelTeamTx(db, clickingUserId, now);
    return { ok: true, reply: buildSavedTeamReply(db, clickingUserId, now, "Loadout cleared.") };
  }
  return { ok: false, ephemeralMessage: "Unknown Team action." };
}

// ===========================================================================
// 3. SERVER WORLD BOSS RAIDS (kraid / /raid)
// ===========================================================================

export interface RaidCommandOptions {
  now?: number;
  allowRemoteAutoFetch?: boolean;
  randomFn?: () => number;
  contributorNames?: ReadonlyMap<string, string>;
}

async function buildRaidBoardReply(
  db: KageraDatabase,
  guildId: string,
  raid: ReturnType<typeof getOrSpawnGuildRaidTx>["raid"],
  options: {
    now?: number;
    allowRemoteAutoFetch?: boolean;
    statusBanner?: string | null;
    contributorNames?: ReadonlyMap<string, string>;
  } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, DEFAULT_PLAYER_ID);
  const resolvedBoss = await resolveAndLoadServerCardArtwork(
    db,
    raid.bossCharacterId,
    rosterArtUrls,
    rosterArtCrops,
    undefined,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const posterPng = await renderRaidBossPosterPng({
    raid,
    bossArtwork: resolvedBoss.artwork,
    bossCrop: resolvedBoss.crop,
    contributorNames: options.contributorNames ?? new Map(),
    now,
  });
  const filename = `kagera-raid-${raid.id}.png`;

  const topLine =
    raid.contributors.length > 0
      ? `Top Vanguard: ${formatMention(raid.contributors[0].userId)} (**${raid.contributors[0].totalDamage.toLocaleString()} DMG**)`
      : "No damage dealt yet — rally your server!";

  const desc = [
    options.statusBanner ? `${options.statusBanner}\n` : null,
    `**${raid.bossName}** — *${raid.bossTitle}*`,
    `HP: **${raid.currentHp.toLocaleString()} / ${raid.maxHp.toLocaleString()}** (${Math.round(raid.hpPct * 100)}%) · ${topLine}`,
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  const embed = new EmbedBuilder()
    .setColor(raid.status === "defeated" ? COLOR_MINT : COLOR_CRIMSON)
    .setTitle(
      raid.status === "defeated"
        ? `World Boss Vanquished · ${raid.bossName}`
        : `World Boss Raid · ${raid.bossName}`
    )
    .setDescription(desc)
    .setImage(`attachment://${filename}`)
    .setFooter({
      text: "15m strike cooldown · Uses your 5-card Job Board squad · Defeat to share Gold, Ink, Tickets & Mythic Frames!",
    });

  const safeGuild = guildId || "global";
  const buttons: DiscordButtonSpec[] = [];
  if (raid.status === "active") {
    buttons.push({
      customId: `${RAID_ACTION_BUTTON_PREFIX}:${safeGuild}:${raid.id}:strike`,
      label: "Strike Boss (Job Board Squad)",
      disabled: false,
      style: "danger",
    });
  } else if (raid.status === "defeated") {
    buttons.push({
      customId: `${RAID_ACTION_BUTTON_PREFIX}:${safeGuild}:${raid.id}:claim`,
      label: "Claim Raid Spoils",
      disabled: false,
      style: "success",
    });
    if (raid.nextRespawnAt !== null && now >= raid.nextRespawnAt) {
      buttons.push({
        customId: `${RAID_ACTION_BUTTON_PREFIX}:${safeGuild}:${raid.id}:spawn`,
        label: "Summon Next Boss",
        disabled: false,
        style: "primary",
      });
    }
  } else {
    buttons.push({
      customId: `${RAID_ACTION_BUTTON_PREFIX}:${safeGuild}:${raid.id}:spawn`,
      label: "Summon World Boss",
      disabled: false,
      style: "primary",
    });
  }

  return {
    embed,
    attachment: { buffer: posterPng, filename },
    buttons,
  };
}

export async function handleRaidCommand(
  db: KageraDatabase,
  guildId: string,
  userId: string,
  rawArgs: string = "",
  options: RaidCommandOptions = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const sub = rawArgs.trim().split(/\s+/)[0]?.toLowerCase() ?? "";

  try {
    if (sub === "attack" || sub === "strike" || sub === "hit" || sub === "fight") {
      const strike = strikeGuildRaidTx(db, guildId, userId, {
        now,
        randomFn: options.randomFn,
      });
      const bannerParts = [
        `⚔️ ${formatMention(userId)} unleashed a **${strike.squadSize}-card** strike for **${strike.damageDealt.toLocaleString()} DMG**${strike.wasCriticalBurst ? " (**CRITICAL BURST!**)" : ""} · **+${strike.instantGold} Gold**`,
      ];
      if (strike.phaseTransitionQuote) {
        bannerParts.push(`> *"${strike.phaseTransitionQuote}"*`);
      }
      if (strike.dealtFinishingBlow) {
        bannerParts.push(`✦ **FINISHING BLOW!** All raiders may now claim **Raid Spoils**!`);
      }
      return buildRaidBoardReply(db, guildId, strike.raid, {
        now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        statusBanner: bannerParts.join("\n"),
        contributorNames: options.contributorNames,
      });
    }

    if (sub === "claim" || sub === "loot" || sub === "spoils") {
      const { raid } = getOrSpawnGuildRaidTx(db, guildId, { now, randomFn: options.randomFn });
      const spoils = claimGuildRaidSpoilsTx(db, raid.id, userId, {
        now,
        randomFn: options.randomFn,
      });
      const frameLine = spoils.mythicFrameDrop
        ? `\n✦ **EXCLUSIVE MYTHIC FRAME DROP:** **${spoils.mythicFrameDrop.frameName}** added to your Frame Vault!`
        : "";
      return {
        embed: new EmbedBuilder()
          .setColor(spoils.mythicFrameDrop ? COLOR_GOLD : COLOR_MINT)
          .setTitle(`Raid Spoils Claimed · Rank #${spoils.rank}`)
          .setDescription(
            [
              `${formatMention(userId)} claimed spoils from defeating **${spoils.bossName}** (**${Math.round(spoils.sharePct)}%** server damage share):`,
              `• **+${spoils.gold} Gold** · **+${spoils.inkEssence} Ink Essence**${spoils.tickets > 0 ? ` · **+${spoils.tickets} Drop Ticket**` : ""}${frameLine}`,
            ].join("\n")
          ),
      };
    }

    if (sub === "spawn" || sub === "summon") {
      const { raid } = getOrSpawnGuildRaidTx(db, guildId, {
        now,
        forceSpawn: true,
        randomFn: options.randomFn,
      });
      return buildRaidBoardReply(db, guildId, raid, {
        now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        statusBanner: `✦ A World Raid Boss has descended: **${raid.bossName}**!`,
        contributorNames: options.contributorNames,
      });
    }

    const { raid, newlySpawned } = getOrSpawnGuildRaidTx(db, guildId, {
      now,
      randomFn: options.randomFn,
    });
    return buildRaidBoardReply(db, guildId, raid, {
      now,
      allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      statusBanner: newlySpawned
        ? `✦ A new World Raid Boss has descended: **${raid.bossName}**!`
        : null,
      contributorNames: options.contributorNames,
    });
  } catch (err) {
    if (err instanceof EconomyError) return errReply("World Raid", err.message);
    throw err;
  }
}

export async function handleRaidActionButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: RaidCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== RAID_ACTION_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Raid button." };
  }
  const [, guildId, raidId, action] = parts;

  try {
    if (action === "strike") {
      const reply = await handleRaidCommand(db, guildId, clickingUserId, "strike", options);
      if (reply.ephemeral) {
        return { ok: false, ephemeralMessage: reply.embed.toJSON().description ?? "Cannot strike right now." };
      }
      return { ok: true, reply };
    }

    if (action === "claim") {
      const spoils = claimGuildRaidSpoilsTx(db, raidId, clickingUserId, {
        now: options.now,
        randomFn: options.randomFn,
      });
      const frameNote = spoils.mythicFrameDrop
        ? `\n✦ **EXCLUSIVE MYTHIC FRAME DROP:** **${spoils.mythicFrameDrop.frameName}** added to your Frame Vault!`
        : "";
      return {
        ok: false, // Send crisp celebratory ephemeral confirmation so the main Raid Poster stays visible for all other raiders to claim too!
        ephemeralMessage: `✦ **Raid Spoils Claimed (Rank #${spoils.rank} · ${Math.round(spoils.sharePct)}% DMG):** +${spoils.gold} Gold · +${spoils.inkEssence} Ink Essence${spoils.tickets > 0 ? ` · +${spoils.tickets} Drop Ticket` : ""}${frameNote}`,
      };
    }

    if (action === "spawn") {
      const reply = await handleRaidCommand(db, guildId, clickingUserId, "spawn", options);
      return { ok: true, reply };
    }

    return { ok: false, ephemeralMessage: "Unknown raid action." };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

import { EmbedBuilder } from "discord.js";
import { CHARACTERS, getCharacterById } from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
import {
  type CardBountyRecord,
  cancelCardBountyTx,
  createCardBountyTx,
  findMatchingOpenBountiesForCard,
  fulfillCardBountyTx,
  getCardLegacyProfile,
  listDuelWantedChampions,
  listOpenCardBounties,
  signCardAutographTx,
} from "./bountyLegacyService";
import {
  renderCardLegacyCertificatePng,
  renderWantedPosterPng,
} from "./bountyLegacyRenderer";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
} from "./discordHandlers";
import {
  EconomyError,
  getCardByCode,
  getEffectiveRosterConfig,
  getFullState,
  getLatestCardForUser,
} from "./economyService";
import { draftDuelSquad, getDuelProfile } from "./gameplayService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";

export const BOUNTY_CLAIM_BUTTON_PREFIX = "kgr_bounty";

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

function fmtMention(userId: string): string {
  return /^\d{15,22}$/.test(userId) ? `<@${userId}>` : `**${userId}**`;
}

function formatBountyConditions(b: CardBountyRecord): string {
  const parts: string[] = [];
  if (b.maxPrint !== null) parts.push(`≤#${b.maxPrint}`);
  if (b.minStars > 1) parts.push(`${b.minStars}★+`);
  return parts.length > 0 ? ` (${parts.join(" · ")})` : "";
}

function matchCharacterForBounty(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const exact = CHARACTERS.find(
    (c) =>
      c.name.toLowerCase() === q ||
      c.shortName.toLowerCase() === q ||
      c.id.toLowerCase() === q
  );
  if (exact) return exact;
  const starts = CHARACTERS.filter(
    (c) =>
      c.name.toLowerCase().startsWith(q) ||
      c.shortName.toLowerCase().startsWith(q)
  );
  if (starts.length > 0) return starts[0];
  const contains = CHARACTERS.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.series.toLowerCase().includes(q)
  );
  return contains[0] ?? null;
}

function parseGoldAmountToken(tok: string): number | null {
  const cleaned = tok.trim().toLowerCase().replace(/,/g, "");
  const m = cleaned.match(/^(\d+(?:\.\d+)?)(k|g|gold)?$/);
  if (!m) return null;
  const base = Number.parseFloat(m[1]);
  if (!Number.isFinite(base) || base <= 0) return null;
  if (m[2] === "k") return Math.round(base * 1000);
  return Math.round(base);
}

// ===========================================================================
// 1. PLAYER-FUNDED BOUNTY BOARD (kbounty / kbounties / /bounty)
// ===========================================================================

export function handleBountyCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  options: { now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const trimmed = rawArgs.trim();
  const parts = trimmed.split(/\s+/).filter(Boolean);
  const sub = (parts[0] ?? "").toLowerCase();

  // `kbounty` (no args) -> Open Server Bounty Board
  if (!trimmed || sub === "list" || sub === "board" || sub === "top") {
    const bounties = listOpenCardBounties(db, { limit: 12, now });
    const state = getFullState(db, userId, now);
    const claimableButtons: DiscordButtonSpec[] = [];

    const rows =
      bounties.length === 0
        ? "*No open bounties yet. Post one with `kbounty <character> <gold> [#maxprint] [5*]`!*"
        : bounties
            .map((b, i) => {
              // Check if viewer owns an unlocked matching card right now!
              const match =
                b.posterId !== userId
                  ? state.cards.find(
                      (c) =>
                        !c.isLocked &&
                        c.characterId === b.characterId &&
                        (b.maxPrint === null || c.printNumber <= b.maxPrint) &&
                        c.stars >= b.minStars
                    )
                  : undefined;
              if (match && claimableButtons.length < 3) {
                claimableButtons.push({
                  customId: `${BOUNTY_CLAIM_BUTTON_PREFIX}:${userId}:${b.id}:${match.code}`,
                  label: `Turn In ${b.characterName.slice(0, 16)} [${match.code}] (+${b.rewardGold.toLocaleString()}g)`,
                  disabled: false,
                  style: "success",
                });
              }
              const matchTag = match ? ` · **YOU HAVE \`[${match.code}]\`!**` : "";
              return `\`${b.id}\` **${b.characterName}**${formatBountyConditions(b)} — **${b.rewardGold.toLocaleString()}g** · by ${fmtMention(b.posterId)}${matchTag}`;
            })
            .join("\n");

    const embed = new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle("Escrow Bounty Board")
      .setDescription(rows)
      .setFooter({
        text: "Post: kbounty <character> <gold> [#20] [5*] · Claim: kbounty claim <id> <code> · Cancel: kbounty cancel <id>",
      });

    return {
      embed,
      buttons: claimableButtons.length > 0 ? claimableButtons : undefined,
    };
  }

  // `kbounty mine`
  if (sub === "mine" || sub === "my") {
    const mine = listOpenCardBounties(db, { posterId: userId, limit: 10, now });
    const rows =
      mine.length === 0
        ? "*You have no open bounties.*"
        : mine
            .map(
              (b) =>
                `\`${b.id}\` **${b.characterName}**${formatBountyConditions(b)} — **${b.rewardGold.toLocaleString()}g** in escrow`
            )
            .join("\n");
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle("Your Open Bounties")
        .setDescription(rows)
        .setFooter({ text: "Cancel anytime for 100% Gold refund: kbounty cancel <id>" }),
    };
  }

  // `kbounty cancel <bountyId>`
  if (sub === "cancel" || sub === "remove" || sub === "rm") {
    const id = parts[1];
    if (!id) {
      return errReply("Missing Bounty ID", "Use `kbounty cancel <bountyId>` (e.g. `kbounty cancel bty_a1b2c3`).");
    }
    try {
      const cancelled = cancelCardBountyTx(db, userId, id, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_MINT)
          .setTitle("Bounty Cancelled")
          .setDescription(
            `Refunded **${cancelled.rewardGold.toLocaleString()}g** from escrow for **${cancelled.characterName}** (\`${cancelled.id}\`).`
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Bounty Error", err.message);
      throw err;
    }
  }

  // `kbounty claim <bountyId> <cardCode>`
  if (sub === "claim" || sub === "turnin" || sub === "fulfill") {
    const bountyId = parts[1];
    const cardCode = parts[2];
    if (!bountyId || !cardCode) {
      return errReply("Invalid Syntax", "Use `kbounty claim <bountyId> <cardCode>`.");
    }
    try {
      const res = fulfillCardBountyTx(db, userId, bountyId, cardCode, now);
      return {
        embed: new EmbedBuilder()
          .setColor(COLOR_MINT)
          .setTitle("Bounty Claimed!")
          .setDescription(
            [
              `${fmtMention(res.hunterId)} turned in **${res.bounty.characterName}** \`[${res.card.code}]\` (#${res.card.printNumber} · ${res.card.stars}★) to ${fmtMention(res.posterId)}!`,
              `Payout: **+${res.rewardGold.toLocaleString()} Gold** transferred instantly from escrow.`,
            ].join("\n")
          ),
      };
    } catch (err) {
      if (err instanceof EconomyError) return errReply("Bounty Claim Failed", err.message);
      throw err;
    }
  }

  // Otherwise: Post a new Bounty! `kbounty <character...> <gold> [maxprint:N|#N|<=N] [minstars:N|N*]`
  let rewardGold: number | null = null;
  let maxPrint: number | null = null;
  let minStars = 1;
  const charTokens: string[] = [];

  for (const tok of parts) {
    const low = tok.toLowerCase();
    const mpMatch =
      low.match(/^(?:maxprint|print|max|p)[:=](\d+)$/) ??
      low.match(/^(?:<=|#)(\d+)$/);
    if (mpMatch) {
      maxPrint = Number.parseInt(mpMatch[1], 10);
      continue;
    }
    const starMatch =
      low.match(/^(?:minstars|stars|s)[:=]([1-5])$/) ??
      low.match(/^([1-5])(?:\*|★|star|stars)$/);
    if (starMatch) {
      minStars = Number.parseInt(starMatch[1], 10);
      continue;
    }
    if (rewardGold === null) {
      const parsedGold = parseGoldAmountToken(tok);
      if (parsedGold !== null && parsedGold >= 100) {
        rewardGold = parsedGold;
        continue;
      }
    }
    charTokens.push(tok);
  }

  const charQuery = charTokens.join(" ").trim();
  if (!charQuery || rewardGold === null) {
    return errReply(
      "Invalid Bounty Syntax",
      "Use `kbounty <character> <gold> [#maxprint] [5*]`\nExample: `kbounty mahoraga 15000 #20` or `kbounty kashimo 5000 5*`"
    );
  }

  const ch = matchCharacterForBounty(charQuery);
  if (!ch) {
    return errReply("Character Not Found", `No character matching \`${charQuery}\` found in KAGERA.`);
  }

  try {
    const created = createCardBountyTx(db, userId, {
      characterId: ch.id,
      rewardGold,
      maxPrint,
      minStars,
      now,
    });
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_GOLD)
        .setTitle(`Bounty Posted · ${created.id}`)
        .setDescription(
          [
            `**Target:** **${created.characterName}** (${created.series})${formatBountyConditions(created)}`,
            `**Escrow Reward:** **${created.rewardGold.toLocaleString()} Gold** locked for 14 days`,
            `Anyone who drops or owns a matching card can claim instantly with \`kbounty claim ${created.id} <code>\`.`,
          ].join("\n")
        ),
    };
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Could Not Post Bounty", err.message);
    throw err;
  }
}

export function handleBountyActionButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== BOUNTY_CLAIM_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Bounty button." };
  }
  const [, ownerId, bountyId, cardCode] = parts;
  if (ownerId !== clickingUserId) {
    return { ok: false, ephemeralMessage: "Run `kbounty` yourself to turn in your own matching cards." };
  }
  try {
    const res = fulfillCardBountyTx(db, clickingUserId, bountyId, cardCode, now);
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(COLOR_MINT)
          .setTitle("Bounty Claimed!")
          .setDescription(
            [
              `${fmtMention(res.hunterId)} turned in **${res.bounty.characterName}** \`[${res.card.code}]\` (#${res.card.printNumber} · ${res.card.stars}★) to ${fmtMention(res.posterId)}!`,
              `Payout: **+${res.rewardGold.toLocaleString()} Gold** transferred instantly from escrow.`,
            ].join("\n")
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

/** Concise 1-line drop alert when a claimed card matches an open server bounty! */
export function buildBountyMatchAlertLine(
  db: KageraDatabase,
  card: { code: string; characterId: string; printNumber: number; stars: number; ownerId?: string },
  now: number = Date.now()
): string | null {
  const matches = findMatchingOpenBountiesForCard(db, card, now);
  if (matches.length === 0) return null;
  const top = matches[0];
  return `🎯 **BOUNTY MATCH!** ${fmtMention(top.posterId)} is paying **${top.rewardGold.toLocaleString()}g** for this card — run \`kbounty claim ${top.id} ${card.code}\`!`;
}

// ===========================================================================
// 2. LIVING CARD LEGACY & PERMANENT AUTOGRAPHS (klegacy / ksign)
// ===========================================================================

export async function handleLegacyCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  options: {
    now?: number;
    allowRemoteAutoFetch?: boolean;
    resolveDisplayName?: (uid: string) => string;
  } = {}
): Promise<DiscordCommandReply> {
  let code = rawArgs.trim().split(/\s+/)[0] ?? "";
  if (!code) {
    const latest = getLatestCardForUser(db, userId);
    if (!latest) {
      return errReply("No Cards Found", "Specify a card code (`klegacy <code>`) or claim a card first.");
    }
    code = latest.card.code;
  }

  const lookup = getCardByCode(db, code);
  const legacy = getCardLegacyProfile(db, code);
  if (!lookup || !legacy) {
    return errReply("Card Not Found", `No card with code \`[${code}]\` exists in the archive.`);
  }

  const { card, ownerId, wishlistCount } = lookup;
  const ch = getCharacterById(card.characterId);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, ownerId);
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    card.characterId,
    rosterArtUrls,
    rosterArtCrops,
    card.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const nameFor = (uid: string | null | undefined) => {
    if (!uid) return "Archive";
    if (options.resolveDisplayName) return options.resolveDisplayName(uid);
    return `Collector #${uid.slice(-4)}`;
  };

  const png = await renderCardLegacyCertificatePng({
    card,
    legacy,
    ownerName: nameFor(ownerId),
    dropperName: nameFor(card.droppedBy ?? ownerId),
    autographAuthorName: legacy.autographBy ? nameFor(legacy.autographBy) : null,
    wishlistCount,
    artwork: resolved.artwork,
    crop: resolved.crop,
  });
  const filename = `kagera-legacy-${card.code}.png`;

  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(`Card Legacy · ${ch.name} [${card.code}]`)
    .setDescription(
      [
        `Grade **${legacy.provenanceGrade}** · **${legacy.duelWins}W–${legacy.duelLosses}L** (${legacy.duelKos} KOs) · **${legacy.tradeCount}** Transfers`,
        legacy.autographText ? `Autograph: *"${legacy.autographText}"*` : `Use \`ksign ${card.code} <note>\` if you are the Original Dropper.`,
      ].join("\n")
    )
    .setImage(`attachment://${filename}`);

  return {
    embed,
    attachment: { buffer: png, filename },
  };
}

export async function handleSignCommand(
  db: KageraDatabase,
  userId: string,
  rawArgs: string = "",
  options: {
    now?: number;
    allowRemoteAutoFetch?: boolean;
    resolveDisplayName?: (uid: string) => string;
  } = {}
): Promise<DiscordCommandReply> {
  const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
  const code = parts[0] ?? "";
  const message = parts.slice(1).join(" ").trim();
  if (!code || !message) {
    return errReply(
      "Invalid Syntax",
      "Use `ksign <code> <short message>` to permanently autograph a card you originally dropped."
    );
  }

  try {
    const signed = signCardAutographTx(db, userId, code, message, options.now ?? Date.now());
    const reply = await handleLegacyCommand(db, userId, signed.cardCode, options);
    reply.embed.setTitle(`Autograph Etched · [${signed.cardCode}]`);
    return reply;
  } catch (err) {
    if (err instanceof EconomyError) return errReply("Autograph Error", err.message);
    throw err;
  }
}

// ===========================================================================
// 3. "WANTED: UNDEFEATED" CHAMPION BOARD (kwanted / /wanted)
// ===========================================================================

export async function handleWantedCommand(
  db: KageraDatabase,
  userId: string,
  options: {
    now?: number;
    allowRemoteAutoFetch?: boolean;
    resolveDisplayName?: (uid: string) => string;
  } = {}
): Promise<DiscordCommandReply> {
  const wanted = listDuelWantedChampions(db, 10);
  if (wanted.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLOR_CRIMSON)
        .setTitle("WANTED · Undefeated Arena Champions")
        .setDescription(
          [
            "*No active WANTED champions right now.*",
            "Win **5 duels in a row** (`kduel`) to trigger a server-funded **500g+ WANTED Bounty** on your head!",
          ].join("\n")
        ),
    };
  }

  const top = wanted[0];
  const topProfile = getDuelProfile(db, top.userId, options.now);
  let aceCard = null;
  try {
    const squad = draftDuelSquad(db, top.userId, "3v3", options.now);
    aceCard = squad.sort((a, b) => computeCardStats(b).effort - computeCardStats(a).effort)[0] ?? null;
  } catch {
    aceCard = getFullState(db, top.userId, options.now).cards[0] ?? null;
  }

  let aceArtwork = null;
  let aceCrop = undefined;
  if (aceCard) {
    const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, top.userId);
    const loaded = await resolveAndLoadServerCardArtwork(
      db,
      aceCard.characterId,
      rosterArtUrls,
      rosterArtCrops,
      aceCard.customPortraitUrl,
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
    aceArtwork = loaded.artwork;
    aceCrop = loaded.crop;
  }

  const champName = options.resolveDisplayName
    ? options.resolveDisplayName(top.userId)
    : `Collector #${top.userId.slice(-4)}`;

  const png = await renderWantedPosterPng({
    champion: top,
    championName: champName,
    championRating: topProfile.rating,
    championRankName: topProfile.rankTier.name,
    aceCard,
    aceArtwork,
    aceCrop,
    totalWantedCount: wanted.length,
  });
  const filename = "kagera-wanted-champion.png";

  const rows = wanted
    .map(
      (w, idx) =>
        `\`#${idx + 1}\` ${fmtMention(w.userId)} — **${w.bountyGold.toLocaleString()}g Bounty** · **${w.streakCount}-Win Streak**`
    )
    .join("\n");

  const embed = new EmbedBuilder()
    .setColor(COLOR_CRIMSON)
    .setTitle("WANTED · Undefeated Arena Champions")
    .setDescription(
      [
        rows,
        "",
        "Beat any WANTED champion in a PvP `kduel @player` to **DETHRONE** them and claim their Gold bounty!",
      ].join("\n")
    )
    .setImage(`attachment://${filename}`);

  return {
    embed,
    attachment: { buffer: png, filename },
  };
}

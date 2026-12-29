import { EmbedBuilder } from "discord.js";
import { renderSingleCardPng } from "../render";
import { getCharacterById } from "../web/data/characters";
import { AURAS, getFrameById, getMorphById } from "../web/data/cosmetics";
import { computeCardStats } from "../web/engine/cardStats";
import { getCardGlowById } from "../web/engine/cardGlows";
import { getStarUpgradeCost } from "../web/engine/economy";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
} from "./discordHandlers";
import { handleAwakenCommand } from "./discordHypeEventsHandlers";
import { handleMorphCommand } from "./discordSocialHandlers";
import {
  CLAN_WAR_PRIZES,
  SEASON_PASS_MAX_TIER,
  SEASON_PASS_TIERS,
  SEASON_XP_SOURCES,
  awardSeasonPassXpTx,
  claimSeasonPassRewardsTx,
  getClanWarSnapshot,
  getUserSeasonPassSnapshot,
  markUserForgeVisited,
  recordClanWarPointsTx,
} from "./economyProgressionService";
import {
  EconomyError,
  getCardByCode,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
  getFullState,
  getLatestCardForUser,
  upgradeCardStarTx,
} from "./economyService";
import { inspectCardAwakening } from "./hypeEventsService";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import { setCardLockTx } from "./socialService";

export const FORGE_ACTION_BUTTON_PREFIX = "kgr_forge";
export const PASS_ACTION_BUTTON_PREFIX = "kgr_pass";

const COLOR_OBSIDIAN = 0x1a1d26;
const COLOR_GOLD = 0xe6c267;
const COLOR_MINT = 0x4cc99b;
const COLOR_CRIMSON = 0xd9485b;

function errReply(title: string, description: string): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(COLOR_CRIMSON)
      .setTitle(title)
      .setDescription(description),
  };
}

function formatMention(userId: string): string {
  return /^\d{15,22}$/.test(userId) ? `<@${userId}>` : `**${userId}**`;
}

function buildBar(cur: number, max: number, width: number = 14): string {
  const ratio = Math.max(0, Math.min(1, max > 0 ? cur / max : 0));
  const filled = Math.round(ratio * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

// ===========================================================================
// 1. ALL-IN-ONE CARD FORGE PANEL (kforge [code] / /forge)
// ===========================================================================

export interface ForgeCommandOptions {
  now?: number;
  allowRemoteAutoFetch?: boolean;
  statusBanner?: string | null;
}

export async function handleForgeCommand(
  db: KageraDatabase,
  userId: string,
  rawCode?: string | null,
  options: ForgeCommandOptions = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  markUserForgeVisited(db, userId, now);

  const requested = rawCode?.trim();
  const lookup = requested ? getCardByCode(db, requested) : getLatestCardForUser(db, userId);

  if (!lookup) {
    return errReply(
      "Card Forge",
      requested
        ? `No card found with code \`${requested}\`. Run \`kc\` to check your vault.`
        : "You don't own any cards yet. Drop your first card with `kd`."
    );
  }
  if (lookup.ownerId !== userId) {
    return errReply(
      "Card Forge",
      `You can only craft cards you own. Card \`[${lookup.card.code}]\` belongs to another collector.`
    );
  }

  const card = lookup.card;
  const ch = getCharacterById(card.characterId);
  const stats = computeCardStats(card);
  const state = getFullState(db, userId, now);
  const nextPolish = getStarUpgradeCost(card.stars);
  const isLimitedNoStars = Boolean(ch.limitedEdition?.hideStarsAndPrint);

  const frameDef =
    card.cosmetics.frame && card.cosmetics.frame !== "common_silver"
      ? getFrameById(card.cosmetics.frame)
      : null;
  const morphDef = getMorphById(card.cosmetics.morph ?? "default_silver");
  const auraDef =
    card.cosmetics.aura && card.cosmetics.aura !== "none"
      ? AURAS.find((a) => a.id === card.cosmetics.aura) ??
        getCardGlowById(card.cosmetics.aura) ??
        null
      : null;

  let awakenLine = "Requires 5★ · 5 Duel KOs · Bond Lv.3";
  try {
    const awk = inspectCardAwakening(db, userId, card.code);
    if (awk.isMaxTier) {
      awakenLine = `MYTHIC IV (MAX) · **${awk.targetAwakenedTitle}** (+30% Effort)`;
    } else if (awk.nextTier) {
      awakenLine = `Tier ${awk.currentTier}/4 → **${awk.nextTier.name}** (${awk.nextTier.ticketCost}t · ${Math.round(awk.nextTier.successRate * 100)}%)`;
    }
  } catch {
    // Graceful fallback
  }

  const ownedFramesCount = state.cosmeticInstances.filter(
    (ci) => ci.type === "frame" && !ci.equippedCardCode
  ).length;

  const polishLine = isLimitedNoStars
    ? "Limited Edition (Fixed)"
    : nextPolish
      ? `${"★".repeat(card.stars)}${"☆".repeat(5 - card.stars)} → **${nextPolish.toStars}★** (${nextPolish.gold}g · ${nextPolish.dustQty} ${nextPolish.fromStars}★ Dust${nextPolish.inkEssence > 0 ? ` · ${nextPolish.inkEssence} Ink` : ""})`
      : `${"★".repeat(5)} **MAX QUALITY** (${card.isNaturalMint ? "Natural Mint" : "Polished Mint"})`;

  const lines: string[] = [];
  if (options.statusBanner) {
    lines.push(options.statusBanner, "");
  }
  lines.push(
    `**Card:** **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${ch.series}`,
    `**Effort:** **${stats.effort}** · **Condition:** ${polishLine}`,
    `**Awakening:** ${awakenLine}`,
    `**Cosmetics:** Frame **${frameDef ? frameDef.name : "None"}** · Morph **${morphDef.name}** · Glow/Aura **${auraDef ? auraDef.name : "None"}**`,
    `**Vault Lock:** ${card.isLocked ? "Locked" : "Unlocked"} · **Free Frames in Vault:** ${ownedFramesCount} · **Glass Stars:** ${state.inventory.glass_star_entity}`
  );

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
  const isWishlisted = Boolean(
    db
      .prepare(`SELECT 1 FROM user_wishlists WHERE user_id = ? AND character_id = ?`)
      .get(userId, card.characterId)
  );
  const pngBuffer = await renderSingleCardPng({
    card,
    wishlistCount,
    isWishlisted,
    artwork: resolved.artwork,
    crop: resolved.crop,
    timeSec: 1.35,
  });

  const filename = `kagera-forge-${card.code}.png`;
  const embed = new EmbedBuilder()
    .setColor(COLOR_GOLD)
    .setTitle(`Card Forge · ${ch.name} [${card.code}]`)
    .setDescription(lines.join("\n"))
    .setImage(`attachment://${filename}`)
    .setFooter({
      text: `Craft faster: kuseframe ${card.code} · kdye ${card.code} · kaura ${card.code} · klist ${card.code} <price>`,
    });

  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${FORGE_ACTION_BUTTON_PREFIX}:polish:${userId}:${card.code}`,
      label: nextPolish && !isLimitedNoStars ? `Polish to ${nextPolish.toStars}★` : "5★ Maxed",
      disabled: !nextPolish || isLimitedNoStars,
      style: "success",
    },
    {
      customId: `${FORGE_ACTION_BUTTON_PREFIX}:morph:${userId}:${card.code}`,
      label: "Roll Morph",
      disabled: false,
      style: "primary",
    },
    {
      customId: `${FORGE_ACTION_BUTTON_PREFIX}:awaken:${userId}:${card.code}`,
      label: "Awaken",
      disabled: false,
      style: "danger",
    },
    {
      customId: `${FORGE_ACTION_BUTTON_PREFIX}:lock:${userId}:${card.code}`,
      label: card.isLocked ? "Unlock Card" : "Lock Card",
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

export async function handleForgeActionButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  options: ForgeCommandOptions = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== FORGE_ACTION_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Card Forge button." };
  }
  const [, action, ownerId, code] = parts;
  if (ownerId !== clickerUserId) {
    return { ok: false, ephemeralMessage: `Run \`kforge ${code}\` on your own cards.` };
  }
  const now = options.now ?? Date.now();

  try {
    if (action === "polish") {
      const res = upgradeCardStarTx(db, ownerId, code, now);
      awardSeasonPassXpTx(db, ownerId, SEASON_XP_SOURCES.craft, now);
      recordClanWarPointsTx(db, ownerId, "craft", 50, now);
      const reply = await handleForgeCommand(db, ownerId, code, {
        ...options,
        now,
        statusBanner: `Polished \`[${res.card.code}]\` to **${res.card.stars}★** (+${SEASON_XP_SOURCES.craft} Season XP).`,
      });
      return { ok: true, reply };
    }

    if (action === "lock") {
      const existing = getCardByCode(db, code);
      if (!existing || existing.ownerId !== ownerId) {
        return { ok: false, ephemeralMessage: `Card \`[${code}]\` not found in your vault.` };
      }
      const nextLocked = !existing.card.isLocked;
      setCardLockTx(db, ownerId, code, nextLocked, now);
      const reply = await handleForgeCommand(db, ownerId, code, {
        ...options,
        now,
        statusBanner: nextLocked
          ? `Card \`[${code}]\` is now **Locked** (protected from burn, trade & market).`
          : `Card \`[${code}]\` is now **Unlocked**.`,
      });
      return { ok: true, reply };
    }

    if (action === "morph") {
      const reply = await handleMorphCommand(db, ownerId, code, "", {
        now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
      if (reply.ephemeral) {
        return {
          ok: false,
          ephemeralMessage: reply.embed.toJSON().description ?? "Cannot roll Morph right now.",
        };
      }
      awardSeasonPassXpTx(db, ownerId, SEASON_XP_SOURCES.craft, now);
      recordClanWarPointsTx(db, ownerId, "craft", 35, now);
      return { ok: true, reply };
    }

    if (action === "awaken") {
      const reply = await handleAwakenCommand(db, ownerId, code, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
      if (reply.ephemeral) {
        return {
          ok: false,
          ephemeralMessage: reply.embed.toJSON().description ?? "Cannot open Awakening right now.",
        };
      }
      return { ok: true, reply };
    }

    return { ok: false, ephemeralMessage: "Unknown Card Forge action." };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

// ===========================================================================
// 2. 30-TIER COLLECTOR SEASON PASS (kpass / /pass) — ZERO TICKET INFLATION
// ===========================================================================

export function handleSeasonPassCommand(
  db: KageraDatabase,
  userId: string,
  options: { page?: number; now?: number; banner?: string | null } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const snap = getUserSeasonPassSnapshot(db, userId, now);
  const page = Math.max(
    1,
    Math.min(3, options.page ?? Math.max(1, Math.ceil(Math.max(1, snap.currentTier) / 10)))
  );
  const startTier = (page - 1) * 10 + 1;
  const endTier = page * 10;
  const claimedSet = new Set(snap.claimedTiers);

  const tierLines = SEASON_PASS_TIERS.slice(startTier - 1, endTier).map((t) => {
    const stateTag = claimedSet.has(t.tier)
      ? "`[CLAIMED]`"
      : t.tier <= snap.currentTier
        ? "`[READY]`"
        : "`[LOCKED]`";
    const highlight = t.tier === 30 || t.tier === 15 || t.tier % 5 === 0 ? "**" : "";
    return `${stateTag} ${highlight}Tier ${String(t.tier).padStart(2, "0")}${highlight} — ${t.summary}`;
  });

  const endsUnix = Math.floor(snap.meta.endsAt / 1000);
  const header: string[] = [];
  if (options.banner) {
    header.push(options.banner, "");
  }
  header.push(
    `**Tier ${snap.currentTier}/${SEASON_PASS_MAX_TIER}** · \`${buildBar(snap.xpIntoTier, snap.xpPerTier, 14)}\` (${snap.xpIntoTier}/${snap.xpPerTier} XP · Total **${snap.xp.toLocaleString()} XP**)`,
    `Season Ends: <t:${endsUnix}:R> · Ready to Claim: **${snap.claimableTiers.length}**${snap.rank ? ` · Rank **#${snap.rank}**` : ""}`,
    "",
    `**Track · Tiers ${startTier}–${endTier}**`,
    ...tierLines
  );

  const embed = new EmbedBuilder()
    .setColor(snap.claimableTiers.length > 0 ? COLOR_MINT : COLOR_GOLD)
    .setTitle(`Collector Season Pass · ${snap.meta.title}`)
    .setDescription(header.join("\n"))
    .setFooter({
      text: "Earn XP via kd, kwork, kforge, kmorph, kmarket, kdaily & kcrown · Cosmetic & Effort Rewards Only (0 Tickets)",
    });

  const buttons: DiscordButtonSpec[] = [
    {
      customId: `${PASS_ACTION_BUTTON_PREFIX}:claim:${userId}:${page}`,
      label:
        snap.claimableTiers.length > 0
          ? `Claim Ready Rewards (${snap.claimableTiers.length})`
          : "All Reached Claimed",
      disabled: snap.claimableTiers.length === 0,
      style: snap.claimableTiers.length > 0 ? "success" : "secondary",
    },
    {
      customId: `${PASS_ACTION_BUTTON_PREFIX}:page:${userId}:1`,
      label: "Tiers 1–10",
      disabled: page === 1,
      style: page === 1 ? "primary" : "secondary",
    },
    {
      customId: `${PASS_ACTION_BUTTON_PREFIX}:page:${userId}:2`,
      label: "Tiers 11–20",
      disabled: page === 2,
      style: page === 2 ? "primary" : "secondary",
    },
    {
      customId: `${PASS_ACTION_BUTTON_PREFIX}:page:${userId}:3`,
      label: "Tiers 21–30",
      disabled: page === 3,
      style: page === 3 ? "primary" : "secondary",
    },
  ];

  return { embed, buttons };
}

export function handleSeasonPassButton(
  db: KageraDatabase,
  clickerUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== PASS_ACTION_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Season Pass button." };
  }
  const [, action, ownerId, pageStr] = parts;
  if (ownerId !== clickerUserId) {
    return { ok: false, ephemeralMessage: "Run `kpass` to view and claim your own Season Pass." };
  }
  const page = Number.parseInt(pageStr, 10) || 1;

  if (action === "page") {
    return { ok: true, reply: handleSeasonPassCommand(db, ownerId, { page, now }) };
  }

  if (action === "claim") {
    const res = claimSeasonPassRewardsTx(db, ownerId, { now });
    if (res.claimedTiers.length === 0) {
      return { ok: false, ephemeralMessage: "No Season Pass rewards ready to claim yet." };
    }
    const loot: string[] = [];
    if (res.totalGold > 0) loot.push(`**+${res.totalGold.toLocaleString()} Gold**`);
    if (res.totalInkEssence > 0) loot.push(`**+${res.totalInkEssence} Ink Essence**`);
    if (res.totalDust4 > 0) loot.push(`**+${res.totalDust4} 4★ Dust**`);
    if (res.totalGlassStars > 0) {
      loot.push(`**+${res.totalGlassStars} Glass Star${res.totalGlassStars === 1 ? "" : "s"}**`);
    }
    if (res.titlesUnlocked.length > 0) {
      loot.push(`Titles: *${res.titlesUnlocked.join(", ")}*`);
    }
    if (res.mythicFrameAwarded) {
      loot.push(`Crown Mythic Frame: **${res.mythicFrameAwarded.frameName}**`);
    }
    const banner = `Claimed **${res.claimedTiers.length}** tier${res.claimedTiers.length === 1 ? "" : "s"}: ${loot.join(" · ")}`;
    return { ok: true, reply: handleSeasonPassCommand(db, ownerId, { page, now, banner }) };
  }

  return { ok: false, ephemeralMessage: "Unknown Season Pass action." };
}

// ===========================================================================
// 3. EFFORT-DRIVEN WEEKLY CLAN WARS (kclan war)
// ===========================================================================

export function handleClanWarCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DiscordCommandReply {
  const snap = getClanWarSnapshot(db, userId, now);
  const lines: string[] = [
    `Cycle: **${snap.weekKey}** · Settles <t:${snap.nextResetUnix}:R>`,
    "",
  ];

  if (snap.standings.length === 0) {
    lines.push(
      "**Weekly Standings**",
      "*No Clan War points recorded yet this week. Run `kwork`, `kd`, `kforge`, `kduel`, or `kcrown` to score for your House.*"
    );
  } else {
    lines.push("**Weekly House Standings**");
    for (const row of snap.standings) {
      lines.push(
        `**#${row.rank}** **[${row.tag}] ${row.name}** — **${row.totalPts.toLocaleString()} pts**\n↳ Effort ${row.effortPts} · Drops ${row.dropPts} · Craft ${row.craftPts} · Battle ${row.battlePts} · Crown ${row.crownPts}`
      );
    }
  }

  if (snap.userClanStanding) {
    const s = snap.userClanStanding;
    const rankStr = s.rank > 0 ? `#${s.rank}` : "Unranked";
    lines.push(
      "",
      `**Your House:** **[${s.tag}] ${s.name}** (${rankStr} · **${s.totalPts.toLocaleString()} pts**)`
    );
    if (snap.userClanTopContributors.length > 0) {
      lines.push(
        `Top Contributors: ${snap.userClanTopContributors
          .map((c) => `${formatMention(c.userId)} (${c.pts})`)
          .join(" · ")}`
      );
    }
  }

  const [p1, p2, p3] = CLAN_WAR_PRIZES;
  lines.push(
    "",
    "**Weekly Payouts (Zero Ticket Inflation)**",
    `**1st** — +${p1.goldTreasury.toLocaleString()}g Treasury · +${p1.inkPerMember} Ink & ${p1.glassStarsPerMember} Glass Stars / active member · *${p1.memberTitle}*`,
    `**2nd** — +${p2.goldTreasury.toLocaleString()}g Treasury · +${p2.inkPerMember} Ink & ${p2.glassStarsPerMember} Glass Star / active member`,
    `**3rd** — +${p3.goldTreasury.toLocaleString()}g Treasury · +${p3.inkPerMember} Ink / active member`
  );

  if (snap.lastSettledWeekKey && snap.lastSettledPodium.length > 0) {
    lines.push(
      "",
      `**Last Week Champions (${snap.lastSettledWeekKey})**`,
      ...snap.lastSettledPodium.map(
        (p) => `#${p.rank} **[${p.clanTag}] ${p.clanName}** — ${p.totalPts.toLocaleString()} pts (${p.membersAwarded} active)`
      )
    );
  }

  return {
    embed: new EmbedBuilder()
      .setColor(COLOR_OBSIDIAN)
      .setTitle(`Weekly Collector Clan Wars · ${snap.weekKey}`)
      .setDescription(lines.join("\n"))
      .setFooter({
        text: "Score via Card Effort shifts (kwork), 4★–5★ Drops, Crafting/Awakening (kforge), Duels/Raids & Global Crown",
      }),
  };
}

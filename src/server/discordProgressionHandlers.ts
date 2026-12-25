import { EmbedBuilder } from "discord.js";
import { EVENT_BANNERS, PITY_SOFT_START, getEventBannerById } from "../web/data/banners";
import { CHARACTERS, getCharacterById } from "../web/data/characters";
import { ITEM_CATALOG_MAP, type ItemSlug } from "../web/engine/economy";
import type { KageraDatabase } from "./db";
import { getUserPrivacySettings } from "./codexProfileService";
import {
  EconomyError,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
  getFullState,
} from "./economyService";
import type { DiscordCommandReply, DiscordInteractiveButtonResult } from "./discordHandlers";
import { renderCollectorAlbumPng } from "./albumRenderer";
import {
  autoFillAlbumTx,
  claimCompletedQuestsTx,
  clearAlbumTx,
  dismantleDuplicateFramesTx,
  getFrameVaultSummary,
  getUserAlbumSlots,
  getUserBannerAndPity,
  getUserQuestsState,
  removeAlbumSlotTx,
  setAlbumSlotTx,
  setUserActiveBannerTx,
} from "./progressionService";
import { FRAME_RARITY_LABELS } from "../web/engine/frameGacha";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";

export const QUEST_CLAIM_BUTTON_PREFIX = "kagera_qclaim";
export const ALBUM_AUTOFILL_BUTTON_PREFIX = "kagera_albauto";
export const FRAME_DISMANTLE_BUTTON_PREFIX = "kagera_fdismantle";

const COLOR_CRIMSON = 0xd91b24;
const COLOR_GOLD = 0xf5c84c;
const COLOR_SUCCESS = 0x4cc99b;
const COLOR_ERROR = 0xd9485b;

function formatRewardLine(rewards: Readonly<Partial<Record<ItemSlug, number>>>): string {
  return (Object.entries(rewards) as Array<[ItemSlug, number]>)
    .filter(([, qty]) => qty > 0)
    .map(([slug, qty]) => `**+${qty.toLocaleString("en-US")}** ${ITEM_CATALOG_MAP[slug].shortName}`)
    .join(" · ");
}

function buildProgressBar(current: number, target: number, width: number = 10): string {
  const ratio = Math.max(0, Math.min(1, current / Math.max(1, target)));
  const filled = Math.round(ratio * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

// ---------------------------------------------------------------------------
// 1. /quests + Claim All Rewards Button
// ---------------------------------------------------------------------------

export function handleQuestsCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DiscordCommandReply {
  const quests = getUserQuestsState(db, userId, now);
  const daily = quests.filter((q) => q.quest.cadence === "daily");
  const weekly = quests.filter((q) => q.quest.cadence === "weekly");
  const claimableCount = quests.filter((q) => q.completed && !q.claimed).length;

  const formatQuestRow = (item: (typeof quests)[number]) => {
    const status = item.claimed
      ? "CLAIMED"
      : item.completed
        ? "READY TO CLAIM"
        : `${item.progress}/${item.quest.target}`;
    const bar = buildProgressBar(item.progress, item.quest.target, 8);
    return `**${item.quest.title}** — \`[${bar}]\` \`${status}\`\n${item.quest.description} · Rewards: ${formatRewardLine(item.quest.rewards)}`;
  };

  const embed = new EmbedBuilder()
    .setColor(claimableCount > 0 ? COLOR_GOLD : COLOR_CRIMSON)
    .setAuthor({ name: "✦ KAGERA // COLLECTOR QUESTS" })
    .setTitle(
      claimableCount > 0
        ? `Quests — ${claimableCount} Reward${claimableCount > 1 ? "s" : ""} Ready!`
        : "Daily & Weekly Collector Quests"
    )
    .setDescription(
      [
        "**Daily Quests (Reset 00:00 UTC)**",
        ...daily.map(formatQuestRow),
        "",
        "**Weekly Quests (Reset Monday 00:00 UTC)**",
        ...weekly.map(formatQuestRow),
      ].join("\n\n")
    )
    .setFooter({ text: "Progress tracks automatically from /drop, Claim, /work, /minigame & /burn" });

  return {
    embed,
    buttons: [
      {
        customId: `${QUEST_CLAIM_BUTTON_PREFIX}:${userId}`,
        label:
          claimableCount > 0
            ? `Claim ${claimableCount} Quest Reward${claimableCount > 1 ? "s" : ""}`
            : "No Rewards Ready",
        disabled: claimableCount === 0,
        style: claimableCount > 0 ? "success" : "secondary",
      },
    ],
  };
}

export function handleQuestClaimButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== QUEST_CLAIM_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid quest claim button." };
  }
  const ownerId = parts[1];
  if (ownerId !== clickingUserId) {
    return { ok: false, ephemeralMessage: "Only the collector who opened `/quests` can claim these rewards." };
  }

  const res = claimCompletedQuestsTx(db, clickingUserId, now);
  if (res.claimedQuests.length === 0) {
    return {
      ok: false,
      ephemeralMessage: "No completed quests are ready to claim yet.",
    };
  }

  const updated = handleQuestsCommand(db, clickingUserId, now);
  updated.embed
    .setColor(COLOR_SUCCESS)
    .setTitle(
      `Claimed ${res.claimedQuests.length} Quest${res.claimedQuests.length > 1 ? "s" : ""}!`
    )
    .setFooter({
      text: `Earned: ${formatRewardLine(res.totalRewards).replace(/\*\*/g, "")}`,
    });

  return { ok: true, reply: updated };
}

// ---------------------------------------------------------------------------
// 2. /banner (Event Rate-Up Banners + 5★ Natural Mint Pity)
// ---------------------------------------------------------------------------

export function handleBannerCommand(
  db: KageraDatabase,
  userId: string,
  selectBannerId?: string | null,
  now: number = Date.now()
): DiscordCommandReply {
  let state = getUserBannerAndPity(db, userId);
  let headline = `Active Banner: ${state.banner.name}`;

  if (selectBannerId && selectBannerId.trim()) {
    const rawQuery = selectBannerId.trim().toLowerCase();
    const matchedBanner =
      EVENT_BANNERS.find((b) => b.id.toLowerCase() === rawQuery) ??
      EVENT_BANNERS.find(
        (b) =>
          b.id.toLowerCase().includes(rawQuery) ||
          b.name.toLowerCase().includes(rawQuery) ||
          b.tagline.toLowerCase().includes(rawQuery)
      );
    try {
      state = setUserActiveBannerTx(db, userId, matchedBanner?.id ?? selectBannerId.trim(), now);
      headline = `Switched Banner to ${state.banner.name}`;
    } catch (err) {
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setTitle("Unknown Banner")
          .setDescription(err instanceof Error ? err.message : "Invalid banner ID."),
      };
    }
  }

  const pityBar = buildProgressBar(state.pityDropsSince5Star, state.hardPityTarget, 14);
  const featuredNames =
    state.banner.featuredCharacterIds.length > 0
      ? state.banner.featuredCharacterIds
          .map((id) => getCharacterById(id).name)
          .join(", ")
      : `All ${CHARACTERS.length.toLocaleString("en-US")} archive characters across Anime, Manga, Manhwa, Manhua, Ghibli & Comics — weighted by the 5-Tier Popularity Drop System (5% Ultra Popular · 11% Popular · 20% Moderate · 28% Unpopular · 36% Very Unpopular).`;

  const bannerList = EVENT_BANNERS.map((b) => {
    const activeTag = b.id === state.banner.id ? " **[ACTIVE]**" : "";
    return `• \`${b.id}\` — **${b.name}**${activeTag}\n  ${b.tagline}`;
  }).join("\n");

  const embed = new EmbedBuilder()
    .setColor(parseInt(state.banner.accentHex.replace("#", ""), 16) || COLOR_CRIMSON)
    .setAuthor({ name: "✦ KAGERA // EVENT BANNERS & 5★ PITY" })
    .setTitle(headline)
    .setDescription(
      [
        `**5★ Natural Mint Pity:** \`[${pityBar}]\` **${state.pityDropsSince5Star}/${state.hardPityTarget}** drops`,
        `Soft pity ramps at drop **#${PITY_SOFT_START}** · Guaranteed **5★ Natural Mint** in **${state.dropsUntilGuaranteed5Star}** drop(s).`,
        "",
        `**Featured Roster (${state.banner.featuredRatePerSlot > 0 ? `${Math.round(state.banner.featuredRatePerSlot * 100)}% Rate-Up` : "Standard"}):**`,
        featuredNames,
        "",
        "**Available Banners** *(switch via `/banner select:<id>`)*",
        bannerList,
      ].join("\n")
    )
    .setFooter({ text: "Your selected banner applies automatically to every /drop and k!d!" });

  return { embed };
}

// ---------------------------------------------------------------------------
// 3. /album (3×3 Collector Binder PNG)
// ---------------------------------------------------------------------------

export interface HandleAlbumOptions {
  action?: "view" | "set" | "remove" | "auto" | "clear";
  slot?: number;
  code?: string;
  targetUserId?: string;
  ownerDisplayName?: string;
  allowRemoteAutoFetch?: boolean;
  now?: number;
}

export async function handleAlbumCommand(
  db: KageraDatabase,
  invokerUserId: string,
  options: HandleAlbumOptions = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const action = options.action ?? "view";
  const targetUserId = action === "view" && options.targetUserId ? options.targetUserId : invokerUserId;
  const isSelf = targetUserId === invokerUserId;
  const privacy = getUserPrivacySettings(db, targetUserId);

  if (!isSelf && privacy.hideAlbum) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(COLOR_CRIMSON)
        .setTitle("🔒 Private Album")
        .setDescription(`<@${targetUserId}> has set their **Showcase Album** to private.`),
    };
  }

  let statusNote = "";
  try {
    if (action === "set") {
      setAlbumSlotTx(db, invokerUserId, options.slot ?? 1, options.code ?? "", "main", now);
      statusNote = `Placed card \`${(options.code ?? "").trim().toLowerCase()}\` into **Slot #${options.slot}**.`;
    } else if (action === "remove") {
      removeAlbumSlotTx(db, invokerUserId, options.slot ?? 1, "main", now);
      statusNote = `Cleared **Slot #${options.slot}** from your showcase album.`;
    } else if (action === "auto") {
      autoFillAlbumTx(db, invokerUserId, "main", now);
      statusNote = "Auto-filled all 9 slots with your highest-prestige cards!";
    } else if (action === "clear") {
      clearAlbumTx(db, invokerUserId, "main", now);
      statusNote = "Cleared all slots in your showcase album.";
    }
  } catch (err) {
    if (err instanceof EconomyError) {
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setTitle("Album Update Failed")
          .setDescription(err.message),
      };
    }
    throw err;
  }

  const slots = getUserAlbumSlots(db, targetUserId, "main", now);
  const fullState = getFullState(db, targetUserId, now);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, targetUserId);

  const renderSlots = await Promise.all(
    slots.map(async (slot) => {
      if (!slot.card) {
        return {
          slotNumber: slot.slotNumber,
          card: null,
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
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      return {
        slotNumber: slot.slotNumber,
        card: slot.card,
        wishlistCount: getCharacterWishlistCountFromDb(db, slot.card.characterId),
        isWishlisted: fullState.wishlistedCharacterIds.includes(slot.card.characterId),
        artwork: resolved.artwork,
        crop: resolved.crop,
      };
    })
  );

  const displayName = options.ownerDisplayName?.trim() || "Collector";
  const pngBuffer = await renderCollectorAlbumPng({
    ownerDisplayName: displayName,
    slots: renderSlots,
  });
  const filename = `kagera-album-${targetUserId}.png`;
  const filledCount = slots.filter((s) => s.card !== null).length;

  const embed = new EmbedBuilder()
    .setColor(COLOR_CRIMSON)
    .setAuthor({ name: "✦ KAGERA // 3×3 SHOWCASE ALBUM" })
    .setTitle(`${displayName}'s Collector Binder (${filledCount}/9)`)
    .setDescription(
      [
        statusNote,
        filledCount === 0
          ? "Your binder is empty! Run `/album auto` to auto-fill with your top 9 cards, or `/album set slot:1 code:<code>`."
          : "Customize slots anytime with `/album set`, `/album remove`, or `/album auto`.",
      ]
        .filter(Boolean)
        .join("\n\n")
    )
    .setImage(`attachment://${filename}`)
    .setFooter({
      text:
        isSelf && privacy.hideAlbum
          ? "🔒 Private · Others can't view your album"
          : "KAGERA COLLECTOR BINDER · Flex in #flex!",
    });

  const buttons =
    targetUserId === invokerUserId && fullState.cards.length > 0
      ? [
          {
            customId: `${ALBUM_AUTOFILL_BUTTON_PREFIX}:${invokerUserId}`,
            label: filledCount === 0 ? "Auto-Fill Top 9 Cards" : "Refresh Top 9 Auto-Fill",
            disabled: false,
            style: "primary" as const,
          },
        ]
      : undefined;

  return {
    ephemeral: isSelf && action === "view" && privacy.hideAlbum,
    embed,
    attachment: { buffer: pngBuffer, filename },
    buttons,
  };
}

export async function handleAlbumAutoFillButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: { ownerDisplayName?: string; allowRemoteAutoFetch?: boolean; now?: number } = {}
): Promise<DiscordInteractiveButtonResult> {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== ALBUM_AUTOFILL_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid album auto-fill button." };
  }
  const ownerId = parts[1];
  if (ownerId !== clickingUserId) {
    return { ok: false, ephemeralMessage: "Open your own `kalbum` or `/album` to auto-fill your binder." };
  }
  const reply = await handleAlbumCommand(db, clickingUserId, {
    action: "auto",
    ownerDisplayName: options.ownerDisplayName,
    allowRemoteAutoFetch: options.allowRemoteAutoFetch,
    now: options.now,
  });
  if (reply.ephemeral) {
    return {
      ok: false,
      ephemeralMessage: reply.embed.toJSON().description ?? "Could not auto-fill album.",
    };
  }
  return { ok: true, reply };
}

// ---------------------------------------------------------------------------
// 4. /frames & kframes — Frame Vault Codex + 1-Click Dismantle Spare Dupes
// ---------------------------------------------------------------------------

export function handleFramesVaultCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now(),
  statusBanner?: string
): DiscordCommandReply {
  const summary = getFrameVaultSummary(db, userId);
  const ownedEntries = summary.entries.filter((e) => e.totalOwned > 0);
  const missingEntries = summary.entries.filter((e) => e.totalOwned === 0);

  const ownedLines =
    ownedEntries.length > 0
      ? ownedEntries.map((e) => {
          const eqTag = e.equippedCount > 0 ? ` (${e.equippedCount} equipped)` : "";
          const spareTag =
            e.dismantleableIds.length > 0
              ? ` · **${e.dismantleableIds.length} spare**`
              : "";
          return `• **${e.name}** — \`×${e.totalOwned}\` *${FRAME_RARITY_LABELS[e.band]}*${eqTag}${spareTag}`;
        })
      : ["*No frames owned yet — invoke Sumi-e Frame Relics in `kshop frames`!*"];

  const missingPreview =
    missingEntries.length > 0
      ? `\n**Locked Codex (${missingEntries.length}):** ${missingEntries
          .slice(0, 8)
          .map((m) => `\`${m.name}\``)
          .join(" · ")}${missingEntries.length > 8 ? ` *+${missingEntries.length - 8} more*` : ""}`
      : "\n**Codex Complete!** You own every single Frame in KAGERA!";

  const salvageNote =
    summary.totalDismantleableCount > 0
      ? `\n**Spare Duplicates Ready to Dismantle:** **${summary.totalDismantleableCount}** → **+${summary.totalDismantleGold.toLocaleString()} Gold** · **+${summary.totalDismantleInk.toLocaleString()} Ink**\n*(Always preserves at least 1 copy of every style and never touches equipped frames.)*`
      : "\n*No spare duplicate frames to dismantle.*";

  const embed = new EmbedBuilder()
    .setColor(summary.totalDismantleableCount > 0 ? COLOR_GOLD : COLOR_CRIMSON)
    .setAuthor({ name: "✦ KAGERA // FRAME VAULT & CODEX" })
    .setTitle(
      `Frame Codex · ${summary.ownedDistinctCount}/${summary.totalCollectableCount} Unlocked (${summary.totalOwnedInstances} Total)`
    )
    .setDescription(
      [
        statusBanner ? `✅ ${statusBanner}\n` : null,
        ...ownedLines,
        missingPreview,
        salvageNote,
      ]
        .filter((line): line is string => line !== null)
        .join("\n")
    )
    .setFooter({
      text: "Equip any owned frame quickly with kuf <frame> (auto-targets your newest card!)",
    });

  return {
    embed,
    buttons: [
      {
        customId: `${FRAME_DISMANTLE_BUTTON_PREFIX}:${userId}`,
        label:
          summary.totalDismantleableCount > 0
            ? `Dismantle ${summary.totalDismantleableCount} Spare Dupes (+${summary.totalDismantleGold}G / +${summary.totalDismantleInk} Ink)`
            : "No Spare Dupes",
        disabled: summary.totalDismantleableCount === 0,
        style: summary.totalDismantleableCount > 0 ? "danger" : "secondary",
      },
    ],
  };
}

export function handleFrameDismantleButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== FRAME_DISMANTLE_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid frame dismantle button." };
  }
  const ownerId = parts[1];
  if (ownerId !== clickingUserId) {
    return {
      ok: false,
      ephemeralMessage: "Open your own `kframes` or `/frames` to dismantle your spare frames.",
    };
  }
  try {
    const res = dismantleDuplicateFramesTx(db, clickingUserId, now);
    const updated = handleFramesVaultCommand(
      db,
      clickingUserId,
      now,
      `Dismantled **${res.dismantledCount}** spare duplicate frame${res.dismantledCount === 1 ? "" : "s"} for **+${res.goldAwarded.toLocaleString()} Gold** & **+${res.inkAwarded.toLocaleString()} Ink Essence**!`
    );
    updated.embed.setColor(COLOR_SUCCESS);
    return { ok: true, reply: updated };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

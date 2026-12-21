import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs/promises";
import path from "node:path";
import {
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  drawArchitecturalMeter,
  drawKageraArtBookBackdrop,
  drawStarHairlineRule,
} from "./kageraEditorialTheme";
import {
  LEVEL_MILESTONES,
  type LevelTierDef,
  type LevelTierId,
  type MemberXpProfile,
  STARTER_LEVEL_TIER,
  formatVoiceDuration,
  totalXpForLevel,
} from "./levelService";
import { loadDiscordAvatarImage } from "./welcomeCardRenderer";

const RANKS_DIR = path.resolve(process.cwd(), "public", "ranks");
const cachedRankCrestImages = new Map<LevelTierId, Image | null>();

async function preloadRankCrestImages(): Promise<void> {
  for (const milestone of LEVEL_MILESTONES) {
    if (cachedRankCrestImages.has(milestone.id)) continue;
    try {
      const buf = await fs.readFile(path.join(RANKS_DIR, `tier_${milestone.id}.png`));
      cachedRankCrestImages.set(milestone.id, await loadImage(buf));
    } catch {
      cachedRankCrestImages.set(milestone.id, null);
    }
  }
}

// Mobile-First Vertical Portrait Dimensions (exact 2:3 phone ratio!)
export const RANK_CARD_W = 680;
export const RANK_CARD_H = 1020;
export const LEVELUP_CARD_W = 680;
export const LEVELUP_CARD_H = 1020;
export const TIERS_SHOWCASE_W = 720;
export const TIERS_SHOWCASE_H = 1080;

function truncateText(ctx: SKRSContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawReadingVeil(ctx: SKRSContext2D, W: number, H: number, startY: number): void {
  const veil = ctx.createLinearGradient(0, startY, 0, H);
  veil.addColorStop(0, "rgba(7, 13, 10, 0)");
  veil.addColorStop(0.18, "rgba(7, 13, 10, 0.74)");
  veil.addColorStop(0.9, "rgba(7, 13, 10, 0.84)");
  veil.addColorStop(1, "rgba(7, 13, 10, 0.45)");
  ctx.fillStyle = veil;
  ctx.fillRect(36, startY, W - 72, H - startY - 36);
}

export function drawTierEmblem(
  ctx: SKRSContext2D,
  tierId: LevelTierId,
  cx: number,
  cy: number,
  radius: number,
  options: { unlocked?: boolean; glow?: boolean } = {}
): void {
  const unlocked = options.unlocked ?? true;
  const tier = LEVEL_MILESTONES.find((m) => m.id === tierId) ?? STARTER_LEVEL_TIER;
  const primary = unlocked ? tier.colorHex : "#555B66";

  ctx.save();
  ctx.translate(cx, cy);

  if (options.glow && unlocked) {
    const aura = ctx.createRadialGradient(0, 0, radius * 0.2, 0, 0, radius * 1.4);
    aura.addColorStop(0, `${primary}44`);
    aura.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#0A100D";
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  const img = cachedRankCrestImages.get(tierId);
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, radius - 3, 0, Math.PI * 2);
    ctx.clip();
    if (!unlocked) ctx.globalAlpha = 0.35;
    const s = (radius - 3) * 2;
    ctx.drawImage(img, -s / 2, -s / 2, s, s);
    ctx.restore();
  }

  ctx.strokeStyle = primary;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawCircularAvatar(
  ctx: SKRSContext2D,
  avatar: Image | null,
  cx: number,
  cy: number,
  radius: number,
  accentHex: string,
  fallbackLetter: string
): void {
  ctx.save();
  ctx.fillStyle = "#0D1510";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  if (avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2);
    ctx.clip();
    const s = (radius - 4) * 2;
    ctx.drawImage(avatar, cx - s / 2, cy - s / 2, s, s);
    ctx.restore();
  } else {
    ctx.font = `700 ${Math.round(radius * 0.9)}px ${EDITORIAL_FONTS.serif}`;
    ctx.fillStyle = EDITORIAL_COLORS.ivory;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackLetter.toUpperCase(), cx, cy + 2);
  }

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(221, 208, 184, 0.34)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// ===========================================================================
// 1. RANK CARD — VERTICAL MOBILE PORTRAIT (680 × 1020)
// ===========================================================================

export interface RenderRankCardOptions {
  profile: MemberXpProfile;
  displayName: string;
  username: string;
  guildName: string;
  avatarUrl?: string | null;
  allowRemoteAvatar?: boolean;
}

export async function renderRankCardPng(options: RenderRankCardOptions): Promise<Buffer> {
  await preloadRankCrestImages();
  const { profile } = options;
  const { progress } = profile;
  const { tier } = progress;
  const W = RANK_CARD_W;
  const H = RANK_CARD_H;
  const padX = 56;
  const contentW = W - padX * 2;

  const avatar =
    options.allowRemoteAvatar && options.avatarUrl
      ? await loadDiscordAvatarImage(options.avatarUrl)
      : null;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });
  drawReadingVeil(ctx, W, H, 380);

  // Top Eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 13px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = tier.colorHex;
  ctx.fillText(`${options.guildName.toUpperCase()}  ·  PRESTIGE RANK`, W / 2, 62);
  ctx.restore();

  // Centered Avatar + Overlapping Tier Crest Medallion
  drawCircularAvatar(ctx, avatar, W / 2, 204, 96, tier.colorHex, options.displayName[0] || "K");
  drawTierEmblem(ctx, tier.id, W / 2 + 78, 272, 40, { unlocked: true, glow: true });

  // Name + Tier Title
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 38px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncateText(ctx, options.displayName, contentW), W / 2, 366);

  ctx.font = `600 16px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = tier.colorHex;
  ctx.fillText(`${tier.title.toUpperCase()}  ·  @${truncateText(ctx, options.username, 220)}`, W / 2, 398);
  ctx.restore();

  drawStarHairlineRule(ctx, padX, W - padX, 426);

  // Hero Level & Server Rank
  const halfW = contentW / 2;
  ctx.save();
  ctx.strokeStyle = "rgba(221, 208, 184, 0.2)";
  ctx.beginPath();
  ctx.moveTo(W / 2, 456);
  ctx.lineTo(W / 2, 536);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.font = `600 12px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
  ctx.fillText("CURRENT LEVEL", padX + halfW / 2, 470);
  ctx.fillText("SERVER RANK", padX + halfW + halfW / 2, 470);

  ctx.font = `700 44px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(`Lv.${progress.level}`, padX + halfW / 2, 524);

  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(`#${profile.rank}`, padX + halfW + halfW / 2, 524);
  ctx.restore();

  // XP Progress Meter
  ctx.save();
  ctx.textAlign = "left";
  ctx.font = `600 13px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.parchment;
  ctx.fillText(`PROGRESS TO LV.${progress.level + 1}`, padX, 594);

  ctx.textAlign = "right";
  ctx.font = `600 15px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(
    `${progress.currentLevelXp.toLocaleString()} / ${progress.nextLevelXp.toLocaleString()} XP`,
    W - padX,
    594
  );
  ctx.restore();

  drawArchitecturalMeter(ctx, padX, 614, contentW, Math.max(0, Math.min(1, progress.progressPct)), EDITORIAL_COLORS.vermilionRich, tier.colorHex);

  drawStarHairlineRule(ctx, padX, W - padX, 660);

  // Essential Activity Breakdown (Only the 4 key rows!)
  const nextMilestone = progress.nextMilestone;
  const rows = [
    { label: "Total XP", value: `${profile.xp.toLocaleString()} XP`, color: EDITORIAL_COLORS.gold },
    { label: "Chat Messages", value: profile.messagesCounted.toLocaleString(), color: EDITORIAL_COLORS.ivory },
    { label: "Voice Activity", value: formatVoiceDuration(profile.voiceMinutes), color: EDITORIAL_COLORS.mint },
    {
      label: "Next Prestige Tier",
      value: nextMilestone ? `Lv.${nextMilestone.level} ${nextMilestone.title}` : "Max Prestige Achieved",
      color: nextMilestone ? nextMilestone.colorHex : EDITORIAL_COLORS.gold,
    },
  ];

  rows.forEach((r, idx) => {
    const ry = 716 + idx * 62;
    ctx.save();
    ctx.textAlign = "left";
    ctx.font = `600 14px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
    ctx.fillText(r.label.toUpperCase(), padX, ry);

    ctx.textAlign = "right";
    ctx.font = `600 18px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = r.color;
    ctx.fillText(truncateText(ctx, r.value, contentW - 180), W - padX, ry);

    if (idx < rows.length - 1) {
      ctx.strokeStyle = "rgba(221, 208, 184, 0.14)";
      ctx.beginPath();
      ctx.moveTo(padX, ry + 18);
      ctx.lineTo(W - padX, ry + 18);
      ctx.stroke();
    }
    ctx.restore();
  });

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 2. LEVEL-UP ASCENSION — VERTICAL MOBILE POSTER (680 × 1020)
// ===========================================================================

export interface RenderLevelUpCardOptions {
  displayName: string;
  username: string;
  previousLevel: number;
  newLevel: number;
  unlockedMilestone: LevelTierDef | null;
  source: "chat" | "voice";
  avatarUrl?: string | null;
  allowRemoteAvatar?: boolean;
}

export async function renderLevelUpCardPng(
  options: RenderLevelUpCardOptions
): Promise<Buffer> {
  await preloadRankCrestImages();
  const W = LEVELUP_CARD_W;
  const H = LEVELUP_CARD_H;
  const padX = 56;
  const contentW = W - padX * 2;
  const activeTier =
    options.unlockedMilestone ??
    LEVEL_MILESTONES.slice()
      .reverse()
      .find((m) => options.newLevel >= m.level) ??
    STARTER_LEVEL_TIER;

  const avatar =
    options.allowRemoteAvatar && options.avatarUrl
      ? await loadDiscordAvatarImage(options.avatarUrl)
      : null;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });
  drawReadingVeil(ctx, W, H, 420);

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = activeTier.colorHex;
  ctx.fillText(
    options.unlockedMilestone ? "✦ PRESTIGE TIER UNLOCKED ✦" : "LEVEL ASCENSION",
    W / 2,
    70
  );
  ctx.restore();

  drawCircularAvatar(ctx, avatar, W / 2, 232, 108, activeTier.colorHex, options.displayName[0] || "K");
  drawTierEmblem(ctx, activeTier.id, W / 2 + 86, 310, 44, { unlocked: true, glow: true });

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 40px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncateText(ctx, options.displayName, contentW), W / 2, 426);

  drawStarHairlineRule(ctx, padX, W - padX, 464);

  ctx.font = `700 66px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(`Lv.${options.newLevel}`, W / 2, 574);

  ctx.font = `600 18px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
  ctx.fillText(`LV.${options.previousLevel}  →  LV.${options.newLevel}`, W / 2, 620);

  drawStarHairlineRule(ctx, padX, W - padX, 668);

  ctx.font = `700 26px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = activeTier.colorHex;
  ctx.fillText(activeTier.title, W / 2, 742);

  ctx.font = `500 16px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.parchment;
  ctx.fillText(
    options.unlockedMilestone
      ? `Unlocked the ${options.unlockedMilestone.roleName} Prestige Role`
      : `Earned via ${options.source === "voice" ? "Voice Channel" : "Server Chat"} Activity`,
    W / 2,
    786
  );

  ctx.font = `500 14px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
  ctx.fillText(
    `Next Level Threshold: ${totalXpForLevel(options.newLevel + 1).toLocaleString()} Total XP`,
    W / 2,
    890
  );
  ctx.restore();

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 3. PRESTIGE TIERS SHOWCASE — 2×3 VERTICAL MOBILE GRID (720 × 1080)
// ===========================================================================

export async function renderLevelTiersShowcasePng(guildName: string = "Kagera"): Promise<Buffer> {
  await preloadRankCrestImages();
  const W = TIERS_SHOWCASE_W;
  const H = TIERS_SHOWCASE_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });

  // Masthead
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 34px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText("PRESTIGE RANK TIERS", W / 2, 76);

  ctx.font = `600 13px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(`${guildName.toUpperCase()}  ·  CHAT & VOICE PROGRESSION`, W / 2, 102);
  ctx.restore();

  drawStarHairlineRule(ctx, 48, W - 48, 124);

  // 2×3 Mobile Grid of all 6 Prestige Tiers (Lv.5 -> Lv.50)
  const marginX = 48;
  const gapX = 24;
  const gapY = 22;
  const cellW = Math.floor((W - marginX * 2 - gapX) / 2); // 300px
  const cellH = 264;
  const startY = 148;

  LEVEL_MILESTONES.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = marginX + col * (cellW + gapX);
    const y = startY + row * (cellH + gapY);
    const cx = x + cellW / 2;

    ctx.save();
    ctx.fillStyle = "rgba(8, 15, 11, 0.72)";
    ctx.fillRect(x, y, cellW, cellH);
    ctx.strokeStyle = "rgba(221, 208, 184, 0.24)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);
    ctx.restore();

    drawTierEmblem(ctx, m.id, cx, y + 92, 62, { unlocked: true, glow: true });

    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `700 14px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = m.colorHex;
    ctx.fillText(`LEVEL ${m.level}`, cx, y + 184);

    ctx.font = `italic 700 22px ${EDITORIAL_FONTS.serif}`;
    ctx.fillStyle = EDITORIAL_COLORS.ivory;
    ctx.fillText(m.title, cx, y + 214);

    ctx.font = `500 12px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
    ctx.fillText(`${totalXpForLevel(m.level).toLocaleString()} XP`, cx, y + 242);
    ctx.restore();
  });

  return canvas.toBuffer("image/png");
}

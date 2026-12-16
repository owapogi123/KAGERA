import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs/promises";
import path from "node:path";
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

export const RANK_CARD_W = 1024;
export const RANK_CARD_H = 360;
export const LEVELUP_CARD_W = 960;
export const LEVELUP_CARD_H = 280;
export const TIERS_SHOWCASE_W = 1200;
export const TIERS_SHOWCASE_H = 700;

const FONT_DISPLAY = '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif';
const FONT_IMPACT = '"Impact", "Bahnschrift", "DejaVu Sans", sans-serif';
const FONT_MONO = '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';

const INK = {
  bg: "#090A0E",
  surface: "#12141C",
  elevated: "#181B26",
  bone: "#F2EFE8",
  muted: "#9BA0B2",
  faint: "rgba(242, 239, 232, 0.08)",
  border: "rgba(242, 239, 232, 0.16)",
  crimson: "#D91B24",
} as const;

function traceChamferRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number
): void {
  const c = Math.min(cut, w / 3, h / 3);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function traceRoundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function truncateText(ctx: SKRSContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawEditorialBackdrop(
  ctx: SKRSContext2D,
  w: number,
  h: number,
  tier: LevelTierDef
): void {
  // Base sumi obsidian gradient
  const baseGrad = ctx.createLinearGradient(0, 0, w, h);
  baseGrad.addColorStop(0, "#0A0B10");
  baseGrad.addColorStop(0.55, "#11131C");
  baseGrad.addColorStop(1, "#0B0C12");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Tier radial ambient aura (left avatar glow + right crest glow)
  const leftGlow = ctx.createRadialGradient(145, h * 0.45, 10, 145, h * 0.45, 290);
  leftGlow.addColorStop(0, tier.glowHex);
  leftGlow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, w, h);

  const rightGlow = ctx.createRadialGradient(w - 130, h * 0.25, 10, w - 130, h * 0.25, 340);
  rightGlow.addColorStop(0, tier.glowHex);
  rightGlow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Subtle architectural diagonal hatch lines (editorial collector print look)
  ctx.save();
  ctx.strokeStyle = "rgba(242, 239, 232, 0.032)";
  ctx.lineWidth = 1;
  for (let x = -h; x < w + h; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + h * 0.55, 0);
    ctx.stroke();
  }
  ctx.restore();

  // Outer chamfered metallic double-frame border
  ctx.save();
  traceChamferRect(ctx, 10, 10, w - 20, h - 20, 18);
  const rimGrad = ctx.createLinearGradient(10, 10, w - 10, h - 10);
  rimGrad.addColorStop(0, tier.colorHex);
  rimGrad.addColorStop(0.35, "rgba(242, 239, 232, 0.22)");
  rimGrad.addColorStop(0.7, "rgba(242, 239, 232, 0.14)");
  rimGrad.addColorStop(1, tier.secondaryHex);
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 2;
  ctx.stroke();

  traceChamferRect(ctx, 16, 16, w - 32, h - 32, 14);
  ctx.strokeStyle = "rgba(242, 239, 232, 0.07)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Precision corner brackets
  ctx.save();
  ctx.strokeStyle = tier.colorHex;
  ctx.lineWidth = 2.5;
  const bLen = 18;
  const pad = 22;
  // Top-left
  ctx.beginPath();
  ctx.moveTo(pad, pad + bLen);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + bLen, pad);
  // Top-right
  ctx.moveTo(w - pad - bLen, pad);
  ctx.lineTo(w - pad, pad);
  ctx.lineTo(w - pad, pad + bLen);
  // Bottom-left
  ctx.moveTo(pad, h - pad - bLen);
  ctx.lineTo(pad, h - pad);
  ctx.lineTo(pad + bLen, h - pad);
  // Bottom-right
  ctx.moveTo(w - pad - bLen, h - pad);
  ctx.lineTo(w - pad, h - pad);
  ctx.lineTo(w - pad, h - pad - bLen);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a bespoke multi-layered geometric & heraldic crest emblem for each level tier.
 */
export function drawTierEmblem(
  ctx: SKRSContext2D,
  tierId: LevelTierId,
  cx: number,
  cy: number,
  radius: number,
  options: { unlocked?: boolean; glow?: boolean } = {}
): void {
  const unlocked = options.unlocked ?? true;
  const tier =
    LEVEL_MILESTONES.find((m) => m.id === tierId) ?? STARTER_LEVEL_TIER;

  const primary = unlocked ? tier.colorHex : "#464B5C";
  const secondary = unlocked ? tier.secondaryHex : "#6E758A";
  const darkFace = unlocked ? "#11131B" : "#151720";

  ctx.save();
  ctx.translate(cx, cy);

  // Soft radial halo behind unlocked emblem
  if (unlocked && (options.glow ?? true)) {
    const halo = ctx.createRadialGradient(0, 0, radius * 0.15, 0, 0, radius * 1.48);
    halo.addColorStop(0, tier.glowHex);
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.48, 0, Math.PI * 2);
    ctx.fill();
  }

  // If the sculpted 2D/3D metallic crest PNG is available, render it directly!
  const sculptedCrest = cachedRankCrestImages.get(tierId);
  if (sculptedCrest) {
    const drawSize = radius * 2.18;
    ctx.save();
    if (!unlocked) {
      ctx.globalAlpha = 0.24;
      ctx.filter = "grayscale(100%) brightness(0.55)";
    }
    ctx.drawImage(sculptedCrest, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.restore();
    ctx.restore();
    return;
  }

  const metalGrad = ctx.createLinearGradient(-radius, -radius, radius, radius);
  if (tierId === "sovereign" && unlocked) {
    metalGrad.addColorStop(0, "#FFE69E");
    metalGrad.addColorStop(0.45, "#FF7CE5");
    metalGrad.addColorStop(1, "#70E1FF");
  } else {
    metalGrad.addColorStop(0, secondary);
    metalGrad.addColorStop(0.55, primary);
    metalGrad.addColorStop(1, primary);
  }

  // Outer medallion disk
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = darkFace;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, radius * 0.085);
  ctx.strokeStyle = metalGrad;
  ctx.stroke();

  // Inner subtle precision ring
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.82, 0, Math.PI * 2);
  ctx.strokeStyle = unlocked ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.06)";
  ctx.lineWidth = Math.max(1, radius * 0.03);
  ctx.stroke();

  const r = radius * 0.58;

  if (tierId === "wanderer") {
    // Minimalist hollow seal ring + inner dot
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = metalGrad;
    ctx.lineWidth = Math.max(1.6, radius * 0.08);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = secondary;
    ctx.fill();
  } else if (tierId === "initiate") {
    // Lv.5 INITIATE — Faceted Jade Diamond Seal + twin corner blades
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.08);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(0, r * 1.08);
    ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
    ctx.fillStyle = metalGrad;
    ctx.fill();

    // Inner dark diamond facet + bright crystal core
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.62);
    ctx.lineTo(r * 0.48, 0);
    ctx.lineTo(0, r * 0.62);
    ctx.lineTo(-r * 0.48, 0);
    ctx.closePath();
    ctx.fillStyle = darkFace;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -r * 0.34);
    ctx.lineTo(r * 0.26, 0);
    ctx.lineTo(0, r * 0.34);
    ctx.lineTo(-r * 0.26, 0);
    ctx.closePath();
    ctx.fillStyle = secondary;
    ctx.fill();
  } else if (tierId === "archivist") {
    // Lv.10 ARCHIVIST — Celestial Cobalt Astrolabe Ring & 4-Point Compass Star
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
    ctx.strokeStyle = primary;
    ctx.lineWidth = Math.max(1.4, radius * 0.065);
    ctx.stroke();

    // 4-point crisp compass star
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const ang = (i * Math.PI) / 4 - Math.PI / 2;
      const dist = i % 2 === 0 ? r * 1.12 : r * 0.32;
      const px = Math.cos(ang) * dist;
      const py = Math.sin(ang) * dist;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = metalGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = darkFace;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = secondary;
    ctx.fill();
  } else if (tierId === "artisan") {
    // Lv.15 ARTISAN — Royal Amethyst Twin-Plume Calligraphy Crest + Gem
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.scale(dir, 1);
      ctx.beginPath();
      ctx.moveTo(0, r * 0.95);
      ctx.quadraticCurveTo(r * 0.95, r * 0.25, r * 0.72, -r * 0.92);
      ctx.quadraticCurveTo(r * 0.24, -r * 0.4, r * 0.08, r * 0.55);
      ctx.closePath();
      ctx.fillStyle = metalGrad;
      ctx.fill();
      ctx.restore();
    }
    // Center floating faceted gem
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.98);
    ctx.lineTo(r * 0.34, -r * 0.22);
    ctx.lineTo(0, r * 0.42);
    ctx.lineTo(-r * 0.34, -r * 0.22);
    ctx.closePath();
    ctx.fillStyle = secondary;
    ctx.fill();
    ctx.strokeStyle = darkFace;
    ctx.lineWidth = Math.max(1, radius * 0.045);
    ctx.stroke();
  } else if (tierId === "vanguard") {
    // Lv.30 VANGUARD — Imperial Crimson Hexagonal Samurai Shield + Flame Core
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.08);
    ctx.lineTo(r * 0.92, -r * 0.52);
    ctx.lineTo(r * 0.82, r * 0.42);
    ctx.lineTo(0, r * 1.12);
    ctx.lineTo(-r * 0.82, r * 0.42);
    ctx.lineTo(-r * 0.92, -r * 0.52);
    ctx.closePath();
    ctx.fillStyle = metalGrad;
    ctx.fill();

    // Inner dark armored plate
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.72);
    ctx.lineTo(r * 0.6, -r * 0.34);
    ctx.lineTo(r * 0.52, r * 0.28);
    ctx.lineTo(0, r * 0.75);
    ctx.lineTo(-r * 0.52, r * 0.28);
    ctx.lineTo(-r * 0.6, -r * 0.34);
    ctx.closePath();
    ctx.fillStyle = darkFace;
    ctx.fill();

    // Central crimson-white katana diamond core
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.54);
    ctx.lineTo(r * 0.3, 0);
    ctx.lineTo(0, r * 0.54);
    ctx.lineTo(-r * 0.3, 0);
    ctx.closePath();
    ctx.fillStyle = secondary;
    ctx.fill();
  } else if (tierId === "ascendant") {
    // Lv.45 ASCENDANT — Molten Solar Gold Eclipse Sunburst (12 rays + crescent ring)
    ctx.beginPath();
    const spikes = 12;
    for (let i = 0; i < spikes * 2; i += 1) {
      const ang = (i * Math.PI) / spikes - Math.PI / 2;
      const dist = i % 2 === 0 ? r * 1.16 : r * 0.64;
      const px = Math.cos(ang) * dist;
      const py = Math.sin(ang) * dist;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = metalGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.fillStyle = darkFace;
    ctx.fill();

    // Solar crescent inside eclipse
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = secondary;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.14, -r * 0.08, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = darkFace;
    ctx.fill();
  } else {
    // Lv.50 SOVEREIGN — Prismatic Imperial Sovereign Crown + Orbiting Eclipse Rings & Twin Wings
    ctx.save();
    ctx.strokeStyle = metalGrad;
    ctx.lineWidth = Math.max(1.2, radius * 0.045);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.18, r * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.rotate(0.7);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.18, r * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Sculpted 5-peak Sovereign Crown
    ctx.beginPath();
    ctx.moveTo(-r * 0.84, r * 0.56);
    ctx.lineTo(-r * 0.96, -r * 0.36);
    ctx.lineTo(-r * 0.44, r * 0.08);
    ctx.lineTo(0, -r * 0.92);
    ctx.lineTo(r * 0.44, r * 0.08);
    ctx.lineTo(r * 0.96, -r * 0.36);
    ctx.lineTo(r * 0.84, r * 0.56);
    ctx.closePath();
    ctx.fillStyle = metalGrad;
    ctx.fill();
    ctx.strokeStyle = darkFace;
    ctx.lineWidth = Math.max(1, radius * 0.04);
    ctx.stroke();

    // Crown jewels
    ctx.fillStyle = "#FFFFFF";
    for (const [jx, jy, jr] of [
      [0, -r * 0.92, r * 0.12],
      [-r * 0.96, -r * 0.36, r * 0.09],
      [r * 0.96, -r * 0.36, r * 0.09],
      [0, r * 0.25, r * 0.13],
    ]) {
      ctx.beginPath();
      ctx.arc(jx, jy, jr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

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

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawEditorialBackdrop(ctx, W, H, tier);

  // Subtle oversized watermark emblem in upper right background
  ctx.save();
  ctx.globalAlpha = 0.08;
  drawTierEmblem(ctx, tier.id, W - 92, 92, 118, { unlocked: true, glow: false });
  ctx.restore();

  // 1. Left Hero Avatar Medallion
  const avCx = 132;
  const avCy = 152;
  const avR = 76;

  // Outer precision tick ring
  ctx.save();
  ctx.translate(avCx, avCy);
  for (let i = 0; i < 36; i += 1) {
    const ang = (i * Math.PI * 2) / 36;
    const isMajor = i % 3 === 0;
    ctx.strokeStyle = isMajor ? tier.colorHex : "rgba(242, 239, 232, 0.2)";
    ctx.lineWidth = isMajor ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * (avR + 10), Math.sin(ang) * (avR + 10));
    ctx.lineTo(Math.cos(ang) * (avR + (isMajor ? 18 : 14)), Math.sin(ang) * (avR + (isMajor ? 18 : 14)));
    ctx.stroke();
  }
  ctx.restore();

  // Metallic ring around avatar
  const ringGrad = ctx.createLinearGradient(avCx - avR, avCy - avR, avCx + avR, avCy + avR);
  ringGrad.addColorStop(0, tier.secondaryHex);
  ringGrad.addColorStop(0.5, tier.colorHex);
  ringGrad.addColorStop(1, "#2A2E3F");
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 5, 0, Math.PI * 2);
  ctx.fillStyle = ringGrad;
  ctx.fill();

  const avatarImg =
    options.allowRemoteAvatar === false
      ? null
      : await loadDiscordAvatarImage(options.avatarUrl);

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
  ctx.clip();
  if (avatarImg) {
    ctx.drawImage(avatarImg, avCx - avR, avCy - avR, avR * 2, avR * 2);
  } else {
    const fbGrad = ctx.createLinearGradient(avCx - avR, avCy - avR, avCx + avR, avCy + avR);
    fbGrad.addColorStop(0, "#1E2230");
    fbGrad.addColorStop(1, "#0E1017");
    ctx.fillStyle = fbGrad;
    ctx.fillRect(avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.fillStyle = tier.colorHex;
    ctx.font = `700 58px ${FONT_IMPACT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const initial = (options.displayName.trim()[0] || "K").toUpperCase();
    ctx.fillText(initial, avCx, avCy + 4);
    ctx.textAlign = "left";
  }
  ctx.restore();

  // Floating Tier Crest Medallion anchored at bottom-right of avatar
  drawTierEmblem(ctx, tier.id, avCx + 58, avCy + 56, 34, { unlocked: true, glow: true });

  // 2. Main Right Column Header
  const colX = 248;
  const colRight = W - 40;
  const colW = colRight - colX;

  // Top micro kicker
  ctx.save();
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = tier.colorHex;
  ctx.textBaseline = "top";
  ctx.fillText(`✦ ${options.guildName.toUpperCase()}  //  COLLECTOR RANK DOSSIER`, colX, 34);

  // Display Name
  ctx.font = `700 36px ${FONT_DISPLAY}`;
  ctx.fillStyle = INK.bone;
  const nameStr = truncateText(ctx, options.displayName, colW - 235);
  ctx.fillText(nameStr, colX, 56);

  // @username + Tier Pill
  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.fillStyle = INK.muted;
  const handleStr = `@${options.username.replace(/^@/, "")}`;
  ctx.fillText(handleStr, colX, 100);

  const handleW = ctx.measureText(handleStr).width;
  const pillX = colX + Math.min(handleW + 14, 210);
  const pillY = 96;
  const tierBadgeText =
    tier.level > 0
      ? `${tier.symbol} LV.${tier.level} ${tier.title.toUpperCase()}`
      : `${tier.symbol} ${tier.title.toUpperCase()}`;
  ctx.font = `700 12px ${FONT_DISPLAY}`;
  const pillW = ctx.measureText(tierBadgeText).width + 22;

  traceChamferRect(ctx, pillX, pillY, pillW, 24, 6);
  ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
  ctx.fill();
  ctx.strokeStyle = tier.colorHex;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = tier.secondaryHex;
  ctx.textBaseline = "middle";
  ctx.fillText(tierBadgeText, pillX + 11, pillY + 12);

  // Top-right Rank & Level Telemetry
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = INK.muted;
  ctx.fillText("SERVER RANK", colRight - 122, 36);
  ctx.font = `700 34px ${FONT_IMPACT}`;
  ctx.fillStyle = INK.bone;
  ctx.fillText(`#${profile.rank}`, colRight - 122, 54);

  // Vertical hairline divider
  ctx.strokeStyle = "rgba(242, 239, 232, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(colRight - 104, 38);
  ctx.lineTo(colRight - 104, 96);
  ctx.stroke();

  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = tier.colorHex;
  ctx.fillText("LEVEL", colRight, 36);
  ctx.font = `700 44px ${FONT_IMPACT}`;
  ctx.fillStyle = tier.secondaryHex;
  ctx.fillText(`${progress.level}`, colRight, 50);
  ctx.textAlign = "left";
  ctx.restore();

  // 3. Sculpted XP Progress Bar
  const barX = colX;
  const barY = 148;
  const barW = colW;
  const barH = 26;

  ctx.save();
  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = INK.bone;
  ctx.textBaseline = "bottom";
  ctx.fillText(
    `${progress.currentLevelXp.toLocaleString("en-US")} / ${progress.nextLevelXp.toLocaleString("en-US")} XP  (${Math.round(progress.progressPct * 100)}%)`,
    barX,
    barY - 6
  );

  ctx.textAlign = "right";
  ctx.fillStyle = INK.muted;
  const nextLabel = progress.nextMilestone
    ? `NEXT TIER: LV.${progress.nextMilestone.level} ${progress.nextMilestone.title.toUpperCase()} (${progress.xpToNextMilestone.toLocaleString("en-US")} XP)`
    : "MAX PRESTIGE TIER REACHED";
  ctx.fillText(nextLabel, colRight, barY - 6);
  ctx.textAlign = "left";

  // Recessed track
  traceRoundedRect(ctx, barX, barY, barW, barH, 13);
  ctx.fillStyle = "#141722";
  ctx.fill();
  ctx.strokeStyle = "rgba(242, 239, 232, 0.16)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Active fill
  const fillW = Math.max(barH, Math.round(barW * progress.progressPct));
  if (progress.currentLevelXp > 0 || progress.level > 0) {
    ctx.save();
    traceRoundedRect(ctx, barX + 2, barY + 2, barW - 4, barH - 4, 11);
    ctx.clip();

    const fillGrad = ctx.createLinearGradient(barX, barY, barX + fillW, barY);
    if (tier.id === "sovereign") {
      fillGrad.addColorStop(0, "#C9352B");
      fillGrad.addColorStop(0.55, "#D4A84B");
      fillGrad.addColorStop(1, "#EAE0C8");
    } else {
      fillGrad.addColorStop(0, tier.colorHex);
      fillGrad.addColorStop(1, tier.secondaryHex);
    }
    traceRoundedRect(ctx, barX + 2, barY + 2, Math.min(barW - 4, fillW), barH - 4, 11);
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Crisp top specular glint
    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    ctx.fillRect(barX + 6, barY + 3, Math.max(0, Math.min(barW - 12, fillW - 8)), 4);
    ctx.restore();
  }
  ctx.restore();

  // 4. Activity Telemetry Pills (Chat XP · Voice Call XP · Total XP)
  const pillRowY = 190;
  const statGap = 14;
  const statW = Math.floor((colW - statGap * 2) / 3);
  const statH = 48;

  const stats = [
    {
      label: "CHAT XP",
      value: `${profile.chatXp.toLocaleString("en-US")} XP`,
      sub: `${profile.messagesCounted.toLocaleString("en-US")} msgs`,
    },
    {
      label: "VOICE CALL XP",
      value: `${profile.voiceXp.toLocaleString("en-US")} XP`,
      sub: `${formatVoiceDuration(profile.voiceMinutes)} in call`,
    },
    {
      label: "TOTAL CAREER XP",
      value: `${profile.xp.toLocaleString("en-US")} XP`,
      sub: `Top ${profile.rank} of ${Math.max(1, profile.totalRankedMembers)}`,
    },
  ];

  stats.forEach((st, i) => {
    const sx = colX + i * (statW + statGap);
    ctx.save();
    traceChamferRect(ctx, sx, pillRowY, statW, statH, 8);
    ctx.fillStyle = "rgba(24, 27, 38, 0.9)";
    ctx.fill();
    ctx.strokeStyle = "rgba(242, 239, 232, 0.11)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Left accent bar
    ctx.fillStyle = tier.colorHex;
    ctx.fillRect(sx + 1, pillRowY + 9, 3, statH - 18);

    ctx.textBaseline = "top";
    ctx.font = `700 10px ${FONT_MONO}`;
    ctx.fillStyle = INK.muted;
    ctx.fillText(st.label, sx + 13, pillRowY + 7);

    ctx.font = `700 17px ${FONT_DISPLAY}`;
    ctx.fillStyle = INK.bone;
    ctx.fillText(st.value, sx + 13, pillRowY + 21);

    ctx.textAlign = "right";
    ctx.font = `600 11px ${FONT_MONO}`;
    ctx.fillStyle = tier.secondaryHex;
    ctx.fillText(st.sub, sx + statW - 10, pillRowY + 25);
    ctx.textAlign = "left";
    ctx.restore();
  });

  // 5. Bottom 6-Milestone Prestige Roadmap Strip (Lv.5 > 10 > 15 > 30 > 45 > 50)
  const roadX = 40;
  const roadY = 262;
  const roadW = W - 80;
  const roadH = 74;

  ctx.save();
  traceChamferRect(ctx, roadX, roadY, roadW, roadH, 10);
  ctx.fillStyle = "rgba(14, 16, 24, 0.92)";
  ctx.fill();
  ctx.strokeStyle = "rgba(242, 239, 232, 0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const nodeStartX = roadX + 74;
  const nodeEndX = roadX + roadW - 74;
  const nodeY = roadY + 28;
  const stepX = (nodeEndX - nodeStartX) / (LEVEL_MILESTONES.length - 1);

  // Connecting rail behind nodes
  ctx.strokeStyle = "rgba(242, 239, 232, 0.12)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(nodeStartX, nodeY);
  ctx.lineTo(nodeEndX, nodeY);
  ctx.stroke();

  // Lit progress rail up to highest unlocked milestone
  let unlockedIndex = -1;
  LEVEL_MILESTONES.forEach((m, idx) => {
    if (progress.level >= m.level) unlockedIndex = idx;
  });
  if (unlockedIndex > 0) {
    const litEnd = nodeStartX + stepX * unlockedIndex;
    const railGrad = ctx.createLinearGradient(nodeStartX, nodeY, litEnd, nodeY);
    railGrad.addColorStop(0, LEVEL_MILESTONES[0].colorHex);
    railGrad.addColorStop(1, LEVEL_MILESTONES[unlockedIndex].colorHex);
    ctx.strokeStyle = railGrad;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(nodeStartX, nodeY);
    ctx.lineTo(litEnd, nodeY);
    ctx.stroke();
  }

  LEVEL_MILESTONES.forEach((m, idx) => {
    const nx = nodeStartX + stepX * idx;
    const isUnlocked = progress.level >= m.level;
    const isCurrent = tier.id === m.id;

    drawTierEmblem(ctx, m.id, nx, nodeY, isCurrent ? 22 : 19, {
      unlocked: isUnlocked,
      glow: isCurrent,
    });

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = isUnlocked ? m.secondaryHex : "#62687C";
    ctx.fillText(`LV.${m.level} ${m.title.toUpperCase()}`, nx, nodeY + 23);
  });
  ctx.textAlign = "left";
  ctx.restore();

  return await canvas.encode("png");
}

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
  const activeTier =
    options.unlockedMilestone ??
    LEVEL_MILESTONES.slice()
      .reverse()
      .find((m) => options.newLevel >= m.level) ??
    STARTER_LEVEL_TIER;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawEditorialBackdrop(ctx, W, H, activeTier);

  // Left circular avatar
  const avCx = 122;
  const avCy = H / 2;
  const avR = 68;

  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 5, 0, Math.PI * 2);
  ctx.fillStyle = activeTier.colorHex;
  ctx.fill();

  const avatarImg =
    options.allowRemoteAvatar === false
      ? null
      : await loadDiscordAvatarImage(options.avatarUrl);

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
  ctx.clip();
  if (avatarImg) {
    ctx.drawImage(avatarImg, avCx - avR, avCy - avR, avR * 2, avR * 2);
  } else {
    ctx.fillStyle = "#1A1D29";
    ctx.fillRect(avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.fillStyle = activeTier.secondaryHex;
    ctx.font = `700 54px ${FONT_IMPACT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((options.displayName.trim()[0] || "K").toUpperCase(), avCx, avCy + 3);
    ctx.textAlign = "left";
  }
  ctx.restore();

  // Center text block
  const tx = 226;
  const maxTextW = W - tx - 210;

  ctx.save();
  ctx.textBaseline = "top";
  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = activeTier.colorHex;
  const kicker = options.unlockedMilestone
    ? `✦ NEW PRESTIGE RANK UNLOCKED  //  ${options.source === "voice" ? "VOICE CALL XP" : "CHAT XP"}`
    : `✦ LEVEL UP ACHIEVED  //  ${options.source === "voice" ? "VOICE CALL XP" : "CHAT XP"}`;
  ctx.fillText(kicker, tx, 42);

  ctx.font = `700 38px ${FONT_DISPLAY}`;
  ctx.fillStyle = INK.bone;
  ctx.fillText(truncateText(ctx, options.displayName, maxTextW), tx, 66);

  // Level jump pill
  const lvJumpText = `LEVEL ${options.previousLevel}  →  LEVEL ${options.newLevel}`;
  ctx.font = `700 24px ${FONT_IMPACT}`;
  const lvW = ctx.measureText(lvJumpText).width + 36;
  traceChamferRect(ctx, tx, 122, lvW, 44, 9);
  ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
  ctx.fill();
  ctx.strokeStyle = activeTier.colorHex;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = activeTier.secondaryHex;
  ctx.textBaseline = "middle";
  ctx.fillText(lvJumpText, tx + 18, 145);

  // Role unlocked / tagline footer
  ctx.textBaseline = "top";
  if (options.unlockedMilestone) {
    ctx.font = `700 17px ${FONT_DISPLAY}`;
    ctx.fillStyle = activeTier.secondaryHex;
    ctx.fillText(`Unlocked Role: ${options.unlockedMilestone.roleName}`, tx, 184);
    ctx.font = `600 13px ${FONT_MONO}`;
    ctx.fillStyle = INK.muted;
    ctx.fillText(options.unlockedMilestone.tagline, tx, 210);
  } else {
    ctx.font = `600 15px ${FONT_DISPLAY}`;
    ctx.fillStyle = INK.muted;
    ctx.fillText(
      `Current Rank: ${activeTier.level > 0 ? activeTier.roleName : "Wanderer (Next: Lv.5 Initiate)"}`,
      tx,
      188
    );
    ctx.font = `600 12px ${FONT_MONO}`;
    ctx.fillStyle = "rgba(242, 239, 232, 0.55)";
    ctx.fillText("Keep chatting & hanging out in voice calls to ascend the Archive.", tx, 214);
  }
  ctx.restore();

  // Right oversized Tier Crest Emblem
  drawTierEmblem(ctx, activeTier.id, W - 122, H / 2, 78, { unlocked: true, glow: true });

  return await canvas.encode("png");
}

/**
 * Renders a 3×2 prestige showcase poster displaying all 6 server level milestones
 * (Lv.5 > Lv.10 > Lv.15 > Lv.30 > Lv.45 > Lv.50) with their bespoke vector icons.
 */
export async function renderLevelTiersShowcasePng(guildName: string = "Kagera"): Promise<Buffer> {
  await preloadRankCrestImages();
  const W = TIERS_SHOWCASE_W;
  const H = TIERS_SHOWCASE_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawEditorialBackdrop(ctx, W, H, LEVEL_MILESTONES[5]);

  // Header
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = "#F5C84C";
  ctx.fillText(`✦ ${guildName.toUpperCase()}  //  SERVER RANK & LEVEL PROGRESSION`, W / 2, 30);

  ctx.font = `700 40px ${FONT_IMPACT}`;
  ctx.fillStyle = INK.bone;
  ctx.fillText("PRESTIGE RANK LADDER  ·  LV.5 → LV.50", W / 2, 50);

  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.fillStyle = INK.muted;
  ctx.fillText(
    "Earn 15–25 XP per chat message (60s cooldown)  ·  10 XP/min solo call  ·  15 XP/min group call",
    W / 2,
    100
  );
  ctx.textAlign = "left";
  ctx.restore();

  // 3 columns × 2 rows of premium tier plaques
  const cols = 3;
  const padX = 44;
  const startY = 140;
  const gapX = 24;
  const gapY = 24;
  const cardW = Math.floor((W - padX * 2 - gapX * (cols - 1)) / cols);
  const cardH = 242;

  LEVEL_MILESTONES.forEach((tier, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    ctx.save();
    // Card background
    traceChamferRect(ctx, x, y, cardW, cardH, 14);
    const cardBg = ctx.createLinearGradient(x, y, x, y + cardH);
    cardBg.addColorStop(0, "rgba(22, 25, 36, 0.96)");
    cardBg.addColorStop(1, "rgba(12, 14, 21, 0.98)");
    ctx.fillStyle = cardBg;
    ctx.fill();

    // Subtle tier glow in upper center
    const glow = ctx.createRadialGradient(x + cardW / 2, y + 76, 8, x + cardW / 2, y + 76, 120);
    glow.addColorStop(0, tier.glowHex);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    traceChamferRect(ctx, x, y, cardW, cardH, 14);
    ctx.clip();
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, cardW, cardH);
    ctx.restore();

    // Metallic border
    traceChamferRect(ctx, x, y, cardW, cardH, 14);
    ctx.strokeStyle = tier.colorHex;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Top level chip
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillStyle = tier.secondaryHex;
    ctx.textBaseline = "top";
    ctx.fillText(`TIER 0${idx + 1}`, x + 16, y + 14);

    ctx.textAlign = "right";
    ctx.fillStyle = tier.colorHex;
    ctx.fillText(`LEVEL ${tier.level}`, x + cardW - 16, y + 14);
    ctx.textAlign = "left";

    // Hero custom sculpted 2D/3D metallic crest emblem
    drawTierEmblem(ctx, tier.id, x + cardW / 2, y + 86, 54, {
      unlocked: true,
      glow: true,
    });

    // Title & Role Name
    ctx.textAlign = "center";
    ctx.font = `700 24px ${FONT_DISPLAY}`;
    ctx.fillStyle = INK.bone;
    ctx.fillText(tier.title.toUpperCase(), x + cardW / 2, y + 146);

    ctx.font = `700 13px ${FONT_MONO}`;
    ctx.fillStyle = tier.secondaryHex;
    ctx.fillText(tier.roleName, x + cardW / 2, y + 178);

    ctx.font = `500 12px ${FONT_DISPLAY}`;
    ctx.fillStyle = INK.muted;
    ctx.fillText(truncateText(ctx, tier.tagline, cardW - 28), x + cardW / 2, y + 200);

    const reqXp = totalXpForLevel(tier.level);
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = "rgba(242, 239, 232, 0.52)";
    ctx.fillText(`${reqXp.toLocaleString("en-US")} TOTAL XP REQUIRED`, x + cardW / 2, y + 220);

    ctx.textAlign = "left";
    ctx.restore();
  });

  // Footer micro strip
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.font = `600 12px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(242, 239, 232, 0.5)";
  ctx.fillText(
    "USE /rank OR kr TO VIEW YOUR CARD   ·   ROLES UNLOCK AUTOMATICALLY AT LV.5, 10, 15, 30, 45 & 50",
    W / 2,
    H - 20
  );
  ctx.restore();

  return await canvas.encode("png");
}

import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import { getCharacterById } from "../web/data/characters";
import { getCardGlowById } from "../web/engine/cardGlows";
import { type ArtCropConfig, computeFullArtFitRect } from "../web/engine/cardLayout";
import type { OwnedCard } from "../web/engine/gacha";
import type {
  CardBondSummary,
  DuelRankTier,
  DuelRecap,
  GuildRaidState,
  VisitEnergyState,
} from "./gameplayService";
import {
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  drawArchitecturalMeter,
  drawCelestialStar,
  drawKageraArtBookBackdrop,
  drawStarHairlineRule,
} from "./kageraEditorialTheme";
import type { LoadedNodeArtwork } from "./serverArtResolver";

// Mobile-First Vertical Portrait Dimensions (exact 2:3 ratio!)
export const VISIT_CARD_W = 680;
export const VISIT_CARD_H = 1020;
export const DUEL_GIF_W = 960;
export const DUEL_GIF_H = 540;
export const RAID_CARD_W = 680;
export const RAID_CARD_H = 1020;

function truncate(ctx: SKRSContext2D, text: string, maxW: number): string {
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
  veil.addColorStop(0.88, "rgba(7, 13, 10, 0.84)");
  veil.addColorStop(1, "rgba(7, 13, 10, 0.48)");
  ctx.fillStyle = veil;
  ctx.fillRect(36, startY, W - 72, H - startY - 36);
}

function drawLiveFramedCard(
  ctx: SKRSContext2D,
  card: OwnedCard,
  artwork: LoadedNodeArtwork | null,
  crop: ArtCropConfig | undefined,
  wishlistCount: number,
  isWishlisted: boolean,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const cardCanvas = renderCardToCanvas({
    card,
    wishlistCount,
    isWishlisted,
    artwork,
    crop,
    timeSec: 0,
  });

  const opticalGlow = getCardGlowById(card.cosmetics.aura);
  if (opticalGlow) {
    const innerW = CARD_W - opticalGlow.params.cardInsetX * 2;
    const innerH = CARD_H - opticalGlow.params.cardInsetY * 2;
    const drawW = w * (CARD_W / innerW);
    const drawH = h * (CARD_H / innerH);
    const drawX = x - (drawW - w) / 2;
    const drawY = y - (drawH - h) / 2;
    ctx.drawImage(cardCanvas, drawX, drawY, drawW, drawH);
  } else {
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.82)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.drawImage(cardCanvas, x, y, w, h);
    ctx.restore();
  }
}

// ===========================================================================
// 1. VISIT / AFFINITY VERTICAL MOBILE PORTRAIT (680 × 1020)
// ===========================================================================

export interface RenderVisitDossierOptions {
  card: OwnedCard;
  bond: CardBondSummary;
  energy: VisitEnergyState;
  wishlistCount: number;
  isWishlisted: boolean;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
  lastMomentNote?: string | null;
  xpGained?: number | null;
}

export async function renderVisitDossierPng(options: RenderVisitDossierOptions): Promise<Buffer> {
  await ensureSignatureFrameLoaded(options.card.cosmetics.frame);

  const W = VISIT_CARD_W;
  const H = VISIT_CARD_H;
  const padX = 64;
  const contentW = W - padX * 2;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });
  drawReadingVeil(ctx, W, H, 765);

  const ch = getCharacterById(options.card.characterId);
  const { bond, energy } = options;

  // Minimal Top Eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(
    `AFFINITY SANCTUARY  ·  BOND LV.${bond.bondLevel} ${bond.rankTitle.toUpperCase()}`,
    W / 2,
    78
  );
  ctx.restore();

  // Prominent Framed Card Centered INSIDE Art-Book Border
  const heroW = 456;
  const heroH = 638;
  drawLiveFramedCard(
    ctx,
    options.card,
    options.artwork,
    options.crop,
    options.wishlistCount,
    options.isWishlisted,
    Math.round((W - heroW) / 2),
    120,
    heroW,
    heroH
  );

  // Minimal Bottom Signature + Visit Energy Stars
  drawStarHairlineRule(ctx, padX, W - padX, 804);

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 38px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncate(ctx, ch?.name ?? options.card.characterId, contentW), W / 2, 862);

  const subTitle = bond.customTitle
    ? `« ${bond.customTitle} »  ·  +${bond.effortBonus} Effort`
    : `+${bond.effortBonus} Permanent Effort  ·  [${options.card.code}]`;
  ctx.font = `600 16px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = bond.customTitle ? EDITORIAL_COLORS.gold : EDITORIAL_COLORS.mutedParchment;
  ctx.fillText(truncate(ctx, subTitle, contentW), W / 2, 896);

  // Clean Visit Energy celestial stars
  const pipSpacing = 36;
  const startPipX = W / 2 - ((energy.maxEnergy - 1) * pipSpacing) / 2;
  for (let i = 0; i < energy.maxEnergy; i++) {
    const active = i < energy.energy;
    drawCelestialStar(
      ctx,
      startPipX + i * pipSpacing,
      934,
      active ? 8 : 6,
      active ? 11 : 8,
      active ? EDITORIAL_COLORS.gold : "rgba(221, 208, 184, 0.24)"
    );
  }
  ctx.restore();

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 2. ANIMATED ARCADE FIGHTING-GAME DUEL GIF (960 × 540 · 16:9 WIDESCREEN)
//    100% crisp hand-coded 2D vector fighting-game stage, angled HUD,
//    trailing chip-damage HP bars, overdrive meters, lunges, slash VFX & K.O.!
// ===========================================================================

export interface RenderDuelGifOptions {
  recap: DuelRecap;
  nameA: string;
  nameB: string;
  tierA: DuelRankTier;
  tierB: DuelRankTier;
  ratingDeltaA: number;
  isAiOpponent?: boolean;
  artMap: ReadonlyMap<string, { artwork: LoadedNodeArtwork | null; crop?: ArtCropConfig }>;
}

export interface DuelRecapMediaResult {
  gifBuffer: Buffer;
  finalPngBuffer: Buffer;
  totalDurationMs: number;
}

function drawArcadeArenaStage(
  ctx: SKRSContext2D,
  W: number,
  H: number,
  options: { shakeX: number; shakeY: number; flashAlpha: number; impactSide: "A" | "B" | null }
): void {
  const { shakeX, shakeY, flashAlpha, impactSide } = options;

  ctx.save();
  // Base dark stadium sky
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0A0D14");
  sky.addColorStop(0.54, "#131926");
  sky.addColorStop(0.62, "#1A141B");
  sky.addColorStop(1, "#0B0D12");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  ctx.translate(shakeX, shakeY);

  const horizonY = 332;

  // Crisp architectural arena skyline silhouettes (pillars & roof trusses — pure geometry)
  ctx.fillStyle = "#0F131D";
  // Far symmetric colonnade pillars
  const pillarXs = [64, 154, 248, 712, 806, 900];
  for (const px of pillarXs) {
    ctx.fillRect(px - 18, 92, 36, horizonY - 92);
    ctx.fillStyle = "#1B2233";
    ctx.fillRect(px - 22, 88, 44, 10);
    ctx.fillStyle = "#0F131D";
  }
  // Center arched stadium gate silhouette
  ctx.fillStyle = "#101520";
  ctx.fillRect(356, 118, 248, horizonY - 118);
  ctx.fillStyle = "#0A0D14";
  ctx.fillRect(396, 152, 168, horizonY - 152);
  ctx.strokeStyle = "rgba(230, 194, 103, 0.22)";
  ctx.lineWidth = 2;
  ctx.strokeRect(396, 152, 168, horizonY - 152);

  // Subtle diagonal stadium spotlight beams
  const beamLeft = ctx.createLinearGradient(160, 70, 310, horizonY + 80);
  beamLeft.addColorStop(0, "rgba(68, 178, 255, 0.14)");
  beamLeft.addColorStop(1, "rgba(68, 178, 255, 0)");
  ctx.fillStyle = beamLeft;
  ctx.beginPath();
  ctx.moveTo(80, 0);
  ctx.lineTo(250, 0);
  ctx.lineTo(390, H);
  ctx.lineTo(130, H);
  ctx.closePath();
  ctx.fill();

  const beamRight = ctx.createLinearGradient(W - 160, 70, W - 310, horizonY + 80);
  beamRight.addColorStop(0, "rgba(230, 62, 68, 0.16)");
  beamRight.addColorStop(1, "rgba(230, 62, 68, 0)");
  ctx.fillStyle = beamRight;
  ctx.beginPath();
  ctx.moveTo(W - 80, 0);
  ctx.lineTo(W - 250, 0);
  ctx.lineTo(W - 390, H);
  ctx.lineTo(W - 130, H);
  ctx.closePath();
  ctx.fill();

  // Perspective fighting-game arena floor
  const floorGrad = ctx.createLinearGradient(0, horizonY, 0, H);
  floorGrad.addColorStop(0, "#1A1E2A");
  floorGrad.addColorStop(0.4, "#12151E");
  floorGrad.addColorStop(1, "#090B10");
  ctx.fillStyle = floorGrad;
  ctx.fillRect(-20, horizonY, W + 40, H - horizonY + 20);

  // Horizon steel trim line
  ctx.fillStyle = "rgba(230, 194, 103, 0.45)";
  ctx.fillRect(-20, horizonY, W + 40, 2);

  // Perspective radial tile lines
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1.25;
  const vanishX = W / 2;
  const vanishY = horizonY - 120;
  for (let i = -8; i <= 8; i++) {
    const bottomX = vanishX + i * 115;
    ctx.beginPath();
    ctx.moveTo(vanishX + i * 38, horizonY);
    ctx.lineTo(bottomX, H + 20);
    ctx.stroke();
  }
  // Horizontal perspective depth lines
  const depthYs = [354, 384, 424, 476];
  for (const dy of depthYs) {
    ctx.beginPath();
    ctx.moveTo(-20, dy);
    ctx.lineTo(W + 20, dy);
    ctx.stroke();
  }

  // Center arena battle ring ellipse on floor
  ctx.save();
  ctx.strokeStyle = "rgba(230, 194, 103, 0.28)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(W / 2, 412, 240, 42, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(217, 45, 52, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(W / 2, 412, 168, 28, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Impact speed-lines on heavy strike frames
  if (impactSide) {
    ctx.save();
    const focalX = impactSide === "B" ? 685 : 275;
    const focalY = 278;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2;
      const r1 = 155 + (i % 3) * 28;
      const r2 = 540;
      ctx.lineWidth = i % 2 === 0 ? 2.5 : 1.2;
      ctx.beginPath();
      ctx.moveTo(focalX + Math.cos(ang) * r1, focalY + Math.sin(ang) * r1);
      ctx.lineTo(focalX + Math.cos(ang) * r2, focalY + Math.sin(ang) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255, 248, 232, ${flashAlpha})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawSkewedBar(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  skew: number,
  fillPct: number,
  chipPct: number,
  alignRight: boolean,
  fillColors: [string, string],
  chipColor: string
): void {
  const buildPath = (bx: number, bw: number) => {
    ctx.beginPath();
    ctx.moveTo(bx + skew, y);
    ctx.lineTo(bx + bw + skew, y);
    ctx.lineTo(bx + bw, y + h);
    ctx.lineTo(bx, y + h);
    ctx.closePath();
  };

  // Outer bold ink casing
  ctx.save();
  buildPath(x, w);
  ctx.fillStyle = "#090B10";
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#E8EEF8";
  ctx.stroke();

  // Clip interior
  ctx.clip();
  ctx.fillStyle = "#1D2230";
  ctx.fillRect(x - 16, y, w + 32, h);

  const clampedFill = Math.max(0, Math.min(1, fillPct));
  const clampedChip = Math.max(clampedFill, Math.min(1, chipPct));

  const drawSegment = (pct: number, style: string | CanvasGradient) => {
    if (pct <= 0) return;
    const sw = w * pct;
    const sx = alignRight ? x + (w - sw) : x;
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.moveTo(sx + skew, y);
    ctx.lineTo(sx + sw + skew, y);
    ctx.lineTo(sx + sw, y + h);
    ctx.lineTo(sx, y + h);
    ctx.closePath();
    ctx.fill();
  };

  // Red trailing chip-damage bar
  if (clampedChip > clampedFill) {
    drawSegment(clampedChip, chipColor);
  }

  // Main HP gradient
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, fillColors[0]);
  grad.addColorStop(1, fillColors[1]);
  drawSegment(clampedFill, grad);

  // Sharp top specular highlight bar (authentic arcade gloss)
  ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
  ctx.fillRect(x - 10, y + 2, w + 20, 4);
  ctx.restore();
}

function drawPortraitBadge(
  ctx: SKRSContext2D,
  artwork: LoadedNodeArtwork | null,
  fallbackLetter: string,
  x: number,
  y: number,
  size: number,
  borderColor: string,
  mirror: boolean
): void {
  ctx.save();
  // Chamfered portrait frame
  const cut = 12;
  ctx.beginPath();
  if (!mirror) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + size - cut, y);
    ctx.lineTo(x + size, y + cut);
    ctx.lineTo(x + size, y + size);
    ctx.lineTo(x + cut, y + size);
    ctx.lineTo(x, y + size - cut);
  } else {
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + size, y);
    ctx.lineTo(x + size, y + size - cut);
    ctx.lineTo(x + size - cut, y + size);
    ctx.lineTo(x, y + size);
    ctx.lineTo(x, y + cut);
  }
  ctx.closePath();
  ctx.fillStyle = "#111520";
  ctx.fill();

  ctx.save();
  ctx.clip();
  if (artwork) {
    const scale = Math.max(size / artwork.width, size / artwork.height);
    const dw = artwork.width * scale;
    const dh = artwork.height * scale;
    ctx.drawImage(artwork.image, x + (size - dw) / 2, y + (size - dh) * 0.22, dw, dh);
  } else {
    ctx.fillStyle = "#22293A";
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = "#F5EAD6";
    ctx.font = `900 32px ${EDITORIAL_FONTS.display}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackLetter.toUpperCase(), x + size / 2, y + size / 2);
  }
  ctx.restore();

  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#080A0F";
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
  ctx.restore();
}

function drawOutlinedArcadeText(
  ctx: SKRSContext2D,
  text: string,
  x: number,
  y: number,
  options: {
    font: string;
    fill: string;
    stroke?: string;
    strokeWidth?: number;
    align?: CanvasTextAlign;
    skewX?: number;
    shadowOffset?: number;
    maxWidth?: number;
  }
): void {
  ctx.save();
  ctx.translate(x, y);
  if (options.skewX) {
    ctx.transform(1, 0, options.skewX, 1, 0, 0);
  }
  ctx.font = options.font;
  ctx.textAlign = options.align ?? "center";
  ctx.textBaseline = "middle";

  const sh = options.shadowOffset ?? 4;
  if (sh > 0) {
    ctx.fillStyle = "#06080C";
    ctx.fillText(text, sh, sh, options.maxWidth);
  }
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  ctx.lineWidth = options.strokeWidth ?? 6;
  ctx.strokeStyle = options.stroke ?? "#06080C";
  ctx.strokeText(text, 0, 0, options.maxWidth);
  ctx.fillStyle = options.fill;
  ctx.fillText(text, 0, 0, options.maxWidth);
  ctx.restore();
}

function drawStrikeSlashVfx(
  ctx: SKRSContext2D,
  targetX: number,
  targetY: number,
  options: { isCrit: boolean; isTechnique: boolean; isKo: boolean; fromLeft: boolean }
): void {
  const dir = options.fromLeft ? 1 : -1;
  const primary = options.isKo
    ? "#FF2D43"
    : options.isTechnique
      ? "#3CE6FF"
      : options.isCrit
        ? "#FFD23F"
        : "#FF5252";
  const secondary = options.isTechnique ? "#E0FBFF" : "#FFF8DF";

  ctx.save();
  ctx.translate(targetX, targetY);

  // Crisp cel-shaded multi-slash crescent blades
  const slashAngles = options.isCrit || options.isKo ? [-0.62, 0.25, -0.18] : [-0.48, 0.14];
  for (let i = 0; i < slashAngles.length; i++) {
    ctx.save();
    ctx.rotate(slashAngles[i] * dir);
    const len = (options.isKo ? 185 : options.isCrit ? 165 : 135) - i * 18;
    const thick = (options.isKo ? 20 : 14) - i * 3;

    // Dark ink outline for comic crispness
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -thick, len, 0);
    ctx.quadraticCurveTo(0, thick * 0.42, -len, 0);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#080A0F";
    ctx.stroke();
    ctx.fillStyle = i === 0 ? primary : secondary;
    ctx.fill();
    ctx.restore();
  }

  // Sharp 4-point impact starburst at strike core
  const starR = options.isKo ? 56 : options.isCrit ? 46 : 34;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? starR : starR * 0.26;
    const a = (i * Math.PI) / 4;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#080A0F";
  ctx.stroke();
  ctx.fillStyle = secondary;
  ctx.fill();

  // Sharp geometric debris sparks flying outward
  const sparkCount = options.isCrit || options.isKo ? 10 : 6;
  for (let i = 0; i < sparkCount; i++) {
    const ang = ((i / sparkCount) * Math.PI * 1.4 - 0.7) * dir + (dir < 0 ? Math.PI : 0);
    const dist = 54 + (i % 3) * 32;
    const sx = Math.cos(ang) * dist;
    const sy = Math.sin(ang) * dist;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    ctx.fillStyle = i % 2 === 0 ? primary : secondary;
    ctx.strokeStyle = "#080A0F";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, 0);
    ctx.lineTo(0, -4.5);
    ctx.lineTo(14, 0);
    ctx.lineTo(0, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawTopFightingHud(
  ctx: SKRSContext2D,
  W: number,
  params: {
    nameA: string;
    nameB: string;
    fighterNameA: string;
    fighterNameB: string;
    artA: LoadedNodeArtwork | null;
    artB: LoadedNodeArtwork | null;
    hpPctA: number;
    hpPctB: number;
    chipPctA: number;
    chipPctB: number;
    aliveA: number;
    totalA: number;
    aliveB: number;
    totalB: number;
    centerLabel: string;
    centerHighlight: boolean;
  }
): void {
  // Left & Right Fighter Portrait Boxes
  drawPortraitBadge(ctx, params.artA, params.nameA[0] ?? "A", 18, 14, 70, "#46C8FF", false);
  drawPortraitBadge(ctx, params.artB, params.nameB[0] ?? "B", W - 88, 14, 70, "#FF4A5A", true);

  // HP Bars draining inward toward the Center Timer Box
  const barY = 22;
  const barH = 26;
  const barW = 326;
  const leftBarX = 96;
  const rightBarX = W - 96 - barW;

  const colorsA: [string, string] =
    params.hpPctA <= 0.25 ? ["#FF5B4D", "#C81E2B"] : ["#FFE45E", "#F59E0B"];
  const colorsB: [string, string] =
    params.hpPctB <= 0.25 ? ["#FF5B4D", "#C81E2B"] : ["#FFE45E", "#F59E0B"];

  drawSkewedBar(ctx, leftBarX, barY, barW, barH, 10, params.hpPctA, params.chipPctA, true, colorsA, "#E11D48");
  drawSkewedBar(ctx, rightBarX, barY, barW, barH, -10, params.hpPctB, params.chipPctB, false, colorsB, "#E11D48");

  // Center Bold Turn / KO Plate
  ctx.save();
  const cx = W / 2;
  ctx.beginPath();
  ctx.moveTo(cx - 46, 12);
  ctx.lineTo(cx + 46, 12);
  ctx.lineTo(cx + 38, 66);
  ctx.lineTo(cx - 38, 66);
  ctx.closePath();
  ctx.fillStyle = params.centerHighlight ? "#D91B24" : "#0F1420";
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = params.centerHighlight ? "#FFE45E" : "#E8EEF8";
  ctx.stroke();

  drawOutlinedArcadeText(ctx, params.centerLabel, cx, 40, {
    font: `900 26px ${EDITORIAL_FONTS.display}`,
    fill: "#FFFFFF",
    strokeWidth: 5,
    shadowOffset: 2,
  });
  ctx.restore();

  // Slanted Fighter / Player Names below each HP Bar
  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, params.nameA.toUpperCase(), 210),
    leftBarX + 8,
    66,
    {
      font: `900 18px ${EDITORIAL_FONTS.display}`,
      fill: "#FFFFFF",
      stroke: "#090B10",
      strokeWidth: 5,
      align: "left",
      skewX: -0.18,
      shadowOffset: 3,
      maxWidth: 210,
    }
  );
  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, params.nameB.toUpperCase(), 210),
    rightBarX + barW - 8,
    66,
    {
      font: `900 18px ${EDITORIAL_FONTS.display}`,
      fill: "#FFFFFF",
      stroke: "#090B10",
      strokeWidth: 5,
      align: "right",
      skewX: 0.18,
      shadowOffset: 3,
      maxWidth: 210,
    }
  );

  // Squad Stock Orbs tucked near the center timer under each bar
  for (let i = 0; i < params.totalA; i++) {
    const alive = i < params.aliveA;
    const ox = leftBarX + barW - 14 - i * 18;
    ctx.fillStyle = alive ? "#46C8FF" : "#252C3D";
    ctx.strokeStyle = "#080A0F";
    ctx.lineWidth = 2;
    ctx.fillRect(ox - 5, 57, 11, 11);
    ctx.strokeRect(ox - 5, 57, 11, 11);
  }
  for (let i = 0; i < params.totalB; i++) {
    const alive = i < params.aliveB;
    const ox = rightBarX + 14 + i * 18;
    ctx.fillStyle = alive ? "#FF4A5A" : "#252C3D";
    ctx.strokeStyle = "#080A0F";
    ctx.lineWidth = 2;
    ctx.fillRect(ox - 5, 57, 11, 11);
    ctx.strokeRect(ox - 5, 57, 11, 11);
  }

  // Active Fighter Card Names subtle tag
  ctx.save();
  ctx.font = `700 11px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = "#A9C8EB";
  ctx.textAlign = "left";
  ctx.fillText(truncate(ctx, params.fighterNameA.toUpperCase(), 220), leftBarX + 8, 86);
  ctx.fillStyle = "#F5A8B0";
  ctx.textAlign = "right";
  ctx.fillText(truncate(ctx, params.fighterNameB.toUpperCase(), 220), rightBarX + barW - 8, 86);
  ctx.restore();
}

function drawBottomOverdriveMeters(
  ctx: SKRSContext2D,
  W: number,
  H: number,
  meterA: number,
  meterB: number,
  formatLabel: string
): void {
  const barW = 260;
  const barH = 14;
  const y = H - 30;

  // Left Overdrive Meter (A)
  drawOutlinedArcadeText(
    ctx,
    meterA >= 0.99 ? "BURST MAX" : `OVERDRIVE ${Math.round(meterA * 100)}%`,
    26,
    y - 14,
    {
      font: `900 13px ${EDITORIAL_FONTS.display}`,
      fill: meterA >= 0.99 ? "#FFE45E" : "#9FD8FF",
      strokeWidth: 4,
      align: "left",
      skewX: -0.16,
      shadowOffset: 2,
    }
  );
  drawSkewedBar(
    ctx,
    24,
    y,
    barW,
    barH,
    8,
    meterA,
    meterA,
    false,
    meterA >= 0.99 ? ["#FFE45E", "#F59E0B"] : ["#38BDF8", "#2563EB"],
    "#38BDF8"
  );

  // Right Overdrive Meter (B)
  drawOutlinedArcadeText(
    ctx,
    meterB >= 0.99 ? "BURST MAX" : `OVERDRIVE ${Math.round(meterB * 100)}%`,
    W - 26,
    y - 14,
    {
      font: `900 13px ${EDITORIAL_FONTS.display}`,
      fill: meterB >= 0.99 ? "#FFE45E" : "#FFA3AE",
      strokeWidth: 4,
      align: "right",
      skewX: 0.16,
      shadowOffset: 2,
    }
  );
  drawSkewedBar(
    ctx,
    W - 24 - barW,
    y,
    barW,
    barH,
    -8,
    meterB,
    meterB,
    true,
    meterB >= 0.99 ? ["#FFE45E", "#F59E0B"] : ["#FB7185", "#DC2626"],
    "#FB7185"
  );

  // Subtle center arena badge
  ctx.save();
  ctx.font = `700 11px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(232, 238, 248, 0.55)";
  ctx.fillText(`KAGERA ARENA · ${formatLabel.toUpperCase()}`, W / 2, H - 18);
  ctx.restore();
}

function selectHighlightEvents(events: readonly DuelRecap["events"][number][], maxCount = 6) {
  if (events.length <= maxCount) return [...events];
  const chosenIndices = new Set<number>([0, events.length - 1]);
  // Prioritize KOs, crits, and special techniques
  for (let i = 1; i < events.length - 1 && chosenIndices.size < maxCount; i++) {
    if (events[i].ko) chosenIndices.add(i);
  }
  for (let i = 1; i < events.length - 1 && chosenIndices.size < maxCount; i++) {
    if (events[i].isCrit || events[i].isTechnique) chosenIndices.add(i);
  }
  // Fill evenly across remaining timeline
  const step = (events.length - 1) / Math.max(1, maxCount - 1);
  for (let k = 1; k < maxCount - 1 && chosenIndices.size < maxCount; k++) {
    chosenIndices.add(Math.min(events.length - 2, Math.max(1, Math.round(k * step))));
  }
  return Array.from(chosenIndices)
    .sort((a, b) => a - b)
    .map((idx) => events[idx]);
}

export async function renderDuelRecapMedia(
  options: RenderDuelGifOptions
): Promise<DuelRecapMediaResult> {
  const { recap } = options;

  await Promise.all([
    ...recap.teamA.map((f) => ensureSignatureFrameLoaded(f.card.cosmetics.frame)),
    ...recap.teamB.map((f) => ensureSignatureFrameLoaded(f.card.cosmetics.frame)),
  ]);

  const W = DUEL_GIF_W;
  const H = DUEL_GIF_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Pre-render each fighter card once for blazing fast GIF encoding
  const teamACanvases = recap.teamA.map((f) =>
    renderCardToCanvas({
      card: f.card,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: options.artMap.get(f.card.characterId)?.artwork ?? null,
      crop: options.artMap.get(f.card.characterId)?.crop,
      timeSec: 0,
    })
  );
  const teamBCanvases = recap.teamB.map((f) =>
    renderCardToCanvas({
      card: f.card,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: options.artMap.get(f.card.characterId)?.artwork ?? null,
      crop: options.artMap.get(f.card.characterId)?.crop,
      timeSec: 0,
    })
  );

  const highlights = selectHighlightEvents(recap.events, 6);
  const encoder = GIFEncoder();
  let totalDurationMs = 0;

  // repeat: -1 omits NETSCAPE2.0 extension so the GIF plays ONCE and freezes on the final frame
  const encodeCurrentFrame = (delayMs: number) => {
    totalDurationMs += delayMs;
    const imgData = ctx.getImageData(0, 0, W, H);
    const palette = quantize(imgData.data, 128);
    const index = applyPalette(imgData.data, palette);
    encoder.writeFrame(index, W, H, { palette, delay: delayMs, repeat: -1 });
  };

  const cardW = 198;
  const cardH = 277;
  const baseLeftX = 166;
  const baseRightX = W - 166 - cardW;
  const baseCardY = 128;

  const drawFighterCard = (
    cardCanvas: ReturnType<typeof renderCardToCanvas> | null,
    x: number,
    y: number,
    rotDeg: number,
    opts: { hitFlash?: boolean; defeated?: boolean; ghostOffsetX?: number; spotlight?: boolean } = {}
  ) => {
    if (!cardCanvas) return;
    const cx = x + cardW / 2;
    const cy = y + cardH / 2;

    // Ground ellipse shadow on arena floor
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
    ctx.beginPath();
    ctx.ellipse(cx, y + cardH + 14, cardW * 0.48, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Motion afterimage trail when lunging
    if (opts.ghostOffsetX) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.translate(cx + opts.ghostOffsetX, cy);
      ctx.rotate((rotDeg * Math.PI) / 180);
      ctx.drawImage(cardCanvas, -cardW / 2, -cardH / 2, cardW, cardH);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((rotDeg * Math.PI) / 180);

    if (opts.spotlight) {
      ctx.shadowColor = "rgba(255, 224, 94, 0.72)";
      ctx.shadowBlur = 32;
    } else {
      ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 10;
    }

    if (opts.defeated) {
      ctx.globalAlpha = 0.42;
    }
    ctx.drawImage(cardCanvas, -cardW / 2, -cardH / 2, cardW, cardH);

    if (opts.hitFlash) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);
    }
    if (opts.defeated) {
      // Crisp K.O. shatter lines
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#FF2D43";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-cardW * 0.42, -cardH * 0.32);
      ctx.lineTo(cardW * 0.42, cardH * 0.32);
      ctx.moveTo(cardW * 0.36, -cardH * 0.36);
      ctx.lineTo(-cardW * 0.36, cardH * 0.36);
      ctx.stroke();
    }
    ctx.restore();
  };

  // --- FRAME 0: INTRO CLASH ("VS · FIGHT!") ---
  let activeIdxA = 0;
  let activeIdxB = 0;
  let hpPctA = 1;
  let hpPctB = 1;
  let aliveA = recap.teamA.length;
  let aliveB = recap.teamB.length;
  let meterA = 0.2;
  let meterB = 0.2;

  drawArcadeArenaStage(ctx, W, H, { shakeX: 0, shakeY: 0, flashAlpha: 0, impactSide: null });
  drawFighterCard(teamACanvases[0] ?? null, baseLeftX - 10, baseCardY, -2);
  drawFighterCard(teamBCanvases[0] ?? null, baseRightX + 10, baseCardY, 2);

  // Diagonal crimson clash ribbon behind "VS"
  ctx.save();
  ctx.fillStyle = "rgba(10, 12, 18, 0.82)";
  ctx.beginPath();
  ctx.moveTo(W / 2 - 120, 215);
  ctx.lineTo(W / 2 + 140, 195);
  ctx.lineTo(W / 2 + 120, 325);
  ctx.lineTo(W / 2 - 140, 345);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#FFE45E";
  ctx.stroke();
  drawOutlinedArcadeText(ctx, "VS", W / 2, 264, {
    font: `900 72px ${EDITORIAL_FONTS.display}`,
    fill: "#FFE45E",
    stroke: "#080A0F",
    strokeWidth: 10,
    skewX: -0.18,
    shadowOffset: 6,
  });
  drawOutlinedArcadeText(ctx, "FIGHT!", W / 2, 316, {
    font: `900 22px ${EDITORIAL_FONTS.display}`,
    fill: "#FF3B4E",
    strokeWidth: 6,
    skewX: -0.15,
    shadowOffset: 3,
  });
  ctx.restore();

  drawTopFightingHud(ctx, W, {
    nameA: options.nameA,
    nameB: options.nameB,
    fighterNameA: recap.teamA[0]?.name ?? options.nameA,
    fighterNameB: recap.teamB[0]?.name ?? options.nameB,
    artA: recap.teamA[0] ? options.artMap.get(recap.teamA[0].characterId)?.artwork ?? null : null,
    artB: recap.teamB[0] ? options.artMap.get(recap.teamB[0].characterId)?.artwork ?? null : null,
    hpPctA: 1,
    hpPctB: 1,
    chipPctA: 1,
    chipPctB: 1,
    aliveA,
    totalA: recap.teamA.length,
    aliveB,
    totalB: recap.teamB.length,
    centerLabel: "VS",
    centerHighlight: true,
  });
  drawBottomOverdriveMeters(ctx, W, H, meterA, meterB, recap.format);
  encodeCurrentFrame(520);

  // --- COMBAT EXCHANGE FRAMES (Impact + Recovery per highlight turn) ---
  let comboA = 0;
  let comboB = 0;

  for (let i = 0; i < highlights.length; i++) {
    const ev = highlights[i];
    const prevHpA = hpPctA;
    const prevHpB = hpPctB;

    if (ev.attackerSide === "A") {
      activeIdxA = Math.min(recap.teamA.length - 1, ev.attackerIndex);
      activeIdxB = Math.min(recap.teamB.length - 1, ev.defenderIndex);
      comboA += 1;
      comboB = 0;
      meterA = ev.isTechnique ? 0.15 : Math.min(1, meterA + 0.32);
      meterB = Math.min(1, meterB + 0.22);
    } else {
      activeIdxB = Math.min(recap.teamB.length - 1, ev.attackerIndex);
      activeIdxA = Math.min(recap.teamA.length - 1, ev.defenderIndex);
      comboB += 1;
      comboA = 0;
      meterB = ev.isTechnique ? 0.15 : Math.min(1, meterB + 0.32);
      meterA = Math.min(1, meterA + 0.22);
    }

    const normPct = (v: number) => Math.max(0, Math.min(1, v > 1 ? v / 100 : v));
    hpPctA = normPct(ev.teamAHpPct);
    hpPctB = normPct(ev.teamBHpPct);
    if (ev.ko) {
      if (ev.attackerSide === "A") aliveB = Math.max(0, aliveB - 1);
      else aliveA = Math.max(0, aliveA - 1);
    }

    const fA = recap.teamA[activeIdxA] ?? recap.teamA[0];
    const fB = recap.teamB[activeIdxB] ?? recap.teamB[0];
    const artA = fA ? options.artMap.get(fA.characterId)?.artwork ?? null : null;
    const artB = fB ? options.artMap.get(fB.characterId)?.artwork ?? null : null;
    const isHeavy = ev.isCrit || ev.isTechnique || ev.ko;

    // 1) IMPACT FRAME (Lunge + Slash VFX + Screen Shake + Hit Callout + Red Chip Bar!)
    const shakeMag = ev.ko ? 10 : isHeavy ? 7 : 4;
    const shakeX = ev.attackerSide === "A" ? shakeMag : -shakeMag;
    const shakeY = i % 2 === 0 ? -3 : 3;

    drawArcadeArenaStage(ctx, W, H, {
      shakeX,
      shakeY,
      flashAlpha: ev.ko ? 0.26 : isHeavy ? 0.12 : 0,
      impactSide: ev.attackerSide === "A" ? "B" : "A",
    });

    if (ev.attackerSide === "A") {
      // Defender B recoils first, then Attacker A lunges in front!
      drawFighterCard(teamBCanvases[activeIdxB] ?? null, baseRightX + 26, baseCardY - 4, 6, {
        hitFlash: true,
        defeated: ev.ko,
      });
      drawFighterCard(teamACanvases[activeIdxA] ?? null, baseLeftX + 78, baseCardY - 8, 5, {
        ghostOffsetX: -48,
      });
      drawStrikeSlashVfx(ctx, baseRightX + cardW * 0.45, baseCardY + cardH * 0.46, {
        isCrit: ev.isCrit,
        isTechnique: ev.isTechnique,
        isKo: ev.ko,
        fromLeft: true,
      });
    } else {
      drawFighterCard(teamACanvases[activeIdxA] ?? null, baseLeftX - 26, baseCardY - 4, -6, {
        hitFlash: true,
        defeated: ev.ko,
      });
      drawFighterCard(teamBCanvases[activeIdxB] ?? null, baseRightX - 78, baseCardY - 8, -5, {
        ghostOffsetX: 48,
      });
      drawStrikeSlashVfx(ctx, baseLeftX + cardW * 0.55, baseCardY + cardH * 0.46, {
        isCrit: ev.isCrit,
        isTechnique: ev.isTechnique,
        isKo: ev.ko,
        fromLeft: false,
      });
    }

    // Giant Comic/Arcade Hit Callout Stamp!
    const calloutX = ev.attackerSide === "A" ? 660 : 300;
    const calloutY = 392;
    const tagText = ev.ko
      ? "K.O.!!"
      : ev.isTechnique
        ? "OVERDRIVE!!"
        : ev.isCrit
          ? "CRITICAL!!"
          : (ev.attackerSide === "A" ? comboA : comboB) >= 2
            ? `${ev.attackerSide === "A" ? comboA : comboB} HIT COMBO!`
            : "DIRECT HIT!";
    const tagColor = ev.ko
      ? "#FF2D43"
      : ev.isTechnique
        ? "#3CE6FF"
        : ev.isCrit
          ? "#FFE45E"
          : "#FF6B4A";

    drawOutlinedArcadeText(ctx, tagText, calloutX, calloutY - 26, {
      font: `900 ${ev.ko ? 42 : 30}px ${EDITORIAL_FONTS.display}`,
      fill: tagColor,
      stroke: "#06080C",
      strokeWidth: 8,
      skewX: -0.18,
      shadowOffset: 5,
    });
    drawOutlinedArcadeText(ctx, `-${ev.damage.toLocaleString()} DMG`, calloutX, calloutY + 14, {
      font: `900 34px ${EDITORIAL_FONTS.display}`,
      fill: "#FFFFFF",
      stroke: "#06080C",
      strokeWidth: 8,
      skewX: -0.14,
      shadowOffset: 4,
    });

    drawTopFightingHud(ctx, W, {
      nameA: options.nameA,
      nameB: options.nameB,
      fighterNameA: fA?.name ?? options.nameA,
      fighterNameB: fB?.name ?? options.nameB,
      artA,
      artB,
      hpPctA,
      hpPctB,
      chipPctA: prevHpA,
      chipPctB: prevHpB,
      aliveA,
      totalA: recap.teamA.length,
      aliveB,
      totalB: recap.teamB.length,
      centerLabel: ev.ko ? "KO" : String(ev.turn).padStart(2, "0"),
      centerHighlight: ev.ko || isHeavy,
    });
    drawBottomOverdriveMeters(ctx, W, H, meterA, meterB, recap.format);
    encodeCurrentFrame(ev.ko ? 520 : isHeavy ? 420 : 340);

    // 2) QUICK RECOVERY / CHIP-DRAIN FRAME (smooth arcade pacing!)
    if (i < highlights.length - 1) {
      drawArcadeArenaStage(ctx, W, H, { shakeX: 0, shakeY: 0, flashAlpha: 0, impactSide: null });
      drawFighterCard(teamACanvases[activeIdxA] ?? null, baseLeftX, baseCardY, -1.5);
      drawFighterCard(teamBCanvases[activeIdxB] ?? null, baseRightX, baseCardY, 1.5);
      drawTopFightingHud(ctx, W, {
        nameA: options.nameA,
        nameB: options.nameB,
        fighterNameA: fA?.name ?? options.nameA,
        fighterNameB: fB?.name ?? options.nameB,
        artA,
        artB,
        hpPctA,
        hpPctB,
        chipPctA: hpPctA,
        chipPctB: hpPctB,
        aliveA,
        totalA: recap.teamA.length,
        aliveB,
        totalB: recap.teamB.length,
        centerLabel: String(ev.turn).padStart(2, "0"),
        centerHighlight: false,
      });
      drawBottomOverdriveMeters(ctx, W, H, meterA, meterB, recap.format);
      encodeCurrentFrame(190);
    }
  }

  // --- FINAL VICTORY / DEFEATED CLIMAX FRAME (also exported as crisp static PNG!) ---
  const finalHpA = recap.winnerSide === "A" ? Math.max(0.06, hpPctA) : 0;
  const finalHpB = recap.winnerSide === "B" ? Math.max(0.06, hpPctB) : 0;
  const finalAliveA = recap.winnerSide === "A" ? Math.max(1, aliveA) : 0;
  const finalAliveB = recap.winnerSide === "B" ? Math.max(1, aliveB) : 0;
  const winnerName = recap.winnerSide === "A" ? options.nameA : options.nameB;
  const isPlayerDefeat = Boolean(options.isAiOpponent && recap.winnerSide === "B");
  const fAEnd = recap.teamA[activeIdxA] ?? recap.teamA[0];
  const fBEnd = recap.teamB[activeIdxB] ?? recap.teamB[0];

  drawArcadeArenaStage(ctx, W, H, {
    shakeX: 0,
    shakeY: 0,
    flashAlpha: 0,
    impactSide: recap.winnerSide === "A" ? "B" : "A",
  });

  if (recap.winnerSide === "A") {
    drawFighterCard(teamBCanvases[activeIdxB] ?? null, baseRightX + 32, baseCardY + 14, 11, {
      defeated: true,
    });
    drawFighterCard(teamACanvases[activeIdxA] ?? null, baseLeftX + 26, baseCardY - 12, -2, {
      spotlight: true,
    });
  } else {
    drawFighterCard(teamACanvases[activeIdxA] ?? null, baseLeftX - 32, baseCardY + 14, -11, {
      defeated: true,
    });
    drawFighterCard(teamBCanvases[activeIdxB] ?? null, baseRightX - 26, baseCardY - 12, 2, {
      spotlight: true,
    });
  }

  // Dramatic Outcome Banner across center ("VICTORY!!" vs "DEFEATED")
  ctx.save();
  ctx.fillStyle = "rgba(8, 10, 16, 0.84)";
  ctx.fillRect(0, 222, W, 110);
  ctx.fillStyle = isPlayerDefeat ? "#FF2D43" : "#D91B24";
  ctx.fillRect(0, 222, W, 4);
  ctx.fillStyle = isPlayerDefeat ? "#991B1B" : "#FFE45E";
  ctx.fillRect(0, 328, W, 4);

  drawOutlinedArcadeText(ctx, isPlayerDefeat ? "DEFEATED" : "VICTORY!!", W / 2, 256, {
    font: `900 44px ${EDITORIAL_FONTS.display}`,
    fill: isPlayerDefeat ? "#FF3B4E" : "#FFE45E",
    strokeWidth: 9,
    skewX: -0.16,
    shadowOffset: 5,
  });
  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, `${winnerName.toUpperCase()} WINS`, 640),
    W / 2,
    294,
    {
      font: `900 20px ${EDITORIAL_FONTS.display}`,
      fill: "#FFFFFF",
      strokeWidth: 6,
      skewX: -0.1,
      shadowOffset: 3,
      maxWidth: 640,
    }
  );
  const deltaStr = options.ratingDeltaA >= 0 ? `+${options.ratingDeltaA}` : `${options.ratingDeltaA}`;
  ctx.font = `700 12.5px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "center";
  ctx.fillStyle = "#D7E2F2";
  ctx.fillText(
    `MVP: ${recap.mvpName.toUpperCase()} (${recap.mvpDamage.toLocaleString()} DMG)  ·  ${options.nameA.toUpperCase()} ${deltaStr} ELO`,
    W / 2,
    318
  );
  ctx.restore();

  drawTopFightingHud(ctx, W, {
    nameA: options.nameA,
    nameB: options.nameB,
    fighterNameA: fAEnd?.name ?? options.nameA,
    fighterNameB: fBEnd?.name ?? options.nameB,
    artA: fAEnd ? options.artMap.get(fAEnd.characterId)?.artwork ?? null : null,
    artB: fBEnd ? options.artMap.get(fBEnd.characterId)?.artwork ?? null : null,
    hpPctA: finalHpA,
    hpPctB: finalHpB,
    chipPctA: finalHpA,
    chipPctB: finalHpB,
    aliveA: finalAliveA,
    totalA: recap.teamA.length,
    aliveB: finalAliveB,
    totalB: recap.teamB.length,
    centerLabel: "KO",
    centerHighlight: true,
  });
  drawBottomOverdriveMeters(ctx, W, H, recap.winnerSide === "A" ? 1 : 0, recap.winnerSide === "B" ? 1 : 0, recap.format);

  // Capture crisp full-color 24-bit static PNG of the exact final screen
  const finalPngBuffer = canvas.toBuffer("image/png");

  encodeCurrentFrame(1400);
  encoder.finish();
  return {
    gifBuffer: Buffer.from(encoder.bytes()),
    finalPngBuffer,
    totalDurationMs,
  };
}

export async function renderDuelRecapGif(options: RenderDuelGifOptions): Promise<Buffer> {
  const { gifBuffer } = await renderDuelRecapMedia(options);
  return gifBuffer;
}

// ===========================================================================
// 3. WORLD BOSS RAID VERTICAL MOBILE POSTER (680 × 1020)
// ===========================================================================

export interface RenderRaidBossPosterOptions {
  raid: GuildRaidState;
  bossArtwork: LoadedNodeArtwork | null;
  bossCrop?: ArtCropConfig;
  contributorNames: ReadonlyMap<string, string>;
  now?: number;
}

export async function renderRaidBossPosterPng(
  options: RenderRaidBossPosterOptions
): Promise<Buffer> {
  const W = RAID_CARD_W;
  const H = RAID_CARD_H;
  const padX = 64;
  const contentW = W - padX * 2;
  const now = options.now ?? Date.now();
  const { raid } = options;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });
  drawReadingVeil(ctx, W, H, 735);

  const isDefeated = raid.status === "defeated";
  const hpRatio = raid.maxHp > 0 ? Math.max(0, raid.currentHp / raid.maxHp) : 0;
  const remMin = Math.max(0, Math.ceil((raid.expiresAt - now) / 60_000));
  const remLabel = isDefeated
    ? "BOSS SLAIN"
    : remMin >= 60
      ? `CLOSES IN ${Math.floor(remMin / 60)}H ${remMin % 60}M`
      : `CLOSES IN ${remMin}M`;

  // Minimal Top Eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = isDefeated ? EDITORIAL_COLORS.mint : "#F27972";
  ctx.fillText(`WORLD RAID BOSS  ·  ${remLabel}`, W / 2, 78);
  ctx.restore();

  // Prominent Boss Portrait Centered INSIDE Art-Book Border
  const portW = 456;
  const portH = 604;
  const portX = Math.round((W - portW) / 2);
  const portY = 116;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.88)";
  ctx.shadowBlur = 40;
  ctx.fillStyle = "#090D0B";
  ctx.fillRect(portX, portY, portW, portH);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(portX, portY, portW, portH);
  ctx.clip();
  const bg = ctx.createLinearGradient(portX, portY, portX, portY + portH);
  bg.addColorStop(0, "#2B0B0D");
  bg.addColorStop(1, "#080C0A");
  ctx.fillStyle = bg;
  ctx.fillRect(portX, portY, portW, portH);

  if (options.bossArtwork) {
    const rect = computeFullArtFitRect(
      options.bossArtwork.width,
      options.bossArtwork.height,
      portW,
      portH,
      options.bossArtwork.isTransparent,
      options.bossCrop
    );
    ctx.drawImage(
      options.bossArtwork.image,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      portX + rect.dx,
      portY + rect.dy,
      rect.dw,
      rect.dh
    );
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = isDefeated ? EDITORIAL_COLORS.mint : "rgba(221, 208, 184, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(portX + 0.5, portY + 0.5, portW - 1, portH - 1);
  ctx.restore();

  // Minimal Boss Name + Clean Vitality HP Bar
  drawStarHairlineRule(ctx, padX, W - padX, 764);

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 38px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncate(ctx, raid.bossName, contentW), W / 2, 822);

  ctx.font = `600 15px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(truncate(ctx, raid.bossTitle, contentW), W / 2, 852);
  ctx.restore();

  drawArchitecturalMeter(
    ctx,
    padX,
    884,
    contentW,
    hpRatio,
    "#7A1315",
    isDefeated ? EDITORIAL_COLORS.mint : "#F59E6C"
  );

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 15px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = isDefeated ? EDITORIAL_COLORS.mint : "#F59E6C";
  ctx.fillText(
    `${raid.currentHp.toLocaleString()} / ${raid.maxHp.toLocaleString()} HP  (${Math.round(hpRatio * 100)}%)`,
    W / 2,
    920
  );
  ctx.restore();

  return canvas.toBuffer("image/png");
}

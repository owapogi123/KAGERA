import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { runPacedRender } from "./renderCpuGuard";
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
// 2. NEO-POP COMIC-GRAPHIC ARCADE DUEL VFX (960 × 540 · 16:9 WIDESCREEN)
//    100% hand-coded crisp vector art inspired by Persona / ZZZ / Japanese
//    neo-pop action posters: crimson & acid-yellow sunbursts, Ben-Day halftone
//    screens, kinetic black ink-whip arcs, comic impact clouds, razor shards,
//    hazard tape accents, starburst "BANG!! / K.O.!!" stamps & play-once swap!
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

const POP = {
  ink: "#09090D",
  white: "#FFFFFF",
  crimson: "#E8192C",
  crimsonDark: "#9E0D1B",
  yellow: "#FFE600",
  amber: "#FFB800",
  cyan: "#00D8FF",
  cobalt: "#1652F0",
  mint: "#2EF2B8",
  slateBg: "#12131B",
  slateMid: "#1B1E2B",
} as const;

function drawSunburstRays(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  rayCount: number,
  radius: number,
  colorA: string,
  colorB: string,
  rotationOffset = 0
): void {
  ctx.save();
  const step = (Math.PI * 2) / rayCount;
  for (let i = 0; i < rayCount; i++) {
    const a0 = rotationOffset + i * step;
    const a1 = a0 + step * 0.52;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius);
    ctx.lineTo(cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fill();
  }
  ctx.restore();
}

function drawHalftoneBurst(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  maxR: number,
  color: string,
  spacing = 14,
  maxDotR = 4.4
): void {
  ctx.save();
  ctx.fillStyle = color;
  const startX = Math.floor((cx - maxR) / spacing) * spacing;
  const endX = Math.ceil((cx + maxR) / spacing) * spacing;
  const startY = Math.floor((cy - maxR) / spacing) * spacing;
  const endY = Math.ceil((cy + maxR) / spacing) * spacing;
  for (let y = startY; y <= endY; y += spacing) {
    const rowShift = ((Math.round(y / spacing) & 1) === 1 ? spacing * 0.5 : 0);
    for (let x = startX; x <= endX; x += spacing) {
      const px = x + rowShift;
      const dist = Math.hypot(px - cx, y - cy);
      if (dist > maxR) continue;
      const t = 1 - dist / maxR;
      const r = maxDotR * (0.22 + 0.78 * t);
      if (r < 1.1) continue;
      ctx.beginPath();
      ctx.arc(px, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawHazardStripeBar(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colorA: string,
  colorB: string,
  stripeW = 14
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = colorA;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = colorB;
  for (let sx = x - h; sx < x + w + h; sx += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(sx, y + h);
    ctx.lineTo(sx + stripeW, y + h);
    ctx.lineTo(sx + stripeW + h, y);
    ctx.lineTo(sx + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawBarcodeStamp(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  label: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  const bars = [2, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 3, 1, 2, 1, 2, 3, 1, 2, 1];
  const totalUnits = bars.reduce((a, b) => a + b, 0) + bars.length;
  const unitW = w / totalUnits;
  let curX = x;
  for (let i = 0; i < bars.length; i++) {
    const bw = bars[i] * unitW;
    ctx.fillRect(curX, y, bw, h);
    curX += bw + unitW;
  }
  ctx.font = `800 9px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText(label, x + w, y + h + 3);
  ctx.restore();
}

function drawComicStarburst(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number,
  fill: string,
  stroke: string = POP.ink,
  strokeWidth = 5,
  rotation = 0,
  scaleX = 1.38
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scaleX, 1);
  ctx.rotate(rotation);

  const tracePoly = (ox: number, oy: number) => {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const ang = (i * Math.PI) / points;
      const jitter = i % 4 === 0 ? 1.12 : i % 2 === 0 ? 0.94 : 1;
      const r = (i % 2 === 0 ? outerR : innerR) * jitter;
      const px = ox + Math.cos(ang) * r;
      const py = oy + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Solid ink offset drop shadow
  tracePoly(5, 6);
  ctx.fillStyle = POP.ink;
  ctx.fill();

  // Main jagged comic starburst
  tracePoly(0, 0);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineJoin = "miter";
  ctx.miterLimit = 3;
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

function drawComicCloudPuff(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  scale = 1,
  flip = false
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip ? -scale : scale, scale);

  // Stylized graphic kumo cloud silhouette (bold ink outline, stark white fill)
  const drawShape = () => {
    ctx.beginPath();
    ctx.moveTo(-34, 14);
    ctx.bezierCurveTo(-46, 12, -46, -8, -30, -10);
    ctx.bezierCurveTo(-28, -28, -4, -32, 6, -18);
    ctx.bezierCurveTo(18, -32, 42, -22, 38, -4);
    ctx.bezierCurveTo(52, 0, 50, 18, 34, 18);
    ctx.lineTo(-28, 18);
    ctx.closePath();
  };

  // Hard ink shadow
  ctx.save();
  ctx.translate(4, 4);
  drawShape();
  ctx.fillStyle = POP.ink;
  ctx.fill();
  ctx.restore();

  drawShape();
  ctx.fillStyle = POP.white;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = POP.ink;
  ctx.stroke();

  // Japanese cloud inner swirl accent
  ctx.beginPath();
  ctx.arc(6, 0, 8, Math.PI * 0.15, Math.PI * 1.45);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = POP.ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-16, 4, 5.5, Math.PI * 0.9, Math.PI * 2.15);
  ctx.stroke();
  ctx.restore();
}

function drawKineticInkWhip(
  ctx: SKRSContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  arcLift: number,
  accentColor: string
): void {
  ctx.save();
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2 + arcLift;

  // Bright neo-pop outer trail
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(mx, my - 10, x1, y1);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.stroke();

  // Sweeping razor-black calligraphic whip line (reference signature!)
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 2);
  ctx.quadraticCurveTo(mx, my + 4, x1, y1);
  ctx.strokeStyle = POP.ink;
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.stroke();

  // Secondary parallel hair-whip loop
  ctx.beginPath();
  ctx.moveTo(x0 + 18, y0 - 16);
  ctx.quadraticCurveTo(mx + 14, my - 34, x1 - 12, y1 + 12);
  ctx.strokeStyle = POP.ink;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
}

function drawRazorPanelRibbon(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  slant: number,
  fill: string,
  borderColor: string = POP.ink,
  borderWidth = 4.5
): void {
  ctx.save();
  const trace = (ox: number, oy: number) => {
    ctx.beginPath();
    ctx.moveTo(x + ox + slant, y + oy);
    ctx.lineTo(x + ox + w + slant, y + oy);
    ctx.lineTo(x + ox + w, y + oy + h);
    ctx.lineTo(x + ox, y + oy + h);
    ctx.closePath();
  };
  trace(6, 7);
  ctx.fillStyle = POP.ink;
  ctx.fill();

  trace(0, 0);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = borderWidth;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
  ctx.restore();
}

function drawArcadeArenaStage(
  ctx: SKRSContext2D,
  W: number,
  H: number,
  options: {
    shakeX: number;
    shakeY: number;
    flashAlpha: number;
    impactSide: "A" | "B" | null;
    mode?: "standoff" | "clash" | "impact" | "heavy" | "victory" | "defeat";
    accentColor?: string;
    seed?: number;
  }
): void {
  const { shakeX, shakeY, flashAlpha, impactSide } = options;
  const mode = options.mode ?? "standoff";
  const accent = options.accentColor ?? POP.yellow;
  const seed = options.seed ?? 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);

  if (mode === "clash") {
    // High-energy diagonal split-screen (Cobalt/Cyan Left vs Crimson Right + Acid Yellow center flare!)
    ctx.fillStyle = POP.crimson;
    ctx.fillRect(-30, -30, W + 60, H + 60);

    // Left electric cobalt diagonal slash
    ctx.fillStyle = POP.cobalt;
    ctx.beginPath();
    ctx.moveTo(-30, -30);
    ctx.lineTo(W * 0.56, -30);
    ctx.lineTo(W * 0.42, H + 30);
    ctx.lineTo(-30, H + 30);
    ctx.closePath();
    ctx.fill();

    // Sunburst rays radiating from clash center
    drawSunburstRays(
      ctx,
      W / 2,
      H * 0.48,
      20,
      700,
      "rgba(255, 230, 0, 0.24)",
      "rgba(9, 9, 13, 0.16)",
      0.15
    );

    // Diagonal lightning divider bar
    ctx.fillStyle = POP.yellow;
    ctx.beginPath();
    ctx.moveTo(W * 0.56 - 14, -30);
    ctx.lineTo(W * 0.56 + 18, -30);
    ctx.lineTo(W * 0.42 + 18, H + 30);
    ctx.lineTo(W * 0.42 - 14, H + 30);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = POP.ink;
    ctx.stroke();

    // Pop-art Ben-Day halftone patches on both flanks
    drawHalftoneBurst(ctx, 130, 260, 170, "rgba(0, 216, 255, 0.34)", 14, 4.4);
    drawHalftoneBurst(ctx, W - 130, 260, 170, "rgba(255, 230, 0, 0.34)", 14, 4.4);
  } else if (mode === "heavy" || mode === "impact") {
    // EXPLOSIVE "BANG BANG BANG!" NEO-POP ACTION STAGE!
    const isHeavy = mode === "heavy";
    ctx.fillStyle = isHeavy ? POP.crimson : "#161824";
    ctx.fillRect(-30, -30, W + 60, H + 60);

    const focalX = impactSide === "B" ? 685 : impactSide === "A" ? 275 : W / 2;
    const focalY = 268;

    // Alternating bold sunburst wedges erupting from impact point
    drawSunburstRays(
      ctx,
      focalX,
      focalY,
      24,
      920,
      isHeavy ? "rgba(255, 230, 0, 0.42)" : "rgba(232, 25, 44, 0.32)",
      isHeavy ? "rgba(9, 9, 13, 0.24)" : "rgba(0, 216, 255, 0.12)",
      seed * 0.18
    );

    // Dramatic angled graphic shard panels (just like the reference's stark white/yellow/blue geometric cuts!)
    ctx.save();
    ctx.fillStyle = POP.ink;
    ctx.beginPath();
    ctx.moveTo(-20, H - 156);
    ctx.lineTo(W + 20, H - 196);
    ctx.lineTo(W + 20, H + 30);
    ctx.lineTo(-20, H + 30);
    ctx.closePath();
    ctx.fill();

    // Accent diagonal laser cut line across background
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-20, H - 160);
    ctx.lineTo(W + 20, H - 200);
    ctx.lineTo(W + 20, H - 188);
    ctx.lineTo(-20, H - 148);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = POP.ink;
    ctx.stroke();

    // Secondary bright cobalt/cyan geometric shard behind attacker
    const shardX = impactSide === "B" ? 70 : W - 290;
    ctx.fillStyle = impactSide === "B" ? POP.cobalt : POP.crimsonDark;
    ctx.beginPath();
    ctx.moveTo(shardX, 95);
    ctx.lineTo(shardX + 230, 128);
    ctx.lineTo(shardX + 185, 405);
    ctx.lineTo(shardX - 24, 375);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = POP.ink;
    ctx.stroke();
    ctx.restore();

    // Pop-art halftone burst around impact focal point
    drawHalftoneBurst(
      ctx,
      focalX,
      focalY,
      210,
      isHeavy ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 230, 0, 0.24)",
      14,
      4.5
    );
  } else if (mode === "victory" || mode === "defeat") {
    // High-impact Neo-Pop Poster Finale!
    const isDefeat = mode === "defeat";
    ctx.fillStyle = isDefeat ? "#130B10" : POP.crimson;
    ctx.fillRect(-30, -30, W + 60, H + 60);

    drawSunburstRays(
      ctx,
      W / 2,
      H * 0.48,
      26,
      820,
      isDefeat ? "rgba(232, 25, 44, 0.42)" : "rgba(255, 230, 0, 0.44)",
      isDefeat ? "rgba(9, 9, 13, 0.55)" : "rgba(158, 13, 27, 0.35)",
      0.08
    );

    // Graphic diagonal dark floor cut
    ctx.fillStyle = POP.ink;
    ctx.beginPath();
    ctx.moveTo(-20, 366);
    ctx.lineTo(W + 20, 336);
    ctx.lineTo(W + 20, H + 20);
    ctx.lineTo(-20, H + 20);
    ctx.closePath();
    ctx.fill();

    // Bold angled comic panel behind winner
    ctx.save();
    ctx.fillStyle = isDefeat ? "#2A0A12" : POP.cobalt;
    ctx.beginPath();
    ctx.moveTo(W * 0.14, 92);
    ctx.lineTo(W * 0.86, 76);
    ctx.lineTo(W * 0.82, 412);
    ctx.lineTo(W * 0.1, 428);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = POP.ink;
    ctx.stroke();
    ctx.restore();

    drawHalftoneBurst(
      ctx,
      W / 2,
      H / 2,
      290,
      isDefeat ? "rgba(232, 25, 44, 0.26)" : "rgba(255, 230, 0, 0.26)",
      15,
      4.6
    );
  } else {
    // Standoff / Recovery frame — crisp graphic ink-slate with angled Crimson & Cyan comic panels
    ctx.fillStyle = POP.slateBg;
    ctx.fillRect(-30, -30, W + 60, H + 60);

    // Left electric blue angled graphic block
    ctx.fillStyle = "rgba(22, 82, 240, 0.34)";
    ctx.beginPath();
    ctx.moveTo(-20, 72);
    ctx.lineTo(395, 72);
    ctx.lineTo(315, 344);
    ctx.lineTo(-20, 344);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = POP.ink;
    ctx.stroke();

    // Right crimson angled graphic block
    ctx.fillStyle = "rgba(232, 25, 44, 0.34)";
    ctx.beginPath();
    ctx.moveTo(W + 20, 72);
    ctx.lineTo(W - 395, 72);
    ctx.lineTo(W - 315, 344);
    ctx.lineTo(W + 20, 344);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = POP.ink;
    ctx.stroke();

    // Subtle Ben-Day halftone corner accents
    drawHalftoneBurst(ctx, 90, 190, 140, "rgba(0, 216, 255, 0.22)", 14, 3.8);
    drawHalftoneBurst(ctx, W - 90, 190, 140, "rgba(232, 25, 44, 0.24)", 14, 3.8);

    // Crisp perspective arena floor with hazard stripe horizon trim
    ctx.fillStyle = "#0D0F16";
    ctx.fillRect(-20, 344, W + 40, H - 324);
    drawHazardStripeBar(ctx, -20, 340, W + 40, 8, POP.yellow, POP.ink, 16);

    // Perspective vector floor lines
    ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
    ctx.lineWidth = 1.4;
    const vanishX = W / 2;
    for (let i = -7; i <= 7; i++) {
      ctx.beginPath();
      ctx.moveTo(vanishX + i * 42, 348);
      ctx.lineTo(vanishX + i * 124, H + 20);
      ctx.stroke();
    }
    for (const dy of [376, 414, 462]) {
      ctx.beginPath();
      ctx.moveTo(-20, dy);
      ctx.lineTo(W + 20, dy);
      ctx.stroke();
    }
  }

  // Manga impact speed-lines radiating inward on attack frames
  if (impactSide) {
    ctx.save();
    const focalX = impactSide === "B" ? 680 : 280;
    const focalY = 272;
    for (let i = 0; i < 34; i++) {
      const ang = (i / 34) * Math.PI * 2 + seed * 0.07;
      const r1 = 152 + (i % 3) * 26;
      const r2 = 620;
      ctx.strokeStyle = i % 3 === 0 ? "rgba(255, 255, 255, 0.38)" : "rgba(9, 9, 13, 0.45)";
      ctx.lineWidth = i % 2 === 0 ? 3.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(focalX + Math.cos(ang) * r1, focalY + Math.sin(ang) * r1);
      ctx.lineTo(focalX + Math.cos(ang) * r2, focalY + Math.sin(ang) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255, 248, 224, ${flashAlpha})`;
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
  const buildPath = (bx: number, bw: number, ox = 0, oy = 0) => {
    ctx.beginPath();
    ctx.moveTo(bx + ox + skew, y + oy);
    ctx.lineTo(bx + ox + bw + skew, y + oy);
    ctx.lineTo(bx + ox + bw, y + oy + h);
    ctx.lineTo(bx + ox, y + oy + h);
    ctx.closePath();
  };

  ctx.save();
  // Hard comic ink drop-shadow
  buildPath(x, w, 4, 4);
  ctx.fillStyle = POP.ink;
  ctx.fill();

  // Outer bold ink + stark white comic casing
  buildPath(x, w);
  ctx.fillStyle = POP.ink;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = POP.white;
  ctx.stroke();

  // Clip interior
  ctx.clip();
  ctx.fillStyle = "#181B26";
  ctx.fillRect(x - 18, y, w + 36, h);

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

  // Hot crimson trailing chip-damage bar
  if (clampedChip > clampedFill) {
    drawSegment(clampedChip, chipColor);
  }

  // Main HP gradient
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, fillColors[0]);
  grad.addColorStop(1, fillColors[1]);
  drawSegment(clampedFill, grad);

  // Sharp top specular highlight bar (authentic arcade gloss)
  ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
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
  const cut = 12;
  const trace = (ox = 0, oy = 0) => {
    ctx.beginPath();
    if (!mirror) {
      ctx.moveTo(x + ox, y + oy);
      ctx.lineTo(x + ox + size - cut, y + oy);
      ctx.lineTo(x + ox + size, y + oy + cut);
      ctx.lineTo(x + ox + size, y + oy + size);
      ctx.lineTo(x + ox + cut, y + oy + size);
      ctx.lineTo(x + ox, y + oy + size - cut);
    } else {
      ctx.moveTo(x + ox + cut, y + oy);
      ctx.lineTo(x + ox + size, y + oy);
      ctx.lineTo(x + ox + size, y + oy + size - cut);
      ctx.lineTo(x + ox + size - cut, y + oy + size);
      ctx.lineTo(x + ox, y + oy + size);
      ctx.lineTo(x + ox, y + oy + cut);
    }
    ctx.closePath();
  };

  // Hard comic ink shadow
  trace(4, 4);
  ctx.fillStyle = POP.ink;
  ctx.fill();

  trace();
  ctx.fillStyle = POP.ink;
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
    ctx.fillStyle = POP.yellow;
    ctx.font = `900 32px ${EDITORIAL_FONTS.display}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackLetter.toUpperCase(), x + size / 2, y + size / 2);
  }
  ctx.restore();

  trace();
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = POP.ink;
  ctx.stroke();
  ctx.lineWidth = 2.5;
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
    ctx.fillStyle = POP.ink;
    ctx.fillText(text, sh, sh, options.maxWidth);
  }
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  ctx.lineWidth = options.strokeWidth ?? 6;
  ctx.strokeStyle = options.stroke ?? POP.ink;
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
    ? POP.crimson
    : options.isTechnique
      ? POP.cyan
      : options.isCrit
        ? POP.yellow
        : "#FF3B4E";
  const secondary = options.isTechnique ? "#E6FCFF" : POP.white;

  ctx.save();
  ctx.translate(targetX, targetY);

  // Outer jagged comic impact flash behind blades
  if (options.isCrit || options.isTechnique || options.isKo) {
    drawComicStarburst(
      ctx,
      0,
      0,
      options.isKo ? 92 : 76,
      options.isKo ? 40 : 32,
      10,
      options.isTechnique ? POP.cyan : POP.yellow,
      POP.ink,
      4.5,
      dir * 0.2,
      1.15
    );
  }

  // Crisp cel-shaded multi-slash crescent blades
  const slashAngles = options.isCrit || options.isKo ? [-0.66, 0.28, -0.18] : [-0.52, 0.16];
  for (let i = 0; i < slashAngles.length; i++) {
    ctx.save();
    ctx.rotate(slashAngles[i] * dir);
    const len = (options.isKo ? 205 : options.isCrit ? 182 : 148) - i * 18;
    const thick = (options.isKo ? 22 : 16) - i * 3;

    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -thick, len, 0);
    ctx.quadraticCurveTo(0, thick * 0.44, -len, 0);
    ctx.closePath();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = POP.ink;
    ctx.stroke();
    ctx.fillStyle = i === 0 ? primary : secondary;
    ctx.fill();
    ctx.restore();
  }

  // Sharp 4-point impact starburst core
  const starR = options.isKo ? 62 : options.isCrit ? 50 : 38;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? starR : starR * 0.24;
    const a = (i * Math.PI) / 4;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.lineWidth = 4;
  ctx.strokeStyle = POP.ink;
  ctx.stroke();
  ctx.fillStyle = secondary;
  ctx.fill();

  // Sharp comic debris shards flying outward
  const sparkCount = options.isCrit || options.isKo ? 12 : 7;
  for (let i = 0; i < sparkCount; i++) {
    const ang = ((i / sparkCount) * Math.PI * 1.5 - 0.75) * dir + (dir < 0 ? Math.PI : 0);
    const dist = 60 + (i % 3) * 36;
    const sx = Math.cos(ang) * dist;
    const sy = Math.sin(ang) * dist;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    ctx.fillStyle = i % 3 === 0 ? POP.yellow : i % 2 === 0 ? primary : secondary;
    ctx.strokeStyle = POP.ink;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(0, -5);
    ctx.lineTo(16, 0);
    ctx.lineTo(0, 5);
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
  // Left & Right Chamfered Portrait Badges
  drawPortraitBadge(ctx, params.artA, params.nameA[0] ?? "A", 18, 14, 70, POP.cyan, false);
  drawPortraitBadge(ctx, params.artB, params.nameB[0] ?? "B", W - 88, 14, 70, POP.crimson, true);

  // HP Bars draining inward toward the Center Timer Plate
  const barY = 20;
  const barH = 26;
  const barW = 326;
  const leftBarX = 96;
  const rightBarX = W - 96 - barW;

  const colorsA: [string, string] =
    params.hpPctA <= 0.25 ? ["#FF4D4D", "#C81020"] : [POP.yellow, POP.amber];
  const colorsB: [string, string] =
    params.hpPctB <= 0.25 ? ["#FF4D4D", "#C81020"] : [POP.yellow, POP.amber];

  drawSkewedBar(ctx, leftBarX, barY, barW, barH, 10, params.hpPctA, params.chipPctA, true, colorsA, POP.crimson);
  drawSkewedBar(ctx, rightBarX, barY, barW, barH, -10, params.hpPctB, params.chipPctB, false, colorsB, POP.crimson);

  // Center Bold Turn / KO Plate (Neo-Pop ink + acid yellow/crimson)
  ctx.save();
  const cx = W / 2;
  const tracePlate = (ox = 0, oy = 0) => {
    ctx.beginPath();
    ctx.moveTo(cx - 48 + ox, 10 + oy);
    ctx.lineTo(cx + 48 + ox, 10 + oy);
    ctx.lineTo(cx + 39 + ox, 66 + oy);
    ctx.lineTo(cx - 39 + ox, 66 + oy);
    ctx.closePath();
  };
  tracePlate(4, 4);
  ctx.fillStyle = POP.ink;
  ctx.fill();

  tracePlate();
  ctx.fillStyle = params.centerHighlight ? POP.crimson : POP.ink;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = params.centerHighlight ? POP.yellow : POP.white;
  ctx.stroke();

  drawOutlinedArcadeText(ctx, params.centerLabel, cx, 39, {
    font: `900 26px ${EDITORIAL_FONTS.display}`,
    fill: params.centerHighlight ? POP.yellow : POP.white,
    strokeWidth: 5,
    shadowOffset: 2,
  });
  ctx.restore();

  // Slanted High-Contrast Black Nameplate Tags (100% readable on ANY bright pop background!)
  ctx.save();
  // Left nameplate tag
  ctx.fillStyle = POP.ink;
  ctx.beginPath();
  ctx.moveTo(leftBarX + 4, 52);
  ctx.lineTo(leftBarX + 224, 52);
  ctx.lineTo(leftBarX + 216, 76);
  ctx.lineTo(leftBarX - 2, 76);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = POP.cyan;
  ctx.fillRect(leftBarX + 2, 52, 5, 24);

  // Right nameplate tag
  ctx.fillStyle = POP.ink;
  ctx.beginPath();
  ctx.moveTo(rightBarX + barW - 224, 52);
  ctx.lineTo(rightBarX + barW - 4, 52);
  ctx.lineTo(rightBarX + barW + 2, 76);
  ctx.lineTo(rightBarX + barW - 216, 76);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = POP.crimson;
  ctx.fillRect(rightBarX + barW - 7, 52, 5, 24);
  ctx.restore();

  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, params.nameA.toUpperCase(), 196),
    leftBarX + 14,
    64,
    {
      font: `900 17px ${EDITORIAL_FONTS.display}`,
      fill: POP.white,
      stroke: POP.ink,
      strokeWidth: 4,
      align: "left",
      skewX: -0.16,
      shadowOffset: 2,
      maxWidth: 196,
    }
  );
  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, params.nameB.toUpperCase(), 196),
    rightBarX + barW - 14,
    64,
    {
      font: `900 17px ${EDITORIAL_FONTS.display}`,
      fill: POP.white,
      stroke: POP.ink,
      strokeWidth: 4,
      align: "right",
      skewX: 0.16,
      shadowOffset: 2,
      maxWidth: 196,
    }
  );

  // Squad Stock Orbs tucked near the center timer under each bar
  for (let i = 0; i < params.totalA; i++) {
    const alive = i < params.aliveA;
    const ox = leftBarX + barW - 14 - i * 18;
    ctx.fillStyle = alive ? POP.cyan : "#252936";
    ctx.strokeStyle = POP.ink;
    ctx.lineWidth = 2.5;
    ctx.fillRect(ox - 5, 57, 12, 12);
    ctx.strokeRect(ox - 5, 57, 12, 12);
  }
  for (let i = 0; i < params.totalB; i++) {
    const alive = i < params.aliveB;
    const ox = rightBarX + 14 + i * 18;
    ctx.fillStyle = alive ? POP.crimson : "#252936";
    ctx.strokeStyle = POP.ink;
    ctx.lineWidth = 2.5;
    ctx.fillRect(ox - 5, 57, 12, 12);
    ctx.strokeRect(ox - 5, 57, 12, 12);
  }

  // Active Fighter Card Name micro-pill
  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, params.fighterNameA.toUpperCase(), 210),
    leftBarX + 10,
    88,
    {
      font: `800 11px ${EDITORIAL_FONTS.mono}`,
      fill: POP.cyan,
      stroke: POP.ink,
      strokeWidth: 4,
      align: "left",
      shadowOffset: 0,
      maxWidth: 210,
    }
  );
  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, params.fighterNameB.toUpperCase(), 210),
    rightBarX + barW - 10,
    88,
    {
      font: `800 11px ${EDITORIAL_FONTS.mono}`,
      fill: POP.yellow,
      stroke: POP.ink,
      strokeWidth: 4,
      align: "right",
      shadowOffset: 0,
      maxWidth: 210,
    }
  );
}

function drawBottomOverdriveMeters(
  ctx: SKRSContext2D,
  W: number,
  H: number,
  meterA: number,
  meterB: number,
  formatLabel: string
): void {
  const barW = 248;
  const barH = 14;
  const y = H - 28;

  // Left Overdrive Meter (A)
  drawOutlinedArcadeText(
    ctx,
    meterA >= 0.99 ? "BURST MAX!!" : `OVERDRIVE ${Math.round(meterA * 100)}%`,
    26,
    y - 14,
    {
      font: `900 13px ${EDITORIAL_FONTS.display}`,
      fill: meterA >= 0.99 ? POP.yellow : POP.cyan,
      strokeWidth: 4.5,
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
    meterA >= 0.99 ? [POP.yellow, POP.amber] : [POP.cyan, POP.cobalt],
    POP.cyan
  );

  // Right Overdrive Meter (B)
  drawOutlinedArcadeText(
    ctx,
    meterB >= 0.99 ? "BURST MAX!!" : `OVERDRIVE ${Math.round(meterB * 100)}%`,
    W - 26,
    y - 14,
    {
      font: `900 13px ${EDITORIAL_FONTS.display}`,
      fill: meterB >= 0.99 ? POP.yellow : "#FF6B7A",
      strokeWidth: 4.5,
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
    meterB >= 0.99 ? [POP.yellow, POP.amber] : ["#FF4A5A", POP.crimson],
    POP.crimson
  );

  // Center neo-pop editorial barcode & arena serial badge
  drawBarcodeStamp(
    ctx,
    W / 2 - 64,
    H - 36,
    128,
    15,
    "rgba(255, 255, 255, 0.72)",
    `KAGERA // ${formatLabel.toUpperCase()}-LIVE`
  );
}

function selectHighlightEvents(events: readonly DuelRecap["events"][number][], maxCount = 6) {
  if (events.length <= maxCount) return [...events];
  const chosenIndices = new Set<number>([0, events.length - 1]);
  for (let i = 1; i < events.length - 1 && chosenIndices.size < maxCount; i++) {
    if (events[i].ko) chosenIndices.add(i);
  }
  for (let i = 1; i < events.length - 1 && chosenIndices.size < maxCount; i++) {
    if (events[i].isCrit || events[i].isTechnique) chosenIndices.add(i);
  }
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
  return runPacedRender(async () => {
  const { recap } = options;

  await Promise.all([
    ...recap.teamA.map((f) => ensureSignatureFrameLoaded(f.card.cosmetics.frame)),
    ...recap.teamB.map((f) => ensureSignatureFrameLoaded(f.card.cosmetics.frame)),
  ]);

  const W = DUEL_GIF_W;
  const H = DUEL_GIF_H;
  const GIF_OUT_W = 640;
  const GIF_OUT_H = 360;
  // Render directly onto the 640x360 output buffer via logical 960x540 transform -> 2.25x less pixel fill CPU!
  const canvas = createCanvas(GIF_OUT_W, GIF_OUT_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.scale(GIF_OUT_W / W, GIF_OUT_H / H);

  // Lazy-render ONLY the fighter cards that actually appear in highlight frames (avoids unused 3v3/5v5 card renders!)
  const teamACanvasCache = new Map<number, ReturnType<typeof renderCardToCanvas>>();
  const teamBCanvasCache = new Map<number, ReturnType<typeof renderCardToCanvas>>();
  const getTeamACanvas = (idx: number): ReturnType<typeof renderCardToCanvas> | null => {
    const f = recap.teamA[idx];
    if (!f) return null;
    const hit = teamACanvasCache.get(idx);
    if (hit) return hit;
    const built = renderCardToCanvas({
      card: f.card,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: options.artMap.get(f.card.characterId)?.artwork ?? null,
      crop: options.artMap.get(f.card.characterId)?.crop,
      timeSec: 0,
    });
    teamACanvasCache.set(idx, built);
    return built;
  };
  const getTeamBCanvas = (idx: number): ReturnType<typeof renderCardToCanvas> | null => {
    const f = recap.teamB[idx];
    if (!f) return null;
    const hit = teamBCanvasCache.get(idx);
    if (hit) return hit;
    const built = renderCardToCanvas({
      card: f.card,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: options.artMap.get(f.card.characterId)?.artwork ?? null,
      crop: options.artMap.get(f.card.characterId)?.crop,
      timeSec: 0,
    });
    teamBCanvasCache.set(idx, built);
    return built;
  };

  const highlights = selectHighlightEvents(recap.events, 3);

  const encoder = GIFEncoder();
  let totalDurationMs = 0;
  let sharedPalette: ReturnType<typeof quantize> | null = null;
  const yieldCpu = () => new Promise<void>((resolve) => setTimeout(resolve, 26));

  // repeat: -1 omits NETSCAPE2.0 extension so the GIF plays ONCE and freezes on the final frame.
  // Renders directly at 640x360 + single rgb444 shared palette + yields between frames to stay well under 35% CPU!
  const encodeCurrentFrame = async (delayMs: number, refreshPalette = false) => {
    totalDurationMs += delayMs;
    const imgData = ctx.getImageData(0, 0, GIF_OUT_W, GIF_OUT_H);
    const useNewPalette = !sharedPalette || refreshPalette;
    const palette = useNewPalette ? quantize(imgData.data, 128, { format: "rgb444" }) : sharedPalette!;
    if (!sharedPalette) sharedPalette = palette;
    const index = applyPalette(imgData.data, palette, "rgb444");
    encoder.writeFrame(index, GIF_OUT_W, GIF_OUT_H, {
      palette: useNewPalette ? palette : undefined,
      delay: delayMs,
      repeat: -1,
    });
    await yieldCpu();
  };

  const cardW = 198;
  const cardH = 277;
  const baseLeftX = 152;
  const baseRightX = W - 152 - cardW;
  const baseCardY = 128;

  const drawFighterCard = (
    cardCanvas: ReturnType<typeof renderCardToCanvas> | null,
    x: number,
    y: number,
    rotDeg: number,
    opts: {
      hitFlash?: boolean;
      defeated?: boolean;
      ghostOffsetX?: number;
      spotlight?: boolean;
      rimColor?: string;
    } = {}
  ) => {
    if (!cardCanvas) return;
    const cx = x + cardW / 2;
    const cy = y + cardH / 2;

    // Ground ellipse shadow on arena floor
    ctx.save();
    ctx.fillStyle = "rgba(9, 9, 13, 0.72)";
    ctx.beginPath();
    ctx.ellipse(cx, y + cardH + 14, cardW * 0.5, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // High-energy motion afterimage ghost when lunging
    if (opts.ghostOffsetX) {
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.translate(cx + opts.ghostOffsetX, cy);
      ctx.rotate((rotDeg * Math.PI) / 180);
      ctx.drawImage(cardCanvas, -cardW / 2, -cardH / 2, cardW, cardH);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((rotDeg * Math.PI) / 180);

    // Bold neo-pop hard ink comic backing offset behind the card
    ctx.fillStyle = POP.ink;
    ctx.fillRect(-cardW / 2 + 8, -cardH / 2 + 8, cardW, cardH);

    if (opts.spotlight) {
      // Crisp bright acid-yellow graphic rim frame (no muddy glow!)
      ctx.fillStyle = POP.yellow;
      ctx.fillRect(-cardW / 2 - 5, -cardH / 2 - 5, cardW + 10, cardH + 10);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = POP.ink;
      ctx.strokeRect(-cardW / 2 - 5, -cardH / 2 - 5, cardW + 10, cardH + 10);
    } else if (opts.rimColor) {
      ctx.fillStyle = opts.rimColor;
      ctx.fillRect(-cardW / 2 - 3, -cardH / 2 - 3, cardW + 6, cardH + 6);
    }

    if (opts.defeated) {
      ctx.globalAlpha = 0.48;
    }
    ctx.drawImage(cardCanvas, -cardW / 2, -cardH / 2, cardW, cardH);

    // Crisp outer comic ink border around card
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = POP.ink;
    ctx.strokeRect(-cardW / 2, -cardH / 2, cardW, cardH);

    if (opts.hitFlash) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.56)";
      ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);
    }
    if (opts.defeated) {
      // Crisp comic K.O. shatter slash X
      ctx.strokeStyle = POP.ink;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-cardW * 0.44, -cardH * 0.34);
      ctx.lineTo(cardW * 0.44, cardH * 0.34);
      ctx.moveTo(cardW * 0.38, -cardH * 0.38);
      ctx.lineTo(-cardW * 0.38, cardH * 0.38);
      ctx.stroke();

      ctx.strokeStyle = POP.crimson;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-cardW * 0.44, -cardH * 0.34);
      ctx.lineTo(cardW * 0.44, cardH * 0.34);
      ctx.moveTo(cardW * 0.38, -cardH * 0.38);
      ctx.lineTo(-cardW * 0.38, cardH * 0.38);
      ctx.stroke();
    }
    ctx.restore();
  };

  // --- FRAME 0: EXPLOSIVE NEO-POP INTRO CLASH ("VS · CLASH!!") ---
  let activeIdxA = 0;
  let activeIdxB = 0;
  let hpPctA = 1;
  let hpPctB = 1;
  let aliveA = recap.teamA.length;
  let aliveB = recap.teamB.length;
  let meterA = 0.25;
  let meterB = 0.25;

  drawArcadeArenaStage(ctx, W, H, {
    shakeX: 0,
    shakeY: 0,
    flashAlpha: 0,
    impactSide: null,
    mode: "clash",
  });
  drawComicCloudPuff(ctx, 118, 396, 0.92, false);
  drawComicCloudPuff(ctx, W - 118, 152, 0.85, true);
  drawFighterCard(getTeamACanvas(0), baseLeftX - 12, baseCardY, -3, { rimColor: POP.cyan });
  drawFighterCard(getTeamBCanvas(0), baseRightX + 12, baseCardY, 3, { rimColor: POP.yellow });

  // Sweeping kinetic ink whip connecting both fighters
  drawKineticInkWhip(ctx, baseLeftX + cardW - 10, 290, baseRightX + 10, 235, -70, POP.yellow);

  // Giant Jagged Neo-Pop Starburst + "VS" + White Razor Ribbon "FIGHT!!"
  drawComicStarburst(ctx, W / 2, 258, 92, 52, 12, POP.yellow, POP.ink, 5.5, 0.12, 1.24);
  drawOutlinedArcadeText(ctx, "VS", W / 2, 256, {
    font: `900 72px ${EDITORIAL_FONTS.display}`,
    fill: POP.white,
    stroke: POP.ink,
    strokeWidth: 11,
    skewX: -0.18,
    shadowOffset: 6,
  });
  drawRazorPanelRibbon(ctx, W / 2 - 96, 304, 192, 36, 14, POP.white, POP.ink, 4);
  drawOutlinedArcadeText(ctx, "FIGHT!!", W / 2 + 4, 323, {
    font: `900 24px ${EDITORIAL_FONTS.display}`,
    fill: POP.crimson,
    stroke: POP.ink,
    strokeWidth: 5,
    skewX: -0.16,
    shadowOffset: 2,
  });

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
  await encodeCurrentFrame(520, true);

  // --- COMBAT EXCHANGE FRAMES ("BANG BANG BANG!" Neo-Pop Action!) ---
  let comboA = 0;
  let comboB = 0;
  const punchWords = ["BANG!!", "CRASH!!", "SLASH!!", "SMASH!!"];

  for (let i = 0; i < highlights.length; i++) {
    const ev = highlights[i];
    const prevHpA = hpPctA;
    const prevHpB = hpPctB;

    if (ev.attackerSide === "A") {
      activeIdxA = Math.min(recap.teamA.length - 1, ev.attackerIndex);
      activeIdxB = Math.min(recap.teamB.length - 1, ev.defenderIndex);
      comboA += 1;
      comboB = 0;
      meterA = ev.isTechnique ? 0.15 : Math.min(1, meterA + 0.34);
      meterB = Math.min(1, meterB + 0.24);
    } else {
      activeIdxB = Math.min(recap.teamB.length - 1, ev.attackerIndex);
      activeIdxA = Math.min(recap.teamA.length - 1, ev.defenderIndex);
      comboB += 1;
      comboA = 0;
      meterB = ev.isTechnique ? 0.15 : Math.min(1, meterB + 0.34);
      meterA = Math.min(1, meterA + 0.24);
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

    // 1) IMPACT FRAME (Explosive Sunburst + Ink Whip + Comic Cloud + Starburst Callout!)
    const shakeMag = ev.ko ? 12 : isHeavy ? 8 : 5;
    const shakeX = ev.attackerSide === "A" ? shakeMag : -shakeMag;
    const shakeY = i % 2 === 0 ? -4 : 4;
    const impactAccent = ev.ko
      ? POP.yellow
      : ev.isTechnique
        ? POP.cyan
        : ev.isCrit
          ? POP.yellow
          : POP.crimson;

    drawArcadeArenaStage(ctx, W, H, {
      shakeX,
      shakeY,
      flashAlpha: ev.ko ? 0.24 : isHeavy ? 0.1 : 0,
      impactSide: ev.attackerSide === "A" ? "B" : "A",
      mode: isHeavy ? "heavy" : "impact",
      accentColor: impactAccent,
      seed: i + 1,
    });

    if (ev.attackerSide === "A") {
      // Comic dust puff erupting behind recoiling defender B
      drawComicCloudPuff(ctx, baseRightX + cardW + 24, baseCardY + 62, isHeavy ? 1.05 : 0.82, true);
      drawComicCloudPuff(ctx, baseLeftX - 20, baseCardY + cardH - 36, 0.72, false);

      // Kinetic black ink whip arc lunging from A to B
      drawKineticInkWhip(
        ctx,
        baseLeftX + cardW + 20,
        baseCardY + 185,
        baseRightX + 46,
        baseCardY + 115,
        -76,
        impactAccent
      );

      // Defender B recoils first, then Attacker A lunges in front!
      drawFighterCard(getTeamBCanvas(activeIdxB), baseRightX + 34, baseCardY - 4, 8, {
        hitFlash: true,
        defeated: ev.ko,
      });
      drawFighterCard(getTeamACanvas(activeIdxA), baseLeftX + 92, baseCardY - 10, 6, {
        ghostOffsetX: -54,
        rimColor: impactAccent,
      });
      drawStrikeSlashVfx(ctx, baseRightX + cardW * 0.44, baseCardY + cardH * 0.45, {
        isCrit: ev.isCrit,
        isTechnique: ev.isTechnique,
        isKo: ev.ko,
        fromLeft: true,
      });
    } else {
      drawComicCloudPuff(ctx, baseLeftX - 24, baseCardY + 62, isHeavy ? 1.05 : 0.82, false);
      drawComicCloudPuff(ctx, baseRightX + cardW + 20, baseCardY + cardH - 36, 0.72, true);

      drawKineticInkWhip(
        ctx,
        baseRightX - 20,
        baseCardY + 185,
        baseLeftX + cardW - 46,
        baseCardY + 115,
        -76,
        impactAccent
      );

      drawFighterCard(getTeamACanvas(activeIdxA), baseLeftX - 34, baseCardY - 4, -8, {
        hitFlash: true,
        defeated: ev.ko,
      });
      drawFighterCard(getTeamBCanvas(activeIdxB), baseRightX - 92, baseCardY - 10, -6, {
        ghostOffsetX: 54,
        rimColor: impactAccent,
      });
      drawStrikeSlashVfx(ctx, baseLeftX + cardW * 0.56, baseCardY + cardH * 0.45, {
        isCrit: ev.isCrit,
        isTechnique: ev.isTechnique,
        isKo: ev.ko,
        fromLeft: false,
      });
    }

    // Explosive Comic Starburst Callout Stamp ("BANG!!", "OVERDRIVE!!", "CRITICAL!!", "K.O.!!")
    const calloutX = ev.attackerSide === "A" ? 654 : 306;
    const calloutY = 390;
    const activeCombo = ev.attackerSide === "A" ? comboA : comboB;
    const tagText = ev.ko
      ? "K.O.!!"
      : ev.isTechnique
        ? "OVERDRIVE!!"
        : ev.isCrit
          ? "CRITICAL!!"
          : activeCombo >= 2
            ? `${activeCombo}× SMASH!!`
            : punchWords[i % punchWords.length];
    const burstFill = ev.ko
      ? POP.crimson
      : ev.isTechnique
        ? POP.cyan
        : ev.isCrit
          ? POP.yellow
          : POP.yellow;
    const tagTextFill = ev.ko ? POP.yellow : POP.white;

    drawComicStarburst(
      ctx,
      calloutX,
      calloutY - 10,
      ev.ko ? 82 : isHeavy ? 72 : 60,
      ev.ko ? 48 : isHeavy ? 42 : 36,
      11,
      burstFill,
      POP.ink,
      4.5,
      ev.attackerSide === "A" ? -0.1 : 0.1,
      1.62
    );

    drawOutlinedArcadeText(ctx, tagText, calloutX, calloutY - 24, {
      font: `900 ${ev.ko ? 42 : 31}px ${EDITORIAL_FONTS.display}`,
      fill: tagTextFill,
      stroke: POP.ink,
      strokeWidth: 8,
      skewX: -0.18,
      shadowOffset: 4,
    });
    // Crisp dark damage ribbon right under the starburst callout
    drawRazorPanelRibbon(ctx, calloutX - 106, calloutY + 2, 212, 34, 12, POP.ink, POP.white, 2.5);
    drawOutlinedArcadeText(ctx, `-${ev.damage.toLocaleString()} DMG`, calloutX + 4, calloutY + 20, {
      font: `900 24px ${EDITORIAL_FONTS.display}`,
      fill: ev.ko ? POP.yellow : POP.white,
      stroke: POP.ink,
      strokeWidth: 5,
      skewX: -0.14,
      shadowOffset: 0,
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
    await encodeCurrentFrame(ev.ko ? 520 : isHeavy ? 420 : 340);

    // 2) QUICK RECOVERY / CHIP-DRAIN FRAME (clean reset beat so next BANG hits harder!)
    if (i < highlights.length - 1) {
      drawArcadeArenaStage(ctx, W, H, {
        shakeX: 0,
        shakeY: 0,
        flashAlpha: 0,
        impactSide: null,
        mode: "standoff",
      });
      drawFighterCard(getTeamACanvas(activeIdxA), baseLeftX, baseCardY, -2);
      drawFighterCard(getTeamBCanvas(activeIdxB), baseRightX, baseCardY, 2);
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
      await encodeCurrentFrame(190);
    }
  }

  // --- FINAL NEO-POP POSTER RESULT FRAME (VICTORY!! / DEFEATED · ALSO STATIC PNG!) ---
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
    mode: isPlayerDefeat ? "defeat" : "victory",
  });

  // Stylized comic clouds framing the dramatic poster finish
  drawComicCloudPuff(ctx, 96, 376, 1.0, false);
  drawComicCloudPuff(ctx, W - 96, 148, 0.9, true);

  if (recap.winnerSide === "A") {
    drawKineticInkWhip(ctx, baseLeftX + cardW - 10, 210, baseRightX + 40, 320, -68, POP.yellow);
    drawFighterCard(getTeamBCanvas(activeIdxB), baseRightX + 44, baseCardY + 14, 12, {
      defeated: true,
    });
    drawFighterCard(getTeamACanvas(activeIdxA), baseLeftX - 10, baseCardY - 12, -2.5, {
      spotlight: true,
    });
  } else {
    drawKineticInkWhip(
      ctx,
      baseRightX + 10,
      210,
      baseLeftX + cardW - 40,
      320,
      -68,
      isPlayerDefeat ? POP.crimson : POP.yellow
    );
    drawFighterCard(getTeamACanvas(activeIdxA), baseLeftX - 44, baseCardY + 14, -12, {
      defeated: true,
    });
    drawFighterCard(getTeamBCanvas(activeIdxB), baseRightX + 10, baseCardY - 12, 2.5, {
      spotlight: !isPlayerDefeat,
      rimColor: isPlayerDefeat ? POP.crimson : POP.yellow,
    });
  }

  // Bold Neo-Pop Outcome Banner ("VICTORY!!" in Acid Yellow / "DEFEATED" in Crimson + Hazard Tape!)
  ctx.save();
  ctx.fillStyle = "rgba(9, 9, 13, 0.90)";
  ctx.fillRect(0, 224, W, 114);

  drawHazardStripeBar(
    ctx,
    0,
    218,
    W,
    8,
    isPlayerDefeat ? POP.crimson : POP.yellow,
    POP.ink,
    18
  );
  drawHazardStripeBar(
    ctx,
    0,
    336,
    W,
    8,
    isPlayerDefeat ? POP.crimson : POP.yellow,
    POP.ink,
    18
  );

  // Crisp jagged starburst centered cleanly between both fighter cards
  drawComicStarburst(
    ctx,
    W / 2,
    258,
    88,
    54,
    12,
    isPlayerDefeat ? POP.crimsonDark : POP.crimson,
    POP.ink,
    4,
    0.06,
    1.85
  );

  drawOutlinedArcadeText(ctx, isPlayerDefeat ? "DEFEATED" : "VICTORY!!", W / 2, 258, {
    font: `900 48px ${EDITORIAL_FONTS.display}`,
    fill: isPlayerDefeat ? "#FF4254" : POP.yellow,
    stroke: POP.ink,
    strokeWidth: 10,
    skewX: -0.18,
    shadowOffset: 6,
  });

  // Crisp angled white winner nameplate ribbon
  drawRazorPanelRibbon(ctx, W / 2 - 205, 286, 410, 27, 12, POP.white, POP.ink, 3);
  drawOutlinedArcadeText(
    ctx,
    truncate(ctx, `${winnerName.toUpperCase()} WINS`, 376),
    W / 2 + 4,
    300,
    {
      font: `900 18px ${EDITORIAL_FONTS.display}`,
      fill: POP.ink,
      stroke: POP.white,
      strokeWidth: 0,
      skewX: -0.12,
      shadowOffset: 0,
      maxWidth: 376,
    }
  );

  const deltaStr = options.ratingDeltaA >= 0 ? `+${options.ratingDeltaA}` : `${options.ratingDeltaA}`;
  ctx.font = `800 12.5px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "center";
  ctx.fillStyle = POP.white;
  ctx.fillText(
    `MVP: ${recap.mvpName.toUpperCase()} (${recap.mvpDamage.toLocaleString()} DMG)  ·  ${options.nameA.toUpperCase()} ${deltaStr} ELO`,
    W / 2,
    326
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
  drawBottomOverdriveMeters(
    ctx,
    W,
    H,
    recap.winnerSide === "A" ? 1 : 0,
    recap.winnerSide === "B" ? 1 : 0,
    recap.format
  );

  // Capture crisp full-color 24-bit static PNG of the exact final screen
  const finalPngBuffer = await canvas.encode("png");

  await encodeCurrentFrame(1400, false);
  encoder.finish();
  return {
    gifBuffer: Buffer.from(encoder.bytes()),
    finalPngBuffer,
    totalDurationMs,
  };
  });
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

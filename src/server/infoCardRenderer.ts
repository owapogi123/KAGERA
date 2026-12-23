import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import type { CharacterDef } from "../web/data/characters";
import { getFrameById } from "../web/data/cosmetics";
import { getCardGlowById } from "../web/engine/cardGlows";
import { type ArtCropConfig, computeFullArtFitRect } from "../web/engine/cardLayout";
import type { CardStats } from "../web/engine/cardStats";
import { MEDIA_ORIGIN_LABELS, getPopularityTierSpec } from "../web/engine/dropRates";
import type { OwnedCard, StarTier } from "../web/engine/gacha";
import {
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  drawKageraArtBookBackdrop,
  drawStarHairlineRule,
} from "./kageraEditorialTheme";
import type { LoadedNodeArtwork } from "./serverArtResolver";

// Mobile-First Vertical Card Showcase (klu: 680 × 1020)
export const INFO_CARD_W = 680;
export const INFO_CARD_H = 1020;

// KAGERA Swiss-Editorial Vertical-Square Poster (kci & kwi: 760 × 880)
export const SWISS_CARD_W = 760;
export const SWISS_CARD_H = 880;

// Prominent centerpiece card framed cleanly INSIDE the Art-Book border (exact 5:7 card ratio!)
const HERO_W = 456;
const HERO_H = 638;
const HERO_X = Math.round((INFO_CARD_W - HERO_W) / 2);
const HERO_Y = 126;

const CONTENT_PAD_X = 64;
const CONTENT_W = INFO_CARD_W - CONTENT_PAD_X * 2;

function truncateText(ctx: SKRSContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawPureShowcaseShell(ctx: SKRSContext2D, eyebrow: string, eyebrowColor: string): void {
  drawKageraArtBookBackdrop(ctx, INFO_CARD_W, INFO_CARD_H, { archCenterRatioX: 0.5 });

  // Soft lower vignette strictly behind the minimal 2-line signature plate
  const veil = ctx.createLinearGradient(0, 770, 0, INFO_CARD_H);
  veil.addColorStop(0, "rgba(7, 13, 10, 0)");
  veil.addColorStop(0.35, "rgba(7, 13, 10, 0.72)");
  veil.addColorStop(1, "rgba(7, 13, 10, 0.45)");
  ctx.fillStyle = veil;
  ctx.fillRect(36, 770, INFO_CARD_W - 72, INFO_CARD_H - 806);

  // Clean minimal top eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = eyebrowColor;
  ctx.fillText(eyebrow, INFO_CARD_W / 2, 78);
  ctx.restore();
}

function drawMinimalBottomPlate(
  ctx: SKRSContext2D,
  title: string,
  subtitle: string,
  subtitleColor: string = EDITORIAL_COLORS.mutedParchment
): void {
  drawStarHairlineRule(ctx, CONTENT_PAD_X, INFO_CARD_W - CONTENT_PAD_X, 814);

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 40px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncateText(ctx, title, CONTENT_W), INFO_CARD_W / 2, 876);

  ctx.font = `600 18px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = subtitleColor;
  ctx.fillText(truncateText(ctx, subtitle, CONTENT_W), INFO_CARD_W / 2, 914);
  ctx.restore();
}

function drawHeroPortraitFrame(
  ctx: SKRSContext2D,
  character: CharacterDef,
  artwork: LoadedNodeArtwork | null,
  crop: ArtCropConfig | undefined
): void {
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.86)";
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = "#080E0B";
  ctx.fillRect(HERO_X, HERO_Y, HERO_W, HERO_H);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(HERO_X, HERO_Y, HERO_W, HERO_H);
  ctx.clip();

  const bg = ctx.createLinearGradient(HERO_X, HERO_Y, HERO_X, HERO_Y + HERO_H);
  bg.addColorStop(0, character.bgColors[0]);
  bg.addColorStop(0.65, character.bgColors[1]);
  bg.addColorStop(1, "#070C09");
  ctx.fillStyle = bg;
  ctx.fillRect(HERO_X, HERO_Y, HERO_W, HERO_H);

  if (artwork) {
    const rect = computeFullArtFitRect(
      artwork.width,
      artwork.height,
      HERO_W,
      HERO_H,
      artwork.isTransparent,
      crop
    );
    ctx.drawImage(
      artwork.image,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      HERO_X + rect.dx,
      HERO_Y + rect.dy,
      rect.dw,
      rect.dh
    );
  }
  ctx.restore();

  // Sharp champagne double hairline portrait border
  ctx.save();
  ctx.strokeStyle = "rgba(221, 208, 184, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(HERO_X + 0.5, HERO_Y + 0.5, HERO_W - 1, HERO_H - 1);
  ctx.strokeStyle = "rgba(221, 208, 184, 0.28)";
  ctx.lineWidth = 1;
  ctx.strokeRect(HERO_X - 7.5, HERO_Y - 7.5, HERO_W + 15, HERO_H + 15);
  ctx.restore();
}

// ===========================================================================
// 1. KLU — PURE VERTICAL CHARACTER PORTRAIT SHOWCASE (680 × 1020)
// ===========================================================================

export interface RenderCharacterLookupCardOptions {
  character: CharacterDef;
  wishlistCount: number;
  totalClaimed: number;
  totalGenerated: number;
  naturalMintCount: number;
  byStars: Record<StarTier, number>;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
}

export async function renderCharacterLookupCardPng(
  options: RenderCharacterLookupCardOptions
): Promise<Buffer> {
  const { character } = options;
  const canvas = createCanvas(INFO_CARD_W, INFO_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const tierSpec = getPopularityTierSpec(character.popularityTier ?? "unpopular");
  const originLabel = MEDIA_ORIGIN_LABELS[character.mediaOrigin ?? "anime"].toUpperCase();

  drawPureShowcaseShell(
    ctx,
    `${originLabel}  ·  ${tierSpec.label.toUpperCase()}`,
    character.limitedEdition ? EDITORIAL_COLORS.gold : tierSpec.accentHex
  );
  drawHeroPortraitFrame(ctx, character, options.artwork, options.crop);
  drawMinimalBottomPlate(ctx, character.name, character.series);

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// SWISS-EDITORIAL KAGERA THEME SHELL FOR KWI & KCI (760 × 880 VERTICAL-SQUARE)
// Alabaster Paper (#F3F0EA) · KAGERA Crimson Sash (#D91B24) · Obsidian Ink (#0D0D10)
// ===========================================================================

const SWISS = {
  paper: "#F3F0EA",
  ink: "#0D0D10",
  inkMuted: "#6B675E",
  crimson: "#D91B24",
  crimsonDark: "#A61119",
  hairline: "rgba(13, 13, 16, 0.14)",
  gridLine: "rgba(13, 13, 16, 0.055)",
} as const;

function wrapSwissLines(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(" ");
        lines.push(truncateText(ctx, rest, maxWidth));
        return lines;
      }
    }
  }
  lines.push(truncateText(ctx, current, maxWidth));
  return lines.slice(0, maxLines);
}

function drawSwissCrosshairs(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  count: number,
  spacing: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  for (let i = 0; i < count; i++) {
    const cx = x + i * spacing;
    ctx.beginPath();
    ctx.moveTo(cx - size, y);
    ctx.lineTo(cx + size, y);
    ctx.moveTo(cx, y - size);
    ctx.lineTo(cx, y + size);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSwissTargetRing(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
  ctx.fill();

  // Vertical dotted drop trail below target (signature Swiss poster accent)
  ctx.fillStyle = SWISS.ink;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(cx, cy + r + 14 + i * 13, i === 0 ? 3 : 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSwissMatrixSeal(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  size: number,
  seedText: string
): void {
  ctx.save();
  const cells = 7;
  const cell = size / cells;
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  ctx.fillStyle = SWISS.ink;
  // Crisp outer finder corners + deterministic geometric matrix
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isCorner =
        (r < 2 && c < 2) ||
        (r < 2 && c >= cells - 2) ||
        (r >= cells - 2 && c < 2);
      const bit = ((hash >>> ((r * cells + c) % 24)) ^ (r * 7 + c * 13)) & 1;
      if (isCorner || bit === 1) {
        ctx.fillRect(x + c * cell, y + r * cell, cell - 1, cell - 1);
      }
    }
  }
  ctx.strokeStyle = SWISS.crimson;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - 4, y - 4, size + 8, size + 8);
  ctx.restore();
}

function drawKageraSwissPoster(
  ctx: SKRSContext2D,
  params: {
    card: OwnedCard;
    character: CharacterDef;
    artwork: LoadedNodeArtwork | null;
    crop: ArtCropConfig | undefined;
    wishlistCount: number;
    isWishlisted: boolean;
    modeTag: string; // "CARD INFO" | "WORKER INFO"
    verticalTag: string; // "KAGERA // CI" | "KAGERA // WI"
    rows: ReadonlyArray<{ label: string; value: string; highlight?: boolean }>;
    pillars: ReadonlyArray<{ label: string; value: string; accent?: boolean }>;
    footerText: string;
  }
): void {
  const W = SWISS_CARD_W;
  const H = SWISS_CARD_H;

  // 1. Warm Alabaster Paper Canvas + Subtle Blueprint Grid & Arc Geometry
  ctx.fillStyle = SWISS.paper;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.strokeStyle = SWISS.gridLine;
  ctx.lineWidth = 1;
  for (let gx = 38; gx < W; gx += 76) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 40; gy < H; gy += 76) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }
  // Subtle geometric blueprint arcs (reference signature!)
  ctx.strokeStyle = "rgba(13, 13, 16, 0.085)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(240, 62, 118, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W - 92, H - 140, 140, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 2. Signature Diagonal KAGERA Crimson Ribbon slashing behind the centerpiece card!
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-20, 616);
  ctx.lineTo(W + 20, 202);
  ctx.lineTo(W + 20, 396);
  ctx.lineTo(-20, 810);
  ctx.closePath();
  ctx.fillStyle = SWISS.crimson;
  ctx.fill();

  // Delicate white geometric wireframe architecture clipped inside the crimson ribbon
  ctx.clip();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.17)";
  ctx.lineWidth = 1.3;
  for (let rx = -40; rx < W + 60; rx += 92) {
    ctx.strokeRect(rx, 160, 92, 660);
  }
  ctx.beginPath();
  ctx.arc(165, 650, 145, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(620, 310, 128, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Bottom-Left Monochrome Portrait Detail Inset over the Crimson Sash (echoes reference inset)
  if (params.artwork) {
    const insX = 38;
    const insY = 636;
    const insW = 148;
    const insH = 88;
    ctx.save();
    ctx.fillStyle = SWISS.ink;
    ctx.fillRect(insX, insY, insW, insH);
    ctx.beginPath();
    ctx.rect(insX + 3, insY + 3, insW - 6, insH - 6);
    ctx.clip();
    const scale = Math.max((insW - 6) / params.artwork.width, (insH - 6) / params.artwork.height) * 1.18;
    const dw = params.artwork.width * scale;
    const dh = params.artwork.height * scale;
    const dx = insX + (insW - dw) / 2;
    const dy = insY + (insH - dh) * 0.24;
    ctx.filter = "grayscale(100%) contrast(115%)";
    ctx.drawImage(params.artwork.image, dx, dy, dw, dh);
    ctx.filter = "none";
    // Subtle dark editorial duotone wash
    ctx.fillStyle = "rgba(13, 13, 16, 0.14)";
    ctx.fillRect(insX + 3, insY + 3, insW - 6, insH - 6);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = SWISS.paper;
    ctx.lineWidth = 2;
    ctx.strokeRect(insX, insY, insW, insH);
    ctx.fillStyle = SWISS.crimson;
    ctx.fillRect(insX, insY + insH + 6, 44, 3);
    ctx.restore();
  }

  // Thin crisp diagonal obsidian accent needle line in lower-center Alabaster zone
  ctx.save();
  ctx.strokeStyle = SWISS.ink;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(246, 728);
  ctx.lineTo(308, 666);
  ctx.stroke();
  ctx.fillStyle = SWISS.crimson;
  ctx.beginPath();
  ctx.arc(277, 697, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. Top-Left Editorial Title Block & Minimal Hairline Spec Rows (x = 38..316)
  const lx = 38;
  const lw = 278;

  // Crimson micro-tag + mode badge
  ctx.save();
  ctx.fillStyle = SWISS.crimson;
  ctx.fillRect(lx, 36, 8, 8);
  ctx.fillStyle = SWISS.ink;
  ctx.font = `800 11px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`KAGERA  //  ${params.modeTag}`, lx + 16, 40.5);
  ctx.restore();

  // Bold Obsidian Character Name (cleanly wraps up to 2 lines)
  ctx.save();
  ctx.fillStyle = SWISS.ink;
  ctx.font = `900 32px ${EDITORIAL_FONTS.display}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const nameLines = wrapSwissLines(ctx, params.character.name.toUpperCase(), lw, 2);
  let curY = 60;
  for (const line of nameLines) {
    ctx.fillText(line, lx, curY);
    curY += 36;
  }

  // Series subtitle
  ctx.fillStyle = SWISS.inkMuted;
  ctx.font = `700 12.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(truncateText(ctx, params.character.series.toUpperCase(), lw), lx, curY + 2);
  ctx.restore();

  // 4 signature Swiss `+ + + +` crosshairs
  const crossY = curY + 34;
  drawSwissCrosshairs(ctx, lx + 6, crossY, 4, 22, 5.5, SWISS.ink);

  // Minimalist Swiss Hairline Spec List (strictly in pure Alabaster space — zero ribbon overlap!)
  const listStartY = crossY + 24;
  const rowH = 42;
  ctx.save();
  for (let i = 0; i < params.rows.length; i++) {
    const row = params.rows[i];
    const ry = listStartY + i * rowH;

    // Crisp hairline divider
    ctx.fillStyle = SWISS.hairline;
    ctx.fillRect(lx, ry, lw, 1);

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = SWISS.inkMuted;
    ctx.font = `800 11px ${EDITORIAL_FONTS.mono}`;
    ctx.fillText(row.label, lx + 2, ry + rowH / 2 + 1);

    ctx.textAlign = "right";
    ctx.fillStyle = row.highlight ? SWISS.crimson : SWISS.ink;
    ctx.font = `900 17px ${EDITORIAL_FONTS.display}`;
    ctx.fillText(truncateText(ctx, row.value, 165), lx + lw - 2, ry + rowH / 2 + 1);
  }
  // Closing bottom hairline
  ctx.fillStyle = SWISS.hairline;
  ctx.fillRect(lx, listStartY + params.rows.length * rowH, lw, 1);
  ctx.restore();

  // 4. Hero Framed KAGERA Card Floating Over the Crimson Sash (right-center!)
  const cardCanvas = renderCardToCanvas({
    card: params.card,
    wishlistCount: params.wishlistCount,
    isWishlisted: params.isWishlisted,
    artwork: params.artwork,
    crop: params.crop,
    timeSec: 0,
  });

  const cardW = 340;
  const cardH = 476;
  const cardX = 354;
  const cardY = 82;

  // Hard editorial shadow + crisp card render
  const opticalGlow = getCardGlowById(params.card.cosmetics.aura);
  if (opticalGlow) {
    const innerW = CARD_W - opticalGlow.params.cardInsetX * 2;
    const innerH = CARD_H - opticalGlow.params.cardInsetY * 2;
    const drawW = cardW * (CARD_W / innerW);
    const drawH = cardH * (CARD_H / innerH);
    const drawX = cardX - (drawW - cardW) / 2;
    const drawY = cardY - (drawH - cardH) / 2;
    ctx.drawImage(cardCanvas, drawX, drawY, drawW, drawH);
  } else {
    ctx.save();
    ctx.shadowColor = "rgba(13, 13, 16, 0.34)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 14;
    ctx.drawImage(cardCanvas, cardX, cardY, cardW, cardH);
    ctx.restore();
  }

  // Top-right Obsidian Micro-Index Strip (pops cleanly over both Alabaster & Crimson!)
  ctx.save();
  const idxX = W - 46;
  const idxY = 82;
  ctx.fillStyle = SWISS.paper;
  ctx.fillRect(idxX - 2, idxY - 2, 26, 134);
  ctx.fillStyle = SWISS.ink;
  ctx.fillRect(idxX, idxY, 22, 130);
  ctx.fillStyle = SWISS.crimson;
  ctx.fillRect(idxX, idxY, 22, 10);
  ctx.translate(idxX + 11, idxY + 70);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = SWISS.paper;
  ctx.font = `800 10.5px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`#${params.card.printNumber} · ${params.card.code.toUpperCase()}`, 0, 0);
  ctx.restore();

  // Concentric Crimson Target Ring on right flank below card (exact Swiss poster signature!)
  drawSwissTargetRing(ctx, W - 48, 624, 24, SWISS.crimson);

  // 5. Lower-Right Vertical-Divider Spec Pillars + Crimson Vertical Tag (100% on Alabaster!)
  const pilY = 618;
  const pilH = 98;
  const pilLeft = 360;
  const pilColW = 90;

  // Vertical crimson `+ + + +` micro-crosshairs beside Pillar 1 (reference signature!)
  ctx.save();
  ctx.strokeStyle = SWISS.crimson;
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 4; i++) {
    const cy = pilY + 18 + i * 20;
    ctx.beginPath();
    ctx.moveTo(pilLeft - 18 - 3.5, cy);
    ctx.lineTo(pilLeft - 18 + 3.5, cy);
    ctx.moveTo(pilLeft - 18, cy - 3.5);
    ctx.lineTo(pilLeft - 18, cy + 3.5);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  for (let i = 0; i < params.pillars.length; i++) {
    const px = pilLeft + i * pilColW;
    ctx.fillStyle = SWISS.ink;
    ctx.fillRect(px, pilY, 1.5, pilH);

    const p = params.pillars[i];
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = SWISS.inkMuted;
    ctx.font = `800 10px ${EDITORIAL_FONTS.mono}`;
    ctx.fillText(p.label, px + pilColW / 2, pilY + 14);

    ctx.fillStyle = p.accent ? SWISS.crimson : SWISS.ink;
    ctx.font = `900 24px ${EDITORIAL_FONTS.display}`;
    ctx.fillText(truncateText(ctx, p.value, pilColW - 12), px + pilColW / 2, pilY + 46);
  }
  ctx.fillStyle = SWISS.ink;
  ctx.fillRect(pilLeft + params.pillars.length * pilColW, pilY, 1.5, pilH);
  ctx.restore();

  // Signature Vertical Crimson Tag anchored right beside the pillars (exact Image 2 balance!)
  ctx.save();
  const tagX = pilLeft + params.pillars.length * pilColW + 12;
  ctx.fillStyle = SWISS.crimson;
  ctx.fillRect(tagX, pilY, 22, pilH);
  ctx.translate(tagX + 11, pilY + pilH / 2);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `900 10px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(params.verticalTag, 0, 0);
  ctx.restore();

  // 6. Crisp Obsidian Footer Bar + Mini Matrix Seal (bottom-right!)
  const barY = H - 78;
  ctx.save();
  ctx.fillStyle = SWISS.ink;
  ctx.fillRect(lx, barY, W - lx - 118, 34);
  ctx.fillStyle = SWISS.crimson;
  ctx.fillRect(lx, barY, 8, 34);

  ctx.fillStyle = SWISS.paper;
  ctx.font = `800 12px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(truncateText(ctx, params.footerText, W - lx - 148), lx + 20, barY + 17.5);
  ctx.restore();

  drawSwissMatrixSeal(ctx, W - 86, H - 96, 56, `${params.card.code}:${params.card.printNumber}`);

  // Clean outer Swiss hairline frame
  ctx.strokeStyle = "rgba(13, 13, 16, 0.16)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(12, 12, W - 24, H - 24);
}

// ===========================================================================
// 2. KWI — KAGERA SWISS-EDITORIAL WORKER INFO POSTER (760 × 880)
// ===========================================================================

export interface RenderWorkerInfoCardOptions {
  card: OwnedCard;
  character: CharacterDef;
  stats: CardStats;
  grabSpeedText: string;
  wishlistCount: number;
  isWishlisted: boolean;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
}

export async function renderWorkerInfoCardPng(
  options: RenderWorkerInfoCardOptions
): Promise<Buffer> {
  const { card, character, stats } = options;
  await ensureSignatureFrameLoaded(card.cosmetics.frame);

  const canvas = createCanvas(SWISS_CARD_W, SWISS_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  drawKageraSwissPoster(ctx, {
    card,
    character,
    artwork: options.artwork,
    crop: options.crop,
    wishlistCount: options.wishlistCount,
    isWishlisted: options.isWishlisted,
    modeTag: "WORKER INFO",
    verticalTag: "KAGERA // WI",
    rows: [
      { label: "EFFORT", value: `${stats.effort}`, highlight: true },
      { label: "TOUGHNESS", value: `${stats.toughness}` },
      { label: "QUICKNESS", value: `${stats.quickness}` },
      { label: "STYLE", value: `${stats.style}` },
      { label: "GRAB SPEED", value: options.grabSpeedText },
    ],
    pillars: [
      { label: "GRADE", value: stats.overallGrade, accent: true },
      { label: "PRINT", value: `#${card.printNumber}` },
      { label: "BONUS", value: `+${stats.grabSpeed.bonusPercent}%` },
    ],
    footerText: `[${card.code.toUpperCase()}]  ·  ${"★".repeat(card.stars)}${"☆".repeat(5 - card.stars)}  ·  WORKER RANK ${stats.overallGrade}`,
  });

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 3. KCI — KAGERA SWISS-EDITORIAL CARD INFO POSTER (760 × 880)
// ===========================================================================

export interface RenderCardInfoCardOptions {
  card: OwnedCard;
  character: CharacterDef;
  grabDeltaText: string;
  grabbedAt: number;
  wishlistCount: number;
  isWishlisted: boolean;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
}

export async function renderCardInfoCardPng(
  options: RenderCardInfoCardOptions
): Promise<Buffer> {
  const { card, character } = options;
  await ensureSignatureFrameLoaded(card.cosmetics.frame);

  const canvas = createCanvas(SWISS_CARD_W, SWISS_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const qualityLabel =
    card.stars === 5
      ? card.isNaturalMint
        ? "NATURAL MINT"
        : "POLISHED MINT"
      : `${card.stars}★ ARCHIVE`;

  const frameLabel = card.frameInstanceId
    ? getFrameById(card.cosmetics.frame).name.toUpperCase()
    : "DEFAULT SILVER";
  const droppedDate = new Date(card.droppedAt).toISOString().slice(0, 10);

  drawKageraSwissPoster(ctx, {
    card,
    character,
    artwork: options.artwork,
    crop: options.crop,
    wishlistCount: options.wishlistCount,
    isWishlisted: options.isWishlisted,
    modeTag: "CARD INFO",
    verticalTag: "KAGERA // CI",
    rows: [
      { label: "CODE", value: card.code.toUpperCase(), highlight: true },
      { label: "QUALITY", value: qualityLabel },
      { label: "FRAME", value: frameLabel },
      { label: "DROPPED", value: droppedDate },
      { label: "GRAB SPEED", value: options.grabDeltaText },
    ],
    pillars: [
      { label: "PRINT", value: `#${card.printNumber}`, accent: card.printNumber <= 10 },
      { label: "STARS", value: `${card.stars}★` },
      { label: "WISHES", value: options.wishlistCount.toLocaleString(), accent: true },
    ],
    footerText: `KAGERA ARCHIVE  ·  [${card.code.toUpperCase()}]  ·  PRINT #${card.printNumber}`,
  });

  return canvas.toBuffer("image/png");
}

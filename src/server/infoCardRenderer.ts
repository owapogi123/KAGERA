import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import type { CharacterDef } from "../web/data/characters";
import { getFrameById } from "../web/data/cosmetics";
import { getCardGlowById, getRecommendedGlowForFrame } from "../web/engine/cardGlows";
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

// Mobile-First Vertical Card Showcase (exact 2:3 phone aspect ratio)
export const INFO_CARD_W = 680;
export const INFO_CARD_H = 1020;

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

function resolveCardAccent(card: OwnedCard): { accentHex: string } {
  const glow = getCardGlowById(card.cosmetics.aura);
  if (glow) {
    return { accentHex: glow.params.isDarkAura ? "#DDD0B8" : glow.accentHex };
  }
  if (card.cosmetics.frame !== "common_silver") {
    const rec = getCardGlowById(getRecommendedGlowForFrame(card.cosmetics.frame));
    if (rec) {
      return { accentHex: rec.params.isDarkAura ? "#DDD0B8" : rec.accentHex };
    }
  }
  const frameMeta = getFrameById(card.cosmetics.frame);
  if (frameMeta.isSignature) return { accentHex: EDITORIAL_COLORS.gold };
  return {
    accentHex: card.stars === 5 || card.printNumber <= 9 ? EDITORIAL_COLORS.gold : EDITORIAL_COLORS.parchment,
  };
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

function drawHeroOwnedCard(
  ctx: SKRSContext2D,
  card: OwnedCard,
  artwork: LoadedNodeArtwork | null,
  crop: ArtCropConfig | undefined,
  wishlistCount: number,
  isWishlisted: boolean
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
    const drawW = HERO_W * (CARD_W / innerW);
    const drawH = HERO_H * (CARD_H / innerH);
    const drawX = HERO_X - (drawW - HERO_W) / 2;
    const drawY = HERO_Y - (drawH - HERO_H) / 2;
    ctx.drawImage(cardCanvas, drawX, drawY, drawW, drawH);
  } else {
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.86)";
    ctx.shadowBlur = 42;
    ctx.shadowOffsetY = 16;
    ctx.drawImage(cardCanvas, HERO_X, HERO_Y, HERO_W, HERO_H);
    ctx.restore();
  }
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
// 2. KWI — PURE VERTICAL WORKER CARD SHOWCASE (680 × 1020)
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

  const canvas = createCanvas(INFO_CARD_W, INFO_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const accent = resolveCardAccent(card);
  drawPureShowcaseShell(
    ctx,
    `WORKER  ·  GRADE ${stats.overallGrade}  ·  ${stats.effort} EFFORT`,
    accent.accentHex
  );
  drawHeroOwnedCard(ctx, card, options.artwork, options.crop, options.wishlistCount, options.isWishlisted);
  drawMinimalBottomPlate(
    ctx,
    character.name,
    `[${card.code}]  ·  #${card.printNumber}  ·  ${"★".repeat(card.stars)}${"☆".repeat(5 - card.stars)}`,
    EDITORIAL_COLORS.parchment
  );

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 3. KCI — PURE VERTICAL CARD PROVENANCE SHOWCASE (680 × 1020)
// ===========================================================================

export interface RenderCardInfoCardOptions {
  card: OwnedCard;
  character: CharacterDef;
  stats: CardStats;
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

  const canvas = createCanvas(INFO_CARD_W, INFO_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const accent = resolveCardAccent(card);
  const qualityTag =
    card.stars === 5
      ? card.isNaturalMint
        ? "NATURAL MINT"
        : "POLISHED MINT"
      : `${card.stars}-STAR ARCHIVE`;

  drawPureShowcaseShell(ctx, qualityTag, accent.accentHex);
  drawHeroOwnedCard(ctx, card, options.artwork, options.crop, options.wishlistCount, options.isWishlisted);
  drawMinimalBottomPlate(ctx, character.name, character.series);

  return canvas.toBuffer("image/png");
}

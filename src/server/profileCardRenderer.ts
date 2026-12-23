import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import { ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import type { OwnedCard } from "../web/engine/gacha";
import type { LoadedNodeArtwork } from "./serverArtResolver";

export const PROFILE_CARD_W = 750;
export const PROFILE_CARD_H = 1000;

const FONT_DISPLAY = '"Georgia", "DejaVu Serif", "Liberation Serif", serif';
const FONT_SANS = '"DejaVu Sans", "Liberation Sans", sans-serif';
const FONT_MONO = '"DejaVu Sans Mono", "Liberation Mono", monospace';

const BACKDROP_PATH = path.resolve(process.cwd(), "public", "assets", "kprofile-backdrop.png");
let cachedBackdrop: Image | null | undefined;

async function getProfileBackdrop(): Promise<Image | null> {
  if (cachedBackdrop !== undefined) return cachedBackdrop;
  try {
    if (!fs.existsSync(BACKDROP_PATH)) {
      cachedBackdrop = null;
      return null;
    }
    cachedBackdrop = await loadImage(fs.readFileSync(BACKDROP_PATH));
    return cachedBackdrop;
  } catch {
    cachedBackdrop = null;
    return null;
  }
}

function drawRoundedRect(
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

function drawCircularAvatar(
  ctx: SKRSContext2D,
  avatar: LoadedNodeArtwork | null,
  fallbackLetter: string,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#121318";
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) {
    const size = radius * 2;
    const scale = Math.max(size / avatar.width, size / avatar.height);
    const dw = avatar.width * scale;
    const dh = avatar.height * scale;
    ctx.drawImage(avatar.image, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    const grad = ctx.createRadialGradient(cx, cy - radius * 0.3, 4, cx, cy, radius);
    grad.addColorStop(0, "#381820");
    grad.addColorStop(1, "#120B0E");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = "#E8D5B5";
    ctx.font = `700 ${Math.round(radius * 0.92)}px ${FONT_DISPLAY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackLetter.toUpperCase(), cx, cy + 1);
  }
  ctx.restore();

  // Thin antique champagne-gold bezel ring
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 1, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(218, 192, 146, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function formatCompactNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export interface RenderProfileCardOptions {
  displayName: string;
  clanTag?: string | null;
  level?: number | null;
  joinedAt: number;
  totalCards: number;
  lowPrintCount: number;
  gold: number;
  avatar: LoadedNodeArtwork | null;
  topCard?: {
    card: OwnedCard;
    wishlistCount: number;
    isWishlisted: boolean;
    artwork: LoadedNodeArtwork | null;
    crop: ArtCropConfig;
  } | null;
}

/**
 * Renders the vertical 750×1000 KAGERA Heirloom Collector Profile PNG:
 * handmade oxblood mulberry paper + dried botanicals + black silk bow + crimson wax seal,
 * composited with the player's avatar, letterpress nameplate, live Top Card (with real Frame,
 * Glow & Color Hunt Morph), and minimal gallery colophon stats.
 */
export async function renderProfileCardPng(options: RenderProfileCardOptions): Promise<Buffer> {
  const canvas = createCanvas(PROFILE_CARD_W, PROFILE_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. Bespoke heirloom physical backdrop (fallback dark crimson paper if missing in test env)
  const backdrop = await getProfileBackdrop();
  if (backdrop) {
    ctx.drawImage(backdrop, 0, 0, PROFILE_CARD_W, PROFILE_CARD_H);
  } else {
    const bg = ctx.createLinearGradient(0, 0, PROFILE_CARD_W, PROFILE_CARD_H);
    bg.addColorStop(0, "#4B141D");
    bg.addColorStop(1, "#2A0A10");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, PROFILE_CARD_W, PROFILE_CARD_H);
    ctx.fillStyle = "#18191D";
    ctx.fillRect(118, 176, 514, 666);
    ctx.fillStyle = "#101115";
    ctx.fillRect(198, 258, 355, 505);
  }

  // Exact recessed inner well coordinates measured on 750×1000 backdrop
  const WELL_X = 198;
  const WELL_Y = 258;
  const WELL_W = 355;
  const WELL_H = 505;
  const CENTER_X = 375;

  // 2. Top Mat Band (y: 184..250): Embossed Museum Collector Nameplate (Avatar + Name + Clan/Level)
  const cleanName = (options.displayName.trim() || "Collector").slice(0, 20);
  const nameUpper = cleanName.toUpperCase();
  const subBits: string[] = [];
  if (options.clanTag) subBits.push(`[${options.clanTag.toUpperCase()}]`);
  if (typeof options.level === "number" && options.level > 0) subBits.push(`LV.${options.level}`);
  const joinedDate = new Date(options.joinedAt);
  const joinedLabel = joinedDate.toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).toUpperCase();
  subBits.push(`EST. ${joinedLabel}`);
  const subtitle = subBits.join("  ·  ");

  ctx.save();
  ctx.font = `700 ${nameUpper.length > 14 ? 22 : 26}px ${FONT_DISPLAY}`;
  const nameW = Math.min(285, ctx.measureText(nameUpper).width);
  ctx.font = `600 13px ${FONT_MONO}`;
  const subW = Math.min(305, ctx.measureText(subtitle).width);
  const textBlockW = Math.max(nameW, subW);
  const avRadius = 22;
  const avGap = 14;
  const headerTotalW = avRadius * 2 + avGap + textBlockW;
  const headerStartX = Math.round(CENTER_X - headerTotalW / 2);
  const headerCenterY = 217;

  drawCircularAvatar(
    ctx,
    options.avatar,
    cleanName[0] ?? "K",
    headerStartX + avRadius,
    headerCenterY,
    avRadius
  );

  const textX = headerStartX + avRadius * 2 + avGap;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;

  ctx.font = `700 ${nameUpper.length > 14 ? 22 : 26}px ${FONT_DISPLAY}`;
  ctx.fillStyle = "#F3E7D3";
  ctx.fillText(nameUpper, textX, headerCenterY - 8, 290);

  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(222, 196, 152, 0.88)";
  ctx.fillText(subtitle, textX, headerCenterY + 13, 305);
  ctx.restore();

  // 3. Recessed Center Obsidian Window (x: 198..553, y: 258..763): Live Showcase Top Card!
  if (options.topCard) {
    await ensureSignatureFrameLoaded(options.topCard.card.cosmetics.frame);
    const cardCanvas = renderCardToCanvas({
      card: options.topCard.card,
      wishlistCount: options.topCard.wishlistCount,
      isWishlisted: options.topCard.isWishlisted,
      artwork: options.topCard.artwork,
      crop: options.topCard.crop,
      timeSec: 1.2,
    });

    // Subtle matte gallery recess depth behind the mounted card
    const padX = 16;
    const maxW = WELL_W - padX * 2; // 323px
    const maxH = WELL_H - 32; // 473px
    const cardAspect = 600 / 840;
    let drawW = maxW;
    let drawH = Math.round(drawW / cardAspect);
    if (drawH > maxH) {
      drawH = maxH;
      drawW = Math.round(drawH * cardAspect);
    }
    const drawX = Math.round(WELL_X + (WELL_W - drawW) / 2);
    const drawY = Math.round(WELL_Y + (WELL_H - drawH) / 2);

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.82)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 10;
    drawRoundedRect(ctx, drawX, drawY, drawW, drawH, 12);
    ctx.fillStyle = "#08090C";
    ctx.fill();
    ctx.restore();

    ctx.drawImage(cardCanvas, drawX, drawY, drawW, drawH);
  } else {
    // Clean heirloom emblem state for brand-new collectors with 0 cards
    ctx.save();
    const emptyCy = WELL_Y + WELL_H / 2 - 18;
    drawCircularAvatar(ctx, options.avatar, cleanName[0] ?? "K", CENTER_X, emptyCy, 56);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 18px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#EFE3CE";
    ctx.fillText(nameUpper, CENTER_X, emptyCy + 84, WELL_W - 44);

    ctx.font = `600 11.5px ${FONT_MONO}`;
    ctx.fillStyle = "rgba(216, 189, 143, 0.65)";
    ctx.fillText("NO SHOWCASE CARD YET", CENTER_X, emptyCy + 110);
    ctx.restore();
  }

  // 4. Bottom Mat Band (y: 774..834, strictly x: 142..468 so it stays well clear of the crimson wax seal!)
  const statLeft = 142;
  const statRight = 468;
  const statSpan = statRight - statLeft;
  const cols = [
    { label: "CARDS", value: formatCompactNum(options.totalCards) },
    { label: "LOW PRINTS", value: formatCompactNum(options.lowPrintCount) },
    { label: "GOLD", value: formatCompactNum(options.gold) },
  ];

  ctx.save();
  // Subtle antique gold horizontal hairline above stats
  const ruleGrad = ctx.createLinearGradient(statLeft, 0, statRight, 0);
  ruleGrad.addColorStop(0, "rgba(216, 189, 143, 0)");
  ruleGrad.addColorStop(0.18, "rgba(216, 189, 143, 0.34)");
  ruleGrad.addColorStop(0.82, "rgba(216, 189, 143, 0.34)");
  ruleGrad.addColorStop(1, "rgba(216, 189, 143, 0)");
  ctx.fillStyle = ruleGrad;
  ctx.fillRect(statLeft, 774, statSpan, 1);

  const colW = statSpan / cols.length;
  for (let i = 0; i < cols.length; i++) {
    const cx = Math.round(statLeft + colW * i + colW / 2);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;

    ctx.font = `700 20px ${FONT_MONO}`;
    ctx.fillStyle = "#F5E9D4";
    ctx.fillText(cols[i].value, cx, 796, colW - 10);

    ctx.font = `600 10.5px ${FONT_SANS}`;
    ctx.fillStyle = "rgba(222, 196, 152, 0.78)";
    ctx.fillText(cols[i].label, cx, 818, colW - 10);

    // Subtle vertical divider dot between columns
    if (i < cols.length - 1) {
      const divX = Math.round(statLeft + colW * (i + 1));
      ctx.fillStyle = "rgba(216, 189, 143, 0.25)";
      ctx.fillRect(divX, 788, 1, 32);
    }
  }
  ctx.restore();

  return await canvas.encode("png");
}

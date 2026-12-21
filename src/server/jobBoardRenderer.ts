import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import { getCharacterById } from "../web/data/characters";
import { getCardGlowById } from "../web/engine/cardGlows";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import { type WorkPayout, computeGlassStarDropOdds } from "../web/engine/economy";
import type { OwnedCard } from "../web/engine/gacha";
import type { LoadedNodeArtwork } from "./serverArtResolver";

// Mobile-First Vertical Portrait Job Board (exact 2:3 phone aspect ratio!)
export const JOB_BOARD_PNG_W = 720;
export const JOB_BOARD_PNG_H = 1080;

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const FONT_SERIF = '"Georgia", "Times New Roman", "DejaVu Serif", serif';
const FONT_DISPLAY = '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif';
const FONT_MONO = '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';

const SLOT_TITLES = ["Vanguard", "Artisan", "Archivist", "Warden", "Sovereign"] as const;

let cachedBackdrop: Image | null | undefined = undefined;

async function loadJobBoardBackdrop(): Promise<Image | null> {
  if (cachedBackdrop !== undefined) return cachedBackdrop;
  try {
    const abs = path.resolve(PUBLIC_DIR, "ui", "jobboard_backdrop.png");
    if (!fs.existsSync(abs)) {
      cachedBackdrop = null;
      return null;
    }
    const img = await loadImage(fs.readFileSync(abs));
    cachedBackdrop = img;
    return img;
  } catch {
    cachedBackdrop = null;
    return null;
  }
}

export function clearJobBoardBackdropCache(): void {
  cachedBackdrop = undefined;
}

export interface JobBoardRenderSlotInput {
  slotIndex: number; // 0..4
  card: OwnedCard | null;
  effort: number;
  grade: string | null;
  wishlistCount: number;
  isWishlisted: boolean;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
}

export interface RenderJobBoardOptions {
  ownerDisplayName: string;
  assignedCount: number;
  totalEffort: number;
  projectedPayout: WorkPayout;
  slots: readonly JobBoardRenderSlotInput[];
}

function truncateText(ctx: SKRSContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function traceArchMonolith(ctx: SKRSContext2D, x: number, y: number, w: number, h: number): void {
  const r = w / 2;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + r);
  ctx.arc(x + r, y + r, r, Math.PI, 0, false);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

function drawMonochromeBackdrop(ctx: SKRSContext2D, backdrop: Image | null, W: number, H: number): void {
  ctx.fillStyle = "#0E0E10";
  ctx.fillRect(0, 0, W, H);

  if (backdrop) {
    // Cover-fit center crop into vertical portrait canvas
    const scale = Math.max(W / backdrop.width, H / backdrop.height);
    const dw = backdrop.width * scale;
    const dh = backdrop.height * scale;
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.drawImage(backdrop, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();
  }

  // Deep gothic atmospheric vignette
  const vig = ctx.createRadialGradient(W * 0.5, H * 0.4, 80, W * 0.5, H * 0.5, H * 0.68);
  vig.addColorStop(0, "rgba(18, 18, 20, 0.35)");
  vig.addColorStop(0.7, "rgba(10, 10, 12, 0.78)");
  vig.addColorStop(1, "rgba(6, 6, 8, 0.94)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // Clean monochrome alabaster outer border with subtle corner ticks
  const m = 22;
  ctx.save();
  ctx.strokeStyle = "rgba(232, 228, 220, 0.28)";
  ctx.lineWidth = 1;
  ctx.strokeRect(m + 0.5, m + 0.5, W - m * 2 - 1, H - m * 2 - 1);

  const t = 14;
  ctx.strokeStyle = "rgba(240, 236, 228, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(m, m + t);
  ctx.lineTo(m, m);
  ctx.lineTo(m + t, m);
  ctx.moveTo(W - m - t, m);
  ctx.lineTo(W - m, m);
  ctx.lineTo(W - m, m + t);
  ctx.moveTo(m, H - m - t);
  ctx.lineTo(m, H - m);
  ctx.lineTo(m + t, H - m);
  ctx.moveTo(W - m - t, H - m);
  ctx.lineTo(W - m, H - m);
  ctx.lineTo(W - m, H - m - t);
  ctx.stroke();
  ctx.restore();
}

function drawSlotCard(
  ctx: SKRSContext2D,
  slot: JobBoardRenderSlotInput,
  cx: number,
  topY: number,
  cardW: number,
  cardH: number
): void {
  const numStr = String(slot.slotIndex + 1).padStart(2, "0");
  const roleLabel = SLOT_TITLES[slot.slotIndex] ?? "Worker";
  const cardX = Math.round(cx - cardW / 2);
  const cardY = topY + 46;

  // Slot Number & Role Header
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 20px ${FONT_SERIF}`;
  ctx.fillStyle = slot.card ? "#F4F0E8" : "rgba(232, 228, 220, 0.55)";
  ctx.fillText(numStr, cx, topY + 18);

  ctx.strokeStyle = "rgba(232, 228, 220, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 18, topY + 24);
  ctx.lineTo(cx + 18, topY + 24);
  ctx.stroke();

  ctx.font = `italic 12px ${FONT_SERIF}`;
  ctx.fillStyle = "rgba(218, 214, 206, 0.68)";
  ctx.fillText(roleLabel, cx, topY + 38);
  ctx.restore();

  if (!slot.card) {
    // Clean empty monochrome gothic arched monolith
    ctx.save();
    traceArchMonolith(ctx, cardX + 12, cardY + 10, cardW - 24, cardH - 16);
    const fill = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
    fill.addColorStop(0, "rgba(255, 255, 255, 0.11)");
    fill.addColorStop(1, "rgba(255, 255, 255, 0.03)");
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "rgba(232, 228, 220, 0.26)";
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillStyle = "rgba(232, 228, 220, 0.42)";
    ctx.fillText("EMPTY", cx, cardY + cardH / 2 + 4);
    ctx.restore();
    return;
  }

  // Render full live card WITH Frame, Glow, Art, Name, Print, Stars!
  const cardCanvas = renderCardToCanvas({
    card: slot.card,
    wishlistCount: slot.wishlistCount,
    isWishlisted: slot.isWishlisted,
    artwork: slot.artwork,
    crop: slot.crop,
    timeSec: 0,
  });

  const opticalGlow = getCardGlowById(slot.card.cosmetics.aura);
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
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.drawImage(cardCanvas, cardX, cardY, cardW, cardH);
    ctx.restore();
  }

  // Compact Essential Footer underneath each card (Name + Effort + Print/Stars)
  const ch = getCharacterById(slot.card.characterId);
  const fy = cardY + cardH + 20;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${FONT_SERIF}`;
  ctx.fillStyle = "#F5F2EB";
  ctx.fillText(truncateText(ctx, ch?.name ?? slot.card.characterId, cardW + 18), cx, fy);

  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = "#E6C267";
  ctx.fillText(`${slot.effort} EFF  ·  #${slot.card.printNumber} ${"★".repeat(slot.card.stars)}`, cx, fy + 19);
  ctx.restore();
}

export async function renderJobBoardPng(options: RenderJobBoardOptions): Promise<Buffer> {
  const W = JOB_BOARD_PNG_W;
  const H = JOB_BOARD_PNG_H;

  // Preload backdrop + all equipped signature/custom frames
  const [backdrop] = await Promise.all([
    loadJobBoardBackdrop(),
    ...options.slots
      .filter((s) => s.card !== null)
      .map((s) => ensureSignatureFrameLoaded(s.card!.cosmetics.frame)),
  ]);

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  drawMonochromeBackdrop(ctx, backdrop, W, H);

  const odds = computeGlassStarDropOdds(options.totalEffort);

  // ---- TOP MASTHEAD ----
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 36px ${FONT_SERIF}`;
  ctx.fillStyle = "#F5F2EB";
  ctx.fillText("JOB BOARD", W / 2, 78);

  ctx.font = `600 14px ${FONT_DISPLAY}`;
  ctx.fillStyle = "rgba(232, 228, 220, 0.72)";
  ctx.fillText(
    `${options.ownerDisplayName}  ·  ${options.assignedCount} / 5 WORKERS  ·  ${options.totalEffort.toLocaleString()} POWER`,
    W / 2,
    108
  );

  // Subtle alabaster divider
  ctx.strokeStyle = "rgba(232, 228, 220, 0.24)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(56, 126);
  ctx.lineTo(W - 56, 126);
  ctx.stroke();

  // Essential Work Yield Telemetry Line (Glass Star Entity + Gold)
  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.fillStyle = options.assignedCount > 0 ? "#D8E8FF" : "rgba(232, 228, 220, 0.5)";
  const yieldLine =
    options.assignedCount > 0
      ? `GLASS STAR: ${Math.round(odds.dropChance * 100)}% DROP · ${Math.round(odds.bulkChance * 100)}% BULK (${odds.minYield}×–${odds.maxBulkYield}×)  ·  +${options.projectedPayout.gold}g`
      : `ASSIGN AT LEAST 1 WORKER (KJB AUTO) TO UNLOCK KWORK`;
  ctx.fillText(yieldLine, W / 2, 152);
  ctx.restore();

  // ---- 5-SLOT VERTICAL MOBILE LAYOUT (Row 1: 2 Large Cards · Row 2: 3 Clean Cards) ----
  const slotMap = new Map<number, JobBoardRenderSlotInput>();
  for (const s of options.slots) slotMap.set(s.slotIndex, s);
  const getSlot = (idx: number): JobBoardRenderSlotInput =>
    slotMap.get(idx) ?? {
      slotIndex: idx,
      card: null,
      effort: 0,
      grade: null,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: null,
    };

  // Row 1: Slots 01 & 02 (Extra Large Showcase!)
  const r1CardW = 216;
  const r1CardH = 302;
  drawSlotCard(ctx, getSlot(0), W * 0.29, 178, r1CardW, r1CardH);
  drawSlotCard(ctx, getSlot(1), W * 0.71, 178, r1CardW, r1CardH);

  // Hairline separator between Row 1 and Row 2
  ctx.save();
  ctx.strokeStyle = "rgba(232, 228, 220, 0.16)";
  ctx.beginPath();
  ctx.moveTo(56, 594);
  ctx.lineTo(W - 56, 594);
  ctx.stroke();
  ctx.restore();

  // Row 2: Slots 03, 04, 05 (3 Crisp Cards across!)
  const r2CardW = 186;
  const r2CardH = 260;
  drawSlotCard(ctx, getSlot(2), W * 0.2, 622, r2CardW, r2CardH);
  drawSlotCard(ctx, getSlot(3), W * 0.5, 622, r2CardW, r2CardH);
  drawSlotCard(ctx, getSlot(4), W * 0.8, 622, r2CardW, r2CardH);

  // Bottom hint
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(232, 228, 220, 0.52)";
  ctx.fillText("KJB AUTO  ·  KJB SET <1-5> <CODE>  ·  KWORK", W / 2, H - 44);
  ctx.restore();

  return canvas.toBuffer("image/png");
}

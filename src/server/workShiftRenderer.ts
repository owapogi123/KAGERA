import fs from "node:fs";
import path from "node:path";
import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import type { GlassStarHarvestResult, WorkPayout } from "../web/engine/economy";
import type { ClanWorkBonusInfo } from "./economyService";
import { EDITORIAL_FONTS, drawCelestialStar } from "./kageraEditorialTheme";

// Mobile-First Pure Vertical Glass Star Entity Showcase (exact 2:3 phone ratio)
export const WORK_HARVEST_W = 680;
export const WORK_HARVEST_H = 1020;

const PAD_X = 60;

let cachedStarImage: Image | null | undefined;

async function getGlassStarEntityImage(): Promise<Image | null> {
  if (cachedStarImage !== undefined) return cachedStarImage;
  const assetPath = path.resolve(process.cwd(), "public/ui/glass_star_entity.png");
  if (!fs.existsSync(assetPath)) {
    cachedStarImage = null;
    return null;
  }
  try {
    cachedStarImage = await loadImage(assetPath);
    return cachedStarImage;
  } catch {
    cachedStarImage = null;
    return null;
  }
}

export function clearGlassStarEntityImageCache(): void {
  cachedStarImage = undefined;
}

function drawObsidianVerticalBackdrop(ctx: SKRSContext2D, w: number, h: number): void {
  const baseGrad = ctx.createRadialGradient(w * 0.5, h * 0.42, 40, w * 0.5, h * 0.48, h * 0.7);
  baseGrad.addColorStop(0, "#101826");
  baseGrad.addColorStop(0.45, "#06080D");
  baseGrad.addColorStop(1, "#020305");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle flowing obsidian liquid-glass curves
  ctx.save();
  for (let i = 0; i < 8; i++) {
    const yOff = i * 95;
    ctx.beginPath();
    ctx.moveTo(-30, 80 + yOff);
    ctx.bezierCurveTo(w * 0.3, 20 + yOff, w * 0.7, 210 + yOff, w + 30, 120 + yOff);
    ctx.strokeStyle =
      i % 2 === 0 ? "rgba(180, 210, 255, 0.055)" : "rgba(255, 255, 255, 0.03)";
    ctx.lineWidth = i % 3 === 0 ? 2 : 1.1;
    ctx.stroke();
  }
  ctx.restore();

  // Sharp hairline schematic frame with corner L-ticks
  const m = 24;
  ctx.save();
  ctx.strokeStyle = "rgba(216, 232, 255, 0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(m + 0.5, m + 0.5, w - m * 2 - 1, h - m * 2 - 1);

  const tick = 16;
  ctx.strokeStyle = "rgba(232, 243, 255, 0.75)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(m, m + tick);
  ctx.lineTo(m, m);
  ctx.lineTo(m + tick, m);
  ctx.moveTo(w - m - tick, m);
  ctx.lineTo(w - m, m);
  ctx.lineTo(w - m, m + tick);
  ctx.moveTo(m, h - m - tick);
  ctx.lineTo(m, h - m);
  ctx.lineTo(m + tick, h - m);
  ctx.moveTo(w - m - tick, h - m);
  ctx.lineTo(w - m, h - m);
  ctx.lineTo(w - m, h - m - tick);
  ctx.stroke();
  ctx.restore();
}

function drawProceduralGlassStarFallback(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  scale: number,
  isHarvested: boolean
): void {
  ctx.save();
  ctx.translate(cx, cy);
  const halo = ctx.createRadialGradient(0, 0, 10, 0, 0, 200 * scale);
  halo.addColorStop(0, isHarvested ? "rgba(235, 248, 255, 0.42)" : "rgba(150, 165, 190, 0.18)");
  halo.addColorStop(1, "rgba(6, 10, 18, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 200 * scale, 0, Math.PI * 2);
  ctx.fill();

  const ry = 210 * scale;
  const rx = 148 * scale;
  const w = 30 * scale;
  ctx.beginPath();
  ctx.moveTo(0, -ry);
  ctx.quadraticCurveTo(w * 0.25, -w * 0.35, rx, 0);
  ctx.quadraticCurveTo(w * 0.25, w * 0.35, 0, ry);
  ctx.quadraticCurveTo(-w * 0.25, w * 0.35, -rx, 0);
  ctx.quadraticCurveTo(-w * 0.25, -w * 0.35, 0, -ry);
  ctx.closePath();

  const grad = ctx.createLinearGradient(-rx, -ry, rx, ry);
  grad.addColorStop(0, "#FFFFFF");
  grad.addColorStop(0.5, "#0B111B");
  grad.addColorStop(1, "#C8DEFF");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = isHarvested ? "#FFFFFF" : "rgba(180, 196, 220, 0.38)";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  if (isHarvested) drawCelestialStar(ctx, 0, 0, 22 * scale, 32 * scale, "#FFFFFF");
  ctx.restore();
}

export interface RenderWorkShiftHarvestOptions {
  workerCount: number;
  payout: WorkPayout;
  clanBonus: ClanWorkBonusInfo | null;
  harvest: GlassStarHarvestResult;
  totalEntitiesOwned: number;
}

export async function renderWorkShiftHarvestPng(
  options: RenderWorkShiftHarvestOptions
): Promise<Buffer> {
  const { harvest } = options;
  const W = WORK_HARVEST_W;
  const H = WORK_HARVEST_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawObsidianVerticalBackdrop(ctx, W, H);

  const harvested = harvest.quantity > 0;
  const starImg = await getGlassStarEntityImage();

  // Minimal Top Eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = harvest.isBulk
    ? "#9CEBFF"
    : harvested
      ? "#DCEEFF"
      : "rgba(216, 232, 255, 0.52)";
  ctx.fillText(
    harvest.isBulk
      ? `✦ BULK HARVEST  ·  ${harvest.odds.tierLabel.toUpperCase()}`
      : `GLASS STAR ENTITY  ·  ${harvest.odds.tierLabel.toUpperCase()}`,
    W / 2,
    84
  );
  ctx.restore();

  // Prominent Centerpiece 3D Liquid-Glass Star Entity (HUGE inside frame!)
  const heroCx = W / 2;
  const heroCy = 446;
  if (starImg) {
    const drawSize = 512;
    ctx.save();
    ctx.globalAlpha = harvested ? 1 : 0.36;
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(starImg, heroCx - drawSize / 2, heroCy - drawSize / 2, drawSize, drawSize);
    ctx.restore();
  } else {
    drawProceduralGlassStarFallback(ctx, heroCx, heroCy, 1.08, harvested);
  }

  // Minimal Bottom Signature Plate (NO duplicated stat wall — stats live at the top in Discord!)
  ctx.save();
  ctx.strokeStyle = "rgba(216, 232, 255, 0.22)";
  ctx.beginPath();
  ctx.moveTo(PAD_X, 796);
  ctx.lineTo(W - PAD_X, 796);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.font = `italic 700 44px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = harvested ? "#FFFFFF" : "rgba(216, 232, 255, 0.56)";
  ctx.fillText(
    harvested
      ? `+${harvest.quantity}× Glass Star ${harvest.quantity === 1 ? "Entity" : "Entities"}`
      : "0× Glass Star Entity",
    W / 2,
    866
  );

  ctx.font = `600 14px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = "rgba(216, 232, 255, 0.65)";
  ctx.fillText("EXCLUSIVE MORPH CATALYST  ·  KMORPH", W / 2, 912);
  ctx.restore();

  return canvas.toBuffer("image/png");
}

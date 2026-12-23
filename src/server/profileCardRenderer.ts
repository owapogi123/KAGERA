import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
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

function drawCircularAvatar(
  ctx: SKRSContext2D,
  avatar: LoadedNodeArtwork | null,
  fallbackLetter: string,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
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
    const grad = ctx.createRadialGradient(cx, cy - radius * 0.3, 6, cx, cy, radius);
    grad.addColorStop(0, "#421A24");
    grad.addColorStop(1, "#120B0E");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = "#EFE2CC";
    ctx.font = `700 ${Math.round(radius * 0.86)}px ${FONT_DISPLAY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackLetter.toUpperCase(), cx, cy + 2);
  }
  ctx.restore();

  // Double antique champagne-gold portrait bezel
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(222, 196, 152, 0.85)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 8, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(222, 196, 152, 0.28)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawDiamond(ctx: SKRSContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.8, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.8, cy);
  ctx.closePath();
  ctx.fill();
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
  clanName?: string | null;
  level?: number | null;
  joinedAt: number;
  totalCards: number;
  lowPrintCount: number;
  dropsCount: number;
  grabsCount: number;
  gold: number;
  avatar: LoadedNodeArtwork | null;
}

/**
 * Renders the vertical 750×1000 KAGERA Heirloom Collector Profile PNG (for `kprofile`):
 * handmade oxblood mulberry paper + dried rosebuds + black silk bow + crimson wax seal,
 * showcasing the collector's framed avatar, identity, and minimal stats inside the recessed obsidian mount.
 */
export async function renderProfileCardPng(options: RenderProfileCardOptions): Promise<Buffer> {
  const canvas = createCanvas(PROFILE_CARD_W, PROFILE_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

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

  const WELL_X = 198;
  const WELL_Y = 258;
  const WELL_W = 355;
  const WELL_H = 505;
  const CENTER_X = 375;

  const cleanName = (options.displayName.trim() || "Collector").slice(0, 18);
  const nameUpper = cleanName.toUpperCase();
  const joinedLabel = new Date(options.joinedAt)
    .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    .toUpperCase();

  // 1. Quiet archival colophon stamped in the top charcoal mat band
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 12px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(222, 196, 152, 0.68)";
  ctx.fillText("KAGERA  ·  COLLECTOR PROFILE", CENTER_X, 218);
  ctx.restore();

  // 2. Subtle inner hairline border inside the recessed matte obsidian well
  ctx.save();
  ctx.strokeStyle = "rgba(222, 196, 152, 0.16)";
  ctx.lineWidth = 1;
  ctx.strokeRect(WELL_X + 14, WELL_Y + 14, WELL_W - 28, WELL_H - 28);
  ctx.restore();

  // 3. Centerpiece Portrait Avatar (large, crisp, no random Top Card!)
  const avCy = WELL_Y + 126;
  drawCircularAvatar(ctx, options.avatar, cleanName[0] ?? "K", CENTER_X, avCy, 66);

  // 4. Collector Name + Clan / Level Badge
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.78)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  ctx.font = `700 ${nameUpper.length > 13 ? 25 : 30}px ${FONT_DISPLAY}`;
  ctx.fillStyle = "#F5EAD6";
  ctx.fillText(nameUpper, CENTER_X, WELL_Y + 234, WELL_W - 44);

  const subParts: string[] = [];
  if (options.clanTag) subParts.push(`[${options.clanTag.toUpperCase()}]`);
  if (typeof options.level === "number" && options.level > 0) subParts.push(`LEVEL ${options.level}`);
  if (subParts.length === 0) subParts.push("COLLECTOR");

  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(222, 196, 152, 0.86)";
  ctx.fillText(subParts.join("  ·  "), CENTER_X, WELL_Y + 266, WELL_W - 44);

  // Antique gold ornamental rule with center diamond
  ctx.shadowBlur = 0;
  const ruleHalf = 104;
  const ruleY = WELL_Y + 298;
  const ruleGrad = ctx.createLinearGradient(CENTER_X - ruleHalf, 0, CENTER_X + ruleHalf, 0);
  ruleGrad.addColorStop(0, "rgba(222, 196, 152, 0)");
  ruleGrad.addColorStop(0.3, "rgba(222, 196, 152, 0.45)");
  ruleGrad.addColorStop(0.5, "rgba(245, 224, 184, 0.85)");
  ruleGrad.addColorStop(0.7, "rgba(222, 196, 152, 0.45)");
  ruleGrad.addColorStop(1, "rgba(222, 196, 152, 0)");
  ctx.fillStyle = ruleGrad;
  ctx.fillRect(CENTER_X - ruleHalf, ruleY, ruleHalf * 2, 1.2);
  drawDiamond(ctx, CENTER_X, ruleY + 0.6, 4.2, "#DFC28D");

  // 5. Clean 2×2 Stat Pillars inside the lower half of the recessed obsidian window
  const gridCells = [
    { label: "CARDS", value: formatCompactNum(options.totalCards), col: 0, row: 0 },
    { label: "LOW PRINTS", value: formatCompactNum(options.lowPrintCount), col: 1, row: 0 },
    { label: "DROPS", value: formatCompactNum(options.dropsCount), col: 0, row: 1 },
    { label: "GRABS", value: formatCompactNum(options.grabsCount), col: 1, row: 1 },
  ];
  const colCenters = [WELL_X + WELL_W * 0.28, WELL_X + WELL_W * 0.72];
  const rowYs = [WELL_Y + 354, WELL_Y + 432];

  // Subtle crosshair hairlines dividing the 2×2 grid
  ctx.fillStyle = "rgba(222, 196, 152, 0.16)";
  ctx.fillRect(CENTER_X, WELL_Y + 324, 1, 134);
  ctx.fillRect(WELL_X + 44, WELL_Y + 391, WELL_W - 88, 1);

  for (const cell of gridCells) {
    const cx = Math.round(colCenters[cell.col]);
    const cy = rowYs[cell.row];
    ctx.font = `700 24px ${FONT_MONO}`;
    ctx.fillStyle = "#F5EAD6";
    ctx.fillText(cell.value, cx, cy - 8);

    ctx.font = `600 10.5px ${FONT_SANS}`;
    ctx.fillStyle = "rgba(222, 196, 152, 0.72)";
    ctx.fillText(cell.label, cx, cy + 16);
  }
  ctx.restore();

  // 6. Bottom Mat Band (left of the crimson wax seal): Gold & Joined Date colophon
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;

  ctx.font = `700 14px ${FONT_MONO}`;
  ctx.fillStyle = "#F2E4CC";
  ctx.fillText(`GOLD  ${formatCompactNum(options.gold)}`, 154, 796);

  ctx.font = `600 11px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(222, 196, 152, 0.74)";
  ctx.fillText(`JOINED ${joinedLabel}`, 154, 818);
  ctx.restore();

  return await canvas.encode("png");
}

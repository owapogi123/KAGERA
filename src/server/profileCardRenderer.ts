import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import {
  type ProfileThemeId,
  getProfileThemeSpec,
} from "./codexProfileService";
import type { LoadedNodeArtwork } from "./serverArtResolver";

export const PROFILE_CARD_W = 750;
export const PROFILE_CARD_H = 1000;

const FONT_DISPLAY = '"Georgia", "DejaVu Serif", "Liberation Serif", serif';
const FONT_SANS = '"DejaVu Sans", "Liberation Sans", sans-serif';
const FONT_MONO = '"DejaVu Sans Mono", "Liberation Mono", monospace';

const backdropCache = new Map<string, Image | null>();
const MAX_BACKDROP_CACHE = 4;

async function getProfileBackdrop(assetFilename: string): Promise<Image | null> {
  if (backdropCache.has(assetFilename)) {
    return backdropCache.get(assetFilename) ?? null;
  }
  const fullPath = path.resolve(process.cwd(), "public", "assets", assetFilename);
  let loaded: Image | null = null;
  try {
    if (fs.existsSync(fullPath)) {
      loaded = await loadImage(fs.readFileSync(fullPath));
    }
  } catch {
    loaded = null;
  }
  if (backdropCache.size >= MAX_BACKDROP_CACHE) {
    const oldest = backdropCache.keys().next().value;
    if (oldest) backdropCache.delete(oldest);
  }
  backdropCache.set(assetFilename, loaded);
  return loaded;
}

function drawCircularAvatar(
  ctx: SKRSContext2D,
  avatar: LoadedNodeArtwork | null,
  fallbackLetter: string,
  cx: number,
  cy: number,
  radius: number,
  accentRgba: string,
  accentFaintRgba: string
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
    grad.addColorStop(0, "#38222B");
    grad.addColorStop(1, "#120E12");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = "#EFE2CC";
    ctx.font = `700 ${Math.round(radius * 0.86)}px ${FONT_DISPLAY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackLetter.toUpperCase(), cx, cy + 2);
  }
  ctx.restore();

  // Double antique portrait bezel
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
  ctx.strokeStyle = accentRgba;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 8, 0, Math.PI * 2);
  ctx.strokeStyle = accentFaintRgba;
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
  activeTitle?: string | null;
  bio?: string | null;
  themeId?: ProfileThemeId | string | null;
  joinedAt: number;
  totalCards: number;
  lowPrintCount: number;
  dropsCount: number;
  grabsCount: number;
  gold: number;
  hideCollectionStats?: boolean;
  hideGold?: boolean;
  avatar: LoadedNodeArtwork | null;
}

/**
 * Renders the vertical 750×1000 KAGERA Heirloom Collector Profile PNG (for `kprofile`):
 * supports 4 bespoke museum-stationery backdrops (Crimson Mulberry, Obsidian Wax,
 * Ivory Parchment, Midnight Velvet), custom equipped Titles, and short collector Bios.
 */
export async function renderProfileCardPng(options: RenderProfileCardOptions): Promise<Buffer> {
  const theme = getProfileThemeSpec(options.themeId);
  const canvas = createCanvas(PROFILE_CARD_W, PROFILE_CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const backdrop = await getProfileBackdrop(theme.assetFilename);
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

  const CENTER_X = 375;
  const isMidnight = theme.id === "midnight_velvet";
  const accentMain = isMidnight ? "#D4E4F7" : "#DFC28D";
  const accentSoft = isMidnight ? "rgba(212, 228, 247, 0.84)" : "rgba(222, 196, 152, 0.85)";
  const accentMid = isMidnight ? "rgba(212, 228, 247, 0.68)" : "rgba(222, 196, 152, 0.72)";
  const accentFaint = isMidnight ? "rgba(212, 228, 247, 0.24)" : "rgba(222, 196, 152, 0.24)";
  const accentHair = isMidnight ? "rgba(212, 228, 247, 0.16)" : "rgba(222, 196, 152, 0.16)";
  const inkPrimary = isMidnight ? "#F4F7FC" : "#F5EAD6";

  const cleanName = (options.displayName.trim() || "Collector").slice(0, 18);
  const nameUpper = cleanName.toUpperCase();
  const cleanTitle = options.activeTitle?.trim() ? options.activeTitle.trim().slice(0, 28) : null;
  const cleanBio = options.bio?.trim() ? options.bio.trim().slice(0, 48) : null;
  const joinedLabel = new Date(options.joinedAt)
    .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    .toUpperCase();

  if (theme.isBotanicalMatLayout) {
    // Layout calibrated for Obsidian Wax, Ivory Parchment, and Midnight Velvet:
    // Top silk bow dips down to ~y=285; bottom-right wax seal occupies x=450..610, y=690..825.
    const MAT_X = 180;
    const MAT_W = 390;

    // Subtle inset hairline frame starting cleanly below the bow and ending cleanly above the wax seal
    ctx.save();
    ctx.strokeStyle = accentHair;
    ctx.lineWidth = 1;
    ctx.strokeRect(MAT_X, 294, MAT_W, 396);
    ctx.restore();

    // Avatar centered cleanly below the silk bow
    const avCy = 374;
    drawCircularAvatar(ctx, options.avatar, cleanName[0] ?? "K", CENTER_X, avCy, 56, accentSoft, accentFaint);

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;

    // Name
    ctx.font = `700 ${nameUpper.length > 13 ? 24 : 28}px ${FONT_DISPLAY}`;
    ctx.fillStyle = inkPrimary;
    ctx.fillText(nameUpper, CENTER_X, 462, MAT_W - 36);

    // Title or Clan / Level line
    const subParts: string[] = [];
    if (cleanTitle) subParts.push(`✦ ${cleanTitle.toUpperCase()}`);
    if (options.clanTag) subParts.push(`[${options.clanTag.toUpperCase()}]`);
    if (typeof options.level === "number" && options.level > 0) subParts.push(`LV.${options.level}`);
    if (subParts.length === 0) subParts.push("COLLECTOR");

    ctx.font = `600 12px ${FONT_MONO}`;
    ctx.fillStyle = accentSoft;
    ctx.fillText(subParts.join("  ·  "), CENTER_X, 491, MAT_W - 36);

    // Optional Collector Motto / Bio
    if (cleanBio) {
      ctx.font = `italic 13px ${FONT_DISPLAY}`;
      ctx.fillStyle = "rgba(244, 236, 222, 0.80)";
      ctx.fillText(`“${cleanBio}”`, CENTER_X, 517, MAT_W - 44);
    }

    // Ornamental divider
    ctx.shadowBlur = 0;
    const ruleHalf = 104;
    const ruleY = cleanBio ? 539 : 522;
    const ruleGrad = ctx.createLinearGradient(CENTER_X - ruleHalf, 0, CENTER_X + ruleHalf, 0);
    ruleGrad.addColorStop(0, "rgba(222, 196, 152, 0)");
    ruleGrad.addColorStop(0.5, accentSoft);
    ruleGrad.addColorStop(1, "rgba(222, 196, 152, 0)");
    ctx.fillStyle = ruleGrad;
    ctx.fillRect(CENTER_X - ruleHalf, ruleY, ruleHalf * 2, 1.2);
    drawDiamond(ctx, CENTER_X, ruleY + 0.6, 4, accentMain);

    // 2×2 Stat Grid cleanly positioned above the bottom-right wax seal (y=556..700)
    const gridCells = [
      {
        label: "CARDS",
        value: options.hideCollectionStats ? "PRIVATE" : formatCompactNum(options.totalCards),
        col: 0,
        row: 0,
      },
      {
        label: "LOW PRINTS",
        value: options.hideCollectionStats ? "PRIVATE" : formatCompactNum(options.lowPrintCount),
        col: 1,
        row: 0,
      },
      { label: "DROPS", value: formatCompactNum(options.dropsCount), col: 0, row: 1 },
      { label: "GRABS", value: formatCompactNum(options.grabsCount), col: 1, row: 1 },
    ];
    const colCenters = [MAT_X + MAT_W * 0.28, MAT_X + MAT_W * 0.72];
    const rowYs = [ruleY + 42, ruleY + 104];

    ctx.fillStyle = accentHair;
    ctx.fillRect(CENTER_X, ruleY + 14, 1, 112);
    ctx.fillRect(MAT_X + 46, ruleY + 73, MAT_W - 92, 1);

    for (const cell of gridCells) {
      const cx = Math.round(colCenters[cell.col]);
      const cy = rowYs[cell.row];
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.fillStyle = inkPrimary;
      ctx.fillText(cell.value, cx, cy - 8);

      ctx.font = `600 10px ${FONT_SANS}`;
      ctx.fillStyle = accentMid;
      ctx.fillText(cell.label, cx, cy + 14);
    }
    ctx.restore();

    // Bottom-left colophon cleanly left of the wax seal
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;

    ctx.font = `700 13.5px ${FONT_MONO}`;
    ctx.fillStyle = inkPrimary;
    ctx.fillText(
      `GOLD  ${options.hideGold ? "PRIVATE" : formatCompactNum(options.gold)}`,
      184,
      756
    );

    ctx.font = `600 10.5px ${FONT_MONO}`;
    ctx.fillStyle = accentMid;
    ctx.fillText(`JOINED ${joinedLabel}`, 184, 778);
    ctx.restore();

    return await canvas.encode("png");
  }

  // Default Crimson Mulberry Heirloom Layout (recessed matte obsidian well)
  const WELL_X = 198;
  const WELL_Y = 258;
  const WELL_W = 355;
  const WELL_H = 505;

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 12px ${FONT_MONO}`;
  ctx.fillStyle = accentMid;
  ctx.fillText("KAGERA  ·  COLLECTOR PROFILE", CENTER_X, 218);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = accentHair;
  ctx.lineWidth = 1;
  ctx.strokeRect(WELL_X + 14, WELL_Y + 14, WELL_W - 28, WELL_H - 28);
  ctx.restore();

  const avCy = cleanBio ? WELL_Y + 114 : WELL_Y + 126;
  drawCircularAvatar(ctx, options.avatar, cleanName[0] ?? "K", CENTER_X, avCy, cleanBio ? 60 : 66, accentSoft, accentFaint);

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.78)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  const nameY = cleanBio ? WELL_Y + 210 : WELL_Y + 234;
  ctx.font = `700 ${nameUpper.length > 13 ? 25 : 30}px ${FONT_DISPLAY}`;
  ctx.fillStyle = inkPrimary;
  ctx.fillText(nameUpper, CENTER_X, nameY, WELL_W - 44);

  const subParts: string[] = [];
  if (cleanTitle) subParts.push(`✦ ${cleanTitle.toUpperCase()}`);
  if (options.clanTag) subParts.push(`[${options.clanTag.toUpperCase()}]`);
  if (typeof options.level === "number" && options.level > 0) subParts.push(`LV.${options.level}`);
  if (subParts.length === 0) subParts.push("COLLECTOR");

  ctx.font = `600 12.5px ${FONT_MONO}`;
  ctx.fillStyle = accentSoft;
  ctx.fillText(subParts.join("  ·  "), CENTER_X, nameY + 31, WELL_W - 42);

  if (cleanBio) {
    ctx.font = `italic 12.5px ${FONT_DISPLAY}`;
    ctx.fillStyle = "rgba(244, 236, 222, 0.80)";
    ctx.fillText(`“${cleanBio}”`, CENTER_X, nameY + 56, WELL_W - 44);
  }

  ctx.shadowBlur = 0;
  const ruleHalf = 104;
  const ruleY = cleanBio ? WELL_Y + 292 : WELL_Y + 298;
  const ruleGrad = ctx.createLinearGradient(CENTER_X - ruleHalf, 0, CENTER_X + ruleHalf, 0);
  ruleGrad.addColorStop(0, "rgba(222, 196, 152, 0)");
  ruleGrad.addColorStop(0.3, "rgba(222, 196, 152, 0.45)");
  ruleGrad.addColorStop(0.5, "rgba(245, 224, 184, 0.85)");
  ruleGrad.addColorStop(0.7, "rgba(222, 196, 152, 0.45)");
  ruleGrad.addColorStop(1, "rgba(222, 196, 152, 0)");
  ctx.fillStyle = ruleGrad;
  ctx.fillRect(CENTER_X - ruleHalf, ruleY, ruleHalf * 2, 1.2);
  drawDiamond(ctx, CENTER_X, ruleY + 0.6, 4.2, accentMain);

  const gridCells = [
    {
      label: "CARDS",
      value: options.hideCollectionStats ? "PRIVATE" : formatCompactNum(options.totalCards),
      col: 0,
      row: 0,
    },
    {
      label: "LOW PRINTS",
      value: options.hideCollectionStats ? "PRIVATE" : formatCompactNum(options.lowPrintCount),
      col: 1,
      row: 0,
    },
    { label: "DROPS", value: formatCompactNum(options.dropsCount), col: 0, row: 1 },
    { label: "GRABS", value: formatCompactNum(options.grabsCount), col: 1, row: 1 },
  ];
  const colCenters = [WELL_X + WELL_W * 0.28, WELL_X + WELL_W * 0.72];
  const rowYs = [WELL_Y + 354, WELL_Y + 432];

  ctx.fillStyle = accentHair;
  ctx.fillRect(CENTER_X, WELL_Y + 324, 1, 134);
  ctx.fillRect(WELL_X + 44, WELL_Y + 391, WELL_W - 88, 1);

  for (const cell of gridCells) {
    const cx = Math.round(colCenters[cell.col]);
    const cy = rowYs[cell.row];
    ctx.font = `700 24px ${FONT_MONO}`;
    ctx.fillStyle = inkPrimary;
    ctx.fillText(cell.value, cx, cy - 8);

    ctx.font = `600 10.5px ${FONT_SANS}`;
    ctx.fillStyle = accentMid;
    ctx.fillText(cell.label, cx, cy + 16);
  }
  ctx.restore();

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;

  ctx.font = `700 14px ${FONT_MONO}`;
  ctx.fillStyle = "#F2E4CC";
  ctx.fillText(
    `GOLD  ${options.hideGold ? "PRIVATE" : formatCompactNum(options.gold)}`,
    154,
    796
  );

  ctx.font = `600 11px ${FONT_MONO}`;
  ctx.fillStyle = accentMid;
  ctx.fillText(`JOINED ${joinedLabel}`, 154, 818);
  ctx.restore();

  return await canvas.encode("png");
}

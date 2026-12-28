import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import type { OwnedCard } from "../web/engine/gacha";
import {
  CROWN_CHAMPION_TITLE,
  CROWN_DEFENSE_BOUNTY_GOLD,
  CROWN_FIVE_STAR_LUCK_MULT,
  CROWN_GOLD_BONUS_PCT,
  CROWN_JACKPOT_GLASS_STARS,
  CROWN_JACKPOT_GOLD,
  CROWN_JACKPOT_TICKETS,
  type CursedCrownState,
} from "./hypeEventsService";
import type { LoadedNodeArtwork } from "./serverArtResolver";

// Widescreen 16:9 Baroque Cathedral Altar matching public/ui/cursed_crown_throne_bg.jpg
export const CROWN_CARD_W = 1120;
export const CROWN_CARD_H = 630;

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const FONT_SERIF = '"Georgia", "Times New Roman", "DejaVu Serif", serif';
const FONT_DISPLAY = '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif';
const FONT_MONO = '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';

let cachedThroneBackdrop: Image | null | undefined = undefined;
let cachedCrownRelic: Image | null | undefined = undefined;

async function loadThroneBackdrop(): Promise<Image | null> {
  if (cachedThroneBackdrop !== undefined) return cachedThroneBackdrop;
  try {
    const abs = path.resolve(PUBLIC_DIR, "ui", "cursed_crown_throne_bg.jpg");
    if (!fs.existsSync(abs)) {
      cachedThroneBackdrop = null;
      return null;
    }
    cachedThroneBackdrop = await loadImage(fs.readFileSync(abs));
    return cachedThroneBackdrop;
  } catch {
    cachedThroneBackdrop = null;
    return null;
  }
}

async function loadCrownRelic(): Promise<Image | null> {
  if (cachedCrownRelic !== undefined) return cachedCrownRelic;
  try {
    const abs = path.resolve(PUBLIC_DIR, "ui", "cursed_crown_relic.png");
    if (!fs.existsSync(abs)) {
      cachedCrownRelic = null;
      return null;
    }
    cachedCrownRelic = await loadImage(fs.readFileSync(abs));
    return cachedCrownRelic;
  } catch {
    cachedCrownRelic = null;
    return null;
  }
}

export interface RenderCursedCrownOptions {
  crown: CursedCrownState;
  guildName: string;
  holderDisplayName: string | null;
  holderAvatarUrl?: string | null;
  lastWinnerDisplayName?: string | null;
  holderAceCard?: {
    card: OwnedCard;
    wishlistCount: number;
    isWishlisted: boolean;
    artwork: LoadedNodeArtwork | null;
    crop?: ArtCropConfig;
  } | null;
  now?: number;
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
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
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

function drawGoldDiamond(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

function drawGoldRule(
  ctx: SKRSContext2D,
  cx: number,
  y: number,
  halfW: number,
  withDiamond: boolean = false
): void {
  ctx.save();
  const grad = ctx.createLinearGradient(cx - halfW, y, cx + halfW, y);
  grad.addColorStop(0, "rgba(218, 174, 86, 0)");
  grad.addColorStop(0.28, "rgba(218, 174, 86, 0.58)");
  grad.addColorStop(0.5, "rgba(252, 232, 168, 0.92)");
  grad.addColorStop(0.72, "rgba(218, 174, 86, 0.58)");
  grad.addColorStop(1, "rgba(218, 174, 86, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(cx - halfW, y - 0.6, halfW * 2, 1.2);
  if (withDiamond) {
    drawGoldDiamond(ctx, cx, y, 3.6, "#F7DC94");
  }
  ctx.restore();
}

function drawFallbackCrownVector(ctx: SKRSContext2D, cx: number, cy: number, scale: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  const grad = ctx.createLinearGradient(-34, -26, 34, 24);
  grad.addColorStop(0, "#FFF1BC");
  grad.addColorStop(0.5, "#E3B85B");
  grad.addColorStop(1, "#9E6D20");
  ctx.beginPath();
  ctx.moveTo(-30, 16);
  ctx.lineTo(-36, -12);
  ctx.lineTo(-16, 4);
  ctx.lineTo(0, -28);
  ctx.lineTo(16, 4);
  ctx.lineTo(36, -12);
  ctx.lineTo(30, 16);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = "#FFF4CE";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(8, 2);
  ctx.lineTo(0, 14);
  ctx.lineTo(-8, 2);
  ctx.closePath();
  ctx.fillStyle = "#E01B3C";
  ctx.fill();
  ctx.restore();
}

function formatDurationBold(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

async function loadOptionalAvatar(url?: string | null): Promise<Image | null> {
  if (!url) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return await loadImage(buf);
  } catch {
    return null;
  }
}

export async function renderCursedCrownCardPng(
  options: RenderCursedCrownOptions
): Promise<Buffer> {
  const now = options.now ?? Date.now();
  const W = CROWN_CARD_W;
  const H = CROWN_CARD_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const [backdrop, crownRelic, avatar] = await Promise.all([
    loadThroneBackdrop(),
    loadCrownRelic(),
    options.crown.holderId && options.crown.endsAt > now
      ? loadOptionalAvatar(options.holderAvatarUrl)
      : Promise.resolve(null),
  ]);

  // 1. Pitch-Black Obsidian Stage + Sculpted 5-Panel Baroque Crimson & Gold Altar
  ctx.fillStyle = "#050203";
  ctx.fillRect(0, 0, W, H);

  if (backdrop) {
    ctx.drawImage(backdrop, 0, 0, W, H);
  } else {
    // Graceful fallback crimson velvet stage if backdrop file missing
    const fallback = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.55);
    fallback.addColorStop(0, "#3A070E");
    fallback.addColorStop(0.65, "#1A0407");
    fallback.addColorStop(1, "#050203");
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, W, H);
  }

  // Exact panel centerlines measured directly from cursed_crown_throne_bg.jpg at 1120x630
  const OUTER_L_CX = 97;
  const LEFT_CX = 276;
  const CENTER_CX = 560;
  const RIGHT_CX = 845;
  const OUTER_R_CX = 1023;

  // Soft velvet reading cradle inside the 3 active panels so bold ivory/gold typography pops effortlessly
  const drawVelvetVignette = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
    g.addColorStop(0, `rgba(14, 2, 5, ${alpha})`);
    g.addColorStop(0.7, `rgba(14, 2, 5, ${alpha * 0.45})`);
    g.addColorStop(1, "rgba(14, 2, 5, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawVelvetVignette(LEFT_CX, 385, 92, 165, 0.55);
  drawVelvetVignette(CENTER_CX, 358, 134, 200, 0.62);
  drawVelvetVignette(RIGHT_CX, 385, 92, 165, 0.55);

  // Subtle ornamental vertical gold spire lines in the 2 slim outer flanking wings
  for (const sx of [OUTER_L_CX, OUTER_R_CX]) {
    ctx.save();
    const spireGrad = ctx.createLinearGradient(sx, 315, sx, 515);
    spireGrad.addColorStop(0, "rgba(232, 194, 108, 0)");
    spireGrad.addColorStop(0.5, "rgba(232, 194, 108, 0.34)");
    spireGrad.addColorStop(1, "rgba(232, 194, 108, 0)");
    ctx.fillStyle = spireGrad;
    ctx.fillRect(sx - 0.6, 315, 1.2, 200);
    drawGoldDiamond(ctx, sx, 415, 5.5, "#C72A46");
    drawGoldDiamond(ctx, sx, 415, 2.4, "#FFE7A6");
    ctx.restore();
  }

  // =========================================================================
  // TOP NEGATIVE-SPACE HEADER (Balanced left & right of the grand center arch)
  // =========================================================================
  ctx.save();
  ctx.textBaseline = "middle";

  // Top-Left: Reign & Server Identity
  ctx.textAlign = "left";
  ctx.font = `700 22px ${FONT_SERIF}`;
  const goldHeaderGradL = ctx.createLinearGradient(56, 36, 56, 68);
  goldHeaderGradL.addColorStop(0, "#FFF5CE");
  goldHeaderGradL.addColorStop(0.6, "#E3B85B");
  goldHeaderGradL.addColorStop(1, "#B9852E");
  ctx.fillStyle = goldHeaderGradL;
  ctx.fillText(`REIGN #${options.crown.reignNumber}`, 56, 52);

  const lRule = ctx.createLinearGradient(56, 0, 178, 0);
  lRule.addColorStop(0, "rgba(232, 194, 108, 0.72)");
  lRule.addColorStop(1, "rgba(232, 194, 108, 0)");
  ctx.fillStyle = lRule;
  ctx.fillRect(56, 67, 122, 1.2);

  ctx.font = `700 11.5px ${FONT_MONO}`;
  ctx.fillStyle = "#C78D96";
  ctx.fillText(truncateText(ctx, options.guildName.toUpperCase(), 260), 56, 82);

  // Top-Right: Title Identity
  ctx.textAlign = "right";
  ctx.font = `700 22px ${FONT_SERIF}`;
  const goldHeaderGradR = ctx.createLinearGradient(W - 56, 36, W - 56, 68);
  goldHeaderGradR.addColorStop(0, "#FFF5CE");
  goldHeaderGradR.addColorStop(0.6, "#E3B85B");
  goldHeaderGradR.addColorStop(1, "#B9852E");
  ctx.fillStyle = goldHeaderGradR;
  ctx.fillText("CURSED CROWN", W - 56, 52);

  const rRule = ctx.createLinearGradient(W - 196, 0, W - 56, 0);
  rRule.addColorStop(0, "rgba(232, 194, 108, 0)");
  rRule.addColorStop(1, "rgba(232, 194, 108, 0.72)");
  ctx.fillStyle = rRule;
  ctx.fillRect(W - 196, 67, 140, 1.2);

  ctx.font = `700 11.5px ${FONT_MONO}`;
  ctx.fillStyle = "#D4586E";
  ctx.fillText("KING OF THE HILL", W - 56, 82);
  ctx.restore();

  // =========================================================================
  // INNER LEFT BAROQUE WING — ACTIVE THRONE BUFFS (Bold, Clean, Instant Read)
  // =========================================================================
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.font = `700 12px ${FONT_SERIF}`;
  ctx.fillStyle = "#F3D388";
  ctx.fillText("THRONE BUFFS", LEFT_CX, 250);
  drawGoldRule(ctx, LEFT_CX, 267, 50, true);

  const drawLeftBuff = (y: number, big: string, label: string, accentGold: boolean = false) => {
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.font = `700 33px ${FONT_DISPLAY}`;
    ctx.fillStyle = accentGold ? "#FFF0BC" : "#FAF4EB";
    ctx.fillText(big, LEFT_CX, y, 138);
    ctx.shadowBlur = 0;
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.fillStyle = "#D9B46A";
    ctx.fillText(label, LEFT_CX, y + 26, 138);
    ctx.restore();
  };

  drawLeftBuff(310, `${CROWN_FIVE_STAR_LUCK_MULT}× 5★`, "DROP LUCK", true);
  drawGoldRule(ctx, LEFT_CX, 356, 40, false);
  drawLeftBuff(398, `+${CROWN_GOLD_BONUS_PCT}%`, "BONUS GOLD");
  drawGoldRule(ctx, LEFT_CX, 444, 40, false);
  drawLeftBuff(486, `+${CROWN_DEFENSE_BOUNTY_GOLD}g`, "DEFENSE BOUNTY");
  ctx.restore();

  // =========================================================================
  // GRAND CENTER SANCTUARY — BLOOD-RUBY CROWN + SOVEREIGN + BOLD TIMER
  // =========================================================================
  const isHeld = Boolean(options.crown.holderId && options.crown.endsAt > now);

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Volumetric Blood-Ruby glow behind the floating Crown Relic
  const crownCenterY = isHeld ? 204 : 238;
  const crownSize = isHeld ? 142 : 178;
  const rubyAura = ctx.createRadialGradient(
    CENTER_CX,
    crownCenterY,
    8,
    CENTER_CX,
    crownCenterY,
    crownSize * 0.68
  );
  rubyAura.addColorStop(0, "rgba(224, 28, 60, 0.42)");
  rubyAura.addColorStop(0.55, "rgba(180, 22, 48, 0.14)");
  rubyAura.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = rubyAura;
  ctx.beginPath();
  ctx.arc(CENTER_CX, crownCenterY, crownSize * 0.68, 0, Math.PI * 2);
  ctx.fill();

  if (crownRelic) {
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.78)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(
      crownRelic,
      Math.round(CENTER_CX - crownSize / 2),
      Math.round(crownCenterY - crownSize / 2),
      crownSize,
      crownSize
    );
    ctx.restore();
  } else {
    drawFallbackCrownVector(ctx, CENTER_CX, crownCenterY, isHeld ? 1.35 : 1.7);
  }

  if (isHeld) {
    // Sovereign Circular Avatar directly crowned by the Blood-Ruby Cursed Crown
    const avY = 304;
    const avR = 37;

    ctx.save();
    ctx.beginPath();
    ctx.arc(CENTER_CX, avY, avR, 0, Math.PI * 2);
    ctx.clip();
    if (avatar) {
      ctx.drawImage(avatar, CENTER_CX - avR, avY - avR, avR * 2, avR * 2);
    } else {
      const avBg = ctx.createRadialGradient(CENTER_CX, avY - 8, 4, CENTER_CX, avY, avR);
      avBg.addColorStop(0, "#460A14");
      avBg.addColorStop(1, "#180408");
      ctx.fillStyle = avBg;
      ctx.fillRect(CENTER_CX - avR, avY - avR, avR * 2, avR * 2);
      ctx.font = `700 30px ${FONT_SERIF}`;
      ctx.fillStyle = "#FCE4A2";
      ctx.fillText((options.holderDisplayName ?? "K")[0].toUpperCase(), CENTER_CX, avY + 2);
    }
    ctx.restore();

    // Forged double antique-gold bezel around avatar
    ctx.beginPath();
    ctx.arc(CENTER_CX, avY, avR + 2, 0, Math.PI * 2);
    ctx.strokeStyle = "#F0CA72";
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(CENTER_CX, avY, avR + 6, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(232, 194, 108, 0.38)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Sovereign Kicker & BOLD Name
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.fillStyle = "#DFBA6A";
    ctx.fillText("CURRENT SOVEREIGN", CENTER_CX, 362);

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.9)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.font = `700 28px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#FFF8EE";
    ctx.fillText(
      truncateText(ctx, options.holderDisplayName ?? "Unknown Sovereign", 206),
      CENTER_CX,
      390
    );
    ctx.restore();

    // Bold Countdown Plaque
    const remMs = Math.max(0, options.crown.endsAt - now);
    const plW = 190;
    const plH = 54;
    const plX = Math.round(CENTER_CX - plW / 2);
    const plY = 420;
    traceRoundedRect(ctx, plX, plY, plW, plH, 10);
    const plBg = ctx.createLinearGradient(plX, plY, plX, plY + plH);
    plBg.addColorStop(0, "rgba(18, 4, 8, 0.92)");
    plBg.addColorStop(1, "rgba(38, 7, 14, 0.92)");
    ctx.fillStyle = plBg;
    ctx.fill();
    const plStroke = ctx.createLinearGradient(plX, plY, plX + plW, plY);
    plStroke.addColorStop(0, "#B8842E");
    plStroke.addColorStop(0.5, "#FCE8A8");
    plStroke.addColorStop(1, "#B8842E");
    ctx.strokeStyle = plStroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.fillStyle = "#E88496";
    ctx.fillText("JACKPOT IN", CENTER_CX, plY + 15);

    ctx.font = `700 24px ${FONT_MONO}`;
    ctx.fillStyle = "#FFF3CC";
    ctx.fillText(formatDurationBold(remMs), CENTER_CX, plY + 37);

    // Reign Ledger at bottom of center throne
    drawGoldRule(ctx, CENTER_CX, 492, 74, false);
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillStyle = "#EBD9CC";
    ctx.fillText(
      `${options.crown.stealsCount} STEALS   ·   ${options.crown.defensesCount} DEFENSES`,
      CENTER_CX,
      512
    );
  } else {
    // UNCLAIMED THRONE STATE — Bold, Dramatic, Clear Call-to-Action
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = "#E06A7E";
    ctx.fillText("THRONE VACANT", CENTER_CX, 344);

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.92)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 2;
    ctx.font = `700 32px ${FONT_SERIF}`;
    const unclaimedGrad = ctx.createLinearGradient(CENTER_CX, 360, CENTER_CX, 405);
    unclaimedGrad.addColorStop(0, "#FFF6D4");
    unclaimedGrad.addColorStop(0.55, "#E8C064");
    unclaimedGrad.addColorStop(1, "#BA852D");
    ctx.fillStyle = unclaimedGrad;
    ctx.fillText("UNCLAIMED", CENTER_CX, 378);
    ctx.restore();

    drawGoldRule(ctx, CENTER_CX, 408, 66, true);

    const ctaW = 192;
    const ctaH = 48;
    const ctaX = Math.round(CENTER_CX - ctaW / 2);
    const ctaY = 428;
    traceRoundedRect(ctx, ctaX, ctaY, ctaW, ctaH, 10);
    ctx.fillStyle = "rgba(22, 5, 9, 0.90)";
    ctx.fill();
    ctx.strokeStyle = "#E8C064";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.font = `700 14px ${FONT_MONO}`;
    ctx.fillStyle = "#FFF2C8";
    ctx.fillText("24H REIGN READY", CENTER_CX, ctaY + ctaH / 2 + 0.5);

    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = "#D6BFA9";
    ctx.fillText(
      options.lastWinnerDisplayName
        ? `PREV: ${truncateText(ctx, options.lastWinnerDisplayName.toUpperCase(), 160)}`
        : "CLICK CLAIM BELOW",
      CENTER_CX,
      504
    );
  }
  ctx.restore();

  // =========================================================================
  // INNER RIGHT BAROQUE WING — 24-HOUR SURVIVAL JACKPOT (Symmetrical Bold Grid)
  // =========================================================================
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.font = `700 12px ${FONT_SERIF}`;
  ctx.fillStyle = "#F3D388";
  ctx.fillText("24H JACKPOT", RIGHT_CX, 250);
  drawGoldRule(ctx, RIGHT_CX, 267, 50, true);

  const drawRightPrize = (y: number, big: string, label: string, accentGold: boolean = false) => {
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.font = `700 29px ${FONT_DISPLAY}`;
    ctx.fillStyle = accentGold ? "#FFF0BC" : "#FAF4EB";
    ctx.fillText(big, RIGHT_CX, y, 138);
    ctx.shadowBlur = 0;
    ctx.font = `700 10px ${FONT_MONO}`;
    ctx.fillStyle = "#D9B46A";
    ctx.fillText(label, RIGHT_CX, y + 23, 138);
    ctx.restore();
  };

  drawRightPrize(304, CROWN_JACKPOT_GOLD.toLocaleString(), "GOLD COINS", true);
  drawGoldRule(ctx, RIGHT_CX, 344, 40, false);
  drawRightPrize(376, `${CROWN_JACKPOT_TICKETS}×`, "DROP TICKETS");
  drawGoldRule(ctx, RIGHT_CX, 416, 40, false);
  drawRightPrize(448, `${CROWN_JACKPOT_GLASS_STARS}×`, "GLASS STARS");
  drawGoldRule(ctx, RIGHT_CX, 486, 40, false);

  ctx.font = `700 10.5px ${FONT_SERIF}`;
  ctx.fillStyle = "#FCE3A0";
  ctx.fillText(CROWN_CHAMPION_TITLE.toUpperCase(), RIGHT_CX, 504, 128);
  ctx.font = `700 9px ${FONT_MONO}`;
  ctx.fillStyle = "#CE98A2";
  ctx.fillText("PERMANENT TITLE", RIGHT_CX, 519);
  ctx.restore();

  return canvas.toBuffer("image/png");
}

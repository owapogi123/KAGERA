import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import { getCharacterById } from "../web/data/characters";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import type { OwnedCard } from "../web/engine/gacha";
import {
  CROWN_CHAMPION_TITLE,
  CROWN_FIVE_STAR_LUCK_MULT,
  CROWN_GOLD_BONUS_PCT,
  CROWN_JACKPOT_GLASS_STARS,
  CROWN_JACKPOT_GOLD,
  CROWN_JACKPOT_TICKETS,
  type CursedCrownState,
} from "./hypeEventsService";
import type { LoadedNodeArtwork } from "./serverArtResolver";

export const CROWN_CARD_W = 860;
export const CROWN_CARD_H = 440;

const FONT_SERIF = '"Georgia", "Times New Roman", "DejaVu Serif", serif';
const FONT_DISPLAY = '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif';
const FONT_MONO = '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';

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

function drawCursedCrownEmblem(ctx: SKRSContext2D, cx: number, cy: number, scale: number = 1): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Subtle crimson aura ring behind emblem
  const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, 40);
  aura.addColorStop(0, "rgba(196, 36, 62, 0.36)");
  aura.addColorStop(0.65, "rgba(196, 36, 62, 0.10)");
  aura.addColorStop(1, "rgba(196, 36, 62, 0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, 40, 0, Math.PI * 2);
  ctx.fill();

  // Sharp Gothic Crown Silhouette in burnished gold
  const grad = ctx.createLinearGradient(-24, -18, 24, 18);
  grad.addColorStop(0, "#FFF0B8");
  grad.addColorStop(0.45, "#E8C060");
  grad.addColorStop(1, "#A87424");

  ctx.beginPath();
  ctx.moveTo(-22, 12);
  ctx.lineTo(-26, -8);
  ctx.lineTo(-12, 2);
  ctx.lineTo(0, -19);
  ctx.lineTo(12, 2);
  ctx.lineTo(26, -8);
  ctx.lineTo(22, 12);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = "#FFF4CE";
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Base crown band
  traceRoundedRect(ctx, -23, 13, 46, 6.5, 2.5);
  ctx.fillStyle = "#C99335";
  ctx.fill();
  ctx.strokeStyle = "#FFE8A3";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Cursed Crimson Gem centered in the crown
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.lineTo(5, 1);
  ctx.lineTo(0, 8);
  ctx.lineTo(-5, 1);
  ctx.closePath();
  ctx.fillStyle = "#E12748";
  ctx.fill();
  ctx.strokeStyle = "#FFB4C2";
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.restore();
}

function formatDurationShort(ms: number): string {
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

  // 1. Deep Obsidian & Blood-Crimson Velvet Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0C090C");
  bg.addColorStop(0.55, "#150B10");
  bg.addColorStop(1, "#09080A");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle crimson radial focal glow behind right throne card / center
  const glow = ctx.createRadialGradient(W * 0.78, H * 0.45, 20, W * 0.78, H * 0.45, 340);
  glow.addColorStop(0, "rgba(182, 24, 52, 0.22)");
  glow.addColorStop(0.6, "rgba(128, 18, 38, 0.08)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Museum hairline frame + burnished gold corner brackets
  const m = 16;
  ctx.strokeStyle = "rgba(232, 194, 104, 0.26)";
  ctx.lineWidth = 1;
  ctx.strokeRect(m + 0.5, m + 0.5, W - m * 2 - 1, H - m * 2 - 1);

  const cornerLen = 16;
  ctx.strokeStyle = "#E8C46E";
  ctx.lineWidth = 2;
  const drawCorner = (x: number, y: number, dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y + dy * cornerLen);
    ctx.lineTo(x, y);
    ctx.lineTo(x + dx * cornerLen, y);
    ctx.stroke();
  };
  drawCorner(m, m, 1, 1);
  drawCorner(W - m, m, -1, 1);
  drawCorner(m, H - m, 1, -1);
  drawCorner(W - m, H - m, -1, -1);

  // Left editorial column layout (x = 40 .. 580), Right showcase card (x = 602 .. 820)
  const leftX = 42;
  const rightCardX = 606;
  const rightCardW = 212;
  const rightCardH = Math.round((rightCardW * CARD_H) / CARD_W); // 297px
  const rightCardY = Math.round((H - rightCardH) / 2) - 4;

  // Header: Crown Emblem + Title + Reign Tag
  drawCursedCrownEmblem(ctx, leftX + 26, 66, 0.92);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `700 11.5px ${FONT_MONO}`;
  ctx.fillStyle = "#E04864";
  ctx.fillText(
    `REIGN #${options.crown.reignNumber}  ·  ${truncateText(ctx, options.guildName.toUpperCase(), 320)}`,
    leftX + 68,
    49
  );

  ctx.font = `700 32px ${FONT_SERIF}`;
  const titleGrad = ctx.createLinearGradient(leftX + 68, 56, leftX + 420, 88);
  titleGrad.addColorStop(0, "#FFF6D6");
  titleGrad.addColorStop(0.55, "#EAC36B");
  titleGrad.addColorStop(1, "#C99235");
  ctx.fillStyle = titleGrad;
  ctx.fillText("THE CURSED CROWN", leftX + 68, 76);

  // Subtle gold hairline under header
  const divGrad = ctx.createLinearGradient(leftX, 106, rightCardX - 28, 106);
  divGrad.addColorStop(0, "rgba(232, 194, 104, 0.65)");
  divGrad.addColorStop(0.75, "rgba(224, 72, 100, 0.35)");
  divGrad.addColorStop(1, "rgba(232, 194, 104, 0)");
  ctx.fillStyle = divGrad;
  ctx.fillRect(leftX, 106, rightCardX - leftX - 28, 1.2);

  const isHeld = Boolean(options.crown.holderId && options.crown.endsAt > now);

  // Holder Card Box
  const holderBoxY = 124;
  const holderBoxW = rightCardX - leftX - 28;
  const holderBoxH = 92;
  traceRoundedRect(ctx, leftX, holderBoxY, holderBoxW, holderBoxH, 12);
  ctx.fillStyle = isHeld ? "rgba(28, 14, 20, 0.78)" : "rgba(20, 18, 22, 0.72)";
  ctx.fill();
  ctx.strokeStyle = isHeld ? "rgba(232, 194, 104, 0.48)" : "rgba(224, 72, 100, 0.38)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (isHeld) {
    const avatar = await loadOptionalAvatar(options.holderAvatarUrl);
    const avX = leftX + 48;
    const avY = holderBoxY + holderBoxH / 2;
    const avR = 30;

    ctx.save();
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.clip();
    if (avatar) {
      ctx.drawImage(avatar, avX - avR, avY - avR, avR * 2, avR * 2);
    } else {
      ctx.fillStyle = "#24131B";
      ctx.fillRect(avX - avR, avY - avR, avR * 2, avR * 2);
      ctx.font = `700 22px ${FONT_SERIF}`;
      ctx.fillStyle = "#F5D684";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText((options.holderDisplayName ?? "K")[0].toUpperCase(), avX, avY + 1);
    }
    ctx.restore();

    // Gold ring around avatar
    ctx.beginPath();
    ctx.arc(avX, avY, avR + 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = "#E8C46E";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Holder Text
    ctx.textAlign = "left";
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = "#D4B162";
    ctx.fillText("CURRENT SOVEREIGN", leftX + 94, holderBoxY + 26);

    ctx.font = `700 24px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#FAF7F0";
    ctx.fillText(
      truncateText(ctx, options.holderDisplayName ?? "Unknown Collector", holderBoxW - 220),
      leftX + 94,
      holderBoxY + 52
    );

    ctx.font = `600 12px ${FONT_MONO}`;
    ctx.fillStyle = "#C6B8BE";
    ctx.fillText(
      `STEALS: ${options.crown.stealsCount}   ·   DEFENSES: ${options.crown.defensesCount}`,
      leftX + 94,
      holderBoxY + 74
    );

    // Remaining Reign Timer pill on right side of holder box
    const remMs = Math.max(0, options.crown.endsAt - now);
    const pillW = 122;
    const pillH = 44;
    const pillX = leftX + holderBoxW - pillW - 14;
    const pillY = holderBoxY + Math.round((holderBoxH - pillH) / 2);
    traceRoundedRect(ctx, pillX, pillY, pillW, pillH, 9);
    ctx.fillStyle = "rgba(180, 26, 54, 0.24)";
    ctx.fill();
    ctx.strokeStyle = "rgba(232, 82, 108, 0.65)";
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = `700 10px ${FONT_MONO}`;
    ctx.fillStyle = "#F4A4B4";
    ctx.fillText("JACKPOT IN", pillX + pillW / 2, pillY + 14);
    ctx.font = `700 15.5px ${FONT_MONO}`;
    ctx.fillStyle = "#FFF2D2";
    ctx.fillText(formatDurationShort(remMs), pillX + pillW / 2, pillY + 31);
  } else {
    ctx.textAlign = "left";
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = "#E05A74";
    ctx.fillText("THRONE STATUS", leftX + 20, holderBoxY + 25);

    ctx.font = `700 25px ${FONT_SERIF}`;
    ctx.fillStyle = "#F8E2A2";
    ctx.fillText("UNCLAIMED THRONE", leftX + 20, holderBoxY + 52);

    ctx.font = `500 12.5px ${FONT_MONO}`;
    ctx.fillStyle = "#C4BAC0";
    ctx.fillText(
      options.lastWinnerDisplayName
        ? `Previous Sovereign: ${truncateText(ctx, options.lastWinnerDisplayName, 260)} · Click Claim to ignite 24h Reign!`
        : "First collector to click [Claim Throne] starts the 24-hour Reign!",
      leftX + 20,
      holderBoxY + 75
    );
  }

  // Active Perks Row (2 sleek cards side by side)
  const perksY = 232;
  const perkGap = 14;
  const perkW = Math.floor((holderBoxW - perkGap) / 2);
  const perkH = 74;

  const drawPerk = (x: number, tag: string, headline: string, sub: string) => {
    traceRoundedRect(ctx, x, perksY, perkW, perkH, 10);
    ctx.fillStyle = "rgba(16, 13, 17, 0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(232, 194, 104, 0.25)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.fillStyle = "#D4B162";
    ctx.fillText(tag, x + 16, perksY + 19);

    ctx.font = `700 20px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#FAF7F0";
    ctx.fillText(headline, x + 16, perksY + 42);

    ctx.font = `500 11.5px ${FONT_MONO}`;
    ctx.fillStyle = "#A99EA4";
    ctx.fillText(sub, x + 16, perksY + 60);
  };

  drawPerk(
    leftX,
    "HOLDER DROP BUFF",
    `${CROWN_FIVE_STAR_LUCK_MULT}× 5★ DROP LUCK`,
    "Double Natural Mint odds on kd"
  );
  drawPerk(
    leftX + perkW + perkGap,
    "HOLDER ECONOMY BUFF",
    `+${CROWN_GOLD_BONUS_PCT}% BONUS GOLD`,
    "Daily · Work · Minigame + 150g Def"
  );

  // 24-Hour Jackpot Prize Footer Bar
  const jackpotY = 324;
  const jackpotH = 74;
  traceRoundedRect(ctx, leftX, jackpotY, holderBoxW, jackpotH, 10);
  const jpBg = ctx.createLinearGradient(leftX, jackpotY, leftX + holderBoxW, jackpotY);
  jpBg.addColorStop(0, "rgba(168, 114, 34, 0.18)");
  jpBg.addColorStop(0.5, "rgba(182, 28, 56, 0.16)");
  jpBg.addColorStop(1, "rgba(20, 14, 18, 0.82)");
  ctx.fillStyle = jpBg;
  ctx.fill();
  ctx.strokeStyle = "rgba(238, 200, 110, 0.42)";
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.font = `700 10.5px ${FONT_MONO}`;
  ctx.fillStyle = "#F2CA70";
  ctx.fillText("24-HOUR SURVIVAL JACKPOT", leftX + 16, jackpotY + 21);

  ctx.font = `700 17.5px ${FONT_DISPLAY}`;
  ctx.fillStyle = "#FFF7E2";
  ctx.fillText(
    `${CROWN_JACKPOT_GOLD.toLocaleString()} GOLD  ·  ${CROWN_JACKPOT_TICKETS} TICKETS  ·  ${CROWN_JACKPOT_GLASS_STARS} GLASS STARS`,
    leftX + 16,
    jackpotY + 45
  );

  ctx.font = `600 11.5px ${FONT_MONO}`;
  ctx.fillStyle = "#E898A8";
  ctx.fillText(`+ PERMANENT TITLE: "${CROWN_CHAMPION_TITLE.toUpperCase()}"`, leftX + 16, jackpotY + 63);

  // Right Side Showcase: Holder's Top Ace Card (or Regal Empty Throne Monolith)
  if (options.holderAceCard) {
    const ace = options.holderAceCard;
    await ensureSignatureFrameLoaded(ace.card.cosmetics.frame);
    const cardCanvas = renderCardToCanvas({
      card: ace.card,
      wishlistCount: ace.wishlistCount,
      isWishlisted: ace.isWishlisted,
      artwork: ace.artwork,
      crop: ace.crop,
      timeSec: 1.1,
    });

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    traceRoundedRect(ctx, rightCardX, rightCardY, rightCardW, rightCardH, 14);
    ctx.clip();
    ctx.drawImage(cardCanvas, rightCardX, rightCardY, rightCardW, rightCardH);
    ctx.restore();

    traceRoundedRect(ctx, rightCardX, rightCardY, rightCardW, rightCardH, 14);
    ctx.strokeStyle = "rgba(238, 200, 110, 0.65)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const aceChar = getCharacterById(ace.card.characterId);
    ctx.textAlign = "center";
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = "#D9B96E";
    ctx.fillText(
      truncateText(ctx, `ACE · ${aceChar.name.toUpperCase()}`, rightCardW),
      rightCardX + rightCardW / 2,
      rightCardY + rightCardH + 18
    );
  } else {
    traceRoundedRect(ctx, rightCardX, rightCardY, rightCardW, rightCardH, 14);
    ctx.fillStyle = "rgba(18, 12, 16, 0.86)";
    ctx.fill();
    ctx.strokeStyle = "rgba(232, 194, 104, 0.32)";
    ctx.lineWidth = 1.25;
    ctx.stroke();

    drawCursedCrownEmblem(ctx, rightCardX + rightCardW / 2, rightCardY + rightCardH / 2 - 22, 1.7);
    ctx.textAlign = "center";
    ctx.font = `700 13px ${FONT_SERIF}`;
    ctx.fillStyle = "#F2CA70";
    ctx.fillText("THRONE AWAITS", rightCardX + rightCardW / 2, rightCardY + rightCardH / 2 + 44);
    ctx.font = `600 10.5px ${FONT_MONO}`;
    ctx.fillStyle = "#A2959B";
    ctx.fillText("CLICK CLAIM BELOW", rightCardX + rightCardW / 2, rightCardY + rightCardH / 2 + 64);
  }

  return canvas.toBuffer("image/png");
}

import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs/promises";
import path from "node:path";

export const WELCOME_CARD_W = 1024;
export const WELCOME_CARD_H = 380;

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const ALLOWED_DISCORD_AVATAR_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const AVATAR_TIMEOUT_MS = 6_000;

const PALETTE = {
  sumiInk: "#0B0B0D",
  inkElevated: "#141419",
  inkSurface: "#1B1B22",
  bonePaper: "#EFECE4",
  boneMuted: "#A9A497",
  boneFaint: "rgba(239, 236, 228, 0.055)",
  boneBorder: "rgba(239, 236, 228, 0.24)",
  crimson: "#D91B24",
  crimsonBright: "#FF3340",
  crimsonDark: "#7D0B12",
  gold: "#F5C84C",
} as const;

const FONT_DISPLAY = '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif';
const FONT_IMPACT = '"Impact", "Bahnschrift", "DejaVu Sans", sans-serif';
const FONT_MONO = '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';
const FONT_JP = '"MS Gothic", "Microsoft YaHei", "DejaVu Sans", sans-serif';

let cachedBrandBg: Image | null | undefined;
let cachedBrandMark: Image | null | undefined;

async function loadLocalPublicImage(relPath: string): Promise<Image | null> {
  try {
    const resolved = path.resolve(PUBLIC_DIR, relPath.replace(/^\/+/, ""));
    if (!resolved.startsWith(PUBLIC_DIR + path.sep)) return null;
    const buf = await fs.readFile(resolved);
    return await loadImage(buf);
  } catch {
    return null;
  }
}

async function getBrandBackdropImage(): Promise<Image | null> {
  if (cachedBrandBg !== undefined) return cachedBrandBg;
  cachedBrandBg = await loadLocalPublicImage("brand/kagera-model.jpg");
  return cachedBrandBg;
}

async function getBrandMarkImage(): Promise<Image | null> {
  if (cachedBrandMark !== undefined) return cachedBrandMark;
  cachedBrandMark = await loadLocalPublicImage("brand/kagera-mark-1024.png");
  return cachedBrandMark;
}

export async function loadDiscordAvatarImage(rawUrl?: string | null): Promise<Image | null> {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_DISCORD_AVATAR_HOSTS.has(host)) return null;

  try {
    const res = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS),
      headers: {
        Accept: "image/png,image/jpeg,image/webp,*/*;q=0.8",
        "User-Agent": "KageraDiscordBot/1.0",
      },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    const mime = ct.split(";")[0]?.trim() ?? "";
    if (!mime.startsWith("image/") || mime === "image/svg+xml") return null;

    const declared = Number(res.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_AVATAR_BYTES) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_AVATAR_BYTES) return null;
    return await loadImage(buf);
  } catch {
    return null;
  }
}

function traceChamferRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number
): void {
  const c = Math.min(cut, w / 3, h / 3);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function drawFourPointStar(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  outerR: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  ctx.quadraticCurveTo(cx, cy, cx + outerR, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy + outerR);
  ctx.quadraticCurveTo(cx, cy, cx - outerR, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy - outerR);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCoverImage(
  ctx: SKRSContext2D,
  img: Image,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  biasY: number = 0.5
): void {
  const iw = img.width || 1;
  const ih = img.height || 1;
  const scale = Math.max(dw / iw, dh / ih);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) * biasY;
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function truncateTextToWidth(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped.trimEnd()}…`;
}

export interface RenderWelcomeCardOptions {
  displayName: string;
  username: string;
  guildName: string;
  memberCount: number;
  avatarUrl?: string | null;
  avatarImage?: Image | null;
  allowRemoteAvatar?: boolean;
}

export async function renderWelcomeCardPng(
  options: RenderWelcomeCardOptions
): Promise<Buffer> {
  const W = WELCOME_CARD_W;
  const H = WELCOME_CARD_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const [brandBg, brandMark, remoteAvatar] = await Promise.all([
    getBrandBackdropImage(),
    getBrandMarkImage(),
    options.avatarImage !== undefined
      ? Promise.resolve(options.avatarImage)
      : options.allowRemoteAvatar === false
        ? Promise.resolve(null)
        : loadDiscordAvatarImage(options.avatarUrl),
  ]);

  // 1. Sumi-Ink Void Base
  ctx.fillStyle = PALETTE.sumiInk;
  ctx.fillRect(0, 0, W, H);

  // 2. Subtle Architectural Coordinate Grid
  ctx.save();
  ctx.strokeStyle = PALETTE.boneFaint;
  ctx.lineWidth = 1;
  for (let x = 44; x < W; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 44; y < H; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Right Diagonal Architectural Slab + Atmospheric KAGERA Art Crop
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(766, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, H);
  ctx.lineTo(638, H);
  ctx.closePath();
  ctx.fillStyle = PALETTE.inkElevated;
  ctx.fill();
  ctx.clip();

  if (brandBg) {
    ctx.save();
    ctx.globalAlpha = 0.24;
    drawCoverImage(ctx, brandBg, 610, -10, 440, H + 20, 0.24);
    ctx.restore();
  }

  // Dark sumi wash gradient so typography remains 100% razor-sharp
  const rightWash = ctx.createLinearGradient(630, 0, W, 0);
  rightWash.addColorStop(0, "rgba(11, 11, 13, 0.92)");
  rightWash.addColorStop(0.45, "rgba(11, 11, 13, 0.62)");
  rightWash.addColorStop(1, "rgba(217, 27, 36, 0.18)");
  ctx.fillStyle = rightWash;
  ctx.fillRect(630, 0, W - 630, H);

  // Subtle halftone dots in far upper-right corner
  ctx.fillStyle = "rgba(239, 236, 228, 0.08)";
  for (let gx = 840; gx < W - 20; gx += 12) {
    for (let gy = 54; gy < 170; gy += 12) {
      const dist = Math.hypot(W - gx, gy - 54);
      const r = Math.max(0.6, 2.2 - dist * 0.01);
      if (r > 0.75) {
        ctx.beginPath();
        ctx.arc(gx, gy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();

  // 4. Kinetic Vermilion-Crimson Sakuga Slash & Ink Streaks
  ctx.save();
  // Primary razor crimson slash cutting diagonally behind right composition
  ctx.beginPath();
  ctx.moveTo(768, 0);
  ctx.lineTo(788, 0);
  ctx.lineTo(660, H);
  ctx.lineTo(634, H);
  ctx.closePath();
  const slashGrad = ctx.createLinearGradient(778, 0, 648, H);
  slashGrad.addColorStop(0, PALETTE.crimsonBright);
  slashGrad.addColorStop(0.5, PALETTE.crimson);
  slashGrad.addColorStop(1, PALETTE.crimsonDark);
  ctx.fillStyle = slashGrad;
  ctx.fill();

  // Secondary whisper speed-line parallel to primary slash
  ctx.beginPath();
  ctx.moveTo(798, 0);
  ctx.lineTo(803, 0);
  ctx.lineTo(676, H);
  ctx.lineTo(672, H);
  ctx.closePath();
  ctx.fillStyle = "rgba(239, 236, 228, 0.34)";
  ctx.fill();

  // Hand-inked crimson sakuga motion darts
  ctx.fillStyle = PALETTE.crimson;
  ctx.beginPath();
  ctx.moveTo(920, 62);
  ctx.lineTo(986, 56);
  ctx.lineTo(936, 70);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(239, 236, 228, 0.25)";
  ctx.beginPath();
  ctx.moveTo(870, 96);
  ctx.lineTo(942, 88);
  ctx.lineTo(884, 102);
  ctx.closePath();
  ctx.fill();

  // Signature 4-point Sakuga spark stars
  drawFourPointStar(ctx, 774, 66, 11, PALETTE.bonePaper);
  drawFourPointStar(ctx, 746, 88, 6, PALETTE.crimsonBright);
  drawFourPointStar(ctx, 944, 148, 9, PALETTE.crimsonBright);
  drawFourPointStar(ctx, 278, 86, 7, PALETTE.crimsonBright);
  ctx.restore();

  // 5. Outer Editorial Chamfer Frame & Registration Brackets
  ctx.save();
  traceChamferRect(ctx, 14, 14, W - 28, H - 28, 16);
  ctx.strokeStyle = PALETTE.boneBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Bold crimson corner accent bars
  ctx.strokeStyle = PALETTE.crimson;
  ctx.lineWidth = 3;
  // Top-left bracket
  ctx.beginPath();
  ctx.moveTo(14, 48);
  ctx.lineTo(14, 30);
  ctx.lineTo(30, 14);
  ctx.lineTo(78, 14);
  ctx.stroke();
  // Bottom-right bracket
  ctx.beginPath();
  ctx.moveTo(W - 14, H - 48);
  ctx.lineTo(W - 14, H - 30);
  ctx.lineTo(W - 30, H - 14);
  ctx.lineTo(W - 78, H - 14);
  ctx.stroke();

  // Top technical status bar
  ctx.fillStyle = PALETTE.crimson;
  ctx.beginPath();
  ctx.arc(42, 34, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = PALETTE.bonePaper;
  ctx.textBaseline = "middle";
  ctx.fillText("KAGERA ARCHIVE  //  ENTRY LOG", 56, 34);

  const rightHeader = `カゲラ  ·  ${options.guildName.toUpperCase().slice(0, 22)}`;
  ctx.textAlign = "right";
  ctx.font = `700 12px ${FONT_JP}`;
  ctx.fillStyle = PALETTE.boneMuted;
  ctx.fillText(rightHeader, W - 36, 34);
  ctx.textAlign = "left";

  // Top bar divider line
  ctx.strokeStyle = "rgba(239, 236, 228, 0.14)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(30, 52);
  ctx.lineTo(W - 30, 52);
  ctx.stroke();
  ctx.restore();

  // 6. Left Focal Chamfered Avatar Portrait
  const avX = 52;
  const avY = 78;
  const avSize = 212;
  const avCut = 20;

  ctx.save();
  // Hard brutalist offset backing shadow plate
  traceChamferRect(ctx, avX + 9, avY + 9, avSize, avSize, avCut);
  ctx.fillStyle = PALETTE.crimson;
  ctx.fill();

  traceChamferRect(ctx, avX + 5, avY + 5, avSize, avSize, avCut);
  ctx.fillStyle = PALETTE.sumiInk;
  ctx.fill();

  // Clipped avatar window
  ctx.save();
  traceChamferRect(ctx, avX, avY, avSize, avSize, avCut);
  ctx.clip();

  ctx.fillStyle = PALETTE.inkSurface;
  ctx.fillRect(avX, avY, avSize, avSize);

  const portraitSource = remoteAvatar ?? brandBg ?? brandMark;
  if (portraitSource) {
    drawCoverImage(ctx, portraitSource, avX, avY, avSize, avSize, remoteAvatar ? 0.5 : 0.2);
  } else {
    // Crisp monogram fallback when offline & no brand image
    ctx.fillStyle = PALETTE.inkElevated;
    ctx.fillRect(avX, avY, avSize, avSize);
    ctx.font = `900 92px ${FONT_DISPLAY}`;
    ctx.fillStyle = PALETTE.bonePaper;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const initial = (options.displayName.trim()[0] || "K").toUpperCase();
    ctx.fillText(initial, avX + avSize / 2, avY + avSize / 2 + 4);
    ctx.textAlign = "left";
  }

  // Subtle bottom vignette inside avatar box for stamp legibility
  const avVig = ctx.createLinearGradient(0, avY + avSize - 56, 0, avY + avSize);
  avVig.addColorStop(0, "rgba(11, 11, 13, 0)");
  avVig.addColorStop(1, "rgba(11, 11, 13, 0.72)");
  ctx.fillStyle = avVig;
  ctx.fillRect(avX, avY + avSize - 56, avSize, 56);
  ctx.restore();

  // Crisp Bone Paper outer frame stroke
  traceChamferRect(ctx, avX, avY, avSize, avSize, avCut);
  ctx.strokeStyle = PALETTE.bonePaper;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Collector Number Crimson Stamp overlapping bottom edge of avatar
  const memberLabel = `COLLECTOR #${String(Math.max(1, options.memberCount)).padStart(4, "0")}`;
  ctx.font = `700 13px ${FONT_MONO}`;
  const stampW = Math.max(156, ctx.measureText(memberLabel).width + 28);
  const stampH = 30;
  const stampX = avX + (avSize - stampW) / 2;
  const stampY = avY + avSize - 16;

  traceChamferRect(ctx, stampX, stampY, stampW, stampH, 6);
  ctx.fillStyle = PALETTE.crimson;
  ctx.fill();
  ctx.strokeStyle = PALETTE.bonePaper;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = PALETTE.bonePaper;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(memberLabel, stampX + stampW / 2, stampY + stampH / 2 + 0.5);
  ctx.textAlign = "left";
  ctx.restore();

  // 7. Right Editorial Hero Typography
  const contentX = 304;
  const maxTextW = W - contentX - 44;

  // Crimson badge pill + server chip
  ctx.save();
  const pillText = "NEW COLLECTOR ARRIVED";
  ctx.font = `700 12px ${FONT_MONO}`;
  const pillW = ctx.measureText(pillText).width + 24;
  traceChamferRect(ctx, contentX, 78, pillW, 26, 5);
  ctx.fillStyle = PALETTE.crimson;
  ctx.fill();
  ctx.fillStyle = PALETTE.bonePaper;
  ctx.textBaseline = "middle";
  ctx.fillText(pillText, contentX + 12, 91.5);

  // Subtle status chip next to pill
  const chipX = contentX + pillW + 12;
  const chipText = "ENTRY VERIFIED";
  const chipW = ctx.measureText(chipText).width + 22;
  traceChamferRect(ctx, chipX, 78, chipW, 26, 5);
  ctx.fillStyle = "rgba(239, 236, 228, 0.08)";
  ctx.fill();
  ctx.strokeStyle = "rgba(239, 236, 228, 0.28)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = PALETTE.bonePaper;
  ctx.fillText(chipText, chipX + 11, 91.5);
  ctx.restore();

  // Small tracked welcome kicker
  ctx.save();
  ctx.font = `700 15px ${FONT_DISPLAY}`;
  ctx.fillStyle = PALETTE.boneMuted;
  ctx.textBaseline = "top";
  ctx.fillText("WELCOME TO KAGERA", contentX, 118);

  // Giant high-impact player display name (auto-fits width cleanly)
  const cleanDisplay = (options.displayName || options.username || "Collector")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
  const upperDisplay = cleanDisplay.toUpperCase();

  let nameFontSize = 62;
  while (nameFontSize > 34) {
    ctx.font = `900 ${nameFontSize}px ${FONT_IMPACT}`;
    if (ctx.measureText(upperDisplay).width <= maxTextW) break;
    nameFontSize -= 3;
  }
  ctx.font = `900 ${nameFontSize}px ${FONT_IMPACT}`;
  const fittedName = truncateTextToWidth(ctx, upperDisplay, maxTextW);

  // Hard brutalist ink drop shadow + crimson offset edge
  const nameY = 140;
  ctx.fillStyle = "rgba(217, 27, 36, 0.55)";
  ctx.fillText(fittedName, contentX + 3, nameY + 3);
  ctx.fillStyle = PALETTE.bonePaper;
  ctx.fillText(fittedName, contentX, nameY);

  // Razor crimson accent underline under display name
  const nameMeasuredW = Math.min(maxTextW, ctx.measureText(fittedName).width);
  const underlineY = nameY + nameFontSize + 6;
  ctx.fillStyle = PALETTE.crimson;
  ctx.fillRect(contentX, underlineY, Math.min(180, nameMeasuredW), 4);
  ctx.fillStyle = "rgba(239, 236, 228, 0.22)";
  ctx.fillRect(contentX + Math.min(180, nameMeasuredW) + 8, underlineY + 1, 96, 2);

  // Handle & collector telemetry line (with subtle sumi backdrop for 100% contrast over diagonal art)
  const handleLine = `@${options.username.replace(/^@/, "")}  ·  MEMBER #${options.memberCount.toLocaleString("en-US")}  ·  FULL-ART CARD ARCHIVE`;
  ctx.font = `600 14px ${FONT_MONO}`;
  const fittedHandle = truncateTextToWidth(ctx, handleLine, maxTextW);
  const handleW = ctx.measureText(fittedHandle).width;
  ctx.fillStyle = "rgba(11, 11, 13, 0.72)";
  ctx.fillRect(contentX - 6, underlineY + 10, handleW + 12, 22);
  ctx.fillStyle = PALETTE.bonePaper;
  ctx.fillText(fittedHandle, contentX, underlineY + 14);
  ctx.restore();

  // 8. Warm Bone Paper Quick-Start Ticket Strip (High-Contrast Editorial Brutalism)
  const stripX = contentX;
  const stripY = 266;
  const stripW = W - contentX - 38;
  const stripH = 58;

  ctx.save();
  // Hard dark offset shadow behind bone paper ticket
  traceChamferRect(ctx, stripX + 4, stripY + 4, stripW, stripH, 10);
  ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
  ctx.fill();

  traceChamferRect(ctx, stripX, stripY, stripW, stripH, 10);
  ctx.fillStyle = PALETTE.bonePaper;
  ctx.fill();

  // Left vertical crimson tab inside ticket
  ctx.save();
  traceChamferRect(ctx, stripX, stripY, stripW, stripH, 10);
  ctx.clip();
  ctx.fillStyle = PALETTE.crimson;
  ctx.fillRect(stripX, stripY, 12, stripH);
  ctx.restore();

  const items = [
    { cmd: "/drop or k!d", sub: "PULL 3 CARDS" },
    { cmd: "/daily", sub: "CLAIM GOLD" },
    { cmd: "/help", sub: "COMMAND INDEX" },
  ];
  const colW = (stripW - 28) / items.length;

  items.forEach((item, idx) => {
    const cx = stripX + 26 + idx * colW;
    if (idx > 0) {
      ctx.strokeStyle = "rgba(11, 11, 13, 0.16)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 12, stripY + 12);
      ctx.lineTo(cx - 12, stripY + stripH - 12);
      ctx.stroke();
    }

    ctx.textBaseline = "top";
    ctx.font = `700 17px ${FONT_MONO}`;
    ctx.fillStyle = PALETTE.sumiInk;
    ctx.fillText(item.cmd, cx, stripY + 11);

    ctx.font = `700 11px ${FONT_DISPLAY}`;
    ctx.fillStyle = PALETTE.crimson;
    ctx.fillText(item.sub, cx, stripY + 34);
  });
  ctx.restore();

  // 9. Bottom Micro-Footer
  ctx.save();
  ctx.font = `600 11px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(239, 236, 228, 0.45)";
  ctx.textBaseline = "middle";
  ctx.fillText("// HEAD TO #kagera-1 TO PULL YOUR FIRST CARDS", 36, H - 29);

  ctx.textAlign = "right";
  ctx.fillText("KAGERA DISCORD SYSTEM  ·  SUMI EDITION", W - 36, H - 29);
  ctx.textAlign = "left";
  ctx.restore();

  return await canvas.encode("png");
}

import fs from "node:fs";
import path from "node:path";
import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import {
  type ChibiEmote,
  type ChibiId,
  type ChibiPlazaMemberRecord,
  getChibiDef,
} from "./chibiPlazaService";

export const CHIBI_PLAZA_W = 600;
export const CHIBI_PLAZA_H = 320;
export const ROAMING_CHIBI_W = 460;
export const ROAMING_CHIBI_H = 248;

const FONT_SANS = '"DejaVu Sans", "Liberation Sans", sans-serif';
const FONT_BOLD = '700 11px "DejaVu Sans", "Liberation Sans", sans-serif';

const assetCache = new Map<string, Image | null>();

async function loadChibiAsset(filename: string): Promise<Image | null> {
  if (assetCache.has(filename)) {
    return assetCache.get(filename) ?? null;
  }
  const fullPath = path.resolve(process.cwd(), "public", "assets", "chibi", filename);
  let loaded: Image | null = null;
  try {
    if (fs.existsSync(fullPath)) {
      loaded = await loadImage(fs.readFileSync(fullPath));
    }
  } catch {
    loaded = null;
  }
  assetCache.set(filename, loaded);
  return loaded;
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

function drawFallbackBackdrop(ctx: SKRSContext2D, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, "#0F172A");
  sky.addColorStop(1, "#1E293B");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const floor = ctx.createLinearGradient(0, h * 0.62, 0, h);
  floor.addColorStop(0, "#5C3A24");
  floor.addColorStop(1, "#3B2314");
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.62, w, h * 0.38);
}

interface SakuraPetal {
  x0: number;
  y0: number;
  speedX: number;
  speedY: number;
  size: number;
  phase: number;
}

const SAKURA_PETALS: readonly SakuraPetal[] = [
  { x0: 0.08, y0: 0.05, speedX: 0.14, speedY: 0.55, size: 4.0, phase: 0.2 },
  { x0: 0.22, y0: 0.18, speedX: 0.12, speedY: 0.48, size: 3.5, phase: 1.4 },
  { x0: 0.36, y0: 0.02, speedX: 0.16, speedY: 0.60, size: 4.2, phase: 2.3 },
  { x0: 0.52, y0: 0.26, speedX: 0.11, speedY: 0.52, size: 3.4, phase: 3.1 },
  { x0: 0.68, y0: 0.10, speedX: 0.15, speedY: 0.58, size: 4.1, phase: 4.2 },
  { x0: 0.84, y0: 0.22, speedX: 0.13, speedY: 0.50, size: 3.7, phase: 5.0 },
  { x0: 0.15, y0: 0.45, speedX: 0.12, speedY: 0.46, size: 3.2, phase: 0.9 },
  { x0: 0.44, y0: 0.52, speedX: 0.14, speedY: 0.50, size: 3.6, phase: 2.8 },
  { x0: 0.77, y0: 0.41, speedX: 0.13, speedY: 0.49, size: 3.5, phase: 3.9 },
  { x0: 0.92, y0: 0.08, speedX: 0.15, speedY: 0.54, size: 3.8, phase: 5.6 },
];

function drawAmbientCourtyardAtmosphere(
  ctx: SKRSContext2D,
  w: number,
  h: number,
  loopProgress: number
): void {
  const angle = loopProgress * Math.PI * 2;
  // Subtle warm flicker on both hanging crimson paper lanterns
  const glowPulse = 0.20 + 0.07 * Math.sin(angle);
  const lanterns: Array<[number, number, number]> = [
    [w * 0.125, h * 0.345, w * 0.14],
    [w * 0.875, h * 0.345, w * 0.14],
  ];
  for (const [lx, ly, lr] of lanterns) {
    const grad = ctx.createRadialGradient(lx, ly, 4, lx, ly, lr);
    grad.addColorStop(0, `rgba(255, 165, 102, ${glowPulse.toFixed(3)})`);
    grad.addColorStop(0.5, `rgba(232, 78, 56, ${(glowPulse * 0.42).toFixed(3)})`);
    grad.addColorStop(1, "rgba(232, 78, 56, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Twinkling stars in upper twilight sky
  const starPts: Array<[number, number, number]> = [
    [0.34, 0.11, 0.0],
    [0.43, 0.18, 1.3],
    [0.49, 0.09, 2.4],
    [0.54, 0.24, 3.6],
    [0.64, 0.13, 4.5],
    [0.39, 0.27, 5.2],
  ];
  for (const [sx, sy, ph] of starPts) {
    const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(angle + ph));
    ctx.fillStyle = `rgba(255, 246, 224, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sx * w, sy * h, 1.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gently drifting sakura petals (seamless periodic wrap)
  for (const p of SAKURA_PETALS) {
    const px = ((p.x0 + loopProgress * p.speedX + 0.018 * Math.sin(angle + p.phase)) % 1.0) * w;
    const py = ((p.y0 + loopProgress * p.speedY) % 0.88) * h;
    const rot = angle * 1.0 + p.phase;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.fillStyle = "rgba(255, 198, 214, 0.78)";
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawHeartShape(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  fill: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.35);
  ctx.bezierCurveTo(-size, -size * 0.35, -size * 0.55, -size, 0, -size * 0.35);
  ctx.bezierCurveTo(size * 0.55, -size, size, -size * 0.35, 0, size * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSparkleStar(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : r * 0.32;
    const a = (i * Math.PI) / 4;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawEmoteOverlay(
  ctx: SKRSContext2D,
  emote: ChibiEmote,
  headX: number,
  headTopY: number,
  loopProgress: number,
  phaseOffset: number
): void {
  const t = (loopProgress + phaseOffset) % 1;
  const wave = Math.sin(t * Math.PI * 2);

  if (emote === "heart") {
    for (let i = 0; i < 3; i++) {
      const p = (t + i * 0.33) % 1;
      const hx = headX + (i - 1) * 14 + Math.sin(p * Math.PI * 2 + i) * 4;
      const hy = headTopY - 4 - p * 26;
      const alpha = Math.sin(p * Math.PI);
      drawHeartShape(
        ctx,
        hx,
        hy,
        6.5 - i * 0.6,
        `rgba(255, 94, 138, ${Math.max(0.1, alpha).toFixed(2)})`
      );
    }
    return;
  }

  if (emote === "sleep") {
    ctx.save();
    ctx.font = `700 11px ${FONT_SANS}`;
    ctx.textAlign = "center";
    const letters = ["Z", "z", "z"];
    for (let i = 0; i < 3; i++) {
      const p = (t + i * 0.32) % 1;
      const zx = headX + 10 + p * 18;
      const zy = headTopY - 2 - p * 24;
      const alpha = Math.sin(p * Math.PI);
      ctx.fillStyle = `rgba(182, 224, 255, ${Math.max(0.15, alpha).toFixed(2)})`;
      ctx.fillText(letters[i], zx, zy);
    }
    ctx.restore();
    return;
  }

  if (emote === "snack") {
    // Cute dango skewer / warm steamed-bun snack floating beside head with steam wisps
    const sx = headX + 24;
    const sy = headTopY + 12 + wave * 3;
    ctx.save();
    ctx.strokeStyle = "#5C3A21";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx - 6, sy + 9);
    ctx.lineTo(sx + 7, sy - 9);
    ctx.stroke();

    const balls: Array<[number, number, string]> = [
      [sx - 2, sy + 4, "#9BE58B"],
      [sx + 1, sy, "#FFF6E5"],
      [sx + 4, sy - 4, "#FF9EBC"],
    ];
    for (const [bx, by, col] of balls) {
      ctx.fillStyle = col;
      ctx.strokeStyle = "#2E1C16";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (emote === "music") {
    ctx.save();
    ctx.font = `700 13px ${FONT_SANS}`;
    ctx.textAlign = "center";
    const notes = ["♪", "♫"];
    for (let i = 0; i < 2; i++) {
      const p = (t + i * 0.48) % 1;
      const nx = headX + (i === 0 ? -16 : 16) + Math.sin(p * Math.PI * 2) * 3;
      const ny = headTopY - 4 - p * 22;
      const alpha = Math.sin(p * Math.PI);
      ctx.fillStyle = i === 0
        ? `rgba(255, 214, 102, ${Math.max(0.15, alpha).toFixed(2)})`
        : `rgba(255, 134, 182, ${Math.max(0.15, alpha).toFixed(2)})`;
      ctx.fillText(notes[i], nx, ny);
    }
    ctx.restore();
    return;
  }

  if (emote === "wave") {
    drawSparkleStar(ctx, headX - 24, headTopY + 4 + wave * 3, 5.5, "#FFE380");
    drawSparkleStar(ctx, headX + 24, headTopY + 10 - wave * 3, 4.2, "#FFB4D0");
  }
}

function drawSpeechBubble(
  ctx: SKRSContext2D,
  text: string,
  anchorX: number,
  anchorY: number,
  canvasW: number
): void {
  const clean = text.trim().slice(0, 32);
  if (!clean) return;
  ctx.save();
  ctx.font = `600 10.5px ${FONT_SANS}`;
  const textW = ctx.measureText(clean).width;
  const padX = 9;
  const bw = Math.min(188, Math.max(44, Math.ceil(textW + padX * 2)));
  const bh = 22;
  const bx = Math.max(8, Math.min(canvasW - bw - 8, Math.round(anchorX - bw / 2)));
  const by = Math.max(8, Math.round(anchorY - bh - 7));

  // Crisp manga speech bubble (warm ivory parchment + dark ink outline)
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  drawRoundedRect(ctx, bx, by, bw, bh, 9);
  ctx.fillStyle = "rgba(255, 250, 241, 0.96)";
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#2A1F24";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Pointer tail
  const tailX = Math.max(bx + 12, Math.min(bx + bw - 12, Math.round(anchorX)));
  ctx.beginPath();
  ctx.moveTo(tailX - 5, by + bh - 1);
  ctx.lineTo(tailX, by + bh + 6);
  ctx.lineTo(tailX + 5, by + bh - 1);
  ctx.closePath();
  ctx.fillStyle = "rgba(255, 250, 241, 0.96)";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(tailX - 5, by + bh);
  ctx.lineTo(tailX, by + bh + 6);
  ctx.lineTo(tailX + 5, by + bh);
  ctx.strokeStyle = "#2A1F24";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = "#1D161A";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(clean, bx + bw / 2, by + bh / 2 + 0.5, bw - padX * 1.4);
  ctx.restore();
}

function drawNamePill(
  ctx: SKRSContext2D,
  label: string,
  accentHex: string,
  cx: number,
  y: number,
  canvasW: number
): void {
  const clean = label.trim().slice(0, 14) || "Collector";
  ctx.save();
  ctx.font = FONT_BOLD;
  const tw = ctx.measureText(clean).width;
  const bw = Math.min(114, Math.ceil(tw + 20));
  const bh = 17;
  const bx = Math.max(6, Math.min(canvasW - bw - 6, Math.round(cx - bw / 2)));
  const by = Math.round(y);

  drawRoundedRect(ctx, bx, by, bw, bh, 8.5);
  ctx.fillStyle = "rgba(15, 16, 24, 0.82)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 240, 220, 0.24)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Character accent dot
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(bx + 8, by + bh / 2, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#F7F2E9";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(clean, bx + 14, by + bh / 2 + 0.5, bw - 18);
  ctx.restore();
}

interface StageActor {
  displayName: string;
  chibiId: ChibiId;
  emote: ChibiEmote;
  speech: string | null;
  posX: number;
  posY: number;
  facing: 1 | -1;
  phase: number;
  walkRadiusPx: number;
  spriteSize: number;
  showSpeech: boolean;
}

function drawAnimatedChibiActor(
  ctx: SKRSContext2D,
  actor: StageActor,
  sprite: Image | null,
  w: number,
  h: number,
  loopProgress: number
): void {
  const def = getChibiDef(actor.chibiId);
  const t = (loopProgress + actor.phase) % 1;
  const angle = t * Math.PI * 2;
  const isSleeping = actor.emote === "sleep";

  // Smooth horizontal stroll motion + dynamic facing direction
  const strollOffset = isSleeping ? 0 : Math.sin(angle) * actor.walkRadiusPx;
  const velX = isSleeping ? 0 : Math.cos(angle) * actor.walkRadiusPx;
  const liveFacing: 1 | -1 = Math.abs(velX) > 0.8 ? (velX >= 0 ? 1 : -1) : actor.facing;

  // Bouncy 4-step walk hop cycle & subtle squash-and-stretch
  const stepCycle = Math.abs(Math.sin(angle * 2));
  const hopY = isSleeping ? Math.sin(angle) * 1.4 : stepCycle * 5.8;
  const tiltRad = isSleeping ? 0.05 * Math.sin(angle) : Math.sin(angle * 2) * 0.055;
  const scaleX = isSleeping ? 1 + 0.02 * Math.sin(angle) : 1 + (1 - stepCycle) * 0.028;
  const scaleY = isSleeping ? 1 - 0.02 * Math.sin(angle) : 1 - (1 - stepCycle) * 0.024;

  const footX = Math.max(46, Math.min(w - 46, actor.posX * w + strollOffset));
  const footY = actor.posY * h;

  // Ground contact shadow (tightens subtly on peak of hop)
  ctx.save();
  const shadowScale = 1 - hopY * 0.028;
  ctx.fillStyle = "rgba(18, 10, 8, 0.42)";
  ctx.beginPath();
  ctx.ellipse(
    footX,
    footY + 1,
    actor.spriteSize * 0.25 * shadowScale,
    actor.spriteSize * 0.072 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  // Draw chibi sprite anchored right at their feet!
  ctx.save();
  ctx.translate(footX, footY - hopY);
  ctx.rotate(tiltRad);
  ctx.scale(liveFacing * scaleX, scaleY);
  const s = actor.spriteSize;
  if (sprite) {
    ctx.drawImage(sprite, -s / 2, -s + 3, s, s);
  } else {
    ctx.fillStyle = def.accentHex;
    ctx.beginPath();
    ctx.arc(0, -s * 0.45, s * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const headTopY = footY - hopY - actor.spriteSize * 0.92;
  drawEmoteOverlay(ctx, actor.emote, footX, headTopY, loopProgress, actor.phase);

  if (actor.showSpeech && actor.speech) {
    drawSpeechBubble(ctx, actor.speech, footX, headTopY - 2, w);
  }

  drawNamePill(ctx, actor.displayName, def.accentHex, footX, footY + 6, w);
}

function encodeGifFrames(
  width: number,
  height: number,
  frameCount: number,
  delayMs: number,
  renderFrame: (ctx: SKRSContext2D, frameIndex: number, loopProgress: number) => void
): Buffer {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const gif = GIFEncoder();
  let sharedPalette: ReturnType<typeof quantize> | null = null;

  for (let i = 0; i < frameCount; i++) {
    const progress = i / frameCount;
    ctx.clearRect(0, 0, width, height);
    renderFrame(ctx, i, progress);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    if (!sharedPalette) {
      sharedPalette = quantize(rgba, 192);
    }
    const index = applyPalette(rgba, sharedPalette);
    gif.writeFrame(index, width, height, {
      palette: i === 0 ? sharedPalette : undefined,
      delay: delayMs,
      repeat: i === 0 ? 0 : undefined,
    });
  }

  gif.finish();
  return Buffer.from(gif.bytes());
}

/**
 * Renders the live 600×320 animated KAGERA `#chibi-plaza` lounge stage GIF.
 * Shows up to 8 real Discord players strolling, emoting, and chatting on the moonlit Japanese veranda.
 */
export async function renderChibiPlazaGif(options: {
  guildName: string;
  members: readonly ChibiPlazaMemberRecord[];
}): Promise<Buffer> {
  const backdrop = await loadChibiAsset("plaza-backdrop.png");
  const actors: StageActor[] = [];

  if (options.members.length === 0) {
    // Honest welcome mascot when zero residents are currently on stage
    actors.push({
      displayName: "Plaza Guide",
      chibiId: "gojo",
      emote: "wave",
      speech: "Click Join to stroll!",
      posX: 0.5,
      posY: 0.82,
      facing: 1,
      phase: 0,
      walkRadiusPx: 22,
      spriteSize: 108,
      showSpeech: true,
    });
  } else {
    // Only show speech bubbles for the 2 most recently active speakers to avoid visual clutter
    const speakerIds = new Set(
      options.members
        .filter((m) => Boolean(m.speech && m.speech.trim().length > 0))
        .slice(0, 2)
        .map((m) => m.userId)
    );

    const depthSorted = [...options.members].sort((a, b) => a.posY - b.posY);
    for (let i = 0; i < depthSorted.length; i++) {
      const m = depthSorted[i];
      // Subtle perspective scaling: chibis closer to bottom edge are slightly larger
      const depthNorm = Math.max(0, Math.min(1, (m.posY - 0.73) / 0.16));
      const spriteSize = Math.round(94 + depthNorm * 18);
      actors.push({
        displayName: m.displayName,
        chibiId: m.chibiId,
        emote: m.emote,
        speech: m.speech,
        posX: Math.max(0.15, Math.min(0.85, m.posX)),
        posY: Math.max(0.73, Math.min(0.89, m.posY)),
        facing: m.facing,
        phase: (i * 0.23) % 1,
        walkRadiusPx: 14 + (i % 3) * 4,
        spriteSize,
        showSpeech: speakerIds.has(m.userId),
      });
    }
  }

  const spriteMap = new Map<ChibiId, Image | null>();
  await Promise.all(
    Array.from(new Set(actors.map((a) => a.chibiId))).map(async (cid) => {
      spriteMap.set(cid, await loadChibiAsset(getChibiDef(cid).spriteFilename));
    })
  );

  const badgeText = `${options.guildName.slice(0, 18).toUpperCase()} · CHIBI PLAZA`;
  const countText =
    options.members.length === 0
      ? "OPEN LOUNGE"
      : `${options.members.length} STROLLING`;

  return encodeGifFrames(CHIBI_PLAZA_W, CHIBI_PLAZA_H, 12, 125, (ctx, _idx, progress) => {
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0, CHIBI_PLAZA_W, CHIBI_PLAZA_H);
    } else {
      drawFallbackBackdrop(ctx, CHIBI_PLAZA_W, CHIBI_PLAZA_H);
    }

    drawAmbientCourtyardAtmosphere(ctx, CHIBI_PLAZA_W, CHIBI_PLAZA_H, progress);

    for (const actor of actors) {
      drawAnimatedChibiActor(
        ctx,
        actor,
        spriteMap.get(actor.chibiId) ?? null,
        CHIBI_PLAZA_W,
        CHIBI_PLAZA_H,
        progress
      );
    }

    // Subtle top-left live header tag
    ctx.save();
    ctx.font = `700 10px ${FONT_SANS}`;
    const fullHeader = `${badgeText}  ·  ${countText}`;
    const pillW = Math.min(310, Math.ceil(ctx.measureText(fullHeader).width + 24));
    drawRoundedRect(ctx, 10, 10, pillW, 21, 10.5);
    ctx.fillStyle = "rgba(12, 14, 22, 0.76)";
    ctx.fill();
    ctx.strokeStyle = "rgba(240, 212, 168, 0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Live breathing status dot
    const dotAlpha = 0.55 + 0.45 * Math.sin(progress * Math.PI * 2);
    ctx.fillStyle = `rgba(92, 232, 162, ${dotAlpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(20, 20.5, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#F5EAD8";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(fullHeader, 28, 21, pillW - 34);
    ctx.restore();
  });
}

/**
 * Renders a compact 460×248 animated GIF for a single Roaming Chibi wandering into a server channel.
 */
export async function renderRoamingChibiGif(options: {
  chibiId: ChibiId;
  quote: string;
  mood?: string;
}): Promise<Buffer> {
  const def = getChibiDef(options.chibiId);
  const [backdrop, sprite] = await Promise.all([
    loadChibiAsset("plaza-backdrop.png"),
    loadChibiAsset(def.spriteFilename),
  ]);

  const emote: ChibiEmote =
    options.mood === "hungry"
      ? "snack"
      : options.mood === "cheerful"
        ? "heart"
        : options.mood === "mischievous"
          ? "music"
          : "wave";

  const actor: StageActor = {
    displayName: def.shortName,
    chibiId: def.id,
    emote,
    speech: options.quote,
    posX: 0.5,
    posY: 0.83,
    facing: 1,
    phase: 0,
    walkRadiusPx: 34,
    spriteSize: 112,
    showSpeech: true,
  };

  return encodeGifFrames(ROAMING_CHIBI_W, ROAMING_CHIBI_H, 12, 115, (ctx, _idx, progress) => {
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0, ROAMING_CHIBI_W, ROAMING_CHIBI_H);
    } else {
      drawFallbackBackdrop(ctx, ROAMING_CHIBI_W, ROAMING_CHIBI_H);
    }

    drawAmbientCourtyardAtmosphere(ctx, ROAMING_CHIBI_W, ROAMING_CHIBI_H, progress);
    drawAnimatedChibiActor(ctx, actor, sprite, ROAMING_CHIBI_W, ROAMING_CHIBI_H, progress);

    // Compact top-left roaming tag
    ctx.save();
    const label = `ROAMING  ·  ${def.name.toUpperCase()}`;
    ctx.font = `700 10px ${FONT_SANS}`;
    const pillW = Math.min(260, Math.ceil(ctx.measureText(label).width + 24));
    drawRoundedRect(ctx, 10, 10, pillW, 20, 10);
    ctx.fillStyle = "rgba(12, 14, 22, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(240, 212, 168, 0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = def.accentHex;
    ctx.beginPath();
    ctx.arc(20, 20, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#F5EAD8";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 28, 20.5, pillW - 34);
    ctx.restore();
  });
}

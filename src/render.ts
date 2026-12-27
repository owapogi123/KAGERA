import { type Canvas, type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { runPacedRender, yieldEventLoop } from "./server/renderCpuGuard";
import { type CharacterDef, getCharacterById, getCharacterMonogram } from "./web/data/characters";
import {
  type AuraId,
  type FrameId,
  type MorphPalette,
  getFrameById,
  getMorphById,
} from "./web/data/cosmetics";
import {
  type ArtCropConfig,
  CARD_H,
  CARD_W,
  DEFAULT_ART_CROP,
  computeFullArtFitRect,
} from "./web/engine/cardLayout";
import { isOgCode } from "./web/engine/codes";
import {
  type GlowCanvasContextLike,
  composeCardWithOpticalGlow,
  getCardGlowById,
} from "./web/engine/cardGlows";
import {
  type FrameTransitionMode,
  computeFrameTransitionEnvelope,
} from "./web/engine/frameEffects";
import {
  type SharedCanvas2DContext,
  drawFrameTransitionOverlay,
} from "./web/engine/frameTransitionDraw";
import {
  type MorphCanvas2DLike,
  drawSculptedMorphChassis,
  getMorphApertureLayout,
  harmonizePureWhiteFramePixels,
  hexToRgba,
} from "./web/engine/morphRenderer";
import { type OwnedCard, getPrintTier } from "./web/engine/gacha";
import {
  type ArtFinishId,
  DEFAULT_ART_FINISH,
  applySubtleChromaticAberrationRgba,
} from "./web/engine/painterlyPost";
import type { LoadedNodeArtwork } from "./server/serverArtResolver";

export { CARD_H, CARD_W };
export const FRAME_GIF_W = 300;
export const FRAME_GIF_H = 420;

const CARD_RADIUS = 22;
const FONT_DISPLAY = '"DejaVu Sans", "Liberation Sans", sans-serif';
const FONT_SANS = '"DejaVu Sans", "Liberation Sans", sans-serif';
const FONT_MONO = '"DejaVu Sans Mono", "Liberation Mono", monospace';

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const signatureFrameImageCache = new Map<FrameId, Image | null>();
const MAX_SIGNATURE_FRAME_CACHE = 16;
const morphedFrameCanvasCache = new Map<string, Canvas>();
const MAX_MORPHED_FRAME_CACHE = 24;

export async function ensureSignatureFrameLoaded(frameId: FrameId): Promise<Image | null> {
  if (signatureFrameImageCache.has(frameId)) {
    const hit = signatureFrameImageCache.get(frameId) ?? null;
    // Refresh LRU order on cache hit
    signatureFrameImageCache.delete(frameId);
    signatureFrameImageCache.set(frameId, hit);
    return hit;
  }
  const meta = getFrameById(frameId);
  if (!meta.overlayUrl) {
    return null;
  }
  try {
    const rel = meta.overlayUrl.replace(/^\/+/, "");
    const abs = path.resolve(PUBLIC_DIR, rel);
    if (!abs.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(abs)) {
      return null;
    }
    const img = await loadImage(fs.readFileSync(abs));
    if (signatureFrameImageCache.size >= MAX_SIGNATURE_FRAME_CACHE) {
      const oldest = signatureFrameImageCache.keys().next().value;
      if (oldest) signatureFrameImageCache.delete(oldest);
    }
    signatureFrameImageCache.set(frameId, img);
    return img;
  } catch {
    return null;
  }
}

export interface RenderNodeCardOptions {
  card: OwnedCard;
  wishlistCount: number;
  isWishlisted: boolean;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
  timeSec?: number;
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
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawVectorStar(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  filled: boolean,
  fillStyle: string,
  highlightStyle: string
): void {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  if (filled) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
    ctx.strokeStyle = highlightStyle;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else {
    ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  ctx.restore();
}

function drawVectorHeart(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size / 16, size / 16);
  ctx.beginPath();
  ctx.moveTo(0, 6);
  ctx.bezierCurveTo(-8, 1, -9, -6, -4, -6);
  ctx.bezierCurveTo(-1.5, -6, 0, -4, 0, -2.5);
  ctx.bezierCurveTo(0, -4, 1.5, -6, 4, -6);
  ctx.bezierCurveTo(9, -6, 8, 1, 0, 6);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawFourPointSparkle(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx, cy, cx + r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy + r);
  ctx.quadraticCurveTo(cx, cy, cx - r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawDiamond(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCharacterSceneBackdrop(ctx: SKRSContext2D, char: CharacterDef): void {
  const [cTop, cMid, cAccent] = char.bgColors;

  const sky = ctx.createLinearGradient(0, 0, 0, CARD_H);
  sky.addColorStop(0, cTop);
  sky.addColorStop(0.62, cMid);
  sky.addColorStop(1, "#0B0D14");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  ctx.save();
  switch (char.bgScene) {
    case "void_sky":
    case "starry_meadow":
    case "indigo_mist": {
      const halo = ctx.createRadialGradient(300, 270, 24, 300, 270, 260);
      halo.addColorStop(0, `${cAccent}38`);
      halo.addColorStop(0.55, `${cAccent}12`);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, CARD_W, CARD_H);

      const stars = [
        [96, 118, 2.2],
        [174, 86, 1.8],
        [438, 126, 2.4],
        [512, 188, 1.8],
        [136, 286, 1.6],
        [472, 312, 2.0],
        [228, 162, 1.5],
        [386, 82, 1.8],
      ];
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      for (const [sx, sy, sr] of stars) {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "crimson_domain":
    case "blood_moon":
    case "eclipse_cliff": {
      ctx.fillStyle = char.bgScene === "eclipse_cliff" ? "#16080E" : `${cAccent}2E`;
      ctx.beginPath();
      ctx.arc(300, 246, 134, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `${cAccent}88`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(300, 246, 136, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "rgba(12, 6, 12, 0.55)";
      ctx.fillRect(28, 460, 56, 380);
      ctx.fillRect(516, 430, 56, 410);
      break;
    }
    case "storm_grid":
    case "shadow_dungeon": {
      const aura = ctx.createRadialGradient(300, 290, 20, 300, 290, 280);
      aura.addColorStop(0, `${cAccent}32`);
      aura.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, CARD_W, CARD_H);

      ctx.strokeStyle = `${cAccent}28`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(300, 320, 224, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(76, 320);
      ctx.lineTo(76, 840);
      ctx.moveTo(524, 320);
      ctx.lineTo(524, 840);
      ctx.stroke();
      break;
    }
    case "moon_shrine":
    case "cherry_dusk": {
      ctx.fillStyle = "rgba(14, 11, 22, 0.42)";
      ctx.fillRect(70, 390, 460, 18);
      ctx.fillRect(108, 430, 384, 13);
      ctx.fillRect(146, 408, 22, 432);
      ctx.fillRect(432, 408, 22, 432);

      const moon = ctx.createRadialGradient(300, 210, 10, 300, 210, 145);
      moon.addColorStop(0, `${cAccent}42`);
      moon.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = moon;
      ctx.fillRect(0, 0, CARD_W, CARD_H);
      break;
    }
    case "sunset_city":
    case "wall_dusk": {
      const horiz = ctx.createLinearGradient(0, 220, 0, 560);
      horiz.addColorStop(0, "rgba(0,0,0,0)");
      horiz.addColorStop(0.6, `${cAccent}2C`);
      horiz.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = horiz;
      ctx.fillRect(0, 220, CARD_W, 340);

      ctx.fillStyle = "rgba(15, 13, 22, 0.56)";
      const buildings = [
        [0, 480, 92],
        [88, 420, 74],
        [158, 510, 62],
        [390, 496, 66],
        [452, 432, 76],
        [524, 488, 76],
      ];
      for (const [bx, by, bw] of buildings) {
        ctx.fillRect(bx, by, bw, CARD_H - by);
      }
      break;
    }
  }
  ctx.restore();
}

function drawMinimalistUnassignedCardBack(
  ctx: SKRSContext2D,
  char: CharacterDef,
  morph: MorphPalette
): void {
  ctx.save();

  const baseGrad = ctx.createLinearGradient(0, 0, 0, CARD_H);
  baseGrad.addColorStop(0, "#15161E");
  baseGrad.addColorStop(0.5, "#111219");
  baseGrad.addColorStop(1, "#0B0C11");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const auraWash = ctx.createRadialGradient(
    CARD_W / 2,
    CARD_H * 0.42,
    18,
    CARD_W / 2,
    CARD_H * 0.42,
    310
  );
  auraWash.addColorStop(0, `${char.bgColors[2]}24`);
  auraWash.addColorStop(0.55, `${char.bgColors[1]}14`);
  auraWash.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = auraWash;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const plateW = 300;
  const plateH = 420;
  const plateX = Math.round((CARD_W - plateW) / 2);
  const plateY = 148;

  ctx.strokeStyle = `${morph.mid}2E`;
  ctx.lineWidth = 1;
  traceRoundedRect(ctx, plateX, plateY, plateW, plateH, 150);
  ctx.stroke();

  ctx.strokeStyle = `${char.bgColors[2]}26`;
  traceRoundedRect(ctx, plateX + 16, plateY + 16, plateW - 32, plateH - 32, 134);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.beginPath();
  ctx.moveTo(CARD_W / 2, plateY - 36);
  ctx.lineTo(CARD_W / 2, plateY + 28);
  ctx.moveTo(CARD_W / 2, plateY + plateH - 28);
  ctx.lineTo(CARD_W / 2, plateY + plateH + 36);
  ctx.stroke();

  drawDiamond(ctx, CARD_W / 2, plateY, 5, `${morph.highlight}88`);
  drawDiamond(ctx, CARD_W / 2, plateY + plateH, 5, `${morph.highlight}88`);

  ctx.fillStyle = "rgba(255, 255, 255, 0.032)";
  ctx.beginPath();
  ctx.arc(CARD_W / 2, 314, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(CARD_W / 2, 472, 118, 86, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  const monogram = getCharacterMonogram(char.name);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 112px ${FONT_DISPLAY}`;
  ctx.fillStyle = "rgba(245, 247, 252, 0.88)";
  ctx.fillText(monogram, CARD_W / 2, 344);

  ctx.font = `600 12px ${FONT_MONO}`;
  ctx.fillStyle = `${morph.highlight}A6`;
  ctx.fillText("KAGERA · ARCHIVE EDITION", CARD_W / 2, 232);

  ctx.fillStyle = `${char.bgColors[2]}70`;
  ctx.fillRect(CARD_W / 2 - 36, 422, 72, 1.5);

  ctx.font = `500 13px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(188, 196, 214, 0.68)";
  ctx.fillText("ARTWORK UNASSIGNED", CARD_W / 2, 454);

  ctx.font = `400 12px ${FONT_SANS}`;
  ctx.fillStyle = "rgba(154, 163, 181, 0.56)";
  ctx.fillText("Assign 2D art in the Art Roster tab", CARD_W / 2, 480);

  ctx.restore();
}

let cachedPaperTile: Canvas | null = null;

function getNodeSketchbookPaperTile(): Canvas {
  if (cachedPaperTile) return cachedPaperTile;
  const size = 256;
  const c = createCanvas(size, size);
  const gctx = c.getContext("2d");
  const img = gctx.createImageData(size, size);

  let seed = 9021077;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < size; y++) {
    const rowWave = Math.sin((y / size) * Math.PI * 16) * 4;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const fineNoise = (rand() - 0.5) * 44;
      const colWave = Math.cos((x / size) * Math.PI * 14) * 3.5;
      const speck = rand() > 0.985 ? (rand() > 0.5 ? 26 : -26) : 0;
      const lum = Math.max(0, Math.min(255, Math.round(128 + fineNoise + rowWave + colWave + speck)));
      img.data[idx] = Math.min(255, lum + 3);
      img.data[idx + 1] = lum;
      img.data[idx + 2] = Math.max(0, lum - 4);
      img.data[idx + 3] = 255;
    }
  }
  gctx.putImageData(img, 0, 0);
  cachedPaperTile = c;
  return c;
}

function applyNodePainterlyArtworkPass(artCanvas: Canvas, finish: ArtFinishId): void {
  if (finish === "raw_original") return;
  const ctx = artCanvas.getContext("2d");
  const w = artCanvas.width;
  const h = artCanvas.height;
  const isWarmInk = finish === "warm_ink";

  // 1. Subtle 1.5px / 1.8px RGB chromatic aberration matching web painterlyPost.ts
  try {
    const srcData = ctx.getImageData(0, 0, w, h);
    const shifted = applySubtleChromaticAberrationRgba(
      srcData.data,
      w,
      h,
      isWarmInk ? 1.8 : 1.5,
      isWarmInk ? 0.62 : 0.48
    );
    const outImg = ctx.createImageData(w, h);
    outImg.data.set(shifted);
    ctx.putImageData(outImg, 0, 0);
  } catch {
    // Graceful skip if pixel buffer fails
  }

  // 2. Highlight halation bloom
  try {
    const halation = createCanvas(Math.round(w / 2), Math.round(h / 2));
    const hctx = halation.getContext("2d");
    hctx.imageSmoothingEnabled = true;
    hctx.filter = "brightness(1.06) contrast(1.42) blur(7px)";
    hctx.drawImage(artCanvas, 0, 0, halation.width, halation.height);
    hctx.filter = "none";
    hctx.globalCompositeOperation = "source-atop";
    hctx.fillStyle = isWarmInk ? "rgba(255, 198, 168, 0.28)" : "rgba(255, 214, 196, 0.20)";
    hctx.fillRect(0, 0, halation.width, halation.height);

    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = isWarmInk ? 0.28 : 0.2;
    ctx.drawImage(halation, 0, 0, w, h);
    ctx.restore();
  } catch {
    // Graceful skip
  }

  // 3. Editorial Color Grading (lifted matte shadows + warm soft-light grade)
  ctx.save();
  ctx.globalCompositeOperation = "lighten";
  ctx.fillStyle = isWarmInk ? "rgba(32, 22, 28, 0.92)" : "rgba(22, 18, 26, 0.85)";
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = "soft-light";
  const warmGrade = ctx.createLinearGradient(0, 0, w, h);
  if (isWarmInk) {
    warmGrade.addColorStop(0, "rgba(255, 206, 174, 0.24)");
    warmGrade.addColorStop(0.55, "rgba(240, 180, 166, 0.14)");
    warmGrade.addColorStop(1, "rgba(58, 36, 48, 0.26)");
  } else {
    warmGrade.addColorStop(0, "rgba(255, 222, 202, 0.14)");
    warmGrade.addColorStop(0.55, "rgba(244, 214, 210, 0.08)");
    warmGrade.addColorStop(1, "rgba(42, 34, 48, 0.18)");
  }
  ctx.fillStyle = warmGrade;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function applyNodeMattePaperGrainOverlay(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  finish: ArtFinishId,
  stars: number
): void {
  if (finish === "raw_original") return;
  const tile = getNodeSketchbookPaperTile();
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return;

  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  const baseAlpha = finish === "warm_ink" ? 0.44 : 0.34;
  ctx.globalAlpha = stars === 1 ? Math.min(0.58, baseAlpha + 0.14) : baseAlpha;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function drawMatteCardstockAndVignette(
  ctx: SKRSContext2D,
  morph: MorphPalette,
  stars: number
): void {
  const isMorphed = morph.id !== "default_silver";
  if (isMorphed) {
    const edgeGrad = ctx.createRadialGradient(
      CARD_W * 0.5,
      CARD_H * 0.42,
      CARD_W * 0.3,
      CARD_W * 0.5,
      CARD_H * 0.5,
      CARD_H * 0.64
    );
    edgeGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    edgeGrad.addColorStop(0.58, "rgba(0, 0, 0, 0)");
    edgeGrad.addColorStop(1, morph.edgeTint);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.restore();
  }

  const scrimBase = isMorphed ? morph.outline : "#0A090E";

  const topScrim = ctx.createLinearGradient(0, 0, 0, 128);
  topScrim.addColorStop(0, hexToRgba(scrimBase, 0.42));
  topScrim.addColorStop(1, hexToRgba(scrimBase, 0));
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, CARD_W, 128);

  const bottomVignette = ctx.createLinearGradient(0, 440, 0, CARD_H);
  bottomVignette.addColorStop(0, hexToRgba(scrimBase, 0));
  bottomVignette.addColorStop(0.28, hexToRgba(scrimBase, 0.3));
  bottomVignette.addColorStop(0.56, hexToRgba(scrimBase, 0.8));
  bottomVignette.addColorStop(0.8, hexToRgba(scrimBase, 0.94));
  bottomVignette.addColorStop(1, hexToRgba(scrimBase, 0.98));
  ctx.fillStyle = bottomVignette;
  ctx.fillRect(0, 440, CARD_W, CARD_H - 440);

  if (stars === 1) {
    const worn = ctx.createRadialGradient(
      CARD_W / 2,
      CARD_H / 2,
      CARD_W * 0.35,
      CARD_W / 2,
      CARD_H / 2,
      CARD_H * 0.62
    );
    worn.addColorStop(0, "rgba(22, 18, 14, 0)");
    worn.addColorStop(1, "rgba(18, 15, 12, 0.42)");
    ctx.fillStyle = worn;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  } else if (stars === 2) {
    const weathered = ctx.createRadialGradient(
      CARD_W / 2,
      CARD_H / 2,
      CARD_W * 0.42,
      CARD_W / 2,
      CARD_H / 2,
      CARD_H * 0.64
    );
    weathered.addColorStop(0, "rgba(18, 16, 14, 0)");
    weathered.addColorStop(1, "rgba(18, 16, 14, 0.22)");
    ctx.fillStyle = weathered;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  }
}

function drawMinimalistFrame(
  ctx: SKRSContext2D,
  frameId: FrameId,
  m: MorphPalette,
  stars: number,
  timeSec: number
): void {
  const foilGrad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  foilGrad.addColorStop(0, m.highlight);
  foilGrad.addColorStop(0.35, m.mid);
  foilGrad.addColorStop(0.68, m.highlight);
  foilGrad.addColorStop(1, m.shadow);

  const hasBespokeOverlay = Boolean(getFrameById(frameId).overlayUrl);
  const morphAperture = getMorphApertureLayout(m, hasBespokeOverlay, CARD_W, CARD_H, CARD_RADIUS);

  ctx.save();

  if (morphAperture.hasBezel) {
    drawSculptedMorphChassis(
      ctx as unknown as MorphCanvas2DLike,
      m,
      morphAperture,
      CARD_W,
      CARD_H,
      CARD_RADIUS
    );
  }

  if (frameId === "common_silver") {
    if (!morphAperture.hasBezel) {
      traceRoundedRect(ctx, 1.5, 1.5, CARD_W - 3, CARD_H - 3, CARD_RADIUS - 1);
      ctx.strokeStyle = `${m.mid}90`;
      ctx.lineWidth = 2;
      ctx.stroke();

      traceRoundedRect(ctx, 11, 11, CARD_W - 22, CARD_H - 22, CARD_RADIUS - 8);
      ctx.strokeStyle = `${m.highlight}33`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else if (frameId === "retro_rpg") {
    traceRoundedRect(ctx, 5, 5, CARD_W - 10, CARD_H - 10, CARD_RADIUS - 4);
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    traceRoundedRect(ctx, 11, 11, CARD_W - 22, CARD_H - 22, CARD_RADIUS - 9);
    ctx.strokeStyle = `${m.highlight}70`;
    ctx.lineWidth = 1;
    ctx.stroke();

    const corners = [
      [11, 11],
      [CARD_W - 11, 11],
      [11, CARD_H - 11],
      [CARD_W - 11, CARD_H - 11],
    ];
    for (const [cx, cy] of corners) {
      drawDiamond(ctx, cx, cy, 4.5, m.highlight);
    }
  } else if (frameId === "arcade_cabinet") {
    const inset = 7;
    const arm = 48;
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 2.8;
    ctx.lineCap = "square";

    ctx.beginPath();
    ctx.moveTo(inset, inset + arm);
    ctx.lineTo(inset, inset);
    ctx.lineTo(inset + arm, inset);
    ctx.moveTo(CARD_W - inset - arm, inset);
    ctx.lineTo(CARD_W - inset, inset);
    ctx.lineTo(CARD_W - inset, inset + arm);
    ctx.moveTo(inset, CARD_H - inset - arm);
    ctx.lineTo(inset, CARD_H - inset);
    ctx.lineTo(inset + arm, CARD_H - inset);
    ctx.moveTo(CARD_W - inset - arm, CARD_H - inset);
    ctx.lineTo(CARD_W - inset, CARD_H - inset);
    ctx.lineTo(CARD_W - inset, CARD_H - inset - arm);
    ctx.stroke();

    ctx.strokeStyle = `${m.highlight}66`;
    ctx.lineWidth = 1;
    const sub = 13;
    const sArm = 18;
    ctx.beginPath();
    ctx.moveTo(sub, sub + sArm);
    ctx.lineTo(sub, sub);
    ctx.lineTo(sub + sArm, sub);
    ctx.moveTo(CARD_W - sub - sArm, sub);
    ctx.lineTo(CARD_W - sub, sub);
    ctx.lineTo(CARD_W - sub, sub + sArm);
    ctx.moveTo(sub, CARD_H - sub - sArm);
    ctx.lineTo(sub, CARD_H - sub);
    ctx.lineTo(sub + sArm, CARD_H - sub);
    ctx.moveTo(CARD_W - sub - sArm, CARD_H - sub);
    ctx.lineTo(CARD_W - sub, CARD_H - sub);
    ctx.lineTo(CARD_W - sub, CARD_H - sub - sArm);
    ctx.stroke();

    ctx.strokeStyle = `${m.mid}88`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(inset, CARD_H / 2 - 14);
    ctx.lineTo(inset, CARD_H / 2 + 14);
    ctx.moveTo(CARD_W - inset, CARD_H / 2 - 14);
    ctx.lineTo(CARD_W - inset, CARD_H / 2 + 14);
    ctx.moveTo(CARD_W / 2 - 16, inset);
    ctx.lineTo(CARD_W / 2 + 16, inset);
    ctx.stroke();
  } else if (frameId === "glitch_crt") {
    ctx.save();
    ctx.lineWidth = 22;
    ctx.strokeStyle = "rgba(11, 13, 20, 0.92)";
    traceRoundedRect(ctx, 0, 0, CARD_W, CARD_H, CARD_RADIUS);
    ctx.stroke();
    ctx.restore();

    traceRoundedRect(ctx, 1, 1, CARD_W - 2, CARD_H - 2, CARD_RADIUS - 1);
    ctx.strokeStyle = `${m.shadow}99`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    traceRoundedRect(ctx, 11, 11, CARD_W - 22, CARD_H - 22, CARD_RADIUS - 9);
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (frameId === "pixel_shrine") {
    const inset = 7;
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(250, inset);
    ctx.lineTo(inset + 14, inset);
    ctx.arcTo(inset, inset, inset, inset + 14, 14);
    ctx.lineTo(inset, CARD_H - inset - 14);
    ctx.arcTo(inset, CARD_H - inset, inset + 14, CARD_H - inset, 14);
    ctx.lineTo(CARD_W - inset - 14, CARD_H - inset);
    ctx.arcTo(CARD_W - inset, CARD_H - inset, CARD_W - inset, CARD_H - inset - 14, 14);
    ctx.lineTo(CARD_W - inset, inset + 14);
    ctx.arcTo(CARD_W - inset, inset, CARD_W - inset - 14, inset, 14);
    ctx.lineTo(350, inset);
    ctx.stroke();

    ctx.strokeStyle = m.highlight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(264, 7);
    ctx.quadraticCurveTo(300, 11, 336, 7);
    ctx.moveTo(272, 14);
    ctx.lineTo(328, 14);
    ctx.moveTo(283, 9);
    ctx.lineTo(283, 20);
    ctx.moveTo(317, 9);
    ctx.lineTo(317, 20);
    ctx.stroke();

    drawDiamond(ctx, 300, 14, 3, m.mid);

    ctx.strokeStyle = `${m.mid}44`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(inset + 5, 108);
    ctx.lineTo(inset + 5, 220);
    ctx.moveTo(CARD_W - inset - 5, 108);
    ctx.lineTo(CARD_W - inset - 5, 220);
    ctx.stroke();
  }

  if (hasBespokeOverlay) {
    const sigImg = signatureFrameImageCache.get(frameId);
    if (sigImg) {
      ctx.save();
      const isPureWhiteFrame = m.id === "pure_white";
      ctx.shadowColor = isPureWhiteFrame ? "rgba(3, 5, 12, 0.86)" : "rgba(0, 0, 0, 0.72)";
      ctx.shadowBlur = isPureWhiteFrame ? 18 : 14;
      ctx.shadowOffsetY = isPureWhiteFrame ? 5 : 4;
      if (m.id !== "default_silver") {
        // Harmonize bespoke frame colors with the rolled Color Hunt Morph (incl. Pure Black & Pure White)
        const fw = CARD_W + 2;
        const fh = CARD_H + 2;
        const cacheKey = `${frameId}:${m.id}`;
        let frameBuf = morphedFrameCanvasCache.get(cacheKey);
        if (frameBuf) {
          morphedFrameCanvasCache.delete(cacheKey);
          morphedFrameCanvasCache.set(cacheKey, frameBuf);
        } else {
          frameBuf = createCanvas(fw, fh);
          const fctx = frameBuf.getContext("2d");
          fctx.drawImage(sigImg, 0, 0, fw, fh);

          if (m.id === "pure_white") {
            // Sculpted Carrara Porcelain / White-Platinum per-pixel harmonization (100% frame-synchronized, zero milky fog)
            const imgData = fctx.getImageData(0, 0, fw, fh);
            harmonizePureWhiteFramePixels(imgData.data, fw, fh);
            fctx.putImageData(imgData, 0, 0);
          } else {
            const tintBuf = createCanvas(fw, fh);
            const tctx = tintBuf.getContext("2d");
            tctx.drawImage(sigImg, 0, 0, fw, fh);

            if (m.id === "pure_black") {
              // Desaturate and deepen frame into Pure Solid Obsidian Black
              tctx.globalCompositeOperation = "color";
              tctx.fillStyle = "#08080C";
              tctx.fillRect(0, 0, fw, fh);
              tctx.globalCompositeOperation = "multiply";
              tctx.fillStyle = "rgba(28, 30, 38, 0.85)";
              tctx.fillRect(0, 0, fw, fh);
              tctx.globalCompositeOperation = "destination-in";
              tctx.drawImage(sigImg, 0, 0, fw, fh);
              fctx.save();
              fctx.globalAlpha = 0.92;
              fctx.drawImage(tintBuf, 0, 0);
              fctx.restore();
            } else {
              tctx.globalCompositeOperation = "color";
              const tintGrad = tctx.createLinearGradient(0, 0, fw, fh);
              const stops = m.stops;
              if (stops.length >= 2) {
                for (let i = 0; i < stops.length; i++) {
                  tintGrad.addColorStop(i / (stops.length - 1), stops[i]);
                }
              } else {
                tintGrad.addColorStop(0, stops[0] ?? m.mid);
                tintGrad.addColorStop(1, stops[0] ?? m.mid);
              }
              tctx.fillStyle = tintGrad;
              tctx.fillRect(0, 0, fw, fh);
              tctx.globalCompositeOperation = "destination-in";
              tctx.drawImage(sigImg, 0, 0, fw, fh);

              fctx.save();
              fctx.globalAlpha = 0.72;
              fctx.drawImage(tintBuf, 0, 0);
              fctx.restore();
            }
          }

          if (morphedFrameCanvasCache.size >= MAX_MORPHED_FRAME_CACHE) {
            const oldest = morphedFrameCanvasCache.keys().next().value;
            if (oldest) morphedFrameCanvasCache.delete(oldest);
          }
          morphedFrameCanvasCache.set(cacheKey, frameBuf);
        }

        ctx.drawImage(frameBuf, -1, -1, fw, fh);

        // Crisp hairline pearl outer edge sync for Pure Solid White framed slabs
        if (isPureWhiteFrame) {
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          traceRoundedRect(ctx, 1, 1, CARD_W - 2, CARD_H - 2, CARD_RADIUS - 1);
          ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      } else {
        // Bleed +1px past canvas edge so bespoke frame designs fully cover the entire card layout with zero outer border peek
        ctx.drawImage(sigImg, -1, -1, CARD_W + 2, CARD_H + 2);
      }
      ctx.restore();
    }
  }

  // Only draw the default rectangular 4★/5★ card outline sheen on borderless/procedural frames
  // (never overlay a straight rectangular outline on top of bespoke illustrated frames!)
  if (!hasBespokeOverlay && stars >= 4) {
    const cornerGlow = ctx.createLinearGradient(0, 0, 96, 96);
    cornerGlow.addColorStop(0, stars === 5 ? "rgba(255,255,255,0.65)" : "rgba(255,255,255,0.32)");
    cornerGlow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.strokeStyle = cornerGlow;
    ctx.lineWidth = 2;
    traceRoundedRect(ctx, 1.5, 1.5, CARD_W - 3, CARD_H - 3, CARD_RADIUS - 1);
    ctx.stroke();
  }

  if (!hasBespokeOverlay && stars === 5 && timeSec >= 0) {
    const glintX = ((timeSec * 165) % (CARD_W + 240)) - 120;
    const topGlint = ctx.createLinearGradient(glintX - 60, 0, glintX + 60, 0);
    topGlint.addColorStop(0, "rgba(255, 255, 255, 0)");
    topGlint.addColorStop(0.5, "rgba(255, 250, 224, 0.85)");
    topGlint.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.strokeStyle = topGlint;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(Math.max(24, glintX - 60), 2);
    ctx.lineTo(Math.min(CARD_W - 24, glintX + 60), 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawFloatingEditorialUi(
  ctx: SKRSContext2D,
  card: OwnedCard,
  m: MorphPalette,
  wishlistCount: number,
  isWishlisted: boolean,
  timeSec: number
): void {
  const char = getCharacterById(card.characterId);
  const limited = char.limitedEdition;
  const og = isOgCode(card.code);
  const printTier = getPrintTier(card.printNumber);

  ctx.save();

  // Limited-Time Commemorative Card Layout (NO stars, NO print number — just edition date)
  if (limited?.hideStarsAndPrint) {
    if (card.cosmetics.frame === "common_silver") {
      const limRim = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
      limRim.addColorStop(0, "rgba(224, 58, 78, 0.72)");
      limRim.addColorStop(0.5, "rgba(244, 206, 112, 0.65)");
      limRim.addColorStop(1, "rgba(224, 58, 78, 0.72)");
      traceRoundedRect(ctx, 1.5, 1.5, CARD_W - 3, CARD_H - 3, CARD_RADIUS - 1);
      ctx.strokeStyle = limRim;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      traceRoundedRect(ctx, 12, 12, CARD_W - 24, CARD_H - 24, CARD_RADIUS - 9);
      ctx.strokeStyle = "rgba(244, 206, 112, 0.22)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Top-Right sleek LIMITED badge (leaves top-left artwork watermark untouched)
    const badgeText = limited.badge.toUpperCase();
    ctx.font = `700 12px ${FONT_MONO}`;
    const bTextW = ctx.measureText(badgeText).width;
    const bw = Math.ceil(bTextW + 24);
    const bh = 27;
    const bx = CARD_W - 26 - bw;
    const by = 26;
    traceRoundedRect(ctx, bx, by, bw, bh, 7);
    ctx.fillStyle = "rgba(10, 11, 18, 0.84)";
    ctx.fill();
    ctx.strokeStyle = "rgba(224, 58, 78, 0.82)";
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = "#F7DA82";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, bx + bw / 2, by + bh / 2 + 0.5);

    // Crimson-gold divider hairline with centered diamond
    const ruleGrad = ctx.createLinearGradient(CARD_W / 2 - 76, 0, CARD_W / 2 + 76, 0);
    ruleGrad.addColorStop(0, "rgba(224, 58, 78, 0)");
    ruleGrad.addColorStop(0.32, "rgba(224, 58, 78, 0.85)");
    ruleGrad.addColorStop(0.5, "rgba(248, 214, 124, 0.95)");
    ruleGrad.addColorStop(0.68, "rgba(224, 58, 78, 0.85)");
    ruleGrad.addColorStop(1, "rgba(224, 58, 78, 0)");
    ctx.fillStyle = ruleGrad;
    ctx.fillRect(CARD_W / 2 - 76, 636, 152, 1.5);
    drawDiamond(ctx, CARD_W / 2, 636.75, 4.2, "#E03A4E");

    // Character Name
    const displayName = char.name.toUpperCase();
    ctx.font = `700 38px ${FONT_DISPLAY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(4, 6, 12, 0.95)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#F8FAFE";
    ctx.fillText(displayName, CARD_W / 2, 678, CARD_W - 64);

    // Hero Edition Plaque: ◆ DECEMBER 2026 ◆ (ZERO stars, ZERO print number)
    const editionLabel = limited.editionLabel.toUpperCase();
    const metaY = 740;
    ctx.font = `700 25px ${FONT_MONO}`;
    const labelW = ctx.measureText(editionLabel).width;
    const diamondGap = 24;
    const contentW = labelW + diamondGap * 2 + 12;
    const plaqueW = Math.min(CARD_W - 64, Math.ceil(contentW + 46));
    const plaqueH = 48;
    const plaqueX = Math.round((CARD_W - plaqueW) / 2);
    const plaqueY = Math.round(metaY - plaqueH / 2);

    ctx.save();
    ctx.shadowBlur = 0;
    traceRoundedRect(ctx, plaqueX, plaqueY, plaqueW, plaqueH, 10);
    ctx.fillStyle = "rgba(10, 11, 18, 0.9)";
    ctx.fill();
    const plaqueBorder = ctx.createLinearGradient(plaqueX, plaqueY, plaqueX + plaqueW, plaqueY + plaqueH);
    plaqueBorder.addColorStop(0, "rgba(224, 58, 78, 0.85)");
    plaqueBorder.addColorStop(0.5, "rgba(247, 214, 124, 0.9)");
    plaqueBorder.addColorStop(1, "rgba(224, 58, 78, 0.85)");
    ctx.strokeStyle = plaqueBorder;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    ctx.shadowBlur = 0;
    drawDiamond(ctx, CARD_W / 2 - labelW / 2 - diamondGap, metaY, 5.2, "#E03A4E");
    drawDiamond(ctx, CARD_W / 2 + labelW / 2 + diamondGap, metaY, 5.2, "#E03A4E");

    ctx.shadowColor = "rgba(4, 6, 12, 0.95)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 1;
    const dateGrad = ctx.createLinearGradient(0, metaY - 14, 0, metaY + 14);
    dateGrad.addColorStop(0, "#FFF7D6");
    dateGrad.addColorStop(0.55, "#F6CF6B");
    dateGrad.addColorStop(1, "#D89A32");
    ctx.fillStyle = dateGrad;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(editionLabel, CARD_W / 2, metaY + 1);

    // Subtle edition footer caption (strictly no stars, no print number)
    ctx.shadowBlur = 4;
    ctx.font = `600 12.5px ${FONT_MONO}`;
    ctx.fillStyle = "rgba(218, 206, 200, 0.72)";
    ctx.fillText("LIMITED TIME EDITION", CARD_W / 2, 796);

    ctx.restore();
    return;
  }

  const isMorphed = m.id !== "default_silver";
  const hasBespokeOverlay = Boolean(getFrameById(card.cosmetics.frame).overlayUrl);
  const hasMorphBezel = isMorphed && !hasBespokeOverlay;
  const edgePad = hasMorphBezel ? 36 : 28;

  // Top-Left OG Badge (3-char codes)
  if (og) {
    const bx = edgePad;
    const by = edgePad;
    const bw = 52;
    const bh = 28;
    traceRoundedRect(ctx, bx, by, bw, bh, 7);
    ctx.fillStyle = "rgba(12, 14, 20, 0.78)";
    ctx.fill();
    ctx.strokeStyle = isMorphed ? m.highlight : "rgba(242, 198, 92, 0.82)";
    ctx.lineWidth = 1.35;
    ctx.stroke();

    ctx.font = `700 13px ${FONT_MONO}`;
    ctx.fillStyle = "#F7DA82";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("OG", bx + bw / 2, by + bh / 2 + 0.5);
  }

  // Top-Left Mythic Awakened Tier Seal (I / II / III / MYTHIC IV)
  const awakenedTier = Math.max(
    card.isAwakened ? 1 : 0,
    Math.min(4, Math.floor(card.awakenedTier ?? 0))
  );
  if (awakenedTier >= 1) {
    const sealText =
      awakenedTier === 4
        ? "MYTHIC IV"
        : awakenedTier === 3
          ? "AWAKENED III"
          : awakenedTier === 2
            ? "AWAKENED II"
            : "AWAKENED I";
    ctx.save();
    ctx.font = `700 11.5px ${FONT_MONO}`;
    const awkTextW = ctx.measureText(sealText).width;
    const ax = edgePad + (og ? 60 : 0);
    const ay = edgePad;
    const aw = Math.ceil(24 + awkTextW + 12);
    const ah = 28;
    traceRoundedRect(ctx, ax, ay, aw, ah, 7);
    const crestBg = ctx.createLinearGradient(ax, ay, ax + aw, ay + ah);
    if (awakenedTier === 4) {
      crestBg.addColorStop(0, "rgba(62, 12, 22, 0.94)");
      crestBg.addColorStop(0.5, "rgba(28, 10, 14, 0.94)");
      crestBg.addColorStop(1, "rgba(52, 28, 10, 0.94)");
    } else if (awakenedTier === 3) {
      crestBg.addColorStop(0, "rgba(46, 10, 18, 0.92)");
      crestBg.addColorStop(1, "rgba(16, 10, 14, 0.92)");
    } else {
      crestBg.addColorStop(0, "rgba(24, 10, 14, 0.90)");
      crestBg.addColorStop(1, "rgba(12, 10, 14, 0.90)");
    }
    ctx.fillStyle = crestBg;
    ctx.fill();

    const crestStroke = ctx.createLinearGradient(ax, ay, ax + aw, ay);
    if (awakenedTier === 4) {
      crestStroke.addColorStop(0, "#FFF4C2");
      crestStroke.addColorStop(0.5, "#F5B841");
      crestStroke.addColorStop(1, "#E53E5C");
    } else if (awakenedTier === 3) {
      crestStroke.addColorStop(0, "#E54864");
      crestStroke.addColorStop(0.5, "#FCE49C");
      crestStroke.addColorStop(1, "#C99235");
    } else if (awakenedTier === 2) {
      crestStroke.addColorStop(0, "#FCE9A8");
      crestStroke.addColorStop(0.5, "#FFFFFF");
      crestStroke.addColorStop(1, "#D8A644");
    } else {
      crestStroke.addColorStop(0, "#E7C26A");
      crestStroke.addColorStop(0.5, "#FFF0B8");
      crestStroke.addColorStop(1, "#C9963A");
    }
    ctx.strokeStyle = crestStroke;
    ctx.lineWidth = awakenedTier >= 3 ? 1.65 : 1.45;
    ctx.stroke();

    drawDiamond(
      ctx,
      ax + 13,
      ay + ah / 2,
      awakenedTier === 4 ? 4.6 : 4.0,
      awakenedTier >= 3 ? "#FF6884" : "#F6D986"
    );
    ctx.fillStyle = awakenedTier === 4 ? "#FFF3C4" : "#FCE7A6";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(sealText, ax + 23, ay + ah / 2 + 0.5);
    ctx.restore();
  }

  // Top-Right Wishlist Counter
  const wlLabel = String(wishlistCount);
  ctx.font = `600 13.5px ${FONT_MONO}`;
  const textW = ctx.measureText(wlLabel).width;
  const chipW = Math.ceil(32 + textW + 12);
  const chipH = 28;
  const chipX = CARD_W - edgePad - chipW;
  const chipY = edgePad;

  traceRoundedRect(ctx, chipX, chipY, chipW, chipH, 7);
  ctx.fillStyle = isMorphed ? hexToRgba(m.outline, 0.84) : "rgba(12, 14, 20, 0.72)";
  ctx.fill();
  ctx.strokeStyle = isWishlisted
    ? "rgba(240, 90, 118, 0.9)"
    : isMorphed
      ? hexToRgba(m.highlight, 0.85)
      : `${m.mid}70`;
  ctx.lineWidth = isMorphed ? 1.45 : 1.25;
  ctx.stroke();

  drawVectorHeart(
    ctx,
    chipX + 16,
    chipY + chipH / 2 + 0.5,
    11,
    isWishlisted ? "#F25C78" : "#C97A8B"
  );
  ctx.fillStyle = isWishlisted ? "#FFFFFF" : "#DCE3F0";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(wlLabel, chipX + 28, chipY + chipH / 2 + 0.5);

  // Soft localized dark reading cradle behind bottom nameplate on bright Pure Solid White frames
  if (m.id === "pure_white" && hasBespokeOverlay) {
    ctx.save();
    const plateGrad = ctx.createRadialGradient(
      CARD_W / 2,
      718,
      24,
      CARD_W / 2,
      718,
      230
    );
    plateGrad.addColorStop(0, "rgba(8, 10, 16, 0.74)");
    plateGrad.addColorStop(0.55, "rgba(8, 10, 16, 0.42)");
    plateGrad.addColorStop(1, "rgba(8, 10, 16, 0)");
    ctx.fillStyle = plateGrad;
    ctx.fillRect(48, 624, CARD_W - 96, 198);
    ctx.restore();
  }

  // Engraved Mythic Awakened Title Ribbon cleanly centered above the hairline divider
  if (awakenedTier >= 1 && card.awakenedTitle) {
    const titleLabel = card.awakenedTitle.trim().toUpperCase();
    ctx.save();
    ctx.font = `700 12.5px ${FONT_MONO}`;
    const maxRibbonW = CARD_W - (hasMorphBezel ? 136 : 112);
    const measuredW = Math.min(maxRibbonW - 44, Math.ceil(ctx.measureText(titleLabel).width));
    const pillW = Math.max(150, measuredW + 44);
    const pillH = 26;
    const pillX = Math.round((CARD_W - pillW) / 2);
    const pillY = 600;

    // Subtle flanking gold/crimson hairline wings
    const wingColor = awakenedTier >= 3 ? "rgba(229, 72, 100, 0.85)" : "rgba(232, 194, 104, 0.75)";
    const wingGradL = ctx.createLinearGradient(pillX - 46, 0, pillX - 6, 0);
    wingGradL.addColorStop(0, "rgba(232, 194, 104, 0)");
    wingGradL.addColorStop(1, wingColor);
    ctx.fillStyle = wingGradL;
    ctx.fillRect(pillX - 46, pillY + pillH / 2 - 0.5, 40, awakenedTier === 4 ? 1.6 : 1.2);

    const wingGradR = ctx.createLinearGradient(pillX + pillW + 6, 0, pillX + pillW + 46, 0);
    wingGradR.addColorStop(0, wingColor);
    wingGradR.addColorStop(1, "rgba(232, 194, 104, 0)");
    ctx.fillStyle = wingGradR;
    ctx.fillRect(pillX + pillW + 6, pillY + pillH / 2 - 0.5, 40, awakenedTier === 4 ? 1.6 : 1.2);

    traceRoundedRect(ctx, pillX, pillY, pillW, pillH, 13);
    ctx.fillStyle = awakenedTier === 4 ? "rgba(24, 8, 14, 0.94)" : "rgba(12, 9, 13, 0.88)";
    ctx.fill();
    const borderGrad = ctx.createLinearGradient(pillX, pillY, pillX + pillW, pillY);
    if (awakenedTier === 4) {
      borderGrad.addColorStop(0, "#E53E5C");
      borderGrad.addColorStop(0.5, "#FFF2BE");
      borderGrad.addColorStop(1, "#E53E5C");
    } else if (awakenedTier === 3) {
      borderGrad.addColorStop(0, "#C93B56");
      borderGrad.addColorStop(0.5, "#F9DC8E");
      borderGrad.addColorStop(1, "#C93B56");
    } else {
      borderGrad.addColorStop(0, "#C9963A");
      borderGrad.addColorStop(0.5, "#FCE7A6");
      borderGrad.addColorStop(1, "#C9963A");
    }
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = awakenedTier === 4 ? 1.65 : 1.35;
    ctx.stroke();

    const gemColor = awakenedTier >= 3 ? "#FF6884" : "#F4D17A";
    drawDiamond(ctx, pillX + 14, pillY + pillH / 2, awakenedTier === 4 ? 3.8 : 3.2, gemColor);
    drawDiamond(ctx, pillX + pillW - 14, pillY + pillH / 2, awakenedTier === 4 ? 3.8 : 3.2, gemColor);

    ctx.fillStyle = awakenedTier === 4 ? "#FFF4C8" : "#FBE5A2";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowBlur = 4;
    ctx.fillText(titleLabel, CARD_W / 2, pillY + pillH / 2 + 0.5, pillW - 38);
    ctx.restore();
  }

  // Morph-tinted (or Awakened gold/crimson) hairline divider above character name
  const ruleHalfW = isMorphed || awakenedTier >= 1 ? 74 : 52;
  const ruleGrad = ctx.createLinearGradient(CARD_W / 2 - ruleHalfW, 0, CARD_W / 2 + ruleHalfW, 0);
  ruleGrad.addColorStop(0, "rgba(255,255,255,0)");
  if (isMorphed) {
    ruleGrad.addColorStop(0.28, hexToRgba(m.mid, 0.92));
    ruleGrad.addColorStop(0.5, m.accent);
    ruleGrad.addColorStop(0.72, hexToRgba(m.mid, 0.92));
  } else if (awakenedTier >= 3) {
    ruleGrad.addColorStop(0.22, "rgba(218, 56, 86, 0.92)");
    ruleGrad.addColorStop(0.5, "#FFF0B8");
    ruleGrad.addColorStop(0.78, "rgba(218, 56, 86, 0.92)");
  } else if (awakenedTier >= 1) {
    ruleGrad.addColorStop(0.25, "rgba(201, 150, 58, 0.90)");
    ruleGrad.addColorStop(0.5, "#FCE7A6");
    ruleGrad.addColorStop(0.75, "rgba(201, 150, 58, 0.90)");
  } else {
    ruleGrad.addColorStop(0.5, `${m.highlight}C8`);
  }
  ruleGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = ruleGrad;
  ctx.fillRect(CARD_W / 2 - ruleHalfW, 637, ruleHalfW * 2, isMorphed || awakenedTier >= 1 ? 2 : 1.5);
  if (isMorphed) {
    drawDiamond(ctx, CARD_W / 2, 638, 4.6, m.accent);
  } else if (awakenedTier >= 1) {
    drawDiamond(ctx, CARD_W / 2, 638, awakenedTier === 4 ? 5.2 : 4.6, awakenedTier >= 3 ? "#FF6884" : "#F8DC88");
  }

  // Character Name
  const displayName = char.name.toUpperCase();
  const nameFontSize = displayName.length > 14 ? 30 : 35;
  ctx.font = `700 ${nameFontSize}px ${FONT_DISPLAY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(4, 6, 12, 0.9)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 2;
  if (isMorphed) {
    const nameGrad = ctx.createLinearGradient(0, 654, 0, 694);
    nameGrad.addColorStop(0, "#FFFFFF");
    nameGrad.addColorStop(0.68, m.accent);
    nameGrad.addColorStop(1, m.highlight);
    ctx.fillStyle = nameGrad;
  } else {
    ctx.fillStyle = "#F8FAFE";
  }
  ctx.fillText(displayName, CARD_W / 2, 673, CARD_W - (hasMorphBezel ? 86 : 64));

  // Series subtitle
  ctx.shadowBlur = 6;
  ctx.font = `600 15px ${FONT_SANS}`;
  ctx.fillStyle = isMorphed ? hexToRgba(m.highlight, 0.92) : "rgba(218, 226, 240, 0.86)";
  ctx.fillText(char.series.toUpperCase(), CARD_W / 2, 705, CARD_W - (hasMorphBezel ? 100 : 80));

  // Row 2: High-Contrast [CODE] · #PRINT Bar (bold 28px monospace for instant readability even in 3-card spreads)
  const metaY = hasMorphBezel ? 746 : 749;
  const codeStr = `[${card.code.toUpperCase()}]`;
  const printStr = `#${card.printNumber}`;
  const sepStr = "·";

  ctx.font = `700 28px ${FONT_MONO}`;
  const codeW = ctx.measureText(codeStr).width;
  const sepW = ctx.measureText(sepStr).width;
  const printW = ctx.measureText(printStr).width;
  const sparkExtra = printTier === "gold" ? 20 : 0;
  const pad = 16;

  const metaContentW = codeW + pad + sepW + pad + printW + sparkExtra;
  const badgePadX = 22;
  const badgeW = Math.min(CARD_W - (hasMorphBezel ? 78 : 56), Math.ceil(metaContentW + badgePadX * 2));
  const badgeH = 44;
  const badgeX = Math.round((CARD_W - badgeW) / 2);
  const badgeY = Math.round(metaY - badgeH / 2);

  ctx.save();
  ctx.shadowBlur = 0;
  traceRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 10);
  ctx.fillStyle = isMorphed ? hexToRgba(m.outline, 0.9) : "rgba(8, 10, 16, 0.82)";
  ctx.fill();
  if (isMorphed) {
    const plaqueGrad = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY + badgeH);
    plaqueGrad.addColorStop(0, m.accent);
    plaqueGrad.addColorStop(0.35, m.mid);
    plaqueGrad.addColorStop(0.7, m.highlight);
    plaqueGrad.addColorStop(1, m.shadow);
    ctx.strokeStyle = plaqueGrad;
    ctx.lineWidth = 2.1;
  } else {
    ctx.strokeStyle =
      printTier === "gold"
        ? "rgba(245, 196, 69, 0.68)"
        : printTier === "silver"
          ? "rgba(214, 224, 240, 0.45)"
          : `${m.mid}55`;
    ctx.lineWidth = 1.5;
  }
  ctx.stroke();
  ctx.restore();

  let curX = Math.round((CARD_W - metaContentW) / 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(4, 6, 12, 0.95)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 1;

  ctx.font = `700 28px ${FONT_MONO}`;
  ctx.fillStyle = og ? "#FFE27A" : "#F2F6FF";
  ctx.fillText(codeStr, curX, metaY + 1);
  curX += codeW + pad;

  ctx.fillStyle = "rgba(182, 192, 210, 0.62)";
  ctx.fillText(sepStr, curX, metaY + 1);
  curX += sepW + pad;

  ctx.font = `700 28px ${FONT_MONO}`;
  if (printTier === "gold") {
    const goldGrad = ctx.createLinearGradient(0, metaY - 14, 0, metaY + 14);
    goldGrad.addColorStop(0, "#FFF8CE");
    goldGrad.addColorStop(0.5, "#F5C445");
    goldGrad.addColorStop(1, "#D69422");
    ctx.fillStyle = goldGrad;
  } else if (printTier === "silver") {
    const silverGrad = ctx.createLinearGradient(0, metaY - 14, 0, metaY + 14);
    silverGrad.addColorStop(0, "#FFFFFF");
    silverGrad.addColorStop(0.55, "#DCE5F4");
    silverGrad.addColorStop(1, "#9BA8BE");
    ctx.fillStyle = silverGrad;
  } else {
    ctx.fillStyle = "#DCE4F2";
  }
  ctx.fillText(printStr, curX, metaY + 1);
  curX += printW;

  if (printTier === "gold") {
    const pulse = 5.6 + Math.sin(timeSec * 4.5) * 1.2;
    ctx.shadowBlur = 0;
    drawFourPointSparkle(ctx, curX + 10, metaY - 8, pulse, "#FFF3B0");
  }

  // Row 3: Dedicated Crisp Vector Star Row
  const starsY = hasMorphBezel ? 794 : 799;
  const starRadius = 11;
  const starGap = 27;
  const starsW = 4 * starGap + starRadius * 2;
  const starStartX = Math.round((CARD_W - starsW) / 2);

  const starFill =
    card.stars === 5
      ? "#F8CE52"
      : card.stars === 4
      ? "#EBC05A"
      : card.stars === 3
      ? "#D2DAE8"
      : "#9A9389";
  const starStroke =
    card.stars === 5
      ? "#FFF8D4"
      : card.stars === 4
      ? "#FFF2C2"
      : "rgba(255,255,255,0.45)";

  ctx.shadowColor = "rgba(4, 6, 12, 0.9)";
  ctx.shadowBlur = 6;
  for (let i = 0; i < 5; i++) {
    const scx = starStartX + starRadius + i * starGap;
    drawVectorStar(
      ctx,
      scx,
      starsY,
      starRadius,
      starRadius * 0.44,
      i < card.stars,
      starFill,
      starStroke
    );
  }

  ctx.restore();
}

function drawRefinedAura(
  ctx: SKRSContext2D,
  aura: AuraId,
  m: MorphPalette,
  timeSec: number
): void {
  if (aura === "none") return;

  ctx.save();
  if (aura === "holographic_glint") {
    const sweep = ((timeSec * 0.34) % 1.8) - 0.4;
    const cx = sweep * (CARD_W + CARD_H);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const grad = ctx.createLinearGradient(cx - 170, 0, cx + 170, 260);
    grad.addColorStop(0, "rgba(255, 255, 255, 0)");
    grad.addColorStop(0.32, "rgba(255, 168, 224, 0.12)");
    grad.addColorStop(0.5, "rgba(148, 240, 255, 0.19)");
    grad.addColorStop(0.68, "rgba(255, 240, 166, 0.13)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.restore();

    const glints = [
      [74, 154, 0.0],
      [524, 212, 1.3],
      [88, 560, 2.4],
      [512, 520, 3.6],
    ];
    for (const [gx, gy, phase] of glints) {
      const a = Math.max(0.2, Math.sin(timeSec * 2.4 + phase) - 0.25) * 1.0;
      ctx.globalAlpha = Math.min(0.8, a * 0.75);
      drawFourPointSparkle(ctx, gx, gy, 7.5, "#FFFFFF");
    }
  } else if (aura === "rising_embers") {
    const motes = [
      { x: 46, speed: 34, phase: 0.1, r: 3.0 },
      { x: 92, speed: 24, phase: 1.7, r: 2.0 },
      { x: 552, speed: 30, phase: 0.9, r: 2.8 },
      { x: 506, speed: 22, phase: 2.8, r: 2.2 },
      { x: 68, speed: 28, phase: 4.1, r: 2.4 },
      { x: 534, speed: 36, phase: 3.2, r: 3.2 },
      { x: 124, speed: 19, phase: 5.0, r: 1.8 },
      { x: 478, speed: 21, phase: 1.2, r: 1.8 },
      { x: 34, speed: 26, phase: 2.3, r: 2.5 },
      { x: 564, speed: 25, phase: 4.6, r: 2.2 },
    ];
    ctx.globalCompositeOperation = "screen";
    for (const p of motes) {
      const yProgress = ((timeSec * p.speed + p.phase * 110) % 720) / 720;
      const py = 740 - yProgress * 690;
      const px = p.x + Math.sin(timeSec * 1.1 + p.phase) * 14;
      const fade = Math.sin(yProgress * Math.PI);
      const glow = ctx.createRadialGradient(px, py, 0, px, py, p.r * 3.4);
      glow.addColorStop(0, `rgba(255, 240, 190, ${0.78 * fade})`);
      glow.addColorStop(0.45, `rgba(245, 190, 96, ${0.32 * fade})`);
      glow.addColorStop(1, "rgba(245, 190, 96, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(px, py, p.r * 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (aura === "crackling_lightning") {
    const perimeter = (CARD_W + CARD_H) * 2;
    const drawOrbAlongRim = (offset: number) => {
      const dist = (timeSec * 360 + offset) % perimeter;
      let ex = 0;
      let ey = 0;
      if (dist < CARD_W) {
        ex = dist;
        ey = 14;
      } else if (dist < CARD_W + CARD_H) {
        ex = CARD_W - 14;
        ey = dist - CARD_W;
      } else if (dist < CARD_W * 2 + CARD_H) {
        ex = CARD_W - (dist - CARD_W - CARD_H);
        ey = CARD_H - 14;
      } else {
        ex = 14;
        ey = CARD_H - (dist - CARD_W * 2 - CARD_H);
      }
      ctx.globalCompositeOperation = "screen";
      const glow = ctx.createRadialGradient(ex, ey, 0, ex, ey, 58);
      glow.addColorStop(0, `${m.highlight}CC`);
      glow.addColorStop(0.35, `${m.mid}55`);
      glow.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(ex, ey, 58, 0, Math.PI * 2);
      ctx.fill();
    };
    drawOrbAlongRim(0);
    drawOrbAlongRim(perimeter / 2);
  } else if (aura === "sakura_drift") {
    const petals = [
      { x: 54, speed: 46, phase: 0.2, size: 7 },
      { x: 540, speed: 38, phase: 1.5, size: 6.5 },
      { x: 96, speed: 34, phase: 3.1, size: 5.5 },
      { x: 498, speed: 42, phase: 2.2, size: 7 },
      { x: 42, speed: 32, phase: 4.4, size: 5 },
      { x: 558, speed: 40, phase: 5.2, size: 6 },
      { x: 132, speed: 30, phase: 0.8, size: 5 },
      { x: 466, speed: 35, phase: 3.9, size: 5.5 },
    ];
    for (const pt of petals) {
      const yProg = ((timeSec * pt.speed + pt.phase * 140) % 780) / 780;
      const py = 20 + yProg * 740;
      const px = pt.x + Math.sin(timeSec * 1.4 + pt.phase) * 22;
      const rot = timeSec * 1.1 + pt.phase;
      const fade = Math.sin(yProg * Math.PI);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.globalAlpha = 0.72 * fade;
      ctx.fillStyle = "#FFC4DC";
      ctx.beginPath();
      ctx.ellipse(0, 0, pt.size, pt.size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FFF0F6";
      ctx.beginPath();
      ctx.ellipse(-1.5, -0.5, pt.size * 0.45, pt.size * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

export function renderCardToCanvas(options: RenderNodeCardOptions): Canvas {
  const {
    card,
    wishlistCount,
    isWishlisted,
    artwork,
    crop = DEFAULT_ART_CROP,
    timeSec = 1.35,
  } = options;

  const char = getCharacterById(card.characterId);
  const morph = getMorphById(card.cosmetics.morph);
  const artFinish = card.cosmetics.artFinish ?? DEFAULT_ART_FINISH;
  const hasBespokeOverlay = Boolean(getFrameById(card.cosmetics.frame).overlayUrl);
  const morphAperture = getMorphApertureLayout(morph, hasBespokeOverlay, CARD_W, CARD_H, CARD_RADIUS);

  const canvas = createCanvas(CARD_W, CARD_H);
  const ctx = canvas.getContext("2d");

  ctx.save();
  traceRoundedRect(ctx, 0, 0, CARD_W, CARD_H, CARD_RADIUS);
  ctx.clip();

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (!artwork) {
    drawMinimalistUnassignedCardBack(ctx, char, morph);
  } else {
    const artW = morphAperture.w;
    const artH = morphAperture.h;
    const artLayer = createCanvas(artW, artH);
    const actx = artLayer.getContext("2d");
    actx.imageSmoothingEnabled = true;
    actx.imageSmoothingQuality = "high";

    const isLimitedSquare =
      Boolean(char.limitedEdition?.hideStarsAndPrint) &&
      crop.zoom === 1 &&
      crop.panY === 0;

    if (isLimitedSquare) {
      actx.fillStyle = char.bgColors[0];
      actx.fillRect(0, 0, artW, artH);
    } else {
      actx.save();
      if (morphAperture.hasBezel) {
        actx.scale(artW / CARD_W, artH / CARD_H);
      }
      drawCharacterSceneBackdrop(actx, char);
      actx.restore();
    }

    if (isLimitedSquare && Math.abs(artwork.width / artwork.height - 1) < 0.08) {
      const sqY = morphAperture.hasBezel ? 12 : 22;
      actx.drawImage(artwork.image, 0, 0, artwork.width, artwork.height, 0, sqY, artW, artW);
      const handFade = actx.createLinearGradient(0, artW - 80, 0, artW + 36);
      handFade.addColorStop(0, "rgba(7, 8, 12, 0)");
      handFade.addColorStop(1, char.bgColors[0]);
      actx.fillStyle = handFade;
      actx.fillRect(0, artW - 80, artW, 118);
    } else {
      const fit = computeFullArtFitRect(
        artwork.width,
        artwork.height,
        artW,
        artH,
        artwork.isTransparent,
        crop
      );
      actx.drawImage(
        artwork.image,
        fit.sx,
        fit.sy,
        fit.sw,
        fit.sh,
        fit.dx,
        fit.dy,
        fit.dw,
        fit.dh
      );
    }

    applyNodePainterlyArtworkPass(artLayer, artFinish);
    if (morphAperture.hasBezel) {
      ctx.fillStyle = morph.outline;
      ctx.fillRect(0, 0, CARD_W, CARD_H);
      ctx.save();
      traceRoundedRect(
        ctx,
        morphAperture.x,
        morphAperture.y,
        morphAperture.w,
        morphAperture.h,
        morphAperture.radius
      );
      ctx.clip();
      ctx.drawImage(artLayer, morphAperture.x, morphAperture.y);
      ctx.restore();
    } else {
      ctx.drawImage(artLayer, 0, 0);
    }
  }

  const effectiveStars = char.limitedEdition?.hideStarsAndPrint ? 5 : card.stars;

  // Morph outer edge grade + top/bottom editorial vignettes + condition aging
  drawMatteCardstockAndVignette(ctx, morph, effectiveStars);

  // Equipped collector frame recolored by Morph
  drawMinimalistFrame(ctx, card.cosmetics.frame, morph, effectiveStars, timeSec);

  // Floating editorial UI: OG tag, Wishlist count, Name, Series, [CODE] • #PRINT • ★★★★★ (or Limited Date Plaque)
  drawFloatingEditorialUi(ctx, card, morph, wishlistCount, isWishlisted, timeSec);

  // Matte sketchbook paper grain across the full card
  applyNodeMattePaperGrainOverlay(ctx, CARD_W, CARD_H, artFinish, effectiveStars);

  // Subtle Aura accents
  drawRefinedAura(ctx, card.cosmetics.aura, morph, timeSec);

  ctx.restore();

  // Tiered 3-Layer Optical Card Glow (Common / Legendary / Mythic — exact 600x840 outer bloom)
  const opticalGlow = getCardGlowById(card.cosmetics.aura);
  if (opticalGlow) {
    const glowCanvas = createCanvas(CARD_W, CARD_H);
    const gctx = glowCanvas.getContext("2d");
    gctx.imageSmoothingEnabled = true;
    gctx.imageSmoothingQuality = "high";
    composeCardWithOpticalGlow(
      gctx as unknown as GlowCanvasContextLike,
      canvas,
      opticalGlow,
      CARD_W,
      CARD_H,
      CARD_RADIUS
    );
    return glowCanvas;
  }

  return canvas;
}

/**
 * Renders a single 600x840 full-bleed collector card PNG Buffer matching the web studio 1:1.
 */
export async function renderSingleCardPng(options: RenderNodeCardOptions): Promise<Buffer> {
  await ensureSignatureFrameLoaded(options.card.cosmetics.frame);
  const canvas = renderCardToCanvas(options);
  return await canvas.encode("png");
}

export interface RenderFrameTransitionGifOptions extends RenderNodeCardOptions {
  fromFrame: FrameId;
  toFrame: FrameId;
  mode: FrameTransitionMode;
  frameCount?: number;
}

/**
 * Renders a smooth, lightweight animated GIF (300x420) showing a frame crossfade,
 * diagonal foil shimmer, pulsing border glow, and frame-themed particle effects
 * for Discord kframe / k!useframe previews and apply confirmations.
 */
export async function renderFrameTransitionGif(
  options: RenderFrameTransitionGifOptions
): Promise<Buffer> {
  return runPacedRender(async () => {
  const { fromFrame, toFrame, mode, card } = options;
  await Promise.all([
    ensureSignatureFrameLoaded(fromFrame),
    ensureSignatureFrameLoaded(toFrame),
  ]);
  const frameCount = Math.max(8, Math.min(20, options.frameCount ?? (mode === "apply" ? 12 : 10)));
  const effectFrameId: FrameId = mode === "remove" ? fromFrame : toFrame;

  const fromCard: OwnedCard = {
    ...card,
    cosmetics: { ...card.cosmetics, frame: fromFrame },
  };
  const toCard: OwnedCard = {
    ...card,
    cosmetics: { ...card.cosmetics, frame: toFrame },
  };

  const fromCanvas = renderCardToCanvas({ ...options, card: fromCard, timeSec: 0.4 });
  const toCanvas =
    fromFrame === toFrame
      ? fromCanvas
      : renderCardToCanvas({ ...options, card: toCard, timeSec: 1.1 });

  const stage = createCanvas(FRAME_GIF_W, FRAME_GIF_H);
  const ctx = stage.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const scaleX = FRAME_GIF_W / CARD_W;
  const scaleY = FRAME_GIF_H / CARD_H;
  const scaledRadius = CARD_RADIUS * scaleX;

  const renderProgressFrame = (progress: number): Uint8ClampedArray => {
    const env = computeFrameTransitionEnvelope(progress, mode);

    ctx.clearRect(0, 0, FRAME_GIF_W, FRAME_GIF_H);
    ctx.save();
    traceRoundedRect(ctx, 0, 0, FRAME_GIF_W, FRAME_GIF_H, scaledRadius);
    ctx.clip();

    if (env.frameBlend < 0.999) {
      ctx.globalAlpha = 1;
      ctx.drawImage(fromCanvas, 0, 0, FRAME_GIF_W, FRAME_GIF_H);
    }
    if (env.frameBlend > 0.001) {
      ctx.globalAlpha = env.frameBlend;
      ctx.drawImage(toCanvas, 0, 0, FRAME_GIF_W, FRAME_GIF_H);
      ctx.globalAlpha = 1;
    }

    // Draw shared glow, shimmer, lock-in flash, and particles in 600x840 card space
    ctx.save();
    ctx.scale(scaleX, scaleY);
    drawFrameTransitionOverlay(
      ctx as unknown as SharedCanvas2DContext,
      effectFrameId,
      mode,
      progress
    );
    ctx.restore();

    ctx.restore();
    return ctx.getImageData(0, 0, FRAME_GIF_W, FRAME_GIF_H).data;
  };

  // Quantize ONE shared 160-color rgb444 global palette + yield between frames to stay low-CPU on free containers
  const sampleRgba = renderProgressFrame(mode === "apply" ? 0.34 : 0.46);
  const globalPalette = quantize(sampleRgba, 160, { format: "rgb444" });
  const transparentIndex = globalPalette.length;
  globalPalette.push([0, 0, 0]);

  const gif = GIFEncoder();

  for (let i = 0; i < frameCount; i += 1) {
    const progress = frameCount <= 1 ? 1 : i / (frameCount - 1);
    const rgba = renderProgressFrame(progress);
    const indexed = applyPalette(rgba, globalPalette, "rgb444");

    for (let p = 0, byteIdx = 3; p < indexed.length; p += 1, byteIdx += 4) {
      if (rgba[byteIdx] < 128) {
        indexed[p] = transparentIndex;
      }
    }

    const isLast = i === frameCount - 1;
    const delay = isLast ? 1100 : 85;

    gif.writeFrame(indexed, FRAME_GIF_W, FRAME_GIF_H, {
      palette: i === 0 ? globalPalette : undefined,
      delay,
      repeat: 0,
      transparent: true,
      transparentIndex,
      dispose: 2,
    });
    await yieldEventLoop(14);
  }

  gif.finish();
  return Buffer.from(gif.bytes());
  });
}

/**
 * Renders a crisp 3-card horizontal spread PNG Buffer for Discord /drop embeds
 * with clear #1, #2, #3 slot headers and high-contrast [CODE] & #PRINT plaques beneath each card.
 */
export async function renderTripleDropSpreadPng(
  cards: readonly RenderNodeCardOptions[]
): Promise<Buffer> {
  await Promise.all(cards.map((item) => ensureSignatureFrameLoaded(item.card.cosmetics.frame)));
  const count = Math.max(1, cards.length);
  const scale = 0.72; // 432x605 per card -> crisp 1384x768 spread clearly readable in Discord previews
  const drawW = Math.round(CARD_W * scale);
  const drawH = Math.round(CARD_H * scale);
  const gap = 24;
  const padX = 24;
  const topPad = 60;
  const plaqueGap = 14;
  const plaqueH = 68;
  const bottomPad = plaqueGap + plaqueH + 20;

  const totalW = padX * 2 + drawW * count + gap * (count - 1);
  const totalH = topPad + drawH + bottomPad;

  const spread = createCanvas(totalW, totalH);
  const ctx = spread.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Transparent outer margin so Discord dark/light themes frame the 3 cards cleanly
  ctx.clearRect(0, 0, totalW, totalH);

  for (let i = 0; i < cards.length; i++) {
    if (i > 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    const item = cards[i];
    const cardCanvas = renderCardToCanvas(item);
    const dx = padX + i * (drawW + gap);
    const dy = topPad;
    const printTier = getPrintTier(item.card.printNumber);
    const og = isOgCode(item.card.code);

    // Subtle elevation shadow beneath each card
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    traceRoundedRect(ctx, dx, dy, drawW, drawH, Math.round(CARD_RADIUS * scale));
    ctx.fillStyle = "#0B0C11";
    ctx.fill();
    ctx.restore();

    ctx.drawImage(cardCanvas, dx, dy, drawW, drawH);

    // Large, readable slot badge above each card matching Claim #1 / #2 / #3 buttons
    const pillW = 104;
    const pillH = 38;
    const pillX = Math.round(dx + (drawW - pillW) / 2);
    const pillY = 11;

    ctx.save();
    traceRoundedRect(ctx, pillX, pillY, pillW, pillH, 19);
    ctx.fillStyle = "rgba(17, 20, 28, 0.96)";
    ctx.fill();
    ctx.strokeStyle =
      printTier === "gold" || item.card.stars === 5
        ? "rgba(245, 196, 69, 0.9)"
        : "rgba(224, 79, 95, 0.85)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `700 22px ${FONT_MONO}`;
    ctx.fillStyle = "#F8FAFE";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`#${i + 1}`, pillX + pillW / 2, pillY + pillH / 2 + 1);
    ctx.restore();

    // High-contrast Drop Plaque directly below each card so [CODE] and #PRINT are unmistakable in Discord
    const plaqueY = dy + drawH + plaqueGap;
    ctx.save();
    traceRoundedRect(ctx, dx, plaqueY, drawW, plaqueH, 14);
    ctx.fillStyle = "rgba(14, 17, 25, 0.96)";
    ctx.fill();
    ctx.strokeStyle =
      printTier === "gold"
        ? "rgba(245, 196, 69, 0.82)"
        : printTier === "silver"
          ? "rgba(214, 224, 240, 0.52)"
          : "rgba(56, 66, 92, 0.9)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const codeLabel = `[${item.card.code.toUpperCase()}]`;
    const printLabel = `#${item.card.printNumber}`;
    const centerY = plaqueY + plaqueH / 2 + 1;

    ctx.textBaseline = "middle";
    ctx.font = `700 30px ${FONT_MONO}`;
    ctx.textAlign = "left";
    ctx.fillStyle = og ? "#FFE27A" : "#F5F8FF";
    ctx.fillText(codeLabel, dx + 22, centerY);

    ctx.font = `700 32px ${FONT_MONO}`;
    ctx.textAlign = "right";
    if (printTier === "gold") {
      ctx.fillStyle = "#FFD86B";
    } else if (printTier === "silver") {
      ctx.fillStyle = "#E6EEFA";
    } else {
      ctx.fillStyle = "#C9D3E6";
    }
    ctx.fillText(printLabel, dx + drawW - 22, centerY);
    ctx.restore();
  }

  return await spread.encode("png");
}
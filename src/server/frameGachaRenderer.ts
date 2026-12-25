import { type Canvas, type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import fs from "node:fs";
import path from "node:path";
import { type FrameId, getFrameById } from "../web/data/cosmetics";
import {
  FRAME_RARITY_LABELS,
  FRAME_RELICS,
  type FrameRarityBand,
  type FrameRelicDef,
  type FrameRelicId,
} from "../web/engine/frameGacha";
import { runPacedRender } from "./renderCpuGuard";

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const FONT_DISPLAY = '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif';
const FONT_MONO = '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';

export const RELIC_SHOP_GIF_W = 820;
export const RELIC_SHOP_GIF_H = 370;
export const RELIC_REVEAL_GIF_W = 400;
export const RELIC_REVEAL_GIF_H = 500;

const relicIconCache = new Map<FrameRelicId, Image | null>();
const frameOverlayCache = new Map<string, Image | null>();
let cachedShopShowcaseGif: Buffer | null = null;

// ===========================================================================
// PRE-BAKED PERIODIC 128×128 FLUID TURBULENCE TABLES (100% SEAMLESS LOOP)
// ===========================================================================

const TILE_SIZE = 128;
const TILE_MASK = TILE_SIZE - 1;

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  // Quintic smoothstep for zero grid crease artifacts
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function buildPeriodicTile(
  octaves: Array<{ period: number; weight: number; seed: number; ridged?: boolean }>
): Float32Array {
  const out = new Float32Array(TILE_SIZE * TILE_SIZE);
  let totalWeight = 0;
  for (const o of octaves) totalWeight += o.weight;

  for (let y = 0; y < TILE_SIZE; y++) {
    const v = y / TILE_SIZE;
    for (let x = 0; x < TILE_SIZE; x++) {
      const u = x / TILE_SIZE;
      let sum = 0;
      for (const o of octaves) {
        let n = periodicValueNoise(u, v, o.period, o.seed);
        if (o.ridged) {
          n = 1 - Math.abs(n * 2 - 1);
          n = n * n;
        }
        sum += n * o.weight;
      }
      out[y * TILE_SIZE + x] = sum / totalWeight;
    }
  }
  return out;
}

// Lazy-baked periodic noise tables so module import / bot boot incurs 0% CPU!
interface SakugaNoiseTiles {
  flowX: Float32Array;
  flowY: Float32Array;
  flame: Float32Array;
  inkRidge: Float32Array;
}

let cachedSakugaTiles: SakugaNoiseTiles | null = null;

function getSakugaTiles(): SakugaNoiseTiles {
  if (cachedSakugaTiles) return cachedSakugaTiles;
  cachedSakugaTiles = {
    flowX: buildPeriodicTile([
      { period: 4, weight: 0.55, seed: 11 },
      { period: 8, weight: 0.30, seed: 23 },
      { period: 16, weight: 0.15, seed: 37 },
    ]),
    flowY: buildPeriodicTile([
      { period: 4, weight: 0.55, seed: 53 },
      { period: 8, weight: 0.30, seed: 71 },
      { period: 16, weight: 0.15, seed: 89 },
    ]),
    flame: buildPeriodicTile([
      { period: 8, weight: 0.44, seed: 101 },
      { period: 16, weight: 0.36, seed: 131 },
      { period: 32, weight: 0.20, seed: 173 },
    ]),
    inkRidge: buildPeriodicTile([
      { period: 8, weight: 0.48, seed: 211, ridged: true },
      { period: 16, weight: 0.34, seed: 241, ridged: true },
      { period: 32, weight: 0.18, seed: 277, ridged: true },
    ]),
  };
  return cachedSakugaTiles;
}

function sampleTile(tile: Float32Array, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ix0 = x0 & TILE_MASK;
  const iy0 = y0 & TILE_MASK;
  const ix1 = (ix0 + 1) & TILE_MASK;
  const iy1 = (iy0 + 1) & TILE_MASK;

  const row0 = iy0 << 7;
  const row1 = iy1 << 7;
  const a = tile[row0 + ix0];
  const b = tile[row0 + ix1];
  const c = tile[row1 + ix0];
  const d = tile[row1 + ix1];
  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// ===========================================================================
// ASSET LOADING HELPERS
// ===========================================================================

async function loadPublicRelicIcon(relicId: FrameRelicId): Promise<Image | null> {
  if (relicIconCache.has(relicId)) return relicIconCache.get(relicId) ?? null;
  try {
    const abs = path.resolve(PUBLIC_DIR, "shop", `${relicId}.png`);
    if (!fs.existsSync(abs)) {
      relicIconCache.set(relicId, null);
      return null;
    }
    const img = await loadImage(fs.readFileSync(abs));
    relicIconCache.set(relicId, img);
    return img;
  } catch {
    relicIconCache.set(relicId, null);
    return null;
  }
}

async function loadFrameOverlayOrPortrait(relPath: string): Promise<Image | null> {
  if (frameOverlayCache.has(relPath)) return frameOverlayCache.get(relPath) ?? null;
  try {
    const abs = path.resolve(PUBLIC_DIR, relPath.replace(/^\/+/, ""));
    if (!abs.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(abs)) {
      frameOverlayCache.set(relPath, null);
      return null;
    }
    const img = await loadImage(fs.readFileSync(abs));
    frameOverlayCache.set(relPath, img);
    return img;
  } catch {
    frameOverlayCache.set(relPath, null);
    return null;
  }
}

function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawFourPointSpark(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha: number
) {
  if (alpha <= 0.02 || r <= 0.4) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = clamp01(alpha);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
  ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
  ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
  ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function rectPerimeterPoint(
  x: number,
  y: number,
  w: number,
  h: number,
  u: number
): { px: number; py: number } {
  const frac = ((u % 1) + 1) % 1;
  const perim = 2 * (w + h);
  let dist = frac * perim;
  if (dist <= w) return { px: x + dist, py: y };
  dist -= w;
  if (dist <= h) return { px: x + w, py: y + dist };
  dist -= h;
  if (dist <= w) return { px: x + w - dist, py: y + h };
  dist -= w;
  return { px: x, py: y + h - dist };
}

function drawBorderTraveler(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  u: number,
  colorRgb: string,
  tailLen = 0.16
) {
  ctx.save();
  const steps = 16;
  for (let s = 0; s < steps; s++) {
    const p0 = rectPerimeterPoint(x, y, w, h, u - (s / steps) * tailLen);
    const p1 = rectPerimeterPoint(x, y, w, h, u - ((s + 1) / steps) * tailLen);
    const alpha = Math.pow(1 - s / steps, 1.65) * 0.92;
    ctx.strokeStyle = `rgba(${colorRgb}, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 2.6 * (1 - s / steps) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p0.px, p0.py);
    ctx.lineTo(p1.px, p1.py);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBookCoverShimmer(
  ctx: SKRSContext2D,
  bw: number,
  bh: number,
  phase01: number,
  tintRgba: string
) {
  ctx.save();
  roundRect(ctx, -bw * 0.37, -bh * 0.42, bw * 0.74, bh * 0.84, 6);
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";
  const sweep = -1.2 + phase01 * 2.4;
  const sx = sweep * bw;
  const g = ctx.createLinearGradient(sx - 34, -bh * 0.5, sx + 34, bh * 0.5);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.5, tintRgba);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
  ctx.restore();
}

// ===========================================================================
// FLUID SAKUGA ANIME AURA VFX SHADER (COMMON · LEGENDARY · MYTHIC)
// Directly replicates Black Clover's billowing organic ink-and-fire anime aura!
// ===========================================================================

const AURA_BUF_W = 156;
const AURA_BUF_H = 156;

interface SakugaBufferPool {
  backCanvas: Canvas;
  backCtx: SKRSContext2D;
  backImg: ReturnType<SKRSContext2D["createImageData"]>;
  frontCanvas: Canvas;
  frontCtx: SKRSContext2D;
  frontImg: ReturnType<SKRSContext2D["createImageData"]>;
}

function createSakugaBufferPool(): SakugaBufferPool {
  const backCanvas = createCanvas(AURA_BUF_W, AURA_BUF_H);
  const backCtx = backCanvas.getContext("2d");
  const backImg = backCtx.createImageData(AURA_BUF_W, AURA_BUF_H);

  const frontCanvas = createCanvas(AURA_BUF_W, AURA_BUF_H);
  const frontCtx = frontCanvas.getContext("2d");
  const frontImg = frontCtx.createImageData(AURA_BUF_W, AURA_BUF_H);

  return { backCanvas, backCtx, backImg, frontCanvas, frontCtx, frontImg };
}

/**
 * Generates BOTH the roaring behind-book sakuga flame-aura AND the subtle foreground
 * edge-licking flame tendrils in a single high-speed typed-array pass (zero GC churn!).
 */
function renderSakugaFluidAura(
  pool: SakugaBufferPool,
  relicId: FrameRelicId,
  phase01: number,
  floatNormY: number,
  intensity = 1
): void {
  const backData = pool.backImg.data;
  const frontData = pool.frontImg.data;
  const { flowX, flowY, flame, inkRidge } = getSakugaTiles();
  const W = AURA_BUF_W;
  const H = AURA_BUF_H;
  const tau = phase01 * Math.PI * 2;
  const surge = 0.5 + 0.5 * Math.sin(tau);

  // Book normalized half-size inside the aura stage (matches 2D/2.5D cover footprint)
  const bookHalfW = 0.245;
  const bookHalfH = 0.365;

  // Seamless integer-period upward scrolling speeds (100% mathematically seamless loop!)
  const tSlow = phase01 * TILE_SIZE * 1;
  const tFast = phase01 * TILE_SIZE * (relicId === "relic_common" ? 2 : 3);
  const tDetail = phase01 * TILE_SIZE * 2;
  const swayX = Math.sin(tau) * 4.5;

  for (let py = 0; py < H; py++) {
    const ny = (py / (H - 1)) * 2 - 1; // -1 (top) .. +1 (bottom)
    const relY = ny - floatNormY;

    // Dramatic upward flame lift + pointed-tip taper so top flame spires never flat-clip at the chamber roof!
    const upwardFactor = clamp01((0.55 - relY) / 1.45);
    const edgeFadeY = ny < 0 ? smoothstep(0.97, 0.62, -ny) : smoothstep(0.98, 0.76, ny);

    for (let px = 0; px < W; px++) {
      const idx = (py * W + px) << 2;
      const nx = (px / (W - 1)) * 2 - 1;
      const edgeFadeX = smoothstep(1.0, 0.78, Math.abs(nx));
      const chamberMask = edgeFadeX * edgeFadeY;

      if (chamberMask <= 0.005) {
        backData[idx + 3] = 0;
        frontData[idx + 3] = 0;
        continue;
      }

      // Signed distance to the floating Grimoire rectangle
      const dx = Math.abs(nx) - bookHalfW;
      const dy = Math.abs(relY) - bookHalfH;
      const outX = dx > 0 ? dx : 0;
      const outY = dy > 0 ? dy : 0;
      // Stretch upward vertical distance so flame tongues erupt tall above the grimoire (like Image 2!)
      const topStretch = relY < -bookHalfH ? 1.72 : relY < 0.1 ? 1.24 : 0.92;
      const distOut = Math.hypot(outX * 1.05, outY / topStretch);

      const edgeProxInside = Math.min(Math.abs(dx), Math.abs(dy));
      const isInsideBook = dx < 0 && dy < 0;

      // ANISOTROPIC SAKUGA FLAME UVs:
      // High horizontal frequency + stretched vertical axis = TALL, SHARP, SEPARATED FLAME TONGUES!
      let uBase = (nx * 0.5 + 0.5) * TILE_SIZE;
      let vBase = (ny * 0.5 + 0.5) * TILE_SIZE;

      if (relicId === "relic_legendary") {
        // Spiraling upward wind-spirit flame spires!
        uBase = uBase * 1.75 - ny * 22 + Math.sin(ny * 3.4 + tau) * 6.5;
        vBase = vBase * 0.58;
      } else if (relicId === "relic_mythic") {
        // Violent narrow vertical Anti-Magic flame & black-ink spires (exact Image 2 anatomy!)
        uBase = uBase * 1.92 + swayX * 0.45;
        vBase = vBase * 0.54;
      } else {
        // Graceful slender golden mana wisps rising off the Common tome
        uBase = uBase * 1.55 + swayX * 0.3;
        vBase = vBase * 0.68;
      }

      // Double domain-warped curl advection (organic anime licking tips & tearing smoke!)
      const qx = sampleTile(flowX, uBase * 0.62, vBase * 0.95 + tSlow) - 0.5;
      const qy = sampleTile(flowY, uBase * 0.62 + 41, vBase * 0.95 + tSlow + 23) - 0.5;

      const warpX = relicId === "relic_mythic" ? 36 : relicId === "relic_legendary" ? 32 : 18;
      const warpY = relicId === "relic_mythic" ? 26 : relicId === "relic_legendary" ? 24 : 14;
      const wu = uBase + qx * warpX;
      const wv = vBase + qy * warpY;

      // Multi-scale vertical flame tongues
      const f1 = sampleTile(flame, wu * 0.95, wv * 0.90 + tFast);
      const f2 = sampleTile(flame, wu * 1.65 - qy * 20, wv * 1.25 + tDetail + 53);
      const flameSpike = clamp01(f1 * 0.62 + f2 * 0.38);

      // Sharp ridged dark-ink core veins (creates Image 2's pitch-black liquid fire tongues!)
      const ink1 = sampleTile(inkRidge, wu * 0.95 + qy * 16, wv * 0.85 + tFast + 31);
      const ink2 = sampleTile(inkRidge, wu * 1.55 - qx * 18, wv * 1.15 + tDetail + 71);
      const inkCore = clamp01(ink1 * 0.65 + ink2 * 0.35);

      if (relicId === "relic_mythic") {
        // =================================================================
        // MYTHIC — ASTA'S FIVE-LEAF ANTI-MAGIC INFERNO (EXACT IMAGE 2!)
        // Violent rising pitch-black ink-flames rimmed in searing blood-crimson!
        // =================================================================
        // Warped flame-spire distance: high flameSpike shoots tall jagged spears far outward;
        // low flameSpike carves deep dark canyons right back toward the book!
        const spireReach = (0.14 + Math.pow(flameSpike, 1.45) * (0.46 + 0.24 * upwardFactor)) * (0.94 + 0.08 * surge) * intensity;
        const energy = clamp01((1.0 - distOut / Math.max(0.08, spireReach)) * chamberMask);

        // Glowing luminous crimson-rose energy mist pooling right at the bottom base (Image 2 floor glow!)
        const bottomGlow =
          smoothstep(0.28, 0.88, ny) *
          smoothstep(0.92, 0.14, Math.abs(nx)) *
          (0.35 + 0.65 * f1) *
          chamberMask;

        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;

        if (energy > 0.06) {
          // Outer smoldering dark crimson -> blazing scarlet-red fire rim (TRUE crimson, NOT bubblegum pink!)
          const fireBand = smoothstep(0.06, 0.42, energy);
          const hotEdge = Math.exp(-Math.pow((energy - 0.30) / 0.11, 2));

          r = 95 + 160 * fireBand;
          g = 2 + 16 * fireBand + 34 * hotEdge;
          b = 8 + 20 * fireBand + 26 * hotEdge;

          // SIGNATURE IMAGE 2 PITCH-BLACK LIQUID ANTI-MAGIC FLAMES!
          // Wide, bold pitch-black vertical flame columns & tearing black shadows INSIDE the blazing crimson!
          const blackTongue =
            smoothstep(0.36, 0.62, inkCore * 0.72 + (1 - f2) * 0.38) *
            smoothstep(0.18, 0.56, energy);
          // Even deep near the upper/side billows, preserve dramatic black smoke silhouettes outlined in red!
          const upperBlackSmoke =
            smoothstep(0.32, 0.68, f1) *
            smoothstep(0.24, 0.66, energy) *
            (0.45 + 0.55 * upwardFactor) *
            smoothstep(0.38, 0.64, ink1);
          const totalInk = clamp01(Math.max(blackTongue, upperBlackSmoke) * 1.15);

          r = r * (1 - totalInk * 0.97) + 5 * totalInk;
          g = g * (1 - totalInk * 0.99) + 1 * totalInk;
          b = b * (1 - totalInk * 0.96) + 4 * totalInk;

          // Searing scarlet-crimson core ignition tightly hugging the book's edge (making the book blaze!)
          const bookRim = Math.exp(-(distOut * distOut) / 0.0045) * (0.6 + 0.4 * f2);
          r = Math.min(255, r + bookRim * 245);
          g = Math.min(255, g + bookRim * 28);
          b = Math.min(255, b + bookRim * 36);

          // Razor-crisp anime cel crimson edge along the outer perimeter of the black tongues
          const celRim = Math.exp(-Math.pow((totalInk - 0.52) / 0.14, 2)) * smoothstep(0.18, 0.5, energy);
          r = Math.min(255, r + celRim * 210);
          g = Math.min(255, g + celRim * 14);
          b = Math.min(255, b + celRim * 24);

          a = clamp01(smoothstep(0.06, 0.24, energy) * 0.98);
        }

        if (bottomGlow > 0.04) {
          const bm = bottomGlow * 0.52;
          r = Math.min(255, r + bm * 238);
          g = Math.min(255, g + bm * 28);
          b = Math.min(255, b + bm * 74);
          a = Math.min(1, a + bm * 0.58);
        }

        backData[idx] = r | 0;
        backData[idx + 1] = g | 0;
        backData[idx + 2] = b | 0;
        backData[idx + 3] = (a * 255) | 0;

        // FOREGROUND EDGE-LICK PASS: jagged black-and-crimson fire licks curling over ONLY the outer border of the book!
        const cloverSafe = smoothstep(0.19, 0.33, Math.hypot(nx, relY + 0.02));
        const edgeBand = isInsideBook
          ? smoothstep(0.105, 0.0, edgeProxInside) * cloverSafe
          : smoothstep(0.15, 0.0, distOut);
        const fgTongue = smoothstep(0.54, 0.78, flameSpike * 0.65 + inkCore * 0.50) * edgeBand * chamberMask;
        if (fgTongue > 0.06) {
          const isBlackCore = inkCore > 0.52;
          frontData[idx] = isBlackCore ? 8 : 255;
          frontData[idx + 1] = isBlackCore ? 1 : 22;
          frontData[idx + 2] = isBlackCore ? 4 : 38;
          frontData[idx + 3] = (clamp01(fgTongue * (isBlackCore ? 0.92 : 0.76)) * 255) | 0;
        } else {
          frontData[idx + 3] = 0;
        }
      } else if (relicId === "relic_legendary") {
        // =================================================================
        // LEGENDARY — YUNO'S FOUR-LEAF EMERALD WIND SPIRIT SAKUGA AURA!
        // Tall, jagged, spiraling emerald-jade & solar-gold anime wind flames!
        // =================================================================
        const spireReach = (0.12 + Math.pow(flameSpike, 1.48) * (0.42 + 0.22 * upwardFactor)) * (0.94 + 0.08 * surge) * intensity;
        const energy = clamp01((1.0 - distOut / Math.max(0.08, spireReach)) * chamberMask);

        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;

        if (energy > 0.07) {
          const mid = smoothstep(0.07, 0.48, energy);
          const hot = smoothstep(0.52, 0.94, energy);

          // Deep viridian -> electric emerald -> incandescent chartreuse-gold crests!
          r = 4 + 54 * mid + 184 * hot;
          g = 68 + 168 * mid + 19 * hot;
          b = 34 + 86 * mid + 72 * hot;

          // Deep forest-emerald dark wind pockets carved INSIDE the emerald flames (same anime cel depth as Image 2!)
          const darkWind =
            smoothstep(0.42, 0.68, inkCore * 0.75 + (1 - f2) * 0.35) *
            smoothstep(0.20, 0.62, energy);
          r = r * (1 - darkWind * 0.88) + 2 * darkWind;
          g = g * (1 - darkWind * 0.78) + 34 * darkWind;
          b = b * (1 - darkWind * 0.80) + 18 * darkWind;

          // Razor-bright gold-emerald cel rim outlining the dark wind currents
          const celRim = Math.exp(-Math.pow((darkWind - 0.48) / 0.14, 2)) * smoothstep(0.18, 0.55, energy);
          r = Math.min(255, r + celRim * 145);
          g = Math.min(255, g + celRim * 225);
          b = Math.min(255, b + celRim * 110);

          // Hot emerald-gold ignition hugging the Four-Leaf Grimoire's outer rim
          const bookRim = Math.exp(-(distOut * distOut) / 0.0045) * (0.55 + 0.45 * f2);
          r = Math.min(255, r + bookRim * 165);
          g = Math.min(255, g + bookRim * 245);
          b = Math.min(255, b + bookRim * 112);

          a = clamp01(smoothstep(0.07, 0.26, energy) * 0.96);
        }

        const bottomGlow =
          smoothstep(0.32, 0.9, ny) *
          smoothstep(0.92, 0.16, Math.abs(nx)) *
          (0.35 + 0.65 * f1) *
          chamberMask;
        if (bottomGlow > 0.05) {
          const bm = bottomGlow * 0.38;
          r = Math.min(255, r + bm * 124);
          g = Math.min(255, g + bm * 245);
          b = Math.min(255, b + bm * 148);
          a = Math.min(1, a + bm * 0.46);
        }

        backData[idx] = r | 0;
        backData[idx + 1] = g | 0;
        backData[idx + 2] = b | 0;
        backData[idx + 3] = (a * 255) | 0;

        // Subtle foreground emerald-gold wind wisps licking ONLY the outer border (Four-Leaf Clover 100% untouched!)
        const cloverSafe = smoothstep(0.20, 0.34, Math.hypot(nx, relY));
        const edgeBand = isInsideBook
          ? smoothstep(0.09, 0.0, edgeProxInside) * cloverSafe
          : smoothstep(0.14, 0.0, distOut);
        const fgWind = smoothstep(0.58, 0.82, flameSpike * 0.72 + inkCore * 0.36) * edgeBand * chamberMask;
        if (fgWind > 0.07) {
          frontData[idx] = 178;
          frontData[idx + 1] = 255;
          frontData[idx + 2] = 186;
          frontData[idx + 3] = (clamp01(fgWind * 0.68) * 255) | 0;
        } else {
          frontData[idx + 3] = 0;
        }
      } else {
        // =================================================================
        // COMMON — TWIN-CRESCENT GOLD GRIMOIRE (REFINED RISING GOLD WISPS!)
        // =================================================================
        const spireReach = (0.07 + Math.pow(flameSpike, 1.55) * (0.24 + 0.14 * upwardFactor)) * (0.95 + 0.06 * surge) * intensity;
        const energy = clamp01((1.0 - distOut / Math.max(0.06, spireReach)) * chamberMask);

        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;

        if (energy > 0.09) {
          const mid = smoothstep(0.09, 0.56, energy);
          const hot = smoothstep(0.58, 0.95, energy);
          r = 138 + 104 * mid + 13 * hot;
          g = 86 + 104 * mid + 46 * hot;
          b = 20 + 48 * mid + 88 * hot;
          a = clamp01(smoothstep(0.09, 0.36, energy) * 0.80);
        }

        backData[idx] = r | 0;
        backData[idx + 1] = g | 0;
        backData[idx + 2] = b | 0;
        backData[idx + 3] = (a * 255) | 0;
        frontData[idx + 3] = 0;
      }
    }
  }

  pool.backCtx.putImageData(pool.backImg, 0, 0);
  pool.frontCtx.putImageData(pool.frontImg, 0, 0);
}

// ===========================================================================
// BLACK CLOVER 2D/2.5D GRIMOIRE SAKUGA STAGE CHOREOGRAPHY
// ===========================================================================

interface RelicStageGeometry {
  cx: number;
  cy: number;
  stageW: number;
  stageH: number;
  iconSize: number;
}

function drawSakugaGrimoireStage(
  ctx: SKRSContext2D,
  pool: SakugaBufferPool,
  relicId: FrameRelicId,
  icon: Image | null,
  g: RelicStageGeometry,
  phase01: number,
  intensity = 1
) {
  const tau = phase01 * Math.PI * 2;
  const surge = 0.5 + 0.5 * Math.sin(tau);
  const floatPx =
    Math.sin(tau) * (relicId === "relic_mythic" ? 5.0 : relicId === "relic_legendary" ? 4.4 : 3.6) * intensity;
  const floatNormY = (floatPx / g.stageH) * 2;
  const breatheTilt = Math.sin(tau) * (relicId === "relic_mythic" ? 0.018 : 0.014) * intensity;
  const breatheScale = 1 + Math.sin(tau) * (relicId === "relic_mythic" ? 0.016 : 0.012) * intensity;

  const bh = g.iconSize;
  const bw = Math.round(bh * (420 / 520));

  // 1. Render per-pixel Domain-Warped Fluid Sakuga Aura (back + foreground edge-lick passes)
  renderSakugaFluidAura(pool, relicId, phase01, floatNormY, intensity);

  // 2. Composite roaring BACK fluid sakuga aura cleanly across the stage
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    pool.backCanvas,
    g.cx - g.stageW / 2,
    g.cy - g.stageH / 2,
    g.stageW,
    g.stageH
  );
  ctx.restore();

  // 3. Draw crisp 2D/2.5D anime illustrated Grimoire (zero boxy 3D brick, zero muddy lines crossing cover!)
  if (icon) {
    ctx.save();
    ctx.translate(g.cx, g.cy + floatPx);
    ctx.rotate(breatheTilt);
    ctx.scale(breatheScale, breatheScale);

    // Subtle colored backlight bleed hugging the exact silhouette
    ctx.shadowColor =
      relicId === "relic_mythic"
        ? "rgba(245, 16, 36, 0.95)"
        : relicId === "relic_legendary"
          ? "rgba(38, 240, 128, 0.85)"
          : "rgba(242, 194, 96, 0.50)";
    ctx.shadowBlur = relicId === "relic_mythic" ? 26 : relicId === "relic_legendary" ? 22 : 14;
    ctx.drawImage(icon, -bw / 2, -bh / 2, bw, bh);
    ctx.shadowBlur = 0;

    // Clean diagonal anime specular gleam sweeping across the cover
    const shimmerColor =
      relicId === "relic_mythic"
        ? "rgba(255, 62, 82, 0.24)"
        : relicId === "relic_legendary"
          ? "rgba(228, 255, 186, 0.26)"
          : "rgba(255, 234, 168, 0.24)";
    drawBookCoverShimmer(ctx, bw, bh, phase01, shimmerColor);
    ctx.restore();
  }

  // 4. Composite subtle FOREGROUND flame/ink edge-lick tendrils so book sits INSIDE the aura!
  if (relicId !== "relic_common") {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      pool.frontCanvas,
      g.cx - g.stageW / 2,
      g.cy - g.stageH / 2,
      g.stageW,
      g.stageH
    );
    ctx.restore();
  }

  // 5. Tier-specific fine rising sakuga embers & wind motes (strictly orbiting OUTSIDE the central emblem!)
  if (relicId === "relic_legendary") {
    // Ascending luminous emerald & solar-gold wind mana sparks swirling OUTSIDE the cover
    for (let i = 0; i < 14; i++) {
      const p = (phase01 + i / 14) % 1;
      const alpha = Math.sin(p * Math.PI) * 0.95;
      const side = i % 2 === 0 ? -1 : 1;
      const offsetOut = bw * 0.52 + (i % 4) * 10 + Math.sin(p * Math.PI * 2 + i) * 10;
      const mx = g.cx + side * offsetOut;
      const my = g.cy + g.stageH * 0.44 - p * (g.stageH * 0.88);
      drawFourPointSpark(
        ctx,
        mx,
        my,
        2.3 + (i % 3) * 1.1,
        i % 3 === 0 ? "#FFF8B8" : i % 3 === 1 ? "#7CFFAE" : "#FFFFFF",
        alpha
      );
    }
  } else if (relicId === "relic_mythic") {
    // Rising crimson anime fire-embers & tiny solid ash streaks drifting along the flame flanks!
    for (let i = 0; i < 16; i++) {
      const p = (phase01 + i / 16) % 1;
      const alpha = Math.sin(p * Math.PI) * (0.78 + 0.22 * surge);
      const side = i % 2 === 0 ? -1 : 1;
      const offsetOut = bw * 0.48 + (i % 4) * 11 + Math.sin(p * Math.PI * 3 + i * 1.7) * 12;
      const ex = g.cx + side * offsetOut;
      const ey = g.cy + g.stageH * 0.46 - p * (g.stageH * 0.92);
      if (i % 3 === 0) {
        // Tapered rising incandescent scarlet flame-wisp streak (ZERO hollow ovals!)
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(Math.sin(p * Math.PI * 2 + i) * 0.22);
        ctx.globalAlpha = alpha * 0.92;
        const wg = ctx.createLinearGradient(0, -6, 0, 6);
        wg.addColorStop(0, "rgba(255, 190, 170, 0.95)");
        wg.addColorStop(0.5, "rgba(255, 24, 48, 0.90)");
        wg.addColorStop(1, "rgba(12, 0, 4, 0)");
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.quadraticCurveTo(2.4, 0, 0, 6.5);
        ctx.quadraticCurveTo(-2.4, 0, 0, -6.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        drawFourPointSpark(
          ctx,
          ex,
          ey,
          2.0 + (i % 3) * 1.0,
          i % 2 === 0 ? "#FF1E3C" : "#FF96A6",
          alpha
        );
      }
    }
  } else {
    // Common: gentle rising champagne-gold mana motes flanking the tome
    for (let i = 0; i < 8; i++) {
      const p = (phase01 + i / 8) % 1;
      const alpha = Math.sin(p * Math.PI) * 0.82;
      const side = i % 2 === 0 ? -1 : 1;
      const mx = g.cx + side * (bw * 0.48 + (i % 3) * 9) + Math.sin(p * Math.PI * 2 + i) * 6;
      const my = g.cy + g.stageH * 0.40 - p * (g.stageH * 0.80);
      drawFourPointSpark(ctx, mx, my, 2.1 + (i % 3) * 0.9, i % 2 === 0 ? "#FFE8A3" : "#EAB952", alpha);
    }
  }
}

const RELIC_SHOWCASE_BUNDLED_PATH = path.resolve(PUBLIC_DIR, "shop", "relics-showcase-v2.gif");
const RELIC_SHOWCASE_DISK_CACHE = path.resolve(process.cwd(), "data", "relics-showcase-v2.gif");
const yieldGifCpu = () => new Promise<void>((resolve) => setTimeout(resolve, 22));

/**
 * Renders a seamlessly looping Black Clover Grimoire Collector's Showcase animated GIF (820x370, 14 frames)
 * with 2D/2.5D illustrated Grimoires and real-time domain-warped fluid sakuga anime aura VFX.
 * Checks pre-baked bundled asset first so restarts & kshop calls incur 0% CPU!
 */
export async function renderFrameRelicsShopShowcaseGif(
  options: { forceRegenerate?: boolean; frameCount?: number } = {}
): Promise<Buffer> {
  if (cachedShopShowcaseGif && !options.forceRegenerate && !options.frameCount) {
    return cachedShopShowcaseGif;
  }
  if (!options.forceRegenerate && !options.frameCount) {
    for (const candidate of [RELIC_SHOWCASE_BUNDLED_PATH, RELIC_SHOWCASE_DISK_CACHE]) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const diskBuf = fs.readFileSync(candidate);
        if (diskBuf.length > 1024) {
          cachedShopShowcaseGif = diskBuf;
          return diskBuf;
        }
      } catch {
        // Try next candidate
      }
    }
  }

  const icons = await Promise.all(FRAME_RELICS.map((r) => loadPublicRelicIcon(r.id)));
  const W = RELIC_SHOP_GIF_W;
  const H = RELIC_SHOP_GIF_H;
  const frameCount = Math.max(10, Math.min(28, options.frameCount ?? 14));

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const auraPool = createSakugaBufferPool();

  const cardW = 248;
  const cardH = 304;
  const gap = 16;
  const startX = Math.round((W - (cardW * 3 + gap * 2)) / 2);
  const cardY = 48;

  const drawFrameAt = (phase01: number): Uint8ClampedArray => {
    const tau = phase01 * Math.PI * 2;
    const pulse = 0.5 + 0.5 * Math.sin(tau);

    // 1. Deep Obsidian Grimoire Gallery Surround
    ctx.fillStyle = "#060509";
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(218, 178, 96, 0.14)";
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, W - 16, H - 16);

    // Top gallery editorial header
    ctx.fillStyle = "#E11D38";
    ctx.fillRect(startX, 17, 9, 13);
    ctx.font = `800 13.5px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#F5F0E4";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("KAGERA  //  GRIMOIRE FRAME RELICS", startX + 16, 24);

    ctx.fillStyle = `rgba(225, 29, 56, ${(0.55 + 0.45 * pulse).toFixed(3)})`;
    ctx.fillRect(W - startX - 162, 21, 6, 6);
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.fillStyle = "rgba(242, 236, 224, 0.76)";
    ctx.textAlign = "right";
    ctx.fillText("LIVE DYNAMIC SCARCITY", W - startX, 24);

    ctx.strokeStyle = "rgba(242, 236, 224, 0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(startX, 39);
    ctx.lineTo(W - startX, 39);
    ctx.stroke();

    // 2. Render each of the 3 Grimoire Chambers
    FRAME_RELICS.forEach((relic, idx) => {
      const x = startX + idx * (cardW + gap);
      const y = cardY;
      const footH = 60;
      const stageH = cardH - footH;
      const cx = x + cardW / 2;
      const cy = y + stageH / 2 + 8;
      const iconSize = 152;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cardW, cardH);
      ctx.clip();

      // Deep pitch-obsidian stage so fluid anime sakuga flames blaze with maximum anime contrast!
      const bgGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, cardW * 0.85);
      if (relic.id === "relic_common") {
        bgGrad.addColorStop(0, "#19120B");
        bgGrad.addColorStop(0.7, "#0B0806");
        bgGrad.addColorStop(1, "#060505");
      } else if (relic.id === "relic_legendary") {
        bgGrad.addColorStop(0, "#072014");
        bgGrad.addColorStop(0.65, "#030D08");
        bgGrad.addColorStop(1, "#020604");
      } else {
        bgGrad.addColorStop(0, "#1C0208");
        bgGrad.addColorStop(0.6, "#090003");
        bgGrad.addColorStop(1, "#030001");
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(x, y, cardW, cardH);

      // FLUID SAKUGA ANIME AURA + 2D/2.5D ILLUSTRATED GRIMOIRE
      drawSakugaGrimoireStage(
        ctx,
        auraPool,
        relic.id,
        icons[idx],
        { cx, cy, stageW: cardW, stageH: stageH + 8, iconSize },
        phase01,
        1
      );

      // Top Tier Stamp Badge (clean translucent obsidian backing so flames peek gracefully behind it)
      const badgeW = 90;
      const badgeH = 18;
      const badgeX = x + 10;
      const badgeY = y + 10;
      ctx.fillStyle = "rgba(8, 7, 11, 0.82)";
      ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
      ctx.strokeStyle =
        relic.id === "relic_common"
          ? "#D8AC56"
          : relic.id === "relic_legendary"
            ? "#34D399"
            : "#FF244C";
      ctx.lineWidth = 1.1;
      ctx.strokeRect(badgeX + 0.5, badgeY + 0.5, badgeW - 1, badgeH - 1);

      ctx.font = `800 9.5px ${FONT_MONO}`;
      ctx.fillStyle =
        relic.id === "relic_common"
          ? "#F6DBA0"
          : relic.id === "relic_legendary"
            ? "#A7F3D0"
            : "#FF9EB0";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(relic.tierLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

      // Top-right Grimoire Classification
      ctx.font = `700 9.5px ${FONT_MONO}`;
      ctx.fillStyle =
        relic.id === "relic_common"
          ? "rgba(236, 202, 130, 0.78)"
          : relic.id === "relic_legendary"
            ? "rgba(154, 255, 198, 0.86)"
            : "rgba(255, 136, 158, 0.90)";
      ctx.textAlign = "right";
      ctx.fillText(
        relic.id === "relic_common" ? "I · TOME" : relic.id === "relic_legendary" ? "II · 4-LEAF" : "III · 5-LEAF",
        x + cardW - 10,
        badgeY + badgeH / 2 + 0.5
      );

      // Bottom Obsidian Nameplate Bar
      const footY = y + cardH - footH;
      ctx.fillStyle = "#0B0A0F";
      ctx.fillRect(x, footY, cardW, footH);

      ctx.fillStyle =
        relic.id === "relic_common"
          ? "#D8AC56"
          : relic.id === "relic_legendary"
            ? "#10B981"
            : "#E11D3F";
      ctx.fillRect(x, footY, cardW, 2.5);

      ctx.font = `800 15px ${FONT_DISPLAY}`;
      ctx.fillStyle = "#F6F2E8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(relic.name.toUpperCase(), cx, footY + 21);

      const costText =
        relic.cost.slug === "gold"
          ? `${relic.cost.quantity.toLocaleString("en-US")} GOLD`
          : `${relic.cost.quantity.toLocaleString("en-US")} GEMS`;
      ctx.font = `800 10.5px ${FONT_MONO}`;
      ctx.fillStyle =
        relic.id === "relic_common"
          ? "#EBC36A"
          : relic.id === "relic_legendary"
            ? "#6EE7B7"
            : "#FF6B86";
      ctx.fillText(`✦  ${costText}  ✦`, cx, footY + 43);

      ctx.restore();

      // Exterior chamber frame border
      ctx.strokeStyle =
        relic.id === "relic_common"
          ? "rgba(216, 172, 86, 0.42)"
          : relic.id === "relic_legendary"
            ? "rgba(52, 211, 153, 0.65)"
            : "rgba(255, 36, 76, 0.85)";
      ctx.lineWidth = relic.id === "relic_mythic" ? 1.8 : 1.3;
      ctx.strokeRect(x, y, cardW, cardH);

      // Smooth magical energy border travelers hugging each Grimoire chamber
      if (relic.id === "relic_common") {
        drawBorderTraveler(ctx, x, y, cardW, cardH, phase01, "232, 188, 96", 0.14);
      } else if (relic.id === "relic_legendary") {
        drawBorderTraveler(ctx, x, y, cardW, cardH, phase01, "52, 238, 148", 0.18);
        drawBorderTraveler(ctx, x, y, cardW, cardH, (phase01 + 0.5) % 1, "246, 224, 108", 0.14);
      } else {
        drawBorderTraveler(ctx, x, y, cardW, cardH, phase01, "255, 24, 68", 0.22);
        drawBorderTraveler(ctx, x, y, cardW, cardH, (phase01 + 0.5) % 1, "178, 12, 42", 0.18);
      }
    });

    return ctx.getImageData(0, 0, W, H).data;
  };

  // Sample 2 evenly spaced loop phases with fast rgb444 quantization to keep CPU low on free containers
  const s0 = drawFrameAt(0);
  await yieldGifCpu();
  const s1 = drawFrameAt(0.5);
  await yieldGifCpu();
  const combined = new Uint8ClampedArray(s0.length * 2);
  combined.set(s0, 0);
  combined.set(s1, s0.length);
  const palette = quantize(combined, 192, { format: "rgb444" });

  const gif = GIFEncoder();
  for (let i = 0; i < frameCount; i++) {
    const rgba = drawFrameAt(i / frameCount);
    const indexed = applyPalette(rgba, palette, "rgb444");
    gif.writeFrame(indexed, W, H, {
      palette: i === 0 ? palette : undefined,
      delay: 95,
      repeat: 0,
    });
    await yieldGifCpu();
  }

  gif.finish();
  const out = Buffer.from(gif.bytes());
  if (!options.frameCount) {
    cachedShopShowcaseGif = out;
    try {
      fs.mkdirSync(path.dirname(RELIC_SHOWCASE_DISK_CACHE), { recursive: true });
      fs.writeFileSync(RELIC_SHOWCASE_DISK_CACHE, out);
    } catch {
      // Non-fatal if disk cache dir is read-only
    }
  }
  return out;
}

export function clearRelicShowcaseCache(): void {
  cachedShopShowcaseGif = null;
  relicIconCache.clear();
}

const BAND_COLORS: Record<FrameRarityBand, string> = {
  standard: "#D8AC56",
  refined: "#E8C568",
  signature: "#34D399",
  crown_mythic: "#F5C84C",
  sovereign_1of1: "#FF244C",
};

/**
 * Renders a Grimoire Awakening → Frame Reveal animated GIF (400x500, 22 frames):
 * Opens with the invoked 2D/2.5D Black Clover Grimoire blazing inside a roaring sakuga fluid aura
 * → dramatic energy flash → unveils the won Collector Frame.
 */
export async function renderRelicInvocationRevealGif(input: {
  relic: FrameRelicDef;
  frameId: FrameId;
  band: FrameRarityBand;
  chancePct: number;
  frameCount?: number;
}): Promise<Buffer> {
  return runPacedRender(async () => {
  const { relic, frameId, band, chancePct } = input;
  const frameMeta = getFrameById(frameId);
  const relicIcon = await loadPublicRelicIcon(relic.id);
  const frameOverlay = frameMeta.overlayUrl
    ? await loadFrameOverlayOrPortrait(frameMeta.overlayUrl)
    : null;
  const samplePortrait = await loadFrameOverlayOrPortrait("/portraits/gojo.png");

  const W = RELIC_REVEAL_GIF_W;
  const H = RELIC_REVEAL_GIF_H;
  const frameCount = Math.max(8, Math.min(20, input.frameCount ?? 10));
  const bandColor = BAND_COLORS[band];

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const auraPool = createSakugaBufferPool();

  const drawStep = (idx: number): Uint8ClampedArray => {
    const p = idx / Math.max(1, frameCount - 1);
    const tau = p * Math.PI * 2;

    if (p < 0.46) {
      // Phase 1: Pitch-obsidian chamber with accelerating fluid sakuga Grimoire aura
      const bg = ctx.createRadialGradient(W / 2, H * 0.46, 14, W / 2, H * 0.46, W * 0.85);
      if (relic.id === "relic_common") {
        bg.addColorStop(0, "#1D140B");
        bg.addColorStop(1, "#060504");
      } else if (relic.id === "relic_legendary") {
        bg.addColorStop(0, "#082416");
        bg.addColorStop(1, "#020704");
      } else {
        bg.addColorStop(0, "#24020B");
        bg.addColorStop(1, "#040001");
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const charge = p / 0.46;
      const accelPhase = (charge * charge * 1.6) % 1;
      const scale = 1 + charge * 0.14;
      const jitter = charge > 0.62 ? Math.sin(idx * 27) * (charge - 0.62) * 8 : 0;

      ctx.save();
      ctx.translate(W / 2 + jitter, H * 0.46);
      ctx.scale(scale, scale);
      ctx.translate(-W / 2, -H * 0.46);
      drawSakugaGrimoireStage(
        ctx,
        auraPool,
        relic.id,
        relicIcon,
        { cx: W / 2, cy: H * 0.46, stageW: 340, stageH: 340, iconSize: 196 },
        accelPhase,
        1 + charge * 0.5
      );
      ctx.restore();
    } else {
      // Phase 2: Obsidian Vault unveiling the unlocked Collector Frame
      ctx.fillStyle = "#08070C";
      ctx.fillRect(0, 0, W, H);

      const revealP = Math.min(1, (p - 0.46) / 0.54);
      const easeOut = 1 - Math.pow(1 - revealP, 3);
      const cardW = 224;
      const cardH = Math.round((cardW * 840) / 600);
      const scale = 0.85 + 0.15 * easeOut;
      const cx = (W - cardW) / 2;
      const cy = 62;

      // Subtle radiant backdrop bloom matching won rarity band
      const halo = ctx.createRadialGradient(W / 2, cy + cardH / 2, 24, W / 2, cy + cardH / 2, 210);
      halo.addColorStop(0, `${bandColor}48`);
      halo.addColorStop(0.6, `${bandColor}18`);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(W / 2, cy + cardH / 2);
      ctx.scale(scale, scale);
      ctx.translate(-W / 2, -(cy + cardH / 2));

      roundRect(ctx, cx, cy, cardW, cardH, 10);
      ctx.save();
      ctx.clip();
      ctx.fillStyle = "#14131A";
      ctx.fillRect(cx, cy, cardW, cardH);
      if (samplePortrait) {
        ctx.globalAlpha = 0.34;
        ctx.drawImage(samplePortrait, cx, cy, cardW, cardH);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      roundRect(ctx, cx, cy, cardW, cardH, 10);
      ctx.strokeStyle = bandColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (frameOverlay) {
        ctx.drawImage(frameOverlay, cx, cy, cardW, cardH);
      } else {
        roundRect(ctx, cx + 10, cy + 10, cardW - 20, cardH - 20, 8);
        ctx.strokeStyle = bandColor;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = `800 18px ${FONT_DISPLAY}`;
        ctx.fillStyle = "#F3ECE0";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(frameMeta.name.toUpperCase(), W / 2, cy + cardH / 2, cardW - 32);
      }

      for (let i = 0; i < 8; i++) {
        const a = tau + (i * Math.PI) / 4;
        const sx = W / 2 + Math.cos(a) * 144;
        const sy = cy + cardH / 2 + Math.sin(a) * 168;
        drawFourPointSpark(ctx, sx, sy, 4.5 + (i % 2) * 2.2, i % 2 === 0 ? bandColor : "#FFFFFF", 0.92);
      }
      ctx.restore();
    }

    // Dramatic sakuga burst flash at p = 0.46
    const flashDist = Math.abs(p - 0.46);
    if (flashDist < 0.14) {
      const flashAlpha = Math.pow(1 - flashDist / 0.14, 1.35) * 0.94;
      const flashColor =
        relic.id === "relic_legendary"
          ? `rgba(182, 255, 208, ${flashAlpha.toFixed(3)})`
          : relic.id === "relic_mythic"
            ? `rgba(255, 36, 76, ${flashAlpha.toFixed(3)})`
            : `rgba(255, 238, 198, ${flashAlpha.toFixed(3)})`;
      ctx.fillStyle = flashColor;
      ctx.fillRect(0, 0, W, H);
    }

    // Top Plaque
    ctx.save();
    ctx.fillStyle = "#0D0C12";
    ctx.fillRect(18, 14, W - 36, 28);
    ctx.strokeStyle = bandColor;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(18, 14, W - 36, 28);
    ctx.font = `800 11px ${FONT_MONO}`;
    ctx.fillStyle = p < 0.46 ? "#F3ECE0" : bandColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      p < 0.46
        ? `UNSEALING ${relic.tierLabel} GRIMOIRE...`
        : `✦ ${FRAME_RARITY_LABELS[band].toUpperCase()} FRAME UNLOCKED ✦`,
      W / 2,
      28.5
    );

    // Bottom Plaque
    ctx.fillStyle = "#0D0C12";
    ctx.fillRect(18, H - 76, W - 36, 60);
    ctx.fillStyle = bandColor;
    ctx.fillRect(18, H - 76, W - 36, 2.5);
    ctx.strokeStyle = "rgba(242, 236, 224, 0.22)";
    ctx.lineWidth = 1;
    ctx.strokeRect(18, H - 76, W - 36, 60);

    ctx.textAlign = "center";
    ctx.font = `800 17px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#F4EFE2";
    ctx.fillText(
      p < 0.46 ? "AWAKENING GRIMOIRE..." : frameMeta.name.toUpperCase(),
      W / 2,
      H - 53,
      W - 56
    );
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.fillStyle = bandColor;
    ctx.fillText(
      p < 0.46
        ? `${relic.name} · Dynamic Scarcity Roll`
        : `${FRAME_RARITY_LABELS[band].toUpperCase()} · LIVE ODDS ${chancePct.toFixed(2)}%`,
      W / 2,
      H - 31
    );
    ctx.restore();

    return ctx.getImageData(0, 0, W, H).data;
  };

  const sampleCharge = drawStep(Math.floor(frameCount * 0.22));
  await yieldGifCpu();
  const sampleReveal = drawStep(frameCount - 2);
  await yieldGifCpu();
  const combined = new Uint8ClampedArray(sampleCharge.length * 2);
  combined.set(sampleCharge, 0);
  combined.set(sampleReveal, sampleCharge.length);
  const palette = quantize(combined, 144, { format: "rgb444" });

  const gif = GIFEncoder();
  for (let i = 0; i < frameCount; i++) {
    const rgba = drawStep(i);
    const indexed = applyPalette(rgba, palette, "rgb444");
    const isLast = i === frameCount - 1;
    gif.writeFrame(indexed, W, H, {
      palette: i === 0 ? palette : undefined,
      delay: isLast ? 1500 : 115,
      repeat: 0,
    });
    await yieldGifCpu();
  }

  gif.finish();
  return Buffer.from(gif.bytes());
  });
}

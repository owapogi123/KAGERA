export type PixelGridPreset = "48x60" | "64x80" | "80x100";
export type QuantizeColorCount = 16 | 32;

export interface PixelizerConfig {
  grid: PixelGridPreset;
  colors: QuantizeColorCount;
  dither: boolean;
}

export const DEFAULT_PIXELIZER: PixelizerConfig = {
  grid: "64x80",
  colors: 32,
  dither: true,
};

export const PIXEL_GRID_PRESETS: {
  id: PixelGridPreset;
  width: number;
  height: number;
  label: string;
  tagline: string;
}[] = [
  { id: "48x60", width: 48, height: 60, label: "48×60", tagline: "Chunky GBA" },
  { id: "64x80", width: 64, height: 80, label: "64×80", tagline: "16-Bit SNES" },
  { id: "80x100", width: 80, height: 100, label: "80×100", tagline: "Hi-Bit Arcade" },
];

export const PIXEL_GRID_DIMENSIONS: Record<PixelGridPreset, { width: number; height: number }> = {
  "48x60": { width: 48, height: 60 },
  "64x80": { width: 64, height: 80 },
  "80x100": { width: 80, height: 100 },
};

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

// Authentic 2x2 Bayer ordered dithering threshold matrix
export const BAYER_2X2: readonly [readonly [number, number], readonly [number, number]] = [
  [0, 2],
  [3, 1],
];

const ALPHA_THRESHOLD = 128;

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

interface ColorEntry {
  r: number;
  g: number;
  b: number;
  count: number;
}

interface ColorBox {
  entries: ColorEntry[];
  totalCount: number;
  rMin: number;
  rMax: number;
  gMin: number;
  gMax: number;
  bMin: number;
  bMax: number;
}

function buildBox(entries: ColorEntry[]): ColorBox {
  let rMin = 255;
  let rMax = 0;
  let gMin = 255;
  let gMax = 0;
  let bMin = 255;
  let bMax = 0;
  let totalCount = 0;

  for (const e of entries) {
    if (e.r < rMin) rMin = e.r;
    if (e.r > rMax) rMax = e.r;
    if (e.g < gMin) gMin = e.g;
    if (e.g > gMax) gMax = e.g;
    if (e.b < bMin) bMin = e.b;
    if (e.b > bMax) bMax = e.b;
    totalCount += e.count;
  }

  return { entries, totalCount, rMin, rMax, gMin, gMax, bMin, bMax };
}

function boxSpanScore(box: ColorBox): number {
  if (box.entries.length <= 1) return 0;
  const rSpan = (box.rMax - box.rMin) * 1.0;
  const gSpan = (box.gMax - box.gMin) * 1.25; // slight perceptual luminance priority
  const bSpan = (box.bMax - box.bMin) * 0.9;
  const maxSpan = Math.max(rSpan, gSpan, bSpan);
  if (maxSpan <= 0) return 0;
  return maxSpan * Math.sqrt(box.totalCount);
}

/**
 * Extracts a curated N-color palette (16 or 32 colors) from opaque RGBA pixels
 * using weighted Median-Cut quantization so anime skin tones, hair highlights,
 * and key accents stay vivid without muddy uniform posterization.
 */
export function extractMedianCutPalette(
  rgba: Uint8ClampedArray,
  maxColors: number
): RgbColor[] {
  const target = Math.max(1, Math.floor(maxColors));
  // Bucket into 5-bit per channel histogram (32,768 bins max) for fast exact clustering
  const hist = new Map<number, ColorEntry>();

  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < ALPHA_THRESHOLD) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const existing = hist.get(key);
    if (existing) {
      existing.r += r;
      existing.g += g;
      existing.b += b;
      existing.count += 1;
    } else {
      hist.set(key, { r, g, b, count: 1 });
    }
  }

  if (hist.size === 0) {
    return [{ r: 16, g: 18, b: 26 }];
  }

  const initialEntries: ColorEntry[] = [];
  for (const entry of hist.values()) {
    initialEntries.push({
      r: Math.round(entry.r / entry.count),
      g: Math.round(entry.g / entry.count),
      b: Math.round(entry.b / entry.count),
      count: entry.count,
    });
  }

  if (initialEntries.length <= target) {
    return initialEntries.map((e) => ({ r: e.r, g: e.g, b: e.b }));
  }

  const boxes: ColorBox[] = [buildBox(initialEntries)];

  while (boxes.length < target) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < boxes.length; i++) {
      const score = boxSpanScore(boxes[i]);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1 || bestScore <= 0) break;

    const box = boxes[bestIdx];
    const rRange = box.rMax - box.rMin;
    const gRange = (box.gMax - box.gMin) * 1.15;
    const bRange = box.bMax - box.bMin;

    const channel: "r" | "g" | "b" =
      gRange >= rRange && gRange >= bRange ? "g" : rRange >= bRange ? "r" : "b";

    const sorted = [...box.entries].sort((a, b) => a[channel] - b[channel]);
    const half = box.totalCount / 2;
    let acc = 0;
    let splitIdx = 1;
    for (let i = 0; i < sorted.length - 1; i++) {
      acc += sorted[i].count;
      splitIdx = i + 1;
      if (acc >= half) break;
    }

    const left = sorted.slice(0, splitIdx);
    const right = sorted.slice(splitIdx);
    boxes.splice(bestIdx, 1, buildBox(left), buildBox(right));
  }

  return boxes.map((box) => {
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    for (const e of box.entries) {
      rSum += e.r * e.count;
      gSum += e.g * e.count;
      bSum += e.b * e.count;
    }
    return {
      r: clampByte(rSum / box.totalCount),
      g: clampByte(gSum / box.totalCount),
      b: clampByte(bSum / box.totalCount),
    };
  });
}

function findNearestColor(r: number, g: number, b: number, palette: readonly RgbColor[]): RgbColor {
  let best = palette[0];
  let bestDist = Infinity;

  for (let i = 0; i < palette.length; i++) {
    const c = palette[i];
    const dr = r - c.r;
    const dg = g - c.g;
    const db = b - c.b;
    // Perceptual redmean-inspired RGB weighting preserves skin & eye accuracy
    const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
      if (dist === 0) break;
    }
  }

  return best;
}

/**
 * Quantizes an RGBA pixel buffer to 16 or 32 colors with optional 2x2 Bayer ordered dithering.
 * Preserves crisp 1-bit alpha transparency (alpha < 128 becomes fully transparent, >= 128 opaque).
 */
export function quantizeRgbaBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: { colors: QuantizeColorCount; dither: boolean }
): { data: Uint8ClampedArray; palette: RgbColor[] } {
  const palette = extractMedianCutPalette(rgba, options.colors);
  const out = new Uint8ClampedArray(rgba.length);
  const ditherSpread = options.colors <= 16 ? 26 : 18;

  for (let y = 0; y < height; y++) {
    const bayerRow = BAYER_2X2[y & 1];
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3];
      if (a < ALPHA_THRESHOLD) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
        continue;
      }

      let r = rgba[idx];
      let g = rgba[idx + 1];
      let b = rgba[idx + 2];

      if (options.dither) {
        const threshold = (bayerRow[x & 1] + 0.5) / 4 - 0.5; // -0.375 .. +0.375
        const delta = threshold * ditherSpread;
        r = clampByte(r + delta);
        g = clampByte(g + delta);
        b = clampByte(b + delta);
      }

      const nearest = findNearestColor(r, g, b, palette);
      out[idx] = nearest.r;
      out[idx + 1] = nearest.g;
      out[idx + 2] = nearest.b;
      out[idx + 3] = 255;
    }
  }

  return { data: out, palette };
}

export interface SpriteDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/**
 * Computes aspect-preserving framing for both opaque portraits (top-biased cover)
 * and transparent PNG character cutouts (bottom-anchored contain with top badge headroom).
 */
export function computeSpriteFitRect(
  srcW: number,
  srcH: number,
  gridW: number,
  gridH: number,
  isTransparentCutout: boolean
): SpriteDrawRect {
  if (srcW <= 0 || srcH <= 0 || gridW <= 0 || gridH <= 0) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: gridW, dh: gridH };
  }

  if (isTransparentCutout) {
    // Fit cleanly inside the grid with slight top headroom so hair never hits OG/heart badges
    const topPad = Math.max(2, Math.round(gridH * 0.06));
    const sidePad = Math.max(1, Math.round(gridW * 0.03));
    const availW = Math.max(1, gridW - sidePad * 2);
    const availH = Math.max(1, gridH - topPad);
    const scale = Math.min(availW / srcW, availH / srcH);
    const dw = Math.max(1, Math.round(srcW * scale));
    const dh = Math.max(1, Math.round(srcH * scale));
    const dx = Math.floor((gridW - dw) / 2);
    const dy = gridH - dh; // anchor feet/shoulders cleanly to retro UI bar
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx, dy, dw, dh };
  }

  // Opaque illustration: smart top-biased cover crop so heads & eyes stay centered
  const srcRatio = srcW / srcH;
  const gridRatio = gridW / gridH;

  if (srcRatio > gridRatio) {
    const sw = Math.round(srcH * gridRatio);
    const sx = Math.floor((srcW - sw) / 2);
    return { sx, sy: 0, sw, sh: srcH, dx: 0, dy: 0, dw: gridW, dh: gridH };
  } else {
    const sh = Math.round(srcW / gridRatio);
    // Top-biased vertical crop (18% from top instead of 50%) preserves heads/hair
    const sy = Math.floor((srcH - sh) * 0.18);
    return { sx: 0, sy, sw: srcW, sh, dx: 0, dy: 0, dw: gridW, dh: gridH };
  }
}

export function detectTransparencyInRgba(rgba: Uint8ClampedArray): boolean {
  let transparentCount = 0;
  const totalPixels = rgba.length / 4;
  if (totalPixels === 0) return false;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < ALPHA_THRESHOLD) {
      transparentCount += 1;
      // More than 2% transparent pixels indicates a transparent PNG sprite cutout
      if (transparentCount / totalPixels > 0.02) return true;
    }
  }
  return false;
}

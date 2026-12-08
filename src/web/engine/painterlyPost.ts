export type ArtFinishId = "painterly_matte" | "warm_ink" | "raw_original";

export interface ArtFinishOption {
  id: ArtFinishId;
  name: string;
  tagline: string;
}

export const DEFAULT_ART_FINISH: ArtFinishId = "painterly_matte";

export const ART_FINISHES: ArtFinishOption[] = [
  {
    id: "painterly_matte",
    name: "Painterly Matte",
    tagline: "Paper grain, 1.5px RGB shift & warm halation",
  },
  {
    id: "warm_ink",
    name: "Warm Ink",
    tagline: "Deeper matte ink shadows & editorial highlight bloom",
  },
  {
    id: "raw_original",
    name: "Original Raw Art",
    tagline: "Clean unprocessed 2D illustration with no texture pass",
  },
];

/**
 * Pure RGBA horizontal chromatic aberration + highlight halation edge shift.
 * Shifts red channel right by +shiftPx and blue channel left by -shiftPx,
 * blended subtly with original pixels so linework feels inked on print stock
 * rather than harsh glitch RGB splitting.
 */
export function applySubtleChromaticAberrationRgba(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  shiftPx: number,
  mixStrength: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const strength = Math.max(0, Math.min(1, mixStrength));
  const invStrength = 1 - strength;

  const shiftInt = Math.floor(shiftPx);
  const shiftFrac = shiftPx - shiftInt;

  const sampleChannel = (x: number, y: number, channelOffset: number): number => {
    const cx0 = x < 0 ? 0 : x >= width ? width - 1 : x;
    return src[(y * width + cx0) * 4 + channelOffset];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = src[idx + 3];
      if (a === 0) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
        continue;
      }

      // Red channel sampled slightly to the left (shifts red fringe rightward by +shiftPx)
      const rx0 = x - shiftInt;
      const rx1 = rx0 - 1;
      const rShifted =
        sampleChannel(rx0, y, 0) * (1 - shiftFrac) + sampleChannel(rx1, y, 0) * shiftFrac;

      // Blue channel sampled slightly to the right (shifts blue fringe leftward by -shiftPx)
      const bx0 = x + shiftInt;
      const bx1 = bx0 + 1;
      const bShifted =
        sampleChannel(bx0, y, 2) * (1 - shiftFrac) + sampleChannel(bx1, y, 2) * shiftFrac;

      out[idx] = Math.round(src[idx] * invStrength + rShifted * strength);
      out[idx + 1] = src[idx + 1];
      out[idx + 2] = Math.round(src[idx + 2] * invStrength + bShifted * strength);
      out[idx + 3] = a;
    }
  }

  return out;
}

// Cached organic matte sketchbook / cotton paper fiber grain tile (256x256)
let sketchbookPaperTile: HTMLCanvasElement | null = null;

export function getSketchbookPaperTile(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (sketchbookPaperTile) return sketchbookPaperTile;

  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const gctx = c.getContext("2d");
  if (!gctx) return null;

  const img = gctx.createImageData(size, size);
  let seed = 9021077;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Multi-scale organic tooth + faint cotton fiber weave around neutral mid-grey (128) for soft-light blend
  for (let y = 0; y < size; y++) {
    const rowWave = Math.sin((y / size) * Math.PI * 16) * 4;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const fineNoise = (rand() - 0.5) * 44;
      const colWave = Math.cos((x / size) * Math.PI * 14) * 3.5;
      const speck = rand() > 0.985 ? (rand() > 0.5 ? 26 : -26) : 0;
      const lum = Math.max(0, Math.min(255, Math.round(128 + fineNoise + rowWave + colWave + speck)));
      // Slight warm paper undertone
      img.data[idx] = Math.min(255, lum + 3);
      img.data[idx + 1] = lum;
      img.data[idx + 2] = Math.max(0, lum - 4);
      img.data[idx + 3] = 255;
    }
  }
  gctx.putImageData(img, 0, 0);
  sketchbookPaperTile = c;
  return c;
}

/**
 * Applies the Painterly Illustration Texture Pass (Chromatic Aberration + Highlight Halation
 * + Editorial Color Grading) to an offscreen artwork canvas of size (width x height).
 * Gracefully degrades if an external image tainted pixel readback.
 */
export function applyPainterlyArtworkPass(
  artCanvas: HTMLCanvasElement,
  finish: ArtFinishId
): void {
  if (finish === "raw_original") return;
  const ctx = artCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const w = artCanvas.width;
  const h = artCanvas.height;
  const isWarmInk = finish === "warm_ink";

  // 1. Subtle 1.5px (or 1.8px for Warm Ink) RGB chromatic aberration on pixel data
  try {
    const srcData = ctx.getImageData(0, 0, w, h);
    const shifted = applySubtleChromaticAberrationRgba(
      srcData.data,
      w,
      h,
      isWarmInk ? 1.8 : 1.5,
      isWarmInk ? 0.62 : 0.48
    );
    ctx.putImageData(new ImageData(new Uint8ClampedArray(shifted), w, h), 0, 0);
  } catch {
    // External non-CORS URL: skip direct pixel manipulation cleanly and continue with canvas blends
  }

  // 2. Soft diffused highlight halation (bloom strictly around bright highlights for inked feel)
  try {
    const halation = document.createElement("canvas");
    halation.width = Math.round(w / 2);
    halation.height = Math.round(h / 2);
    const hctx = halation.getContext("2d");
    if (hctx) {
      hctx.imageSmoothingEnabled = true;
      hctx.filter = "brightness(1.06) contrast(1.42) blur(7px)";
      hctx.drawImage(artCanvas, 0, 0, halation.width, halation.height);
      hctx.filter = "none";
      // Subtle warm highlight tint over the bloom buffer
      hctx.globalCompositeOperation = "source-atop";
      hctx.fillStyle = isWarmInk ? "rgba(255, 198, 168, 0.28)" : "rgba(255, 214, 196, 0.20)";
      hctx.fillRect(0, 0, halation.width, halation.height);

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = isWarmInk ? 0.28 : 0.20;
      ctx.drawImage(halation, 0, 0, w, h);
      ctx.restore();
    }
  } catch {
    // Ignore filter fallback errors
  }

  // 3. Editorial Color Grading: rich lifted matte shadow depth + cohesive highlight warmth
  ctx.save();
  // Lift sterile #000 digital shadows into rich velvety matte charcoal/plum ink
  ctx.globalCompositeOperation = "lighten";
  ctx.fillStyle = isWarmInk ? "rgba(32, 22, 28, 0.92)" : "rgba(22, 18, 26, 0.85)";
  ctx.fillRect(0, 0, w, h);

  // Warm editorial highlight cohesion via soft-light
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

/**
 * Applies the organic Matte Sketchbook / Canvas Paper Grain overlay using `soft-light` blend
 * across the full card canvas. Skipped when finish === "raw_original".
 */
export function applyMattePaperGrainOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  finish: ArtFinishId,
  stars: number
): void {
  if (finish === "raw_original") return;
  const tile = getSketchbookPaperTile();
  if (!tile) return;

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

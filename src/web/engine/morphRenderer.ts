import type { MorphPalette } from "../data/cosmetics";

/**
 * Minimal Canvas2D interface shared by both Browser CanvasRenderingContext2D
 * and Node @napi-rs/canvas SKRSContext2D so Discord PNGs and Web Studio match 1:1.
 */
export interface MorphCanvas2DLike {
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  closePath(): void;
  clip(fillRule?: "nonzero" | "evenodd"): void;
  fill(fillRule?: "nonzero" | "evenodd"): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): CanvasGradient;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

export interface MorphApertureLayout {
  /** Whether a Color Morph cardstock border + portrait allowance is active. */
  hasBezel: boolean;
  /** Uniform allowance inset (px) around the portrait artwork inside the 600x840 card. */
  inset: number;
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
}

export const MORPH_BEZEL_INSET = 18;
export const MORPH_INNER_RADIUS = 14;

export function getMorphApertureLayout(
  morph: MorphPalette,
  hasBespokeOverlay: boolean,
  cardW: number,
  cardH: number,
  cardRadius: number
): MorphApertureLayout {
  const hasBezel = morph.id !== "default_silver" && !hasBespokeOverlay;
  if (!hasBezel) {
    return {
      hasBezel: false,
      inset: 0,
      x: 0,
      y: 0,
      w: cardW,
      h: cardH,
      radius: cardRadius,
    };
  }
  const inset = MORPH_BEZEL_INSET;
  return {
    hasBezel: true,
    inset,
    x: inset,
    y: inset,
    w: cardW - inset * 2,
    h: cardH - inset * 2,
    radius: MORPH_INNER_RADIUS,
  };
}

function traceRoundedRectPath(
  ctx: MorphCanvas2DLike,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function appendRoundedRectSubpath(
  ctx: MorphCanvas2DLike,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Draws a pure, clean, sleek Color Morph card border (portrait allowance + smooth solid or Color Hunt gradient).
 * Intentionally contains ZERO clasps, corner brackets, studs, or frame ornaments so a Morph
 * always reads cleanly as a Color Morph and NEVER looks like a decorative Frame.
 */
export function drawSculptedMorphChassis(
  ctx: MorphCanvas2DLike,
  morph: MorphPalette,
  aperture: MorphApertureLayout,
  cardW: number,
  cardH: number,
  cardRadius: number
): void {
  if (!aperture.hasBezel) return;

  const { x: ax, y: ay, w: aw, h: ah, radius: ar } = aperture;
  const isPureBlack = morph.id === "pure_black";
  const isPureWhite = morph.id === "pure_white";

  // 1. Subtle recessed depth along the inset artwork edge + soft morph color bounce-light
  ctx.save();
  traceRoundedRectPath(ctx, ax, ay, aw, ah, ar);
  ctx.clip();

  const innerShadowDepth = 12;
  const topDrop = ctx.createLinearGradient(0, ay, 0, ay + innerShadowDepth);
  topDrop.addColorStop(0, isPureWhite ? "rgba(15, 20, 32, 0.36)" : "rgba(0, 0, 0, 0.56)");
  topDrop.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = topDrop;
  ctx.fillRect(ax, ay, aw, innerShadowDepth);

  const leftDrop = ctx.createLinearGradient(ax, 0, ax + innerShadowDepth, 0);
  leftDrop.addColorStop(0, isPureWhite ? "rgba(15, 20, 32, 0.24)" : "rgba(0, 0, 0, 0.42)");
  leftDrop.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = leftDrop;
  ctx.fillRect(ax, ay, innerShadowDepth, ah);

  const rightDrop = ctx.createLinearGradient(ax + aw, 0, ax + aw - innerShadowDepth, 0);
  rightDrop.addColorStop(0, isPureWhite ? "rgba(15, 20, 32, 0.24)" : "rgba(0, 0, 0, 0.42)");
  rightDrop.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = rightDrop;
  ctx.fillRect(ax + aw - innerShadowDepth, ay, innerShadowDepth, ah);

  if (!isPureBlack) {
    const rimBounce = ctx.createRadialGradient(
      cardW * 0.5,
      cardH * 0.44,
      aw * 0.35,
      cardW * 0.5,
      cardH * 0.5,
      ah * 0.64
    );
    rimBounce.addColorStop(0, "rgba(0, 0, 0, 0)");
    rimBounce.addColorStop(0.7, "rgba(0, 0, 0, 0)");
    rimBounce.addColorStop(1, hexToRgba(morph.stops[0] ?? morph.mid, isPureWhite ? 0.16 : 0.18));
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = rimBounce;
    ctx.fillRect(ax, ay, aw, ah);
  }
  ctx.restore();

  // 2. Pure Smooth Color Hunt Border Band (clipped strictly outside the portrait aperture)
  ctx.save();
  ctx.beginPath();
  appendRoundedRectSubpath(ctx, 0, 0, cardW, cardH, cardRadius);
  appendRoundedRectSubpath(ctx, ax, ay, aw, ah, ar);
  ctx.clip("evenodd");

  if (isPureBlack) {
    // True Solid Pitch-Black Obsidian cardstock
    ctx.fillStyle = "#050507";
    ctx.fillRect(0, 0, cardW, cardH);
  } else if (isPureWhite) {
    // True Solid Porcelain Snow-White cardstock
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, cardW, cardH);
  } else if (morph.stops.length >= 2) {
    // Smooth Color Hunt 2-tone / 3-tone gradient
    const grad = ctx.createLinearGradient(0, 0, cardW, cardH);
    const n = morph.stops.length;
    for (let i = 0; i < n; i++) {
      grad.addColorStop(n === 1 ? 0 : i / (n - 1), morph.stops[i]);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cardW, cardH);
  } else {
    // Pure Solid Color Hunt tone
    ctx.fillStyle = morph.stops[0] ?? morph.mid;
    ctx.fillRect(0, 0, cardW, cardH);
  }

  // Ultra-subtle satin cardstock finish (keeps color 100% true without looking plastic or metallic)
  if (!isPureBlack && !isPureWhite) {
    const satin = ctx.createLinearGradient(0, 0, 0, cardH);
    satin.addColorStop(0, "rgba(255, 255, 255, 0.11)");
    satin.addColorStop(0.45, "rgba(255, 255, 255, 0)");
    satin.addColorStop(1, "rgba(0, 0, 0, 0.11)");
    ctx.fillStyle = satin;
    ctx.fillRect(0, 0, cardW, cardH);
  }

  ctx.restore(); // end evenodd border clip

  // 3. Razor-Clean Inner Aperture Seam (crisp separation between portrait & pure colored border)
  ctx.save();
  traceRoundedRectPath(ctx, ax, ay, aw, ah, ar);
  if (isPureBlack) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
    ctx.lineWidth = 1.25;
  } else if (isPureWhite) {
    ctx.strokeStyle = "rgba(20, 26, 38, 0.22)";
    ctx.lineWidth = 1.25;
  } else {
    ctx.strokeStyle = hexToRgba(morph.outline, 0.42);
    ctx.lineWidth = 1.5;
  }
  ctx.stroke();

  // 4. Subtle Outer Edge Separation (keeps Pure Black & Pure White razor-sharp on Discord dark/light themes)
  traceRoundedRectPath(ctx, 0.75, 0.75, cardW - 1.5, cardH - 1.5, cardRadius - 0.75);
  if (isPureBlack) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 1.5;
  } else if (isPureWhite) {
    ctx.strokeStyle = "rgba(180, 190, 206, 0.55)";
    ctx.lineWidth = 1.5;
  } else {
    ctx.strokeStyle = hexToRgba(morph.outline, 0.35);
    ctx.lineWidth = 1.5;
  }
  ctx.stroke();

  ctx.restore();
}

const PURE_WHITE_STOPS: ReadonlyArray<readonly [number, number, number, number]> = [
  // [t, R, G, B] — Crisp platinum-graphite linework -> brushed silver -> luminous alabaster -> pure snow white
  [0.0, 44, 50, 62],
  [0.2, 136, 145, 160],
  [0.44, 214, 221, 232],
  [0.72, 245, 248, 253],
  [1.0, 255, 255, 255],
];

function samplePureWhiteRamp(t: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, t));
  for (let i = 0; i < PURE_WHITE_STOPS.length - 1; i++) {
    const a = PURE_WHITE_STOPS[i];
    const b = PURE_WHITE_STOPS[i + 1];
    if (v <= b[0]) {
      const span = Math.max(0.0001, b[0] - a[0]);
      const local = (v - a[0]) / span;
      // Smoothstep interpolation for silky porcelain tonal transitions
      const s = local * local * (3 - 2 * local);
      return [
        Math.round(a[1] + (b[1] - a[1]) * s),
        Math.round(a[2] + (b[2] - a[2]) * s),
        Math.round(a[3] + (b[3] - a[3]) * s),
      ];
    }
  }
  return [255, 255, 255];
}

/**
 * Pixel-accurate sculpted Carrara porcelain / white-platinum harmonization for
 * Pure Solid White (`pure_white`) on ANY bespoke illustrated frame.
 *
 * Uses per-frame adaptive luminance calibration + separable wide-radius background
 * estimation to distinguish:
 *  - Thin structural outlines / stained-glass leading / engraved details (kept razor-sharp
 *    in cool platinum-graphite so every line stays 100% synchronized with the frame), vs.
 *  - Broad flat dark lacquer/background fills (lifted smoothly into luminous frosted
 *    alabaster-silver instead of leaving harsh black blotches or milky grey fog).
 */
export function harmonizePureWhiteFramePixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const total = width * height;
  if (total === 0 || rgba.length < total * 4) return;

  const luma = new Float32Array(total);
  const chroma = new Float32Array(total);
  const hist = new Uint32Array(256);
  let opaqueCount = 0;

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const a = rgba[o + 3];
    if (a === 0) continue;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    luma[i] = y;
    chroma[i] = (maxC - minC) / 255;
    if (a >= 48) {
      hist[Math.min(255, Math.max(0, Math.round(y * 255)))] += 1;
      opaqueCount += 1;
    }
  }

  if (opaqueCount === 0) return;

  // Adaptive per-frame percentile floor & highlight ceiling
  const lowTarget = Math.floor(opaqueCount * 0.04);
  const highTarget = Math.floor(opaqueCount * 0.94);
  let acc = 0;
  let p04 = 0.03;
  let p94 = 0.9;
  let foundLow = false;
  for (let bin = 0; bin < 256; bin++) {
    acc += hist[bin];
    if (!foundLow && acc >= lowTarget) {
      p04 = bin / 255;
      foundLow = true;
    }
    if (acc >= highTarget) {
      p94 = bin / 255;
      break;
    }
  }
  const invRange = 1 / Math.max(0.22, p94 - p04);

  const base = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] === 0) continue;
    const normY = Math.max(0, Math.min(1, (luma[i] - p04) * invRange));
    // Gentle gamma lift + chroma elevation for colored glass/petals/waves while preserving smooth tonal steps
    const gammaY = Math.pow(normY, 0.78);
    const chromaLift = chroma[i] * (0.26 + 0.14 * normY);
    base[i] = Math.max(0, Math.min(1, gammaY * 0.86 + chromaLift));
  }

  // Separable O(N) wide box blur (radius 9) over opaque frame pixels to detect broad dark slabs vs crisp fine linework
  const RAD = 9;
  const tmpSum = new Float32Array(total);
  const tmpCnt = new Float32Array(total);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let runSum = 0;
    let runCnt = 0;
    for (let x = 0; x <= Math.min(RAD, width - 1); x++) {
      if (rgba[(row + x) * 4 + 3] >= 48) {
        runSum += base[row + x];
        runCnt += 1;
      }
    }
    for (let x = 0; x < width; x++) {
      tmpSum[row + x] = runSum;
      tmpCnt[row + x] = runCnt;
      const addX = x + RAD + 1;
      if (addX < width && rgba[(row + addX) * 4 + 3] >= 48) {
        runSum += base[row + addX];
        runCnt += 1;
      }
      const remX = x - RAD;
      if (remX >= 0 && rgba[(row + remX) * 4 + 3] >= 48) {
        runSum -= base[row + remX];
        runCnt -= 1;
      }
    }
  }

  const localBg = new Float32Array(total);
  for (let x = 0; x < width; x++) {
    let runSum = 0;
    let runCnt = 0;
    for (let y = 0; y <= Math.min(RAD, height - 1); y++) {
      const idx = y * width + x;
      runSum += tmpSum[idx];
      runCnt += tmpCnt[idx];
    }
    for (let y = 0; y < height; y++) {
      const idx = y * width + x;
      localBg[idx] = runCnt > 0 ? runSum / runCnt : base[idx];
      const addY = y + RAD + 1;
      if (addY < height) {
        const aIdx = addY * width + x;
        runSum += tmpSum[aIdx];
        runCnt += tmpCnt[aIdx];
      }
      const remY = y - RAD;
      if (remY >= 0) {
        const rIdx = remY * width + x;
        runSum -= tmpSum[rIdx];
        runCnt -= tmpCnt[rIdx];
      }
    }
  }

  // Recombine: lift broad dark slabs into silky pearl-alabaster while keeping thin outlines & grooves crisp!
  const sculpted = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] === 0) continue;
    const val = base[i];
    const bg = localBg[i];
    // How dark is the surrounding neighborhood? High when inside a broad flat black background fill
    const slabDarkness = Math.max(0, 0.56 - bg) / 0.56;
    // Local contrast: negative when this pixel is a thin dark line/crease against a brighter motif
    const localDelta = val - bg;
    const isFineLine = localDelta < -0.05 ? Math.min(1, (-localDelta - 0.05) * 3.2) : 0;

    // Broad dark lacquer/abyss slabs smoothly lift to lustrous cool alabaster (~0.48–0.64);
    // crisp engraved lines & stained-glass lead lines stay cleanly carved (~0.06–0.28).
    const slabLift = slabDarkness * (1 - isFineLine * 0.85) * 0.50;
    const lineAnchor = isFineLine * 0.16;
    sculpted[i] = Math.max(0, Math.min(1, val + slabLift - lineAnchor));
  }

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const yPrev = y > 0 ? (y - 1) * width : rowOff;
    const yNext = y < height - 1 ? (y + 1) * width : rowOff;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const o = idx * 4;
      const a = rgba[o + 3];
      if (a === 0) continue;

      let s = sculpted[idx];

      // Silky 3x3 micro-clarity + gentle gallery porcelain top-left bevel strictly inside opaque frame body
      if (a >= 110 && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const tlIdx = yPrev + x - 1;
        const brIdx = yNext + x + 1;
        const lIdx = rowOff + x - 1;
        const rIdx = rowOff + x + 1;
        const tIdx = yPrev + x;
        const bIdx = yNext + x;
        if (
          rgba[lIdx * 4 + 3] >= 90 &&
          rgba[rIdx * 4 + 3] >= 90 &&
          rgba[tIdx * 4 + 3] >= 90 &&
          rgba[bIdx * 4 + 3] >= 90
        ) {
          const blur =
            (sculpted[tIdx] + sculpted[bIdx] + sculpted[lIdx] + sculpted[rIdx] + sculpted[idx] * 2) / 6;
          const unsharp = (s - blur) * 0.36;
          const bevel = (sculpted[tlIdx] - sculpted[brIdx]) * 0.14;
          s = Math.max(0, Math.min(1, s + unsharp + bevel));
        }
      }

      // Subtle diamond-cut pearl luminance along outer 5px frame rim
      const edgeDist = Math.min(x, width - 1 - x, y, height - 1 - y);
      if (edgeDist <= 5 && s > 0.2) {
        s = Math.min(1, s + (6 - edgeDist) * 0.026);
      }

      const [outR, outG, outB] = samplePureWhiteRamp(s);
      rgba[o] = outR;
      rgba[o + 1] = outG;
      rgba[o + 2] = outB;
    }
  }
}

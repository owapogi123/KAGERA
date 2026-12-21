import { type Canvas, type SKRSContext2D, createCanvas } from "@napi-rs/canvas";

export const EDITORIAL_FONTS = {
  serif: '"Georgia", "Times New Roman", "DejaVu Serif", serif',
  display: '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif',
  mono: '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace',
} as const;

export const EDITORIAL_COLORS = {
  pineDeep: "#09100C",
  pineMid: "#111C16",
  pineLight: "#192A21",
  vermilionDeep: "#631112",
  vermilionMid: "#8A1B1A",
  vermilionRich: "#A42522",
  parchment: "#DDD0B8",
  ivory: "#F4EFE4",
  mutedParchment: "rgba(221, 208, 184, 0.68)",
  faintParchment: "rgba(221, 208, 184, 0.24)",
  hairline: "rgba(221, 208, 184, 0.34)",
  gold: "#E6C267",
  mint: "#7CEEC0",
} as const;

const backdropCache = new Map<string, Canvas>();

/**
 * Draws a slender 4-point celestial diamond star (exact signature motif from the reference!).
 */
export function drawCelestialStar(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string = EDITORIAL_COLORS.parchment
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -ry);
  ctx.quadraticCurveTo(rx * 0.14, -ry * 0.14, rx, 0);
  ctx.quadraticCurveTo(rx * 0.14, ry * 0.14, 0, ry);
  ctx.quadraticCurveTo(-rx * 0.14, ry * 0.14, -rx, 0);
  ctx.quadraticCurveTo(-rx * 0.14, -ry * 0.14, 0, -ry);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws a tiny diamond pip (used for hairline end-caps and rule ornaments).
 */
export function drawDiamondPip(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string = EDITORIAL_COLORS.parchment
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.85, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r * 0.85, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws an editorial hairline rule with a delicate centered 4-point star ornament.
 */
export function drawStarHairlineRule(
  ctx: SKRSContext2D,
  x0: number,
  x1: number,
  y: number,
  color: string = "rgba(221, 208, 184, 0.28)",
  starColor: string = EDITORIAL_COLORS.parchment
): void {
  const mx = (x0 + x1) / 2;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(mx - 12, y);
  ctx.moveTo(mx + 12, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
  drawCelestialStar(ctx, mx, y, 5.5, 5.5, starColor);
  ctx.restore();
}

/**
 * Draws a razor-clean architectural hairline meter with a sharp diamond tip (ZERO thick rounded SaaS bars!).
 */
export function drawArchitecturalMeter(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  ratio01: number,
  fillStart: string,
  fillEnd: string,
  tipColor: string = EDITORIAL_COLORS.ivory
): void {
  const clamped = Math.max(0, Math.min(1, ratio01));
  ctx.save();
  // Hairline baseline track
  ctx.strokeStyle = "rgba(221, 208, 184, 0.20)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();

  // Tiny vertical architectural tick marks at 0%, 50%, 100%
  ctx.strokeStyle = "rgba(221, 208, 184, 0.28)";
  for (const frac of [0, 0.5, 1]) {
    const tx = x + w * frac;
    ctx.beginPath();
    ctx.moveTo(tx, y - 3);
    ctx.lineTo(tx, y + 3);
    ctx.stroke();
  }

  if (clamped > 0.005) {
    const fw = Math.max(6, w * clamped);
    const grad = ctx.createLinearGradient(x, y, x + fw, y);
    grad.addColorStop(0, fillStart);
    grad.addColorStop(1, fillEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y - 1.5, fw, 3);
    drawDiamondPip(ctx, x + fw, y, 3.8, tipColor);
  }
  ctx.restore();
}

/**
 * Draws the reference's signature concave 4-corner star-cutout filigree finial.
 */
function drawCornerConcaveFinial(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  // Concave scalloped diamond framing the corner intersection (exact reference motif!)
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(size * 0.22, -size * 0.22, size, 0);
  ctx.quadraticCurveTo(size * 0.22, size * 0.22, 0, size);
  ctx.quadraticCurveTo(-size * 0.22, size * 0.22, -size, 0);
  ctx.quadraticCurveTo(-size * 0.22, -size * 0.22, 0, -size);
  ctx.closePath();
  ctx.stroke();

  // Crisp inner dot
  drawDiamondPip(ctx, 0, 0, size * 0.22, color);
  ctx.restore();
}

/**
 * Renders flowing Japanese lacquer-vermilion silk-ink clouds (upper-right, lower-left, bottom-right wisp)
 * with painterly depth & dark mottled archival ink texture — directly modeled after the reference!
 */
function drawVermilionSilkClouds(ctx: SKRSContext2D, W: number, H: number): void {
  const s = Math.min(W, H);

  // Helper to fill a vermilion cloud silhouette with layered painterly gouache shading
  const paintCloud = (trace: () => void, gx0: number, gy0: number, gx1: number, gy1: number) => {
    ctx.save();
    trace();
    const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    grad.addColorStop(0, "#9E2220");
    grad.addColorStop(0.45, "#7E1717");
    grad.addColorStop(1, "#590F11");
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle interior ink-wash mottling clipped strictly inside the vermilion cloud!
    ctx.clip();
    let seed = (W * 31 + H * 17 + Math.round(gx0) * 13) >>> 0;
    for (let i = 0; i < 16; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const rx = gx0 + ((seed >>> 16) / 65535) * (gx1 - gx0);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const ry = gy0 + ((seed >>> 16) / 65535) * (gy1 - gy0);
      const rad = s * (0.08 + ((seed & 255) / 255) * 0.14);
      const blot = ctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
      if (i % 2 === 0) {
        blot.addColorStop(0, "rgba(42, 6, 8, 0.34)");
        blot.addColorStop(1, "rgba(42, 6, 8, 0)");
      } else {
        blot.addColorStop(0, "rgba(182, 46, 38, 0.22)");
        blot.addColorStop(1, "rgba(182, 46, 38, 0)");
      }
      ctx.fillStyle = blot;
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle matte edge highlight along upper crest
    ctx.strokeStyle = "rgba(196, 62, 50, 0.24)";
    ctx.lineWidth = 1.2;
    trace();
    ctx.stroke();
    ctx.restore();
  };

  // 1) UPPER-RIGHT VERMILION SILK-INK CLOUD PLUME (sweeping inward with curling dragon-cloud wisps!)
  paintCloud(
    () => {
      ctx.beginPath();
      ctx.moveTo(W * 0.64, -10);
      ctx.bezierCurveTo(W * 0.66, H * 0.12, W * 0.74, H * 0.08, W * 0.80, H * 0.15);
      ctx.bezierCurveTo(W * 0.84, H * 0.20, W * 0.78, H * 0.24, W * 0.73, H * 0.22);
      ctx.bezierCurveTo(W * 0.79, H * 0.27, W * 0.88, H * 0.23, W * 0.90, H * 0.30);
      ctx.bezierCurveTo(W * 0.91, H * 0.35, W * 0.82, H * 0.34, W * 0.78, H * 0.40);
      ctx.bezierCurveTo(W * 0.85, H * 0.38, W * 0.94, H * 0.41, W + 12, H * 0.46);
      ctx.lineTo(W + 12, -10);
      ctx.closePath();
    },
    W * 0.64,
    0,
    W,
    H * 0.46
  );

  // Secondary delicate detached upper-right curling red tail
  paintCloud(
    () => {
      ctx.beginPath();
      ctx.moveTo(W + 8, H * 0.36);
      ctx.bezierCurveTo(W * 0.92, H * 0.34, W * 0.88, H * 0.43, W * 0.81, H * 0.43);
      ctx.bezierCurveTo(W * 0.87, H * 0.46, W * 0.95, H * 0.44, W + 8, H * 0.50);
      ctx.closePath();
    },
    W * 0.80,
    H * 0.34,
    W,
    H * 0.50
  );

  // 2) LOWER-LEFT VERMILION SILK-INK CLOUD PLUME (sweeping across bottom-left corner with scalloped crests!)
  paintCloud(
    () => {
      ctx.beginPath();
      ctx.moveTo(-12, H * 0.60);
      ctx.bezierCurveTo(W * 0.06, H * 0.61, W * 0.11, H * 0.67, W * 0.08, H * 0.73);
      ctx.bezierCurveTo(W * 0.06, H * 0.78, W * 0.13, H * 0.76, W * 0.18, H * 0.78);
      ctx.bezierCurveTo(W * 0.24, H * 0.80, W * 0.21, H * 0.87, W * 0.14, H * 0.88);
      ctx.bezierCurveTo(W * 0.22, H * 0.90, W * 0.31, H * 0.84, W * 0.38, H * 0.93);
      ctx.bezierCurveTo(W * 0.42, H * 0.97, W * 0.47, H + 8, W * 0.50, H + 12);
      ctx.lineTo(-12, H + 12);
      ctx.closePath();
    },
    0,
    H * 0.60,
    W * 0.48,
    H
  );

  // 3) SUBTLE LOWER-RIGHT VERMILION CLOUD WISP (balances diagonal rhythm just like reference!)
  paintCloud(
    () => {
      ctx.beginPath();
      ctx.moveTo(W * 0.74, H + 10);
      ctx.bezierCurveTo(W * 0.79, H * 0.92, W * 0.88, H * 0.94, W * 0.94, H + 10);
      ctx.closePath();
    },
    W * 0.74,
    H * 0.91,
    W * 0.95,
    H
  );
}

/**
 * Builds and caches the complete reference-matched Sumi-Pine Paper + Vermilion Cloud +
 * Champagne Celestial Filigree backdrop for any (W, H) canvas size.
 */
function buildCachedEditorialCanvas(W: number, H: number, archCenterRatioX: number): Canvas {
  const key = `${W}x${H}:${archCenterRatioX.toFixed(2)}`;
  const cached = backdropCache.get(key);
  if (cached) return cached;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. Deep Sumi-Pine Textured Base Gradient (#0A110D -> #121F18 -> #080E0B)
  const baseGrad = ctx.createRadialGradient(W * 0.46, H * 0.42, 30, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
  baseGrad.addColorStop(0, "#121E18");
  baseGrad.addColorStop(0.55, "#0C1510");
  baseGrad.addColorStop(1, "#070D0A");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  // 2. Subtle Painterly Vertical Sumi-Jade Gouache Brush Bands (exact textured depth of the reference!)
  let seed = (W * 131 + H * 257 + 7919) >>> 0;
  for (let i = 0; i < 24; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const bx = ((seed >>> 16) / 65535) * W;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const bw = W * (0.03 + ((seed >>> 16) / 65535) * 0.085);
    const by = ((seed & 255) / 255) * H * 0.25;
    const bh = H * (0.55 + (((seed >>> 8) & 255) / 255) * 0.55);
    const wash = ctx.createLinearGradient(bx, by, bx, by + bh);
    const lightBand = i % 3 !== 0;
    wash.addColorStop(0, "rgba(0,0,0,0)");
    wash.addColorStop(
      0.35,
      lightBand ? "rgba(28, 48, 37, 0.22)" : "rgba(4, 8, 6, 0.28)"
    );
    wash.addColorStop(
      0.7,
      lightBand ? "rgba(22, 39, 30, 0.16)" : "rgba(5, 10, 7, 0.24)"
    );
    wash.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = wash;
    ctx.fillRect(bx - bw / 2, by, bw, bh);
  }

  // 3. Flowing Japanese Vermilion Silk-Ink Clouds
  drawVermilionSilkClouds(ctx, W, H);

  // 4. Fine Archival Cotton-Paper Grain Texture (eliminates flat digital look!)
  const grainCount = Math.min(18_000, Math.round((W * H) / 48));
  for (let i = 0; i < grainCount; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const gx = (seed >>> 16) % W;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const gy = (seed >>> 16) % H;
    const bright = (seed & 1) === 0;
    ctx.fillStyle = bright ? "rgba(232, 224, 206, 0.032)" : "rgba(4, 6, 5, 0.048)";
    ctx.fillRect(gx, gy, 1.4, 1.4);
  }

  // 5. Delicate Sweeping Celestial Orbital Arcs (drawn CRISP over the pine paper & vermilion clouds!)
  ctx.save();
  ctx.strokeStyle = "rgba(221, 208, 184, 0.30)";
  ctx.lineWidth = 0.9;

  // Sweeping upper-left crescent orbital curve
  ctx.beginPath();
  ctx.arc(W * 0.04, H * 0.02, Math.min(W, H) * 0.42, 0.05 * Math.PI, 0.52 * Math.PI);
  ctx.stroke();

  // Iconic graceful thin arch curve framing the focal region (upper halo on portrait canvases!)
  const isPortrait = H > W;
  const archR = isPortrait ? W * 0.38 : Math.min(W * 0.32, H * 0.46);
  const archCx = W * archCenterRatioX;
  const archCy = isPortrait ? H * 0.34 : H * 0.52;
  ctx.strokeStyle = "rgba(221, 208, 184, 0.24)";
  ctx.beginPath();
  ctx.arc(archCx, archCy, archR, Math.PI * 1.06, Math.PI * 1.94);
  ctx.stroke();

  // Sweeping lower-right delicate twin orbital curves
  ctx.strokeStyle = "rgba(221, 208, 184, 0.26)";
  ctx.beginPath();
  ctx.arc(W * 0.98, H * 0.96, Math.min(W, H) * 0.38, Math.PI * 1.02, Math.PI * 1.48);
  ctx.stroke();
  ctx.strokeStyle = "rgba(221, 208, 184, 0.16)";
  ctx.beginPath();
  ctx.arc(W * 1.02, H * 0.98, Math.min(W, H) * 0.46, Math.PI * 1.06, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();

  // 6. Signature Champagne-Ivory Double Hairline Filigree Frame + Concave Corner Stars + Midpoint Spire Stars!
  const padOut = Math.max(14, Math.round(Math.min(W, H) * 0.032));
  const padIn = padOut + 8;
  const cornerGap = 15;
  const midGapX = 24;
  const midGapY = 24;
  const colOuter = "rgba(221, 208, 184, 0.84)";
  const colInner = "rgba(221, 208, 184, 0.36)";

  ctx.save();
  // Outer hairline broken cleanly at corners & midpoint spire stars
  ctx.strokeStyle = colOuter;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  // Top edge (left half + right half)
  ctx.moveTo(padOut + cornerGap, padOut);
  ctx.lineTo(W / 2 - midGapX, padOut);
  ctx.moveTo(W / 2 + midGapX, padOut);
  ctx.lineTo(W - padOut - cornerGap, padOut);
  // Bottom edge
  ctx.moveTo(padOut + cornerGap, H - padOut);
  ctx.lineTo(W / 2 - midGapX, H - padOut);
  ctx.moveTo(W / 2 + midGapX, H - padOut);
  ctx.lineTo(W - padOut - cornerGap, H - padOut);
  // Left edge
  ctx.moveTo(padOut, padOut + cornerGap);
  ctx.lineTo(padOut, H / 2 - midGapY);
  ctx.moveTo(padOut, H / 2 + midGapY);
  ctx.lineTo(padOut, H - padOut - cornerGap);
  // Right edge
  ctx.moveTo(W - padOut, padOut + cornerGap);
  ctx.lineTo(W - padOut, H / 2 - midGapY);
  ctx.moveTo(W - padOut, H / 2 + midGapY);
  ctx.lineTo(W - padOut, H - padOut - cornerGap);
  ctx.stroke();

  // Subtle recessed inner hairline frame
  ctx.strokeStyle = colInner;
  ctx.lineWidth = 0.85;
  ctx.strokeRect(padIn, padIn, W - padIn * 2, H - padIn * 2);

  // 4 Concave Star-Cutout Corner Finials
  const fSize = 13.5;
  drawCornerConcaveFinial(ctx, padOut, padOut, fSize, colOuter);
  drawCornerConcaveFinial(ctx, W - padOut, padOut, fSize, colOuter);
  drawCornerConcaveFinial(ctx, padOut, H - padOut, fSize, colOuter);
  drawCornerConcaveFinial(ctx, W - padOut, H - padOut, fSize, colOuter);

  // Top & Bottom Center Tall Celestial Spire Stars
  drawCelestialStar(ctx, W / 2, padOut, 9, 19, EDITORIAL_COLORS.parchment);
  drawCelestialStar(ctx, W / 2, H - padOut, 9, 19, EDITORIAL_COLORS.parchment);

  // Left & Right Midpoint Slender Celestial Stars + Flanking Micro-Diamonds
  for (const sx of [padOut, W - padOut]) {
    drawCelestialStar(ctx, sx, H / 2, 7.5, 14, EDITORIAL_COLORS.parchment);
    drawDiamondPip(ctx, sx, H / 2 - 20, 2.5, colOuter);
    drawDiamondPip(ctx, sx, H / 2 + 20, 2.5, colOuter);
  }
  ctx.restore();

  backdropCache.set(key, canvas);
  return canvas;
}

/**
 * Stamps the cached Sumi-Pine + Vermilion Cloud + Champagne Filigree art-book backdrop onto ctx.
 */
export function drawKageraArtBookBackdrop(
  ctx: SKRSContext2D,
  W: number,
  H: number,
  options: { archCenterRatioX?: number } = {}
): void {
  const cached = buildCachedEditorialCanvas(W, H, options.archCenterRatioX ?? 0.5);
  ctx.drawImage(cached, 0, 0, W, H);
}

export function clearEditorialBackdropCache(): void {
  backdropCache.clear();
}

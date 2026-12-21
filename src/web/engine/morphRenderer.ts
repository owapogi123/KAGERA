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

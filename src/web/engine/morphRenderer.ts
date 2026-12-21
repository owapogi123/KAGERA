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
  /** Whether a sculpted metallic Morph bezel + portrait allowance is active. */
  hasBezel: boolean;
  /** Uniform allowance inset (px) around the portrait artwork inside the 600x840 card. */
  inset: number;
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
}

export const MORPH_BEZEL_INSET = 20;
export const MORPH_INNER_RADIUS = 15;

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

function drawMicroDiamond(
  ctx: MorphCanvas2DLike,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  stroke?: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.78, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.78, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  ctx.restore();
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
 * Draws a sculpted 2.5D brushed metallic & enameled collector bezel around the inset portrait window.
 * Gives every non-default Morph unmistakable visual presence, crisp portrait allowance,
 * CNC-milled bevel highlights, corner filigree brackets, and recessed picture-frame depth.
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

  const { x: ax, y: ay, w: aw, h: ah, radius: ar, inset } = aperture;

  // 1. Subtle inner cast shadow onto the recessed portrait edges (depth of picture-frame well)
  ctx.save();
  traceRoundedRectPath(ctx, ax, ay, aw, ah, ar);
  ctx.clip();

  const innerShadowDepth = 16;
  const topDrop = ctx.createLinearGradient(0, ay, 0, ay + innerShadowDepth);
  topDrop.addColorStop(0, "rgba(0, 0, 0, 0.72)");
  topDrop.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = topDrop;
  ctx.fillRect(ax, ay, aw, innerShadowDepth);

  const leftDrop = ctx.createLinearGradient(ax, 0, ax + innerShadowDepth, 0);
  leftDrop.addColorStop(0, "rgba(0, 0, 0, 0.56)");
  leftDrop.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = leftDrop;
  ctx.fillRect(ax, ay, innerShadowDepth, ah);

  const rightDrop = ctx.createLinearGradient(ax + aw, 0, ax + aw - innerShadowDepth, 0);
  rightDrop.addColorStop(0, "rgba(0, 0, 0, 0.56)");
  rightDrop.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = rightDrop;
  ctx.fillRect(ax + aw - innerShadowDepth, ay, innerShadowDepth, ah);

  // Subtle morph color bounce-light reflected off the metallic inner rim onto the portrait edges
  const rimBounce = ctx.createRadialGradient(
    cardW * 0.5,
    cardH * 0.44,
    aw * 0.34,
    cardW * 0.5,
    cardH * 0.5,
    ah * 0.63
  );
  rimBounce.addColorStop(0, "rgba(0, 0, 0, 0)");
  rimBounce.addColorStop(0.68, "rgba(0, 0, 0, 0)");
  rimBounce.addColorStop(1, hexToRgba(morph.mid, 0.24));
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = rimBounce;
  ctx.fillRect(ax, ay, aw, ah);
  ctx.restore();

  // 2. Sculpted Metallic Outer Frame Ring (clipped strictly to the outer bezel band via evenodd)
  ctx.save();
  ctx.beginPath();
  appendRoundedRectSubpath(ctx, 0, 0, cardW, cardH, cardRadius);
  appendRoundedRectSubpath(ctx, ax, ay, aw, ah, ar);
  ctx.clip("evenodd");

  // 2a. Multi-stop brushed metallic foil base (rich saturation + diagonal specular bands)
  const foilBase = ctx.createLinearGradient(0, 0, cardW, cardH);
  foilBase.addColorStop(0, morph.highlight);
  foilBase.addColorStop(0.14, morph.mid);
  foilBase.addColorStop(0.34, morph.shadow);
  foilBase.addColorStop(0.5, morph.highlight);
  foilBase.addColorStop(0.64, morph.mid);
  foilBase.addColorStop(0.84, morph.shadow);
  foilBase.addColorStop(1, morph.mid);
  ctx.fillStyle = foilBase;
  ctx.fillRect(0, 0, cardW, cardH);

  // 2b. Cross-diagonal satin sheen so every edge catches light differently
  const crossSheen = ctx.createLinearGradient(cardW, 0, 0, cardH);
  crossSheen.addColorStop(0, hexToRgba(morph.accent, 0.36));
  crossSheen.addColorStop(0.28, "rgba(255, 255, 255, 0)");
  crossSheen.addColorStop(0.52, hexToRgba(morph.outline, 0.28));
  crossSheen.addColorStop(0.76, hexToRgba(morph.highlight, 0.3));
  crossSheen.addColorStop(1, hexToRgba(morph.outline, 0.34));
  ctx.fillStyle = crossSheen;
  ctx.fillRect(0, 0, cardW, cardH);

  // 2c. Physical 2.5D edge bevel lighting (top/left catch-light, bottom/right milled shadow)
  const topBevel = ctx.createLinearGradient(0, 0, 0, inset);
  topBevel.addColorStop(0, hexToRgba(morph.accent, 0.68));
  topBevel.addColorStop(0.42, hexToRgba(morph.highlight, 0.16));
  topBevel.addColorStop(1, hexToRgba(morph.outline, 0.42));
  ctx.fillStyle = topBevel;
  ctx.fillRect(0, 0, cardW, inset + 2);

  const bottomBevel = ctx.createLinearGradient(0, cardH - inset, 0, cardH);
  bottomBevel.addColorStop(0, hexToRgba(morph.highlight, 0.35));
  bottomBevel.addColorStop(0.55, hexToRgba(morph.shadow, 0.12));
  bottomBevel.addColorStop(1, hexToRgba(morph.outline, 0.66));
  ctx.fillStyle = bottomBevel;
  ctx.fillRect(0, cardH - inset - 2, cardW, inset + 2);

  const leftBevel = ctx.createLinearGradient(0, 0, inset, 0);
  leftBevel.addColorStop(0, hexToRgba(morph.accent, 0.44));
  leftBevel.addColorStop(0.5, "rgba(255, 255, 255, 0)");
  leftBevel.addColorStop(1, hexToRgba(morph.outline, 0.38));
  ctx.fillStyle = leftBevel;
  ctx.fillRect(0, 0, inset + 2, cardH);

  const rightBevel = ctx.createLinearGradient(cardW - inset, 0, cardW, 0);
  rightBevel.addColorStop(0, hexToRgba(morph.highlight, 0.25));
  rightBevel.addColorStop(0.5, "rgba(0, 0, 0, 0)");
  rightBevel.addColorStop(1, hexToRgba(morph.outline, 0.56));
  ctx.fillStyle = rightBevel;
  ctx.fillRect(cardW - inset - 2, 0, inset + 2, cardH);

  // 2d. Recessed enamel center-rail inlay channel running around the perimeter
  const midInset = Math.round(inset * 0.5);
  const midRadius = Math.max(8, cardRadius - midInset);
  traceRoundedRectPath(
    ctx,
    midInset,
    midInset,
    cardW - midInset * 2,
    cardH - midInset * 2,
    midRadius
  );
  ctx.strokeStyle = hexToRgba(morph.outline, 0.62);
  ctx.lineWidth = 4.2;
  ctx.stroke();

  // Crisp glowing metallic pinstripe seated inside the dark enamel channel
  traceRoundedRectPath(
    ctx,
    midInset,
    midInset,
    cardW - midInset * 2,
    cardH - midInset * 2,
    midRadius
  );
  const pinGrad = ctx.createLinearGradient(0, 0, cardW, cardH);
  pinGrad.addColorStop(0, morph.accent);
  pinGrad.addColorStop(0.35, morph.highlight);
  pinGrad.addColorStop(0.65, morph.accent);
  pinGrad.addColorStop(1, morph.highlight);
  ctx.strokeStyle = pinGrad;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.restore(); // end evenodd bezel clip

  // 3. Precision Inner Aperture Lip (crisp dark step + luminous chamfered bezel rim)
  ctx.save();
  traceRoundedRectPath(ctx, ax - 1, ay - 1, aw + 2, ah + 2, ar + 1);
  ctx.strokeStyle = hexToRgba(morph.outline, 0.88);
  ctx.lineWidth = 2.6;
  ctx.stroke();

  const innerLipGrad = ctx.createLinearGradient(ax, ay, ax + aw, ay + ah);
  innerLipGrad.addColorStop(0, morph.accent);
  innerLipGrad.addColorStop(0.3, morph.mid);
  innerLipGrad.addColorStop(0.6, morph.highlight);
  innerLipGrad.addColorStop(1, morph.mid);
  traceRoundedRectPath(ctx, ax + 0.5, ay + 0.5, aw - 1, ah - 1, ar);
  ctx.strokeStyle = innerLipGrad;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // 4. Sculpted Architectural Corner Brackets & Keystone Accent Clasps
  ctx.save();
  const cOff = 6;
  const cArm = 40;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Dark subtle under-etch beneath corner brackets
  const drawCornerBrackets = (offset: number, arm: number, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    // Top-Left
    ctx.moveTo(offset, offset + arm);
    ctx.lineTo(offset, offset + 14);
    ctx.arcTo(offset, offset, offset + 14, offset, 14);
    ctx.lineTo(offset + arm, offset);
    // Top-Right
    ctx.moveTo(cardW - offset - arm, offset);
    ctx.lineTo(cardW - offset - 14, offset);
    ctx.arcTo(cardW - offset, offset, cardW - offset, offset + 14, 14);
    ctx.lineTo(cardW - offset, offset + arm);
    // Bottom-Left
    ctx.moveTo(offset, cardH - offset - arm);
    ctx.lineTo(offset, cardH - offset - 14);
    ctx.arcTo(offset, cardH - offset, offset + 14, cardH - offset, 14);
    ctx.lineTo(offset + arm, cardH - offset);
    // Bottom-Right
    ctx.moveTo(cardW - offset - arm, cardH - offset);
    ctx.lineTo(cardW - offset - 14, cardH - offset);
    ctx.arcTo(cardW - offset, cardH - offset, cardW - offset, cardH - offset - 14, 14);
    ctx.lineTo(cardW - offset, cardH - offset - arm);
    ctx.stroke();
  };

  drawCornerBrackets(cOff + 1, cArm, hexToRgba(morph.outline, 0.72), 3.4);
  drawCornerBrackets(cOff, cArm, morph.accent, 1.8);

  // Corner miter diamond studs nestled right inside the 4 bezel corners
  const stud = 14.5;
  const cornerStuds = [
    [stud, stud],
    [cardW - stud, stud],
    [stud, cardH - stud],
    [cardW - stud, cardH - stud],
  ];
  for (const [sx, sy] of cornerStuds) {
    drawMicroDiamond(ctx, sx, sy, 4.4, morph.accent, morph.outline);
  }

  // Top & Bottom Center Keystone Clasps
  const drawKeystone = (cx: number, cy: number) => {
    ctx.save();
    ctx.fillStyle = hexToRgba(morph.outline, 0.84);
    traceRoundedRectPath(ctx, cx - 36, cy - 4.5, 72, 9, 4.5);
    ctx.fill();
    ctx.strokeStyle = morph.highlight;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    drawMicroDiamond(ctx, cx, cy, 4.5, morph.accent, morph.outline);
    drawMicroDiamond(ctx, cx - 22, cy, 2.2, morph.highlight);
    drawMicroDiamond(ctx, cx + 22, cy, 2.2, morph.highlight);
    ctx.restore();
  };
  drawKeystone(cardW / 2, inset / 2);
  drawKeystone(cardW / 2, cardH - inset / 2);

  // Left & Right Midpoint Rail Clasps
  const drawSideClasp = (cx: number, cy: number) => {
    ctx.save();
    ctx.fillStyle = hexToRgba(morph.outline, 0.84);
    traceRoundedRectPath(ctx, cx - 4.5, cy - 26, 9, 52, 4.5);
    ctx.fill();
    ctx.strokeStyle = morph.highlight;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    drawMicroDiamond(ctx, cx, cy, 3.8, morph.accent, morph.outline);
    ctx.restore();
  };
  drawSideClasp(inset / 2, cardH / 2);
  drawSideClasp(cardW - inset / 2, cardH / 2);

  // 5. Crisp Outer Card Edge Separation (ensures bold pop against Discord dark background)
  traceRoundedRectPath(ctx, 1, 1, cardW - 2, cardH - 2, cardRadius - 1);
  ctx.strokeStyle = hexToRgba(morph.outline, 0.9);
  ctx.lineWidth = 2;
  ctx.stroke();

  traceRoundedRectPath(ctx, 2.5, 2.5, cardW - 5, cardH - 5, cardRadius - 2.5);
  ctx.strokeStyle = hexToRgba(morph.accent, 0.52);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}

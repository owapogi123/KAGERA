import type { FrameId } from "../data/cosmetics";
import { CARD_H, CARD_W } from "./cardLayout";
import {
  type FrameTransitionMode,
  type FrameTransitionParticle,
  computeFrameTransitionEnvelope,
  computeFrameTransitionParticles,
  getFrameEffectTheme,
} from "./frameEffects";

const CARD_RADIUS = 22;

/**
 * Minimal structural 2D canvas context interface satisfied by both browser
 * CanvasRenderingContext2D and @napi-rs/canvas SKRSContext2D.
 */
export interface SharedCanvas2DContext {
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number
  ): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): {
    addColorStop(offset: number, color: string): void;
  };
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): {
    addColorStop(offset: number, color: string): void;
  };
  globalAlpha: number;
  globalCompositeOperation: string;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  shadowColor: string;
  shadowBlur: number;
}

function traceRoundedRect(
  ctx: SharedCanvas2DContext,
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

function drawTransitionParticle(
  ctx: SharedCanvas2DContext,
  p: FrameTransitionParticle,
  glowRgb: readonly [number, number, number]
): void {
  const [gr, gg, gb] = glowRgb;
  ctx.save();
  ctx.globalAlpha = p.alpha;

  if (p.kind === "sparkle") {
    // Soft radial halo behind crisp 4-point star sparkle
    ctx.globalCompositeOperation = "screen";
    const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.5);
    halo.addColorStop(0, `rgba(${gr}, ${gg}, ${gb}, 0.55)`);
    halo.addColorStop(1, `rgba(${gr}, ${gg}, ${gb}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - p.size);
    ctx.quadraticCurveTo(p.x, p.y, p.x + p.size, p.y);
    ctx.quadraticCurveTo(p.x, p.y, p.x, p.y + p.size);
    ctx.quadraticCurveTo(p.x, p.y, p.x - p.size, p.y);
    ctx.quadraticCurveTo(p.x, p.y, p.x, p.y - p.size);
    ctx.closePath();
    ctx.fill();
  } else if (p.kind === "bracket") {
    // Precision glowing corner-tick spark for Corner Bracket Collector Slab
    ctx.globalCompositeOperation = "screen";
    const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.3);
    halo.addColorStop(0, `rgba(${gr}, ${gg}, ${gb}, 0.58)`);
    halo.addColorStop(1, `rgba(${gr}, ${gg}, ${gb}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 2.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "square";
    const arm = p.size * 1.15;
    ctx.beginPath();
    ctx.moveTo(-arm * 0.5, arm * 0.5);
    ctx.lineTo(-arm * 0.5, -arm * 0.5);
    ctx.lineTo(arm * 0.5, -arm * 0.5);
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(-arm * 0.5, -arm * 0.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (p.kind === "ember") {
    ctx.globalCompositeOperation = "screen";
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.4);
    glow.addColorStop(0, p.color);
    glow.addColorStop(0.42, `rgba(${gr}, ${gg}, ${gb}, 0.52)`);
    glow.addColorStop(1, `rgba(${gr}, ${gg}, ${gb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (p.kind === "petal") {
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 248, 252, 0.85)";
    ctx.beginPath();
    ctx.ellipse(-p.size * 0.2, -p.size * 0.08, p.size * 0.42, p.size * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws the synchronized perimeter glow, diagonal foil shimmer, lock-in flash burst,
 * and frame-themed particles in 600x840 card space (used identically by Discord GIFs and Web Workshop).
 */
export function drawFrameTransitionOverlay(
  ctx: SharedCanvas2DContext,
  frameId: FrameId,
  mode: FrameTransitionMode,
  progress: number
): void {
  const env = computeFrameTransitionEnvelope(progress, mode);
  const theme = getFrameEffectTheme(frameId);
  const [gr, gg, gb] = theme.glowRgb;
  const [sr, sg, sb] = theme.shimmerRgb;

  ctx.save();

  // 1. Diagonal foil shimmer sweep across the card surface
  if (env.shimmerAlpha > 0.01) {
    const cx = env.shimmerPosition * (CARD_W + CARD_H * 0.45) - 110;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const sheen = ctx.createLinearGradient(cx - 135, 0, cx + 135, 280);
    sheen.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, 0)`);
    sheen.addColorStop(0.35, `rgba(${gr}, ${gg}, ${gb}, ${(env.shimmerAlpha * 0.28).toFixed(3)})`);
    sheen.addColorStop(0.5, `rgba(${sr}, ${sg}, ${sb}, ${(env.shimmerAlpha * 0.56).toFixed(3)})`);
    sheen.addColorStop(0.65, `rgba(${gr}, ${gg}, ${gb}, ${(env.shimmerAlpha * 0.24).toFixed(3)})`);
    sheen.addColorStop(1, `rgba(${sr}, ${sg}, ${sb}, 0)`);
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.restore();
  }

  // 2. Pulsing frame-themed perimeter glow (outer soft bloom + crisp inner hairline highlight)
  if (env.rimGlowAlpha > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";

    // Soft wide edge halo
    traceRoundedRect(ctx, 9, 9, CARD_W - 18, CARD_H - 18, CARD_RADIUS - 4);
    ctx.strokeStyle = `rgba(${gr}, ${gg}, ${gb}, ${(env.rimGlowAlpha * 0.42).toFixed(3)})`;
    ctx.lineWidth = mode === "apply" ? 16 : 11;
    ctx.stroke();

    // Focused luminous pinstripe tracing the frame contour
    traceRoundedRect(ctx, 14, 14, CARD_W - 28, CARD_H - 28, 14);
    ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, ${(env.rimGlowAlpha * 0.85).toFixed(3)})`;
    ctx.lineWidth = mode === "apply" ? 3.2 : 2.2;
    ctx.stroke();

    // Subtle corner highlight flares
    const cornerPoints = [
      [18, 18],
      [CARD_W - 18, 18],
      [18, CARD_H - 18],
      [CARD_W - 18, CARD_H - 18],
    ];
    for (const [cx, cy] of cornerPoints) {
      const r = mode === "apply" ? 56 : 40;
      const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      cg.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${(env.rimGlowAlpha * 0.72).toFixed(3)})`);
      cg.addColorStop(0.45, `rgba(${gr}, ${gg}, ${gb}, ${(env.rimGlowAlpha * 0.26).toFixed(3)})`);
      cg.addColorStop(1, `rgba(${gr}, ${gg}, ${gb}, 0)`);
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // 3. Celebratory lock-in flash & expanding wave ring on "apply"
  if (env.flashAlpha > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";

    // Edge-weighted radiant bloom (keeps center portrait clear, brightens frame perimeter)
    const radial = ctx.createRadialGradient(
      CARD_W / 2,
      CARD_H / 2,
      CARD_W * 0.24,
      CARD_W / 2,
      CARD_H / 2,
      CARD_H * 0.62
    );
    radial.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, 0)`);
    radial.addColorStop(0.62, `rgba(${gr}, ${gg}, ${gb}, ${(env.flashAlpha * 0.24).toFixed(3)})`);
    radial.addColorStop(1, `rgba(${sr}, ${sg}, ${sb}, ${(env.flashAlpha * 0.68).toFixed(3)})`);
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Expanding luminous rectangular shockwave ring settling into the border
    const expandInset = Math.max(4, 38 - env.burstRadiusRatio * 34);
    traceRoundedRect(
      ctx,
      expandInset,
      expandInset,
      CARD_W - expandInset * 2,
      CARD_H - expandInset * 2,
      Math.max(8, CARD_RADIUS - expandInset * 0.3)
    );
    ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, ${(env.flashAlpha * 0.9).toFixed(3)})`;
    ctx.lineWidth = 4.5 - env.burstRadiusRatio * 2.5;
    ctx.stroke();

    ctx.restore();
  }

  // 4. Deterministic frame-themed particles
  const particles = computeFrameTransitionParticles(frameId, mode, progress, CARD_W, CARD_H);
  for (const p of particles) {
    drawTransitionParticle(ctx, p, theme.glowRgb);
  }

  ctx.restore();
}

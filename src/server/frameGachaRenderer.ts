import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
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

function drawGoldLeafFlake(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  size: number,
  angle: number,
  alpha: number,
  fill = "#C99E44"
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(-size * 0.65, -size * 0.35);
  ctx.lineTo(size * 0.55, -size * 0.52);
  ctx.lineTo(size * 0.72, size * 0.42);
  ctx.lineTo(-size * 0.48, size * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawInkPetal(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  size: number,
  angle: number,
  fill: string,
  stroke: string,
  alpha: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.bezierCurveTo(size * 0.58, -size * 0.32, size * 0.46, size * 0.55, 0, size);
  ctx.bezierCurveTo(-size * 0.32, size * 0.42, -size * 0.44, -size * 0.32, 0, -size);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.restore();
}

function drawBrushArcStroke(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startAng: number,
  endAng: number,
  color: string,
  maxWidth: number
) {
  const segs = 44;
  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const a0 = startAng + (endAng - startAng) * t0;
    const a1 = startAng + (endAng - startAng) * t1;
    const taper = Math.sin(((t0 + t1) / 2) * Math.PI);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.5, maxWidth * taper);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry);
    ctx.lineTo(cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws organic handmade Japanese washi paper fibers & faint sumi paper specks inside a card.
 */
function drawWashiTexture(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, seed: number) {
  ctx.save();
  // Subtle deckle fiber lines
  ctx.strokeStyle = "rgba(88, 74, 54, 0.055)";
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 26; i++) {
    const h1 = ((Math.sin((i + seed * 31) * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const h2 = ((Math.sin((i + seed * 17) * 78.233) * 19341.213) % 1 + 1) % 1;
    const fx = x + h1 * w;
    const fy = y + h2 * h;
    const len = 10 + (i % 5) * 6;
    const ang = (h1 - 0.5) * 1.4;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
    ctx.stroke();
  }
  // Tiny handmade washi mineral flecks
  ctx.fillStyle = "rgba(42, 34, 24, 0.065)";
  for (let i = 0; i < 18; i++) {
    const h1 = ((Math.sin((i + seed * 53) * 41.23) * 24634.6345) % 1 + 1) % 1;
    const h2 = ((Math.sin((i + seed * 29) * 93.17) * 15731.743) % 1 + 1) % 1;
    ctx.fillRect(x + h1 * w, y + h2 * h, 1.3, 1.3);
  }
  ctx.restore();
}

/**
 * Computes a point traveling clockwise around a sharp woodblock scroll border at progress u in [0, 1).
 */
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

function drawBrushBorderTraveler(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  u: number,
  colorRgb: string,
  tailLen = 0.14
) {
  ctx.save();
  const steps = 14;
  for (let s = 0; s < steps; s++) {
    const p0 = rectPerimeterPoint(x, y, w, h, u - (s / steps) * tailLen);
    const p1 = rectPerimeterPoint(x, y, w, h, u - ((s + 1) / steps) * tailLen);
    const alpha = Math.pow(1 - s / steps, 1.7) * 0.88;
    ctx.strokeStyle = `rgba(${colorRgb}, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 2.8 * (1 - s / steps) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p0.px, p0.py);
    ctx.lineTo(p1.px, p1.py);
    ctx.stroke();
  }
  ctx.restore();
}

// ===========================================================================
// BESPOKE SUMI-E INK WASH PER-RELIC LIVING ANIMATIONS (ZERO AI NEON SLOP!)
// ===========================================================================

interface RelicStageGeometry {
  cx: number;
  cy: number;
  iconSize: number;
}

/**
 * 1) COMMON — SUMI-E ASTRAL ORRERY (墨円相)
 * Living Motion: Calligraphic rotating sumi-ink & indigo brush arcs sweeping behind & in front,
 * 3 fluttering hand-inked paper ofuda talismans gliding in 3D elliptical orbit,
 * gentle indigo ai-zome ink-wash compass breath, rising ink droplets & gold-leaf flecks.
 */
function drawSumieCommonStage(
  ctx: SKRSContext2D,
  icon: Image | null,
  g: RelicStageGeometry,
  phase01: number,
  intensity = 1
) {
  const tau = phase01 * Math.PI * 2;
  const breath = 0.5 + 0.5 * Math.sin(tau);
  const floatY = Math.sin(tau) * 4.5 * intensity;
  const tilt = Math.sin(tau) * 0.042 * intensity;
  const r = g.iconSize * 0.52;

  // Soft watercolor indigo ai-zome ink-wash pool behind compass core (matte pigment wash!)
  const wash = ctx.createRadialGradient(g.cx, g.cy + floatY, 4, g.cx, g.cy + floatY, r * 1.15);
  wash.addColorStop(0, `rgba(38, 72, 128, ${(0.18 + 0.09 * breath).toFixed(3)})`);
  wash.addColorStop(0.55, `rgba(26, 48, 86, ${(0.08 + 0.04 * breath).toFixed(3)})`);
  wash.addColorStop(1, "rgba(26, 48, 86, 0)");
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(g.cx, g.cy + floatY, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Subtle sumi-ink shadow ground ellipse under levitating Enso
  ctx.fillStyle = `rgba(18, 16, 18, ${(0.11 + 0.05 * (1 - breath)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(g.cx, g.cy + g.iconSize * 0.52, r * 0.68, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 3D inclined calligraphic brush-arc ring (back pass vs front pass)
  const drawBrushOrbit = (frontPass: boolean) => {
    ctx.save();
    ctx.translate(g.cx, g.cy + floatY);
    ctx.rotate(-0.34 + Math.sin(tau) * 0.05);
    drawBrushArcStroke(
      ctx,
      0,
      0,
      r * 1.12,
      r * 0.31,
      frontPass ? 0.08 : Math.PI + 0.08,
      frontPass ? Math.PI - 0.08 : Math.PI * 2 - 0.08,
      frontPass ? "rgba(22, 36, 68, 0.72)" : "rgba(22, 36, 68, 0.24)",
      frontPass ? 3.2 : 1.8
    );
    ctx.restore();
  };

  // 3 fluttering hand-inked paper ofuda talismans gliding on 3D inclined orbit!
  const drawOrbitingOfuda = (frontPass: boolean) => {
    const tiltAng = -0.34 + Math.sin(tau) * 0.05;
    const rx = r * 1.12;
    const ry = r * 0.31;
    for (let i = 0; i < 3; i++) {
      const a = tau + (i * Math.PI * 2) / 3;
      const isFront = Math.sin(a) >= 0;
      if (isFront !== frontPass) continue;

      const lx = Math.cos(a) * rx;
      const ly = Math.sin(a) * ry;
      const px = g.cx + lx * Math.cos(tiltAng) - ly * Math.sin(tiltAng);
      const py = g.cy + floatY + lx * Math.sin(tiltAng) + ly * Math.cos(tiltAng);
      const depth = 0.74 + 0.32 * ((Math.sin(a) + 1) / 2);
      const cw = 11 * depth;
      const ch = 17 * depth;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.cos(a) * 0.25);
      ctx.globalAlpha = isFront ? 0.96 : 0.42;
      ctx.fillStyle = "#FBF6EA";
      ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
      ctx.strokeStyle = "#161518";
      ctx.lineWidth = 1.1;
      ctx.strokeRect(-cw / 2, -ch / 2, cw, ch);
      // Tiny red hanko seal + sumi brush stroke inside talisman
      ctx.fillStyle = "#C91E24";
      ctx.fillRect(-2 * depth, -ch * 0.34, 4 * depth, 4 * depth);
      ctx.strokeStyle = "#1B1A1E";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, -ch * 0.06);
      ctx.lineTo(0, ch * 0.34);
      ctx.stroke();
      ctx.restore();
    }
  };

  // Back pass
  drawBrushOrbit(false);
  drawOrbitingOfuda(false);

  // Rising pine-soot ink specks & flat kinpaku gold-leaf flakes
  for (let m = 0; m < 6; m++) {
    const p = (phase01 + m * 0.167) % 1;
    const mx = g.cx + Math.sin(p * Math.PI * 2 + m * 1.9) * (r * 0.88);
    const my = g.cy + r * 0.82 - p * (r * 1.72);
    const alpha = Math.sin(p * Math.PI) * 0.8;
    if (m % 2 === 0) {
      drawGoldLeafFlake(ctx, mx, my, 3.2, p * Math.PI * 2 + m, alpha, "#C59A3E");
    } else {
      ctx.fillStyle = `rgba(22, 20, 24, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(mx, my, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Draw Sumi-e Astral Orrery Relic with slow Zen gyroscopic sway
  if (icon) {
    ctx.save();
    ctx.translate(g.cx, g.cy + floatY);
    ctx.rotate(tilt);
    ctx.drawImage(icon, -g.iconSize / 2, -g.iconSize / 2, g.iconSize, g.iconSize);
    ctx.restore();
  }

  // Front pass (calligraphic ink arc & ofuda passing cleanly IN FRONT!)
  drawBrushOrbit(true);
  drawOrbitingOfuda(true);
}

/**
 * 2) LEGENDARY — SUMI-E HIGANBANA MIRROR (彼岸花鏡)
 * Living Motion: Authentic top-pivot hanging shrine lantern pendulum swing pivoting from the
 * brushed black-ink torii branch, flowing sumi-ink & vermilion smoke wisps, drifting hand-brushed
 * spider-lily petals & hammered gold-leaf kinpaku flakes, and concentric sumi-ink water ripples!
 */
function drawSumieLegendaryStage(
  ctx: SKRSContext2D,
  icon: Image | null,
  g: RelicStageGeometry,
  phase01: number,
  intensity = 1
) {
  const tau = phase01 * Math.PI * 2;
  const pulse = 0.5 + 0.5 * Math.sin(tau);
  const swing = Math.sin(tau) * 0.064 * intensity;
  const lift = Math.cos(tau * 2) * 1.8 * intensity;
  const r = g.iconSize * 0.52;

  // Expanding concentric sumi-ink & vermilion water ripples beneath swinging tassel
  const pedY = g.cy + g.iconSize * 0.52;
  for (let k = 0; k < 2; k++) {
    const rp = (phase01 + k * 0.5) % 1;
    ctx.save();
    ctx.strokeStyle =
      k === 0
        ? `rgba(26, 22, 24, ${((1 - rp) * 0.34).toFixed(3)})`
        : `rgba(196, 30, 38, ${((1 - rp) * 0.36).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(g.cx, pedY, r * (0.28 + rp * 0.72), 3 + rp * 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Subtle vermilion-ink sun wash behind the mirror (authentic watercolor pigment stain on washi!)
  const sunWash = ctx.createRadialGradient(g.cx, g.cy + 4, 8, g.cx, g.cy + 4, r * 1.15);
  sunWash.addColorStop(0, `rgba(202, 34, 42, ${(0.18 + 0.08 * pulse).toFixed(3)})`);
  sunWash.addColorStop(0.6, `rgba(166, 28, 34, ${(0.07 + 0.04 * pulse).toFixed(3)})`);
  sunWash.addColorStop(1, "rgba(166, 28, 34, 0)");
  ctx.fillStyle = sunWash;
  ctx.beginPath();
  ctx.arc(g.cx, g.cy + 4, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Flowing hand-brushed sumi-ink & vermilion mist curls weaving behind mirror
  ctx.save();
  for (let s = 0; s < 2; s++) {
    ctx.beginPath();
    const baseY = g.cy + 14 + s * 16;
    for (let sx = -r * 1.12; sx <= r * 1.12; sx += 5) {
      const norm = sx / (r * 1.12);
      const env = 1 - norm * norm;
      const wave = Math.sin(norm * Math.PI * 2.1 - tau + s * 1.8) * 12 * env;
      if (sx === -r * 1.12) ctx.moveTo(g.cx + sx, baseY + wave);
      else ctx.lineTo(g.cx + sx, baseY + wave);
    }
    ctx.strokeStyle =
      s === 0
        ? `rgba(28, 24, 26, ${(0.22 + 0.08 * pulse).toFixed(3)})`
        : `rgba(198, 32, 38, ${(0.26 + 0.1 * pulse).toFixed(3)})`;
    ctx.lineWidth = s === 0 ? 3.0 : 1.7;
    ctx.stroke();
  }
  ctx.restore();

  // Back drifting hand-inked spider-lily petals
  for (let p = 0; p < 3; p++) {
    const prog = (phase01 + p * 0.333) % 1;
    const px = g.cx + Math.sin(prog * Math.PI * 2 + p * 2.1) * (r * 0.88);
    const py = g.cy + r * 0.88 - prog * (r * 1.82);
    const alpha = Math.sin(prog * Math.PI) * 0.62;
    drawInkPetal(ctx, px, py, 5.2, prog * Math.PI * 2 + p, "#B81D25", "#1C1819", alpha);
  }

  // Draw Sumi-e Higanbana Mirror with true top-pivot hanging shrine pendulum sway!
  if (icon) {
    const pivotY = g.cy - g.iconSize * 0.37 + lift;
    ctx.save();
    ctx.translate(g.cx, pivotY);
    ctx.rotate(swing);
    ctx.drawImage(icon, -g.iconSize / 2, -g.iconSize * 0.13, g.iconSize, g.iconSize);
    ctx.restore();
  }

  // Foreground drifting vermilion higanbana petals & flat hammered gold-leaf kinpaku flakes
  for (let p = 0; p < 6; p++) {
    const prog = (phase01 + 0.14 + p * 0.167) % 1;
    const px = g.cx + Math.cos(prog * Math.PI * 2 + p * 1.4) * (r * 0.86);
    const py = g.cy + r * 0.85 - prog * (r * 1.78);
    const alpha = Math.sin(prog * Math.PI) * 0.92;
    if (p % 2 === 0) {
      drawInkPetal(ctx, px, py, 6.0, -prog * Math.PI * 2 + p, "#D4222A", "#141214", alpha);
    } else {
      drawGoldLeafFlake(ctx, px, py, 3.8, prog * Math.PI * 2 + p, alpha, "#CE9F3E");
    }
  }
}

/**
 * 3) MYTHIC — SUMI-E SOVEREIGN ECLIPSE (覇蝕)
 * Living Motion: Swirling pine-soot sumi-ink & hammered gold-leaf kintsugi eclipse vortex
 * RIGHT INSIDE THE HOLLOW CENTER behind the ceremonial katana, expanding calligraphic brush-stroke
 * shockwaves, crisp iaijutsu silver-white blade glint sweeping vertically up the katana,
 * vermilion hanko pulse, and opposing drifting ivory-gold plumes vs raw black ink feathers & splatters!
 */
function drawSumieMythicStage(
  ctx: SKRSContext2D,
  icon: Image | null,
  g: RelicStageGeometry,
  phase01: number,
  intensity = 1
) {
  const tau = phase01 * Math.PI * 2;
  const surge = 0.5 + 0.5 * Math.sin(tau);
  const floatY = Math.sin(tau) * 5.2 * intensity;
  const scaleBreath = 1 + 0.028 * Math.sin(tau) * intensity;
  const r = g.iconSize * 0.52;

  // Dramatic asymmetric sumi-ink brush wash shadow on right half & subtle gold-leaf warmth on left
  const leftWash = ctx.createRadialGradient(
    g.cx - 26,
    g.cy + floatY,
    4,
    g.cx - 26,
    g.cy + floatY,
    r * 1.05
  );
  leftWash.addColorStop(0, `rgba(206, 158, 62, ${(0.22 + 0.1 * surge).toFixed(3)})`);
  leftWash.addColorStop(1, "rgba(206, 158, 62, 0)");
  ctx.fillStyle = leftWash;
  ctx.beginPath();
  ctx.arc(g.cx - 26, g.cy + floatY, r * 1.05, 0, Math.PI * 2);
  ctx.fill();

  const rightWash = ctx.createRadialGradient(
    g.cx + 26,
    g.cy + floatY,
    4,
    g.cx + 26,
    g.cy + floatY,
    r * 1.1
  );
  rightWash.addColorStop(0, `rgba(18, 16, 20, ${(0.2 + 0.08 * surge).toFixed(3)})`);
  rightWash.addColorStop(1, "rgba(18, 16, 20, 0)");
  ctx.fillStyle = rightWash;
  ctx.beginPath();
  ctx.arc(g.cx + 26, g.cy + floatY, r * 1.1, 0, Math.PI * 2);
  ctx.fill();

  // Expanding calligraphic black-ink & kintsugi gold-leaf shockwave brush rings!
  for (let ring = 0; ring < 2; ring++) {
    const p = (phase01 + ring * 0.5) % 1;
    const rad = r * (0.44 + p * 0.82);
    const alpha = Math.pow(1 - p, 1.5) * 0.55;
    drawBrushArcStroke(
      ctx,
      g.cx,
      g.cy + floatY,
      rad,
      rad,
      tau * 0.4 + ring * Math.PI,
      tau * 0.4 + ring * Math.PI + Math.PI * 1.35,
      ring === 0
        ? `rgba(20, 18, 22, ${alpha.toFixed(3)})`
        : `rgba(198, 150, 54, ${(alpha * 1.15).toFixed(3)})`,
      3.4 * (1 - p) + 0.6
    );
  }

  // LIVE HOLLOW-RING ECLIPSE VORTEX shining cleanly inside the transparent Enso center behind the katana!
  ctx.save();
  ctx.translate(g.cx, g.cy + floatY + 2);
  const portalR = g.iconSize * 0.19;
  // Subtle crimson-gold solar eclipse disk inside hollow center
  const eclipseG = ctx.createRadialGradient(0, 0, 2, 0, 0, portalR);
  eclipseG.addColorStop(0, `rgba(202, 30, 38, ${(0.24 + 0.14 * surge).toFixed(3)})`);
  eclipseG.addColorStop(0.55, `rgba(198, 152, 58, ${(0.22 + 0.12 * surge).toFixed(3)})`);
  eclipseG.addColorStop(1, "rgba(18, 16, 20, 0)");
  ctx.fillStyle = eclipseG;
  ctx.beginPath();
  ctx.arc(0, 0, portalR, 0, Math.PI * 2);
  ctx.fill();

  // Rotating calligraphic ink-and-gold vortex tendrils inside the hollow ring
  drawBrushArcStroke(
    ctx,
    0,
    0,
    portalR * 0.72,
    portalR * 0.72,
    tau,
    tau + Math.PI * 1.25,
    `rgba(20, 18, 22, ${(0.45 + 0.2 * surge).toFixed(3)})`,
    2.6
  );
  drawBrushArcStroke(
    ctx,
    0,
    0,
    portalR * 0.52,
    portalR * 0.52,
    -tau + 1.2,
    -tau + 1.2 + Math.PI * 1.15,
    `rgba(206, 156, 52, ${(0.65 + 0.25 * surge).toFixed(3)})`,
    2.2
  );
  ctx.restore();

  // Draw Sumi-e Sovereign Eclipse Relic with rhythmic power-surge levitation
  if (icon) {
    ctx.save();
    ctx.translate(g.cx, g.cy + floatY);
    ctx.scale(scaleBreath, scaleBreath);
    ctx.drawImage(icon, -g.iconSize / 2, -g.iconSize / 2, g.iconSize, g.iconSize);

    // Razor-sharp iaijutsu metallic-white & gold gleam sweeping cleanly up the ceremonial katana blade!
    const sweepY = (0.36 - phase01 * 0.58) * g.iconSize;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const bladeFlash = ctx.createRadialGradient(0, sweepY, 0.5, 0, sweepY, g.iconSize * 0.11);
    bladeFlash.addColorStop(0, "rgba(255, 250, 232, 0.85)");
    bladeFlash.addColorStop(0.5, "rgba(222, 178, 86, 0.35)");
    bladeFlash.addColorStop(1, "rgba(222, 178, 86, 0)");
    ctx.fillStyle = bladeFlash;
    ctx.beginPath();
    ctx.ellipse(0, sweepY, g.iconSize * 0.045, g.iconSize * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle crimson hanko pulse on the square seal near the katana hilt
    const hankoY = -g.iconSize * 0.24;
    ctx.strokeStyle = `rgba(210, 30, 38, ${(0.25 + 0.45 * surge).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    const hSize = 16 + surge * 5;
    ctx.strokeRect(-hSize / 2, hankoY - hSize / 2, hSize, hSize);
    ctx.restore();
  }

  // Opposing living brushwork currents: hammered gold-leaf flakes (left) vs jet-black sumi ink plumes (right)
  for (let i = 0; i < 4; i++) {
    const p = (phase01 + i * 0.25) % 1;
    const alpha = Math.sin(p * Math.PI) * 0.88;

    // Left: fluttering hammered gold-leaf kinpaku flake
    const lx = g.cx - r * (0.48 + (i % 2) * 0.32) + Math.sin(p * Math.PI * 2 + i) * 9;
    const ly = g.cy + r * 0.8 - p * (r * 1.72);
    drawGoldLeafFlake(ctx, lx, ly, 4.4, p * Math.PI * 2 + i, alpha, "#C99A3B");

    // Right: drifting raw black sumi-ink feather & crimson ink drop
    const p2 = (p + 0.32) % 1;
    const a2 = Math.sin(p2 * Math.PI) * 0.88;
    const rx = g.cx + r * (0.48 + (i % 2) * 0.32) + Math.cos(p2 * Math.PI * 2 + i) * 9;
    const ry = g.cy + r * 0.82 - p2 * (r * 1.76);
    drawInkPetal(
      ctx,
      rx,
      ry,
      5.6,
      0.5 + Math.sin(tau + i) * 0.35,
      i % 2 === 0 ? "#171519" : "#C91E24",
      "#0E0D10",
      a2
    );
  }
}

function drawRelicChoreographyById(
  ctx: SKRSContext2D,
  relicId: FrameRelicId,
  icon: Image | null,
  geom: RelicStageGeometry,
  phase01: number,
  intensity = 1
) {
  if (relicId === "relic_common") {
    drawSumieCommonStage(ctx, icon, geom, phase01, intensity);
  } else if (relicId === "relic_legendary") {
    drawSumieLegendaryStage(ctx, icon, geom, phase01, intensity);
  } else {
    drawSumieMythicStage(ctx, icon, geom, phase01, intensity);
  }
}

/**
 * Renders a seamlessly looping Sumi-e Washi Collector's Scroll animated GIF (820x370, 28 frames)
 * showcasing the 3 authentic Japanese Sumi-e Frame Relics — warm handmade washi paper cards inside
 * a stark pine-soot sumi obsidian gallery, each with bespoke living ink brushwork & gold-leaf motion!
 */
export async function renderFrameRelicsShopShowcaseGif(
  options: { forceRegenerate?: boolean; frameCount?: number } = {}
): Promise<Buffer> {
  if (cachedShopShowcaseGif && !options.forceRegenerate && !options.frameCount) {
    return cachedShopShowcaseGif;
  }

  const icons = await Promise.all(FRAME_RELICS.map((r) => loadPublicRelicIcon(r.id)));
  const W = RELIC_SHOP_GIF_W;
  const H = RELIC_SHOP_GIF_H;
  const frameCount = Math.max(12, Math.min(32, options.frameCount ?? 28));

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const cardW = 248;
  const cardH = 304;
  const gap = 16;
  const startX = Math.round((W - (cardW * 3 + gap * 2)) / 2);
  const cardY = 48;

  const drawFrameAt = (phase01: number): Uint8ClampedArray => {
    const tau = phase01 * Math.PI * 2;
    const pulse = 0.5 + 0.5 * Math.sin(tau);

    // 1. Stark Pine-Soot Sumi-Ink Obsidian Gallery Surround (#0D0C0E)
    ctx.fillStyle = "#0D0C0E";
    ctx.fillRect(0, 0, W, H);

    // Subtle gold-leaf architectural frame lines on obsidian surround
    ctx.strokeStyle = "rgba(206, 166, 92, 0.14)";
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, W - 16, H - 16);

    // Top gallery editorial header with vermilion Hanko square stamp
    ctx.fillStyle = "#C91E24";
    ctx.fillRect(startX, 17, 9, 13);
    ctx.font = `800 13.5px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#F2ECE0";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("KAGERA  //  SUMI-E FRAME RELICS", startX + 16, 24);

    // Pulsing vermilion seal indicator on top-right
    ctx.fillStyle = `rgba(201, 30, 36, ${(0.55 + 0.45 * pulse).toFixed(3)})`;
    ctx.fillRect(W - startX - 162, 21, 6, 6);
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.fillStyle = "rgba(242, 236, 224, 0.72)";
    ctx.textAlign = "right";
    ctx.fillText("LIVE DYNAMIC SCARCITY", W - startX, 24);

    ctx.strokeStyle = "rgba(242, 236, 224, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(startX, 39);
    ctx.lineTo(W - startX, 39);
    ctx.stroke();

    // 2. Render each of the 3 Handmade Japanese Washi Scroll Relic Cards
    FRAME_RELICS.forEach((relic, idx) => {
      const x = startX + idx * (cardW + gap);
      const y = cardY;
      const cx = x + cardW / 2;
      const cy = y + 132;
      const iconSize = relic.id === "relic_mythic" ? 194 : 186;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cardW, cardH);
      ctx.clip();

      // Authentic warm handmade Japanese Washi Paper surface (subtle tint per tier — ZERO neon!)
      const washiGrad = ctx.createLinearGradient(x, y, x, y + cardH);
      if (relic.id === "relic_common") {
        // Cool Kyoto ivory-white washi
        washiGrad.addColorStop(0, "#F5F1E7");
        washiGrad.addColorStop(1, "#E8E1D2");
      } else if (relic.id === "relic_legendary") {
        // Warm aged shrine mulberry washi
        washiGrad.addColorStop(0, "#F5EEE1");
        washiGrad.addColorStop(1, "#E7DBC8");
      } else {
        // Imperial kinpaku gold-dusted parchment washi
        washiGrad.addColorStop(0, "#F6EFE0");
        washiGrad.addColorStop(0.55, "#ECE2CD");
        washiGrad.addColorStop(1, "#E4D5B8");
      }
      ctx.fillStyle = washiGrad;
      ctx.fillRect(x, y, cardW, cardH);

      // Subtle paper fiber grain
      drawWashiTexture(ctx, x, y, cardW, cardH, idx + 1);

      // Faint inner woodblock scroll pinstripe margin
      ctx.strokeStyle =
        relic.id === "relic_mythic" ? "rgba(182, 134, 46, 0.45)" : "rgba(22, 20, 24, 0.22)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 6, y + 6, cardW - 12, cardH - 68);

      // BESPOKE PER-RELIC LIVING SUMI-E INK CHOREOGRAPHY
      drawRelicChoreographyById(ctx, relic.id, icons[idx], { cx, cy, iconSize }, phase01, 1);

      // Top Traditional Woodblock Hanko Chop Badge (ZERO glossy pills!)
      const badgeW = 94;
      const badgeH = 19;
      const badgeX = x + 12;
      const badgeY = y + 11;
      ctx.fillStyle =
        relic.id === "relic_common"
          ? "#1E3A6E"
          : relic.id === "relic_legendary"
            ? "#B81D24"
            : "#141216";
      ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
      ctx.strokeStyle = relic.id === "relic_mythic" ? "#C99A3B" : "#F5F0E4";
      ctx.lineWidth = 1;
      ctx.strokeRect(badgeX + 1.5, badgeY + 1.5, badgeW - 3, badgeH - 3);

      ctx.font = `800 9.5px ${FONT_MONO}`;
      ctx.fillStyle = relic.id === "relic_mythic" ? "#F3D382" : "#F7F2E6";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(relic.tierLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

      // Subtle Japanese woodblock tier chop on top-right
      ctx.font = `700 9.5px ${FONT_MONO}`;
      ctx.fillStyle = "rgba(22, 20, 24, 0.55)";
      ctx.textAlign = "right";
      ctx.fillText(
        relic.id === "relic_common" ? "I · INK" : relic.id === "relic_legendary" ? "II · SHRINE" : "III · CROWN",
        x + cardW - 12,
        badgeY + badgeH / 2 + 0.5
      );

      // Bottom Stark Sumi-Ink Woodblock Nameplate Bar
      const footH = 60;
      const footY = y + cardH - footH;
      ctx.fillStyle = "#111013";
      ctx.fillRect(x, footY, cardW, footH);

      // Sharp vermilion/gold lacquer divider line between washi paper and ink nameplate
      ctx.fillStyle =
        relic.id === "relic_common"
          ? "#2E5494"
          : relic.id === "relic_legendary"
            ? "#C91E24"
            : "#C99A3B";
      ctx.fillRect(x, footY, cardW, 2.5);

      // Relic Title
      ctx.font = `800 15px ${FONT_DISPLAY}`;
      ctx.fillStyle = "#F4EFE2";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(relic.name.toUpperCase(), cx, footY + 21);

      // Clean woodblock cost stamp
      const costText =
        relic.cost.slug === "gold"
          ? `${relic.cost.quantity.toLocaleString("en-US")} GOLD`
          : `${relic.cost.quantity.toLocaleString("en-US")} GEMS`;
      ctx.font = `800 10.5px ${FONT_MONO}`;
      ctx.fillStyle =
        relic.cost.slug === "gold"
          ? "#E8BE62"
          : relic.id === "relic_mythic"
            ? "#F2D280"
            : "#F07C74";
      ctx.fillText(`✦  ${costText}  ✦`, cx, footY + 43);

      ctx.restore();

      // Crisp exterior ink-woodblock frame border
      ctx.strokeStyle =
        relic.id === "relic_mythic" ? "rgba(206, 162, 70, 0.85)" : "rgba(242, 236, 224, 0.25)";
      ctx.lineWidth = relic.id === "relic_mythic" ? 1.8 : 1.2;
      ctx.strokeRect(x, y, cardW, cardH);

      // Smooth calligraphic perimeter ink/gold traveler hugging the exact scroll border!
      if (relic.id === "relic_common") {
        drawBrushBorderTraveler(ctx, x, y, cardW, cardH, phase01, "46, 84, 148", 0.14);
      } else if (relic.id === "relic_legendary") {
        drawBrushBorderTraveler(ctx, x, y, cardW, cardH, phase01, "201, 30, 36", 0.15);
        drawBrushBorderTraveler(ctx, x, y, cardW, cardH, (phase01 + 0.5) % 1, "201, 154, 59", 0.1);
      } else {
        drawBrushBorderTraveler(ctx, x, y, cardW, cardH, phase01, "218, 172, 74", 0.18);
        drawBrushBorderTraveler(ctx, x, y, cardW, cardH, (phase01 + 0.5) % 1, "201, 30, 36", 0.14);
      }
    });

    return ctx.getImageData(0, 0, W, H).data;
  };

  // Sample 3 key phases for a super clean, banding-free 256-color palette
  const sample0 = drawFrameAt(0);
  const sample1 = drawFrameAt(0.33);
  const sample2 = drawFrameAt(0.66);
  const combined = new Uint8ClampedArray(sample0.length * 3);
  combined.set(sample0, 0);
  combined.set(sample1, sample0.length);
  combined.set(sample2, sample0.length * 2);
  const palette = quantize(combined, 256, { format: "rgb565" });

  const gif = GIFEncoder();
  for (let i = 0; i < frameCount; i++) {
    const rgba = drawFrameAt(i / frameCount);
    const indexed = applyPalette(rgba, palette, "rgb565");
    gif.writeFrame(indexed, W, H, {
      palette: i === 0 ? palette : undefined,
      delay: 55,
      repeat: 0,
    });
  }

  gif.finish();
  const out = Buffer.from(gif.bytes());
  if (!options.frameCount) {
    cachedShopShowcaseGif = out;
  }
  return out;
}

export function clearRelicShowcaseCache(): void {
  cachedShopShowcaseGif = null;
  relicIconCache.clear();
}

const BAND_COLORS: Record<FrameRarityBand, string> = {
  standard: "#4B7AC4",
  refined: "#C99A3B",
  signature: "#D91B24",
  crown_mythic: "#E5B95C",
  sovereign_1of1: "#FF3B5C",
};

/**
 * Renders a Sumi-e Relic Invocation → Frame Reveal animated GIF (400x500, 22 frames):
 * Opens on handmade Japanese washi paper with the invoked Sumi-e Relic accelerating inside a
 * spinning calligraphic Enso seal → dramatic vermilion-ink slash flash → unveils the won Frame
 * on stark pine-soot obsidian with gold-leaf flecks and live dynamic odds plaque.
 */
export async function renderRelicInvocationRevealGif(input: {
  relic: FrameRelicDef;
  frameId: FrameId;
  band: FrameRarityBand;
  chancePct: number;
  frameCount?: number;
}): Promise<Buffer> {
  const { relic, frameId, band, chancePct } = input;
  const frameMeta = getFrameById(frameId);
  const relicIcon = await loadPublicRelicIcon(relic.id);
  const frameOverlay = frameMeta.overlayUrl
    ? await loadFrameOverlayOrPortrait(frameMeta.overlayUrl)
    : null;
  const samplePortrait = await loadFrameOverlayOrPortrait("/characters/gojo.png");

  const W = RELIC_REVEAL_GIF_W;
  const H = RELIC_REVEAL_GIF_H;
  const frameCount = Math.max(12, Math.min(26, input.frameCount ?? 22));
  const bandColor = BAND_COLORS[band];

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const drawStep = (idx: number): Uint8ClampedArray => {
    const p = idx / Math.max(1, frameCount - 1);
    const tau = p * Math.PI * 2;

    if (p < 0.46) {
      // Phase 1: Warm Japanese Washi paper stage with accelerating Sumi-e Relic & spinning Enso ink seal
      const washi = ctx.createLinearGradient(0, 0, 0, H);
      washi.addColorStop(0, "#F5EFE3");
      washi.addColorStop(1, "#E5DAC5");
      ctx.fillStyle = washi;
      ctx.fillRect(0, 0, W, H);
      drawWashiTexture(ctx, 0, 0, W, H, 9);

      const charge = p / 0.46;
      const accelPhase = (charge * charge * 1.7) % 1;
      const scale = 1 + charge * 0.14;
      const jitter = charge > 0.65 ? Math.sin(idx * 27) * (charge - 0.65) * 8 : 0;

      ctx.save();
      ctx.translate(W / 2 + jitter, H * 0.46);
      ctx.scale(scale, scale);
      ctx.translate(-W / 2, -H * 0.46);
      drawRelicChoreographyById(
        ctx,
        relic.id,
        relicIcon,
        { cx: W / 2, cy: H * 0.46, iconSize: 226 },
        accelPhase,
        1 + charge * 0.75
      );
      ctx.restore();

      // Tightening calligraphic pine-soot & vermilion brush seal ring
      const shrinkR = Math.max(30, 165 - charge * 92);
      drawBrushArcStroke(
        ctx,
        W / 2,
        H * 0.46,
        shrinkR,
        shrinkR,
        charge * Math.PI * 2.2,
        charge * Math.PI * 2.2 + Math.PI * 1.55,
        `rgba(18, 16, 20, ${(0.35 + charge * 0.55).toFixed(3)})`,
        3.5 + charge * 2
      );
      drawBrushArcStroke(
        ctx,
        W / 2,
        H * 0.46,
        shrinkR - 8,
        shrinkR - 8,
        -charge * Math.PI * 1.8,
        -charge * Math.PI * 1.8 + Math.PI * 1.15,
        `rgba(201, 30, 36, ${(0.25 + charge * 0.6).toFixed(3)})`,
        2.2
      );
    } else {
      // Phase 2: Stark Sumi-Ink Obsidian Gallery unveiling the Frame with gold-leaf & vermilion brush accents
      ctx.fillStyle = "#0E0D11";
      ctx.fillRect(0, 0, W, H);

      const revealP = Math.min(1, (p - 0.46) / 0.54);
      const easeOut = 1 - Math.pow(1 - revealP, 3);
      const cardW = 224;
      const cardH = Math.round((cardW * 840) / 600);
      const scale = 0.85 + 0.15 * easeOut;
      const cx = (W - cardW) / 2;
      const cy = 62;

      // Rotating calligraphic gold-leaf & ink ring behind unveiled card
      drawBrushArcStroke(
        ctx,
        W / 2,
        cy + cardH / 2,
        166,
        186,
        tau * 0.5,
        tau * 0.5 + Math.PI * 1.45,
        `${bandColor}66`,
        3.2
      );

      ctx.save();
      ctx.translate(W / 2, cy + cardH / 2);
      ctx.scale(scale, scale);
      ctx.translate(-W / 2, -(cy + cardH / 2));

      roundRect(ctx, cx, cy, cardW, cardH, 10);
      ctx.save();
      ctx.clip();
      ctx.fillStyle = "#16151B";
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

      // Orbiting hammered gold-leaf kinpaku flakes & vermilion petals
      for (let i = 0; i < 6; i++) {
        const a = tau + (i * Math.PI) / 3;
        const sx = W / 2 + Math.cos(a) * 144;
        const sy = cy + cardH / 2 + Math.sin(a) * 168;
        drawGoldLeafFlake(ctx, sx, sy, 4.5 + (i % 2) * 2, a, 0.92, i % 2 === 0 ? bandColor : "#F5EFE0");
      }
      ctx.restore();
    }

    // Dramatic ink-and-vermilion brush slash flash at p = 0.46
    const flashDist = Math.abs(p - 0.46);
    if (flashDist < 0.14) {
      const flashAlpha = Math.pow(1 - flashDist / 0.14, 1.4) * 0.92;
      ctx.fillStyle = `rgba(246, 238, 222, ${flashAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      // Razor-tapered diagonal vermilion ink iaijutsu katana slash across flash!
      ctx.save();
      ctx.fillStyle = `rgba(201, 30, 36, ${flashAlpha.toFixed(3)})`;
      const thick = 9 * (1 - flashDist / 0.14) + 2;
      ctx.beginPath();
      ctx.moveTo(16, H * 0.79);
      ctx.quadraticCurveTo(W * 0.48, H * 0.44 - thick, W - 16, H * 0.17);
      ctx.quadraticCurveTo(W * 0.52, H * 0.46 + thick, 16, H * 0.79);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Top Woodblock Header Plaque
    ctx.save();
    ctx.fillStyle = "#111014";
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
        ? `INVOKING ${relic.tierLabel} · ${relic.name.toUpperCase()}...`
        : `✦ ${FRAME_RARITY_LABELS[band].toUpperCase()} FRAME UNLOCKED ✦`,
      W / 2,
      28.5
    );

    // Bottom Woodblock Result Plaque
    ctx.fillStyle = "#111014";
    ctx.fillRect(18, H - 76, W - 36, 60);
    ctx.fillStyle = bandColor;
    ctx.fillRect(18, H - 76, W - 36, 2.5);
    ctx.strokeStyle = "rgba(242, 236, 224, 0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(18, H - 76, W - 36, 60);

    ctx.textAlign = "center";
    ctx.font = `800 17px ${FONT_DISPLAY}`;
    ctx.fillStyle = "#F4EFE2";
    ctx.fillText(
      p < 0.46 ? "UNSEALING SUMI-E RELIC..." : frameMeta.name.toUpperCase(),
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
  const sampleReveal = drawStep(frameCount - 2);
  const combined = new Uint8ClampedArray(sampleCharge.length * 2);
  combined.set(sampleCharge, 0);
  combined.set(sampleReveal, sampleCharge.length);
  const palette = quantize(combined, 256, { format: "rgb565" });

  const gif = GIFEncoder();
  for (let i = 0; i < frameCount; i++) {
    const rgba = drawStep(i);
    const indexed = applyPalette(rgba, palette, "rgb565");
    const isLast = i === frameCount - 1;
    gif.writeFrame(indexed, W, H, {
      palette: i === 0 ? palette : undefined,
      delay: isLast ? 1500 : 65,
      repeat: 0,
    });
  }

  gif.finish();
  return Buffer.from(gif.bytes());
}

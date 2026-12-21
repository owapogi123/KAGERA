import { type CharacterDef, getCharacterById, getCharacterMonogram } from "../data/characters";
import {
  type AuraId,
  type FrameId,
  type MorphPalette,
  getFrameById,
  getMorphById,
} from "../data/cosmetics";
import {
  type GlowCanvasContextLike,
  composeCardWithOpticalGlow,
  getCardGlowById,
} from "./cardGlows";
import { type ArtCropConfig, CARD_H, CARD_W, computeFullArtFitRect } from "./cardLayout";
import { isOgCode } from "./codes";
import {
  type OwnedCard,
  getPrintTier,
  resolveCharacterArtCrop,
  resolveCharacterArtUrl,
} from "./gacha";
import {
  DEFAULT_ART_FINISH,
  applyMattePaperGrainOverlay,
  applyPainterlyArtworkPass,
} from "./painterlyPost";
import {
  type FrameTransitionMode,
  computeFrameTransitionEnvelope,
} from "./frameEffects";
import {
  type SharedCanvas2DContext,
  drawFrameTransitionOverlay,
} from "./frameTransitionDraw";
import {
  type MorphCanvas2DLike,
  drawSculptedMorphChassis,
  getMorphApertureLayout,
  hexToRgba,
} from "./morphRenderer";
import { drawCharacterBackground } from "./pixelSprites";
import { getLoadedArtwork } from "./spriteCache";

export { CARD_H, CARD_W };
export const CARD_PIXEL_W = CARD_W;
export const CARD_PIXEL_H = CARD_H;

const CARD_RADIUS = 22;
const browserSignatureFrameCache = new Map<FrameId, HTMLImageElement>();

function getBrowserSignatureFrameImage(frameId: FrameId): HTMLImageElement | null {
  if (typeof window === "undefined" || typeof Image === "undefined") return null;
  const meta = getFrameById(frameId);
  if (!meta.overlayUrl) return null;
  let img = browserSignatureFrameCache.get(frameId);
  if (!img) {
    img = new window.Image();
    img.crossOrigin = "anonymous";
    img.src = meta.overlayUrl;
    browserSignatureFrameCache.set(frameId, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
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

/**
 * Clean, minimalist editorial typography & architectural crest card back
 * for characters without real 2D artwork assigned yet (zero procedural cartoon shapes).
 */
function drawMinimalistUnassignedCardBack(
  ctx: CanvasRenderingContext2D,
  char: CharacterDef,
  morph: MorphPalette
): void {
  ctx.save();

  // Matte archival charcoal base with subtle character accent undertone
  const baseGrad = ctx.createLinearGradient(0, 0, 0, CARD_H);
  baseGrad.addColorStop(0, "#15161E");
  baseGrad.addColorStop(0.5, "#111219");
  baseGrad.addColorStop(1, "#0B0C11");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Soft character-keyed radial atmospheric wash behind the crest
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

  // Architectural editorial vertical silhouette plate & hairlines
  const plateW = 300;
  const plateH = 420;
  const plateX = Math.round((CARD_W - plateW) / 2);
  const plateY = 148;

  ctx.strokeStyle = `${morph.mid}2E`;
  ctx.lineWidth = 1;
  traceRoundedRect(ctx, plateX, plateY, plateW, plateH, 150);
  ctx.stroke();

  // Inner concentric arch hairline
  ctx.strokeStyle = `${char.bgColors[2]}26`;
  traceRoundedRect(ctx, plateX + 16, plateY + 16, plateW - 32, plateH - 32, 134);
  ctx.stroke();

  // Subtle vertical axis & center diamond registration marks
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.beginPath();
  ctx.moveTo(CARD_W / 2, plateY - 36);
  ctx.lineTo(CARD_W / 2, plateY + 28);
  ctx.moveTo(CARD_W / 2, plateY + plateH - 28);
  ctx.lineTo(CARD_W / 2, plateY + plateH + 36);
  ctx.stroke();

  drawDiamond(ctx, CARD_W / 2, plateY, 5, `${morph.highlight}88`);
  drawDiamond(ctx, CARD_W / 2, plateY + plateH, 5, `${morph.highlight}88`);

  // Minimalist geometric bust silhouette shadow (abstract editorial print mark, never a cartoon face)
  ctx.fillStyle = "rgba(255, 255, 255, 0.032)";
  ctx.beginPath();
  ctx.arc(CARD_W / 2, 314, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(CARD_W / 2, 472, 118, 86, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Large refined editorial monogram
  const monogram = getCharacterMonogram(char.name);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '700 112px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = "rgba(245, 247, 252, 0.88)";
  ctx.fillText(monogram, CARD_W / 2, 344);

  // Subtle KAGERA ARCHIVE eyebrow & unassigned art prompt
  ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = `${morph.highlight}A6`;
  ctx.fillText("KAGERA · ARCHIVE EDITION", CARD_W / 2, 232);

  // Delicate divider line beneath monogram
  ctx.fillStyle = `${char.bgColors[2]}70`;
  ctx.fillRect(CARD_W / 2 - 36, 422, 72, 1.5);

  ctx.font = '500 13px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "rgba(188, 196, 214, 0.68)";
  ctx.fillText("ARTWORK UNASSIGNED", CARD_W / 2, 454);

  ctx.font = '400 12px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = "rgba(154, 163, 181, 0.56)";
  ctx.fillText("Assign 2D art in the Art Roster tab", CARD_W / 2, 480);

  ctx.restore();
}

function drawMatteCardstockAndVignette(
  ctx: CanvasRenderingContext2D,
  morph: MorphPalette,
  stars: number
): void {
  // 1. Morph edge color-grading wash (strictly outer perimeter, transparent over center face)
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

  // 2. Soft top micro-vignette (keeps top-corner OG & wishlist tags readable)
  const topScrim = ctx.createLinearGradient(0, 0, 0, 128);
  topScrim.addColorStop(0, hexToRgba(scrimBase, 0.42));
  topScrim.addColorStop(1, hexToRgba(scrimBase, 0));
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, CARD_W, 128);

  // 3. Soft bottom gradient vignette for crisp editorial white & gold typography
  const bottomVignette = ctx.createLinearGradient(0, 440, 0, CARD_H);
  bottomVignette.addColorStop(0, hexToRgba(scrimBase, 0));
  bottomVignette.addColorStop(0.28, hexToRgba(scrimBase, 0.3));
  bottomVignette.addColorStop(0.56, hexToRgba(scrimBase, 0.8));
  bottomVignette.addColorStop(0.8, hexToRgba(scrimBase, 0.94));
  bottomVignette.addColorStop(1, hexToRgba(scrimBase, 0.98));
  ctx.fillStyle = bottomVignette;
  ctx.fillRect(0, 440, CARD_W, CARD_H - 440);

  // 4. Worn / Weathered condition cardstock aging for 1★–2★ cards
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

// LAYER 3: 5 Minimalist, Art-First 2D Collector Frames (never obscuring character art)
function drawMinimalistFrame(
  ctx: CanvasRenderingContext2D,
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
      // Clean Borderless Print: edge-to-edge full-art with ultra-fine hairline rim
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
    // Thin Gold Foil Pinstripe: refined double hairline foil border + micro corner diamonds
    traceRoundedRect(ctx, 5, 5, CARD_W - 10, CARD_H - 10, CARD_RADIUS - 4);
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    traceRoundedRect(ctx, 11, 11, CARD_W - 22, CARD_H - 22, CARD_RADIUS - 9);
    ctx.strokeStyle = `${m.highlight}70`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Delicate corner miter diamonds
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
    // Corner Bracket Collector Slab: precision open-edge L-brackets + side registration ticks
    const inset = 7;
    const arm = 48;
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 2.8;
    ctx.lineCap = "square";

    ctx.beginPath();
    // Top-left
    ctx.moveTo(inset, inset + arm);
    ctx.lineTo(inset, inset);
    ctx.lineTo(inset + arm, inset);
    // Top-right
    ctx.moveTo(CARD_W - inset - arm, inset);
    ctx.lineTo(CARD_W - inset, inset);
    ctx.lineTo(CARD_W - inset, inset + arm);
    // Bottom-left
    ctx.moveTo(inset, CARD_H - inset - arm);
    ctx.lineTo(inset, CARD_H - inset);
    ctx.lineTo(inset + arm, CARD_H - inset);
    // Bottom-right
    ctx.moveTo(CARD_W - inset - arm, CARD_H - inset);
    ctx.lineTo(CARD_W - inset, CARD_H - inset);
    ctx.lineTo(CARD_W - inset, CARD_H - inset - arm);
    ctx.stroke();

    // Subtle secondary inner corner hairline ticks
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

    // Mid-side collector registration marks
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
    // Minimalist Obsidian Border: slim architectural dark rim + fine morph inner pinstripe
    ctx.save();
    ctx.lineWidth = 22;
    ctx.strokeStyle = "rgba(11, 13, 20, 0.92)";
    traceRoundedRect(ctx, 0, 0, CARD_W, CARD_H, CARD_RADIUS);
    ctx.stroke();
    ctx.restore();

    // Outer subtle metallic edge
    traceRoundedRect(ctx, 1, 1, CARD_W - 2, CARD_H - 2, CARD_RADIUS - 1);
    ctx.strokeStyle = `${m.shadow}99`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Crisp morph-tinted inner hairline rule
    traceRoundedRect(ctx, 11, 11, CARD_W - 22, CARD_H - 22, CARD_RADIUS - 9);
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (frameId === "pixel_shrine") {
    // Subtle Shrine Seal: airy hairline frame broken cleanly around a minimalist top torii crest
    const inset = 7;
    ctx.strokeStyle = foilGrad;
    ctx.lineWidth = 2;

    // Open-top perimeter line leaving room for centered shrine crest (x: 252..348)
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

    // Minimalist geometric torii crown emblem at top center
    ctx.strokeStyle = m.highlight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    // Curved top kasagi bar
    ctx.moveTo(264, 7);
    ctx.quadraticCurveTo(300, 11, 336, 7);
    // Lower nuki bar
    ctx.moveTo(272, 14);
    ctx.lineTo(328, 14);
    // Twin subtle pillars
    ctx.moveTo(283, 9);
    ctx.lineTo(283, 20);
    ctx.moveTo(317, 9);
    ctx.lineTo(317, 20);
    ctx.stroke();

    // Center seal dot
    drawDiamond(ctx, 300, 14, 3, m.mid);

    // Subtle secondary vertical margin hairlines on flanks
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
    const sigImg = getBrowserSignatureFrameImage(frameId);
    if (sigImg) {
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 4;
      if (m.id !== "default_silver" && typeof document !== "undefined") {
        const fw = CARD_W + 2;
        const fh = CARD_H + 2;
        const frameBuf = document.createElement("canvas");
        frameBuf.width = fw;
        frameBuf.height = fh;
        const fctx = frameBuf.getContext("2d");
        const tintBuf = document.createElement("canvas");
        tintBuf.width = fw;
        tintBuf.height = fh;
        const tctx = tintBuf.getContext("2d");
        if (fctx && tctx) {
          fctx.drawImage(sigImg, 0, 0, fw, fh);
          tctx.drawImage(sigImg, 0, 0, fw, fh);
          if (m.id === "pure_black") {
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
          } else if (m.id === "pure_white") {
            tctx.globalCompositeOperation = "color";
            tctx.fillStyle = "#FFFFFF";
            tctx.fillRect(0, 0, fw, fh);
            tctx.globalCompositeOperation = "screen";
            tctx.fillStyle = "rgba(255, 255, 255, 0.65)";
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
          ctx.drawImage(frameBuf, -1, -1, fw, fh);
        } else {
          ctx.drawImage(sigImg, -1, -1, fw, fh);
        }
      } else {
        // Bleed +1px past canvas edge so bespoke frame designs fully cover the entire card layout with zero outer border peek
        ctx.drawImage(sigImg, -1, -1, CARD_W + 2, CARD_H + 2);
      }
      ctx.restore();
    }
  }

  // Condition Finish on Rim: only for borderless/procedural frames (never overlay a rectangular line on bespoke frames!)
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

// LAYER 4: Floating Editorial Bottom Flex Bar + Subtle Top-Corner OG & Wishlist Tags
function drawFloatingEditorialUi(
  ctx: CanvasRenderingContext2D,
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

  // --- Limited-Time Commemorative Card Layout (NO stars, NO print number — just edition date) ---
  if (limited?.hideStarsAndPrint) {
    // Subtle crimson-gold outer rim highlight when using default borderless frame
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
    ctx.font = '700 12px "JetBrains Mono", ui-monospace, monospace';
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
    ctx.font = '700 38px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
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
    ctx.font = '700 25px "JetBrains Mono", ui-monospace, monospace';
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
    ctx.font = '600 12.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "rgba(218, 206, 200, 0.72)";
    ctx.fillText("LIMITED TIME EDITION", CARD_W / 2, 796);

    ctx.restore();
    return;
  }

  const isMorphed = m.id !== "default_silver";
  const hasBespokeOverlay = Boolean(getFrameById(card.cosmetics.frame).overlayUrl);
  const hasMorphBezel = isMorphed && !hasBespokeOverlay;
  const edgePad = hasMorphBezel ? 36 : 28;

  // --- Top-Left Subtle OG Badge (only for scarce 3-char OG codes) ---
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

    ctx.font = '700 13px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = "#F7DA82";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("OG", bx + bw / 2, by + bh / 2 + 0.5);
  }

  // --- Top-Right Minimalist Wishlist Counter ---
  const wlLabel = String(wishlistCount);
  ctx.font = '600 13.5px "JetBrains Mono", ui-monospace, monospace';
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

  // --- Floating Bottom Editorial Block (high-contrast typography over soft bottom vignette) ---
  const ruleHalfW = isMorphed ? 74 : 52;
  const ruleGrad = ctx.createLinearGradient(CARD_W / 2 - ruleHalfW, 0, CARD_W / 2 + ruleHalfW, 0);
  ruleGrad.addColorStop(0, "rgba(255,255,255,0)");
  if (isMorphed) {
    ruleGrad.addColorStop(0.28, hexToRgba(m.mid, 0.92));
    ruleGrad.addColorStop(0.5, m.accent);
    ruleGrad.addColorStop(0.72, hexToRgba(m.mid, 0.92));
  } else {
    ruleGrad.addColorStop(0.5, `${m.highlight}C8`);
  }
  ruleGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = ruleGrad;
  ctx.fillRect(CARD_W / 2 - ruleHalfW, 637, ruleHalfW * 2, isMorphed ? 2 : 1.5);
  if (isMorphed) {
    drawDiamond(ctx, CARD_W / 2, 638, 4.6, m.accent);
  }

  // Row 1: Character Name
  const displayName = char.name.toUpperCase();
  const nameFontSize = displayName.length > 14 ? 30 : 35;
  ctx.font = `700 ${nameFontSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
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

  // Series subtitle directly beneath name
  ctx.shadowBlur = 6;
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = isMorphed ? hexToRgba(m.highlight, 0.92) : "rgba(218, 226, 240, 0.86)";
  ctx.fillText(char.series.toUpperCase(), CARD_W / 2, 705, CARD_W - (hasMorphBezel ? 100 : 80));

  // Row 2: High-Contrast [CODE] · #PRINT Bar
  const metaY = hasMorphBezel ? 746 : 749;
  const codeStr = `[${card.code.toUpperCase()}]`;
  const printStr = `#${card.printNumber}`;
  const sepStr = "·";

  ctx.font = '700 28px "JetBrains Mono", ui-monospace, monospace';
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

  // [CODE]
  ctx.font = '700 28px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = og ? "#FFE27A" : "#F2F6FF";
  ctx.fillText(codeStr, curX, metaY + 1);
  curX += codeW + pad;

  // ·
  ctx.fillStyle = "rgba(182, 192, 210, 0.62)";
  ctx.fillText(sepStr, curX, metaY + 1);
  curX += sepW + pad;

  // #PRINT (tiered metallic styling)
  ctx.font = '700 28px "JetBrains Mono", ui-monospace, monospace';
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

  // Subtle pulsing gold 4-point sparkle for #1–#9 low prints
  if (printTier === "gold" && timeSec >= 0) {
    const pulse = 5.4 + Math.sin(timeSec * 4.5) * 1.3;
    ctx.shadowBlur = 0;
    drawFourPointSparkle(ctx, curX + 10, metaY - 8, pulse, "#FFF3B0");
  }

  // Row 3: Dedicated Vector Star Row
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
    drawVectorStar(ctx, scx, starsY, starRadius, starRadius * 0.44, i < card.stars, starFill, starStroke);
  }

  ctx.restore();
}

// LAYER 5: Subtle, Refined Animated Collector Auras (never distracting from the artwork)
function drawRefinedAura(
  ctx: CanvasRenderingContext2D,
  aura: AuraId,
  m: MorphPalette,
  timeSec: number
): void {
  if (aura === "none") return;

  ctx.save();

  if (aura === "holographic_glint") {
    // Subtle diagonal prismatic foil sheen sweeping cleanly across cardstock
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

    // Subtle delicate foil micro-glints near outer edges
    const glints = [
      [74, 154, 0.0],
      [524, 212, 1.3],
      [88, 560, 2.4],
      [512, 520, 3.6],
    ];
    for (const [gx, gy, phase] of glints) {
      const a = Math.max(0, Math.sin(timeSec * 2.4 + phase) - 0.35) * 1.1;
      if (a > 0.05) {
        ctx.globalAlpha = a * 0.75;
        drawFourPointSparkle(ctx, gx, gy, 7.5, "#FFFFFF");
      }
    }
  } else if (aura === "rising_embers") {
    // Gentle floating ambient dust motes along outer margins (never cluttering center face)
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
    // Soft Edge Shimmer: refined traveling specular light pulse gliding along the perimeter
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
    // Airy floating sakura petals drifting gently along outer margins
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

export interface FrameTransitionRenderState {
  fromFrame: FrameId;
  toFrame: FrameId;
  mode: FrameTransitionMode;
  progress: number;
}

export interface RenderPixelCardOptions {
  card: OwnedCard;
  wishlistCount: number;
  isWishlisted: boolean;
  rosterArtUrls?: Readonly<Record<string, string>>;
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>;
  timeSec?: number;
  frameTransition?: FrameTransitionRenderState | null;
}

// Cached static 600x840 card base composites (art + painterly texture pass + vignette + frame + typography)
// so animated auras/glints blit in <1ms instead of re-running chromatic aberration/halation every frame.
const baseCompositeCache = new Map<string, HTMLCanvasElement>();
const MAX_BASE_CACHE = 32;

function drawDynamicSparkleAndRimGlint(
  ctx: CanvasRenderingContext2D,
  card: OwnedCard,
  timeSec: number
): void {
  const char = getCharacterById(card.characterId);
  const isLimited = Boolean(char.limitedEdition?.hideStarsAndPrint);
  const printTier = getPrintTier(card.printNumber);
  ctx.save();

  // 5★ Mint or Limited Edition traveling top-edge foil glint
  if (card.stars === 5 || isLimited) {
    const glintX = ((timeSec * 165) % (CARD_W + 240)) - 120;
    const topGlint = ctx.createLinearGradient(glintX - 60, 0, glintX + 60, 0);
    topGlint.addColorStop(0, "rgba(255, 255, 255, 0)");
    topGlint.addColorStop(0.5, "rgba(255, 250, 224, 0.88)");
    topGlint.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.strokeStyle = topGlint;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(Math.max(24, glintX - 60), 2);
    ctx.lineTo(Math.min(CARD_W - 24, glintX + 60), 2);
    ctx.stroke();
  }

  // Subtle gold sparkle shimmer for #1-#9 low prints (not applicable to limited-edition date cards)
  if (!isLimited && printTier === "gold") {
    const flexY = 792;
    const codeStr = `[${card.code.toUpperCase()}]`;
    const printStr = `#${card.printNumber}`;
    const sepStr = "•";
    ctx.font = '600 18.5px "JetBrains Mono", ui-monospace, monospace';
    const codeW = ctx.measureText(codeStr).width;
    const sepW = ctx.measureText(sepStr).width;
    ctx.font = '700 18.5px "JetBrains Mono", ui-monospace, monospace';
    const printW = ctx.measureText(printStr).width;
    const starRadius = 8.8;
    const starGap = 21.5;
    const starsW = 4 * starGap + starRadius * 2;
    const pad = 12;
    const totalFlexW = codeW + pad + sepW + pad + printW + 16 + pad + sepW + pad + starsW;
    const sparkX = Math.round((CARD_W - totalFlexW) / 2) + codeW + pad + sepW + pad + printW + 8;
    const pulse = 4.4 + Math.sin(timeSec * 4.5) * 1.4;
    drawFourPointSparkle(ctx, sparkX, flexY - 6, pulse, "#FFF3B0");
  }

  ctx.restore();
}

function getOrBuildBaseComposite(
  card: OwnedCard,
  wishlistCount: number,
  isWishlisted: boolean,
  rosterArtUrls?: Readonly<Record<string, string>>,
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const char = getCharacterById(card.characterId);
  const morph = getMorphById(card.cosmetics.morph);
  const artFinish = card.cosmetics.artFinish ?? DEFAULT_ART_FINISH;
  const crop = resolveCharacterArtCrop(card.characterId, rosterArtCrops);
  const effectiveUrl = resolveCharacterArtUrl(
    card.characterId,
    rosterArtUrls,
    card.customPortraitUrl
  );
  const art = effectiveUrl ? getLoadedArtwork(effectiveUrl) : null;
  const artReadyKey = !effectiveUrl ? "none" : art?.status === "loaded" ? "1" : "0";
  const fontReadyKey =
    typeof document !== "undefined" && document.fonts?.status === "loaded" ? "f1" : "f0";

  const cacheKey = [
    card.code,
    card.characterId,
    card.printNumber,
    card.stars,
    card.cosmetics.frame,
    card.cosmetics.morph,
    artFinish,
    crop.panY,
    crop.zoom,
    wishlistCount,
    isWishlisted ? 1 : 0,
    effectiveUrl.length,
    effectiveUrl.slice(-32),
    artReadyKey,
    fontReadyKey,
  ].join("|");

  const cached = baseCompositeCache.get(cacheKey);
  if (cached) return cached;

  const base = document.createElement("canvas");
  base.width = CARD_W;
  base.height = CARD_H;
  const bctx = base.getContext("2d");
  if (!bctx) return null;

  bctx.save();
  traceRoundedRect(bctx, 0, 0, CARD_W, CARD_H, CARD_RADIUS);
  bctx.clip();

  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = "high";

  const hasBespokeOverlay = Boolean(getFrameById(card.cosmetics.frame).overlayUrl);
  const morphAperture = getMorphApertureLayout(morph, hasBespokeOverlay, CARD_W, CARD_H, CARD_RADIUS);

  if (!effectiveUrl) {
    // Unassigned character: sleek minimalist editorial typography & crest card back (zero cartoon faces)
    drawMinimalistUnassignedCardBack(bctx, char, morph);
  } else {
    // Render Layer 1 (scene backdrop) + Layer 2 (real 2D artwork) onto an offscreen art layer
    // so the Painterly Texture Pass (chromatic aberration, halation, matte editorial grade)
    // enhances the illustration cleanly before crisp frames & UI typography are composited.
    const artW = morphAperture.w;
    const artH = morphAperture.h;
    const artLayer = document.createElement("canvas");
    artLayer.width = artW;
    artLayer.height = artH;
    const actx = artLayer.getContext("2d", { willReadFrequently: true });
    if (actx) {
      actx.imageSmoothingEnabled = true;
      actx.imageSmoothingQuality = "high";
      const isLimitedSquare =
        Boolean(char.limitedEdition?.hideStarsAndPrint) &&
        crop.zoom === 1 &&
        crop.panY === 0;

      if (isLimitedSquare) {
        // Exact deep obsidian card base matching the limited illustration's background
        actx.fillStyle = char.bgColors[0];
        actx.fillRect(0, 0, artW, artH);
      } else {
        actx.save();
        if (morphAperture.hasBezel) {
          actx.scale(artW / CARD_W, artH / CARD_H);
        }
        drawCharacterBackground(actx, char);
        actx.restore();
      }

      if (art && art.status === "loaded" && art.img) {
        const srcW = art.img.naturalWidth || art.img.width || artW;
        const srcH = art.img.naturalHeight || art.img.height || artH;
        if (isLimitedSquare && Math.abs(srcW / srcH - 1) < 0.08) {
          // Preserve 100% of the square 2D illustration (eyes, held KAGERA card, ribbons, hand)
          const sqY = morphAperture.hasBezel ? 12 : 22;
          actx.drawImage(art.img, 0, 0, srcW, srcH, 0, sqY, artW, artW);
          const handFade = actx.createLinearGradient(0, artW - 80, 0, artW + 36);
          handFade.addColorStop(0, "rgba(7, 8, 12, 0)");
          handFade.addColorStop(1, char.bgColors[0]);
          actx.fillStyle = handFade;
          actx.fillRect(0, artW - 80, artW, 118);
        } else {
          const fit = computeFullArtFitRect(srcW, srcH, artW, artH, art.isTransparent, crop);
          actx.drawImage(art.img, fit.sx, fit.sy, fit.sw, fit.sh, fit.dx, fit.dy, fit.dw, fit.dh);
        }
      }

      applyPainterlyArtworkPass(artLayer, artFinish);
      if (morphAperture.hasBezel) {
        bctx.fillStyle = morph.outline;
        bctx.fillRect(0, 0, CARD_W, CARD_H);
        bctx.save();
        traceRoundedRect(
          bctx,
          morphAperture.x,
          morphAperture.y,
          morphAperture.w,
          morphAperture.h,
          morphAperture.radius
        );
        bctx.clip();
        bctx.drawImage(artLayer, morphAperture.x, morphAperture.y);
        bctx.restore();
      } else {
        bctx.drawImage(artLayer, 0, 0);
      }
    }
  }

  const effectiveStars = char.limitedEdition?.hideStarsAndPrint ? 5 : card.stars;

  // Subtle morph outer-edge color tint + soft bottom gradient vignette + condition aging
  drawMatteCardstockAndVignette(bctx, morph, effectiveStars);

  // LAYER 3: Minimalist, art-first 2D border frame tinted by Morph (static pass)
  drawMinimalistFrame(bctx, card.cosmetics.frame, morph, effectiveStars, -1);

  // LAYER 4: Floating editorial bottom flex bar + top corner OG / Wishlist tags (static pass)
  drawFloatingEditorialUi(bctx, card, morph, wishlistCount, isWishlisted, -1);

  // Matte Sketchbook / Canvas Paper Grain across the entire card (`soft-light` blend; skipped on raw_original)
  applyMattePaperGrainOverlay(bctx, CARD_W, CARD_H, artFinish, effectiveStars);

  bctx.restore();

  if (baseCompositeCache.size >= MAX_BASE_CACHE) {
    const oldest = baseCompositeCache.keys().next().value;
    if (oldest) baseCompositeCache.delete(oldest);
  }
  baseCompositeCache.set(cacheKey, base);
  return base;
}

export function renderPixelCard(
  ctx: CanvasRenderingContext2D,
  options: RenderPixelCardOptions
): void {
  const {
    card,
    wishlistCount,
    isWishlisted,
    rosterArtUrls,
    rosterArtCrops,
    timeSec = 0,
    frameTransition = null,
  } = options;
  const morph = getMorphById(card.cosmetics.morph);

  const opticalGlow = getCardGlowById(card.cosmetics.aura);

  let targetCtx = ctx;
  let scratchCanvas: HTMLCanvasElement | null = null;
  if (opticalGlow && typeof document !== "undefined") {
    scratchCanvas = document.createElement("canvas");
    scratchCanvas.width = CARD_W;
    scratchCanvas.height = CARD_H;
    const sctx = scratchCanvas.getContext("2d");
    if (sctx) {
      targetCtx = sctx;
    }
  }

  targetCtx.save();
  targetCtx.clearRect(0, 0, CARD_W, CARD_H);
  traceRoundedRect(targetCtx, 0, 0, CARD_W, CARD_H, CARD_RADIUS);
  targetCtx.clip();

  if (frameTransition && frameTransition.progress < 1) {
    const env = computeFrameTransitionEnvelope(frameTransition.progress, frameTransition.mode);
    const fromCard: OwnedCard =
      card.cosmetics.frame === frameTransition.fromFrame
        ? card
        : { ...card, cosmetics: { ...card.cosmetics, frame: frameTransition.fromFrame } };
    const toCard: OwnedCard =
      card.cosmetics.frame === frameTransition.toFrame
        ? card
        : { ...card, cosmetics: { ...card.cosmetics, frame: frameTransition.toFrame } };

    if (env.frameBlend < 0.999) {
      const fromBase = getOrBuildBaseComposite(
        fromCard,
        wishlistCount,
        isWishlisted,
        rosterArtUrls,
        rosterArtCrops
      );
      if (fromBase) {
        targetCtx.globalAlpha = 1;
        targetCtx.drawImage(fromBase, 0, 0);
      }
    }

    if (env.frameBlend > 0.001) {
      const toBase = getOrBuildBaseComposite(
        toCard,
        wishlistCount,
        isWishlisted,
        rosterArtUrls,
        rosterArtCrops
      );
      if (toBase) {
        targetCtx.globalAlpha = env.frameBlend;
        targetCtx.drawImage(toBase, 0, 0);
        targetCtx.globalAlpha = 1;
      }
    }

    drawDynamicSparkleAndRimGlint(targetCtx, toCard, timeSec);
    drawRefinedAura(targetCtx, toCard.cosmetics.aura, morph, timeSec);

    const effectFrameId: FrameId =
      frameTransition.mode === "remove" ? frameTransition.fromFrame : frameTransition.toFrame;
    drawFrameTransitionOverlay(
      targetCtx as unknown as SharedCanvas2DContext,
      effectFrameId,
      frameTransition.mode,
      frameTransition.progress
    );
  } else {
    const base = getOrBuildBaseComposite(
      card,
      wishlistCount,
      isWishlisted,
      rosterArtUrls,
      rosterArtCrops
    );
    if (base) {
      targetCtx.drawImage(base, 0, 0);
    }

    // Lightweight dynamic overlays: 5★ top glint, #1-#9 gold sparkle, and subtle animated aura
    drawDynamicSparkleAndRimGlint(targetCtx, card, timeSec);
    drawRefinedAura(targetCtx, card.cosmetics.aura, morph, timeSec);
  }

  targetCtx.restore();

  if (opticalGlow && scratchCanvas) {
    composeCardWithOpticalGlow(
      ctx as unknown as GlowCanvasContextLike,
      scratchCanvas,
      opticalGlow,
      CARD_W,
      CARD_H,
      CARD_RADIUS
    );
  }
}

/**
 * Renders a crisp 5:7 mini card-framing preview (200x280) with subtle bottom flex-bar guide
 * so users in Art Roster can align faces above `[CODE] • #PRINT • ★★★★★` while panning/zooming.
 */
export function renderCharacterFramingPreview(
  ctx: CanvasRenderingContext2D,
  characterId: string,
  rosterArtUrls?: Readonly<Record<string, string>>,
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>
): void {
  const char = getCharacterById(characterId);
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const effectiveUrl = resolveCharacterArtUrl(characterId, rosterArtUrls);
  const crop = resolveCharacterArtCrop(characterId, rosterArtCrops);

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (!effectiveUrl) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#171922");
    bg.addColorStop(1, "#0D0F16");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const glow = ctx.createRadialGradient(w / 2, h * 0.44, 6, w / 2, h * 0.44, w * 0.65);
    glow.addColorStop(0, `${char.bgColors[2]}28`);
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = `${char.bgColors[2]}44`;
    ctx.lineWidth = 1.5;
    traceRoundedRect(ctx, 18, 22, w - 36, h - 64, 48);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '700 44px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = "#E8ECF5";
    ctx.fillText(getCharacterMonogram(char.name), w / 2, h * 0.44);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, char.bgColors[0]);
    bg.addColorStop(1, char.bgColors[1]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const art = getLoadedArtwork(effectiveUrl);
    if (art.status === "loaded" && art.img) {
      const srcW = art.img.naturalWidth || art.img.width || w;
      const srcH = art.img.naturalHeight || art.img.height || h;
      const fit = computeFullArtFitRect(srcW, srcH, w, h, art.isTransparent, crop);
      ctx.drawImage(art.img, fit.sx, fit.sy, fit.sw, fit.sh, fit.dx, fit.dy, fit.dw, fit.dh);
    }
  }

  // Bottom vignette + subtle flex-bar safe-zone preview so users frame faces cleanly above it
  const bottomGrad = ctx.createLinearGradient(0, h * 0.62, 0, h);
  bottomGrad.addColorStop(0, "rgba(10, 9, 14, 0)");
  bottomGrad.addColorStop(0.65, "rgba(10, 9, 14, 0.78)");
  bottomGrad.addColorStop(1, "rgba(10, 9, 14, 0.96)");
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, h * 0.62, w, h * 0.38);

  // Subtle safe-zone dashed hairline at top of bottom flex area
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(14, h * 0.8);
  ctx.lineTo(w - 14, h * 0.8);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '700 12px "Outfit", system-ui, sans-serif';
  ctx.fillStyle = "#F5F7FB";
  ctx.fillText(char.shortName, w / 2, h * 0.875);

  ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = "#F5D06B";
  ctx.fillText("[K7M] • #1 • ★★★★★", w / 2, h * 0.94);

  ctx.restore();
}

// High-resolution smooth 2D character avatar for Wishlist (minimalist monogram if unassigned)
export function renderCharacterAvatar(
  ctx: CanvasRenderingContext2D,
  characterId: string,
  rosterArtUrls?: Readonly<Record<string, string>>,
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>
): void {
  const char = getCharacterById(characterId);
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const effectiveUrl = resolveCharacterArtUrl(characterId, rosterArtUrls);
  const crop = resolveCharacterArtCrop(characterId, rosterArtCrops);

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (!effectiveUrl) {
    // Minimalist dark archival monogram tile (never draws cartoon shapes)
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#171922");
    bg.addColorStop(1, "#0E1017");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle character-keyed radial accent glow
    const glow = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.62);
    glow.addColorStop(0, `${char.bgColors[2]}28`);
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Inner hairline ring
    ctx.strokeStyle = `${char.bgColors[2]}44`;
    ctx.lineWidth = 1.5;
    traceRoundedRect(ctx, 8, 8, w - 16, h - 16, 12);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '700 34px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = "#E8ECF5";
    ctx.fillText(getCharacterMonogram(char.name), w / 2, h / 2 + 1);
    ctx.restore();
    return;
  }

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, char.bgColors[0]);
  bg.addColorStop(1, char.bgColors[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const art = getLoadedArtwork(effectiveUrl);
  if (art.status === "loaded" && art.img) {
    const srcW = art.img.naturalWidth || art.img.width;
    const srcH = art.img.naturalHeight || art.img.height;
    const fit = computeFullArtFitRect(srcW, srcH, w, h, false, crop);
    ctx.drawImage(art.img, fit.sx, fit.sy, fit.sw, fit.sh, fit.dx, fit.dy, fit.dw, fit.dh);
  }
  ctx.restore();
}

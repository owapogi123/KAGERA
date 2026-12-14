import type { FrameId } from "../data/cosmetics";
import { CARD_H, CARD_W } from "./cardLayout";

export type FrameTransitionMode = "preview" | "apply" | "remove";

export type FrameParticleKind = "sparkle" | "bracket" | "ember" | "petal";

export interface FrameEffectTheme {
  frameId: FrameId;
  primaryHex: string;
  secondaryHex: string;
  glowRgb: readonly [number, number, number];
  shimmerRgb: readonly [number, number, number];
  particleKind: FrameParticleKind;
  /** CSS box-shadow accent color for Web Workshop card stage glow */
  outerGlowColor: string;
}

export interface FrameTransitionEnvelope {
  /** Progress clamped to [0, 1] */
  progress: number;
  /** 0..1 crossfade opacity of target frame over previous frame */
  frameBlend: number;
  /** 0..1 intensity of animated perimeter border glow */
  rimGlowAlpha: number;
  /** 0..1 intensity of celebratory lock-in flash ring (strongest on "apply") */
  flashAlpha: number;
  /** 0..1 expansion ratio of radial burst wave on "apply" */
  burstRadiusRatio: number;
  /** -0.35..1.35 normalized diagonal position of foil shimmer sweep */
  shimmerPosition: number;
  /** 0..1 opacity of diagonal foil shimmer sweep */
  shimmerAlpha: number;
}

export interface FrameTransitionParticle {
  x: number;
  y: number;
  size: number;
  alpha: number;
  rotation: number;
  color: string;
  kind: FrameParticleKind;
}

const FRAME_THEMES: Readonly<Record<FrameId, FrameEffectTheme>> = {
  common_silver: {
    frameId: "common_silver",
    primaryHex: "#E8EFFC",
    secondaryHex: "#9BB0D4",
    glowRgb: [216, 228, 248],
    shimmerRgb: [255, 255, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(216, 228, 248, 0.36)",
  },
  retro_rpg: {
    frameId: "retro_rpg",
    primaryHex: "#FFE694",
    secondaryHex: "#F5B841",
    glowRgb: [248, 206, 98],
    shimmerRgb: [255, 246, 204],
    particleKind: "sparkle",
    outerGlowColor: "rgba(248, 206, 98, 0.45)",
  },
  arcade_cabinet: {
    frameId: "arcade_cabinet",
    primaryHex: "#8BF2FF",
    secondaryHex: "#E2F9FF",
    glowRgb: [110, 231, 247],
    shimmerRgb: [224, 250, 255],
    particleKind: "bracket",
    outerGlowColor: "rgba(110, 231, 247, 0.44)",
  },
  glitch_crt: {
    frameId: "glitch_crt",
    primaryHex: "#D8A4FF",
    secondaryHex: "#FF78B4",
    glowRgb: [198, 132, 252],
    shimmerRgb: [244, 184, 255],
    particleKind: "ember",
    outerGlowColor: "rgba(198, 132, 252, 0.45)",
  },
  pixel_shrine: {
    frameId: "pixel_shrine",
    primaryHex: "#FFB8D2",
    secondaryHex: "#FFE89C",
    glowRgb: [255, 162, 198],
    shimmerRgb: [255, 230, 240],
    particleKind: "petal",
    outerGlowColor: "rgba(255, 162, 198, 0.45)",
  },
  sig_toji: {
    frameId: "sig_toji",
    primaryHex: "#E2E8F0",
    secondaryHex: "#94A3B8",
    glowRgb: [203, 213, 225],
    shimmerRgb: [248, 250, 252],
    particleKind: "bracket",
    outerGlowColor: "rgba(203, 213, 225, 0.48)",
  },
  sig_gojo: {
    frameId: "sig_gojo",
    primaryHex: "#7DD3FC",
    secondaryHex: "#C084FC",
    glowRgb: [125, 211, 252],
    shimmerRgb: [224, 242, 254],
    particleKind: "sparkle",
    outerGlowColor: "rgba(125, 211, 252, 0.5)",
  },
  sig_sukuna: {
    frameId: "sig_sukuna",
    primaryHex: "#F43F5E",
    secondaryHex: "#FDA4AF",
    glowRgb: [225, 29, 72],
    shimmerRgb: [255, 228, 230],
    particleKind: "ember",
    outerGlowColor: "rgba(225, 29, 72, 0.52)",
  },
  sig_yuta: {
    frameId: "sig_yuta",
    primaryHex: "#FDE047",
    secondaryHex: "#E2E8F0",
    glowRgb: [245, 208, 92],
    shimmerRgb: [254, 249, 195],
    particleKind: "sparkle",
    outerGlowColor: "rgba(245, 208, 92, 0.46)",
  },
  sig_killua: {
    frameId: "sig_killua",
    primaryHex: "#38BDF8",
    secondaryHex: "#BAE6FD",
    glowRgb: [56, 189, 248],
    shimmerRgb: [224, 242, 254],
    particleKind: "bracket",
    outerGlowColor: "rgba(56, 189, 248, 0.5)",
  },
  sig_jinwoo: {
    frameId: "sig_jinwoo",
    primaryHex: "#A855F7",
    secondaryHex: "#38BDF8",
    glowRgb: [168, 85, 247],
    shimmerRgb: [233, 213, 255],
    particleKind: "ember",
    outerGlowColor: "rgba(168, 85, 247, 0.52)",
  },
  sig_guts: {
    frameId: "sig_guts",
    primaryHex: "#DC2626",
    secondaryHex: "#9CA3AF",
    glowRgb: [220, 38, 38],
    shimmerRgb: [254, 202, 202],
    particleKind: "ember",
    outerGlowColor: "rgba(220, 38, 38, 0.48)",
  },
  sig_frieren: {
    frameId: "sig_frieren",
    primaryHex: "#FDE68A",
    secondaryHex: "#93C5FD",
    glowRgb: [253, 230, 138],
    shimmerRgb: [254, 249, 195],
    particleKind: "sparkle",
    outerGlowColor: "rgba(253, 230, 138, 0.48)",
  },
  sig_levi: {
    frameId: "sig_levi",
    primaryHex: "#94A3B8",
    secondaryHex: "#34D399",
    glowRgb: [148, 163, 184],
    shimmerRgb: [226, 232, 240],
    particleKind: "bracket",
    outerGlowColor: "rgba(148, 163, 184, 0.45)",
  },
  sig_zerotwo: {
    frameId: "sig_zerotwo",
    primaryHex: "#FB7185",
    secondaryHex: "#FDE047",
    glowRgb: [251, 113, 133],
    shimmerRgb: [255, 228, 230],
    particleKind: "petal",
    outerGlowColor: "rgba(251, 113, 133, 0.5)",
  },
  sig_denji: {
    frameId: "sig_denji",
    primaryHex: "#F97316",
    secondaryHex: "#EF4444",
    glowRgb: [249, 115, 22],
    shimmerRgb: [255, 237, 213],
    particleKind: "ember",
    outerGlowColor: "rgba(249, 115, 22, 0.5)",
  },
  sig_makima: {
    frameId: "sig_makima",
    primaryHex: "#E11D48",
    secondaryHex: "#F5D0FE",
    glowRgb: [244, 63, 94],
    shimmerRgb: [255, 241, 242],
    particleKind: "petal",
    outerGlowColor: "rgba(244, 63, 94, 0.48)",
  },
};

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function getFrameEffectTheme(frameId: FrameId): FrameEffectTheme {
  return FRAME_THEMES[frameId] ?? FRAME_THEMES.common_silver;
}

export function getTransitionDurationMs(mode: FrameTransitionMode): number {
  if (mode === "apply") return 1200;
  if (mode === "remove") return 820;
  return 920;
}

/**
 * Computes smooth crossfade, rim glow, lock-in flash, and diagonal shimmer curves
 * for frame previews, apply celebrations, and unbind dissolves.
 */
export function computeFrameTransitionEnvelope(
  rawProgress: number,
  mode: FrameTransitionMode
): FrameTransitionEnvelope {
  const progress = clamp01(rawProgress);

  if (mode === "apply") {
    // Rapid anticipation (0..0.16), crisp frame lock-in (0.16..0.38), celebratory settle (0.38..1.0)
    const blendT = clamp01((progress - 0.1) / 0.28);
    const frameBlend = easeInOutCubic(blendT);

    // Peak rim glow right as the frame snaps on, then soft golden/themed afterglow
    const glowRise = easeOutCubic(clamp01(progress / 0.28));
    const glowDecay = 1 - easeInOutCubic(clamp01((progress - 0.34) / 0.66));
    const rimGlowAlpha = clamp01(Math.min(1, glowRise * 1.15) * (0.28 + 0.72 * glowDecay) * (1 - progress * 0.25));

    // Radiant lock-in flash ring centered at progress = 0.30
    const flashWindow = clamp01((progress - 0.16) / 0.48);
    const flashAlpha =
      progress >= 0.16 && progress <= 0.64
        ? Math.sin(flashWindow * Math.PI) * (1 - flashWindow * 0.32)
        : 0;

    const burstRadiusRatio = easeOutCubic(clamp01((progress - 0.2) / 0.55));

    // Bright diagonal foil sheen sweeps across immediately after lock-in
    const shimmerT = clamp01((progress - 0.22) / 0.58);
    const shimmerPosition = -0.3 + easeInOutCubic(shimmerT) * 1.65;
    const shimmerAlpha =
      progress >= 0.22 && progress <= 0.8 ? Math.sin(shimmerT * Math.PI) * 0.85 : 0;

    return {
      progress,
      frameBlend,
      rimGlowAlpha,
      flashAlpha,
      burstRadiusRatio,
      shimmerPosition,
      shimmerAlpha,
    };
  }

  if (mode === "remove") {
    const blendT = clamp01((progress - 0.08) / 0.45);
    const frameBlend = easeInOutCubic(blendT);
    const rimGlowAlpha = Math.sin(progress * Math.PI) * 0.55;
    const shimmerT = clamp01((progress - 0.1) / 0.65);
    const shimmerPosition = 1.25 - easeInOutCubic(shimmerT) * 1.55;
    const shimmerAlpha =
      progress >= 0.1 && progress <= 0.75 ? Math.sin(shimmerT * Math.PI) * 0.38 : 0;

    return {
      progress,
      frameBlend,
      rimGlowAlpha,
      flashAlpha: 0,
      burstRadiusRatio: 0,
      shimmerPosition,
      shimmerAlpha,
    };
  }

  // "preview" mode: silky crossfade + refined rim glow pulse + crisp diagonal shimmer
  const blendT = clamp01((progress - 0.05) / 0.38);
  const frameBlend = easeInOutCubic(blendT);

  const rimGlowAlpha = Math.sin(progress * Math.PI) * 0.78;
  const shimmerT = clamp01((progress - 0.14) / 0.64);
  const shimmerPosition = -0.3 + easeInOutCubic(shimmerT) * 1.6;
  const shimmerAlpha =
    progress >= 0.14 && progress <= 0.78 ? Math.sin(shimmerT * Math.PI) * 0.62 : 0;

  return {
    progress,
    frameBlend,
    rimGlowAlpha,
    flashAlpha: 0,
    burstRadiusRatio: 0,
    shimmerPosition,
    shimmerAlpha,
  };
}

function deterministicUnit(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates deterministic perimeter & corner particle trajectories so particles
 * highlight the newly previewed or applied frame without cluttering character artwork.
 */
export function computeFrameTransitionParticles(
  frameId: FrameId,
  mode: FrameTransitionMode,
  rawProgress: number,
  cardW: number = CARD_W,
  cardH: number = CARD_H
): FrameTransitionParticle[] {
  const progress = clamp01(rawProgress);
  const theme = getFrameEffectTheme(frameId);
  const count = mode === "apply" ? 24 : mode === "remove" ? 12 : 16;
  const particles: FrameTransitionParticle[] = [];

  const frameSeedOffset =
    frameId === "retro_rpg"
      ? 11
      : frameId === "arcade_cabinet"
        ? 23
        : frameId === "glitch_crt"
          ? 37
          : frameId === "pixel_shrine"
            ? 53
            : 7;

  const perimeter = (cardW + cardH) * 2;
  const inset = 18;

  for (let i = 0; i < count; i += 1) {
    const seedBase = frameSeedOffset * 100 + i * 17;
    const u1 = deterministicUnit(seedBase + 1);
    const u2 = deterministicUnit(seedBase + 2);
    const u3 = deterministicUnit(seedBase + 3);
    const u4 = deterministicUnit(seedBase + 4);

    // Anchor along the frame perimeter (favoring corners slightly on apply bursts)
    let baseX: number;
    let baseY: number;
    let normalX = 0;
    let normalY = 0;

    if (mode === "apply" && i < 8) {
      // 2 particles bursting from each of the 4 corners
      const cornerIdx = i % 4;
      baseX = cornerIdx % 2 === 0 ? inset + 8 : cardW - inset - 8;
      baseY = cornerIdx < 2 ? inset + 8 : cardH - inset - 8;
      normalX = cornerIdx % 2 === 0 ? 1 : -1;
      normalY = cornerIdx < 2 ? 1 : -1;
    } else {
      const dist = ((i + u1 * 0.65) / count) * perimeter;
      if (dist < cardW) {
        baseX = Math.max(inset, Math.min(cardW - inset, dist));
        baseY = inset;
        normalY = 1;
      } else if (dist < cardW + cardH) {
        baseX = cardW - inset;
        baseY = Math.max(inset, Math.min(cardH - inset, dist - cardW));
        normalX = -1;
      } else if (dist < cardW * 2 + cardH) {
        baseX = Math.max(inset, Math.min(cardW - inset, cardW - (dist - cardW - cardH)));
        baseY = cardH - inset;
        normalY = -1;
      } else {
        baseX = inset;
        baseY = Math.max(inset, Math.min(cardH - inset, cardH - (dist - cardW * 2 - cardH)));
        normalX = 1;
      }
    }

    // Stagger each particle's active lifecycle window within [0, 1]
    const delay = mode === "apply" ? 0.16 + u2 * 0.22 : 0.04 + u2 * 0.34;
    const span = mode === "apply" ? 0.56 : 0.54;
    const localT = (progress - delay) / span;
    if (localT <= 0 || localT >= 1) continue;

    const eased = easeOutCubic(localT);
    const driftMag = mode === "apply" ? 26 + u3 * 36 : 16 + u3 * 22;

    // Gentle inward-to-margin drift + frame-specific motion signature
    let dx = normalX * driftMag * eased * 0.65;
    let dy = normalY * driftMag * eased * 0.65;

    if (theme.particleKind === "petal") {
      dx += Math.sin(localT * Math.PI * 2 + u4 * 6) * 14;
      dy += 22 * eased;
    } else if (theme.particleKind === "ember") {
      dx += Math.sin(localT * Math.PI * 2 + u4 * 6) * 8;
      dy -= 26 * eased;
    } else if (theme.particleKind === "bracket") {
      dx += normalX * 10 * eased;
      dy += normalY * 10 * eased;
    } else {
      dy -= 14 * eased;
    }

    // Keep particles inside card bounds cleanly
    const x = Math.max(10, Math.min(cardW - 10, baseX + dx));
    const y = Math.max(10, Math.min(cardH - 10, baseY + dy));

    const envelope = Math.sin(localT * Math.PI);
    const peakAlpha = mode === "apply" ? 0.96 : mode === "remove" ? 0.62 : 0.84;
    const alpha = clamp01(envelope * peakAlpha);
    if (alpha <= 0.03) continue;

    const baseSize =
      theme.particleKind === "petal"
        ? 5.5 + u4 * 3.5
        : theme.particleKind === "bracket"
          ? 6 + u4 * 3
          : 4.5 + u4 * 4.5;
    const size = baseSize * (0.65 + 0.55 * envelope) * (mode === "apply" ? 1.15 : 1);

    particles.push({
      x,
      y,
      size,
      alpha,
      rotation: u4 * Math.PI * 2 + localT * (theme.particleKind === "petal" ? 2.4 : 1.1),
      color: i % 3 === 0 ? theme.secondaryHex : theme.primaryHex,
      kind: theme.particleKind,
    });
  }

  return particles;
}

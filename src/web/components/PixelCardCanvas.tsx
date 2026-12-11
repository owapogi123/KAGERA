import { useEffect, useRef, useState } from "react";
import { getCharacterById } from "../data/characters";
import type { FrameId } from "../data/cosmetics";
import type { ArtCropConfig } from "../engine/cardLayout";
import {
  type FrameTransitionMode,
  getTransitionDurationMs,
} from "../engine/frameEffects";
import type { OwnedCard } from "../engine/gacha";
import {
  CARD_H,
  CARD_W,
  type FrameTransitionRenderState,
  renderCharacterAvatar,
  renderCharacterFramingPreview,
  renderPixelCard,
} from "../engine/pixelRenderer";
import { subscribeSpriteLoads } from "../engine/spriteCache";

export interface FrameTransitionTrigger {
  id: number;
  fromFrame: FrameId;
  toFrame: FrameId;
  mode: FrameTransitionMode;
}

interface PixelCardCanvasProps {
  card: OwnedCard;
  wishlistCount: number;
  isWishlisted: boolean;
  rosterArtUrls?: Readonly<Record<string, string>>;
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>;
  /** Display preset: "sm" (250x350), "md" (280x392), "lg" (360x504) */
  size?: "sm" | "md" | "lg";
  animate?: boolean;
  frameTransitionTrigger?: FrameTransitionTrigger | null;
  className?: string;
}

const DISPLAY_DIMENSIONS: Record<"sm" | "md" | "lg", { width: number; height: number }> = {
  sm: { width: 250, height: 350 },
  md: { width: 280, height: 392 },
  lg: { width: 360, height: 504 },
};

export function PixelCardCanvas({
  card,
  wishlistCount,
  isWishlisted,
  rosterArtUrls,
  rosterArtCrops,
  size = "md",
  animate = true,
  frameTransitionTrigger = null,
  className = "",
}: PixelCardCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [artVersion, setArtVersion] = useState(0);
  const [transitionPhase, setTransitionPhase] = useState<"idle" | FrameTransitionMode>("idle");
  const lastHandledTriggerIdRef = useRef<number>(0);

  useEffect(() => {
    const unsub = subscribeSpriteLoads(() => {
      setArtVersion((v) => v + 1);
    });
    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) setArtVersion((v) => v + 1);
      });
    }
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const charForAnim = getCharacterById(card.characterId);
    const isLimitedNoStarsPrint = Boolean(charForAnim.limitedEdition?.hideStarsAndPrint);
    const needsAmbientAnimation =
      animate &&
      !prefersReducedMotion &&
      (card.cosmetics.aura !== "none" ||
        (!isLimitedNoStarsPrint && (card.stars === 5 || card.printNumber <= 9)));

    let activeTransition: {
      fromFrame: FrameId;
      toFrame: FrameId;
      mode: FrameTransitionMode;
      startMs: number;
      durationMs: number;
    } | null = null;

    if (
      animate &&
      !prefersReducedMotion &&
      frameTransitionTrigger &&
      frameTransitionTrigger.id !== lastHandledTriggerIdRef.current
    ) {
      lastHandledTriggerIdRef.current = frameTransitionTrigger.id;
      activeTransition = {
        fromFrame: frameTransitionTrigger.fromFrame,
        toFrame: frameTransitionTrigger.toFrame,
        mode: frameTransitionTrigger.mode,
        startMs: performance.now(),
        durationMs: getTransitionDurationMs(frameTransitionTrigger.mode),
      };
      setTransitionPhase(frameTransitionTrigger.mode);
    } else {
      setTransitionPhase("idle");
    }

    let rafId = 0;
    const startTime = performance.now();
    let lastDraw = 0;

    const getTransitionFrame = (now: number): FrameTransitionRenderState | null => {
      if (!activeTransition) return null;
      const elapsed = now - activeTransition.startMs;
      const progress = Math.min(1, Math.max(0, elapsed / activeTransition.durationMs));
      if (progress >= 1) {
        activeTransition = null;
        setTransitionPhase("idle");
        return null;
      }
      return {
        fromFrame: activeTransition.fromFrame,
        toFrame: activeTransition.toFrame,
        mode: activeTransition.mode,
        progress,
      };
    };

    const drawFrame = (now: number) => {
      const transition = getTransitionFrame(now);
      const minStepMs = transition ? 16 : 55;

      if (!transition && !needsAmbientAnimation) {
        renderPixelCard(ctx, {
          card,
          wishlistCount,
          isWishlisted,
          rosterArtUrls,
          rosterArtCrops,
          timeSec: 0,
          frameTransition: null,
        });
        return;
      }

      if (now - lastDraw >= minStepMs) {
        lastDraw = now;
        renderPixelCard(ctx, {
          card,
          wishlistCount,
          isWishlisted,
          rosterArtUrls,
          rosterArtCrops,
          timeSec: (now - startTime) / 1000,
          frameTransition: transition,
        });
      }

      if (activeTransition || needsAmbientAnimation) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    renderPixelCard(ctx, {
      card,
      wishlistCount,
      isWishlisted,
      rosterArtUrls,
      rosterArtCrops,
      timeSec: 0,
      frameTransition: activeTransition
        ? {
            fromFrame: activeTransition.fromFrame,
            toFrame: activeTransition.toFrame,
            mode: activeTransition.mode,
            progress: 0,
          }
        : null,
    });

    if (activeTransition || needsAmbientAnimation) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    card,
    wishlistCount,
    isWishlisted,
    rosterArtUrls,
    rosterArtCrops,
    animate,
    artVersion,
    frameTransitionTrigger,
  ]);

  const char = getCharacterById(card.characterId);
  const { width } = DISPLAY_DIMENSIONS[size];

  return (
    <canvas
      ref={canvasRef}
      width={CARD_W}
      height={CARD_H}
      style={{ width: `${width}px`, aspectRatio: "5 / 7", height: "auto" }}
      className={`block select-none rounded-[14px] shadow-[0_14px_34px_rgba(0,0,0,0.52)] ${className}`}
      data-testid={`pixel-card-${card.code}`}
      data-frame-transition={transitionPhase}
      aria-label={
        char.limitedEdition?.hideStarsAndPrint
          ? `${char.name}, ${char.limitedEdition.editionLabel} limited edition, code ${card.code}`
          : `${char.name}, code ${card.code}, print #${card.printNumber}, ${card.stars} stars`
      }
      role="img"
    />
  );
}

/**
 * Exports a crisp 3x print-grade PNG (1800x2520) from the CORS-safe 600x840 card render.
 */
export function exportPixelCardPng(
  card: OwnedCard,
  wishlistCount: number,
  isWishlisted: boolean,
  rosterArtUrls?: Readonly<Record<string, string>>,
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>
): void {
  const scale = 3;
  const out = document.createElement("canvas");
  out.width = CARD_W * scale;
  out.height = CARD_H * scale;
  const octx = out.getContext("2d");
  if (!octx) return;

  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.scale(scale, scale);
  renderPixelCard(octx, {
    card,
    wishlistCount,
    isWishlisted,
    rosterArtUrls,
    rosterArtCrops,
    timeSec: 0,
  });

  const char = getCharacterById(card.characterId);
  const link = document.createElement("a");
  link.download = char.limitedEdition?.hideStarsAndPrint
    ? `kagera-${card.code}-december-2026-1800x2520.png`
    : `kagera-${card.code}-p${card.printNumber}-1800x2520.png`;
  link.href = out.toDataURL("image/png");
  link.click();
}

export function PixelAvatarCanvas({
  characterId,
  rosterArtUrls,
  rosterArtCrops,
  size = 56,
}: {
  characterId: string;
  rosterArtUrls?: Readonly<Record<string, string>>;
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>;
  size?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [artVersion, setArtVersion] = useState(0);
  const char = getCharacterById(characterId);

  useEffect(() => {
    return subscribeSpriteLoads(() => {
      setArtVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderCharacterAvatar(ctx, characterId, rosterArtUrls, rosterArtCrops);
  }, [characterId, rosterArtUrls, rosterArtCrops, artVersion]);

  return (
    <canvas
      ref={canvasRef}
      width={112}
      height={112}
      style={{ width: `${size}px`, height: `${size}px` }}
      className="block rounded-lg border border-[#252B3B] bg-[#10131C] shrink-0"
      aria-label={`${char.name} portrait`}
      role="img"
    />
  );
}

/**
 * Live 5:7 full-bleed card framing preview for Art Roster cards & crop sliders.
 */
export function RosterFramingPreviewCanvas({
  characterId,
  rosterArtUrls,
  rosterArtCrops,
  width = 100,
}: {
  characterId: string;
  rosterArtUrls?: Readonly<Record<string, string>>;
  rosterArtCrops?: Readonly<Record<string, ArtCropConfig>>;
  width?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [artVersion, setArtVersion] = useState(0);
  const char = getCharacterById(characterId);

  useEffect(() => {
    return subscribeSpriteLoads(() => {
      setArtVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderCharacterFramingPreview(ctx, characterId, rosterArtUrls, rosterArtCrops);
  }, [characterId, rosterArtUrls, rosterArtCrops, artVersion]);

  return (
    <canvas
      ref={canvasRef}
      width={200}
      height={280}
      style={{ width: `${width}px`, aspectRatio: "5 / 7", height: "auto" }}
      className="block shrink-0 rounded-lg border border-[#252B3B] bg-[#0D1017] shadow-sm"
      aria-label={`${char.name} card framing preview`}
      role="img"
    />
  );
}

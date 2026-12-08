import { useEffect, useRef, useState } from "react";
import { getCharacterById } from "../data/characters";
import type { OwnedCard } from "../engine/gacha";
import {
  CARD_H,
  CARD_W,
  renderCharacterAvatar,
  renderPixelCard,
} from "../engine/pixelRenderer";
import { subscribeSpriteLoads } from "../engine/spriteCache";

interface PixelCardCanvasProps {
  card: OwnedCard;
  wishlistCount: number;
  isWishlisted: boolean;
  /** Display preset: "sm" (250x350), "md" (280x392), "lg" (360x504) */
  size?: "sm" | "md" | "lg";
  animate?: boolean;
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
  size = "md",
  animate = true,
  className = "",
}: PixelCardCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [artVersion, setArtVersion] = useState(0);

  useEffect(() => {
    const unsub = subscribeSpriteLoads(() => {
      setArtVersion((v) => v + 1);
    });
    // Also re-render once web fonts (Outfit / JetBrains Mono) finish loading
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

    const needsAnimation =
      animate &&
      !prefersReducedMotion &&
      (card.cosmetics.aura !== "none" || card.stars === 5 || card.printNumber <= 9);

    let rafId = 0;
    const startTime = performance.now();
    let lastDraw = 0;

    const drawFrame = (now: number) => {
      if (!needsAnimation) {
        renderPixelCard(ctx, { card, wishlistCount, isWishlisted, timeSec: 0 });
        return;
      }

      // Smooth low-CPU cadence (~18fps) for subtle foil glints and ambient motes
      if (now - lastDraw >= 55) {
        lastDraw = now;
        renderPixelCard(ctx, {
          card,
          wishlistCount,
          isWishlisted,
          timeSec: (now - startTime) / 1000,
        });
      }
      rafId = window.requestAnimationFrame(drawFrame);
    };

    renderPixelCard(ctx, { card, wishlistCount, isWishlisted, timeSec: 0 });
    if (needsAnimation) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [card, wishlistCount, isWishlisted, animate, artVersion]);

  const char = getCharacterById(card.characterId);
  const { width, height } = DISPLAY_DIMENSIONS[size];

  return (
    <canvas
      ref={canvasRef}
      width={CARD_W}
      height={CARD_H}
      style={{ width: `${width}px`, aspectRatio: "5 / 7", height: "auto" }}
      className={`block select-none rounded-[14px] shadow-[0_14px_34px_rgba(0,0,0,0.52)] ${className}`}
      data-testid={`pixel-card-${card.code}`}
      aria-label={`${char.name}, code ${card.code}, print #${card.printNumber}, ${card.stars} stars`}
      role="img"
    />
  );
}

export function exportPixelCardPng(
  card: OwnedCard,
  wishlistCount: number,
  isWishlisted: boolean
): void {
  const out = document.createElement("canvas");
  out.width = CARD_W;
  out.height = CARD_H;
  const octx = out.getContext("2d");
  if (!octx) return;

  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  renderPixelCard(octx, { card, wishlistCount, isWishlisted, timeSec: 0 });

  const link = document.createElement("a");
  link.download = `kagera-${card.code}-p${card.printNumber}-600x840.png`;
  link.href = out.toDataURL("image/png");
  link.click();
}

export function PixelAvatarCanvas({
  characterId,
  size = 56,
}: {
  characterId: string;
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
    renderCharacterAvatar(ctx, characterId);
  }, [characterId, artVersion]);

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

import { motion, useReducedMotion } from "framer-motion";
import { RotateCcw } from "lucide-react";
import type { MouseEvent } from "react";
import { useState } from "react";
import { SLASH_EASE } from "../motion/variants";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

/**
 * Custom Celestial-Brutalist Specimen Wordmark fusing Reference 2
 * ("Nothing by Default" wide industrial blocks + "Auracle"/"LLUMINATE"
 * 4-point celestial star ligatures + "Yurei" Japanese sub-colophon)
 * with Reference 1's surgical diagonal vermilion battle slash.
 */
interface KageraWordmarkProps {
  syncKey?: number;
}

export function KageraWordmark({ syncKey = 0 }: KageraWordmarkProps) {
  const prefersReduced = useReducedMotion();
  const [cycle, setCycle] = useState(0);
  const animKey = `${syncKey}-${cycle}`;

  const handleReplay = (e: MouseEvent<HTMLButtonElement>) => {
    dispatchSakugaStrike(e.clientX, e.clientY, "crimson");
    setCycle((c) => c + 1);
  };

  return (
    <div className="relative select-none">
      {/* Top Specimen Coordinate Micro-Header (Reference 2 style) */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] font-bold tracking-[0.26em] text-[#53514B] uppercase">
        <span className="inline-flex items-center gap-2 text-[#0B0B0D]">
          <span className="inline-block h-2 w-2 rotate-45 bg-[#D91B24]" />
          ARCHIVE.00 // DISCORD COLLECTOR ENGINE
        </span>
        <span aria-hidden="true" className="hidden text-[#0B0B0D]/25 sm:inline">
          /
        </span>
        <span className="font-jp tracking-[0.2em] text-[#0B0B0D]/75">
          カゲラ&apos;26 — 影羅
        </span>
      </div>

      {/* Monumental KAGERA Display Lockup with Diagonal Crimson Slash & 4-Point Celestial Star */}
      <div className="relative inline-block w-full">
        <h1 className="sr-only">
          KAGERA — Anime Card Collector Discord Bot
        </h1>

        <div key={animKey} className="relative overflow-visible">
          {/* Primary Wide Brutalist Letterforms ("Nothing by Default" / "Yurei" weight) */}
          <div className="relative flex items-baseline">
            <motion.span
              initial={prefersReduced ? false : { opacity: 0, x: -24, skewX: -8 }}
              animate={{ opacity: 1, x: 0, skewX: 0 }}
              transition={{ duration: 0.7, ease: SLASH_EASE }}
              className="font-display block text-[clamp(3.35rem,9.2vw,7.4rem)] leading-[0.86] font-black tracking-[-0.06em] text-[#0B0B0D] uppercase"
            >
              KAG
              <span className="relative inline-block">
                E
                {/* Auracle / LLUMINATE Celestial 4-Point Star Ligature */}
                <motion.svg
                  aria-hidden="true"
                  viewBox="0 0 60 60"
                  initial={prefersReduced ? false : { scale: 0, rotate: -45 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ duration: 0.55, delay: 0.36, ease: SLASH_EASE }}
                  className="pointer-events-none absolute -top-[0.18em] -right-[0.2em] h-[0.42em] w-[0.42em] overflow-visible"
                >
                  <path
                    d="M 30 2 L 36 24 L 58 30 L 36 36 L 30 58 L 24 36 L 2 30 L 24 24 Z"
                    fill="#D91B24"
                    stroke="#0B0B0D"
                    strokeWidth="2.8"
                  />
                  <circle cx="30" cy="30" r="4" fill="#EFECE4" />
                </motion.svg>
              </span>
              RA
            </motion.span>
          </div>

          {/* Razor Vermilion Diagonal Sword-Slash Cutting Across KAGERA (Reference 1!) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 820 120"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-[-2%] top-[18%] z-20 h-[66%] w-[104%] overflow-visible"
          >
            {/* Outer Paper Knockout Gap for True Sliced-Letterform Effect */}
            <motion.path
              d="M -18 96 L 384 54 L 352 72 L 836 16"
              fill="none"
              stroke="#EFECE4"
              strokeWidth="12"
              strokeLinecap="square"
              initial={prefersReduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.62, delay: 0.24, ease: SLASH_EASE }}
            />
            {/* Surgical Vermilion-Crimson Impact Beam */}
            <motion.path
              d="M -18 96 L 384 54 L 352 72 L 836 16"
              fill="none"
              stroke="#D91B24"
              strokeWidth="5.5"
              strokeLinecap="square"
              initial={prefersReduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.62, delay: 0.28, ease: SLASH_EASE }}
            />
            {/* Hand-drawn Sakuga Prismatic Flash Glint at the Z-Bend */}
            <motion.path
              d="M 368 38 L 373 57 L 392 63 L 373 69 L 368 88 L 363 69 L 344 63 L 363 57 Z"
              fill="#00D4FF"
              stroke="#0B0B0D"
              strokeWidth="2.4"
              initial={prefersReduced ? false : { scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.4, delay: 0.56, ease: SLASH_EASE }}
              style={{ transformOrigin: "368px 63px" }}
            />
          </svg>
        </div>

        {/* High-Contrast Editorial Serif Sub-Logotype ("LLUMINATE" / "Auracle" Counterpoint) */}
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.44, ease: SLASH_EASE }}
          className="mt-3 flex items-center justify-between gap-3 border-y-[1.5px] border-[#0B0B0D] py-2.5"
        >
          <p className="font-editorial min-w-0 text-base font-bold tracking-[0.04em] text-[#0B0B0D] italic sm:text-xl xl:text-2xl">
            Full-Art Anime Card Arena &amp; Live Discord Economy
          </p>

          <button
            type="button"
            onClick={handleReplay}
            aria-label="Replay slash animation"
            title="Replay slash animation"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-[#0B0B0D] bg-[#EFECE4] px-2.5 py-1 font-mono text-[10px] font-bold tracking-[0.18em] text-[#0B0B0D] uppercase transition-colors hover:bg-[#0B0B0D] hover:text-[#EFECE4] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>SLASH</span>
          </button>
        </motion.div>
      </div>
    </div>
  );
}

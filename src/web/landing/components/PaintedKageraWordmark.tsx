import { motion, useReducedMotion } from "framer-motion";
import { RotateCcw } from "lucide-react";
import { useState } from "react";

interface PaintStroke {
  id: string;
  d: string;
  width: number;
  delay: number;
  duration: number;
  ease?: readonly [number, number, number, number];
}

interface PaintFlick {
  id: string;
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  r: number;
  color: string;
  delay: number;
}

/**
 * Exact stroke-by-stroke calligraphy sequence mapped onto the 1344x756
 * native coordinates of `/assets/kagera-hero-brush.png`.
 */
const PAINT_STROKES: PaintStroke[] = [
  // 1. Giant K — Towering vertical spine painted top-to-bottom
  {
    id: "k-spine",
    d: "M 424 96 C 394 248, 344 435, 242 718",
    width: 144,
    delay: 0.08,
    duration: 0.42,
    ease: [0.22, 1, 0.36, 1],
  },
  // 2. Giant K — Neon mint-emerald upward diagonal slash (lower-left -> upper-right)
  {
    id: "k-slash-up",
    d: "M 206 516 C 336 424, 484 298, 650 156",
    width: 118,
    delay: 0.38,
    duration: 0.34,
    ease: [0.16, 1, 0.3, 1],
  },
  // 3. Giant K — Lower-right diagonal kick leg
  {
    id: "k-leg-down",
    d: "M 322 408 C 430 482, 540 558, 668 652",
    width: 116,
    delay: 0.62,
    duration: 0.28,
    ease: [0.22, 1, 0.36, 1],
  },
  // 4. Letter A (first A of AGERA)
  {
    id: "a1-body",
    d: "M 516 502 L 620 336 L 612 500",
    width: 72,
    delay: 0.84,
    duration: 0.24,
    ease: [0.2, 0.9, 0.3, 1],
  },
  {
    id: "a1-bar",
    d: "M 534 434 L 638 410",
    width: 56,
    delay: 0.98,
    duration: 0.14,
  },
  // 5. Letter G
  {
    id: "g-curve",
    d: "M 758 344 C 686 318, 642 392, 668 458 C 688 502, 756 472, 762 406 L 702 418",
    width: 72,
    delay: 1.04,
    duration: 0.28,
    ease: [0.22, 1, 0.36, 1],
  },
  {
    id: "g-tail",
    d: "M 738 408 L 720 524",
    width: 52,
    delay: 1.22,
    duration: 0.14,
  },
  // 6. Letter E
  {
    id: "e-frame",
    d: "M 888 316 L 796 344 L 790 470 L 880 446",
    width: 72,
    delay: 1.24,
    duration: 0.24,
  },
  {
    id: "e-mid",
    d: "M 784 398 L 870 376",
    width: 58,
    delay: 1.38,
    duration: 0.14,
  },
  // 7. Letter R
  {
    id: "r-stem-bowl",
    d: "M 884 462 L 914 304 C 970 278, 1024 300, 996 348 C 974 384, 910 392, 894 386",
    width: 72,
    delay: 1.4,
    duration: 0.26,
  },
  {
    id: "r-kick",
    d: "M 902 384 L 1034 466",
    width: 64,
    delay: 1.56,
    duration: 0.16,
  },
  // 8. Final A
  {
    id: "a2-body",
    d: "M 974 450 L 1096 268 L 1076 452",
    width: 76,
    delay: 1.58,
    duration: 0.24,
  },
  {
    id: "a2-bar",
    d: "M 994 374 L 1108 350",
    width: 60,
    delay: 1.72,
    duration: 0.14,
  },
  // 9. Razor crimson top whip across AGERA
  {
    id: "top-crimson-whip",
    d: "M 590 314 Q 842 284, 1096 262",
    width: 44,
    delay: 1.78,
    duration: 0.24,
    ease: [0.12, 0.96, 0.24, 1],
  },
  // 10. Signature emerald-teal slash whipping across RA
  {
    id: "top-mint-whip",
    d: "M 952 316 Q 1096 292, 1244 278",
    width: 52,
    delay: 1.92,
    duration: 0.24,
    ease: [0.12, 0.96, 0.24, 1],
  },
];

/**
 * Wet-paint droplets that flick off the brush tip at the exact moment
 * each dramatic stroke sweeps across the obsidian canvas.
 */
const PAINT_FLICKS: PaintFlick[] = [
  // Off K spine bottom sweep
  { id: "pf1", cx: 280, cy: 640, dx: -56, dy: 44, r: 4.5, color: "#E32652", delay: 0.42 },
  { id: "pf2", cx: 315, cy: 560, dx: -72, dy: 18, r: 3.2, color: "#4F46E5", delay: 0.36 },
  // Off emerald slash upper-right tip
  { id: "pf3", cx: 615, cy: 190, dx: 48, dy: -36, r: 4.5, color: "#28E5A2", delay: 0.66 },
  { id: "pf4", cx: 560, cy: 235, dx: 26, dy: -46, r: 3.5, color: "#C8FF2E", delay: 0.62 },
  { id: "pf5", cx: 245, cy: 492, dx: -58, dy: 28, r: 3.8, color: "#28E5A2", delay: 0.44 },
  // Off K lower-right kick
  { id: "pf6", cx: 645, cy: 622, dx: 52, dy: 34, r: 4, color: "#D92672", delay: 0.85 },
  // Off fiery AGERA strokes
  { id: "pf7", cx: 745, cy: 485, dx: 18, dy: 42, r: 3.5, color: "#F25C24", delay: 1.28 },
  { id: "pf8", cx: 1018, cy: 448, dx: 46, dy: 24, r: 3.6, color: "#F4B82A", delay: 1.66 },
  // Off top crimson & emerald whips
  { id: "pf9", cx: 1082, cy: 266, dx: 64, dy: -16, r: 3.8, color: "#E32652", delay: 1.98 },
  { id: "pf10", cx: 1226, cy: 280, dx: 74, dy: -10, r: 4.6, color: "#28E5A2", delay: 2.12 },
  { id: "pf11", cx: 1185, cy: 335, dx: 68, dy: 28, r: 3.4, color: "#F4B82A", delay: 2.14 },
];

export function PaintedKageraWordmark() {
  const prefersReducedMotion = useReducedMotion();
  const [paintCycle, setPaintCycle] = useState(0);

  const handleReplay = () => {
    setPaintCycle((c) => c + 1);
  };

  if (prefersReducedMotion) {
    return (
      <div className="relative">
        <h1 className="sr-only">
          KAGERA — The Next-Generation Anime Card Collector Discord Bot
        </h1>
        <img
          src="/assets/kagera-hero-brush.png"
          alt="KAGERA painterly neon brush-stroke logotype"
          width={1344}
          height={756}
          fetchPriority="high"
          className="pointer-events-none mx-auto block w-full select-none drop-shadow-[0_16px_44px_rgba(0,0,0,0.5)]"
        />
      </div>
    );
  }

  return (
    <div className="group relative">
      <h1 className="sr-only">
        KAGERA — The Next-Generation Anime Card Collector Discord Bot
      </h1>

      <svg
        key={paintCycle}
        viewBox="0 0 1344 756"
        role="img"
        aria-label="KAGERA painterly neon brush-stroke logotype being painted live"
        className="mx-auto block h-auto w-full select-none overflow-visible drop-shadow-[0_16px_44px_rgba(0,0,0,0.52)]"
      >
        <defs>
          {/* Organic dry-brush bristle roughening on the animated reveal mask edge */}
          <filter
            id={`kagera-bristle-${paintCycle}`}
            x="-8%"
            y="-8%"
            width="116%"
            height="116%"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.045 0.085"
              numOctaves="3"
              seed="7"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="24"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>

          {/* Animated stroke-by-stroke painting mask */}
          <mask
            id={`kagera-paint-mask-${paintCycle}`}
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width="1344"
            height="756"
          >
            <rect x="0" y="0" width="1344" height="756" fill="black" />

            {/* Stroke-by-stroke brush paths with dry-brush bristle edges */}
            <g filter={`url(#kagera-bristle-${paintCycle})`}>
              {PAINT_STROKES.map((stroke) => (
                <motion.path
                  key={stroke.id}
                  d={stroke.d}
                  fill="none"
                  stroke="white"
                  strokeWidth={stroke.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0, opacity: 0.9 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{
                    pathLength: {
                      duration: stroke.duration,
                      delay: stroke.delay,
                      ease: stroke.ease ?? [0.22, 1, 0.36, 1],
                    },
                    opacity: {
                      duration: 0.05,
                      delay: stroke.delay,
                    },
                  }}
                />
              ))}
            </g>

            {/* Final outer splatter & fine paint-mist reveal once main strokes complete */}
            <motion.rect
              x="0"
              y="0"
              width="1344"
              height="756"
              fill="white"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.55, delay: 2.02, ease: "easeOut" }}
            />
          </mask>
        </defs>

        {/* The actual ultra-crisp painted KAGERA artwork revealed live by the strokes */}
        <image
          href="/assets/kagera-hero-brush.png"
          x="0"
          y="0"
          width="1344"
          height="756"
          preserveAspectRatio="xMidYMid meet"
          mask={`url(#kagera-paint-mask-${paintCycle})`}
        />

        {/* Wet-paint micro flicks bursting off the moving brush tips */}
        <g aria-hidden="true">
          {PAINT_FLICKS.map((flick) => (
            <motion.circle
              key={flick.id}
              cx={flick.cx}
              cy={flick.cy}
              r={flick.r}
              fill={flick.color}
              initial={{ opacity: 0, x: 0, y: 0, scale: 0.3 }}
              animate={{
                opacity: [0, 0.95, 0],
                x: [0, flick.dx],
                y: [0, flick.dy],
                scale: [0.4, 1.25, 0.2],
              }}
              transition={{
                duration: 0.52,
                delay: flick.delay,
                ease: [0.16, 1, 0.3, 1],
              }}
            />
          ))}
        </g>
      </svg>

      {/* Subtle Replay Brush Animation trigger (appears delicately after paint completes) */}
      <motion.button
        type="button"
        onClick={handleReplay}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 2.45, duration: 0.45 }}
        aria-label="Replay KAGERA brush-painting animation"
        title="Replay brush-painting animation"
        className="font-poster absolute top-[14%] right-[3%] z-30 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#131416]/75 px-3 py-1.5 text-[10px] font-semibold tracking-[0.2em] text-[#8E95A4] uppercase opacity-75 backdrop-blur-md transition-all hover:border-[#28E5A2]/60 hover:text-white hover:opacity-100 cursor-pointer"
      >
        <RotateCcw className="h-3 w-3" aria-hidden="true" />
        <span className="hidden sm:inline">Replay Paint</span>
      </motion.button>
    </div>
  );
}

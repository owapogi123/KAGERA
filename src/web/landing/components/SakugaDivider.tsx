import { motion, useScroll, useSpring, useTransform } from "framer-motion";
import type { MouseEvent } from "react";
import { useId, useRef } from "react";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

export type SakugaDividerVariant =
  | "crimson-slash"
  | "dimensional-lance"
  | "impact-burst"
  | "smoke-horizon";

interface SakugaDividerProps {
  variant: SakugaDividerVariant;
  topBg: "bone" | "ink";
  bottomBg: "bone" | "ink";
  label?: string;
}

const BG_HEX = {
  bone: "#EFECE4",
  ink: "#0B0B0D",
} as const;

/**
 * Scroll-scrubbed, hand-inked Sakuga VFX Section Dividers.
 * Directly adapts Reference 1 (diagonal vermilion battle slash) and
 * Reference 3 (hand-drawn chromatic energy lance, billowing ink smoke,
 * 4-point sakuga impact stars, and twin radial shockwaves).
 */
export function SakugaDivider({
  variant,
  topBg,
  bottomBg,
  label,
}: SakugaDividerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/:/g, "");

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 150,
    damping: 26,
    mass: 0.65,
  });

  const drawPath = useTransform(smoothProgress, [0.06, 0.72], [0.08, 1]);
  const slashSlideX = useTransform(smoothProgress, [0, 1], [-90, 90]);
  const smokeShiftX = useTransform(smoothProgress, [0, 1], [60, -70]);
  const burstScale = useTransform(smoothProgress, [0.1, 0.55, 0.95], [0.76, 1.08, 0.96]);
  const starSpin = useTransform(smoothProgress, [0, 1], [-45, 75]);

  const topColor = BG_HEX[topBg];
  const bottomColor = BG_HEX[bottomBg];

  const handleInteractiveSpark = (e: MouseEvent<HTMLDivElement>) => {
    dispatchSakugaStrike(
      e.clientX,
      e.clientY,
      variant === "crimson-slash" ? "crimson" : "prism"
    );
  };

  return (
    <div
      ref={ref}
      onClick={handleInteractiveSpark}
      aria-hidden="true"
      className="group relative z-20 -my-1 w-full select-none overflow-hidden cursor-crosshair"
      style={{ backgroundColor: topColor }}
    >
      {/* ==================== VARIANT 1: CRIMSON DIAGONAL SLASH & MANGA SMOKE ==================== */}
      {variant === "crimson-slash" && (
        <div className="relative h-[132px] w-full sm:h-[168px]">
          <svg
            viewBox="0 0 1600 180"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
          >
            <defs>
              <filter id={`ink-rough-${uid}`} x="-4%" y="-20%" width="108%" height="140%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.032 0.09"
                  numOctaves="2"
                  seed="3"
                  result="n"
                />
                <feDisplacementMap in="SourceGraphic" in2="n" scale="3.5" />
              </filter>
              <linearGradient id={`prism-seam-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#00D4FF" />
                <stop offset="28%" stopColor="#7B3FF2" />
                <stop offset="56%" stopColor="#18D688" />
                <stop offset="82%" stopColor="#FFD028" />
                <stop offset="100%" stopColor="#D91B24" />
              </linearGradient>
            </defs>

            {/* Stepped diagonal transition polygon (Bone -> Ink) */}
            <polygon points="0,126 560,72 620,108 1600,44 1600,180 0,180" fill={bottomColor} />

            {/* Razor Vermilion Battle Slash Beam (Reference 1 Z-Cut!) */}
            <motion.g style={{ x: slashSlideX }}>
              <polygon
                points="-140,136 555,66 632,114 1720,34 1720,54 620,128 548,84 -140,152"
                fill="#D91B24"
              />
              {/* Thin ink-black fracture edge */}
              <motion.path
                d="M -80 140 L 555 69 L 626 116 L 1660 39"
                fill="none"
                stroke="#0B0B0D"
                strokeWidth="2.4"
                style={{ pathLength: drawPath }}
              />
            </motion.g>

            {/* Billowing Hand-Inked Manga Smoke Ribbon (Reference 3 Study #1) */}
            <motion.g style={{ x: smokeShiftX }} filter={`url(#ink-rough-${uid})`}>
              <path
                d="M 118 118 C 168 88, 224 106, 266 84 C 314 58, 376 74, 422 52 C 464 32, 514 48, 558 62 C 510 78, 456 88, 398 92 C 330 96, 264 128, 184 126 Z"
                fill="#EFECE4"
                stroke="#0B0B0D"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path
                d="M 880 78 C 942 42, 1018 68, 1084 44 C 1148 20, 1218 46, 1286 30 C 1344 16, 1412 40, 1478 24 C 1424 54, 1344 68, 1260 66 C 1166 64, 1082 96, 982 92 Z"
                fill="#EFECE4"
                stroke="#0B0B0D"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              {/* Chromatic pencil-grain energy core tucked inside the tear */}
              <motion.path
                d="M 210 105 C 315 88, 420 74, 540 72"
                fill="none"
                stroke={`url(#prism-seam-${uid})`}
                strokeWidth="4.5"
                strokeLinecap="round"
                style={{ pathLength: drawPath }}
              />
            </motion.g>

            {/* Floating Hand-Drawn 4-Point Sakuga Stars */}
            {[
              { cx: 486, cy: 48, s: 13, col: "#00D4FF" },
              { cx: 598, cy: 112, s: 17, col: "#FFD028" },
              { cx: 952, cy: 52, s: 12, col: "#7B3FF2" },
              { cx: 1244, cy: 42, s: 15, col: "#18D688" },
              { cx: 1412, cy: 62, s: 10, col: "#D91B24" },
            ].map((st, idx) => (
              <motion.g
                key={idx}
                style={{
                  transformOrigin: `${st.cx}px ${st.cy}px`,
                  rotate: starSpin,
                }}
              >
                <path
                  d={`M ${st.cx} ${st.cy - st.s} L ${st.cx + st.s * 0.28} ${st.cy - st.s * 0.28} L ${st.cx + st.s} ${st.cy} L ${st.cx + st.s * 0.28} ${st.cy + st.s * 0.28} L ${st.cx} ${st.cy + st.s} L ${st.cx - st.s * 0.28} ${st.cy + st.s * 0.28} L ${st.cx - st.s} ${st.cy} L ${st.cx - st.s * 0.28} ${st.cy - st.s * 0.28} Z`}
                  fill={st.col}
                  stroke="#0B0B0D"
                  strokeWidth="1.8"
                />
              </motion.g>
            ))}
          </svg>

          {label && (
            <div className="pointer-events-none absolute right-6 bottom-3 font-mono text-[10px] font-bold tracking-[0.26em] text-[#EFECE4]/70 uppercase sm:right-10">
              {label}
            </div>
          )}
        </div>
      )}

      {/* ==================== VARIANT 2: SAKUGA DIMENSIONAL LANCE RIFT (REF 3 STUDY #2) ==================== */}
      {variant === "dimensional-lance" && (
        <div className="relative h-[146px] w-full sm:h-[180px]">
          {/* Exact split top/bottom backdrop behind the jagged lance */}
          <div className="absolute inset-x-0 top-0 h-1/2" style={{ backgroundColor: topColor }} />
          <div className="absolute inset-x-0 bottom-0 h-1/2" style={{ backgroundColor: bottomColor }} />

          <svg
            viewBox="0 0 1600 180"
            preserveAspectRatio="none"
            className="relative z-10 h-full w-full overflow-visible"
          >
            <defs>
              <linearGradient id={`lance-prism-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#7B3FF2" />
                <stop offset="18%" stopColor="#18D688" />
                <stop offset="44%" stopColor="#00D4FF" />
                <stop offset="68%" stopColor="#FFD028" />
                <stop offset="86%" stopColor="#7B3FF2" />
                <stop offset="100%" stopColor="#18D688" />
              </linearGradient>
              <filter id={`lance-ink-${uid}`} x="-3%" y="-25%" width="106%" height="150%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.04 0.11"
                  numOctaves="2"
                  seed="11"
                />
                <feDisplacementMap in="SourceGraphic" scale="3" />
              </filter>
            </defs>

            {/* Dynamic horizontal architectural tension rail */}
            <line
              x1="0"
              y1="90"
              x2="1600"
              y2="90"
              stroke={topBg === "ink" ? "rgba(239,236,228,0.16)" : "rgba(11,11,13,0.18)"}
              strokeWidth="1.5"
              strokeDasharray="6 8"
            />

            {/* Hand-drawn Jagged Energy Lance Silhouette (Reference 3 Study #2) */}
            <g filter={`url(#lance-ink-${uid})`}>
              {/* Outer black-ink jagged spearhead + organic arcing ribs */}
              <motion.path
                d="M 48 90 L 188 64 L 254 78 L 366 68 C 468 58, 560 80, 688 78 C 788 76, 868 38, 976 48 C 1068 56, 1118 82, 1236 82 L 1548 87 L 1226 98 C 1106 98, 1044 128, 954 114 C 862 100, 774 116, 658 106 C 538 96, 444 122, 344 108 L 246 102 L 184 118 Z"
                fill="#0B0B0D"
                stroke="#EFECE4"
                strokeWidth="2.5"
                strokeLinejoin="round"
                style={{ pathLength: drawPath }}
              />

              {/* Prismatic interior energy core streaks */}
              <motion.path
                d="M 105 90 L 340 88 C 520 86, 740 94, 960 88 C 1150 84, 1340 90, 1510 89"
                fill="none"
                stroke={`url(#lance-prism-${uid})`}
                strokeWidth="11"
                strokeLinecap="round"
                style={{ pathLength: drawPath }}
              />
              <motion.path
                d="M 150 90 L 420 92 C 620 84, 830 96, 1080 90 L 1465 89"
                fill="none"
                stroke="#EFECE4"
                strokeWidth="2.5"
                strokeLinecap="round"
                style={{ pathLength: drawPath }}
              />

              {/* Upper & Lower Hollow Lightning Tendril Loops (Study #2 signature detail!) */}
              <motion.path
                d="M 768 82 C 810 26, 958 14, 1058 64 C 1096 82, 1138 78, 1188 84"
                fill="none"
                stroke="#0B0B0D"
                strokeWidth="7"
                strokeLinecap="round"
                style={{ pathLength: drawPath }}
              />
              <motion.path
                d="M 768 82 C 810 26, 958 14, 1058 64 C 1096 82, 1138 78, 1188 84"
                fill="none"
                stroke="#00D4FF"
                strokeWidth="2.4"
                strokeLinecap="round"
                style={{ pathLength: drawPath }}
              />

              <motion.path
                d="M 412 98 C 470 144, 598 148, 692 104"
                fill="none"
                stroke="#0B0B0D"
                strokeWidth="6"
                strokeLinecap="round"
                style={{ pathLength: drawPath }}
              />
              <motion.path
                d="M 412 98 C 470 144, 598 148, 692 104"
                fill="none"
                stroke="#7B3FF2"
                strokeWidth="2.2"
                strokeLinecap="round"
                style={{ pathLength: drawPath }}
              />
            </g>

            {/* Bold Spearhead Twin Embedded 4-Point Stars (Purple + Emerald from Study #2!) */}
            <path
              d="M 218 62 L 226 82 L 246 90 L 226 98 L 218 118 L 210 98 L 190 90 L 210 82 Z"
              fill="#7B3FF2"
              stroke="#0B0B0D"
              strokeWidth="2.4"
            />
            <path
              d="M 274 72 L 281 88 L 297 95 L 281 102 L 274 118 L 267 102 L 251 95 L 267 88 Z"
              fill="#18D688"
              stroke="#0B0B0D"
              strokeWidth="2.4"
            />

            {/* Orbiting Sakuga Sparks & Ink Flecks */}
            {[
              { cx: 144, cy: 62, s: 10, col: "#FFD028" },
              { cx: 392, cy: 48, s: 12, col: "#00D4FF" },
              { cx: 546, cy: 138, s: 11, col: "#FFD028" },
              { cx: 882, cy: 26, s: 13, col: "#18D688" },
              { cx: 1152, cy: 132, s: 12, col: "#00D4FF" },
              { cx: 1384, cy: 52, s: 14, col: "#D91B24" },
            ].map((st, idx) => (
              <motion.g
                key={idx}
                style={{
                  transformOrigin: `${st.cx}px ${st.cy}px`,
                  rotate: starSpin,
                }}
              >
                <path
                  d={`M ${st.cx} ${st.cy - st.s} L ${st.cx + st.s * 0.28} ${st.cy - st.s * 0.28} L ${st.cx + st.s} ${st.cy} L ${st.cx + st.s * 0.28} ${st.cy + st.s * 0.28} L ${st.cx} ${st.cy + st.s} L ${st.cx - st.s * 0.28} ${st.cy + st.s * 0.28} L ${st.cx - st.s} ${st.cy} L ${st.cx - st.s * 0.28} ${st.cy - st.s * 0.28} Z`}
                  fill={st.col}
                  stroke="#0B0B0D"
                  strokeWidth="1.8"
                />
              </motion.g>
            ))}

            {/* Scattered Hand-Inked Droplets */}
            {[
              [312, 56, 3.5],
              [484, 58, 2.8],
              [628, 128, 3.4],
              [792, 134, 2.8],
              [1044, 34, 3.6],
              [1296, 124, 3.2],
              [1472, 114, 2.6],
            ].map(([cx, cy, r], idx) => (
              <circle key={idx} cx={cx} cy={cy} r={r} fill="#0B0B0D" stroke="#EFECE4" strokeWidth="0.9" />
            ))}
          </svg>

          {label && (
            <div
              className={`pointer-events-none absolute right-6 bottom-2.5 z-20 font-mono text-[10px] font-bold tracking-[0.26em] uppercase sm:right-10 ${
                bottomBg === "bone" ? "text-[#0B0B0D]/70" : "text-[#EFECE4]/70"
              }`}
            >
              {label}
            </div>
          )}
        </div>
      )}

      {/* ==================== VARIANT 3: TWIN IMPACT SHOCKWAVE (REF 3 STUDY #3 & #4) ==================== */}
      {variant === "impact-burst" && (
        <div className="relative h-[140px] w-full sm:h-[172px]">
          <svg
            viewBox="0 0 1600 180"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
          >
            {/* Brutalist Angled Seam */}
            <polygon points="0,84 820,84 875,112 1600,112 1600,180 0,180" fill={bottomColor} />

            {/* Razor Crimson Fracture Line connecting both shockwaves */}
            <motion.path
              d="M 110 84 L 820 84 L 875 112 L 1490 112"
              fill="none"
              stroke="#D91B24"
              strokeWidth="4"
              style={{ pathLength: drawPath }}
            />

            {/* LEFT IMPACT: Spiky Black-Ink Prismatic Star Shockwave (Ref 3 Study #3) */}
            <motion.g
              style={{ transformOrigin: "80px 84px", scale: burstScale }}
            >
              <path
                d="M 28 24 L 68 58 L 116 32 L 96 72 L 240 84 L 96 96 L 122 142 L 72 110 L 34 148 L 48 98 L 10 84 L 48 70 Z"
                fill="#0B0B0D"
                stroke="#EFECE4"
                strokeWidth="2.2"
                strokeLinejoin="miter"
              />
              {/* Prismatic speed-rays */}
              <line x1="88" y1="84" x2="295" y2="84" stroke="#00D4FF" strokeWidth="3.2" />
              <line x1="78" y1="74" x2="178" y2="42" stroke="#18D688" strokeWidth="2.4" />
              <line x1="78" y1="94" x2="174" y2="128" stroke="#FFD028" strokeWidth="2.4" />
              <line x1="62" y1="62" x2="112" y2="20" stroke="#7B3FF2" strokeWidth="2.2" />
              <path
                d="M 74 72 L 79 81 L 88 84 L 79 87 L 74 96 L 69 87 L 60 84 L 69 81 Z"
                fill="#00D4FF"
              />
            </motion.g>

            {/* RIGHT IMPACT: Curling Ink-Smoke Crater Bloom (Ref 3 Study #4) */}
            <motion.g
              style={{ transformOrigin: "1510px 112px", scale: burstScale }}
            >
              <path
                d="M 1570 36 C 1528 38, 1506 62, 1488 76 C 1458 58, 1428 74, 1446 98 C 1408 102, 1396 126, 1442 130 C 1426 154, 1468 164, 1492 142 C 1514 166, 1548 168, 1572 154 Z"
                fill="#19191F"
                stroke="#EFECE4"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path
                d="M 1546 72 C 1516 74, 1494 94, 1486 112 C 1496 132, 1520 144, 1546 142 Z"
                fill="#18D688"
                fillOpacity="0.48"
              />
              <path
                d="M 1404 64 L 1410 74 L 1420 79 L 1410 84 L 1404 94 L 1398 84 L 1388 79 L 1398 74 Z"
                fill="#FFD028"
                stroke="#0B0B0D"
                strokeWidth="1.6"
              />
              <path
                d="M 1368 134 L 1373 142 L 1381 146 L 1373 150 L 1368 158 L 1363 150 L 1355 146 L 1363 142 Z"
                fill="#00D4FF"
                stroke="#0B0B0D"
                strokeWidth="1.6"
              />
            </motion.g>

            {/* Center Diagonal Coordinate Node */}
            <g transform="translate(848, 98)">
              <rect
                x="-10"
                y="-10"
                width="20"
                height="20"
                transform="rotate(45)"
                fill="#D91B24"
                stroke="#EFECE4"
                strokeWidth="2"
              />
            </g>
          </svg>

          {label && (
            <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 font-mono text-[10px] font-bold tracking-[0.28em] text-[#0B0B0D]/70 uppercase">
              {label}
            </div>
          )}
        </div>
      )}

      {/* ==================== VARIANT 4: INK-SMOKE HORIZON TEAR (REF 3 STUDY #1) ==================== */}
      {variant === "smoke-horizon" && (
        <div className="relative h-[136px] w-full sm:h-[164px]">
          <svg
            viewBox="0 0 1600 170"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
          >
            <defs>
              <linearGradient id={`tear-grad-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#00D4FF" />
                <stop offset="40%" stopColor="#7B3FF2" />
                <stop offset="75%" stopColor="#18D688" />
                <stop offset="100%" stopColor="#FFD028" />
              </linearGradient>
            </defs>

            {/* Lower surface fills up to organic hand-inked smoke crest */}
            <path
              d="M 0 104 L 440 88 C 560 82, 650 56, 760 66 C 858 76, 932 34, 1052 46 C 1152 56, 1218 28, 1344 48 C 1438 62, 1516 32, 1600 54 L 1600 170 L 0 170 Z"
              fill={bottomColor}
            />

            {/* Crisp sumi-ink contour hugging the billowing smoke crest */}
            <motion.path
              d="M 0 104 L 440 88 C 560 82, 650 56, 760 66 C 858 76, 932 34, 1052 46 C 1152 56, 1218 28, 1344 48 C 1438 62, 1516 32, 1600 54"
              fill="none"
              stroke={bottomBg === "bone" ? "#0B0B0D" : "#EFECE4"}
              strokeWidth="3"
              style={{ pathLength: drawPath }}
            />

            {/* Speeding Chromatic Energy Tear on Left (Study #1 Left Focal Core!) */}
            <motion.g style={{ x: slashSlideX }}>
              <path
                d="M 52 98 L 228 72 L 512 86 L 238 112 Z"
                fill={`url(#tear-grad-${uid})`}
                stroke="#0B0B0D"
                strokeWidth="2.8"
              />
              <line x1="94" y1="93" x2="462" y2="87" stroke="#EFECE4" strokeWidth="2.8" />
              <line x1="158" y1="84" x2="364" y2="79" stroke="#00D4FF" strokeWidth="2" />
              <line x1="176" y1="101" x2="348" y2="96" stroke="#7B3FF2" strokeWidth="2" />
            </motion.g>

            {/* Hand-Inked Billowing Smoke Interior Curls & Chromatic Wisps (Study #1) */}
            <path
              d="M 548 92 C 594 74, 646 84, 686 68 M 748 86 C 804 68, 868 88, 932 62 M 1068 62 C 1122 80, 1184 54, 1244 70 M 1352 72 C 1412 58, 1468 78, 1528 56"
              fill="none"
              stroke={bottomBg === "bone" ? "#0B0B0D" : "#EFECE4"}
              strokeOpacity="0.45"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M 610 108 C 676 92, 742 110, 816 92 M 994 84 C 1054 96, 1118 76, 1172 90"
              fill="none"
              stroke="#D91B24"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            {[
              [420, 68, 3.2],
              [520, 118, 2.6],
              [708, 44, 3.4],
              [894, 96, 2.8],
              [1018, 34, 3.0],
              [1274, 86, 3.2],
              [1492, 42, 2.6],
            ].map(([cx, cy, r], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r={r}
                fill={bottomBg === "bone" ? "#0B0B0D" : "#EFECE4"}
              />
            ))}
            {[
              { cx: 344, cy: 58, s: 12, col: "#00D4FF" },
              { cx: 612, cy: 48, s: 14, col: "#FFD028" },
              { cx: 1096, cy: 28, s: 13, col: "#18D688" },
              { cx: 1422, cy: 26, s: 11, col: "#7B3FF2" },
            ].map((st, idx) => (
              <motion.g
                key={idx}
                style={{
                  transformOrigin: `${st.cx}px ${st.cy}px`,
                  rotate: starSpin,
                }}
              >
                <path
                  d={`M ${st.cx} ${st.cy - st.s} L ${st.cx + st.s * 0.28} ${st.cy - st.s * 0.28} L ${st.cx + st.s} ${st.cy} L ${st.cx + st.s * 0.28} ${st.cy + st.s * 0.28} L ${st.cx} ${st.cy + st.s} L ${st.cx - st.s * 0.28} ${st.cy + st.s * 0.28} L ${st.cx - st.s} ${st.cy} L ${st.cx - st.s * 0.28} ${st.cy - st.s * 0.28} Z`}
                  fill={st.col}
                  stroke="#0B0B0D"
                  strokeWidth="1.7"
                />
              </motion.g>
            ))}
          </svg>

          {label && (
            <div
              className={`pointer-events-none absolute right-6 bottom-3 font-mono text-[10px] font-bold tracking-[0.26em] uppercase sm:right-10 ${
                bottomBg === "bone" ? "text-[#0B0B0D]/70" : "text-[#EFECE4]/70"
              }`}
            >
              {label}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

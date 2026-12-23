import {
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import { ArrowDownRight, ArrowRight, Crosshair, Play } from "lucide-react";
import type { MouseEvent } from "react";
import { useRef } from "react";
import { CHARACTERS } from "../../data/characters";
import { BOT_COMMANDS } from "../../data/commands";
import { SLASH_EASE } from "../motion/variants";
import { KageraButton } from "./KageraButton";
import { KageraWordmark } from "./KageraWordmark";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

interface HeroActivateProps {
  revealKey?: number;
  onOpenInvite: () => void;
  onReplayIntro?: () => void;
}

const TELEMETRY_SPECS = [
  { value: `${CHARACTERS.length.toLocaleString()}+`, label: "COLLECTIBLE CARDS", tag: "ROSTER" },
  { value: "600×840", label: "FULL-ART CANVAS", tag: "PRINT" },
  { value: String(BOT_COMMANDS.length), label: "LIVE COMMANDS", tag: "DISCORD" },
];

export function HeroActivate({
  revealKey = 0,
  onOpenInvite,
  onReplayIntro,
}: HeroActivateProps) {
  const sectionRef = useRef<HTMLElement>(null);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });

  const slashShiftY = useTransform(scrollYProgress, [0, 1], [0, 140]);
  const slashShiftX = useTransform(scrollYProgress, [0, 1], [0, -70]);
  const bgKanjiX = useTransform(scrollYProgress, [0, 1], [0, 110]);
  const dioramaY = useTransform(scrollYProgress, [0, 1], [0, 80]);

  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const smoothX = useSpring(mouseX, { stiffness: 120, damping: 24 });
  const smoothY = useSpring(mouseY, { stiffness: 120, damping: 24 });
  const tiltY = useTransform(smoothX, [-0.5, 0.5], [-8, 8]);
  const tiltX = useTransform(smoothY, [-0.5, 0.5], [8, -8]);
  const cardLeftX = useTransform(smoothX, [-0.5, 0.5], [-16, 10]);
  const cardRightX = useTransform(smoothX, [-0.5, 0.5], [16, -10]);

  const handleMouseMove = (e: MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleMouseLeave = () => {
    mouseX.set(0);
    mouseY.set(0);
  };

  return (
    <section
      id="top"
      ref={sectionRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      aria-label="KAGERA Discord Bot Hero"
      className="relative flex min-h-[100svh] w-full flex-col justify-between overflow-hidden bg-[#EFECE4] pt-24 pb-10 text-[#0B0B0D]"
    >
      {/* Tactile Bone Paper Print Grain & Subtle Halftone Field */}
      <div
        aria-hidden="true"
        className="paper-grain pointer-events-none absolute inset-0 z-0 opacity-95"
      />
      <div
        aria-hidden="true"
        className="manga-halftone-light pointer-events-none absolute inset-y-0 right-0 z-0 w-1/2 opacity-45"
      />

      {/* Monumental Architectural Ghost Kanji Backdrop (Scroll Parallax) */}
      <motion.div
        aria-hidden="true"
        style={{ x: bgKanjiX }}
        className="font-jp pointer-events-none absolute top-[12%] -left-[4%] z-0 select-none whitespace-nowrap text-[clamp(14rem,32vw,28rem)] leading-none font-black tracking-[-0.04em] text-[#0B0B0D]/[0.04]"
      >
        影羅
      </motion.div>

      {/* REFERENCE 1 SIGNATURE: Monumental Diagonal Vermilion Battle Z-Slash */}
      <motion.div
        aria-hidden="true"
        style={{ x: slashShiftX, y: slashShiftY }}
        className="pointer-events-none absolute inset-0 z-[2] overflow-hidden"
      >
        <svg
          viewBox="0 0 1600 960"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
        >
          {/* Giant Charcoal Sumi-Ink Architectural Wedge Shadow */}
          <motion.polygon
            points="980,-40 1640,-40 1640,980 760,980 1110,490 880,450"
            fill="#0B0B0D"
            fillOpacity="0.065"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.9, delay: 0.12 }}
          />

          {/* Surgical Crimson Z-Battle Slash (Echoing Reference 1's Red Lightning Beam!) */}
          <motion.polygon
            points="1290,-60 1345,-60 950,485 1135,512 680,1040 595,1040 1015,548 845,515"
            fill="#D91B24"
            initial={{ opacity: 0, pathLength: 0 }}
            animate={{ opacity: 0.92, pathLength: 1 }}
            transition={{ duration: 0.85, delay: 0.15, ease: SLASH_EASE }}
          />

          {/* Crisp Black-Ink Kinetic Impact Hairlines */}
          <motion.path
            d="M 1362 -40 L 966 476 L 1152 504 L 698 1020"
            fill="none"
            stroke="#0B0B0D"
            strokeWidth="2.2"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.0, delay: 0.25, ease: SLASH_EASE }}
          />
          <motion.path
            d="M 1272 -40 L 826 526 L 992 554 L 580 1020"
            fill="none"
            stroke="#0B0B0D"
            strokeWidth="1.4"
            strokeDasharray="10 10"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.1, delay: 0.35, ease: SLASH_EASE }}
          />

          {/* Hand-drawn Sakuga 4-Point Spark at the Crimson Z-Vertex */}
          <g transform="translate(950, 485)">
            <path
              d="M 0 -30 L 7 -7 L 30 0 L 7 7 L 0 30 L -7 7 L -30 0 L -7 -7 Z"
              fill="#EFECE4"
              stroke="#0B0B0D"
              strokeWidth="2.5"
            />
            <path
              d="M 0 -14 L 3.5 -3.5 L 14 0 L 3.5 3.5 L 0 14 L -3.5 3.5 L -14 0 L -3.5 -3.5 Z"
              fill="#00D4FF"
            />
          </g>
        </svg>
      </motion.div>

      {/* Editorial Registration Corner Ticks */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative z-10 mx-auto hidden w-full max-w-[1400px] items-center justify-between px-9 pt-2 font-mono text-[9px] font-bold tracking-[0.26em] text-[#53514B] uppercase lg:flex"
      >
        <span>+ 35.6895° N // 139.6917° E</span>
        <span className="flex items-center gap-2">
          <span className="h-[1px] w-16 bg-[#0B0B0D]/25" />
          <span>COLLECTOR EDITION SPECIMEN</span>
          <span className="h-[1px] w-16 bg-[#0B0B0D]/25" />
        </span>
        <span>REV.2026 // KGR-SYSTEM +</span>
      </div>

      {/* MAIN ASYMMETRIC POSTER STAGE */}
      <div className="relative z-10 mx-auto my-auto grid w-full max-w-[1400px] grid-cols-1 items-center gap-12 px-5 py-8 sm:px-9 lg:grid-cols-12 lg:gap-10">
        {/* LEFT COLUMN (7 COLS): Specimen Wordmark, Editorial Thesis & Chamfered Actions */}
        <div className="lg:col-span-7">
          <KageraWordmark syncKey={revealKey} />

          <motion.p
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.52, ease: SLASH_EASE }}
            className="mt-6 max-w-xl text-base leading-relaxed font-medium text-[#2A2926] sm:text-lg"
          >
            Turn any Discord server into a razor-fast anime card colosseum. Summon
            three full-art portraits at once, hunt Natural{" "}
            <strong className="font-bold text-[#0B0B0D]">5★ Mints</strong> &amp;{" "}
            <strong className="font-bold text-[#0B0B0D]">Color Hunt Morphs</strong>,
            track real market values, complete Series Codex sets, and compete in
            Weekend 2× Races &amp; live Card Auctions.
          </motion.p>

          {/* Architectural Verb Strip */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.62, ease: SLASH_EASE }}
            className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 font-display text-xs font-extrabold tracking-[0.24em] text-[#0B0B0D] uppercase sm:text-sm"
          >
            <span>DROP</span>
            <span className="text-[#D91B24]">//</span>
            <span>CLAIM</span>
            <span className="text-[#D91B24]">//</span>
            <span>FORGE</span>
            <span className="text-[#D91B24]">//</span>
            <span>TRADE</span>
          </motion.div>

          {/* Chamfered Slash-Cut Action Buttons */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.72, ease: SLASH_EASE }}
            className="mt-9 flex flex-wrap items-center gap-5"
          >
            <KageraButton
              variant="ink"
              size="lg"
              strikeMode="crimson"
              onClick={onOpenInvite}
            >
              <span>Add to Discord</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </KageraButton>

            <KageraButton
              href="#collection"
              variant="outline-light"
              size="lg"
              strikeMode="prism"
            >
              <Crosshair className="h-4 w-4 text-[#D91B24]" aria-hidden="true" />
              <span>Test Live Drop</span>
            </KageraButton>
          </motion.div>

          {/* Brutalist 3-Cell Telemetry Strip */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.68, delay: 0.84, ease: SLASH_EASE }}
            className="mt-11 grid max-w-xl grid-cols-3 border-y-[1.5px] border-[#0B0B0D] divide-x-[1.5px] divide-[#0B0B0D] bg-[#F6F4EE]/85"
          >
            {TELEMETRY_SPECS.map((spec) => (
              <div key={spec.label} className="px-3.5 py-3.5 sm:px-5">
                <div className="flex items-center justify-between font-mono text-[9px] font-bold tracking-[0.2em] text-[#D91B24]">
                  <span>{spec.tag}</span>
                  <span>+</span>
                </div>
                <div className="mt-1 font-display text-lg font-black tracking-tight text-[#0B0B0D] sm:text-2xl">
                  {spec.value}
                </div>
                <div className="mt-0.5 font-mono text-[9px] font-semibold tracking-[0.16em] text-[#53514B] uppercase">
                  {spec.label}
                </div>
              </div>
            ))}
          </motion.div>
        </div>

        {/* RIGHT COLUMN (5 COLS): Architectural Sumi-Ink Collector Diorama */}
        <motion.div
          style={{ y: dioramaY, perspective: 1200 }}
          className="relative flex items-center justify-center lg:col-span-5"
        >
          <motion.div
            style={{ rotateX: tiltX, rotateY: tiltY, transformStyle: "preserve-3d" }}
            initial={{ opacity: 0, scale: 0.92, y: 30 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.35, ease: SLASH_EASE }}
            className="relative w-full max-w-[430px]"
          >
            {/* Peeking Left Collector Card (Toji) */}
            <motion.div
              aria-hidden="true"
              style={{ x: cardLeftX }}
              className="pointer-events-none absolute top-[14%] -left-[12%] z-0 hidden w-[155px] -rotate-[11deg] border-[2px] border-[#0B0B0D] bg-[#0B0B0D] p-1 shadow-[6px_6px_0_#0B0B0D] sm:block"
            >
              <div className="aspect-[5/7] overflow-hidden">
                <img
                  src="/portraits/toji.jpg"
                  alt=""
                  className="h-full w-full object-cover object-top grayscale-[20%] contrast-[1.08]"
                />
              </div>
              <div className="mt-1 flex items-center justify-between px-1 font-mono text-[8px] font-bold text-[#EFECE4]">
                <span>TJ01X</span>
                <span className="text-[#D91B24]">#01</span>
              </div>
            </motion.div>

            {/* Peeking Right Collector Card (Gojo) */}
            <motion.div
              aria-hidden="true"
              style={{ x: cardRightX }}
              className="pointer-events-none absolute right-[-11%] bottom-[10%] z-0 hidden w-[155px] rotate-[10deg] border-[2px] border-[#0B0B0D] bg-[#0B0B0D] p-1 shadow-[6px_6px_0_#D91B24] sm:block"
            >
              <div className="aspect-[5/7] overflow-hidden">
                <img
                  src="/portraits/gojo.png"
                  alt=""
                  className="h-full w-full object-cover object-top contrast-[1.05]"
                />
              </div>
              <div className="mt-1 flex items-center justify-between px-1 font-mono text-[8px] font-bold text-[#EFECE4]">
                <span>GJ01X</span>
                <span className="text-[#00D4FF]">5★</span>
              </div>
            </motion.div>

            {/* Offset Solid Crimson Architectural Shadow Monolith */}
            <div
              aria-hidden="true"
              className="chamfer-lg pointer-events-none absolute inset-0 translate-x-[12px] translate-y-[12px] bg-[#0B0B0D]"
            />
            <div
              aria-hidden="true"
              className="chamfer-lg pointer-events-none absolute inset-0 translate-x-[6px] translate-y-[6px] bg-[#D91B24]"
            />

            {/* Primary Centerpiece Slab: Official KAGERA Model */}
            <div
              onClick={(e) => dispatchSakugaStrike(e.clientX, e.clientY, "crimson")}
              className="chamfer-lg group relative z-10 overflow-hidden border-[2.5px] border-[#0B0B0D] bg-[#0B0B0D] p-2.5 cursor-crosshair"
            >
              {/* Top Specimen Header Bar inside the Slab */}
              <div className="mb-2 flex items-center justify-between border-b border-[#EFECE4]/15 pb-1.5 font-mono text-[9px] font-bold tracking-[0.22em] text-[#EFECE4]/80 uppercase">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 bg-[#D91B24]" />
                  UNIT // KGR-00
                </span>
                <span className="font-jp text-[#D91B24]">召喚待機中</span>
              </div>

              <div className="relative aspect-[4/4.3] overflow-hidden bg-[#070709]">
                <img
                  src="/brand/kagera-model.jpg"
                  alt="Official KAGERA character holding the crimson diamond card"
                  fetchPriority="high"
                  className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                />

                {/* Diagonal Editorial Hairline Cut across Corner */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 120 120"
                  className="pointer-events-none absolute top-0 right-0 h-20 w-20"
                >
                  <polygon points="120,0 120,44 76,0" fill="#D91B24" />
                  <path
                    d="M 104 10 L 106 16 L 112 18 L 106 20 L 104 26 L 102 20 L 96 18 L 102 16 Z"
                    fill="#EFECE4"
                  />
                </svg>

                {/* Crisp Architectural Bottom Stamp */}
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/80 to-transparent px-4 pt-12 pb-3.5">
                  <div>
                    <div className="font-mono text-[9px] font-bold tracking-[0.26em] text-[#D91B24] uppercase">
                      LIMITED EDITION // DEC 2026
                    </div>
                    <div className="mt-0.5 font-display text-lg font-black tracking-[0.14em] text-[#EFECE4] uppercase">
                      KAGERA
                    </div>
                  </div>
                  <span className="border border-[#EFECE4]/35 bg-[#0B0B0D]/90 px-2 py-0.5 font-mono text-[10px] font-bold text-[#EFECE4]">
                    kgr · #1
                  </span>
                </div>
              </div>
            </div>

            {/* Hand-Drawn Floating 4-Point Sakuga Star Stamp (Top-Left Corner) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 56 56"
              className="animate-sakuga-star pointer-events-none absolute -top-5 -left-5 z-20 h-12 w-12"
            >
              <path
                d="M 28 2 L 34 22 L 54 28 L 34 34 L 28 54 L 22 34 L 2 28 L 22 22 Z"
                fill="#00D4FF"
                stroke="#0B0B0D"
                strokeWidth="3"
              />
            </svg>
          </motion.div>
        </motion.div>
      </div>

      {/* Bottom Scroll Trigger Strip */}
      <div className="relative z-10 mx-auto flex w-full max-w-[1400px] items-center justify-between px-5 pt-4 sm:px-9">
        <a
          href="#identity"
          className="group inline-flex items-center gap-3 font-mono text-[10px] font-bold tracking-[0.26em] text-[#0B0B0D] uppercase transition-colors hover:text-[#D91B24]"
        >
          <span className="inline-flex h-8 w-8 items-center justify-center border-[1.5px] border-[#0B0B0D] bg-[#EFECE4] transition-colors group-hover:bg-[#D91B24] group-hover:text-[#EFECE4]">
            <ArrowDownRight className="h-4 w-4" aria-hidden="true" />
          </span>
          <span>SCROLL TO BREAK THE SEAL</span>
        </a>

        <div className="flex items-center gap-4">
          <span className="hidden font-mono text-[10px] font-bold tracking-[0.24em] text-[#53514B] uppercase md:inline">
            CLICK ANY BUTTON OR RIFT FOR SAKUGA IMPACT
          </span>
          {onReplayIntro && (
            <button
              type="button"
              onClick={(e) => {
                dispatchSakugaStrike(e.clientX, e.clientY, "crimson");
                onReplayIntro();
              }}
              className="chamfer-sm inline-flex items-center gap-1.5 border-[1.5px] border-[#0B0B0D] bg-[#EFECE4] px-3 py-1.5 font-mono text-[10px] font-bold tracking-[0.2em] text-[#0B0B0D] uppercase transition-colors hover:bg-[#0B0B0D] hover:text-[#EFECE4] cursor-pointer"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>REPLAY INTRO</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

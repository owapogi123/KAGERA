import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FastForward } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SLASH_EASE } from "../motion/variants";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

interface KageraIntroSequenceProps {
  open: boolean;
  onComplete: () => void;
}

type IntroBeat = 0 | 1 | 2 | 3 | 4 | 5;

const COLLAGE_STRIPS = [
  { name: "TOJI", img: "/portraits/toji.jpg", code: "TJ01X", fromTop: true },
  { name: "GOJO", img: "/portraits/gojo.png", code: "GJ01X", fromTop: false },
  { name: "SUKUNA", img: "/portraits/sukuna.png", code: "SK01Z", fromTop: true },
  { name: "JINWOO", img: "/portraits/jinwoo.webp", code: "SJ01A", fromTop: false },
  { name: "MAKIMA", img: "/portraits/makima.png", code: "MK01D", fromTop: true },
];

const TAPE_ITEMS = [
  "KAGERA // 影羅",
  "DISCORD COLLECTOR ENGINE",
  "5★ NATURAL MINT",
  "2.5S PRIORITY",
  "DROP · CLAIM · FORGE · TRADE",
  "ARCHIVE.26",
];

/**
 * Full-screen kinetic Grunge-Brutalism x Sakuga opening sequence (~3.3s).
 * Beat 0 (0.00s): Tactical Sumi-Ink ignition + counter blade (000 -> 100)
 * Beat 1 (0.58s): 5-strip vertical portrait slam + monumental DROP / CLAIM punch
 * Beat 2 (1.32s): Warm Bone Paper inversion + 3-row stacked echo FORGE / TRADE + Sakuga lance
 * Beat 3 (1.96s): Abyssal Obsidian KAGERA Model monolith lockup
 * Beat 4 (2.52s): Razor diagonal vermilion sword cut + Sakuga star ignition across screen
 * Beat 5 (2.74s): Dual diagonal curtain halves physically shear apart to reveal live Hero
 */
export function KageraIntroSequence({
  open,
  onComplete,
}: KageraIntroSequenceProps) {
  const prefersReduced = useReducedMotion();
  const [beat, setBeat] = useState<IntroBeat>(0);
  const [counter, setCounter] = useState(0);
  const [collageWord, setCollageWord] = useState<"DROP" | "CLAIM">("DROP");

  const triggerSplitExit = useCallback(() => {
    setBeat((prev) => {
      if (prev >= 5) return prev;
      return 5;
    });
    if (typeof window !== "undefined") {
      dispatchSakugaStrike(
        window.innerWidth * 0.5,
        window.innerHeight * 0.5,
        "crimson"
      );
    }
  }, []);

  // Preload the 5 strip portraits + model so Beat 1 hits instantaneously with zero pop-in
  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const urls = ["/brand/kagera-model.jpg", ...COLLAGE_STRIPS.map((s) => s.img)];
    urls.forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  }, [open]);

  // Lock page scroll strictly while the opening curtain covers the viewport
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Escape key instant skip
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        triggerSplitExit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, triggerSplitExit]);

  // Master cinema-precision beat sequencer
  useEffect(() => {
    if (!open) return;

    if (prefersReduced) {
      const quickTimer = window.setTimeout(() => onComplete(), 180);
      return () => window.clearTimeout(quickTimer);
    }

    setBeat(0);
    setCounter(0);
    setCollageWord("DROP");

    // Fast smooth 0 -> 100 counter during Beat 0
    const startMs = performance.now();
    let countRaf = 0;
    const updateCounter = (now: number) => {
      const pct = Math.min(100, Math.round(((now - startMs) / 520) * 100));
      setCounter(pct);
      if (pct < 100) {
        countRaf = requestAnimationFrame(updateCounter);
      }
    };
    countRaf = requestAnimationFrame(updateCounter);

    const timers: number[] = [];
    timers.push(window.setTimeout(() => setBeat(1), 580));
    timers.push(window.setTimeout(() => setCollageWord("CLAIM"), 960));
    timers.push(window.setTimeout(() => setBeat(2), 1320));
    timers.push(window.setTimeout(() => setBeat(3), 1960));
    timers.push(window.setTimeout(() => setBeat(4), 2480));
    timers.push(
      window.setTimeout(() => {
        triggerSplitExit();
      }, 2720)
    );

    return () => {
      cancelAnimationFrame(countRaf);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [open, prefersReduced, onComplete, triggerSplitExit]);

  // Unmount cleanly once diagonal curtain split finishes
  useEffect(() => {
    if (!open || beat !== 5) return;
    const doneTimer = window.setTimeout(() => {
      onComplete();
    }, 640);
    return () => window.clearTimeout(doneTimer);
  }, [open, beat, onComplete]);

  if (!open) return null;

  return (
    <div
      role="presentation"
      aria-label="KAGERA opening sequence"
      className={`fixed inset-0 z-[100] overflow-hidden select-none ${
        beat === 5 ? "pointer-events-none" : "pointer-events-auto"
      }`}
    >
      {/* ========================================================================
          BEATS 0–4: FULL-VIEWPORT KINETIC GRUNGE-BRUTALISM STAGE
          (Hidden the instant Beat 5 shears the two diagonal curtain halves open)
         ======================================================================== */}
      {beat < 5 && (
        <div
          className={`relative h-full w-full overflow-hidden transition-colors duration-100 ${
            beat === 2 ? "bg-[#EFECE4] text-[#0B0B0D]" : "bg-[#0B0B0D] text-[#EFECE4]"
          }`}
        >
          {/* Archival Ink / Bone Film Grain */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-30 ${
              beat === 2 ? "paper-grain opacity-90" : "ink-grain opacity-95"
            }`}
          />

          {/* Corner Architectural Registration Marks (Always Present) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-5 z-40 flex flex-col justify-between font-mono text-[10px] font-bold tracking-[0.26em] uppercase"
          >
            <div className="flex items-center justify-between">
              <span className={beat === 2 ? "text-[#0B0B0D]" : "text-[#EFECE4]/70"}>
                + KGR.26 // ARCHIVE BOOT
              </span>
              <span className="font-jp text-[#D91B24]">影羅 · 召喚開始</span>
            </div>
            <div className="flex items-center justify-between">
              <span className={beat === 2 ? "text-[#0B0B0D]/70" : "text-[#EFECE4]/50"}>
                SEQ // 0{Math.min(beat + 1, 4)} — 04
              </span>
              <span className="hidden sm:inline" />
            </div>
          </div>

          <AnimatePresence mode="sync">
            {/* ==================== BEAT 0: TACTICAL IGNITION COUNTER ==================== */}
            {beat === 0 && (
              <motion.div
                key="intro-beat-0"
                initial={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                className="absolute inset-0 flex flex-col items-center justify-center px-6"
              >
                <div className="w-full max-w-xl">
                  <div className="mb-3 flex items-baseline justify-between font-mono text-xs font-bold tracking-[0.24em] text-[#EFECE4]/70 uppercase">
                    <span>SUMMONING COLLECTOR ENGINE</span>
                    <span className="font-display text-3xl font-black text-[#D91B24] sm:text-5xl">
                      {String(counter).padStart(3, "0")}
                    </span>
                  </div>

                  {/* Razor Vermilion Loading Blade */}
                  <div className="relative h-[4px] w-full bg-[#EFECE4]/15">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.54, ease: SLASH_EASE }}
                      className="h-full origin-left bg-[#D91B24]"
                    />
                    {/* Leading 4-Point Sakuga Spark */}
                    <motion.svg
                      viewBox="0 0 36 36"
                      initial={{ left: "0%" }}
                      animate={{ left: "100%" }}
                      transition={{ duration: 0.54, ease: SLASH_EASE }}
                      className="absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 overflow-visible"
                    >
                      <path
                        d="M 18 0 L 22 14 L 36 18 L 22 22 L 18 36 L 14 22 L 0 18 L 14 14 Z"
                        fill="#00D4FF"
                        stroke="#0B0B0D"
                        strokeWidth="2"
                      />
                    </motion.svg>
                  </div>

                  <div className="mt-3 flex items-center justify-between font-mono text-[10px] tracking-[0.26em] text-[#9A968C] uppercase">
                    <span>TOKYO // 35.6895° N</span>
                    <span>DISCORD BOT READY</span>
                  </div>
                </div>
              </motion.div>
            )}

            {/* ==================== BEAT 1: 5-STRIP PORTRAIT COLLAGE + CRIMSON SLAM ==================== */}
            {beat === 1 && (
              <motion.div
                key="intro-beat-1"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.12 }}
                className="absolute inset-0 flex flex-col justify-between bg-[#0B0B0D]"
              >
                {/* Top High-Speed Brutalist Tape Strip */}
                <div className="z-20 overflow-hidden border-b-[2px] border-[#0B0B0D] bg-[#EFECE4] py-2 text-[#0B0B0D]">
                  <motion.div
                    initial={{ x: "0%" }}
                    animate={{ x: "-22%" }}
                    transition={{ duration: 0.9, ease: "linear" }}
                    className="flex w-max items-center gap-8 whitespace-nowrap font-display text-[11px] font-black tracking-[0.26em] uppercase"
                  >
                    {[...TAPE_ITEMS, ...TAPE_ITEMS].map((t, i) => (
                      <span key={i} className="inline-flex items-center gap-8">
                        <span>{t}</span>
                        <span className="h-2 w-2 rotate-45 bg-[#D91B24]" />
                      </span>
                    ))}
                  </motion.div>
                </div>

                {/* 5 Vertical Sliced High-Contrast Anime Portrait Columns */}
                <div className="relative grid flex-1 grid-cols-5 gap-2 bg-[#0B0B0D] px-2 py-2 sm:gap-3 sm:px-4">
                  {COLLAGE_STRIPS.map((strip, idx) => (
                    <motion.div
                      key={strip.code}
                      initial={{
                        y: strip.fromTop ? "-105%" : "105%",
                        opacity: 0.2,
                      }}
                      animate={{ y: "0%", opacity: 1 }}
                      transition={{
                        duration: 0.34,
                        delay: idx * 0.045,
                        ease: SLASH_EASE,
                      }}
                      className="relative overflow-hidden border border-[#EFECE4]/25 bg-[#131317]"
                    >
                      <img
                        src={strip.img}
                        alt=""
                        className="h-full w-full object-cover object-top grayscale contrast-[1.35] brightness-[0.72]"
                      />
                      {/* Subtle Vermilion Halftone Wash on Alternating Strips */}
                      {idx % 2 === 1 && (
                        <div className="absolute inset-0 bg-[#D91B24]/25 mix-blend-multiply" />
                      )}
                      <div className="absolute right-2 bottom-2 bg-[#0B0B0D]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#EFECE4]">
                        {strip.code}
                      </div>
                    </motion.div>
                  ))}

                  {/* Monumental Center Vermilion Slam Word (DROP -> CLAIM) */}
                  <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                    <motion.div
                      key={collageWord}
                      initial={{ scale: 1.48, opacity: 0, skewX: -10 }}
                      animate={{ scale: 1, opacity: 1, skewX: 0 }}
                      transition={{ duration: 0.22, ease: SLASH_EASE }}
                      className="relative"
                    >
                      <span
                        aria-hidden="true"
                        className="font-display block translate-x-[7px] translate-y-[7px] text-[clamp(4.2rem,17vw,14rem)] leading-none font-black tracking-[-0.06em] text-[#0B0B0D] uppercase"
                      >
                        {collageWord}
                      </span>
                      <span className="font-display absolute inset-0 block text-[clamp(4.2rem,17vw,14rem)] leading-none font-black tracking-[-0.06em] text-[#D91B24] uppercase [text-shadow:0_0_0_#0B0B0D]">
                        {collageWord}
                      </span>
                      {/* Crisp White Editorial Counter-Tag */}
                      <span className="chamfer-sm absolute -top-5 -right-3 border-[2px] border-[#0B0B0D] bg-[#EFECE4] px-3 py-1 font-mono text-[10px] font-black tracking-[0.22em] text-[#0B0B0D] uppercase">
                        {collageWord === "DROP" ? "3 FULL-ART CARDS" : "2.5S PRIORITY"}
                      </span>
                    </motion.div>
                  </div>
                </div>

                {/* Bottom Counter-Scrolling Brutalist Tape Strip */}
                <div className="z-20 overflow-hidden border-t-[2px] border-[#0B0B0D] bg-[#D91B24] py-2 text-[#EFECE4]">
                  <motion.div
                    initial={{ x: "-20%" }}
                    animate={{ x: "0%" }}
                    transition={{ duration: 0.9, ease: "linear" }}
                    className="flex w-max items-center gap-8 whitespace-nowrap font-display text-[11px] font-black tracking-[0.26em] uppercase"
                  >
                    {[...TAPE_ITEMS, ...TAPE_ITEMS].map((t, i) => (
                      <span key={i} className="inline-flex items-center gap-8">
                        <span>{t}</span>
                        <span className="h-2 w-2 rotate-45 bg-[#0B0B0D]" />
                      </span>
                    ))}
                  </motion.div>
                </div>
              </motion.div>
            )}

            {/* ==================== BEAT 2: BONE PAPER INVERSION + STACKED ECHO SLAM ==================== */}
            {beat === 2 && (
              <motion.div
                key="intro-beat-2"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.1 }}
                className="absolute inset-0 flex flex-col items-center justify-center bg-[#EFECE4] px-6 text-[#0B0B0D]"
              >
                {/* Halftone Background Texture */}
                <div className="manga-halftone-light pointer-events-none absolute inset-0 opacity-50" />

                {/* 3-Row Stacked Brutalist Echo Typography (Reference Video 00:15!) */}
                <div className="relative z-10 flex flex-col items-center leading-[0.84]">
                  <motion.div
                    initial={{ x: -90, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ duration: 0.28, ease: SLASH_EASE }}
                    className="font-display text-[clamp(3.6rem,13vw,10.5rem)] font-black tracking-[-0.05em] text-[#0B0B0D]/16 uppercase"
                  >
                    FORGE
                  </motion.div>

                  <motion.div
                    initial={{ scale: 1.24, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.26, delay: 0.06, ease: SLASH_EASE }}
                    className="relative font-display text-[clamp(3.6rem,13vw,10.5rem)] font-black tracking-[-0.05em] text-[#D91B24] uppercase"
                  >
                    FORGE
                    {/* Hand-drawn Sakuga Chromatic Energy Lance tearing right across FORGE */}
                    <svg
                      viewBox="0 0 900 90"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-x-[-10%] top-[28%] h-[44%] w-[120%] overflow-visible"
                    >
                      <motion.path
                        d="M 10 46 L 190 36 L 440 50 L 720 34 L 890 45"
                        fill="none"
                        stroke="#0B0B0D"
                        strokeWidth="12"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.36, delay: 0.12, ease: SLASH_EASE }}
                      />
                      <motion.path
                        d="M 24 46 L 200 38 L 440 49 L 716 36 L 876 45"
                        fill="none"
                        stroke="#00D4FF"
                        strokeWidth="4.5"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.36, delay: 0.16, ease: SLASH_EASE }}
                      />
                    </svg>
                  </motion.div>

                  <motion.div
                    initial={{ x: 90, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ duration: 0.28, delay: 0.1, ease: SLASH_EASE }}
                    className="font-display text-[clamp(3.6rem,13vw,10.5rem)] font-black tracking-[-0.05em] text-[#0B0B0D] uppercase"
                  >
                    TRADE
                  </motion.div>

                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: 0.18 }}
                    className="mt-5 flex items-center gap-4 border-y-[2px] border-[#0B0B0D] px-5 py-1.5 font-mono text-xs font-black tracking-[0.26em] text-[#0B0B0D] uppercase"
                  >
                    <span className="text-[#D91B24]">600×840 FULL-ART</span>
                    <span>//</span>
                    <span className="font-jp">決闘・鍛造・取引</span>
                  </motion.div>
                </div>

                {/* Floating Hand-Drawn 4-Point Sakuga Stars */}
                <svg
                  viewBox="0 0 60 60"
                  className="pointer-events-none absolute top-[18%] left-[12%] h-12 w-12"
                >
                  <path
                    d="M 30 2 L 36 24 L 58 30 L 36 36 L 30 58 L 24 36 L 2 30 L 24 24 Z"
                    fill="#7B3FF2"
                    stroke="#0B0B0D"
                    strokeWidth="2.8"
                  />
                </svg>
                <svg
                  viewBox="0 0 60 60"
                  className="pointer-events-none absolute right-[13%] bottom-[20%] h-14 w-14"
                >
                  <path
                    d="M 30 2 L 36 24 L 58 30 L 36 36 L 30 58 L 24 36 L 2 30 L 24 24 Z"
                    fill="#FFD028"
                    stroke="#0B0B0D"
                    strokeWidth="2.8"
                  />
                </svg>
              </motion.div>
            )}

            {/* ==================== BEATS 3 & 4: KAGERA MONOLITH LOCKUP + RAZOR SWORD CUT ==================== */}
            {(beat === 3 || beat === 4) && (
              <motion.div
                key="intro-beat-3"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.12 }}
                className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0B0D] px-6"
              >
                {/* Background Giant Ghost Katakana */}
                <div
                  aria-hidden="true"
                  className="font-jp pointer-events-none absolute text-[clamp(14rem,34vw,30rem)] font-black tracking-tight text-[#EFECE4]/[0.035]"
                >
                  影羅
                </div>

                {/* Center Chamfered KAGERA Emblem + Brutalist Wordmark Lockup */}
                <motion.div
                  initial={{ scale: 0.86, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.32, ease: SLASH_EASE }}
                  className="relative z-10 flex flex-col items-center text-center"
                >
                  <div className="relative mb-6">
                    <span
                      aria-hidden="true"
                      className="chamfer-md absolute inset-0 translate-x-[7px] translate-y-[7px] bg-[#D91B24]"
                    />
                    <div className="chamfer-md relative h-32 w-32 overflow-hidden border-[2.5px] border-[#EFECE4] bg-[#070709] sm:h-40 sm:w-40">
                      <img
                        src="/brand/kagera-model.jpg"
                        alt="KAGERA"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  </div>

                  <div className="font-display text-5xl font-black tracking-[-0.04em] text-[#EFECE4] uppercase sm:text-7xl">
                    KAGERA
                  </div>
                  <div className="mt-2 font-editorial text-xl font-bold tracking-[0.08em] text-[#D91B24] italic sm:text-2xl">
                    Enter the Collector Arena
                  </div>
                </motion.div>

                {/* BEAT 4: RAZOR DIAGONAL VERMILION SWORD SLASH ACROSS ENTIRE SCREEN */}
                {beat === 4 && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 1600 900"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 z-30 h-full w-full"
                  >
                    <motion.line
                      x1="0"
                      y1="900"
                      x2="1600"
                      y2="0"
                      stroke="#EFECE4"
                      strokeWidth="18"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.22, ease: SLASH_EASE }}
                    />
                    <motion.line
                      x1="0"
                      y1="900"
                      x2="1600"
                      y2="0"
                      stroke="#D91B24"
                      strokeWidth="8"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.22, delay: 0.02, ease: SLASH_EASE }}
                    />
                    {/* Center Sakuga Star Flash Right on the Blade Seam */}
                    <motion.path
                      d="M 800 390 L 814 436 L 860 450 L 814 464 L 800 510 L 786 464 L 740 450 L 786 436 Z"
                      fill="#00D4FF"
                      stroke="#0B0B0D"
                      strokeWidth="3"
                      initial={{ scale: 0, rotate: -45 }}
                      animate={{ scale: 1.3, rotate: 15 }}
                      transition={{ duration: 0.2, ease: SLASH_EASE }}
                      style={{ transformOrigin: "800px 450px" }}
                    />
                  </svg>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Instant Chamfered SKIP Trigger (Always Accessible) */}
          <button
            type="button"
            onClick={triggerSplitExit}
            className="chamfer-sm fixed right-5 bottom-5 z-50 inline-flex min-h-[40px] items-center gap-2 border-[1.5px] border-[#EFECE4]/40 bg-[#0B0B0D]/90 px-4 py-2 font-mono text-[10px] font-bold tracking-[0.22em] text-[#EFECE4] uppercase transition-colors hover:border-[#D91B24] hover:bg-[#D91B24] cursor-pointer"
          >
            <span>SKIP INTRO</span>
            <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ========================================================================
          BEAT 5: DIAGONAL CURTAIN SPLIT REVEAL — SHEARS OPEN TO LIVE HERO
         ======================================================================== */}
      {beat === 5 && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {/* Upper-Left Diagonal Curtain Half */}
          <motion.div
            initial={{ x: "0%", y: "0%" }}
            animate={{ x: "-105%", y: "-105%" }}
            transition={{ duration: 0.62, ease: SLASH_EASE }}
            style={{
              clipPath: "polygon(0 0, 102% 0, 0 102%)",
            }}
            className="absolute inset-0 bg-[#0B0B0D]"
          >
            <div className="ink-grain absolute inset-0" />
            <svg
              viewBox="0 0 1600 900"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
            >
              <line x1="0" y1="900" x2="1600" y2="0" stroke="#D91B24" strokeWidth="10" />
            </svg>
          </motion.div>

          {/* Lower-Right Diagonal Curtain Half */}
          <motion.div
            initial={{ x: "0%", y: "0%" }}
            animate={{ x: "105%", y: "105%" }}
            transition={{ duration: 0.62, ease: SLASH_EASE }}
            style={{
              clipPath: "polygon(100% -2%, 100% 100%, -2% 100%)",
            }}
            className="absolute inset-0 bg-[#0B0B0D]"
          >
            <div className="ink-grain absolute inset-0" />
            <svg
              viewBox="0 0 1600 900"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
            >
              <line x1="0" y1="900" x2="1600" y2="0" stroke="#EFECE4" strokeWidth="6" />
            </svg>
          </motion.div>
        </div>
      )}
    </div>
  );
}

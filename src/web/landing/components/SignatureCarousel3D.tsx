import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Pause, Play, Star, Video, X } from "lucide-react";
import type { MouseEvent } from "react";
import { useCallback, useEffect, useState } from "react";
import {
  SLASH_EASE,
  SPRING_WEIGHTED,
  VIEWPORT_REVEAL,
  slashRevealVariant,
} from "../motion/variants";
import { KageraButton } from "./KageraButton";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

interface CarouselEntry {
  id: string;
  name: string;
  series: string;
  code: string;
  print: string;
  tagline: string;
  portrait: string;
  accent: string;
  jp: string;
}

const ROSTER_3D: CarouselEntry[] = [
  {
    id: "gojo",
    name: "SATORU GOJO",
    series: "JUJUTSU KAISEN",
    code: "GJ01X",
    print: "#01",
    tagline: "Celestial Orbital Prism · Limitless",
    portrait: "/portraits/gojo.png",
    accent: "#00D4FF",
    jp: "五条 悟",
  },
  {
    id: "toji",
    name: "TOJI FUSHIGURO",
    series: "JUJUTSU KAISEN",
    code: "TJ01X",
    print: "#01",
    tagline: "Heavenly Restriction · Inverted Spear",
    portrait: "/portraits/toji.jpg",
    accent: "#D91B24",
    jp: "伏黒 甚爾",
  },
  {
    id: "yuta",
    name: "YUTA OKKOTSU",
    series: "JUJUTSU KAISEN",
    code: "YT01Q",
    print: "#01",
    tagline: "Living Sumi-e Ink · Queen of Curses",
    portrait: "/portraits/yuta.jpg",
    accent: "#EFECE4",
    jp: "乙骨 憂太",
  },
  {
    id: "sukuna",
    name: "RYOMEN SUKUNA",
    series: "JUJUTSU KAISEN",
    code: "SK01Z",
    print: "#01",
    tagline: "Malevolent Shrine · Cursed Torii",
    portrait: "/portraits/sukuna.png",
    accent: "#D91B24",
    jp: "両面 宿儺",
  },
  {
    id: "jinwoo",
    name: "SUNG JINWOO",
    series: "SOLO LEVELING",
    code: "SJ01A",
    print: "#01",
    tagline: "Shadow Monarch · System Breach",
    portrait: "/portraits/jinwoo.webp",
    accent: "#7B3FF2",
    jp: "水篠 旬",
  },
  {
    id: "makima",
    name: "MAKIMA",
    series: "CHAINSAW MAN",
    code: "MK01D",
    print: "#01",
    tagline: "Control Devil · Saintly Dominion",
    portrait: "/portraits/makima.png",
    accent: "#D91B24",
    jp: "マキマ",
  },
  {
    id: "denji",
    name: "DENJI",
    series: "CHAINSAW MAN",
    code: "DJ01C",
    print: "#01",
    tagline: "Chainsaw Devil · Ripcord Engine",
    portrait: "/portraits/denji.png",
    accent: "#FF5E1A",
    jp: "デンジ",
  },
  {
    id: "frieren",
    name: "FRIEREN",
    series: "FRIEREN",
    code: "FR01E",
    print: "#01",
    tagline: "Cathedral Arch · Journey to Aureole",
    portrait: "/portraits/frieren.png",
    accent: "#FFD028",
    jp: "フリーレン",
  },
  {
    id: "zerotwo",
    name: "ZERO TWO",
    series: "DARLING IN THE FRANXX",
    code: "ZT02S",
    print: "#02",
    tagline: "Code:002 · Strelizia Apus Wings",
    portrait: "/portraits/zerotwo.png",
    accent: "#D91B24",
    jp: "ゼロツー",
  },
];

function wrapDelta(index: number, active: number, total: number): number {
  let diff = index - active;
  const half = Math.floor(total / 2);
  if (diff > half) diff -= total;
  if (diff < -half) diff += total;
  return diff;
}

export function SignatureCarousel3D() {
  const [activeIndex, setActiveIndex] = useState(1); // Start dead-center on Toji
  const [autoPlay, setAutoPlay] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [glare, setGlare] = useState({ x: 50, active: false });
  const [promoOpen, setPromoOpen] = useState(false);

  const total = ROSTER_3D.length;
  const activeCard = ROSTER_3D[activeIndex];

  const stepBy = useCallback(
    (dir: number, clickPos?: { x: number; y: number }) => {
      if (clickPos) {
        dispatchSakugaStrike(clickPos.x, clickPos.y, "crimson");
      }
      setActiveIndex((prev) => (prev + dir + total) % total);
    },
    [total]
  );

  // Smooth auto-orbit (pauses politely on hover or when promo lightbox is open)
  useEffect(() => {
    if (!autoPlay || hovered || promoOpen) return;
    const id = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % total);
    }, 3400);
    return () => window.clearInterval(id);
  }, [autoPlay, hovered, promoOpen, total]);

  // Escape closes promo cinema lightbox
  useEffect(() => {
    if (!promoOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPromoOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [promoOpen]);

  const handleFrontMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setGlare({ x: ((e.clientX - rect.left) / rect.width) * 100, active: true });
  };

  return (
    <section
      id="gallery3d"
      aria-labelledby="gallery3d-heading"
      className="relative overflow-hidden bg-[#0B0B0D] py-24 text-[#EFECE4] sm:py-28"
    >
      <div aria-hidden="true" className="ink-grain pointer-events-none absolute inset-0" />

      {/* Subtle 3D Architectural Perspective Floor Grid */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1600 420"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[320px] w-full opacity-45"
      >
        <line x1="0" y1="80" x2="1600" y2="80" stroke="#EFECE4" strokeOpacity="0.14" strokeWidth="1.2" />
        <line x1="360" y1="80" x2="1240" y2="80" stroke="#D91B24" strokeWidth="2.5" />
        {[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((i) => (
          <line
            key={i}
            x1={800 + i * 95}
            y1="80"
            x2={800 + i * 380}
            y2="420"
            stroke="#EFECE4"
            strokeOpacity="0.09"
            strokeWidth="1"
          />
        ))}
      </svg>

      <div className="relative z-10 mx-auto max-w-[1400px] px-5 sm:px-9">
        {/* Brutalist Section Header + Watch 1080p60 Promo Button */}
        <motion.div
          variants={slashRevealVariant}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_REVEAL}
          className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"
        >
          <div>
            <div className="mb-3 flex items-center gap-3 font-mono text-[11px] font-bold tracking-[0.28em] text-[#D91B24] uppercase">
              <span className="h-[2px] w-8 bg-[#D91B24]" aria-hidden="true" />
              <span>3D ARCHIVE STAGE // ORBITAL SHOWCASE</span>
            </div>
            <h2
              id="gallery3d-heading"
              className="font-display text-4xl leading-[0.98] font-black tracking-[-0.03em] text-[#EFECE4] uppercase sm:text-6xl"
            >
              3D COLLECTOR{" "}
              <span className="font-editorial text-[1.12em] font-bold text-[#D91B24] normal-case italic">
                Carousel.
              </span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <KageraButton
              variant="crimson"
              size="sm"
              strikeMode="prism"
              onClick={() => setPromoOpen(true)}
            >
              <Video className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Watch 1080p Promo</span>
            </KageraButton>

            <button
              type="button"
              onClick={() => setAutoPlay((v) => !v)}
              aria-pressed={autoPlay}
              className="chamfer-sm inline-flex min-h-[40px] items-center gap-2 border-[1.5px] border-[#EFECE4]/30 bg-[#131317] px-3.5 py-2 font-mono text-[10px] font-bold tracking-[0.2em] text-[#EFECE4] uppercase transition-colors hover:border-[#EFECE4] cursor-pointer"
            >
              {autoPlay ? (
                <>
                  <Pause className="h-3 w-3 text-[#D91B24]" aria-hidden="true" />
                  <span>AUTO-ORBIT ON</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 text-[#00D4FF]" aria-hidden="true" />
                  <span>AUTO-ORBIT OFF</span>
                </>
              )}
            </button>
          </div>
        </motion.div>

        {/* TRUE GPU 3D PERSPECTIVE CAROUSEL STAGE */}
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => {
            setHovered(false);
            setGlare((g) => ({ ...g, active: false }));
          }}
          className="relative mt-10 flex h-[470px] w-full items-center justify-center sm:h-[540px]"
          style={{ perspective: "1450px" }}
        >
          {/* Left / Right Chamfered Brutalist Carousel Controls */}
          <button
            type="button"
            aria-label="Previous 3D card"
            onClick={(e) => stepBy(-1, { x: e.clientX, y: e.clientY })}
            className="chamfer-sm absolute top-1/2 left-0 z-40 inline-flex h-12 w-12 -translate-y-1/2 items-center justify-center border-[1.5px] border-[#EFECE4]/40 bg-[#0B0B0D]/90 text-[#EFECE4] shadow-[4px_4px_0_#D91B24] transition-colors hover:border-[#D91B24] hover:bg-[#D91B24] sm:left-3 cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label="Next 3D card"
            onClick={(e) => stepBy(1, { x: e.clientX, y: e.clientY })}
            className="chamfer-sm absolute top-1/2 right-0 z-40 inline-flex h-12 w-12 -translate-y-1/2 items-center justify-center border-[1.5px] border-[#EFECE4]/40 bg-[#0B0B0D]/90 text-[#EFECE4] shadow-[4px_4px_0_#D91B24] transition-colors hover:border-[#D91B24] hover:bg-[#D91B24] sm:right-3 cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>

          {/* 3D Orbital Cards */}
          <div
            className="relative flex h-full w-full items-center justify-center"
            style={{ transformStyle: "preserve-3d" }}
          >
            {ROSTER_3D.map((card, idx) => {
              const d = wrapDelta(idx, activeIndex, total);
              const absD = Math.abs(d);
              const isFront = d === 0;
              const isVisible = absD <= 3;

              const translateX = d * 225;
              const translateZ = -absD * 165;
              const rotateY = -d * 27;
              const scale = isFront ? 1.05 : Math.max(0.66, 0.9 - absD * 0.08);
              const opacity = !isVisible ? 0 : isFront ? 1 : Math.max(0.28, 0.85 - absD * 0.22);

              return (
                <motion.div
                  key={card.id}
                  animate={{
                    x: translateX,
                    z: translateZ,
                    rotateY,
                    scale,
                    opacity,
                  }}
                  transition={SPRING_WEIGHTED}
                  onMouseMove={isFront ? handleFrontMouseMove : undefined}
                  onClick={(e) => {
                    if (!isFront) {
                      dispatchSakugaStrike(e.clientX, e.clientY, "prism");
                      setActiveIndex(idx);
                    } else {
                      dispatchSakugaStrike(e.clientX, e.clientY, "crimson");
                    }
                  }}
                  role="button"
                  tabIndex={isVisible ? 0 : -1}
                  aria-label={`Focus ${card.name} (${card.series})`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveIndex(idx);
                    }
                  }}
                  style={{
                    zIndex: 30 - absD * 5,
                    transformStyle: "preserve-3d",
                    pointerEvents: isVisible ? "auto" : "none",
                  }}
                  className="absolute w-[250px] cursor-pointer select-none sm:w-[295px]"
                >
                  {/* Solid Offset Architectural Shadow Plate on Front Hero Card */}
                  <div
                    aria-hidden="true"
                    style={{
                      backgroundColor: isFront ? "#D91B24" : "#1D1D24",
                      opacity: isFront ? 1 : 0.45,
                    }}
                    className="chamfer-md pointer-events-none absolute inset-0 translate-x-[9px] translate-y-[9px] transition-opacity duration-300"
                  />

                  <div
                    style={{
                      borderColor: isFront ? "#EFECE4" : "rgba(239,236,228,0.22)",
                    }}
                    className="chamfer-md relative overflow-hidden border-[2px] bg-[#0B0B0D]"
                  >
                    {/* Top Accent Hairline */}
                    <div
                      aria-hidden="true"
                      style={{ backgroundColor: card.accent }}
                      className="h-[4px] w-full"
                    />

                    <div className="relative aspect-[5/7] w-full overflow-hidden bg-[#070709]">
                      <img
                        src={card.portrait}
                        alt={`${card.name} — ${card.series}`}
                        loading="lazy"
                        className="h-full w-full object-cover object-top transition-transform duration-700"
                        style={{
                          filter: isFront ? "contrast(1.04)" : "brightness(0.7) saturate(0.75)",
                        }}
                      />

                      {/* Live Cursor Specular Sheen on Front Card */}
                      {isFront && (
                        <div
                          aria-hidden="true"
                          style={{
                            opacity: glare.active ? 0.5 : 0,
                            background: `linear-gradient(120deg, transparent 20%, rgba(255,255,255,0.48) ${glare.x}%, transparent 80%)`,
                          }}
                          className="pointer-events-none absolute inset-0 z-10 mix-blend-overlay transition-opacity duration-200"
                        />
                      )}

                      {/* Crisp Inner Registration Frame */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-2.5 z-10 border border-[#EFECE4]/35"
                      />

                      {/* Top Serial Badges */}
                      <div className="absolute inset-x-3.5 top-3.5 z-20 flex items-center justify-between">
                        <span className="border border-[#EFECE4]/40 bg-[#0B0B0D]/90 px-2 py-0.5 font-mono text-[10px] font-bold text-[#EFECE4]">
                          {card.code}
                        </span>
                        <span className="font-jp border border-[#EFECE4]/30 bg-[#0B0B0D]/90 px-2 py-0.5 text-[10px] font-bold text-[#EFECE4]">
                          {card.jp}
                        </span>
                      </div>

                      {/* Editorial Nameplate */}
                      <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/86 to-transparent px-4 pt-16 pb-4">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[9px] font-bold tracking-[0.2em] text-[#B8B4A9] uppercase">
                            {card.series}
                          </span>
                          <div className="flex items-center gap-0.5">
                            {[0, 1, 2, 3, 4].map((s) => (
                              <Star
                                key={s}
                                className="h-2.5 w-2.5 fill-[#FFD028] text-[#FFD028]"
                                aria-hidden="true"
                              />
                            ))}
                          </div>
                        </div>
                        <h3 className="mt-1 font-display text-lg font-black tracking-tight text-[#EFECE4] uppercase">
                          {card.name}
                        </h3>
                        <div className="mt-2 flex items-center justify-between border-t border-[#EFECE4]/15 pt-2 font-mono text-[10px]">
                          <span className="text-[#9A968C]">{card.print} · MINT</span>
                          <span className="font-bold text-[#D91B24]">
                            {isFront ? "ACTIVE FOCUS" : "TAP TO ROTATE"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Bottom Active Spec Readout & Architectural Index Ticks */}
        <div className="mt-6 flex flex-col items-center justify-between gap-4 border-t border-[#EFECE4]/15 pt-6 sm:flex-row">
          <div className="text-center sm:text-left">
            <div className="font-mono text-[10px] font-bold tracking-[0.26em] text-[#D91B24] uppercase">
              {String(activeIndex + 1).padStart(2, "0")} / {String(total).padStart(2, "0")} //{" "}
              {activeCard.series}
            </div>
            <div className="mt-1 font-display text-xl font-black tracking-tight text-[#EFECE4] uppercase">
              {activeCard.name}{" "}
              <span className="font-editorial ml-2 text-lg font-bold text-[#9A968C] normal-case italic">
                — {activeCard.tagline}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5" role="tablist" aria-label="Select 3D card">
            {ROSTER_3D.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Jump to ${item.name}`}
                  onClick={(e) => {
                    dispatchSakugaStrike(e.clientX, e.clientY, "ink");
                    setActiveIndex(idx);
                  }}
                  className={`h-2 transition-all duration-200 cursor-pointer ${
                    active
                      ? "w-8 bg-[#D91B24]"
                      : "w-3 bg-[#EFECE4]/25 hover:bg-[#EFECE4]/60"
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Brutalist 1080p60 Promotional Commercial Cinema Lightbox */}
      <AnimatePresence>
        {promoOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="KAGERA 1080p60 Promotional Commercial"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setPromoOpen(false)}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0B0B0D]/90 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.28, ease: SLASH_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-5xl"
            >
              <div
                aria-hidden="true"
                className="chamfer-lg pointer-events-none absolute inset-0 translate-x-[8px] translate-y-[8px] bg-[#D91B24]"
              />
              <div className="chamfer-lg relative overflow-hidden border-[2px] border-[#EFECE4] bg-[#0B0B0D]">
                <div className="flex items-center justify-between border-b border-[#EFECE4]/20 px-5 py-3">
                  <span className="font-mono text-[10px] font-bold tracking-[0.26em] text-[#EFECE4] uppercase">
                    OFFICIAL 3D COMMERCIAL // 1920×1080 · 60FPS · STUDIO MASTER
                  </span>
                  <button
                    type="button"
                    onClick={() => setPromoOpen(false)}
                    aria-label="Close commercial player"
                    className="inline-flex h-8 w-8 items-center justify-center border border-[#EFECE4]/30 text-[#EFECE4] transition-colors hover:border-[#D91B24] hover:bg-[#D91B24] cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="aspect-video w-full bg-black">
                  <video
                    src="/brand/kagera-3d-promo-discord.mp4"
                    controls
                    autoPlay
                    playsInline
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

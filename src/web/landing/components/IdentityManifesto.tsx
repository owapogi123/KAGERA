import {
  AnimatePresence,
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import type { MouseEvent } from "react";
import { useRef, useState } from "react";
import {
  SLASH_EASE,
  SPRING_BLADE,
  VIEWPORT_REVEAL,
  slashRevealVariant,
} from "../motion/variants";
import { KageraButton } from "./KageraButton";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

interface IdentityManifestoProps {
  onOpenInvite: () => void;
}

interface PillarItem {
  id: string;
  num: string;
  label: string;
  jp: string;
  stat: string;
  unit: string;
  headline: string;
  body: string;
}

const COLLECTOR_PILLARS: PillarItem[] = [
  {
    id: "fights",
    num: "01",
    label: "DROP FIGHTS",
    jp: "決闘",
    stat: "2.5s",
    unit: "PRIORITY WINDOW",
    headline: "Millisecond Showdowns in Every Channel.",
    body: "Drop three full-art cards at once and race your server for the claim. Dropper priority shields your pick for 2.5 seconds before rivals can steal — with live millisecond speed tracking logged on every grab.",
  },
  {
    id: "craft",
    num: "02",
    label: "FOIL CRAFT",
    jp: "鍛造",
    stat: "600×840",
    unit: "FULL-ART CANVAS",
    headline: "Edge-to-Edge Portraits. Zero Clutter.",
    body: "Every card renders crisp edge-to-edge anime art framed in thin gold pinstripes, collector corner slabs, metallic ink morphs, and animated GIF auras like Rising Embers and Sakura Drift.",
  },
  {
    id: "trades",
    num: "03",
    label: "LIVE TRADES",
    jp: "取引",
    stat: "100%",
    unit: "PLAYER ECONOMY",
    headline: "Bargain, List & Climb the Ranks.",
    body: "Negotiate multi-card Discord trades in real time with atomic confirmation, list low-print grails on the server Marketplace, assign your strongest cards to the Job Board, and hunt Natural 5★ Mints.",
  },
];

export function IdentityManifesto({ onOpenInvite }: IdentityManifestoProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const [activePillarId, setActivePillarId] = useState<string>("fights");
  const activePillar =
    COLLECTOR_PILLARS.find((p) => p.id === activePillarId) ?? COLLECTOR_PILLARS[0];

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start end", "end start"],
  });
  const watermarkX = useTransform(scrollYProgress, [0, 1], [-120, 120]);
  const slabY = useTransform(scrollYProgress, [0, 1], [18, -18]);

  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-9, 9]), {
    stiffness: 180,
    damping: 22,
  });
  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [9, -9]), {
    stiffness: 180,
    damping: 22,
  });

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - rect.left) / rect.width - 0.5);
    my.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  return (
    <section
      id="identity"
      ref={sectionRef}
      aria-labelledby="identity-heading"
      className="relative overflow-hidden bg-[#0B0B0D] py-16 text-[#EFECE4] sm:py-24"
    >
      {/* Matte Ink Stone Texture & Halftone Grid */}
      <div aria-hidden="true" className="ink-grain pointer-events-none absolute inset-0" />
      <div
        aria-hidden="true"
        className="manga-halftone-dark pointer-events-none absolute inset-y-0 left-0 w-1/2 opacity-40"
      />

      {/* Giant Kinetic Scroll-Driven Katakana Monolith */}
      <motion.div
        aria-hidden="true"
        style={{ x: watermarkX }}
        className="font-jp pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 select-none whitespace-nowrap text-[clamp(11rem,26vw,23rem)] font-black tracking-[0.14em] text-[#EFECE4]/[0.03]"
      >
        カゲラ // 影羅
      </motion.div>

      <div className="relative z-10 mx-auto grid max-w-[1400px] grid-cols-1 items-center gap-16 px-5 sm:px-9 lg:grid-cols-12">
        {/* LEFT (5 COLS): Architectural Brutalist Exhibition Vitrine */}
        <motion.div
          style={{ y: slabY, perspective: 1200 }}
          className="flex justify-center lg:col-span-5"
        >
          <motion.div
            onMouseMove={handleMove}
            onMouseLeave={() => {
              mx.set(0);
              my.set(0);
            }}
            style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
            initial={{ opacity: 0, y: 36 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT_REVEAL}
            transition={{ duration: 0.78, ease: SLASH_EASE }}
            className="group relative w-full max-w-[430px]"
          >
            {/* Solid Bone-Paper Offset Backplate + Crimson Accent Strip */}
            <div
              aria-hidden="true"
              className="chamfer-lg pointer-events-none absolute inset-0 translate-x-[10px] translate-y-[10px] border-[1.5px] border-[#EFECE4]/35 bg-[#D91B24]"
            />

            <div className="chamfer-lg relative overflow-hidden border-[2px] border-[#EFECE4] bg-[#131317] p-3">
              {/* Top Museum Registration Strip */}
              <div className="mb-2.5 flex items-center justify-between border-b border-[#EFECE4]/15 pb-2 font-mono text-[10px] font-bold tracking-[0.24em] text-[#9A968C] uppercase">
                <span>EXHIBITION // 01</span>
                <span className="text-[#D91B24]">SIGNATURE MODEL</span>
              </div>

              <div className="relative aspect-square overflow-hidden bg-[#070709]">
                <img
                  src="/brand/kagera-model.jpg"
                  alt="Official KAGERA Bot character model holding the signature crimson diamond card"
                  className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                />

                {/* Sharp Registration Crosshairs */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-3 left-3 h-5 w-5 border-t-2 border-l-2 border-[#D91B24]"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 bottom-3 h-5 w-5 border-r-2 border-b-2 border-[#EFECE4]"
                />

                {/* Stark Ink Nameplate Footer */}
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/75 to-transparent px-4 pt-12 pb-4">
                  <div>
                    <div className="font-mono text-[9px] font-bold tracking-[0.26em] text-[#D91B24] uppercase">
                      ORIGINAL // KGR · 26
                    </div>
                    <div className="mt-0.5 font-display text-base font-black tracking-[0.18em] text-[#EFECE4] uppercase">
                      KAGERA BOT
                    </div>
                  </div>
                  <span className="font-jp border border-[#EFECE4]/30 bg-[#0B0B0D] px-2 py-0.5 text-[11px] font-bold text-[#EFECE4]">
                    影羅
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>

        {/* RIGHT (7 COLS): Brutalist Editorial Manifesto & Interactive Spec Ledger */}
        <motion.div
          variants={slashRevealVariant}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_REVEAL}
          className="lg:col-span-7"
        >
          <div className="flex items-center gap-3 font-mono text-[11px] font-bold tracking-[0.28em] text-[#D91B24] uppercase">
            <span className="h-[2px] w-8 bg-[#D91B24]" aria-hidden="true" />
            <span>CHAPTER 01 // THE COLLECTOR CODE</span>
          </div>

          <h2
            id="identity-heading"
            className="mt-5 font-display text-4xl leading-[0.98] font-black tracking-[-0.03em] text-[#EFECE4] uppercase sm:text-6xl"
          >
            EVERY DROP IS
            <span className="font-editorial mt-1 block text-[1.12em] font-bold tracking-[0.01em] text-[#D91B24] normal-case italic">
              a Millisecond Showdown.
            </span>
          </h2>

          <p className="mt-6 max-w-2xl text-base leading-relaxed text-[#B8B4A9]">
            KAGERA turns any Discord server into a live anime collector arena. Summon
            three full-art prints with one command, out-react your friends for Natural{" "}
            <strong className="text-[#EFECE4]">5★ Mints</strong>, and forge bespoke
            frames and animated auras that command immediate respect.
          </p>

          {/* Architectural Chamfered Ledger Tabs */}
          <div
            role="tablist"
            aria-label="KAGERA collector pillars"
            className="mt-10 grid grid-cols-3 border-[1.5px] border-[#EFECE4]/25 bg-[#131317]"
          >
            {COLLECTOR_PILLARS.map((pillar) => {
              const active = pillar.id === activePillar.id;
              return (
                <button
                  key={pillar.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={(e) => {
                    dispatchSakugaStrike(e.clientX, e.clientY, "crimson");
                    setActivePillarId(pillar.id);
                  }}
                  className={`relative flex flex-col items-start gap-1 border-r border-[#EFECE4]/15 px-4 py-4 text-left transition-colors last:border-r-0 cursor-pointer ${
                    active
                      ? "text-[#EFECE4]"
                      : "text-[#8A867C] hover:bg-[#EFECE4]/[0.04] hover:text-[#EFECE4]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="identity-pillar-block"
                      transition={SPRING_BLADE}
                      className="absolute inset-0 bg-[#D91B24]"
                    />
                  )}
                  <div className="relative z-10 flex w-full items-center justify-between font-mono text-[10px] font-bold tracking-[0.2em]">
                    <span>/{pillar.num}</span>
                    <span className="font-jp opacity-80">{pillar.jp}</span>
                  </div>
                  <span className="relative z-10 font-display text-[11px] font-extrabold tracking-[0.14em] uppercase sm:text-xs">
                    {pillar.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Animated Editorial Spec Output */}
          <div className="mt-6 min-h-[175px] border-[1.5px] border-[#EFECE4]/18 bg-[#131317] p-6 sm:p-7">
            <AnimatePresence mode="wait">
              <motion.div
                key={activePillar.id}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.28, ease: SLASH_EASE }}
                className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-9"
              >
                <div className="shrink-0">
                  <div className="font-display text-4xl font-black tracking-tight text-[#EFECE4] sm:text-5xl">
                    {activePillar.stat}
                  </div>
                  <div className="mt-1.5 inline-flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-[0.22em] text-[#D91B24] uppercase">
                    <span className="h-1.5 w-1.5 bg-[#D91B24]" />
                    {activePillar.unit}
                  </div>
                </div>

                <div className="border-t border-[#EFECE4]/15 pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
                  <h3 className="font-display text-lg font-bold tracking-tight text-[#EFECE4] uppercase">
                    {activePillar.headline}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#A8A49A]">
                    {activePillar.body}
                  </p>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="mt-9">
            <KageraButton
              variant="bone"
              size="md"
              strikeMode="prism"
              onClick={onOpenInvite}
            >
              <span>Summon KAGERA in Your Server</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </KageraButton>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

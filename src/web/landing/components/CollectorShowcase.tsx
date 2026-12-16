import { AnimatePresence, motion } from "framer-motion";
import { Check, RefreshCw, Sparkles, Star } from "lucide-react";
import type { MouseEvent } from "react";
import { useMemo, useState } from "react";
import { CHARACTERS, LIMITED_CHARACTERS } from "../../data/characters";
import { MORPHS, type MorphId, type MorphPalette } from "../../data/cosmetics";
import { FRAME_RELICS } from "../../engine/frameGacha";
import {
  SLASH_EASE,
  SPRING_BLADE,
  VIEWPORT_REVEAL,
  slashRevealVariant,
} from "../motion/variants";
import { KageraButton } from "./KageraButton";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

interface ShowcaseCardData {
  slot: number;
  code: string;
  characterId: string;
  name: string;
  series: string;
  portraitUrl: string;
  printNumber: number;
  stars: number;
  isLimited?: boolean;
  editionLabel?: string;
}

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function generateCode(seed: number): string {
  const a = CODE_ALPHABET[(seed * 7 + 5) % CODE_ALPHABET.length];
  const b = CODE_ALPHABET[(seed * 13 + 9) % CODE_ALPHABET.length];
  const c = CODE_ALPHABET[(seed * 19 + 3) % CODE_ALPHABET.length];
  return `${a}${b}${c}`;
}

function buildShowcaseDrop(round: number): ShowcaseCardData[] {
  const pool = [...CHARACTERS.filter((c) => Boolean(c.portraitUrl)), ...LIMITED_CHARACTERS];
  const picks: ShowcaseCardData[] = [];
  for (let i = 0; i < 3; i++) {
    const idx = (round * 3 + i * 4) % pool.length;
    const char = pool[idx];
    const seed = round * 29 + i * 17 + idx + 11;
    const isLimited = Boolean(char.limitedEdition);
    picks.push({
      slot: i + 1,
      code: isLimited ? "kgr" : generateCode(seed),
      characterId: char.id,
      name: char.name,
      series: char.series,
      portraitUrl: isLimited ? "/brand/kagera-official-poster.jpg" : char.portraitUrl,
      printNumber: ((seed * 11) % 98) + 1,
      stars: isLimited ? 5 : (seed % 2) + 4,
      isLimited,
      editionLabel: char.limitedEdition?.editionLabel,
    });
  }
  return picks;
}

const FOIL_CHOICES: MorphId[] = [
  "crimson_blood",
  "void_gold",
  "cyber_neon",
  "pastel_sakura",
  "default_silver",
];

const MARQUEE_TOKENS = [
  "SATORU GOJO",
  "TOJI FUSHIGURO",
  "RYOMEN SUKUNA",
  "KAGERA LIMITED",
  "MAKIMA",
  "SUNG JINWOO",
  "ZERO TWO",
  "FRIEREN",
  "KILLUA ZOLDYCK",
  "LEVI ACKERMAN",
  "5★ NATURAL MINT",
  "SHADOW MONARCH",
];

interface PrintCardProps {
  card: ShowcaseCardData;
  index: number;
  morph: MorphPalette;
  isClaimed: boolean;
  isOtherClaimed: boolean;
  claimSpeedMs: number;
  onClaim: (x: number, y: number) => void;
}

function CollectorPrintCard({
  card,
  index,
  morph,
  isClaimed,
  isOtherClaimed,
  claimSpeedMs,
  onClaim,
}: PrintCardProps) {
  const [glare, setGlare] = useState({ x: 50, y: 30, active: false });

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setGlare({ x, y, active: true });
  };

  const fanRotate = index === 0 ? -2.4 : index === 2 ? 2.4 : 0;
  const fanOffsetY = index === 1 ? -16 : 6;

  return (
    <motion.div
      layout
      initial={{
        opacity: 0,
        y: 64,
        rotate: index === 0 ? -7 : index === 2 ? 7 : 0,
        scale: 0.92,
      }}
      animate={{
        opacity: isOtherClaimed ? 0.45 : 1,
        y: isClaimed ? -20 : fanOffsetY,
        rotate: isClaimed ? 0 : fanRotate,
        scale: isClaimed ? 1.03 : 1,
      }}
      exit={{
        opacity: 0,
        y: -36,
        scale: 0.9,
        transition: { duration: 0.22 },
      }}
      transition={{
        duration: 0.58,
        delay: index * 0.08,
        ease: SLASH_EASE,
      }}
      whileHover={
        isOtherClaimed
          ? { opacity: 0.82, y: -4, rotate: 0 }
          : { y: -22, rotate: 0, scale: 1.035 }
      }
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setGlare((g) => ({ ...g, active: false }))}
      onClick={(e) => onClaim(e.clientX, e.clientY)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          onClaim(rect.left + rect.width / 2, rect.top + rect.height / 2);
        }
      }}
      aria-label={`Claim #${card.slot}: ${card.name} from ${card.series}`}
      className="group relative cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D91B24]"
    >
      {/* Solid Offset Brutalist Ink/Crimson Backing Slab */}
      <div
        aria-hidden="true"
        style={{
          backgroundColor: isClaimed ? "#D91B24" : "#0B0B0D",
        }}
        className="chamfer-md pointer-events-none absolute inset-0 translate-x-[9px] translate-y-[9px] transition-transform duration-200 group-hover:translate-x-[13px] group-hover:translate-y-[13px]"
      />

      {/* Primary Collector Card Plate */}
      <div
        style={{
          borderColor: isClaimed ? "#D91B24" : "#0B0B0D",
        }}
        className="chamfer-md relative flex flex-col overflow-hidden border-[2.5px] bg-[#0B0B0D]"
      >
        {/* Top Micro Foil Strip */}
        <div
          aria-hidden="true"
          style={{ backgroundColor: morph.mid }}
          className="h-[4px] w-full"
        />

        {/* Full-Bleed 5:7 Portrait Stage */}
        <div className="relative aspect-[5/7] w-full overflow-hidden bg-[#08080A]">
          <img
            src={card.portraitUrl}
            alt={`${card.name} — ${card.series}`}
            loading="lazy"
            className="h-full w-full object-cover object-top transition-transform duration-700 ease-out group-hover:scale-[1.06]"
          />

          {/* Cursor-Tracking Metallic Foil Sheen */}
          <div
            aria-hidden="true"
            style={{
              opacity: glare.active ? 0.52 : 0,
              background: `linear-gradient(125deg, transparent 22%, ${morph.highlight}70 ${glare.x}%, transparent 78%)`,
            }}
            className="pointer-events-none absolute inset-0 z-10 mix-blend-overlay transition-opacity duration-200"
          />

          {/* Sharp Metallic Inner Pinstripe */}
          <div
            aria-hidden="true"
            style={{ borderColor: `${morph.highlight}99` }}
            className="pointer-events-none absolute inset-2.5 z-10 border"
          />

          {/* Precision Corner Brackets */}
          <span
            aria-hidden="true"
            style={{ borderColor: morph.highlight }}
            className="pointer-events-none absolute top-2 left-2 z-10 h-4 w-4 border-t-2 border-l-2"
          />
          <span
            aria-hidden="true"
            style={{ borderColor: morph.highlight }}
            className="pointer-events-none absolute right-2 bottom-2 z-10 h-4 w-4 border-r-2 border-b-2"
          />

          {/* Top Serial Tags (Sharp Ink Stamps — Zero Pills) */}
          <div className="absolute inset-x-3.5 top-3.5 z-20 flex items-center justify-between">
            <span className="border border-[#EFECE4]/40 bg-[#0B0B0D]/90 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#EFECE4]">
              {card.code}
            </span>

            {card.isLimited ? (
              <span className="inline-flex items-center gap-1 bg-[#D91B24] px-2.5 py-0.5 font-display text-[8px] font-black tracking-[0.18em] text-[#EFECE4] uppercase">
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                LIMITED
              </span>
            ) : (
              <span className="border border-[#EFECE4]/40 bg-[#0B0B0D]/90 px-2 py-0.5 font-mono text-[10px] font-bold text-[#EFECE4]">
                #{card.printNumber}
              </span>
            )}
          </div>

          {/* Bottom Editorial Nameplate */}
          <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/88 to-transparent px-4 pt-16 pb-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[9px] font-bold tracking-[0.22em] text-[#B8B4A9] uppercase">
                {card.series}
              </span>
              {!card.isLimited && (
                <div className="flex items-center gap-0.5" aria-label={`${card.stars} stars`}>
                  {Array.from({ length: card.stars }).map((_, s) => (
                    <Star
                      key={s}
                      className="h-2.5 w-2.5 fill-[#FFD028] text-[#FFD028]"
                      aria-hidden="true"
                    />
                  ))}
                </div>
              )}
            </div>

            <h3 className="mt-1 font-display text-lg font-black tracking-tight text-[#EFECE4] uppercase">
              {card.name}
            </h3>

            <div className="mt-2.5 flex items-center justify-between border-t border-[#EFECE4]/15 pt-2.5">
              <span className="font-mono text-[10px] text-[#9A968C]">
                {card.isLimited ? card.editionLabel : `SLOT 0${card.slot}`}
              </span>
              <span
                className={`font-display text-[9px] font-extrabold tracking-[0.2em] uppercase transition-colors ${
                  isClaimed
                    ? "text-[#D91B24]"
                    : "text-[#EFECE4] group-hover:text-[#D91B24]"
                }`}
              >
                {isClaimed ? "CLAIMED" : "CLAIM →"}
              </span>
            </div>
          </div>

          {/* Bold Diagonal Manga Claim Stamp Overlay */}
          <AnimatePresence>
            {isClaimed && (
              <motion.div
                initial={{ opacity: 0, scale: 1.25, rotate: -12 }}
                animate={{ opacity: 1, scale: 1, rotate: -6 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={SPRING_BLADE}
                className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B0B0D]/45"
              >
                <div className="chamfer-sm border-[2px] border-[#EFECE4] bg-[#D91B24] px-5 py-2.5 shadow-[6px_6px_0_#0B0B0D]">
                  <div className="flex items-center gap-2 font-display text-[11px] font-black tracking-[0.2em] text-[#EFECE4] uppercase">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>CLAIMED · {(claimSpeedMs / 1000).toFixed(2)}s</span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

export function CollectorShowcase() {
  const [round, setRound] = useState(0);
  const [claimedSlot, setClaimedSlot] = useState<number | null>(null);
  const [claimSpeedMs, setClaimSpeedMs] = useState(340);
  const [activeMorphId, setActiveMorphId] = useState<MorphId>("crimson_blood");

  const cards = useMemo(() => buildShowcaseDrop(round), [round]);
  const activeMorph = useMemo(
    () => MORPHS.find((m) => m.id === activeMorphId) ?? MORPHS[0],
    [activeMorphId]
  );

  const handleDropAgain = () => {
    setRound((r) => r + 1);
    setClaimedSlot(null);
  };

  const handleClaim = (slot: number, x: number, y: number) => {
    if (claimedSlot === slot) return;
    dispatchSakugaStrike(x, y, "prism");
    setClaimedSlot(slot);
    setClaimSpeedMs(270 + ((round * 61 + slot * 97) % 360));
  };

  return (
    <section
      id="collection"
      aria-labelledby="collection-heading"
      className="relative overflow-hidden bg-[#EFECE4] pt-24 pb-0 text-[#0B0B0D] sm:pt-32"
    >
      {/* Tactile Archival Paper Texture */}
      <div aria-hidden="true" className="paper-grain pointer-events-none absolute inset-0" />

      {/* Subtle Diagonal Structural Ink Cross-Lines */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1600 720"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]"
      >
        <line x1="0" y1="680" x2="1600" y2="80" stroke="#0B0B0D" strokeWidth="2" />
        <line x1="0" y1="710" x2="1600" y2="110" stroke="#D91B24" strokeWidth="4" />
      </svg>

      <div className="relative z-10 mx-auto max-w-[1400px] px-5 sm:px-9">
        {/* Brutalist Specimen Header */}
        <motion.div
          variants={slashRevealVariant}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_REVEAL}
          className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"
        >
          <div>
            <div className="flex items-center gap-3 font-mono text-[11px] font-bold tracking-[0.28em] text-[#D91B24] uppercase">
              <span className="h-[2px] w-8 bg-[#D91B24]" aria-hidden="true" />
              <span>CHAPTER 02 // LIVE DROP ARENA</span>
            </div>

            <h2
              id="collection-heading"
              className="mt-4 font-display text-4xl leading-[0.98] font-black tracking-[-0.03em] text-[#0B0B0D] uppercase sm:text-6xl"
            >
              PULL. CLAIM.{" "}
              <span className="font-editorial text-[1.12em] font-bold text-[#D91B24] normal-case italic">
                Obsess.
              </span>
            </h2>
          </div>

          <p className="max-w-md border-l-[2px] border-[#0B0B0D] pl-4 text-sm leading-relaxed font-medium text-[#3A3935]">
            Test a live 3-card spread straight on the bone-paper gallery table. Swap
            metallic ink finishes below, tap any card to strike a Sakuga claim, or trigger
            a fresh drop.
          </p>
        </motion.div>

        {/* Architectural Chamfered Foil Switcher + Drop Trigger Bar */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-y-[1.5px] border-[#0B0B0D] bg-[#F6F4EE] px-4 py-3.5 sm:px-5">
          <div
            role="group"
            aria-label="Choose metallic foil finish"
            className="flex flex-wrap items-center gap-2"
          >
            <span className="mr-2 font-mono text-[10px] font-bold tracking-[0.24em] text-[#53514B] uppercase">
              INK FINISH //
            </span>
            {FOIL_CHOICES.map((morphId) => {
              const m = MORPHS.find((item) => item.id === morphId);
              if (!m) return null;
              const active = morphId === activeMorphId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={(e) => {
                    dispatchSakugaStrike(e.clientX, e.clientY, "ink");
                    setActiveMorphId(m.id);
                  }}
                  aria-pressed={active}
                  className={`relative inline-flex items-center gap-2 border px-3 py-1.5 font-mono text-[11px] font-bold uppercase transition-colors cursor-pointer ${
                    active
                      ? "border-[#0B0B0D] bg-[#0B0B0D] text-[#EFECE4]"
                      : "border-[#0B0B0D]/25 bg-[#EFECE4] text-[#0B0B0D] hover:border-[#0B0B0D]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: m.mid }}
                    className="h-2.5 w-2.5 border border-[#0B0B0D]"
                  />
                  <span>{m.name}</span>
                </button>
              );
            })}
          </div>

          <KageraButton
            variant="crimson"
            size="sm"
            strikeMode="crimson"
            onClick={handleDropAgain}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Drop 3 Cards</span>
          </KageraButton>
        </div>

        {/* Fanned 3-Card Museum Pedestal */}
        <div className="mx-auto mt-14 grid max-w-[1060px] grid-cols-1 gap-9 pb-16 sm:grid-cols-3 sm:gap-9 lg:gap-12">
          <AnimatePresence mode="popLayout">
            {cards.map((card, idx) => (
              <CollectorPrintCard
                key={`${round}-${card.characterId}-${card.slot}`}
                card={card}
                index={idx}
                morph={activeMorph}
                isClaimed={claimedSlot === card.slot}
                isOtherClaimed={claimedSlot !== null && claimedSlot !== card.slot}
                claimSpeedMs={claimSpeedMs}
                onClaim={(x, y) => handleClaim(card.slot, x, y)}
              />
            ))}
          </AnimatePresence>
        </div>

        {/* Sumi-e Ink Frame Relics — Authentic Kyoto Washi Scroll Showcase */}
        <div className="mx-auto max-w-[1060px] pb-24">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t-[1.5px] border-[#0B0B0D]/20 pt-8">
            <div>
              <span className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#D91B24] uppercase">
                // KSHOP FRAMES · SUMI-E DYNAMIC SCARCITY
              </span>
              <h3 className="mt-1 font-display text-2xl font-black tracking-[-0.02em] text-[#0B0B0D] uppercase sm:text-3xl">
                Sumi-e Frame Relics
              </h3>
            </div>
            <p className="max-w-md font-sans text-xs leading-relaxed text-[#53514B]">
              Invoke hand-brushed Sumi-e Relics in <code className="font-mono font-bold text-[#0B0B0D]">kshop</code>. No cherry-picking — Crown Mythic odds tighten live with global server circulation.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            {FRAME_RELICS.map((relic) => {
              const isCommon = relic.id === "relic_common";
              const isLegendary = relic.id === "relic_legendary";
              const isMythic = relic.id === "relic_mythic";

              const washiBg = isCommon
                ? "linear-gradient(180deg, #F5F1E7 0%, #E8E1D2 100%)"
                : isLegendary
                  ? "linear-gradient(180deg, #F5EEE1 0%, #E7DBC8 100%)"
                  : "linear-gradient(180deg, #F6EFE0 0%, #ECE2CD 55%, #E3D3B4 100%)";

              const accentHex = isCommon ? "#2E5494" : isLegendary ? "#C91E24" : "#C99A3B";
              const chopBg = isCommon ? "#1E3A6E" : isLegendary ? "#B81D24" : "#141216";
              const chopText = isMythic ? "#F3D382" : "#F7F2E6";
              const numeral = isCommon ? "I · INK" : isLegendary ? "II · SHRINE" : "III · CROWN";

              return (
                <div
                  key={relic.id}
                  style={{ background: washiBg }}
                  className="group relative flex flex-col overflow-hidden border-[2px] border-[#0B0B0D] shadow-[6px_6px_0px_#0B0B0D] transition-transform duration-300 hover:-translate-y-1.5"
                >
                  {/* Inner Woodblock Scroll Margin Line */}
                  <div
                    aria-hidden="true"
                    style={{
                      borderColor: isMythic ? "rgba(182, 134, 46, 0.5)" : "rgba(18, 16, 20, 0.22)",
                    }}
                    className="pointer-events-none absolute inset-x-2 top-2 bottom-[92px] z-10 border"
                  />

                  {/* Traditional Woodblock Hanko Header */}
                  <div className="relative z-20 flex items-center justify-between px-4 pt-4">
                    <span
                      style={{
                        backgroundColor: chopBg,
                        color: chopText,
                        borderColor: isMythic ? "#C99A3B" : "#F5F0E4",
                      }}
                      className="border px-2.5 py-0.5 font-mono text-[10px] font-extrabold tracking-[0.18em] uppercase"
                    >
                      {relic.tierLabel}
                    </span>
                    <span className="font-mono text-[10px] font-bold tracking-[0.16em] text-[#141216]/60 uppercase">
                      {numeral}
                    </span>
                  </div>

                  {/* Bespoke Per-Relic Living Sumi-e Washi Stage */}
                  <div className="relative z-10 my-3 flex h-52 items-center justify-center overflow-hidden px-3">
                    {/* COMMON: Calligraphic Ink Orbit + Indigo Wash Breath + Zen Sway */}
                    {isCommon && (
                      <>
                        <motion.div
                          aria-hidden="true"
                          animate={{ opacity: [0.14, 0.28, 0.14], scale: [0.92, 1.06, 0.92] }}
                          transition={{ duration: 4.0, repeat: Infinity, ease: "easeInOut" }}
                          className="pointer-events-none absolute h-36 w-36 rounded-full bg-[#244884]/25 blur-xl"
                        />
                        <motion.div
                          aria-hidden="true"
                          animate={{ rotate: [-19, -13, -19] }}
                          transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
                          className="pointer-events-none absolute h-14 w-52 rounded-full border-[1.5px] border-[#1A2F56]/55"
                        />
                        <motion.img
                          src={relic.iconUrl}
                          alt={`${relic.tierLabel} ${relic.name}`}
                          animate={{ y: [-5, 5, -5], rotate: [-2.2, 2.2, -2.2] }}
                          transition={{ duration: 4.2, repeat: Infinity, ease: "easeInOut" }}
                          className="relative z-10 h-44 w-44 object-contain"
                        />
                      </>
                    )}

                    {/* LEGENDARY: Top-Pivot Hanging Shrine Lantern Sway + Ink Water Ripples */}
                    {isLegendary && (
                      <>
                        <motion.div
                          aria-hidden="true"
                          animate={{ opacity: [0.12, 0.24, 0.12], scale: [0.94, 1.08, 0.94] }}
                          transition={{ duration: 3.6, repeat: Infinity, ease: "easeInOut" }}
                          className="pointer-events-none absolute h-36 w-36 rounded-full bg-[#C91E24]/20 blur-xl"
                        />
                        <motion.div
                          aria-hidden="true"
                          animate={{ scale: [0.5, 1.15], opacity: [0.45, 0] }}
                          transition={{ duration: 2.8, repeat: Infinity, ease: "easeOut" }}
                          className="pointer-events-none absolute bottom-2 h-3.5 w-32 rounded-full border border-[#B81D24]/45"
                        />
                        <motion.div
                          animate={{ rotate: [-4.0, 4.0, -4.0], y: [0, 2.5, 0] }}
                          transition={{ duration: 4.8, repeat: Infinity, ease: "easeInOut" }}
                          style={{ transformOrigin: "50% 10%" }}
                          className="relative z-10 flex items-center justify-center"
                        >
                          <img
                            src={relic.iconUrl}
                            alt={`${relic.tierLabel} ${relic.name}`}
                            className="h-44 w-44 object-contain"
                          />
                        </motion.div>
                      </>
                    )}

                    {/* MYTHIC: Hollow-Ring Ink & Gold-Leaf Vortex + Katana Blade Sweep */}
                    {isMythic && (
                      <>
                        <motion.div
                          aria-hidden="true"
                          animate={{ scale: [0.55, 1.25], opacity: [0.45, 0] }}
                          transition={{ duration: 2.8, repeat: Infinity, ease: "easeOut" }}
                          className="pointer-events-none absolute h-36 w-36 rounded-full border-[1.5px] border-[#C99A3B]/70"
                        />
                        {/* Swirling hollow-ring ink & kinpaku gold eclipse disk */}
                        <motion.div
                          aria-hidden="true"
                          animate={{ rotate: 360, scale: [0.94, 1.06, 0.94] }}
                          transition={{
                            rotate: { duration: 14, repeat: Infinity, ease: "linear" },
                            scale: { duration: 3.4, repeat: Infinity, ease: "easeInOut" },
                          }}
                          style={{
                            background:
                              "conic-gradient(from 0deg, rgba(201,30,36,0.28), rgba(201,154,59,0.42), rgba(20,18,22,0.28), rgba(201,30,36,0.28))",
                          }}
                          className="pointer-events-none absolute h-16 w-16 rounded-full blur-[2px]"
                        />
                        <motion.div
                          animate={{ y: [-5.5, 5.5, -5.5], scale: [1, 1.03, 1] }}
                          transition={{ duration: 3.8, repeat: Infinity, ease: "easeInOut" }}
                          className="relative z-10 flex items-center justify-center"
                        >
                          <img
                            src={relic.iconUrl}
                            alt={`${relic.tierLabel} ${relic.name}`}
                            className="h-44 w-44 object-contain"
                          />
                          {/* Crisp iaijutsu katana blade gleam */}
                          <motion.div
                            aria-hidden="true"
                            animate={{ y: [52, -46], opacity: [0, 0.9, 0] }}
                            transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                            className="pointer-events-none absolute h-9 w-3 rounded-full bg-[#FFF7DC] mix-blend-lighter blur-[2px]"
                          />
                        </motion.div>
                      </>
                    )}
                  </div>

                  {/* Stark Sumi-Ink Woodblock Nameplate Bar */}
                  <div className="relative z-20 mt-auto bg-[#111013] px-4 pt-3 pb-4 text-[#F4EFE2]">
                    <div
                      aria-hidden="true"
                      style={{ backgroundColor: accentHex }}
                      className="absolute inset-x-0 top-0 h-[2.5px]"
                    />
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="font-display text-sm font-black tracking-[0.06em] uppercase">
                        {relic.name}
                      </div>
                      <span
                        style={{ color: isCommon ? "#E8BE62" : isMythic ? "#F2D280" : "#F07C74" }}
                        className="font-mono text-[10.5px] font-extrabold whitespace-nowrap"
                      >
                        {relic.cost.quantity.toLocaleString("en-US")}{" "}
                        {relic.cost.slug === "gold" ? "GOLD" : "GEMS"}
                      </span>
                    </div>
                    <p className="mt-1 font-sans text-[11px] leading-relaxed text-[#B4AEA0]">
                      {relic.tagline}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Brutalist Sumi-Ink Editorial Tape Ribbon */}
      <div
        aria-hidden="true"
        className="relative overflow-hidden border-y-[2px] border-[#0B0B0D] bg-[#0B0B0D] py-3.5 text-[#EFECE4]"
      >
        <div className="animate-kagera-tape flex w-max items-center gap-10 whitespace-nowrap">
          {[...MARQUEE_TOKENS, ...MARQUEE_TOKENS].map((token, i) => (
            <div key={`${token}-${i}`} className="flex items-center gap-10">
              <span className="font-display text-[11px] font-extrabold tracking-[0.26em] text-[#EFECE4] uppercase">
                {token}
              </span>
              <span className="h-2 w-2 rotate-45 bg-[#D91B24]" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

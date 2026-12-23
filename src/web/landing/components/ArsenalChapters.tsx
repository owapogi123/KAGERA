import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeftRight, CheckCircle2, Flame, Shield, Star, Trophy, Zap } from "lucide-react";
import { useState } from "react";
import {
  SLASH_EASE,
  SPRING_BLADE,
  VIEWPORT_REVEAL,
  slashRevealVariant,
} from "../motion/variants";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

type ChapterId = "contests" | "forge" | "trades" | "ranks" | "events";

interface ChapterDef {
  id: ChapterId;
  num: string;
  eyebrow: string;
  title: string;
  summary: string;
  command: string;
}

const CHAPTERS: ChapterDef[] = [
  {
    id: "contests",
    num: "01",
    eyebrow: "DROP SHOWDOWNS",
    title: "2.5s Priority & Weekend 2× Boosts",
    summary:
      "Trigger a 3-card spread in any Discord channel. Claim buttons protect the dropper for 2.5s, expire in 60s, and automatically grant 2× Wishlist Luck + Bonus Glass Star Entities every weekend.",
    command: "/drop · kd",
  },
  {
    id: "forge",
    num: "02",
    eyebrow: "COSMETIC FORGE",
    title: "Mythic Frames, 10-Roll Morphs & Swap",
    summary:
      "Preview & equip Mythic Frames with a 1-click picker, roll 110+ Color Hunt palettes (with 0.1% Super Rare Pure Black/White), and transfer cosmetics cleanly between prints with kswap.",
    command: "/useframe · /morph · /swap",
  },
  {
    id: "trades",
    num: "03",
    eyebrow: "PLAYER ECONOMY",
    title: "Live Trades, Auctions & Price Tracker",
    summary:
      "Negotiate trades right in chat with live visual boards, run timed Card Auctions, check real server sale prices with kvalue, and browse the Top 15 Most-Wishlisted grails.",
    command: "/trade · /value · /auction",
  },
  {
    id: "ranks",
    num: "04",
    eyebrow: "PROGRESSION & CODEX",
    title: "Series Codex, Duels & Heirloom Profiles",
    summary:
      "Complete anime sets in the Series Codex for Gold, Tickets & Series Master titles, battle in 3v3/5v5 Duels & World Raids, and customize your vertical kprofile with 4 heirloom paper themes.",
    command: "/codex · /theme · /duel",
  },
  {
    id: "events",
    num: "05",
    eyebrow: "COMMUNITY & EVENTS",
    title: "Weekly Races, Giveaways & Drop Parties",
    summary:
      "Compete in automatic Weekly Drop & Duel Races for Gold, Tickets & exclusive titles, host escrowed card/Gold giveaways, rain Gold on active chatters, and track server invite contests.",
    command: "/event · /giveaway · /rain",
  },
];

type ForgeAura = "crimson" | "prism" | "gold";

const AURA_STYLES: Record<
  ForgeAura,
  { label: string; border: string; starColor: string; tag: string }
> = {
  crimson: {
    label: "Vermilion Slash",
    border: "#D91B24",
    starColor: "#D91B24",
    tag: "SIGNATURE",
  },
  prism: {
    label: "Sakuga Rift",
    border: "#00D4FF",
    starColor: "#00D4FF",
    tag: "ANIMATED GIF",
  },
  gold: {
    label: "Sovereign Gold",
    border: "#FFD028",
    starColor: "#FFD028",
    tag: "FOIL SEAL",
  },
};

export function ArsenalChapters() {
  const [activeId, setActiveId] = useState<ChapterId>("contests");
  const [forgeAura, setForgeAura] = useState<ForgeAura>("crimson");

  const currentAura = AURA_STYLES[forgeAura];

  return (
    <section
      id="arsenal"
      aria-labelledby="arsenal-heading"
      className="relative overflow-hidden bg-[#0B0B0D] py-24 text-[#EFECE4] sm:py-32"
    >
      <div aria-hidden="true" className="ink-grain pointer-events-none absolute inset-0" />
      <div
        aria-hidden="true"
        className="manga-halftone-dark pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-35"
      />

      <div className="relative z-10 mx-auto max-w-[1400px] px-5 sm:px-9">
        {/* Brutalist Header */}
        <motion.div
          variants={slashRevealVariant}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_REVEAL}
          className="mb-14 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between"
        >
          <div>
            <div className="mb-4 flex items-center gap-3 font-mono text-[11px] font-bold tracking-[0.28em] text-[#D91B24] uppercase">
              <span className="h-[2px] w-8 bg-[#D91B24]" aria-hidden="true" />
              <span>CHAPTER 03 // SYSTEM ARCHITECTURE</span>
            </div>
            <h2
              id="arsenal-heading"
              className="font-display text-4xl leading-[0.98] font-black tracking-[-0.03em] text-[#EFECE4] uppercase sm:text-6xl"
            >
              EVERYTHING A DISCORD
              <span className="font-editorial mt-1 block text-[1.12em] font-bold text-[#D91B24] normal-case italic">
                Collector Demands.
              </span>
            </h2>
          </div>

          <p className="max-w-md border-l-[2px] border-[#D91B24] pl-4 text-sm leading-relaxed text-[#A8A49A]">
            Inspect each subsystem live — from 2.5-second drop showdowns and animated aura
            forging to scam-proof atomic player trades.
          </p>
        </motion.div>

        {/* Split Editorial Theater */}
        <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left: Stark Ink Chapter Selector */}
          <div
            role="tablist"
            aria-label="KAGERA experience chapters"
            className="flex flex-col divide-y divide-[#EFECE4]/15 border-y-[1.5px] border-[#EFECE4]/25 lg:col-span-5"
          >
            {CHAPTERS.map((chapter) => {
              const active = chapter.id === activeId;
              return (
                <button
                  key={chapter.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={(e) => {
                    dispatchSakugaStrike(e.clientX, e.clientY, "crimson");
                    setActiveId(chapter.id);
                  }}
                  className={`group relative py-6 pr-4 pl-6 text-left transition-colors cursor-pointer ${
                    active ? "bg-[#131317]" : "hover:bg-[#EFECE4]/[0.03]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="arsenal-active-blade"
                      transition={SPRING_BLADE}
                      className="absolute inset-y-0 left-0 w-[4px] bg-[#D91B24]"
                    />
                  )}

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-mono text-xs font-bold ${
                          active ? "text-[#D91B24]" : "text-[#6D6A62]"
                        }`}
                      >
                        /{chapter.num}
                      </span>
                      <span
                        className={`font-mono text-[10px] font-bold tracking-[0.24em] uppercase ${
                          active ? "text-[#EFECE4]" : "text-[#8C887E]"
                        }`}
                      >
                        {chapter.eyebrow}
                      </span>
                    </div>
                    <code className="border border-[#EFECE4]/15 bg-[#0B0B0D] px-2 py-0.5 font-mono text-[10px] text-[#B8B4A9]">
                      {chapter.command}
                    </code>
                  </div>

                  <h3
                    className={`mt-2.5 font-display text-lg font-extrabold tracking-tight uppercase transition-colors sm:text-xl ${
                      active ? "text-[#EFECE4]" : "text-[#8E8A80] group-hover:text-[#EFECE4]"
                    }`}
                  >
                    {chapter.title}
                  </h3>

                  <AnimatePresence initial={false}>
                    {active && (
                      <motion.p
                        initial={{ opacity: 0, height: 0, marginTop: 0 }}
                        animate={{ opacity: 1, height: "auto", marginTop: 10 }}
                        exit={{ opacity: 0, height: 0, marginTop: 0 }}
                        transition={{ duration: 0.26, ease: SLASH_EASE }}
                        className="overflow-hidden text-sm leading-relaxed text-[#A8A49A]"
                      >
                        {chapter.summary}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </button>
              );
            })}
          </div>

          {/* Right: Chamfered Architectural Interactive Stage */}
          <div className="relative flex flex-col lg:col-span-7">
            {/* Solid Offset Crimson Structural Backing */}
            <div
              aria-hidden="true"
              className="chamfer-lg pointer-events-none absolute inset-0 translate-x-[8px] translate-y-[8px] bg-[#D91B24]"
            />

            <div className="chamfer-lg relative flex h-full min-h-[470px] flex-1 items-center justify-center overflow-hidden border-[2px] border-[#EFECE4] bg-[#131317] p-6 sm:p-10">
              {/* Crisp Corner Registration Marks */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-3 left-3 h-4 w-4 border-t-2 border-l-2 border-[#D91B24]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-3 bottom-3 h-4 w-4 border-r-2 border-b-2 border-[#EFECE4]/40"
              />

              <AnimatePresence mode="wait">
                {/* STAGE 01: DROP CONTEST RACE */}
                {activeId === "contests" && (
                  <motion.div
                    key="stage-contests"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.18, ease: SLASH_EASE }}
                    className="relative z-10 w-full max-w-xl space-y-6"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4]/15 pb-4">
                      <div className="flex items-center gap-2.5">
                        <Zap className="h-4 w-4 text-[#D91B24]" aria-hidden="true" />
                        <span className="font-display text-xs font-extrabold tracking-[0.18em] text-[#EFECE4] uppercase">
                          LIVE CONTEST // #CARD-DROPS
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1.5 border border-[#D91B24] bg-[#D91B24]/15 px-2.5 py-1 font-mono text-[10px] font-bold text-[#EFECE4]">
                        <Shield className="h-3 w-3 text-[#D91B24]" aria-hidden="true" />
                        2.5s PRIORITY
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-4">
                      {[
                        {
                          name: "Satoru Gojo",
                          img: "/portraits/gojo.png",
                          code: "k7m",
                          tag: "CLAIMED · 0.38s",
                          winner: true,
                        },
                        {
                          name: "Frieren",
                          img: "/portraits/frieren.png",
                          code: "f9x",
                          tag: "SLOT 02",
                          winner: false,
                        },
                        {
                          name: "Ryomen Sukuna",
                          img: "/portraits/sukuna.png",
                          code: "s3r",
                          tag: "SLOT 03",
                          winner: false,
                        },
                      ].map((c, i) => (
                        <motion.div
                          key={c.code}
                          initial={{ opacity: 0, y: 18 }}
                          animate={{ opacity: 1, y: c.winner ? -8 : 0 }}
                          transition={{
                            delay: 0.08 + i * 0.08,
                            duration: 0.42,
                            ease: SLASH_EASE,
                          }}
                          className={`relative aspect-[5/7] overflow-hidden border-[2px] bg-[#0B0B0D] ${
                            c.winner
                              ? "border-[#D91B24] shadow-[5px_5px_0_#D91B24]"
                              : "border-[#EFECE4]/20 opacity-75"
                          }`}
                        >
                          <img
                            src={c.img}
                            alt={c.name}
                            className="h-full w-full object-cover object-top"
                          />
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/80 to-transparent p-2.5">
                            <span className="font-mono text-[9px] text-[#FFD028]">{c.code}</span>
                            <div className="truncate font-display text-[11px] font-bold text-[#EFECE4] uppercase">
                              {c.name}
                            </div>
                            <div
                              className={`mt-0.5 font-mono text-[9px] font-bold ${
                                c.winner ? "text-[#D91B24]" : "text-[#9A968C]"
                              }`}
                            >
                              {c.tag}
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </div>

                    <div className="border border-[#EFECE4]/20 bg-[#0B0B0D] p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-display font-bold tracking-wide text-[#EFECE4] uppercase">
                          Fastest Grab — <span className="text-[#D91B24]">0.38s</span>
                        </span>
                        <span className="font-mono text-[11px] text-[#9A968C]">
                          4 PLAYERS CONTESTED
                        </span>
                      </div>
                      <div className="mt-3 h-2 w-full bg-[#EFECE4]/10">
                        <motion.div
                          initial={{ width: "0%" }}
                          animate={{ width: "86%" }}
                          transition={{ duration: 0.85, delay: 0.2, ease: SLASH_EASE }}
                          className="h-full bg-[#D91B24]"
                        />
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* STAGE 02: INTERACTIVE CARD FORGE */}
                {activeId === "forge" && (
                  <motion.div
                    key="stage-forge"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.18, ease: SLASH_EASE }}
                    className="relative z-10 flex w-full flex-col items-center gap-7 sm:flex-row sm:justify-center sm:gap-10"
                  >
                    <motion.div
                      animate={{
                        borderColor: currentAura.border,
                        boxShadow: `8px 8px 0 ${currentAura.border}`,
                      }}
                      transition={{ duration: 0.3 }}
                      className="chamfer-md relative aspect-[5/7] w-[225px] shrink-0 overflow-hidden border-[2.5px] bg-[#070709] p-2"
                    >
                      <img
                        src="/brand/kagera-model.jpg"
                        alt="KAGERA Forged Card"
                        className="h-full w-full object-cover"
                      />

                      {/* Hand-drawn 4-Point Sakuga Stars Rising Up Card */}
                      {[0, 1, 2, 3, 4].map((p) => (
                        <motion.svg
                          key={`${forgeAura}-${p}`}
                          viewBox="0 0 24 24"
                          initial={{ opacity: 0, y: 120, x: 24 + p * 36, scale: 0.6 }}
                          animate={{
                            opacity: [0, 1, 0],
                            y: [-10, -165 - p * 12],
                            rotate: [0, 90],
                            scale: [0.6, 1.15, 0.5],
                          }}
                          transition={{
                            duration: 2.1 + p * 0.25,
                            repeat: Infinity,
                            delay: p * 0.35,
                            ease: "easeOut",
                          }}
                          className="pointer-events-none absolute bottom-4 left-0 z-20 h-4 w-4"
                        >
                          <path
                            d="M 12 1 L 14.8 9.2 L 23 12 L 14.8 14.8 L 12 23 L 9.2 14.8 L 1 12 L 9.2 9.2 Z"
                            fill={currentAura.starColor}
                            stroke="#0B0B0D"
                            strokeWidth="1.6"
                          />
                        </motion.svg>
                      ))}

                      <div className="absolute inset-x-2 bottom-2 z-20 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/80 to-transparent px-3 pt-10 pb-3">
                        <div className="flex items-center justify-between font-mono text-[9px] text-[#FFD028]">
                          <span>kgr</span>
                          <span>{currentAura.tag}</span>
                        </div>
                        <div className="font-display text-sm font-black text-[#EFECE4] uppercase">
                          KAGERA
                        </div>
                      </div>
                    </motion.div>

                    <div className="w-full max-w-[260px] space-y-4">
                      <div className="flex items-center gap-2 font-mono text-[11px] font-bold tracking-[0.22em] text-[#D91B24] uppercase">
                        <Flame className="h-4 w-4" aria-hidden="true" />
                        <span>LIVE AURA SCROLL</span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#A8A49A]">
                        Toggle hand-crafted sakuga aura overlays to preview how forged
                        cards render inside Discord.
                      </p>
                      <div className="flex flex-col gap-2.5">
                        {(Object.keys(AURA_STYLES) as ForgeAura[]).map((auraKey) => {
                          const info = AURA_STYLES[auraKey];
                          const isSelected = forgeAura === auraKey;
                          return (
                            <button
                              key={auraKey}
                              type="button"
                              onClick={(e) => {
                                dispatchSakugaStrike(e.clientX, e.clientY, "prism");
                                setForgeAura(auraKey);
                              }}
                              className={`flex items-center justify-between border-[1.5px] px-3.5 py-2.5 text-left font-mono text-xs font-bold uppercase transition-colors cursor-pointer ${
                                isSelected
                                  ? "border-[#EFECE4] bg-[#EFECE4] text-[#0B0B0D]"
                                  : "border-[#EFECE4]/20 bg-[#0B0B0D] text-[#A8A49A] hover:border-[#EFECE4]/60 hover:text-[#EFECE4]"
                              }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <span
                                  style={{ backgroundColor: info.border }}
                                  className="h-2.5 w-2.5 border border-[#0B0B0D]"
                                />
                                {info.label}
                              </span>
                              <span className="text-[9px] opacity-70">{info.tag}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* STAGE 03: LIVE ATOMIC TRADE DESK */}
                {activeId === "trades" && (
                  <motion.div
                    key="stage-trades"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.18, ease: SLASH_EASE }}
                    className="relative z-10 w-full max-w-xl space-y-5"
                  >
                    <div className="flex items-center justify-between border-b border-[#EFECE4]/15 pb-4">
                      <span className="font-display text-xs font-extrabold tracking-[0.18em] text-[#EFECE4] uppercase">
                        LIVE ATOMIC TRADE SLIP
                      </span>
                      <span className="inline-flex items-center gap-1.5 bg-[#18D688] px-2.5 py-1 font-mono text-[10px] font-bold text-[#0B0B0D]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        BOTH LOCKED IN
                      </span>
                    </div>

                    <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-11">
                      <div className="border-[1.5px] border-[#EFECE4]/25 bg-[#0B0B0D] p-4 sm:col-span-5">
                        <span className="font-mono text-[10px] font-bold text-[#9A968C]">
                          @SORA OFFERS
                        </span>
                        <div className="mt-3 flex items-center gap-3">
                          <img
                            src="/portraits/gojo.png"
                            alt="Satoru Gojo"
                            className="h-16 w-12 border border-[#EFECE4]/40 object-cover object-top"
                          />
                          <div>
                            <div className="font-display text-xs font-extrabold text-[#EFECE4] uppercase">
                              Satoru Gojo
                            </div>
                            <div className="font-mono text-[11px] text-[#FFD028]">
                              k7m · #14
                            </div>
                            <div className="mt-1 flex items-center gap-0.5">
                              {[0, 1, 2, 3, 4].map((s) => (
                                <Star
                                  key={s}
                                  className="h-2.5 w-2.5 fill-[#FFD028] text-[#FFD028]"
                                  aria-hidden="true"
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-center sm:col-span-1">
                        <span className="inline-flex h-9 w-9 items-center justify-center border border-[#D91B24] bg-[#D91B24] text-[#EFECE4]">
                          <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                        </span>
                      </div>

                      <div className="border-[1.5px] border-[#EFECE4]/25 bg-[#0B0B0D] p-4 sm:col-span-5">
                        <span className="font-mono text-[10px] font-bold text-[#9A968C]">
                          @REN OFFERS
                        </span>
                        <div className="mt-3 space-y-2 font-mono text-xs">
                          <div className="flex items-center justify-between border border-[#EFECE4]/12 px-3 py-2">
                            <span className="text-[#FFD028]">GOLD</span>
                            <span className="font-bold text-[#EFECE4]">2,400</span>
                          </div>
                          <div className="flex items-center justify-between border border-[#EFECE4]/12 px-3 py-2">
                            <span className="text-[#00D4FF]">TICKETS</span>
                            <span className="font-bold text-[#EFECE4]">× 3</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <p className="text-center font-mono text-[11px] text-[#9A968C]">
                      TYPE CARD CODES OR AMOUNTS IN CHAT — SWAPS EXECUTE ATOMICALLY WITH ZERO SCAM RISK.
                    </p>
                  </motion.div>
                )}

                {/* STAGE 04: GLOBAL LEADERBOARD */}
                {activeId === "ranks" && (
                  <motion.div
                    key="stage-ranks"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.18, ease: SLASH_EASE }}
                    className="relative z-10 w-full max-w-xl space-y-4"
                  >
                    <div className="flex items-center justify-between border-b border-[#EFECE4]/15 pb-4">
                      <div className="flex items-center gap-2">
                        <Trophy className="h-4 w-4 text-[#FFD028]" aria-hidden="true" />
                        <span className="font-display text-xs font-extrabold tracking-[0.18em] text-[#EFECE4] uppercase">
                          SERVER COLLECTOR RANKS
                        </span>
                      </div>
                      <span className="font-mono text-[10px] font-bold text-[#D91B24]">
                        JOB BOARD · 5/5 ACTIVE
                      </span>
                    </div>

                    {[
                      {
                        rank: "#01",
                        name: "AOI",
                        score: "48,920 EFFORT",
                        pct: "96%",
                        color: "#D91B24",
                        avatar: "/portraits/sukuna.png",
                      },
                      {
                        rank: "#02",
                        name: "KURO",
                        score: "41,340 EFFORT",
                        pct: "82%",
                        color: "#EFECE4",
                        avatar: "/portraits/makima.png",
                      },
                      {
                        rank: "#03",
                        name: "YUKI",
                        score: "36,780 EFFORT",
                        pct: "71%",
                        color: "#00D4FF",
                        avatar: "/portraits/jinwoo.webp",
                      },
                    ].map((row, idx) => (
                      <div
                        key={row.rank}
                        className="border border-[#EFECE4]/18 bg-[#0B0B0D] p-4"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <span
                              style={{ color: row.color }}
                              className="font-mono text-sm font-black"
                            >
                              {row.rank}
                            </span>
                            <img
                              src={row.avatar}
                              alt={row.name}
                              className="h-9 w-9 border border-[#EFECE4]/30 object-cover object-top"
                            />
                            <span className="font-display text-sm font-extrabold text-[#EFECE4]">
                              {row.name}
                            </span>
                          </div>
                          <span className="font-mono text-xs font-bold text-[#B8B4A9]">
                            {row.score}
                          </span>
                        </div>
                        <div className="mt-3 h-1.5 w-full bg-[#EFECE4]/10">
                          <motion.div
                            initial={{ width: "0%" }}
                            animate={{ width: row.pct }}
                            transition={{
                              duration: 0.8,
                              delay: 0.1 * idx,
                              ease: SLASH_EASE,
                            }}
                            style={{ backgroundColor: row.color }}
                            className="h-full"
                          />
                        </div>
                      </div>
                    ))}
                  </motion.div>
                )}

                {/* STAGE 05: COMMUNITY EVENTS & HEIRLOOM PROFILES */}
                {activeId === "events" && (
                  <motion.div
                    key="stage-events"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.18, ease: SLASH_EASE }}
                    className="relative z-10 w-full max-w-xl space-y-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4]/15 pb-4">
                      <div className="flex items-center gap-2">
                        <Flame className="h-4 w-4 text-[#D91B24]" aria-hidden="true" />
                        <span className="font-display text-xs font-extrabold tracking-[0.18em] text-[#EFECE4] uppercase">
                          LIVE SERVER EVENTS &amp; HEIRLOOM THEMES
                        </span>
                      </div>
                      <span className="font-mono text-[10px] font-bold text-[#18D688]">
                        SAT–SUN 2× ACTIVE
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        {
                          tag: "KEVENT",
                          title: "Weekly Drop & Duel Races",
                          detail: "Auto Monday payouts · 1,500g + 3 Tickets + Drop Sovereign title",
                        },
                        {
                          tag: "KGIVEAWAY",
                          title: "Escrowed Giveaways",
                          detail: "1-click Join button for cards, Gold & Tickets with auto winner draw",
                        },
                        {
                          tag: "KCODEX",
                          title: "Series Completion Codex",
                          detail: "Track every anime set & unlock exclusive Series Master titles",
                        },
                        {
                          tag: "KRAIN",
                          title: "Server Rain & Drop Party",
                          detail: "Rain Gold on chatters or launch a 30m +100% Wishlist Drop Party",
                        },
                      ].map((item) => (
                        <div
                          key={item.tag}
                          className="border border-[#EFECE4]/18 bg-[#0B0B0D] p-3.5"
                        >
                          <div className="font-mono text-[10px] font-bold tracking-[0.2em] text-[#D91B24]">
                            {item.tag}
                          </div>
                          <div className="mt-1 font-display text-xs font-extrabold text-[#EFECE4] uppercase">
                            {item.title}
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#A8A49A]">
                            {item.detail}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div>
                      <div className="mb-2.5 flex items-center justify-between font-mono text-[10px] font-bold tracking-[0.2em] text-[#B8B4A9] uppercase">
                        <span>4 HEIRLOOM KPROFILE BACKDROPS</span>
                        <span className="text-[#FFD028]">KTHEME</span>
                      </div>
                      <div className="grid grid-cols-4 gap-2.5">
                        {[
                          { label: "Crimson", src: "/assets/kprofile-backdrop.png" },
                          { label: "Obsidian", src: "/assets/kprofile-obsidian.jpg" },
                          { label: "Ivory", src: "/assets/kprofile-ivory.jpg" },
                          { label: "Midnight", src: "/assets/kprofile-midnight.jpg" },
                        ].map((theme) => (
                          <div
                            key={theme.label}
                            className="overflow-hidden border border-[#EFECE4]/25 bg-[#0B0B0D]"
                          >
                            <img
                              src={theme.src}
                              alt={`${theme.label} Heirloom Profile Theme`}
                              className="aspect-[3/4] w-full object-cover"
                            />
                            <div className="px-1.5 py-1 text-center font-mono text-[9px] font-bold tracking-[0.14em] text-[#EFECE4] uppercase">
                              {theme.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

import { AnimatePresence, motion } from "framer-motion";
import { Crown, Eye, Layers, Search, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { FRAMES, type FrameId, type FrameOption } from "../../data/cosmetics";
import { FRAME_RELICS } from "../../engine/frameGacha";
import {
  SLASH_EASE,
  VIEWPORT_REVEAL,
  slashRevealVariant,
} from "../motion/variants";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

type FrameTierKey = "all" | "common" | "legendary" | "mythic" | "sovereign";

interface ClassifiedFrame {
  frame: FrameOption;
  tier: Exclude<FrameTierKey, "all">;
  tierBadge: string;
  accentHex: string;
  relicSource: string;
}

interface PreviewModel {
  id: string;
  label: string;
  portraitUrl: string | null;
}

const PREVIEW_MODELS: PreviewModel[] = [
  { id: "gojo", label: "Satoru Gojo", portraitUrl: "/portraits/gojo.png" },
  { id: "toji", label: "Toji Fushiguro", portraitUrl: "/portraits/toji.jpg" },
  { id: "yuta", label: "Yuta Okkotsu", portraitUrl: "/portraits/yuta.jpg" },
  { id: "sukuna", label: "Ryomen Sukuna", portraitUrl: "/portraits/sukuna.png" },
  { id: "jinwoo", label: "Sung Jinwoo", portraitUrl: "/portraits/jinwoo.webp" },
  { id: "zerotwo", label: "Zero Two", portraitUrl: "/portraits/zerotwo.png" },
  { id: "frieren", label: "Frieren", portraitUrl: "/portraits/frieren.png" },
  { id: "makima", label: "Makima", portraitUrl: "/portraits/makima.png" },
  { id: "frame_only", label: "Frame Only", portraitUrl: null },
];

const TIER_ORDER: Record<Exclude<FrameTierKey, "all">, number> = {
  sovereign: 0,
  mythic: 1,
  legendary: 2,
  common: 3,
};

function classifyFrame(frame: FrameOption): ClassifiedFrame {
  if (typeof frame.maxGlobalSupply === "number" && frame.maxGlobalSupply <= 1) {
    return {
      frame,
      tier: "sovereign",
      tierBadge: "1/1 SOVEREIGN",
      accentHex: "#F5C84C",
      relicSource: "Sovereign Eclipse Relic",
    };
  }

  const bandByFrame = new Map<FrameId, string>();
  for (const relic of FRAME_RELICS) {
    for (const entry of relic.pool) {
      const prev = bandByFrame.get(entry.frameId);
      if (!prev || entry.band === "crown_mythic" || entry.band === "sovereign_1of1") {
        bandByFrame.set(entry.frameId, entry.band);
      }
    }
  }

  const band = bandByFrame.get(frame.id);
  if (band === "sovereign_1of1") {
    return {
      frame,
      tier: "sovereign",
      tierBadge: "1/1 SOVEREIGN",
      accentHex: "#F5C84C",
      relicSource: "Sovereign Eclipse Relic",
    };
  }
  if (
    band === "crown_mythic" ||
    frame.id === "sig_toji" ||
    frame.id.startsWith("col_") ||
    frame.id.startsWith("exp_") ||
    frame.id.startsWith("myth_")
  ) {
    return {
      frame,
      tier: "mythic",
      tierBadge: frame.isSignature ? "MYTHIC SIGNATURE" : "CROWN MYTHIC",
      accentHex: "#C084FC",
      relicSource: "Sovereign Eclipse / Higanbana Mirror",
    };
  }
  if (band === "signature" || frame.id === "sig_yuta" || frame.id.startsWith("leg_")) {
    return {
      frame,
      tier: "legendary",
      tierBadge: frame.isSignature ? "LEGENDARY SIGNATURE" : "LEGENDARY",
      accentHex: "#F25C66",
      relicSource: "Higanbana Mirror Relic",
    };
  }
  return {
    frame,
    tier: "common",
    tierBadge: "COMMON CLASSIC",
    accentHex: "#60A5FA",
    relicSource: "Astral Orrery Relic",
  };
}

export function FrameVaultGallery() {
  const [activeTier, setActiveTier] = useState<FrameTierKey>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [modelId, setModelId] = useState<string>("gojo");
  const [inspectItem, setInspectItem] = useState<ClassifiedFrame | null>(null);

  const allFrames = useMemo<ClassifiedFrame[]>(() => {
    return FRAMES.filter((f) => Boolean(f.overlayUrl))
      .map(classifyFrame)
      .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
  }, []);

  const tierCounts = useMemo(() => {
    const counts: Record<FrameTierKey, number> = {
      all: allFrames.length,
      common: 0,
      legendary: 0,
      mythic: 0,
      sovereign: 0,
    };
    for (const item of allFrames) {
      counts[item.tier] += 1;
    }
    return counts;
  }, [allFrames]);

  const filteredFrames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allFrames.filter((item) => {
      if (activeTier !== "all" && item.tier !== activeTier) return false;
      if (!q) return true;
      return (
        item.frame.name.toLowerCase().includes(q) ||
        item.frame.tagline.toLowerCase().includes(q) ||
        item.frame.id.toLowerCase().includes(q) ||
        item.tierBadge.toLowerCase().includes(q)
      );
    });
  }, [allFrames, activeTier, searchQuery]);

  const activeModel =
    PREVIEW_MODELS.find((m) => m.id === modelId) ?? PREVIEW_MODELS[0];

  useEffect(() => {
    if (!inspectItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInspectItem(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectItem]);

  const TABS: Array<{ key: FrameTierKey; label: string; accent: string }> = [
    { key: "all", label: `All Frames (${tierCounts.all})`, accent: "#EFECE4" },
    { key: "sovereign", label: `1/1 Sovereign (${tierCounts.sovereign})`, accent: "#F5C84C" },
    { key: "mythic", label: `Crown Mythic (${tierCounts.mythic})`, accent: "#C084FC" },
    { key: "legendary", label: `Legendary (${tierCounts.legendary})`, accent: "#F25C66" },
    { key: "common", label: `Common Classic (${tierCounts.common})`, accent: "#60A5FA" },
  ];

  return (
    <section
      id="frames"
      aria-labelledby="frames-vault-heading"
      className="relative overflow-hidden bg-[#0B0B0D] py-24 text-[#EFECE4] sm:py-32"
    >
      <div aria-hidden="true" className="ink-grain pointer-events-none absolute inset-0" />
      <div
        aria-hidden="true"
        className="manga-halftone-dark pointer-events-none absolute inset-y-0 left-0 w-1/2 opacity-30"
      />

      <div className="relative z-10 mx-auto max-w-[1400px] px-5 sm:px-9">
        {/* Section Header */}
        <motion.div
          variants={slashRevealVariant}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_REVEAL}
          className="mb-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"
        >
          <div>
            <div className="mb-4 flex items-center gap-3 font-mono text-[11px] font-bold tracking-[0.28em] text-[#D91B24] uppercase">
              <span className="h-[2px] w-8 bg-[#D91B24]" aria-hidden="true" />
              <span>FRAME ARCHIVE // ALL {allFrames.length} COLLECTIBLE FRAMES</span>
            </div>
            <h2
              id="frames-vault-heading"
              className="font-display text-4xl font-black tracking-[-0.03em] text-[#EFECE4] uppercase sm:text-5xl lg:text-[56px] lg:leading-[1.02]"
            >
              EVERY FRAME IN{" "}
              <span className="text-[#D91B24]">THE VAULT.</span>
            </h2>
          </div>

          <p className="max-w-lg font-sans text-sm leading-relaxed text-[#B4AEA0] sm:text-base">
            Every bespoke 2D/3D frame currently live in KAGERA — from{" "}
            <strong className="text-[#EFECE4]">{tierCounts.common} Classic Commons</strong> and{" "}
            <strong className="text-[#EFECE4]">{tierCounts.legendary} Legendaries</strong> to{" "}
            <strong className="text-[#EFECE4]">{tierCounts.mythic} Crown Mythics</strong> and{" "}
            <strong className="text-[#F5C84C]">{tierCounts.sovereign} strict 1-of-1 Sovereign</strong>{" "}
            editions. Swap the preview character below or click any frame to inspect it up close.
          </p>
        </motion.div>

        {/* Controls Bar: Tier Filter Tabs + Search + Live Character Try-On */}
        <div className="mb-8 flex flex-col gap-4 border-[1.5px] border-[#EFECE4]/15 bg-[#121216] p-4 sm:p-5">
          {/* Tier Filter Pills + Search */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter frames by rarity tier">
              {TABS.map((tab) => {
                const isActive = activeTier === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={(e) => {
                      dispatchSakugaStrike(e.clientX, e.clientY, "crimson");
                      setActiveTier(tab.key);
                    }}
                    style={
                      isActive
                        ? {
                            borderColor: tab.accent,
                            backgroundColor:
                              tab.key === "all" ? "#D91B24" : `${tab.accent}22`,
                            color: tab.key === "all" ? "#EFECE4" : tab.accent,
                          }
                        : undefined
                    }
                    className={`cursor-pointer border px-3.5 py-2 font-mono text-[11px] font-bold tracking-[0.14em] uppercase transition-all ${
                      isActive
                        ? "shadow-[0_0_20px_rgba(217,27,36,0.2)]"
                        : "border-[#EFECE4]/18 bg-[#0B0B0D] text-[#B4AEA0] hover:border-[#EFECE4]/45 hover:text-[#EFECE4]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <div className="relative w-full lg:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8C877D]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search frames (e.g. Yuta, Qilin, Dragon)..."
                aria-label="Search frames by name or style"
                className="w-full border border-[#EFECE4]/20 bg-[#0B0B0D] py-2 pr-3 pl-9 font-mono text-xs text-[#EFECE4] placeholder:text-[#78746C] focus:border-[#D91B24] focus:outline-none"
              />
            </div>
          </div>

          {/* Live Character Try-On Strip */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#EFECE4]/10 pt-3.5">
            <span className="mr-1 inline-flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-[0.2em] text-[#8C877D] uppercase">
              <Layers className="h-3.5 w-3.5 text-[#D91B24]" aria-hidden="true" />
              Live Card Preview:
            </span>
            {PREVIEW_MODELS.map((model) => {
              const selected = model.id === modelId;
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => setModelId(model.id)}
                  className={`cursor-pointer border px-2.5 py-1 font-mono text-[10px] font-bold tracking-[0.12em] uppercase transition-colors ${
                    selected
                      ? "border-[#EFECE4] bg-[#EFECE4] text-[#0B0B0D]"
                      : "border-[#EFECE4]/15 bg-[#0B0B0D] text-[#B4AEA0] hover:border-[#EFECE4]/40 hover:text-[#EFECE4]"
                  }`}
                >
                  {model.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Result Count */}
        <div className="mb-5 flex items-center justify-between font-mono text-[11px] tracking-[0.16em] text-[#8C877D] uppercase">
          <span>
            SHOWING <strong className="text-[#EFECE4]">{filteredFrames.length}</strong> OF{" "}
            {allFrames.length} FRAMES
          </span>
          <span className="hidden sm:inline">CLICK ANY FRAME FOR FULL-RESOLUTION INSPECT</span>
        </div>

        {/* Frames Grid */}
        {filteredFrames.length === 0 ? (
          <div className="border border-[#EFECE4]/15 bg-[#121216] px-6 py-16 text-center">
            <p className="font-mono text-xs tracking-[0.16em] text-[#B4AEA0] uppercase">
              No frames matched &ldquo;{searchQuery}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setActiveTier("all");
              }}
              className="mt-4 cursor-pointer border border-[#D91B24] px-4 py-2 font-mono text-[11px] font-bold tracking-[0.16em] text-[#EFECE4] uppercase hover:bg-[#D91B24]"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filteredFrames.map((item) => {
              const isSovereign = item.tier === "sovereign";
              return (
                <motion.button
                  key={item.frame.id}
                  type="button"
                  layout
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: SLASH_EASE }}
                  onClick={(e) => {
                    dispatchSakugaStrike(e.clientX, e.clientY, "crimson");
                    setInspectItem(item);
                  }}
                  className="group relative flex cursor-pointer flex-col overflow-hidden border border-[#EFECE4]/14 bg-[#121216] text-left transition-all duration-300 hover:-translate-y-1.5 hover:border-[#EFECE4]/45 hover:shadow-[0_18px_40px_rgba(0,0,0,0.65)]"
                >
                  {/* Top Rarity Strip */}
                  <div
                    aria-hidden="true"
                    style={{ backgroundColor: item.accentHex }}
                    className="h-[2.5px] w-full opacity-85 transition-opacity group-hover:opacity-100"
                  />

                  {/* Full-Bleed 5:7 Card Frame Preview Stage */}
                  <div className="relative aspect-[5/7] w-full overflow-hidden bg-[radial-gradient(circle_at_50%_35%,#1d1b24_0%,#09090c_100%)] p-2.5 sm:p-3">
                    <div className="relative h-full w-full overflow-hidden rounded-[6%]">
                      {/* Optional Character Portrait Seated Cleanly Inside the Frame */}
                      {activeModel.portraitUrl ? (
                        <img
                          src={activeModel.portraitUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-[3%] h-[94%] w-[94%] rounded-[4%] object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="absolute inset-[5%] rounded-[4%] bg-[linear-gradient(45deg,rgba(255,255,255,0.03)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.03)_75%),linear-gradient(45deg,rgba(255,255,255,0.03)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.03)_75%)] bg-[length:16px_16px] bg-[position:0_0,8px_8px]"
                        />
                      )}

                      {/* Full-Bleed Edge-to-Edge Frame Overlay PNG */}
                      <img
                        src={item.frame.overlayUrl}
                        alt={item.frame.name}
                        loading="lazy"
                        decoding="async"
                        className="pointer-events-none absolute inset-0 z-10 h-full w-full object-fill"
                      />
                    </div>

                    {/* Floating 1/1 Crown Badge */}
                    {isSovereign && (
                      <span className="absolute top-3.5 left-3.5 z-20 inline-flex items-center gap-1 border border-[#F5C84C]/80 bg-[#0B0B0D]/90 px-2 py-0.5 font-mono text-[9px] font-black tracking-[0.16em] text-[#F5C84C] uppercase backdrop-blur-sm">
                        <Crown className="h-2.5 w-2.5" aria-hidden="true" />
                        1 / 1
                      </span>
                    )}

                    {/* Hover Inspect Pill */}
                    <span className="pointer-events-none absolute right-3.5 bottom-3.5 z-20 inline-flex items-center gap-1 border border-[#EFECE4]/35 bg-[#0B0B0D]/88 px-2 py-1 font-mono text-[9px] font-bold tracking-[0.14em] text-[#EFECE4] uppercase opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                      <Eye className="h-3 w-3 text-[#D91B24]" aria-hidden="true" />
                      Inspect
                    </span>
                  </div>

                  {/* Card Metadata Footer */}
                  <div className="flex flex-1 flex-col justify-between border-t border-[#EFECE4]/10 bg-[#0F0F13] px-3 py-2.5">
                    <div>
                      <div
                        style={{ color: item.accentHex }}
                        className="font-mono text-[9px] font-extrabold tracking-[0.18em] uppercase"
                      >
                        {item.tierBadge}
                      </div>
                      <div className="mt-0.5 line-clamp-2 font-display text-xs font-extrabold tracking-[0.02em] text-[#EFECE4] uppercase sm:text-[13px]">
                        {item.frame.name}
                      </div>
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Resolution Frame Lightbox Modal */}
      <AnimatePresence>
        {inspectItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setInspectItem(null)}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-[#060608]/88 p-4 backdrop-blur-md sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ duration: 0.24, ease: SLASH_EASE }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label={inspectItem.frame.name}
              className="relative grid max-h-[92vh] w-full max-w-3xl grid-cols-1 overflow-y-auto border-[1.5px] border-[#EFECE4]/25 bg-[#0F0F13] text-[#EFECE4] shadow-[0_28px_80px_rgba(0,0,0,0.85)] md:grid-cols-[320px_1fr]"
            >
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                aria-label="Close frame inspector"
                className="absolute top-3.5 right-3.5 z-30 flex h-9 w-9 cursor-pointer items-center justify-center border border-[#EFECE4]/25 bg-[#0B0B0D]/90 text-[#EFECE4] transition-colors hover:border-[#D91B24] hover:bg-[#D91B24]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>

              {/* Left: High-Res Card Preview */}
              <div className="flex items-center justify-center bg-[radial-gradient(circle_at_50%_35%,#221e2c_0%,#09090c_100%)] p-6">
                <div className="relative aspect-[5/7] w-full max-w-[270px] overflow-hidden rounded-[6%] shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
                  {activeModel.portraitUrl ? (
                    <img
                      src={activeModel.portraitUrl}
                      alt={activeModel.label}
                      className="absolute inset-[3%] h-[94%] w-[94%] rounded-[4%] object-cover object-top"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="absolute inset-[5%] rounded-[4%] bg-[linear-gradient(45deg,rgba(255,255,255,0.04)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.04)_75%),linear-gradient(45deg,rgba(255,255,255,0.04)_25%,transparent_25%,transparent_75%,rgba(255,255,255,0.04)_75%)] bg-[length:18px_18px] bg-[position:0_0,9px_9px]"
                    />
                  )}
                  <img
                    src={inspectItem.frame.overlayUrl}
                    alt={inspectItem.frame.name}
                    className="pointer-events-none absolute inset-0 z-10 h-full w-full object-fill"
                  />
                </div>
              </div>

              {/* Right: Frame Details & Live Switcher */}
              <div className="flex flex-col justify-between p-6 sm:p-7">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      style={{
                        borderColor: inspectItem.accentHex,
                        color: inspectItem.accentHex,
                        backgroundColor: `${inspectItem.accentHex}1A`,
                      }}
                      className="inline-flex items-center gap-1.5 border px-2.5 py-0.5 font-mono text-[10px] font-extrabold tracking-[0.18em] uppercase"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      {inspectItem.tierBadge}
                    </span>
                    {inspectItem.frame.maxGlobalSupply === 1 && (
                      <span className="border border-[#F5C84C]/60 bg-[#F5C84C]/10 px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.14em] text-[#F5C84C] uppercase">
                        STRICT 1-OF-1 GLOBAL SUPPLY
                      </span>
                    )}
                  </div>

                  <h3 className="mt-3 font-display text-2xl font-black tracking-[-0.02em] text-[#EFECE4] uppercase">
                    {inspectItem.frame.name}
                  </h3>
                  <p className="mt-2.5 font-sans text-sm leading-relaxed text-[#B4AEA0]">
                    {inspectItem.frame.tagline}
                  </p>

                  {/* Spec Table */}
                  <div className="mt-5 space-y-2 border-y border-[#EFECE4]/12 py-4 font-mono text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#8C877D] uppercase">Relic Source</span>
                      <span className="font-bold text-[#EFECE4]">{inspectItem.relicSource}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#8C877D] uppercase">Test in Discord</span>
                      <code className="border border-[#EFECE4]/15 bg-[#0B0B0D] px-2 py-0.5 text-[#F5C84C]">
                        kframe &lt;code&gt; {inspectItem.frame.id}
                      </code>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#8C877D] uppercase">Equip Owned Frame</span>
                      <code className="border border-[#EFECE4]/15 bg-[#0B0B0D] px-2 py-0.5 text-[#EFECE4]">
                        kuseframe &lt;code&gt;
                      </code>
                    </div>
                  </div>

                  {/* Quick Character Swap inside Lightbox */}
                  <div className="mt-5">
                    <div className="mb-2 font-mono text-[10px] font-bold tracking-[0.18em] text-[#8C877D] uppercase">
                      Try on another character
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PREVIEW_MODELS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setModelId(m.id)}
                          className={`cursor-pointer border px-2 py-1 font-mono text-[10px] font-bold tracking-[0.1em] uppercase transition-colors ${
                            m.id === modelId
                              ? "border-[#EFECE4] bg-[#EFECE4] text-[#0B0B0D]"
                              : "border-[#EFECE4]/15 bg-[#0B0B0D] text-[#B4AEA0] hover:border-[#EFECE4]/40 hover:text-[#EFECE4]"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between gap-3 pt-2">
                  <span className="font-mono text-[10px] tracking-[0.16em] text-[#78746C] uppercase">
                    ID: {inspectItem.frame.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => setInspectItem(null)}
                    className="cursor-pointer border border-[#EFECE4]/25 bg-[#191920] px-4 py-2 font-mono text-[11px] font-bold tracking-[0.16em] text-[#EFECE4] uppercase hover:border-[#D91B24] hover:bg-[#D91B24]"
                  >
                    Close
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

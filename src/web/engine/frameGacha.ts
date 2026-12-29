import type { FrameId } from "../data/cosmetics";
import type { ItemSlug } from "./economy";

export type FrameRelicId = "relic_common" | "relic_legendary" | "relic_mythic";
export type FrameRarityBand = "standard" | "refined" | "signature" | "crown_mythic" | "sovereign_1of1";

export interface FrameRelicPoolEntry {
  frameId: Exclude<FrameId, "common_silver">;
  band: FrameRarityBand;
  baseWeight: number;
  /** Strict global cap across all players (1 = true 1-of-1 Limited Edition; weight becomes 0 forever once claimed!) */
  maxGlobalSupply?: number;
}

export interface FrameRelicDef {
  id: FrameRelicId;
  tierLabel: "COMMON" | "LEGENDARY" | "MYTHIC";
  name: string;
  tagline: string;
  iconUrl: string;
  accentHex: string;
  secondaryHex: string;
  cost: {
    slug: ItemSlug;
    quantity: number;
  };
  pool: readonly FrameRelicPoolEntry[];
}

export const FRAME_RARITY_LABELS: Record<FrameRarityBand, string> = {
  standard: "Common",
  refined: "Refined",
  signature: "Signature",
  crown_mythic: "Crown Mythic",
  sovereign_1of1: "1/1 Limited",
};

export const FRAME_RELICS: readonly FrameRelicDef[] = [
  {
    id: "relic_common",
    tierLabel: "COMMON",
    name: "Astral Orrery",
    tagline: "Celestial card ring · Rolls 10 exclusive Classic 2D/3D frames with a tiny dynamic Signature miracle chance.",
    iconUrl: "/shop/relic_common.png",
    accentHex: "#60A5FA",
    secondaryHex: "#E5C16C",
    cost: { slug: "gold", quantity: 450 },
    pool: [
      { frameId: "glitch_crt", band: "standard", baseWeight: 18 },
      { frameId: "arcade_cabinet", band: "standard", baseWeight: 16 },
      { frameId: "cls_slate_stone", band: "standard", baseWeight: 14 },
      { frameId: "cls_aged_bronze_rivet", band: "standard", baseWeight: 13 },
      { frameId: "pixel_shrine", band: "standard", baseWeight: 12 },
      { frameId: "retro_rpg", band: "refined", baseWeight: 8 },
      { frameId: "cls_sterling_filigree", band: "refined", baseWeight: 7.5 },
      { frameId: "cls_ivory_porcelain", band: "refined", baseWeight: 7 },
      { frameId: "cls_crimson_lacquer", band: "refined", baseWeight: 6.5 },
      { frameId: "cls_cobalt_enamel", band: "refined", baseWeight: 6.5 },
      { frameId: "sig_yuta", band: "signature", baseWeight: 0.2 },
      { frameId: "leg_magenta_hellfire", band: "signature", baseWeight: 0.16 },
      { frameId: "leg_sakura_plume", band: "signature", baseWeight: 0.16 },
      { frameId: "leg_opal_tide", band: "signature", baseWeight: 0.16 },
      { frameId: "leg_seraph_tiara", band: "signature", baseWeight: 0.16 },
      { frameId: "leg_diamond_sovereign", band: "signature", baseWeight: 0.16 },
    ],
  },
  {
    id: "relic_legendary",
    tierLabel: "LEGENDARY",
    name: "Higanbana Mirror",
    tagline: "Crimson spider-lily mirror · Rolls Refined Classics, Yuta Signature & 18 Legendary 2D/3D frames with scarce Crown Mythic odds.",
    iconUrl: "/shop/relic_legendary.png",
    accentHex: "#E04F5F",
    secondaryHex: "#F5C84C",
    cost: { slug: "gems", quantity: 150 },
    pool: [
      { frameId: "retro_rpg", band: "refined", baseWeight: 5.5 },
      { frameId: "cls_sterling_filigree", band: "refined", baseWeight: 5.5 },
      { frameId: "cls_ivory_porcelain", band: "refined", baseWeight: 5 },
      { frameId: "cls_crimson_lacquer", band: "refined", baseWeight: 5 },
      { frameId: "cls_cobalt_enamel", band: "refined", baseWeight: 5 },
      { frameId: "sig_yuta", band: "signature", baseWeight: 4.0 },
      { frameId: "leg_magenta_hellfire", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_void_briar", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_sakura_plume", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_jade_phoenix", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_gilded_fenrir", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_ink_lotus", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_indigo_pavilion", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_frostfire_ring", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_prism_glitch", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_valkyrie_laurel", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_opal_tide", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_amethyst_lotus", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_lilac_crescent", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_seraph_tiara", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_frost_seraph", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_diamond_sovereign", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_glacial_mandala", band: "signature", baseWeight: 3.8 },
      { frameId: "leg_lumina_butterflies", band: "signature", baseWeight: 3.8 },
      { frameId: "col_twilight_pagoda", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "col_twilight_urushi", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "col_nocturne_sapphire", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "col_nocturne_bloodmoon", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "col_seraph_amethyst", band: "crown_mythic", baseWeight: 0.65 },
      { frameId: "col_seraph_valkyrie", band: "crown_mythic", baseWeight: 0.65 },
      { frameId: "col_seraph_twinwing", band: "crown_mythic", baseWeight: 0.6 },
      { frameId: "col_baroque_monarch", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "sig_toji", band: "crown_mythic", baseWeight: 0.65 },
      { frameId: "exp_celestial_weaver", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "exp_golden_eclipse_eye", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "exp_nightmoth_pyre", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "exp_raven_sakura", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "myth_bloodmoon_wisteria", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "myth_qilin_gilded_mist", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "myth_qilin_obsidian_gold", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "myth_qilin_azure_spirit", band: "crown_mythic", baseWeight: 0.7 },
      { frameId: "myth_obsidian_lotus", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_opera_dragon", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_sumie_brush", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_yinyang_siren", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_abyssal_drift", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_crimson_covenant", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_gilded_mahakala", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_kitsune_ghostfire", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_astral_chronosphere", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_nocturne_starwhale", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_scarlet_citadel", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_crimson_spiderlily", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_baroque_starlight", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_sovereign_ribbon", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_iridescent_leviathan", band: "crown_mythic", baseWeight: 0.75 },
      { frameId: "myth_jade_goldleaf_dragon", band: "crown_mythic", baseWeight: 0.75 },
    ],
  },
  {
    id: "relic_mythic",
    tierLabel: "MYTHIC",
    name: "Sovereign Eclipse",
    tagline: "Twin-winged eclipse prism · 100% Bespoke 2D/3D Signature, Crown Mythic & 10 Exclusive 1/1 Sovereign Frames.",
    iconUrl: "/shop/relic_mythic.png",
    accentHex: "#A855F7",
    secondaryHex: "#FDE68A",
    cost: { slug: "gems", quantity: 290 },
    pool: [
      { frameId: "sig_yuta", band: "signature", baseWeight: 4.8 },
      { frameId: "leg_magenta_hellfire", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_void_briar", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_sakura_plume", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_jade_phoenix", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_gilded_fenrir", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_ink_lotus", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_indigo_pavilion", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_frostfire_ring", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_prism_glitch", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_valkyrie_laurel", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_opal_tide", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_amethyst_lotus", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_lilac_crescent", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_seraph_tiara", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_frost_seraph", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_diamond_sovereign", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_glacial_mandala", band: "signature", baseWeight: 4.6 },
      { frameId: "leg_lumina_butterflies", band: "signature", baseWeight: 4.6 },
      { frameId: "col_twilight_pagoda", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "col_twilight_urushi", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "col_nocturne_sapphire", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "col_nocturne_bloodmoon", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "col_seraph_amethyst", band: "crown_mythic", baseWeight: 1.9 },
      { frameId: "col_seraph_valkyrie", band: "crown_mythic", baseWeight: 1.9 },
      { frameId: "col_seraph_twinwing", band: "crown_mythic", baseWeight: 1.8 },
      { frameId: "col_baroque_monarch", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "sig_toji", band: "crown_mythic", baseWeight: 1.8 },
      { frameId: "exp_celestial_weaver", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "exp_golden_eclipse_eye", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "exp_nightmoth_pyre", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "exp_raven_sakura", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "myth_bloodmoon_wisteria", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "myth_qilin_gilded_mist", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "myth_qilin_obsidian_gold", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "myth_qilin_azure_spirit", band: "crown_mythic", baseWeight: 2.0 },
      { frameId: "myth_obsidian_lotus", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_opera_dragon", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_sumie_brush", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_yinyang_siren", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_abyssal_drift", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_crimson_covenant", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_gilded_mahakala", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_kitsune_ghostfire", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_astral_chronosphere", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_nocturne_starwhale", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_scarlet_citadel", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_crimson_spiderlily", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_baroque_starlight", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_sovereign_ribbon", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_iridescent_leviathan", band: "crown_mythic", baseWeight: 2.1 },
      { frameId: "myth_jade_goldleaf_dragon", band: "crown_mythic", baseWeight: 2.1 },
      // 10 True 1-of-1 Global Sovereign Limited Edition Frames (Strictly 1 copy ever minted!)
      { frameId: "lim_midnight_clockwork_rose", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "lim_crimson_cathedral_shatter", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "lim_eclipse_duality_sovereign", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "lim_prism_horizon_rift", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "lim_void_canvas_vortex", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "lim_kitsune_iridescent_shrine", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "exp_void_cathedral_1of1", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "exp_monarch_nebula_1of1", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "exp_eclipse_katana_1of1", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
      { frameId: "exp_hannya_ravens_1of1", band: "sovereign_1of1", baseWeight: 0.35, maxGlobalSupply: 1 },
    ],
  },
];

export const FRAME_RELICS_MAP: Record<FrameRelicId, FrameRelicDef> = Object.fromEntries(
  FRAME_RELICS.map((r) => [r.id, r])
) as Record<FrameRelicId, FrameRelicDef>;

export function getFrameRelicById(raw: string): FrameRelicDef | null {
  const q = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (q in FRAME_RELICS_MAP) return FRAME_RELICS_MAP[q as FrameRelicId];
  if (q === "common" || q === "orrery" || q === "astral" || q === "astral_orrery") {
    return FRAME_RELICS_MAP.relic_common;
  }
  if (q === "legendary" || q === "mirror" || q === "higanbana" || q === "higanbana_mirror") {
    return FRAME_RELICS_MAP.relic_legendary;
  }
  if (q === "mythic" || q === "eclipse" || q === "sovereign" || q === "sovereign_eclipse") {
    return FRAME_RELICS_MAP.relic_mythic;
  }
  return null;
}

export interface DynamicOddsContext {
  /** Global count of each frame preset currently minted across all players */
  globalCirculation: Readonly<Record<string, number>>;
  /** Count of each frame preset already owned by this player */
  playerOwnedCounts: Readonly<Record<string, number>>;
  /** True if player's immediately preceding relic roll hit a Crown Mythic */
  justHitCrownMythic: boolean;
  /** Consecutive non-Crown rolls by this player on Legendary/Mythic relics */
  dryPremiumRolls: number;
}

export interface ComputedRelicPoolEntry extends FrameRelicPoolEntry {
  effectiveWeight: number;
  chancePct: number;
}

export interface ComputedRelicOddsSummary {
  relic: FrameRelicDef;
  entries: ComputedRelicPoolEntry[];
  bandChancePct: Record<FrameRarityBand, number>;
  scarcityNote: string;
}

/**
 * Computes TRUE dynamic drop probabilities that tighten as premium/crown frames circulate
 * globally or get pulled consecutively — preventing players from easily farming Crown frames.
 */
export function computeDynamicRelicOdds(
  relic: FrameRelicDef,
  ctx: DynamicOddsContext
): ComputedRelicOddsSummary {
  const weighted: Array<FrameRelicPoolEntry & { effectiveWeight: number }> = [];

  for (const entry of relic.pool) {
    let w = entry.baseWeight;
    const globalCopies = Math.max(0, ctx.globalCirculation[entry.frameId] ?? 0);
    const ownedCopies = Math.max(0, ctx.playerOwnedCounts[entry.frameId] ?? 0);

    // HARD ZERO-BYPASS SUPPLY LOCK: Once a 1/1 Limited Edition is claimed globally, weight is permanently 0!
    if (typeof entry.maxGlobalSupply === "number" && globalCopies >= entry.maxGlobalSupply) {
      weighted.push({
        ...entry,
        effectiveWeight: 0,
      });
      continue;
    }

    if (entry.band === "sovereign_1of1") {
      // Ultra-rare 1-of-1 Sovereign Limited: dampened after recent Crown/1-of-1 hits, never boosted by mercy
      const streakFactor = ctx.justHitCrownMythic ? 0.35 : 1.0;
      w = entry.baseWeight * streakFactor;
    } else if (entry.band === "crown_mythic") {
      // 1. Global circulation scarcity dampener (tightens as more players own it, floored at 30% of base)
      const globalFactor = Math.max(0.3, 1 / (1 + globalCopies * 0.18));
      // 2. Personal duplicate dampener
      const ownedFactor = Math.pow(0.72, Math.min(4, ownedCopies));
      // 3. Post-jackpot cooldown dampener (prevents back-to-back easy Crown streaks)
      const streakFactor = ctx.justHitCrownMythic ? 0.45 : 1.0;
      // 4. Gentle anti-despair mercy only after 6+ dry premium rolls (capped at 1.4x)
      const mercyFactor =
        relic.id !== "relic_common" && ctx.dryPremiumRolls >= 6
          ? Math.min(1.4, 1 + (ctx.dryPremiumRolls - 5) * 0.045)
          : 1.0;

      w = entry.baseWeight * globalFactor * ownedFactor * streakFactor * mercyFactor;
    } else if (entry.band === "signature") {
      const globalFactor = Math.max(0.45, 1 / (1 + globalCopies * 0.08));
      const ownedFactor = Math.pow(0.84, Math.min(4, ownedCopies));
      w = entry.baseWeight * globalFactor * ownedFactor;
    }

    weighted.push({
      ...entry,
      effectiveWeight: Math.max(0.01, w),
    });
  }

  const totalWeight = weighted.reduce((acc, item) => acc + item.effectiveWeight, 0);
  const bandChancePct: Record<FrameRarityBand, number> = {
    standard: 0,
    refined: 0,
    signature: 0,
    crown_mythic: 0,
    sovereign_1of1: 0,
  };

  const entries: ComputedRelicPoolEntry[] = weighted.map((item) => {
    const pct = (item.effectiveWeight / Math.max(0.0001, totalWeight)) * 100;
    bandChancePct[item.band] += pct;
    return {
      ...item,
      chancePct: pct,
    };
  });

  const scarcityNote = ctx.justHitCrownMythic
    ? "Cooldown active after recent Crown pull"
    : ctx.dryPremiumRolls >= 6 && relic.id !== "relic_common"
      ? `Dry-streak resonance active (+${Math.min(40, (ctx.dryPremiumRolls - 5) * 4)}% relative Crown boost)`
      : "Dynamic odds scale live with server circulation & vault ownership";

  return {
    relic,
    entries,
    bandChancePct,
    scarcityNote,
  };
}

export function getFrameRarityBand(frameId: FrameId): FrameRarityBand {
  for (const relic of FRAME_RELICS) {
    const found = relic.pool.find((entry) => entry.frameId === frameId);
    if (found) return found.band;
  }
  return "standard";
}

export function rollDynamicRelicFrame(
  summary: ComputedRelicOddsSummary,
  randomFn: () => number = Math.random
): ComputedRelicPoolEntry {
  const eligible = summary.entries.filter((e) => e.effectiveWeight > 0);
  const total = eligible.reduce((acc, e) => acc + e.effectiveWeight, 0);
  let cursor = Math.max(0, Math.min(0.999999, randomFn())) * total;
  for (const entry of eligible) {
    cursor -= entry.effectiveWeight;
    if (cursor <= 0) {
      return entry;
    }
  }
  return eligible[eligible.length - 1];
}

import type { FrameId } from "../data/cosmetics";
import { CARD_H, CARD_W } from "./cardLayout";

export type FrameTransitionMode = "preview" | "apply" | "remove";

export type FrameParticleKind = "sparkle" | "bracket" | "ember" | "petal";

export interface FrameEffectTheme {
  frameId: FrameId;
  primaryHex: string;
  secondaryHex: string;
  glowRgb: readonly [number, number, number];
  shimmerRgb: readonly [number, number, number];
  particleKind: FrameParticleKind;
  /** CSS box-shadow accent color for Web Workshop card stage glow */
  outerGlowColor: string;
}

export interface FrameTransitionEnvelope {
  /** Progress clamped to [0, 1] */
  progress: number;
  /** 0..1 crossfade opacity of target frame over previous frame */
  frameBlend: number;
  /** 0..1 intensity of animated perimeter border glow */
  rimGlowAlpha: number;
  /** 0..1 intensity of celebratory lock-in flash ring (strongest on "apply") */
  flashAlpha: number;
  /** 0..1 expansion ratio of radial burst wave on "apply" */
  burstRadiusRatio: number;
  /** -0.35..1.35 normalized diagonal position of foil shimmer sweep */
  shimmerPosition: number;
  /** 0..1 opacity of diagonal foil shimmer sweep */
  shimmerAlpha: number;
}

export interface FrameTransitionParticle {
  x: number;
  y: number;
  size: number;
  alpha: number;
  rotation: number;
  color: string;
  kind: FrameParticleKind;
}

const FRAME_THEMES: Readonly<Record<FrameId, FrameEffectTheme>> = {
  common_silver: {
    frameId: "common_silver",
    primaryHex: "#E8EFFC",
    secondaryHex: "#9BB0D4",
    glowRgb: [216, 228, 248],
    shimmerRgb: [255, 255, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(216, 228, 248, 0.36)",
  },
  retro_rpg: {
    frameId: "retro_rpg",
    primaryHex: "#FFE694",
    secondaryHex: "#F5B841",
    glowRgb: [248, 206, 98],
    shimmerRgb: [255, 246, 204],
    particleKind: "sparkle",
    outerGlowColor: "rgba(248, 206, 98, 0.45)",
  },
  arcade_cabinet: {
    frameId: "arcade_cabinet",
    primaryHex: "#8BF2FF",
    secondaryHex: "#E2F9FF",
    glowRgb: [110, 231, 247],
    shimmerRgb: [224, 250, 255],
    particleKind: "bracket",
    outerGlowColor: "rgba(110, 231, 247, 0.44)",
  },
  glitch_crt: {
    frameId: "glitch_crt",
    primaryHex: "#D8A4FF",
    secondaryHex: "#FF78B4",
    glowRgb: [198, 132, 252],
    shimmerRgb: [244, 184, 255],
    particleKind: "ember",
    outerGlowColor: "rgba(198, 132, 252, 0.45)",
  },
  pixel_shrine: {
    frameId: "pixel_shrine",
    primaryHex: "#FFB8D2",
    secondaryHex: "#FFE89C",
    glowRgb: [255, 162, 198],
    shimmerRgb: [255, 230, 240],
    particleKind: "petal",
    outerGlowColor: "rgba(255, 162, 198, 0.45)",
  },
  sig_toji: {
    frameId: "sig_toji",
    primaryHex: "#E2E8F0",
    secondaryHex: "#94A3B8",
    glowRgb: [203, 213, 225],
    shimmerRgb: [248, 250, 252],
    particleKind: "bracket",
    outerGlowColor: "rgba(203, 213, 225, 0.48)",
  },
  sig_yuta: {
    frameId: "sig_yuta",
    primaryHex: "#FDE047",
    secondaryHex: "#E2E8F0",
    glowRgb: [245, 208, 92],
    shimmerRgb: [254, 249, 195],
    particleKind: "sparkle",
    outerGlowColor: "rgba(245, 208, 92, 0.46)",
  },
  leg_magenta_hellfire: {
    frameId: "leg_magenta_hellfire",
    primaryHex: "#E628B8",
    secondaryHex: "#FF9AE8",
    glowRgb: [230, 40, 184],
    shimmerRgb: [255, 212, 246],
    particleKind: "ember",
    outerGlowColor: "rgba(230, 40, 184, 0.54)",
  },
  leg_void_briar: {
    frameId: "leg_void_briar",
    primaryHex: "#B438F0",
    secondaryHex: "#F5A8FF",
    glowRgb: [180, 56, 240],
    shimmerRgb: [244, 204, 255],
    particleKind: "ember",
    outerGlowColor: "rgba(180, 56, 240, 0.54)",
  },
  leg_sakura_plume: {
    frameId: "leg_sakura_plume",
    primaryHex: "#F58A94",
    secondaryHex: "#9BE5E2",
    glowRgb: [245, 138, 148],
    shimmerRgb: [255, 232, 236],
    particleKind: "petal",
    outerGlowColor: "rgba(245, 138, 148, 0.52)",
  },
  leg_jade_phoenix: {
    frameId: "leg_jade_phoenix",
    primaryHex: "#34A894",
    secondaryHex: "#FCE3A4",
    glowRgb: [52, 168, 148],
    shimmerRgb: [236, 252, 244],
    particleKind: "sparkle",
    outerGlowColor: "rgba(52, 168, 148, 0.52)",
  },
  leg_gilded_fenrir: {
    frameId: "leg_gilded_fenrir",
    primaryHex: "#C99636",
    secondaryHex: "#E5E7EB",
    glowRgb: [201, 150, 54],
    shimmerRgb: [255, 240, 200],
    particleKind: "ember",
    outerGlowColor: "rgba(201, 150, 54, 0.52)",
  },
  leg_ink_lotus: {
    frameId: "leg_ink_lotus",
    primaryHex: "#E89EB6",
    secondaryHex: "#CBD5E1",
    glowRgb: [232, 158, 182],
    shimmerRgb: [255, 236, 244],
    particleKind: "petal",
    outerGlowColor: "rgba(232, 158, 182, 0.5)",
  },
  leg_indigo_pavilion: {
    frameId: "leg_indigo_pavilion",
    primaryHex: "#646EE8",
    secondaryHex: "#FEF08A",
    glowRgb: [100, 110, 232],
    shimmerRgb: [232, 236, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(100, 110, 232, 0.52)",
  },
  leg_frostfire_ring: {
    frameId: "leg_frostfire_ring",
    primaryHex: "#F04E42",
    secondaryHex: "#4CD4FF",
    glowRgb: [240, 78, 66],
    shimmerRgb: [232, 244, 255],
    particleKind: "ember",
    outerGlowColor: "rgba(240, 78, 66, 0.54)",
  },
  leg_prism_glitch: {
    frameId: "leg_prism_glitch",
    primaryHex: "#F26AF2",
    secondaryHex: "#FDE047",
    glowRgb: [242, 106, 242],
    shimmerRgb: [255, 234, 255],
    particleKind: "bracket",
    outerGlowColor: "rgba(242, 106, 242, 0.54)",
  },
  leg_valkyrie_laurel: {
    frameId: "leg_valkyrie_laurel",
    primaryHex: "#E8A684",
    secondaryHex: "#BAE6FD",
    glowRgb: [232, 166, 132],
    shimmerRgb: [255, 242, 232],
    particleKind: "sparkle",
    outerGlowColor: "rgba(232, 166, 132, 0.54)",
  },
  leg_opal_tide: {
    frameId: "leg_opal_tide",
    primaryHex: "#62A8F5",
    secondaryHex: "#FDE68A",
    glowRgb: [98, 168, 245],
    shimmerRgb: [230, 246, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(98, 168, 245, 0.54)",
  },
  leg_amethyst_lotus: {
    frameId: "leg_amethyst_lotus",
    primaryHex: "#9F6CF2",
    secondaryHex: "#FDE68A",
    glowRgb: [159, 108, 242],
    shimmerRgb: [244, 232, 255],
    particleKind: "petal",
    outerGlowColor: "rgba(159, 108, 242, 0.54)",
  },
  leg_lilac_crescent: {
    frameId: "leg_lilac_crescent",
    primaryHex: "#9452D6",
    secondaryHex: "#FBB6CE",
    glowRgb: [148, 82, 214],
    shimmerRgb: [252, 232, 246],
    particleKind: "petal",
    outerGlowColor: "rgba(148, 82, 214, 0.54)",
  },
  leg_seraph_tiara: {
    frameId: "leg_seraph_tiara",
    primaryHex: "#F5DCE8",
    secondaryHex: "#FFFFFF",
    glowRgb: [245, 220, 232],
    shimmerRgb: [255, 248, 252],
    particleKind: "sparkle",
    outerGlowColor: "rgba(245, 220, 232, 0.54)",
  },
  leg_frost_seraph: {
    frameId: "leg_frost_seraph",
    primaryHex: "#8AC4FA",
    secondaryHex: "#F0F9FF",
    glowRgb: [138, 196, 250],
    shimmerRgb: [236, 248, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(138, 196, 250, 0.56)",
  },
  leg_diamond_sovereign: {
    frameId: "leg_diamond_sovereign",
    primaryHex: "#EDF4FF",
    secondaryHex: "#A5F3FC",
    glowRgb: [237, 244, 255],
    shimmerRgb: [255, 255, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(237, 244, 255, 0.58)",
  },
  leg_glacial_mandala: {
    frameId: "leg_glacial_mandala",
    primaryHex: "#3EC5F0",
    secondaryHex: "#E0F7FF",
    glowRgb: [62, 197, 240],
    shimmerRgb: [226, 248, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(62, 197, 240, 0.56)",
  },
  leg_lumina_butterflies: {
    frameId: "leg_lumina_butterflies",
    primaryHex: "#C69CF8",
    secondaryHex: "#FFFFFF",
    glowRgb: [198, 156, 248],
    shimmerRgb: [248, 240, 255],
    particleKind: "petal",
    outerGlowColor: "rgba(198, 156, 248, 0.54)",
  },
  col_twilight_pagoda: {
    frameId: "col_twilight_pagoda",
    primaryHex: "#C084FC",
    secondaryHex: "#F472B6",
    glowRgb: [192, 132, 252],
    shimmerRgb: [251, 207, 232],
    particleKind: "petal",
    outerGlowColor: "rgba(192, 132, 252, 0.5)",
  },
  col_twilight_urushi: {
    frameId: "col_twilight_urushi",
    primaryHex: "#C81D3A",
    secondaryHex: "#F5C84C",
    glowRgb: [200, 29, 58],
    shimmerRgb: [255, 226, 150],
    particleKind: "ember",
    outerGlowColor: "rgba(200, 29, 58, 0.52)",
  },
  col_nocturne_sapphire: {
    frameId: "col_nocturne_sapphire",
    primaryHex: "#93C5FD",
    secondaryHex: "#FDE68A",
    glowRgb: [147, 197, 253],
    shimmerRgb: [255, 242, 200],
    particleKind: "sparkle",
    outerGlowColor: "rgba(147, 197, 253, 0.52)",
  },
  col_nocturne_bloodmoon: {
    frameId: "col_nocturne_bloodmoon",
    primaryHex: "#E63956",
    secondaryHex: "#FDBA74",
    glowRgb: [230, 57, 86],
    shimmerRgb: [255, 222, 200],
    particleKind: "ember",
    outerGlowColor: "rgba(216, 132, 114, 0.52)",
  },
  col_seraph_amethyst: {
    frameId: "col_seraph_amethyst",
    primaryHex: "#A78BFA",
    secondaryHex: "#F0ABFC",
    glowRgb: [167, 139, 250],
    shimmerRgb: [240, 212, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(167, 139, 250, 0.54)",
  },
  col_seraph_valkyrie: {
    frameId: "col_seraph_valkyrie",
    primaryHex: "#F4C430",
    secondaryHex: "#FEF08A",
    glowRgb: [244, 196, 48],
    shimmerRgb: [255, 244, 201],
    particleKind: "ember",
    outerGlowColor: "rgba(230, 180, 88, 0.54)",
  },
  col_seraph_twinwing: {
    frameId: "col_seraph_twinwing",
    primaryHex: "#67E8F9",
    secondaryHex: "#E0F2FE",
    glowRgb: [103, 232, 249],
    shimmerRgb: [238, 250, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(124, 216, 245, 0.54)",
  },
  col_baroque_monarch: {
    frameId: "col_baroque_monarch",
    primaryHex: "#F59E0B",
    secondaryHex: "#FEF3C7",
    glowRgb: [245, 158, 11],
    shimmerRgb: [255, 243, 196],
    particleKind: "petal",
    outerGlowColor: "rgba(221, 177, 88, 0.5)",
  },
  lim_midnight_clockwork_rose: {
    frameId: "lim_midnight_clockwork_rose",
    primaryHex: "#6B88D6",
    secondaryHex: "#DBE8FF",
    glowRgb: [107, 136, 214],
    shimmerRgb: [220, 232, 255],
    particleKind: "petal",
    outerGlowColor: "rgba(107, 136, 214, 0.56)",
  },
  lim_crimson_cathedral_shatter: {
    frameId: "lim_crimson_cathedral_shatter",
    primaryHex: "#B91C1C",
    secondaryHex: "#F0CF98",
    glowRgb: [185, 28, 28],
    shimmerRgb: [255, 228, 210],
    particleKind: "ember",
    outerGlowColor: "rgba(185, 28, 28, 0.58)",
  },
  lim_eclipse_duality_sovereign: {
    frameId: "lim_eclipse_duality_sovereign",
    primaryHex: "#D946EF",
    secondaryHex: "#FFF0A8",
    glowRgb: [217, 70, 239],
    shimmerRgb: [255, 244, 204],
    particleKind: "sparkle",
    outerGlowColor: "rgba(217, 70, 239, 0.58)",
  },
  lim_prism_horizon_rift: {
    frameId: "lim_prism_horizon_rift",
    primaryHex: "#0EA5E9",
    secondaryHex: "#F5C84C",
    glowRgb: [14, 165, 233],
    shimmerRgb: [224, 248, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(14, 165, 233, 0.58)",
  },
  lim_void_canvas_vortex: {
    frameId: "lim_void_canvas_vortex",
    primaryHex: "#9B8AE6",
    secondaryHex: "#E0F2FE",
    glowRgb: [155, 138, 230],
    shimmerRgb: [244, 247, 255],
    particleKind: "bracket",
    outerGlowColor: "rgba(155, 138, 230, 0.56)",
  },
  lim_kitsune_iridescent_shrine: {
    frameId: "lim_kitsune_iridescent_shrine",
    primaryHex: "#5EFCE8",
    secondaryHex: "#D982FF",
    glowRgb: [94, 252, 232],
    shimmerRgb: [217, 255, 248],
    particleKind: "petal",
    outerGlowColor: "rgba(94, 252, 232, 0.58)",
  },
  lim_arcane_jinx: {
    frameId: "lim_arcane_jinx",
    primaryHex: "#F72585",
    secondaryHex: "#38BDF8",
    glowRgb: [247, 37, 133],
    shimmerRgb: [255, 224, 246],
    particleKind: "sparkle",
    outerGlowColor: "rgba(247, 37, 133, 0.64)",
  },
  exp_celestial_weaver: {
    frameId: "exp_celestial_weaver",
    primaryHex: "#F2D53C",
    secondaryHex: "#14B8A6",
    glowRgb: [242, 213, 60],
    shimmerRgb: [255, 250, 214],
    particleKind: "sparkle",
    outerGlowColor: "rgba(242, 213, 60, 0.58)",
  },
  exp_golden_eclipse_eye: {
    frameId: "exp_golden_eclipse_eye",
    primaryHex: "#F0BF3B",
    secondaryHex: "#FFF8D6",
    glowRgb: [240, 191, 59],
    shimmerRgb: [255, 248, 214],
    particleKind: "sparkle",
    outerGlowColor: "rgba(240, 191, 59, 0.58)",
  },
  exp_nightmoth_pyre: {
    frameId: "exp_nightmoth_pyre",
    primaryHex: "#D41942",
    secondaryHex: "#FDE68A",
    glowRgb: [212, 25, 66],
    shimmerRgb: [255, 232, 236],
    particleKind: "petal",
    outerGlowColor: "rgba(212, 25, 66, 0.58)",
  },
  exp_raven_sakura: {
    frameId: "exp_raven_sakura",
    primaryHex: "#D62B38",
    secondaryHex: "#FECDD3",
    glowRgb: [214, 43, 56],
    shimmerRgb: [255, 241, 242],
    particleKind: "petal",
    outerGlowColor: "rgba(214, 43, 56, 0.58)",
  },
  exp_void_cathedral_1of1: {
    frameId: "exp_void_cathedral_1of1",
    primaryHex: "#E8383F",
    secondaryHex: "#F5E6C8",
    glowRgb: [232, 56, 63],
    shimmerRgb: [255, 238, 220],
    particleKind: "ember",
    outerGlowColor: "rgba(232, 56, 63, 0.6)",
  },
  exp_monarch_nebula_1of1: {
    frameId: "exp_monarch_nebula_1of1",
    primaryHex: "#E85CA8",
    secondaryHex: "#FDE047",
    glowRgb: [232, 92, 168],
    shimmerRgb: [255, 244, 214],
    particleKind: "petal",
    outerGlowColor: "rgba(232, 92, 168, 0.6)",
  },
  exp_eclipse_katana_1of1: {
    frameId: "exp_eclipse_katana_1of1",
    primaryHex: "#4F95F5",
    secondaryHex: "#FFFFFF",
    glowRgb: [79, 149, 245],
    shimmerRgb: [235, 246, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(79, 149, 245, 0.6)",
  },
  exp_hannya_ravens_1of1: {
    frameId: "exp_hannya_ravens_1of1",
    primaryHex: "#FA424B",
    secondaryHex: "#F8FAFC",
    glowRgb: [250, 66, 75],
    shimmerRgb: [255, 241, 242],
    particleKind: "petal",
    outerGlowColor: "rgba(250, 66, 75, 0.6)",
  },
  myth_bloodmoon_wisteria: {
    frameId: "myth_bloodmoon_wisteria",
    primaryHex: "#C41E3A",
    secondaryHex: "#C4A7E7",
    glowRgb: [196, 30, 58],
    shimmerRgb: [255, 224, 232],
    particleKind: "petal",
    outerGlowColor: "rgba(196, 30, 58, 0.6)",
  },
  myth_qilin_gilded_mist: {
    frameId: "myth_qilin_gilded_mist",
    primaryHex: "#DEC27A",
    secondaryHex: "#FFF7E0",
    glowRgb: [222, 194, 122],
    shimmerRgb: [255, 248, 228],
    particleKind: "sparkle",
    outerGlowColor: "rgba(222, 194, 122, 0.58)",
  },
  myth_qilin_obsidian_gold: {
    frameId: "myth_qilin_obsidian_gold",
    primaryHex: "#EA8C1E",
    secondaryHex: "#FFE6A0",
    glowRgb: [234, 140, 30],
    shimmerRgb: [255, 236, 186],
    particleKind: "ember",
    outerGlowColor: "rgba(234, 140, 30, 0.6)",
  },
  myth_qilin_azure_spirit: {
    frameId: "myth_qilin_azure_spirit",
    primaryHex: "#22D3C5",
    secondaryHex: "#E0FAFF",
    glowRgb: [34, 211, 197],
    shimmerRgb: [216, 250, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(34, 211, 197, 0.6)",
  },
  myth_obsidian_lotus: {
    frameId: "myth_obsidian_lotus",
    primaryHex: "#B82E96",
    secondaryHex: "#FFE4A0",
    glowRgb: [184, 46, 150],
    shimmerRgb: [255, 232, 188],
    particleKind: "ember",
    outerGlowColor: "rgba(184, 46, 150, 0.6)",
  },
  myth_opera_dragon: {
    frameId: "myth_opera_dragon",
    primaryHex: "#D9422A",
    secondaryHex: "#FFE6B0",
    glowRgb: [217, 66, 42],
    shimmerRgb: [255, 238, 200],
    particleKind: "ember",
    outerGlowColor: "rgba(217, 66, 42, 0.6)",
  },
  myth_sumie_brush: {
    frameId: "myth_sumie_brush",
    primaryHex: "#9E221E",
    secondaryHex: "#F2D48E",
    glowRgb: [158, 34, 30],
    shimmerRgb: [248, 224, 174],
    particleKind: "petal",
    outerGlowColor: "rgba(158, 34, 30, 0.58)",
  },
  myth_yinyang_siren: {
    frameId: "myth_yinyang_siren",
    primaryHex: "#DCE4F2",
    secondaryHex: "#E0283C",
    glowRgb: [220, 228, 242],
    shimmerRgb: [255, 236, 240],
    particleKind: "petal",
    outerGlowColor: "rgba(220, 228, 242, 0.58)",
  },
  myth_abyssal_drift: {
    frameId: "myth_abyssal_drift",
    primaryHex: "#48C8D4",
    secondaryHex: "#FFE078",
    glowRgb: [72, 200, 212],
    shimmerRgb: [198, 250, 252],
    particleKind: "sparkle",
    outerGlowColor: "rgba(72, 200, 212, 0.6)",
  },
  myth_crimson_covenant: {
    frameId: "myth_crimson_covenant",
    primaryHex: "#C92822",
    secondaryHex: "#F8DC9E",
    glowRgb: [201, 40, 34],
    shimmerRgb: [255, 240, 204],
    particleKind: "ember",
    outerGlowColor: "rgba(201, 40, 34, 0.62)",
  },
  myth_gilded_mahakala: {
    frameId: "myth_gilded_mahakala",
    primaryHex: "#F2C85B",
    secondaryHex: "#2CE6CA",
    glowRgb: [242, 200, 91],
    shimmerRgb: [255, 244, 198],
    particleKind: "ember",
    outerGlowColor: "rgba(242, 200, 91, 0.62)",
  },
  myth_kitsune_ghostfire: {
    frameId: "myth_kitsune_ghostfire",
    primaryHex: "#8CF6D0",
    secondaryHex: "#DF3B2E",
    glowRgb: [140, 246, 208],
    shimmerRgb: [232, 255, 245],
    particleKind: "petal",
    outerGlowColor: "rgba(140, 246, 208, 0.6)",
  },
  myth_astral_chronosphere: {
    frameId: "myth_astral_chronosphere",
    primaryHex: "#5480FF",
    secondaryHex: "#F4D68E",
    glowRgb: [84, 128, 255],
    shimmerRgb: [228, 240, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(84, 128, 255, 0.62)",
  },
  myth_nocturne_starwhale: {
    frameId: "myth_nocturne_starwhale",
    primaryHex: "#A88BFF",
    secondaryHex: "#FFFFFF",
    glowRgb: [168, 139, 255],
    shimmerRgb: [242, 234, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(168, 139, 255, 0.62)",
  },
  myth_scarlet_citadel: {
    frameId: "myth_scarlet_citadel",
    primaryHex: "#E6081E",
    secondaryHex: "#FF4254",
    glowRgb: [230, 8, 30],
    shimmerRgb: [255, 112, 128],
    particleKind: "ember",
    outerGlowColor: "rgba(230, 8, 30, 0.68)",
  },
  myth_crimson_spiderlily: {
    frameId: "myth_crimson_spiderlily",
    primaryHex: "#D9071A",
    secondaryHex: "#FF5A6B",
    glowRgb: [217, 7, 26],
    shimmerRgb: [255, 160, 170],
    particleKind: "petal",
    outerGlowColor: "rgba(217, 7, 26, 0.64)",
  },
  myth_baroque_starlight: {
    frameId: "myth_baroque_starlight",
    primaryHex: "#E5C16C",
    secondaryHex: "#FFF2C8",
    glowRgb: [229, 193, 108],
    shimmerRgb: [255, 244, 210],
    particleKind: "sparkle",
    outerGlowColor: "rgba(229, 193, 108, 0.62)",
  },
  myth_sovereign_ribbon: {
    frameId: "myth_sovereign_ribbon",
    primaryHex: "#C89B42",
    secondaryHex: "#B8142C",
    glowRgb: [200, 155, 66],
    shimmerRgb: [252, 232, 176],
    particleKind: "sparkle",
    outerGlowColor: "rgba(184, 20, 44, 0.62)",
  },
  myth_iridescent_leviathan: {
    frameId: "myth_iridescent_leviathan",
    primaryHex: "#44E0A8",
    secondaryHex: "#F2B732",
    glowRgb: [68, 224, 168],
    shimmerRgb: [210, 255, 238],
    particleKind: "sparkle",
    outerGlowColor: "rgba(68, 224, 168, 0.6)",
  },
  myth_jade_goldleaf_dragon: {
    frameId: "myth_jade_goldleaf_dragon",
    primaryHex: "#1E8C5E",
    secondaryHex: "#F2C957",
    glowRgb: [30, 140, 94],
    shimmerRgb: [248, 224, 148],
    particleKind: "ember",
    outerGlowColor: "rgba(30, 140, 94, 0.64)",
  },
  cls_sterling_filigree: {
    frameId: "cls_sterling_filigree",
    primaryHex: "#D1D8E4",
    secondaryHex: "#FFFFFF",
    glowRgb: [209, 216, 228],
    shimmerRgb: [248, 252, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(209, 216, 228, 0.45)",
  },
  cls_aged_bronze_rivet: {
    frameId: "cls_aged_bronze_rivet",
    primaryHex: "#A8764C",
    secondaryHex: "#E8C390",
    glowRgb: [168, 118, 76],
    shimmerRgb: [232, 195, 144],
    particleKind: "ember",
    outerGlowColor: "rgba(168, 118, 76, 0.48)",
  },
  cls_ivory_porcelain: {
    frameId: "cls_ivory_porcelain",
    primaryHex: "#E8DFCE",
    secondaryHex: "#FFF4CC",
    glowRgb: [232, 223, 206],
    shimmerRgb: [255, 248, 232],
    particleKind: "sparkle",
    outerGlowColor: "rgba(232, 223, 206, 0.48)",
  },
  cls_slate_stone: {
    frameId: "cls_slate_stone",
    primaryHex: "#7A8292",
    secondaryHex: "#E2E8F0",
    glowRgb: [122, 130, 146],
    shimmerRgb: [226, 232, 240],
    particleKind: "sparkle",
    outerGlowColor: "rgba(122, 130, 146, 0.45)",
  },
  cls_crimson_lacquer: {
    frameId: "cls_crimson_lacquer",
    primaryHex: "#B8202C",
    secondaryHex: "#FCE49E",
    glowRgb: [184, 32, 44],
    shimmerRgb: [252, 228, 158],
    particleKind: "ember",
    outerGlowColor: "rgba(184, 32, 44, 0.52)",
  },
  cls_cobalt_enamel: {
    frameId: "cls_cobalt_enamel",
    primaryHex: "#2B56A8",
    secondaryHex: "#E2ECFF",
    glowRgb: [43, 86, 168],
    shimmerRgb: [226, 236, 255],
    particleKind: "sparkle",
    outerGlowColor: "rgba(43, 86, 168, 0.52)",
  },
};

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function getFrameEffectTheme(frameId: FrameId): FrameEffectTheme {
  return FRAME_THEMES[frameId] ?? FRAME_THEMES.common_silver;
}

export function getTransitionDurationMs(mode: FrameTransitionMode): number {
  if (mode === "apply") return 1200;
  if (mode === "remove") return 820;
  return 920;
}

/**
 * Computes smooth crossfade, rim glow, lock-in flash, and diagonal shimmer curves
 * for frame previews, apply celebrations, and unbind dissolves.
 */
export function computeFrameTransitionEnvelope(
  rawProgress: number,
  mode: FrameTransitionMode
): FrameTransitionEnvelope {
  const progress = clamp01(rawProgress);

  if (mode === "apply") {
    // Rapid anticipation (0..0.16), crisp frame lock-in (0.16..0.38), celebratory settle (0.38..1.0)
    const blendT = clamp01((progress - 0.1) / 0.28);
    const frameBlend = easeInOutCubic(blendT);

    // Peak rim glow right as the frame snaps on, then soft golden/themed afterglow
    const glowRise = easeOutCubic(clamp01(progress / 0.28));
    const glowDecay = 1 - easeInOutCubic(clamp01((progress - 0.34) / 0.66));
    const rimGlowAlpha = clamp01(Math.min(1, glowRise * 1.15) * (0.28 + 0.72 * glowDecay) * (1 - progress * 0.25));

    // Radiant lock-in flash ring centered at progress = 0.30
    const flashWindow = clamp01((progress - 0.16) / 0.48);
    const flashAlpha =
      progress >= 0.16 && progress <= 0.64
        ? Math.sin(flashWindow * Math.PI) * (1 - flashWindow * 0.32)
        : 0;

    const burstRadiusRatio = easeOutCubic(clamp01((progress - 0.2) / 0.55));

    // Bright diagonal foil sheen sweeps across immediately after lock-in
    const shimmerT = clamp01((progress - 0.22) / 0.58);
    const shimmerPosition = -0.3 + easeInOutCubic(shimmerT) * 1.65;
    const shimmerAlpha =
      progress >= 0.22 && progress <= 0.8 ? Math.sin(shimmerT * Math.PI) * 0.85 : 0;

    return {
      progress,
      frameBlend,
      rimGlowAlpha,
      flashAlpha,
      burstRadiusRatio,
      shimmerPosition,
      shimmerAlpha,
    };
  }

  if (mode === "remove") {
    const blendT = clamp01((progress - 0.08) / 0.45);
    const frameBlend = easeInOutCubic(blendT);
    const rimGlowAlpha = Math.sin(progress * Math.PI) * 0.55;
    const shimmerT = clamp01((progress - 0.1) / 0.65);
    const shimmerPosition = 1.25 - easeInOutCubic(shimmerT) * 1.55;
    const shimmerAlpha =
      progress >= 0.1 && progress <= 0.75 ? Math.sin(shimmerT * Math.PI) * 0.38 : 0;

    return {
      progress,
      frameBlend,
      rimGlowAlpha,
      flashAlpha: 0,
      burstRadiusRatio: 0,
      shimmerPosition,
      shimmerAlpha,
    };
  }

  // "preview" mode: silky crossfade + refined rim glow pulse + crisp diagonal shimmer
  const blendT = clamp01((progress - 0.05) / 0.38);
  const frameBlend = easeInOutCubic(blendT);

  const rimGlowAlpha = Math.sin(progress * Math.PI) * 0.78;
  const shimmerT = clamp01((progress - 0.14) / 0.64);
  const shimmerPosition = -0.3 + easeInOutCubic(shimmerT) * 1.6;
  const shimmerAlpha =
    progress >= 0.14 && progress <= 0.78 ? Math.sin(shimmerT * Math.PI) * 0.62 : 0;

  return {
    progress,
    frameBlend,
    rimGlowAlpha,
    flashAlpha: 0,
    burstRadiusRatio: 0,
    shimmerPosition,
    shimmerAlpha,
  };
}

function deterministicUnit(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates deterministic perimeter & corner particle trajectories so particles
 * highlight the newly previewed or applied frame without cluttering character artwork.
 */
export function computeFrameTransitionParticles(
  frameId: FrameId,
  mode: FrameTransitionMode,
  rawProgress: number,
  cardW: number = CARD_W,
  cardH: number = CARD_H
): FrameTransitionParticle[] {
  const progress = clamp01(rawProgress);
  const theme = getFrameEffectTheme(frameId);
  const count = mode === "apply" ? 24 : mode === "remove" ? 12 : 16;
  const particles: FrameTransitionParticle[] = [];

  const frameSeedOffset =
    frameId === "retro_rpg"
      ? 11
      : frameId === "arcade_cabinet"
        ? 23
        : frameId === "glitch_crt"
          ? 37
          : frameId === "pixel_shrine"
            ? 53
            : 7;

  const perimeter = (cardW + cardH) * 2;
  const inset = 18;

  for (let i = 0; i < count; i += 1) {
    const seedBase = frameSeedOffset * 100 + i * 17;
    const u1 = deterministicUnit(seedBase + 1);
    const u2 = deterministicUnit(seedBase + 2);
    const u3 = deterministicUnit(seedBase + 3);
    const u4 = deterministicUnit(seedBase + 4);

    // Anchor along the frame perimeter (favoring corners slightly on apply bursts)
    let baseX: number;
    let baseY: number;
    let normalX = 0;
    let normalY = 0;

    if (mode === "apply" && i < 8) {
      // 2 particles bursting from each of the 4 corners
      const cornerIdx = i % 4;
      baseX = cornerIdx % 2 === 0 ? inset + 8 : cardW - inset - 8;
      baseY = cornerIdx < 2 ? inset + 8 : cardH - inset - 8;
      normalX = cornerIdx % 2 === 0 ? 1 : -1;
      normalY = cornerIdx < 2 ? 1 : -1;
    } else {
      const dist = ((i + u1 * 0.65) / count) * perimeter;
      if (dist < cardW) {
        baseX = Math.max(inset, Math.min(cardW - inset, dist));
        baseY = inset;
        normalY = 1;
      } else if (dist < cardW + cardH) {
        baseX = cardW - inset;
        baseY = Math.max(inset, Math.min(cardH - inset, dist - cardW));
        normalX = -1;
      } else if (dist < cardW * 2 + cardH) {
        baseX = Math.max(inset, Math.min(cardW - inset, cardW - (dist - cardW - cardH)));
        baseY = cardH - inset;
        normalY = -1;
      } else {
        baseX = inset;
        baseY = Math.max(inset, Math.min(cardH - inset, cardH - (dist - cardW * 2 - cardH)));
        normalX = 1;
      }
    }

    // Stagger each particle's active lifecycle window within [0, 1]
    const delay = mode === "apply" ? 0.16 + u2 * 0.22 : 0.04 + u2 * 0.34;
    const span = mode === "apply" ? 0.56 : 0.54;
    const localT = (progress - delay) / span;
    if (localT <= 0 || localT >= 1) continue;

    const eased = easeOutCubic(localT);
    const driftMag = mode === "apply" ? 26 + u3 * 36 : 16 + u3 * 22;

    // Gentle inward-to-margin drift + frame-specific motion signature
    let dx = normalX * driftMag * eased * 0.65;
    let dy = normalY * driftMag * eased * 0.65;

    if (theme.particleKind === "petal") {
      dx += Math.sin(localT * Math.PI * 2 + u4 * 6) * 14;
      dy += 22 * eased;
    } else if (theme.particleKind === "ember") {
      dx += Math.sin(localT * Math.PI * 2 + u4 * 6) * 8;
      dy -= 26 * eased;
    } else if (theme.particleKind === "bracket") {
      dx += normalX * 10 * eased;
      dy += normalY * 10 * eased;
    } else {
      dy -= 14 * eased;
    }

    // Keep particles inside card bounds cleanly
    const x = Math.max(10, Math.min(cardW - 10, baseX + dx));
    const y = Math.max(10, Math.min(cardH - 10, baseY + dy));

    const envelope = Math.sin(localT * Math.PI);
    const peakAlpha = mode === "apply" ? 0.96 : mode === "remove" ? 0.62 : 0.84;
    const alpha = clamp01(envelope * peakAlpha);
    if (alpha <= 0.03) continue;

    const baseSize =
      theme.particleKind === "petal"
        ? 5.5 + u4 * 3.5
        : theme.particleKind === "bracket"
          ? 6 + u4 * 3
          : 4.5 + u4 * 4.5;
    const size = baseSize * (0.65 + 0.55 * envelope) * (mode === "apply" ? 1.15 : 1);

    particles.push({
      x,
      y,
      size,
      alpha,
      rotation: u4 * Math.PI * 2 + localT * (theme.particleKind === "petal" ? 2.4 : 1.1),
      color: i % 3 === 0 ? theme.secondaryHex : theme.primaryHex,
      kind: theme.particleKind,
    });
  }

  return particles;
}

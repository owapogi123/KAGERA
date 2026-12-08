export type FrameId =
  | "common_silver"
  | "retro_rpg"
  | "pixel_shrine"
  | "arcade_cabinet"
  | "glitch_crt";

export type MorphId =
  | "default_silver"
  | "void_gold"
  | "cyber_neon"
  | "crimson_blood"
  | "pastel_sakura"
  | "gameboy_classic";

export type AuraId =
  | "none"
  | "holographic_glint"
  | "rising_embers"
  | "sakura_drift"
  | "crackling_lightning";

export interface FrameOption {
  id: FrameId;
  name: string;
  tagline: string;
}

export interface MorphPalette {
  id: MorphId;
  name: string;
  outline: string;
  shadow: string;
  mid: string;
  highlight: string;
  accent: string;
  edgeTint: string;
}

export interface AuraOption {
  id: AuraId;
  name: string;
  tagline: string;
}

export const FRAMES: FrameOption[] = [
  {
    id: "common_silver",
    name: "Clean Borderless Print",
    tagline: "Edge-to-edge full-art with ultra-fine hairline rim",
  },
  {
    id: "retro_rpg",
    name: "Thin Gold Foil Pinstripe",
    tagline: "Double hairline foil frame with micro corner diamonds",
  },
  {
    id: "arcade_cabinet",
    name: "Corner Bracket Collector Slab",
    tagline: "Precision open-edge L-brackets and registration ticks",
  },
  {
    id: "glitch_crt",
    name: "Minimalist Obsidian Border",
    tagline: "Slim matte-dark edge frame with fine tinted inner rule",
  },
  {
    id: "pixel_shrine",
    name: "Subtle Shrine Seal",
    tagline: "Airy hairline frame with minimalist top torii crest",
  },
];

export const MORPHS: MorphPalette[] = [
  {
    id: "default_silver",
    name: "Silver Matte",
    outline: "#11141C",
    shadow: "#646E80",
    mid: "#B6C0D2",
    highlight: "#EEF2F9",
    accent: "#FFFFFF",
    edgeTint: "rgba(182, 192, 210, 0.08)",
  },
  {
    id: "void_gold",
    name: "Champagne Foil",
    outline: "#1B140C",
    shadow: "#8F6A29",
    mid: "#E2B857",
    highlight: "#FFF0B8",
    accent: "#FFF9DE",
    edgeTint: "rgba(226, 184, 87, 0.14)",
  },
  {
    id: "cyber_neon",
    name: "Cobalt Cyan",
    outline: "#0A1426",
    shadow: "#245C94",
    mid: "#4ED8F5",
    highlight: "#C7F8FF",
    accent: "#7DF0FF",
    edgeTint: "rgba(78, 216, 245, 0.14)",
  },
  {
    id: "crimson_blood",
    name: "Crimson Ink",
    outline: "#210B10",
    shadow: "#8C2232",
    mid: "#E04F5F",
    highlight: "#FFB3BC",
    accent: "#FFE2E6",
    edgeTint: "rgba(224, 79, 95, 0.15)",
  },
  {
    id: "pastel_sakura",
    name: "Blush Sakura",
    outline: "#261522",
    shadow: "#9E5279",
    mid: "#F0A1C8",
    highlight: "#FFE6F2",
    accent: "#FFF7FB",
    edgeTint: "rgba(240, 161, 200, 0.14)",
  },
  {
    id: "gameboy_classic",
    name: "Jade Celadon",
    outline: "#0E1F1A",
    shadow: "#2E6F5E",
    mid: "#5CC9A7",
    highlight: "#CCF7E8",
    accent: "#EBFDF6",
    edgeTint: "rgba(92, 201, 167, 0.14)",
  },
];

export const AURAS: AuraOption[] = [
  { id: "none", name: "None", tagline: "Pure matte cardstock finish" },
  {
    id: "holographic_glint",
    name: "Holographic Sheen",
    tagline: "Subtle diagonal prismatic foil sweep",
  },
  {
    id: "rising_embers",
    name: "Floating Dust Motes",
    tagline: "Gentle drifting ambient light particles",
  },
  {
    id: "crackling_lightning",
    name: "Edge Shimmer",
    tagline: "Soft traveling light glint along card rim",
  },
  {
    id: "sakura_drift",
    name: "Petal Drift",
    tagline: "Airy drifting sakura petals at margins",
  },
];

export function getMorphById(id: MorphId): MorphPalette {
  return MORPHS.find((m) => m.id === id) ?? MORPHS[0];
}

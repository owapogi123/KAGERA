import type { FrameId } from "../data/cosmetics";

export type GlowTier = "common" | "legendary" | "mythic";
export type GlowStyleKind = "solid" | "gradient";
export type GlowPopularityBand = "niche" | "classic" | "popular";

export type CardGlowId =
  // Tier I — Common Glows (18)
  | "glow_common_white_fade"
  | "glow_common_black_fade"
  | "glow_common_pure_white"
  | "glow_common_charcoal"
  | "glow_common_champagne"
  | "glow_common_crimson"
  | "glow_common_cobalt"
  | "glow_common_teal"
  | "glow_common_sakura"
  | "glow_common_lavender"
  | "glow_common_terracotta"
  | "glow_common_olive_moss"
  | "glow_common_mustard"
  | "glow_common_celadon"
  | "glow_common_slate_blue"
  | "glow_common_apricot"
  | "glow_common_burgundy"
  | "glow_common_periwinkle"
  // Tier II — Legendary Glows (18)
  | "glow_leg_alabaster_prism"
  | "glow_leg_abyssal_ink"
  | "glow_leg_molten_gold"
  | "glow_leg_hellfire_rose"
  | "glow_leg_jade_mint"
  | "glow_leg_frostfire"
  | "glow_leg_amethyst_bloom"
  | "glow_leg_coral_pearl"
  | "glow_leg_electric_cyan"
  | "glow_leg_scarlet_flare"
  | "glow_leg_copper_verdigris"
  | "glow_leg_chartreuse_venom"
  | "glow_leg_sunset_amber"
  | "glow_leg_glacier_ice"
  | "glow_leg_rose_quartz"
  | "glow_leg_sepia_velvet"
  | "glow_leg_plum_noir"
  | "glow_leg_solar_lemon"
  // Tier III — Mythic Glows (18)
  | "glow_myth_sovereign_white"
  | "glow_myth_void_obsidian"
  | "glow_myth_crimson_eclipse"
  | "glow_myth_imperial_dunhuang"
  | "glow_myth_kitsune_bi"
  | "glow_myth_abyssal_drift"
  | "glow_myth_astral_chrono"
  | "glow_myth_starwhale_nebula"
  | "glow_myth_aurora_borealis"
  | "glow_myth_holo_prism"
  | "glow_myth_pure_divine_gold"
  | "glow_myth_blood_velvet"
  | "glow_myth_cyber_overdrive"
  | "glow_myth_sunken_emerald"
  | "glow_myth_burnt_saffron"
  | "glow_myth_opal_mirage"
  | "glow_myth_obsidian_gild"
  | "glow_myth_toxic_abyss";

export interface GlowShadowLayer {
  /** Gaussian blur radius in px (matches Figma Shadow Blur & CSS blur slider) */
  blur: number;
  /** Outward spread/range in px (matches Figma Spread & CSS glow range slider) */
  spread: number;
  /** Layer opacity 0..1 (matches CSS opacity slider) */
  opacity: number;
  /** Hex color for this specific optical layer (supports Light->Dark radial stepping!) */
  colorHex: string;
}

export interface GlowParameters {
  /** Horizontal card inset inside 600x840 frame so outer 3-layer glow never clips */
  cardInsetX: number;
  /** Vertical card inset inside 600x840 frame (preserves exact 5:7 card aspect ratio) */
  cardInsetY: number;
  /** Figma Shadow 1: Razor-crisp incandescent core rim hugging the card edge */
  shadow1: GlowShadowLayer;
  /** Figma Shadow 2: Rich mid-field radiant halo */
  shadow2: GlowShadowLayer;
  /** Figma Shadow 3: Wide volumetric atmospheric outer bloom */
  shadow3: GlowShadowLayer;
  /** Subtle inner rim light catch so the equipped frame looks physically illuminated (0..0.45) */
  innerRimOpacity: number;
  /** True for dark-void black glows that layer pitch-obsidian shadow beneath a luminous core rim */
  isDarkAura?: boolean;
}

export interface CardGlowPreset {
  id: CardGlowId;
  tier: GlowTier;
  tierLabel: "COMMON" | "LEGENDARY" | "MYTHIC";
  kind: GlowStyleKind;
  popularity: GlowPopularityBand;
  name: string;
  shortKeyword: string;
  tagline: string;
  /** Ordered Light -> Mid -> Dark or solid hexes */
  gradientHexes: readonly string[];
  /** Primary display hex for Discord embed borders & UI swatches */
  accentHex: string;
  /** Curated Color Hunt / design source palette reference */
  paletteSource: string;
  /** Frame families this glow synchronizes with best */
  syncedFrames: readonly string[];
  params: GlowParameters;
}

export const GLOW_TIER_BASE_PARAMS: Record<
  GlowTier,
  {
    cardInsetX: number;
    cardInsetY: number;
    shadow1: Omit<GlowShadowLayer, "colorHex">;
    shadow2: Omit<GlowShadowLayer, "colorHex">;
    shadow3: Omit<GlowShadowLayer, "colorHex">;
    innerRimOpacity: number;
  }
> = {
  // Tier I — Common: Clean, refined tight halo (subtle elevation & crisp rim)
  common: {
    cardInsetX: 30,
    cardInsetY: 42,
    shadow1: { blur: 6, spread: 0, opacity: 0.84 },
    shadow2: { blur: 18, spread: 5, opacity: 0.56 },
    shadow3: { blur: 32, spread: 10, opacity: 0.24 },
    innerRimOpacity: 0.14,
  },
  // Tier II — Legendary: Reference-calibrated radiant aura (blur ~24px, spread ~16px, opacity ~86%)
  legendary: {
    cardInsetX: 36,
    cardInsetY: 50,
    shadow1: { blur: 8, spread: 1, opacity: 0.94 },
    shadow2: { blur: 24, spread: 9, opacity: 0.78 },
    shadow3: { blur: 44, spread: 17, opacity: 0.42 },
    innerRimOpacity: 0.22,
  },
  // Tier III — Mythic: Full 3-layer exponential Figma volumetric optical bloom (zero outer canvas clip!)
  mythic: {
    cardInsetX: 46,
    cardInsetY: 64,
    shadow1: { blur: 9, spread: 2, opacity: 0.98 },
    shadow2: { blur: 24, spread: 9, opacity: 0.88 },
    shadow3: { blur: 40, spread: 14, opacity: 0.56 },
    innerRimOpacity: 0.3,
  },
};

function makeParams(
  tier: GlowTier,
  c1: string,
  c2: string,
  c3: string,
  isDarkAura = false
): GlowParameters {
  const base = GLOW_TIER_BASE_PARAMS[tier];
  return {
    cardInsetX: base.cardInsetX,
    cardInsetY: base.cardInsetY,
    shadow1: { ...base.shadow1, colorHex: c1 },
    shadow2: { ...base.shadow2, colorHex: c2 },
    shadow3: { ...base.shadow3, colorHex: c3 },
    innerRimOpacity: base.innerRimOpacity,
    isDarkAura,
  };
}

export const CARD_GLOWS: readonly CardGlowPreset[] = [
  // =========================================================================
  // TIER I — COMMON GLOWS (18: Solids & Tonal Gradients · Unpopular → Popular)
  // =========================================================================
  {
    id: "glow_common_white_fade",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "popular",
    name: "Common · Ivory to Ash (Light → Dark White)",
    shortKeyword: "whitefade",
    tagline: "Crisp pure-white inner halo fading smoothly through pearl silver into cool slate ash",
    gradientHexes: ["#FFFFFF", "#E2E8F0", "#94A3B8"],
    accentHex: "#F1F5F9",
    paletteSource: "Monochrome Light→Dark White",
    syncedFrames: ["Ivory Porcelain", "Sterling Silver", "Diamond Crown", "Seraph Tiara"],
    params: makeParams("common", "#FFFFFF", "#DCE4F0", "#7E8CA4"),
  },
  {
    id: "glow_common_black_fade",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "popular",
    name: "Common · Ash to Obsidian (Light → Dark Black)",
    shortKeyword: "blackfade",
    tagline: "Subtle gunmetal-ash rim darkening outward into matte obsidian shadow",
    gradientHexes: ["#9CA3AF", "#374151", "#050609"],
    accentHex: "#4B5563",
    paletteSource: "Monochrome Light→Dark Black",
    syncedFrames: ["Matte Obsidian", "Basalt Stone", "Corner Bracket", "Ink Lotus"],
    params: makeParams("common", "#B8C0CC", "#2A303C", "#040508", true),
  },
  {
    id: "glow_common_pure_white",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "popular",
    name: "Common · Pure Snow White",
    shortKeyword: "purewhite",
    tagline: "Clean, neutral solid pure-white gallery backlight with zero tint",
    gradientHexes: ["#FFFFFF"],
    accentHex: "#FFFFFF",
    paletteSource: "Solid Pure White (#FFFFFF)",
    syncedFrames: ["Ivory Porcelain", "Sterling Silver", "Clean Borderless"],
    params: makeParams("common", "#FFFFFF", "#F8FAFC", "#E2E8F0"),
  },
  {
    id: "glow_common_charcoal",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "classic",
    name: "Common · Matte Graphite Black",
    shortKeyword: "charcoal",
    tagline: "Solid smoked-charcoal edge shadow framing dark industrial steel borders",
    gradientHexes: ["#64748B", "#111318"],
    accentHex: "#272C36",
    paletteSource: "Solid Graphite Dark (#111318)",
    syncedFrames: ["Corner Bracket Slab", "Chiseled Basalt", "Matte Obsidian"],
    params: makeParams("common", "#8892A4", "#1B1F28", "#07080C", true),
  },
  {
    id: "glow_common_champagne",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "popular",
    name: "Common · Warm Brass Gold",
    shortKeyword: "brassgold",
    tagline: "Soft antique champagne-gold shimmer tuned for brushed brass & warm cedar moldings",
    gradientHexes: ["#FEF3E2", "#F4AE52", "#CA965C"],
    accentHex: "#F4AE52",
    paletteSource: "Color Hunt Gold Luxury (#FEF3E2 · #F4AE52 · #CA965C)",
    syncedFrames: ["Brushed 24k Brass", "Hinoki Cedar", "Patina Bronze"],
    params: makeParams("common", "#FFF5D6", "#F4AE52", "#B87D32"),
  },
  {
    id: "glow_common_crimson",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "popular",
    name: "Common · Vermilion Lacquer",
    shortKeyword: "vermilion",
    tagline: "Clean solid Japanese vermilion-red lacquer edge radiance",
    gradientHexes: ["#DC2626"],
    accentHex: "#DC2626",
    paletteSource: "Solid Vermilion Crimson (#DC2626)",
    syncedFrames: ["Vermilion Urushi", "Crimson Lacquer", "Bloodmoon Reliquary"],
    params: makeParams("common", "#FF6B6B", "#DC2626", "#991B1B"),
  },
  {
    id: "glow_common_cobalt",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "popular",
    name: "Common · Enamel Cobalt",
    shortKeyword: "cobaltglow",
    tagline: "Clear solid sapphire-cobalt rim glow paired cleanly with royal navy & glacial silver",
    gradientHexes: ["#3B82F6"],
    accentHex: "#3B82F6",
    paletteSource: "Solid Enamel Cobalt (#3B82F6)",
    syncedFrames: ["Midnight Enamel", "Indigo Pavilion", "Frost Seraph"],
    params: makeParams("common", "#93C5FD", "#3B82F6", "#1D4ED8"),
  },
  {
    id: "glow_common_teal",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "classic",
    name: "Common · Vintage Seafoam Teal",
    shortKeyword: "vintage_teal",
    tagline: "Balanced seafoam-to-deep-cyan glow matching oceanic teal & jade motifs",
    gradientHexes: ["#8CC7C4", "#31AAA9", "#2C687B"],
    accentHex: "#31AAA9",
    paletteSource: "Color Hunt Vintage Teal (#8CC7C4 · #31AAA9 · #2C687B)",
    syncedFrames: ["Abyssal Void Drift", "Jade Phoenix", "Opal Tide"],
    params: makeParams("common", "#A6EAE4", "#31AAA9", "#235768"),
  },
  {
    id: "glow_common_sakura",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "popular",
    name: "Common · Dusty Rose Sakura",
    shortKeyword: "sakuraglow",
    tagline: "Airy pastel sakura blossom halo softening into warm dusty rose",
    gradientHexes: ["#FFF1E4", "#FFD6DC", "#CB7087"],
    accentHex: "#F4A4B8",
    paletteSource: "Color Hunt Pastel Rose (#FFF1E4 · #FFD6DC · #CB7087)",
    syncedFrames: ["Sakura Plume", "Raven Sakura", "Rose-Gold Laurel"],
    params: makeParams("common", "#FFE4EC", "#F48FB1", "#AD4B68"),
  },
  {
    id: "glow_common_lavender",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "classic",
    name: "Common · Muted Wisteria",
    shortKeyword: "wisteriaglow",
    tagline: "Soft solid twilight wisteria-lilac radiance for moonlit dusk frames",
    gradientHexes: ["#B794D6"],
    accentHex: "#B794D6",
    paletteSource: "Solid Vintage Wisteria (#B794D6)",
    syncedFrames: ["Lilac Crescent", "Lumina Butterflies", "Twilight Pagoda"],
    params: makeParams("common", "#EDE0FF", "#B794D6", "#774D78"),
  },
  {
    id: "glow_common_terracotta",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "niche",
    name: "Common · Fired Terracotta",
    shortKeyword: "terracotta",
    tagline: "Rare earthy kiln-fired terracotta clay solid halo for warm vintage prints",
    gradientHexes: ["#D97757"],
    accentHex: "#D97757",
    paletteSource: "Color Hunt Earth Clay (#D97757)",
    syncedFrames: ["Carved Hinoki Cedar", "Patina Cast Bronze", "Brushed 24k Brass"],
    params: makeParams("common", "#F4A98C", "#D97757", "#9A432A"),
  },
  {
    id: "glow_common_olive_moss",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "niche",
    name: "Common · Antique Olive Moss",
    shortKeyword: "olivemoss",
    tagline: "Understated woodland lichen-to-moss gradient built for Ghibli & forest cards",
    gradientHexes: ["#C7D89E", "#849B52", "#465728"],
    accentHex: "#849B52",
    paletteSource: "Color Hunt Botanical Moss (#C7D89E · #849B52 · #465728)",
    syncedFrames: ["Carved Hinoki Cedar", "Patina Cast Bronze", "Jade Phoenix"],
    params: makeParams("common", "#DCF0B2", "#849B52", "#465728"),
  },
  {
    id: "glow_common_mustard",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "niche",
    name: "Common · Spiced Ochre Mustard",
    shortKeyword: "ochre",
    tagline: "Vintage antique mustard-ochre solid rim with warm parchment warmth",
    gradientHexes: ["#D4A017"],
    accentHex: "#D4A017",
    paletteSource: "Solid Vintage Ochre (#D4A017)",
    syncedFrames: ["Brushed 24k Brass", "Patina Bronze", "Sumi-e Brush"],
    params: makeParams("common", "#F7DA82", "#D4A017", "#8F6609"),
  },
  {
    id: "glow_common_celadon",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "niche",
    name: "Common · Porcelain Celadon",
    shortKeyword: "celadon",
    tagline: "Delicate solid pale-jade celadon glaze echoing Song-dynasty ceramics",
    gradientHexes: ["#9ED5C5"],
    accentHex: "#9ED5C5",
    paletteSource: "Solid Imperial Celadon (#9ED5C5)",
    syncedFrames: ["Ivory Porcelain", "Jade Phoenix", "Opal Tide"],
    params: makeParams("common", "#CFF2E8", "#9ED5C5", "#569686"),
  },
  {
    id: "glow_common_slate_blue",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "niche",
    name: "Common · Storm Slate Steel",
    shortKeyword: "steelblue",
    tagline: "Cool overcast pewter-to-slate gradient syncing cleanly with steel & basalt frames",
    gradientHexes: ["#CBD5E1", "#64748B", "#334155"],
    accentHex: "#64748B",
    paletteSource: "Color Hunt Storm Slate (#CBD5E1 · #64748B · #334155)",
    syncedFrames: ["Chiseled Basalt", "Corner Bracket Slab", "Sterling Silver"],
    params: makeParams("common", "#E2E8F0", "#64748B", "#334155"),
  },
  {
    id: "glow_common_apricot",
    tier: "common",
    tierLabel: "COMMON",
    kind: "gradient",
    popularity: "classic",
    name: "Common · Sunlit Apricot Cream",
    shortKeyword: "apricot",
    tagline: "Soft sunlit cream-peach fading warmly into toasted tangerine",
    gradientHexes: ["#FFF3D6", "#FDBA74", "#EA580C"],
    accentHex: "#FDBA74",
    paletteSource: "Color Hunt Pastel Peach (#FFF3D6 · #FDBA74 · #EA580C)",
    syncedFrames: ["Carved Hinoki Cedar", "Brushed 24k Brass", "Coral Sakura"],
    params: makeParams("common", "#FFF4DC", "#FDBA74", "#C2410C"),
  },
  {
    id: "glow_common_burgundy",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "niche",
    name: "Common · Aged Merlot Wine",
    shortKeyword: "merlot",
    tagline: "Moody solid dark-burgundy velvet edge glow for gothic crimson cards",
    gradientHexes: ["#9F1239"],
    accentHex: "#9F1239",
    paletteSource: "Solid Deep Merlot (#9F1239)",
    syncedFrames: ["Crimson Lacquer", "Bloodmoon Reliquary", "Night-Moth Pyre"],
    params: makeParams("common", "#E1446C", "#9F1239", "#500724"),
  },
  {
    id: "glow_common_periwinkle",
    tier: "common",
    tierLabel: "COMMON",
    kind: "solid",
    popularity: "classic",
    name: "Common · Soft Periwinkle Mist",
    shortKeyword: "periwinkle",
    tagline: "Dreamy solid pastel periwinkle-indigo rim suited for starlit & silver frames",
    gradientHexes: ["#A5B4FC"],
    accentHex: "#A5B4FC",
    paletteSource: "Solid Soft Periwinkle (#A5B4FC)",
    syncedFrames: ["Sterling Silver", "Lumina Butterflies", "Nocturne Sapphire"],
    params: makeParams("common", "#DCE2FF", "#A5B4FC", "#6366F1"),
  },

  // =========================================================================
  // TIER II — LEGENDARY GLOWS (18: Radiant Solids + Color Hunt Gradients)
  // =========================================================================
  {
    id: "glow_leg_alabaster_prism",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Celestial Alabaster (Light → Dark White)",
    shortKeyword: "alabaster",
    tagline: "Luminous diamond-white core cascading through ice-silver into deep steel-slate",
    gradientHexes: ["#FFFFFF", "#E0ECFF", "#64748B"],
    accentHex: "#E8F0FF",
    paletteSource: "Monochrome Light→Dark White (Radiant)",
    syncedFrames: ["Prismatic Diamond Crown", "Frost Seraph", "Glacial Mandala", "Glacier Twin-Wing"],
    params: makeParams("legendary", "#FFFFFF", "#D8E4F8", "#5E6E88"),
  },
  {
    id: "glow_leg_abyssal_ink",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Sumi-e Eclipse (Light → Dark Black)",
    shortKeyword: "sumieblack",
    tagline: "Crisp silver-ash halo rolling outward into dense hand-ground obsidian ink darkness",
    gradientHexes: ["#CBD5E1", "#334155", "#030407"],
    accentHex: "#334155",
    paletteSource: "Monochrome Light→Dark Black (Sumi-e)",
    syncedFrames: ["Toji Cybersigil", "Yuta Sumi-e Katana", "Sumi-e Ink Lotus", "Grand Sumi-e Brush"],
    params: makeParams("legendary", "#DCE3EE", "#2B3444", "#020306", true),
  },
  {
    id: "glow_leg_molten_gold",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Molten Amber Gold",
    shortKeyword: "moltengold",
    tagline: "High-intensity 24k solar gold gradient burning into rich molten bronze-amber",
    gradientHexes: ["#F9E6A8", "#F2A900", "#CC6F00"],
    accentHex: "#F2A900",
    paletteSource: "Color Hunt Gold Luxury (#F9E6A8 · #F2A900 · #CC6F00)",
    syncedFrames: ["Solar Valkyrie", "Baroque Monarch", "24k Eclipse Eye", "Gilded Shadow Wolf"],
    params: makeParams("legendary", "#FFF3C4", "#F5B526", "#C25E00"),
  },
  {
    id: "glow_leg_hellfire_rose",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Magenta Hellfire",
    shortKeyword: "hellfireglow",
    tagline: "Incandescent neon-pink to vivid magenta & deep space-violet flame gradient",
    gradientHexes: ["#FF467A", "#AB03A9", "#5003C0"],
    accentHex: "#E8289E",
    paletteSource: "Color Hunt Dark Neon (#FF467A · #AB03A9 · #5003C0)",
    syncedFrames: ["Magenta Hellfire Baroque", "Void-Plasma Briar", "Neon Prism Glitch"],
    params: makeParams("legendary", "#FF8AE2", "#E6229C", "#5E12C8"),
  },
  {
    id: "glow_leg_jade_mint",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Ghostfire Emerald",
    shortKeyword: "jademint",
    tagline: "Hyper-luminous #2DFFC4 emerald-mint optical glow fading into deep sanctuary teal",
    gradientHexes: ["#9EFCE6", "#2DFFC4", "#0F766E"],
    accentHex: "#2DFFC4",
    paletteSource: "Reference Optical Mint (#2DFFC4) × Color Hunt Teal (#31AAA9)",
    syncedFrames: ["Jade Phoenix Crest", "Kitsune Ghostfire Scroll", "Abyssal Void Drift"],
    params: makeParams("legendary", "#B4FFEC", "#2DFFC4", "#0D8A7B"),
  },
  {
    id: "glow_leg_frostfire",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Frostfire Rift",
    shortKeyword: "frostfireglow",
    tagline: "Dual-elemental glacial cyan clashing seamlessly into vivid crimson-violet plasma",
    gradientHexes: ["#38BDF8", "#C13383", "#E05454"],
    accentHex: "#C13383",
    paletteSource: "Color Hunt Retro Contrast (#38BDF8 · #C13383 · #E05454)",
    syncedFrames: ["Frostfire Elemental Vortex", "Prism Horizon Rift", "Midnight Clockwork Rose"],
    params: makeParams("legendary", "#7DD3FC", "#C9368C", "#E0444E"),
  },
  {
    id: "glow_leg_amethyst_bloom",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Royal Amethyst",
    shortKeyword: "amethystglow",
    tagline: "Crystalline orchid-violet luminescence blooming into deep royal indigo",
    gradientHexes: ["#F5D0FE", "#9333EA", "#443199"],
    accentHex: "#A855F7",
    paletteSource: "Color Hunt Retro Purple (#F5D0FE · #792CA2 · #443199)",
    syncedFrames: ["Amethyst Starlight Lotus", "Seraph Amethyst Wing", "Lilac Crescent"],
    params: makeParams("legendary", "#F5D0FE", "#A855F7", "#4A2EA8"),
  },
  {
    id: "glow_leg_coral_pearl",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "classic",
    name: "Legendary · Coral Sakura Pearl",
    shortKeyword: "coralpearl",
    tagline: "Warm sunlit peach-cream transitioning through plush coral sakura into rose-garnet",
    gradientHexes: ["#FFF0BE", "#FFB399", "#CB7087"],
    accentHex: "#FF9E8A",
    paletteSource: "Color Hunt Pastel Coral (#FFF0BE · #FFB399 · #CB7087)",
    syncedFrames: ["Coral Sakura & Pearl Plume", "Rose-Gold Crystal Laurel", "Night-Moth Pyre"],
    params: makeParams("legendary", "#FFF0CC", "#FFA38E", "#D1496E"),
  },
  {
    id: "glow_leg_electric_cyan",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "solid",
    popularity: "popular",
    name: "Legendary · Electric Cyber Cyan",
    shortKeyword: "cybercyan",
    tagline: "High-voltage solid neon cyan glow built for futuristic & icy blue portraits",
    gradientHexes: ["#00F0FF"],
    accentHex: "#00F0FF",
    paletteSource: "Solid Neon Cyan (#00F0FF)",
    syncedFrames: ["Neon Prism Glitch", "Frost Seraph", "Twin Qilin Azure Spirit"],
    params: makeParams("legendary", "#B8FDFF", "#00F0FF", "#0284C7"),
  },
  {
    id: "glow_leg_scarlet_flare",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "solid",
    popularity: "popular",
    name: "Legendary · Pure Scarlet Flare",
    shortKeyword: "scarletflare",
    tagline: "Razor-saturated solid crimson-scarlet blaze with dramatic dark-red depth",
    gradientHexes: ["#FF2A4B"],
    accentHex: "#FF2A4B",
    paletteSource: "Solid Scarlet Blaze (#FF2A4B)",
    syncedFrames: ["Bloodmoon Reliquary", "Bloodmoon Wisteria", "Crimson Eclipse Covenant"],
    params: makeParams("legendary", "#FF8FA0", "#FF2A4B", "#9F1239"),
  },
  {
    id: "glow_leg_copper_verdigris",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "niche",
    name: "Legendary · Copper Patina Verdigris",
    shortKeyword: "verdigris",
    tagline: "Uncommon oxidized copper-bronze blending into weathered oceanic verdigris teal",
    gradientHexes: ["#F4A261", "#2A9D8F", "#264653"],
    accentHex: "#2A9D8F",
    paletteSource: "Color Hunt Vintage Patina (#F4A261 · #2A9D8F · #264653)",
    syncedFrames: ["Patina Cast Bronze", "Imperial Peacock Deity", "Opal Tide"],
    params: makeParams("legendary", "#F8C496", "#2A9D8F", "#1E3C47"),
  },
  {
    id: "glow_leg_chartreuse_venom",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "niche",
    name: "Legendary · Acid Chartreuse Venom",
    shortKeyword: "chartreuse",
    tagline: "Rare electric lime-chartreuse radiance deepening into venomous forest moss",
    gradientHexes: ["#ECFCCB", "#A3E635", "#3F6212"],
    accentHex: "#A3E635",
    paletteSource: "Color Hunt Acid Lime (#ECFCCB · #A3E635 · #3F6212)",
    syncedFrames: ["Jade Phoenix Crest", "Void-Plasma Briar", "Neon Prism Glitch"],
    params: makeParams("legendary", "#F2FFD6", "#A3E635", "#4D7C0F"),
  },
  {
    id: "glow_leg_sunset_amber",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Dusk Tangerine Sunset",
    shortKeyword: "sunsetglow",
    tagline: "Warm golden-hour horizon sweeping from solar yellow through tangerine into crimson",
    gradientHexes: ["#FDE047", "#FB923C", "#E11D48"],
    accentHex: "#FB923C",
    paletteSource: "Color Hunt Sunset Dusk (#FDE047 · #FB923C · #E11D48)",
    syncedFrames: ["Solar Valkyrie", "Baroque Monarch", "Night-Moth Pyre"],
    params: makeParams("legendary", "#FEF08A", "#FB923C", "#E11D48"),
  },
  {
    id: "glow_leg_glacier_ice",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "popular",
    name: "Legendary · Polar Glacier Ice",
    shortKeyword: "glacierice",
    tagline: "Crystalline frost-white fading cleanly into Arctic sky blue & deep glacier cerulean",
    gradientHexes: ["#F0F9FF", "#7DD3FC", "#0284C7"],
    accentHex: "#7DD3FC",
    paletteSource: "Color Hunt Arctic Frost (#F0F9FF · #7DD3FC · #0284C7)",
    syncedFrames: ["Frosted Crystal Seraph", "Glacial Feather Halo", "Glacier Twin-Wing"],
    params: makeParams("legendary", "#F0F9FF", "#7DD3FC", "#0369A1"),
  },
  {
    id: "glow_leg_rose_quartz",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "solid",
    popularity: "popular",
    name: "Legendary · Luminous Rose Quartz",
    shortKeyword: "rosequartz",
    tagline: "Silky solid crystal-pink glow tailored for blossom, ribbon & celestial pastel cards",
    gradientHexes: ["#F472B6"],
    accentHex: "#F472B6",
    paletteSource: "Solid Crystal Rose (#F472B6)",
    syncedFrames: ["Coral Sakura Plume", "Lilac Crescent", "Rose-Gold Laurel"],
    params: makeParams("legendary", "#FBCFE8", "#F472B6", "#BE185D"),
  },
  {
    id: "glow_leg_sepia_velvet",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "niche",
    name: "Legendary · Antique Sepia Bronze",
    shortKeyword: "sepiagold",
    tagline: "Archival parchment-gold to dark espresso-bronze glow for classical museum portraits",
    gradientHexes: ["#F4DFBA", "#CA965C", "#5C3A21"],
    accentHex: "#CA965C",
    paletteSource: "Color Hunt Archival Sepia (#F4DFBA · #CA965C · #5C3A21)",
    syncedFrames: ["Brushed 24k Brass", "Patina Bronze", "Cathedral Crimson Shatter"],
    params: makeParams("legendary", "#F8EAD0", "#CA965C", "#5C3A21"),
  },
  {
    id: "glow_leg_plum_noir",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "gradient",
    popularity: "niche",
    name: "Legendary · Velvet Plum Noir",
    shortKeyword: "plumnoir",
    tagline: "Dark brooding lavender-orchid rim sinking into ultra-deep midnight plum",
    gradientHexes: ["#E9D5FF", "#7E22CE", "#2E1065"],
    accentHex: "#7E22CE",
    paletteSource: "Color Hunt Midnight Plum (#E9D5FF · #7E22CE · #2E1065)",
    syncedFrames: ["Void-Plasma Briar", "Midnight Clockwork Rose", "Twilight Pagoda"],
    params: makeParams("legendary", "#E9D5FF", "#7E22CE", "#2E1065"),
  },
  {
    id: "glow_leg_solar_lemon",
    tier: "legendary",
    tierLabel: "LEGENDARY",
    kind: "solid",
    popularity: "niche",
    name: "Legendary · Radiant Citrus Gold",
    shortKeyword: "solarlime",
    tagline: "Sharp solid electric-lemon yellow aura cutting cleanly through dark backdrops",
    gradientHexes: ["#FACC15"],
    accentHex: "#FACC15",
    paletteSource: "Solid Solar Citrus (#FACC15)",
    syncedFrames: ["Gilded Shadow Wolf", "24k Eclipse Eye", "Moonlit Indigo Pavilion"],
    params: makeParams("legendary", "#FEF9C3", "#FACC15", "#CA8A04"),
  },

  // =========================================================================
  // TIER III — MYTHIC GLOWS (18: Full 3-Layer Figma Volumetric Masterworks)
  // =========================================================================
  {
    id: "glow_myth_sovereign_white",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Sovereign Halo (Light → Dark White)",
    shortKeyword: "sovereignwhite",
    tagline: "Blinding 3-layer divine alabaster-white bloom stepping down through platinum to slate shadow",
    gradientHexes: ["#FFFFFF", "#F1F5F9", "#CBD5E1", "#475569"],
    accentHex: "#FFFFFF",
    paletteSource: "Figma 3-Layer Optical White (#FFFFFF → #CBD5E1 → #475569)",
    syncedFrames: ["Yin-Yang Ink Duality", "Prismatic Diamond Crown", "Nocturne Starwhale", "Seraph Twin-Wing"],
    params: makeParams("mythic", "#FFFFFF", "#E2EBF8", "#64748B"),
  },
  {
    id: "glow_myth_void_obsidian",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Sovereign Eclipse (Light → Dark Black)",
    shortKeyword: "voideclipse",
    tagline: "Razor-bright lunar corona edge swallowed by a colossal 3-layer pitch-obsidian void aura",
    gradientHexes: ["#F1F5F9", "#64748B", "#141722", "#000000"],
    accentHex: "#1E2433",
    paletteSource: "Figma 3-Layer Eclipse Black (#F1F5F9 → #475569 → #000000)",
    syncedFrames: ["Abyssal Cathedral [1/1]", "Toji Cybersigil", "Void Astral Impasto [1/1]", "Hannya [1/1]"],
    params: makeParams("mythic", "#EEF2FA", "#323A4E", "#000000", true),
  },
  {
    id: "glow_myth_crimson_eclipse",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Crimson Eclipse",
    shortKeyword: "crimsoneclipse",
    tagline: "Antique parchment-gold solar corona exploding into blood-crimson & charred maroon",
    gradientHexes: ["#F8E0A4", "#E62E2E", "#6C1A1A"],
    accentHex: "#E62E2E",
    paletteSource: "Color Hunt Tarot Crimson (#F8E0A4 · #DB1A1A · #6C1A1A)",
    syncedFrames: ["Crimson Eclipse Covenant", "Bloodmoon Wisteria", "Cathedral Crimson Shatter [1/1]", "Opera Dragon"],
    params: makeParams("mythic", "#FFE6A8", "#E62E2E", "#7A1216"),
  },
  {
    id: "glow_myth_imperial_dunhuang",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Dunhuang 24k & Jade",
    shortKeyword: "dunhuang",
    tagline: "Hammered 24k gold-leaf radiance woven with emerald peacock-jade & imperial crimson",
    gradientHexes: ["#F9E6A8", "#F2A900", "#31AAA9", "#A82020"],
    accentHex: "#F5B82E",
    paletteSource: "Color Hunt Imperial Gold & Teal (#F9E6A8 · #F2A900 · #31AAA9)",
    syncedFrames: ["Imperial Peacock Deity", "Twin Qilin Molten Gold", "Obsidian Lotus & Molten Gold"],
    params: makeParams("mythic", "#FFF0B8", "#F4AD1E", "#199E96"),
  },
  {
    id: "glow_myth_kitsune_bi",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Kitsunebi Ghostfire",
    shortKeyword: "kitsunebi",
    tagline: "Spectral seafoam-jade ghostfire core colliding with vermilion foxfire & sumi ink",
    gradientHexes: ["#A4FAD8", "#2DFFC4", "#E0382E"],
    accentHex: "#54F6C6",
    paletteSource: "Color Hunt Spirit Jade & Crimson (#8CC7C4 · #2DFFC4 · #DB1A1A)",
    syncedFrames: ["Kitsune Ghostfire Scroll", "Nine-Tails Iridescence [1/1]", "Grand Sumi-e Brush"],
    params: makeParams("mythic", "#B8FFE4", "#2DFFC4", "#DC2B2B"),
  },
  {
    id: "glow_myth_abyssal_drift",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "classic",
    name: "Mythic · Abyssal Biolume",
    shortKeyword: "abyssalglow",
    tagline: "Bioluminescent cyan-teal void currents sparked with starlight gold & deep trench indigo",
    gradientHexes: ["#67E8F9", "#31AAA9", "#FFD51E", "#1E3A5F"],
    accentHex: "#48D8E4",
    paletteSource: "Color Hunt Deep Teal & Gold (#67E8F9 · #31AAA9 · #FFD51E)",
    syncedFrames: ["Abyssal Void Drift", "Twin Qilin Azure Spirit", "Opal Tide"],
    params: makeParams("mythic", "#9AF4FF", "#28B8C8", "#184E7A"),
  },
  {
    id: "glow_myth_astral_chrono",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Astral Chronosphere",
    shortKeyword: "chronoglow",
    tagline: "Luminous pearl-sky & royal ultramarine tide crowned with celestial clockwork gold",
    gradientHexes: ["#E0F2FE", "#4E78F8", "#F3B33E"],
    accentHex: "#5E8EFF",
    paletteSource: "Color Hunt Astral Cobalt & Gold (#E0F2FE · #4E78F8 · #F3B33E)",
    syncedFrames: ["Astral Chronosphere Tide", "Celestial Weaver & Moons", "Nocturne Sapphire", "Eclipse Katana [1/1]"],
    params: makeParams("mythic", "#E6F4FF", "#4E82FF", "#E8AE38"),
  },
  {
    id: "glow_myth_starwhale_nebula",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Starwhale Nocturne",
    shortKeyword: "starwhaleglow",
    tagline: "Ethereal silver-lavender nebula bloom surging through cosmic neon-violet & stardust gold",
    gradientHexes: ["#F5F3FF", "#C084FC", "#8C0DCE", "#330072"],
    accentHex: "#B874FF",
    paletteSource: "Color Hunt Cosmic Violet (#F5F3FF · #C084FC · #8C0DCE · #330072)",
    syncedFrames: ["Nocturne Starwhale Astrolabe", "Monarch Nebula Butterfly [1/1]", "Eclipse Abyss & Seraph [1/1]"],
    params: makeParams("mythic", "#F6EEFF", "#B464FF", "#5012A8"),
  },
  {
    id: "glow_myth_aurora_borealis",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Aurora Borealis",
    shortKeyword: "aurora",
    tagline: "Shimmering northern-lights curtain flowing from arctic emerald through sky cyan to violet",
    gradientHexes: ["#6EE7B7", "#38BDF8", "#A855F7"],
    accentHex: "#38BDF8",
    paletteSource: "Color Hunt Northern Aurora (#6EE7B7 · #38BDF8 · #A855F7)",
    syncedFrames: ["Celestial Weaver & Moons", "Opal Tide", "Prism Horizon Rift [1/1]"],
    params: makeParams("mythic", "#A7F3D0", "#38BDF8", "#9333EA"),
  },
  {
    id: "glow_myth_holo_prism",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Prismatic Iridescence",
    shortKeyword: "holoprism",
    tagline: "Full-spectrum holographic foil rainbow refracting pastel rose, gold, cyan & orchid",
    gradientHexes: ["#FDA4AF", "#FDE047", "#67E8F9", "#C084FC"],
    accentHex: "#F472B6",
    paletteSource: "Color Hunt Holo Rainbow (#FDA4AF · #FDE047 · #67E8F9 · #C084FC)",
    syncedFrames: ["Prismatic Diamond Crown", "Nine-Tails Iridescence [1/1]", "Monarch Nebula [1/1]"],
    params: makeParams("mythic", "#FFF0F6", "#67E8F9", "#C084FC"),
  },
  {
    id: "glow_myth_pure_divine_gold",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "solid",
    popularity: "popular",
    name: "Mythic · Pure 24k Divine Gold",
    shortKeyword: "divinegold",
    tagline: "Unrivaled solid sovereign 24k bullion gold bloom radiating pure imperial prestige",
    gradientHexes: ["#FFD54F"],
    accentHex: "#FFD54F",
    paletteSource: "Solid Sovereign 24k Gold (#FFD54F)",
    syncedFrames: ["24k Eclipse Eye", "Baroque Monarch", "Twin Qilin Molten Gold"],
    params: makeParams("mythic", "#FFF8D4", "#FFD54F", "#B45309"),
  },
  {
    id: "glow_myth_blood_velvet",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "solid",
    popularity: "popular",
    name: "Mythic · Pure Bloodmoon Crimson",
    shortKeyword: "bloodvelvet",
    tagline: "Sovereign solid bloodmoon-crimson volumetric bloom pulsing with gothic drama",
    gradientHexes: ["#E11D48"],
    accentHex: "#E11D48",
    paletteSource: "Solid Bloodmoon Crimson (#E11D48)",
    syncedFrames: ["Cathedral Crimson Shatter [1/1]", "Bloodmoon Wisteria", "Imperial Opera Dragon"],
    params: makeParams("mythic", "#FF8FA8", "#E11D48", "#881337"),
  },
  {
    id: "glow_myth_cyber_overdrive",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "popular",
    name: "Mythic · Cyberpunk Overdrive",
    shortKeyword: "cyberdrive",
    tagline: "Hyper-vivid Color Hunt neon-gold, hot-pink & electric-cyan arcade overdrive bloom",
    gradientHexes: ["#FFD51E", "#FF467A", "#00F0FF"],
    accentHex: "#FF467A",
    paletteSource: "Color Hunt Cyber Neon (#FFD51E · #FF467A · #00F0FF)",
    syncedFrames: ["Neon Prism Glitch", "Prism Horizon Rift [1/1]", "Magenta Hellfire"],
    params: makeParams("mythic", "#FFF099", "#FF467A", "#00D8F5"),
  },
  {
    id: "glow_myth_sunken_emerald",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "niche",
    name: "Mythic · Sunken Forest Emerald",
    shortKeyword: "sunkenjade",
    tagline: "Deep ancient-forest jade-emerald bloom descending into pitch-green sanctuary shadow",
    gradientHexes: ["#A7F3D0", "#10B981", "#064E3B"],
    accentHex: "#10B981",
    paletteSource: "Color Hunt Deep Emerald (#A7F3D0 · #10B981 · #064E3B)",
    syncedFrames: ["Jade Phoenix Crest", "Imperial Peacock Deity", "Abyssal Void Drift"],
    params: makeParams("mythic", "#C6FBE2", "#10B981", "#065F46"),
  },
  {
    id: "glow_myth_burnt_saffron",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "niche",
    name: "Mythic · Imperial Burnt Saffron",
    shortKeyword: "saffronember",
    tagline: "Rare blazing saffron-gold fading through ember-orange into charred chestnut wood",
    gradientHexes: ["#FEF08A", "#F97316", "#7C2D12"],
    accentHex: "#F97316",
    paletteSource: "Color Hunt Saffron Ember (#FEF08A · #F97316 · #7C2D12)",
    syncedFrames: ["Imperial Urushi", "Grand Sumi-e Brush", "Obsidian Lotus & Molten Gold"],
    params: makeParams("mythic", "#FEF08A", "#F97316", "#9A3412"),
  },
  {
    id: "glow_myth_opal_mirage",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "classic",
    name: "Mythic · Opalescent Pearl Mirage",
    shortKeyword: "opalmirage",
    tagline: "Ethereal mother-of-pearl sheen drifting through pastel sky, rose mist & soft champagne",
    gradientHexes: ["#FDF2F8", "#BAE6FD", "#DDD6FE", "#FEF3C7"],
    accentHex: "#E0E7FF",
    paletteSource: "Color Hunt Mother-of-Pearl (#FDF2F8 · #BAE6FD · #DDD6FE · #FEF3C7)",
    syncedFrames: ["Iridescent Opal Tide", "Pearl Angel Wings", "Twin Qilin Gilded Mist"],
    params: makeParams("mythic", "#FFFFFF", "#BAE6FD", "#DDD6FE"),
  },
  {
    id: "glow_myth_obsidian_gild",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "classic",
    name: "Mythic · Obsidian Kintsugi Gold",
    shortKeyword: "obsidiangold",
    tagline: "Razor-crisp 24k kintsugi gold core halo eclipsed by a deep obsidian-black void aura",
    gradientHexes: ["#FFE694", "#B45309", "#090A0F"],
    accentHex: "#D99B26",
    paletteSource: "Kintsugi Gold-to-Obsidian (#FFE694 → #B45309 → #090A0F)",
    syncedFrames: ["Obsidian Lotus & Molten Gold", "Imperial Urushi", "Abyssal Cathedral [1/1]"],
    params: makeParams("mythic", "#FFE694", "#6B3808", "#020305", true),
  },
  {
    id: "glow_myth_toxic_abyss",
    tier: "mythic",
    tierLabel: "MYTHIC",
    kind: "gradient",
    popularity: "niche",
    name: "Mythic · Bioluminescent Venom",
    shortKeyword: "toxicabyss",
    tagline: "Uncommon toxic lime-emerald core clashing dramatically into abyssal ultraviolet shadow",
    gradientHexes: ["#D9F99D", "#22C55E", "#581C87"],
    accentHex: "#22C55E",
    paletteSource: "Color Hunt Venom Contrast (#D9F99D · #22C55E · #581C87)",
    syncedFrames: ["Void-Plasma Briar", "Kitsune Ghostfire Scroll", "Toji Cybersigil"],
    params: makeParams("mythic", "#ECFCCB", "#22C55E", "#6B21A8"),
  },
];

const CARD_GLOW_MAP: Readonly<Record<string, CardGlowPreset>> = Object.fromEntries(
  CARD_GLOWS.map((g) => [g.id, g])
);

export function isCardGlowAuraId(id: string): id is CardGlowId {
  return id in CARD_GLOW_MAP;
}

export function getCardGlowById(id: string): CardGlowPreset | null {
  return CARD_GLOW_MAP[id] ?? null;
}

export function getCardGlowsByTier(tier: GlowTier): CardGlowPreset[] {
  return CARD_GLOWS.filter((g) => g.tier === tier);
}

export interface MysticDyeRollResult {
  glow: CardGlowPreset;
  tierChancePct: Record<GlowTier, number>;
}

/**
 * Dynamic scarcity roll for Mystic Dye (Gem-exclusive Optical Card Glows):
 * - Tier weights: Common 62%, Legendary 28%, Mythic 10% (dynamically tightened as Mythic glows circulate globally)
 * - Within each tier, unpopular/niche hues roll slightly more freely while fan-favorite Mythic hues remain prized.
 */
export function rollRandomMysticDyeGlow(
  globalGlowCirculation: Readonly<Record<string, number>> = {},
  randomFn: () => number = Math.random
): MysticDyeRollResult {
  const tierBaseWeight: Record<GlowTier, number> = {
    common: 62,
    legendary: 28,
    mythic: 10,
  };
  const popMultiplier: Record<GlowPopularityBand, number> = {
    niche: 1.18,
    classic: 1.0,
    popular: 0.88,
  };

  const entries: Array<{ glow: CardGlowPreset; weight: number }> = [];
  const tierTotals: Record<GlowTier, number> = { common: 0, legendary: 0, mythic: 0 };

  for (const tier of ["common", "legendary", "mythic"] as const) {
    const list = getCardGlowsByTier(tier);
    const perItemBase = tierBaseWeight[tier] / Math.max(1, list.length);
    for (const glow of list) {
      const circ = Math.max(0, globalGlowCirculation[glow.id] ?? 0);
      const scarcityFactor =
        tier === "mythic"
          ? Math.max(0.35, 1 / (1 + circ * 0.12))
          : tier === "legendary"
            ? Math.max(0.55, 1 / (1 + circ * 0.06))
            : 1.0;
      const w = Math.max(0.05, perItemBase * popMultiplier[glow.popularity] * scarcityFactor);
      entries.push({ glow, weight: w });
      tierTotals[tier] += w;
    }
  }

  const totalW = tierTotals.common + tierTotals.legendary + tierTotals.mythic;
  const tierChancePct: Record<GlowTier, number> = {
    common: Number(((tierTotals.common / totalW) * 100).toFixed(1)),
    legendary: Number(((tierTotals.legendary / totalW) * 100).toFixed(1)),
    mythic: Number(((tierTotals.mythic / totalW) * 100).toFixed(1)),
  };

  const rawRoll = Math.max(0, Math.min(0.9999999, randomFn())) * totalW;
  let acc = 0;
  let chosen = entries[entries.length - 1].glow;
  for (const item of entries) {
    acc += item.weight;
    if (rawRoll <= acc) {
      chosen = item.glow;
      break;
    }
  }

  return { glow: chosen, tierChancePct };
}

/**
 * Generates an exact CSS box-shadow string matching the Figma 3-layer optical bloom
 * & Adjust Glow Parameters reference for Web Workshop cards and documentation.
 */
export function buildGlowCssBoxShadow(glow: CardGlowPreset): string {
  const { shadow1, shadow2, shadow3 } = glow.params;
  const toRgba = (hex: string, alpha: number): string => {
    const clean = hex.replace("#", "");
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
  };
  return [
    `0px 0px ${shadow1.blur}px ${shadow1.spread}px ${toRgba(shadow1.colorHex, shadow1.opacity)}`,
    `0px 0px ${shadow2.blur}px ${shadow2.spread}px ${toRgba(shadow2.colorHex, shadow2.opacity)}`,
    `0px 0px ${shadow3.blur}px ${shadow3.spread}px ${toRgba(shadow3.colorHex, shadow3.opacity)}`,
  ].join(", ");
}

/**
 * Maps every one of Kagera's 66 existing frames to its most visually synchronized Card Glow!
 */
export function getRecommendedGlowForFrame(frameId: FrameId): CardGlowId {
  switch (frameId) {
    // Classic / Common frames
    case "common_silver":
    case "cls_sterling_filigree":
    case "cls_ivory_porcelain":
      return "glow_common_white_fade";
    case "glitch_crt":
    case "arcade_cabinet":
    case "cls_slate_stone":
      return "glow_common_black_fade";
    case "retro_rpg":
    case "pixel_shrine":
    case "cls_aged_bronze_rivet":
      return "glow_common_champagne";
    case "cls_crimson_lacquer":
      return "glow_common_crimson";
    case "cls_cobalt_enamel":
      return "glow_common_cobalt";

    // Legendary frames
    case "sig_yuta":
    case "leg_ink_lotus":
      return "glow_leg_abyssal_ink";
    case "leg_diamond_sovereign":
    case "leg_seraph_tiara":
    case "leg_frost_seraph":
    case "leg_glacial_mandala":
      return "glow_leg_alabaster_prism";
    case "leg_magenta_hellfire":
    case "leg_void_briar":
    case "leg_prism_glitch":
      return "glow_leg_hellfire_rose";
    case "leg_jade_phoenix":
    case "leg_opal_tide":
      return "glow_leg_jade_mint";
    case "leg_gilded_fenrir":
      return "glow_leg_molten_gold";
    case "leg_sakura_plume":
    case "leg_valkyrie_laurel":
      return "glow_leg_coral_pearl";
    case "leg_frostfire_ring":
      return "glow_leg_frostfire";
    case "leg_amethyst_lotus":
    case "leg_lilac_crescent":
    case "leg_lumina_butterflies":
      return "glow_leg_amethyst_bloom";
    case "leg_indigo_pavilion":
      return "glow_common_cobalt";

    // Crown Mythic & 1/1 Sovereign frames
    case "sig_toji":
    case "exp_void_cathedral_1of1":
    case "lim_void_canvas_vortex":
    case "exp_hannya_ravens_1of1":
      return "glow_myth_void_obsidian";
    case "myth_yinyang_siren":
    case "col_seraph_twinwing":
      return "glow_myth_sovereign_white";
    case "myth_crimson_covenant":
    case "myth_bloodmoon_wisteria":
    case "myth_opera_dragon":
    case "col_nocturne_bloodmoon":
    case "lim_crimson_cathedral_shatter":
    case "exp_nightmoth_pyre":
    case "exp_raven_sakura":
      return "glow_myth_crimson_eclipse";
    case "myth_gilded_mahakala":
    case "myth_obsidian_lotus":
    case "myth_qilin_obsidian_gold":
    case "myth_qilin_gilded_mist":
    case "col_twilight_urushi":
    case "col_seraph_valkyrie":
    case "col_baroque_monarch":
    case "exp_golden_eclipse_eye":
      return "glow_myth_imperial_dunhuang";
    case "myth_kitsune_ghostfire":
    case "myth_sumie_brush":
    case "lim_kitsune_iridescent_shrine":
      return "glow_myth_kitsune_bi";
    case "myth_abyssal_drift":
    case "myth_qilin_azure_spirit":
      return "glow_myth_abyssal_drift";
    case "myth_astral_chronosphere":
    case "col_nocturne_sapphire":
    case "exp_celestial_weaver":
    case "exp_eclipse_katana_1of1":
    case "lim_prism_horizon_rift":
      return "glow_myth_astral_chrono";
    case "myth_nocturne_starwhale":
    case "col_twilight_pagoda":
    case "col_seraph_amethyst":
    case "lim_midnight_clockwork_rose":
    case "lim_eclipse_duality_sovereign":
    case "exp_monarch_nebula_1of1":
    case "lim_arcane_jinx":
      return "glow_myth_starwhale_nebula";
    default:
      return "glow_common_white_fade";
  }
}

export interface GlowCanvasContextLike {
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  clip(): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  globalAlpha: number;
  globalCompositeOperation: string;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  filter?: string;
}

function traceRoundedBox(
  ctx: GlowCanvasContextLike,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function makeDiagonalGradient(
  ctx: GlowCanvasContextLike,
  x: number,
  y: number,
  w: number,
  h: number,
  hexes: readonly string[]
): CanvasGradient {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  if (hexes.length === 1) {
    grad.addColorStop(0, hexes[0]);
    grad.addColorStop(1, hexes[0]);
    return grad;
  }
  for (let i = 0; i < hexes.length; i++) {
    grad.addColorStop(i / (hexes.length - 1), hexes[i]);
  }
  return grad;
}

/**
 * Renders a 600x840 collector card suspended inside a TRUE 3-layer exponential optical glow
 * (Shadow 3 volumetric bloom -> Shadow 2 radiant spread -> Shadow 1 crisp core rim)
 * with authentic solid & multi-stop Color Hunt gradients + synchronized inner frame illumination!
 */
export function composeCardWithOpticalGlow(
  outCtx: GlowCanvasContextLike,
  cardSource: unknown,
  glow: CardGlowPreset,
  canvasW: number,
  canvasH: number,
  cardRadius = 22
): void {
  const { cardInsetX, cardInsetY, shadow1, shadow2, shadow3, innerRimOpacity, isDarkAura } =
    glow.params;

  const cardX = cardInsetX;
  const cardY = cardInsetY;
  const cardW = canvasW - cardInsetX * 2;
  const cardH = canvasH - cardInsetY * 2;
  const scaledRadius = Math.max(12, Math.round(cardRadius * (cardW / canvasW)));

  outCtx.save();
  outCtx.clearRect(0, 0, canvasW, canvasH);

  const drawHaloLayer = (
    layer: GlowShadowLayer,
    hexStops: readonly string[],
    boostBlurScale = 1.0
  ) => {
    const sp = layer.spread;
    const lx = cardX - sp;
    const ly = cardY - sp;
    const lw = cardW + sp * 2;
    const lh = cardH + sp * 2;
    const lr = scaledRadius + Math.round(sp * 0.7);
    const blurPx = Math.max(1, Math.round(layer.blur * boostBlurScale));

    outCtx.save();
    outCtx.globalAlpha = layer.opacity;
    outCtx.filter = `blur(${blurPx}px)`;
    traceRoundedBox(outCtx, lx, ly, lw, lh, lr);
    outCtx.fillStyle = makeDiagonalGradient(outCtx, lx, ly, lw, lh, hexStops);
    outCtx.fill();
    outCtx.filter = "none";
    outCtx.restore();
  };

  if (isDarkAura) {
    drawHaloLayer(
      { ...shadow3, opacity: Math.min(0.9, shadow3.opacity * 1.45) },
      [shadow3.colorHex, "#000000"],
      0.58
    );
    drawHaloLayer(
      { ...shadow2, opacity: Math.min(0.95, shadow2.opacity * 1.15) },
      [shadow2.colorHex, shadow3.colorHex],
      0.54
    );
    drawHaloLayer(shadow1, [shadow1.colorHex, shadow2.colorHex], 0.5);
  } else {
    const outerStops =
      glow.gradientHexes.length >= 2
        ? glow.gradientHexes.slice(1)
        : [shadow3.colorHex];
    drawHaloLayer(shadow3, outerStops, 0.52);
    drawHaloLayer(shadow2, glow.gradientHexes, 0.52);
    drawHaloLayer(shadow1, [shadow1.colorHex, glow.gradientHexes[0]], 0.48);
  }

  outCtx.save();
  traceRoundedBox(outCtx, cardX, cardY, cardW, cardH, scaledRadius);
  outCtx.clip();
  outCtx.drawImage(cardSource, cardX, cardY, cardW, cardH);

  outCtx.globalCompositeOperation = isDarkAura ? "source-over" : "screen";
  outCtx.globalAlpha = innerRimOpacity;
  traceRoundedBox(outCtx, cardX + 2, cardY + 2, cardW - 4, cardH - 4, scaledRadius - 1);
  outCtx.strokeStyle = makeDiagonalGradient(
    outCtx,
    cardX,
    cardY,
    cardW,
    cardH,
    glow.gradientHexes
  );
  outCtx.lineWidth = glow.tier === "mythic" ? 10 : glow.tier === "legendary" ? 7.5 : 5;
  outCtx.stroke();
  outCtx.restore();

  outCtx.save();
  outCtx.globalAlpha = isDarkAura ? 0.72 : glow.tier === "mythic" ? 0.88 : 0.68;
  traceRoundedBox(outCtx, cardX, cardY, cardW, cardH, scaledRadius);
  outCtx.strokeStyle = makeDiagonalGradient(
    outCtx,
    cardX,
    cardY,
    cardW,
    cardH,
    [shadow1.colorHex, shadow2.colorHex]
  );
  outCtx.lineWidth = glow.tier === "mythic" ? 2.2 : 1.5;
  outCtx.stroke();
  outCtx.restore();

  outCtx.restore();
}

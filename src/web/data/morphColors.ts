export type MorphRarity = "default" | "standard" | "rare" | "super_rare";
export type MorphColorStyle = "solid" | "gradient";

export interface ColorHuntMorphDef {
  id: string;
  name: string;
  rarity: MorphRarity;
  style: MorphColorStyle;
  category: string;
  /** Primary Color Hunt hex stop(s): 1 stop for pure solid, 2-3 stops for smooth Color Hunt gradient. */
  stops: readonly [string, ...string[]];
  /** Precomputed UI / rendering harmony tokens */
  outline: string;
  shadow: string;
  mid: string;
  highlight: string;
  accent: string;
  edgeTint: string;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [Number.isNaN(r) ? 180 : r, Number.isNaN(g) ? 180 : g, Number.isNaN(b) ? 180 : b];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function makeMorph(
  id: string,
  name: string,
  rarity: MorphRarity,
  category: string,
  stops: readonly [string, ...string[]]
): ColorHuntMorphDef {
  const primary = stops[0].toUpperCase();
  const secondary = (stops[1] ?? stops[0]).toUpperCase();
  const style: MorphColorStyle = stops.length === 1 ? "solid" : "gradient";

  const outline = mixHex(primary, "#07080D", 0.84);
  const shadow = mixHex(secondary, "#0D0E14", 0.44);
  const mid = primary;
  const highlight = mixHex(primary, "#FFFFFF", 0.48);
  const accent = mixHex(secondary, "#FFFFFF", 0.72);
  const [r, g, b] = parseHexRgb(primary);
  const edgeTint = `rgba(${r}, ${g}, ${b}, 0.22)`;

  return {
    id,
    name,
    rarity,
    style,
    category,
    stops: stops.map((s) => s.toUpperCase()) as [string, ...string[]],
    outline,
    shadow,
    mid,
    highlight,
    accent,
    edgeTint,
  };
}

/**
 * Curated KAGERA Color Morph catalog inspired by Color Hunt (https://colorhunt.co).
 * - Super Rare (0.10% each = 1 in 1,000 rolls): Pure Solid Black & Pure Solid White
 * - Rare Collector Palettes (~19.8%): High-demand sleek gradients & vivid collector tones
 * - Standard Color Hunt Palettes (~80.0%): 90+ authentic Color Hunt solids & 2-tone palettes
 */
export const COLOR_HUNT_MORPHS: readonly ColorHuntMorphDef[] = [
  // --- DEFAULT (Unmorphed / Free Reset) ---
  {
    id: "default_silver",
    name: "Silver Matte",
    rarity: "default",
    style: "solid",
    category: "Default",
    stops: ["#B6C0D2"],
    outline: "#11141C",
    shadow: "#646E80",
    mid: "#B6C0D2",
    highlight: "#EEF2F9",
    accent: "#FFFFFF",
    edgeTint: "rgba(182, 192, 210, 0.08)",
  },

  // --- SUPER RARE MONOCHROME GRAILS (0.10% each = 1 in 1,000 rolls!) ---
  {
    id: "pure_black",
    name: "Pure Solid Black",
    rarity: "super_rare",
    style: "solid",
    category: "Monochrome",
    stops: ["#050507"],
    outline: "#040406",
    shadow: "#0B0B0F",
    mid: "#050507",
    highlight: "#3A3C46",
    accent: "#D8DCE6",
    edgeTint: "rgba(10, 10, 14, 0.34)",
  },
  {
    id: "pure_white",
    name: "Pure Solid White",
    rarity: "super_rare",
    style: "solid",
    category: "Monochrome",
    stops: ["#FFFFFF"],
    outline: "#181B22",
    shadow: "#D8DEE8",
    mid: "#FFFFFF",
    highlight: "#FFFFFF",
    accent: "#FFFFFF",
    edgeTint: "rgba(255, 255, 255, 0.28)",
  },

  // --- RARE COLLECTOR PALETTES (~19.8% roll weight) ---
  // Legacy IDs preserved for existing cards in SQLite
  makeMorph("void_gold", "Champagne Foil", "rare", "Gold", ["#F6C95E", "#C98D26"]),
  makeMorph("cyber_neon", "Cobalt Cyan", "rare", "Neon", ["#3CE2FF", "#1D68D8"]),
  makeMorph("crimson_blood", "Crimson Ink", "rare", "Dark", ["#F03E54", "#8B1429"]),
  makeMorph("pastel_sakura", "Blush Sakura", "rare", "Pastel", ["#FFB7D5", "#E878AF"]),
  makeMorph("gameboy_classic", "Jade Celadon", "rare", "Nature", ["#4ADBA9", "#1E7F62"]),

  // Curated High-Demand Color Hunt Rare Solids & Gradients
  makeMorph("ch_obsidian_violet", "Obsidian Violet", "rare", "Dark", ["#7C3AED", "#2E1065"]),
  makeMorph("ch_rose_gold", "Rose Gold Silk", "rare", "Gold", ["#F7B2AD", "#CE7B75"]),
  makeMorph("ch_electric_indigo", "Electric Indigo", "rare", "Neon", ["#6366F1", "#312E81"]),
  makeMorph("ch_arctic_ice", "Arctic Glacier", "rare", "Cold", ["#A5F3FC", "#38BDF8"]),
  makeMorph("ch_blood_orchid", "Blood Orchid", "rare", "Dark", ["#E11D48", "#4C0519"]),
  makeMorph("ch_aurora_mint", "Aurora Mint", "rare", "Neon", ["#34D399", "#06B6D4"]),
  makeMorph("ch_sunset_mirage", "Sunset Mirage", "rare", "Sunset", ["#FF6B6B", "#FFD93D"]),
  makeMorph("ch_neon_magenta", "Neon Magenta", "rare", "Neon", ["#FF2E93", "#8E2DE2"]),
  makeMorph("ch_royal_amethyst", "Royal Amethyst", "rare", "Dark", ["#A855F7", "#4C1D95"]),
  makeMorph("ch_sakura_dawn", "Sakura Dawn", "rare", "Pastel", ["#FFC6D9", "#A6B1E1"]),
  makeMorph("ch_emerald_sovereign", "Emerald Crown", "rare", "Nature", ["#10B981", "#065F46"]),
  makeMorph("ch_solar_amber", "Solar Amber", "rare", "Warm", ["#F59E0B", "#B45309"]),
  makeMorph("ch_midnight_sapphire", "Midnight Sapphire", "rare", "Cold", ["#2563EB", "#0F172A"]),
  makeMorph("ch_velvet_ruby", "Velvet Ruby", "rare", "Dark", ["#BE123C"]),
  makeMorph("ch_lavender_haze", "Lavender Haze", "rare", "Pastel", ["#C4B5FD", "#818CF8"]),
  makeMorph("ch_peach_sorbet", "Peach Sorbet", "rare", "Pastel", ["#FDBA74", "#FB7185"]),
  makeMorph("ch_ice_lilac", "Ice Lilac", "rare", "Pastel", ["#E0C3FC", "#8EC5FC"]),
  makeMorph("ch_crimson_dusk", "Crimson Dusk", "rare", "Sunset", ["#F43F5E", "#6D28D9"]),
  makeMorph("ch_ocean_pulse", "Ocean Pulse", "rare", "Cold", ["#00B4D8", "#023E8A"]),
  makeMorph("ch_golden_honey", "Golden Honey", "rare", "Gold", ["#FDE047", "#D97706"]),
  makeMorph("ch_cyber_lime", "Cyber Lime", "rare", "Neon", ["#A3E635", "#16A34A"]),

  // --- STANDARD COLOR HUNT PALETTES (~80.0% roll weight) ---
  // Pastel (Color Hunt Pastel collection)
  makeMorph("ch_cotton_candy", "Cotton Candy", "standard", "Pastel", ["#F9D5E5"]),
  makeMorph("ch_baby_blue", "Powder Sky", "standard", "Pastel", ["#AEE2FF"]),
  makeMorph("ch_mint_cream", "Mint Cream", "standard", "Pastel", ["#B8F2E6"]),
  makeMorph("ch_buttercream", "Buttercream", "standard", "Pastel", ["#FFF3B0"]),
  makeMorph("ch_lilac_mist", "Lilac Mist", "standard", "Pastel", ["#DCD6F7"]),
  makeMorph("ch_soft_peach", "Soft Peach", "standard", "Pastel", ["#FFD6BA"]),
  makeMorph("ch_rosewater", "Rosewater", "standard", "Pastel", ["#F4ACB7"]),
  makeMorph("ch_periwinkle", "Periwinkle", "standard", "Pastel", ["#A6B1E1"]),
  makeMorph("ch_matcha_milk", "Matcha Milk", "standard", "Pastel", ["#C7E8CA"]),
  makeMorph("ch_apricot_cream", "Apricot Cream", "standard", "Pastel", ["#FBC4AB"]),
  makeMorph("ch_pale_aqua", "Pale Aqua", "standard", "Pastel", ["#99E1D9"]),
  makeMorph("ch_blush_cloud", "Blush Cloud", "standard", "Pastel", ["#F7CAD0", "#FF99AC"]),
  makeMorph("ch_sky_sorbet", "Sky Sorbet", "standard", "Pastel", ["#BDE0FE", "#CDB4DB"]),
  makeMorph("ch_lemon_mint", "Lemon Mint", "standard", "Pastel", ["#E9F5DB", "#B5C99A"]),
  makeMorph("ch_pastel_berry", "Pastel Berry", "standard", "Pastel", ["#FFAFCC", "#A2D2FF"]),
  makeMorph("ch_vanilla_rose", "Vanilla Rose", "standard", "Pastel", ["#FDE2E4", "#FAD2E1"]),

  // Vibrant & Neon (Color Hunt Neon / Pop)
  makeMorph("ch_hyper_pink", "Hyper Pink", "standard", "Vibrant", ["#FF4D8D"]),
  makeMorph("ch_tangerine_pop", "Tangerine Pop", "standard", "Vibrant", ["#FF7B00"]),
  makeMorph("ch_electric_teal", "Electric Teal", "standard", "Vibrant", ["#00D2D3"]),
  makeMorph("ch_berry_punch", "Berry Punch", "standard", "Vibrant", ["#D90429"]),
  makeMorph("ch_flamingo_coral", "Flamingo Coral", "standard", "Vibrant", ["#FF6B6B"]),
  makeMorph("ch_cobalt_spark", "Cobalt Spark", "standard", "Vibrant", ["#3A86FF"]),
  makeMorph("ch_mango_tango", "Mango Tango", "standard", "Vibrant", ["#FFB703"]),
  makeMorph("ch_laser_violet", "Laser Violet", "standard", "Vibrant", ["#8338EC"]),
  makeMorph("ch_acid_mint", "Acid Mint", "standard", "Vibrant", ["#2EC4B6"]),
  makeMorph("ch_cherry_fizz", "Cherry Fizz", "standard", "Vibrant", ["#E63946"]),
  makeMorph("ch_turquoise_wave", "Turquoise Wave", "standard", "Vibrant", ["#06D6A0"]),
  makeMorph("ch_citrus_burst", "Citrus Burst", "standard", "Vibrant", ["#FF9F1C", "#FFBF69"]),
  makeMorph("ch_synth_sunset", "Synth Sunset", "standard", "Vibrant", ["#FF006E", "#FFBE0B"]),
  makeMorph("ch_tropical_reef", "Tropical Reef", "standard", "Vibrant", ["#00F5D4", "#00BBF9"]),
  makeMorph("ch_ultraviolet_pop", "Ultraviolet Pop", "standard", "Vibrant", ["#9B5DE5", "#F15BB5"]),

  // Vintage & Retro (Color Hunt Vintage / Retro)
  makeMorph("ch_terracotta", "Terracotta", "standard", "Vintage", ["#E07A5F"]),
  makeMorph("ch_dusty_rose", "Dusty Rose", "standard", "Vintage", ["#C97C86"]),
  makeMorph("ch_sage_leaf", "Sage Leaf", "standard", "Vintage", ["#81B29A"]),
  makeMorph("ch_mustard_ochre", "Mustard Ochre", "standard", "Vintage", ["#DDA15E"]),
  makeMorph("ch_warm_sand", "Warm Sand", "standard", "Vintage", ["#E6CCB2"]),
  makeMorph("ch_faded_denim", "Faded Denim", "standard", "Vintage", ["#5C7AEA"]),
  makeMorph("ch_burnt_sienna", "Burnt Sienna", "standard", "Vintage", ["#BC6C25"]),
  makeMorph("ch_olive_moss", "Olive Moss", "standard", "Vintage", ["#606C38"]),
  makeMorph("ch_antique_cream", "Antique Cream", "standard", "Vintage", ["#F2E8CF"]),
  makeMorph("ch_clay_blush", "Clay Blush", "standard", "Vintage", ["#D4A373"]),
  makeMorph("ch_retro_coral", "Retro Coral", "standard", "Vintage", ["#F28482"]),
  makeMorph("ch_slate_teal", "Slate Teal", "standard", "Vintage", ["#457B9D"]),
  makeMorph("ch_muted_plum", "Muted Plum", "standard", "Vintage", ["#6D597A"]),
  makeMorph("ch_autumn_rust", "Autumn Rust", "standard", "Vintage", ["#B56576", "#E56B6F"]),
  makeMorph("ch_vintage_paper", "Vintage Paper", "standard", "Vintage", ["#E9C46A", "#F4A261"]),
  makeMorph("ch_nordic_fjord", "Nordic Fjord", "standard", "Vintage", ["#3D5A80", "#98C1D9"]),

  // Dark & Moody (Color Hunt Dark / Night)
  makeMorph("ch_deep_navy", "Deep Navy", "standard", "Dark", ["#1B263B"]),
  makeMorph("ch_charcoal_slate", "Charcoal Slate", "standard", "Dark", ["#334155"]),
  makeMorph("ch_forest_pine", "Forest Pine", "standard", "Dark", ["#1B4332"]),
  makeMorph("ch_espresso_roast", "Espresso Roast", "standard", "Dark", ["#3C2A21"]),
  makeMorph("ch_plum_shadow", "Plum Shadow", "standard", "Dark", ["#3B185F"]),
  makeMorph("ch_petrol_blue", "Petrol Blue", "standard", "Dark", ["#0F4C75"]),
  makeMorph("ch_wine_noir", "Wine Noir", "standard", "Dark", ["#590D22"]),
  makeMorph("ch_deep_teal", "Deep Teal", "standard", "Dark", ["#115E59"]),
  makeMorph("ch_storm_indigo", "Storm Indigo", "standard", "Dark", ["#312E81"]),
  makeMorph("ch_smoked_cedar", "Smoked Cedar", "standard", "Dark", ["#5C3D2E"]),
  makeMorph("ch_dark_maroon", "Dark Maroon", "standard", "Dark", ["#6B1D2F"]),
  makeMorph("ch_night_ocean", "Night Ocean", "standard", "Dark", ["#16213E", "#0F3460"]),
  makeMorph("ch_shadow_emerald", "Shadow Emerald", "standard", "Dark", ["#0B3954", "#087E8B"]),
  makeMorph("ch_abyssal_plum", "Abyssal Plum", "standard", "Dark", ["#240046", "#5A189A"]),
  makeMorph("ch_iron_steel", "Iron Steel", "standard", "Dark", ["#2B2D42", "#5C677D"]),

  // Cold & Ocean (Color Hunt Cold)
  makeMorph("ch_cerulean", "Cerulean", "standard", "Cold", ["#0077B6"]),
  makeMorph("ch_steel_mist", "Steel Mist", "standard", "Cold", ["#778DA9"]),
  makeMorph("ch_seafoam", "Seafoam", "standard", "Cold", ["#64DFDF"]),
  makeMorph("ch_deep_lagoon", "Deep Lagoon", "standard", "Cold", ["#0096C7"]),
  makeMorph("ch_glacier_blue", "Glacier Blue", "standard", "Cold", ["#48CAE4"]),
  makeMorph("ch_frost_lilac", "Frost Lilac", "standard", "Cold", ["#9381FF"]),
  makeMorph("ch_harbor_teal", "Harbor Teal", "standard", "Cold", ["#2A9D8F"]),
  makeMorph("ch_cool_mint", "Cool Mint", "standard", "Cold", ["#52B788"]),
  makeMorph("ch_ocean_twilight", "Ocean Twilight", "standard", "Cold", ["#0077B6", "#90E0EF"]),
  makeMorph("ch_arctic_mist", "Arctic Mist", "standard", "Cold", ["#5390D9", "#72EFDD"]),

  // Warm & Sunset (Color Hunt Warm / Sunset)
  makeMorph("ch_coral_reef", "Coral Reef", "standard", "Warm", ["#FF758F"]),
  makeMorph("ch_amber_glow", "Amber Glow", "standard", "Warm", ["#F4A261"]),
  makeMorph("ch_rust_copper", "Rust Copper", "standard", "Warm", ["#C8553D"]),
  makeMorph("ch_peach_fuzz", "Peach Fuzz", "standard", "Warm", ["#FF9E7D"]),
  makeMorph("ch_cinnamon_spice", "Cinnamon Spice", "standard", "Warm", ["#9C6644"]),
  makeMorph("ch_marigold", "Marigold", "standard", "Warm", ["#F77F00"]),
  makeMorph("ch_sunset_coral", "Sunset Coral", "standard", "Warm", ["#FF595E", "#FF924C"]),
  makeMorph("ch_honey_dusk", "Honey Dusk", "standard", "Warm", ["#F6BD60", "#F28482"]),
  makeMorph("ch_rose_terracotta", "Rose Terracotta", "standard", "Warm", ["#E29578", "#B56576"]),

  // Earth & Botanical (Color Hunt Earth / Nature)
  makeMorph("ch_moss_green", "Moss Green", "standard", "Earth", ["#588157"]),
  makeMorph("ch_sand_dune", "Sand Dune", "standard", "Earth", ["#DDB892"]),
  makeMorph("ch_walnut_bark", "Walnut Bark", "standard", "Earth", ["#7F5539"]),
  makeMorph("ch_eucalyptus", "Eucalyptus", "standard", "Earth", ["#74C69D"]),
  makeMorph("ch_pebble_gray", "Pebble Gray", "standard", "Earth", ["#8D99AE"]),
  makeMorph("ch_bamboo_leaf", "Bamboo Leaf", "standard", "Earth", ["#90A955"]),
  makeMorph("ch_stone_fog", "Stone Fog", "standard", "Earth", ["#A8B2C1"]),
  makeMorph("ch_pine_mist", "Pine Mist", "standard", "Earth", ["#386641", "#A7C957"]),
  makeMorph("ch_desert_clay", "Desert Clay", "standard", "Earth", ["#CB997E", "#FFE8D6"]),
  makeMorph("ch_berry_dusk", "Berry Dusk", "standard", "Earth", ["#7209B7", "#F72585"]),
];

export const ROLLABLE_SUPER_RARE_MORPHS = COLOR_HUNT_MORPHS.filter((m) => m.rarity === "super_rare");
export const ROLLABLE_RARE_MORPHS = COLOR_HUNT_MORPHS.filter((m) => m.rarity === "rare");
export const ROLLABLE_STANDARD_MORPHS = COLOR_HUNT_MORPHS.filter((m) => m.rarity === "standard");

/**
 * Weighted random Color Hunt Morph roller:
 * - 0.20% Super Rare (0.10% Pure Solid Black, 0.10% Pure Solid White — 1 in 1,000 each!)
 * - 19.80% Rare Collector Palettes
 * - 80.00% Standard Color Hunt Palettes
 */
export function rollRandomColorHuntMorph(
  excludeId?: string | null,
  randomFn: () => number = Math.random
): ColorHuntMorphDef {
  const r = randomFn();
  let pool: readonly ColorHuntMorphDef[];
  if (r < 0.002) {
    pool = ROLLABLE_SUPER_RARE_MORPHS;
  } else if (r < 0.2) {
    pool = ROLLABLE_RARE_MORPHS;
  } else {
    pool = ROLLABLE_STANDARD_MORPHS;
  }

  const filtered = excludeId && pool.length > 1 ? pool.filter((m) => m.id !== excludeId) : pool;
  const pickIdx = Math.min(filtered.length - 1, Math.floor(randomFn() * filtered.length));
  return filtered[pickIdx] ?? pool[0];
}

export function formatMorphHexSummary(morph: ColorHuntMorphDef): string {
  if (morph.stops.length === 1) {
    return `\`${morph.stops[0]}\``;
  }
  return morph.stops.map((hex) => `\`${hex}\``).join(" → ");
}

export function formatMorphRarityBadge(rarity: MorphRarity): string {
  switch (rarity) {
    case "super_rare":
      return "✦ SUPER RARE · 0.10%";
    case "rare":
      return "◆ Rare";
    case "standard":
      return "Color Hunt";
    default:
      return "Default";
  }
}

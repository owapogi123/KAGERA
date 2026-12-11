import type { MorphPalette } from "../data/cosmetics";

export type DyeTier = "standard" | "mystic";

export interface DyeInstance {
  id: string;
  ownerId: string;
  hexColor: string;
  secondaryHex: string | null;
  tier: DyeTier;
  name: string;
  rarityLabel: string;
  equippedCardCode: string | null;
  createdAt: number;
}

export interface RolledDyeSpec {
  hexColor: string;
  secondaryHex: string | null;
  tier: DyeTier;
  name: string;
  rarityLabel: string;
}

export function normalizeHexColor(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, "").toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(cleaned)) return null;
  return `#${cleaned}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHexColor(hex) ?? "#9CA6BC";
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, "0").toUpperCase())
      .join("")
  );
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) {
    return { h: 0, s: 0, l };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return { h: (h * 60) % 360, s, l };
}

export function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}

export function classifyDyeColor(
  hexColor: string,
  tier: DyeTier
): { name: string; rarityLabel: string } {
  const { r, g, b } = hexToRgb(hexColor);
  const { h, s, l } = rgbToHsl(r, g, b);

  // Karuta-style ultra-rare pure color checks
  if (r >= 242 && g >= 242 && b >= 242) {
    return { name: "Pure White", rarityLabel: "Ultra Pure" };
  }
  if (r <= 18 && g <= 18 && b <= 18) {
    return { name: "Pure Black", rarityLabel: "Ultra Pure" };
  }
  if (r >= 235 && g <= 28 && b <= 28) {
    return { name: "True Crimson", rarityLabel: "Pure Pigment" };
  }
  if (r <= 28 && g <= 36 && b >= 235) {
    return { name: "True Cobalt", rarityLabel: "Pure Pigment" };
  }
  if (r <= 36 && g >= 230 && b <= 48) {
    return { name: "True Emerald", rarityLabel: "Pure Pigment" };
  }
  if (r >= 235 && g >= 200 && b <= 45) {
    return { name: "Imperial Gold", rarityLabel: "Pure Pigment" };
  }
  if (r >= 225 && g <= 60 && b >= 210) {
    return { name: "Pure Magenta", rarityLabel: "Pure Pigment" };
  }
  if (r <= 40 && g >= 225 && b >= 225) {
    return { name: "True Cyan", rarityLabel: "Pure Pigment" };
  }

  let family = "Ash";
  if (s < 0.12) {
    if (l > 0.78) family = "Ivory";
    else if (l < 0.25) family = "Obsidian";
    else family = "Slate";
  } else if (h < 15 || h >= 345) {
    family = l > 0.65 ? "Rose" : "Crimson";
  } else if (h < 40) {
    family = l > 0.62 ? "Peach" : "Amber";
  } else if (h < 68) {
    family = l > 0.65 ? "Champagne" : "Gold";
  } else if (h < 150) {
    family = l > 0.62 ? "Mint" : "Jade";
  } else if (h < 200) {
    family = l > 0.62 ? "Ice" : "Teal";
  } else if (h < 250) {
    family = l > 0.62 ? "Sky" : "Sapphire";
  } else if (h < 295) {
    family = l > 0.62 ? "Lavender" : "Violet";
  } else {
    family = l > 0.62 ? "Sakura" : "Orchid";
  }

  const prefix =
    tier === "mystic"
      ? "Mystic"
      : l > 0.72
      ? "Pastel"
      : l < 0.28
      ? "Deep"
      : s > 0.78
      ? "Vivid"
      : "Muted";

  const rarityLabel =
    tier === "mystic"
      ? "Mystic Glow"
      : s > 0.85 && l >= 0.4 && l <= 0.65
      ? "High Saturation"
      : l >= 0.84 || l <= 0.14
      ? "Rare Tone"
      : "Standard";

  return { name: `${prefix} ${family}`, rarityLabel };
}

export function rollRandomDye(
  tier: DyeTier,
  randomFn: () => number = Math.random
): RolledDyeSpec {
  const randByte = () => Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * 256);
  const hexColor = rgbToHex(randByte(), randByte(), randByte());

  let secondaryHex: string | null = null;
  if (tier === "mystic") {
    // Generate a distinct complementary/harmonized glow partner color
    const r2 = randByte();
    const g2 = randByte();
    const b2 = randByte();
    secondaryHex = rgbToHex(r2, g2, b2);
  }

  const { name, rarityLabel } = classifyDyeColor(hexColor, tier);
  return {
    hexColor,
    secondaryHex,
    tier,
    name,
    rarityLabel,
  };
}

/**
 * Derives a high-contrast collector card MorphPalette from a real equipped hex dye.
 * Works identically in browser (pixelRenderer.ts) and Node canvas (src/render.ts).
 */
export function buildPaletteFromDyeHex(
  hexColor: string,
  secondaryHex?: string | null,
  tier: DyeTier = "standard"
): MorphPalette {
  const primary = normalizeHexColor(hexColor) ?? "#B6C0D2";
  const secondary = secondaryHex ? normalizeHexColor(secondaryHex) ?? primary : primary;
  const { r, g, b } = hexToRgb(primary);
  const { l } = rgbToHsl(r, g, b);

  const outline = mixHex(primary, "#090B10", 0.85);
  const shadow = l < 0.2 ? mixHex(primary, "#3D4457", 0.4) : mixHex(primary, "#11141E", 0.45);
  const mid = primary;
  const highlight =
    tier === "mystic"
      ? mixHex(secondary, "#FFFFFF", 0.35)
      : l > 0.82
      ? mixHex(primary, "#FFFFFF", 0.45)
      : mixHex(primary, "#FFFFFF", 0.42);
  const accent = tier === "mystic" ? secondary : mixHex(primary, "#FFFFFF", 0.65);

  const tintRgb = hexToRgb(tier === "mystic" ? mixHex(primary, secondary, 0.5) : primary);
  const edgeTint = `rgba(${tintRgb.r}, ${tintRgb.g}, ${tintRgb.b}, ${
    tier === "mystic" ? "0.24" : "0.17"
  })`;

  return {
    // Use non-default id so drawMatteCardstockAndVignette renders the custom dye edge wash
    id: "cyber_neon",
    name: tier === "mystic" ? `Mystic ${primary}` : `Dye ${primary}`,
    outline,
    shadow,
    mid,
    highlight,
    accent,
    edgeTint,
  };
}

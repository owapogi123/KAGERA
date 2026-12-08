export type BgScene =
  | "void_sky"
  | "moon_shrine"
  | "crimson_domain"
  | "indigo_mist"
  | "starry_meadow"
  | "sunset_city"
  | "blood_moon"
  | "storm_grid"
  | "wall_dusk"
  | "shadow_dungeon"
  | "cherry_dusk"
  | "eclipse_cliff";

export interface CharacterDef {
  id: string;
  name: string;
  shortName: string;
  series: string;
  baseWishlists: number;
  /** Default real 2D illustration path, or empty string when unassigned (renders minimalist card back) */
  portraitUrl: string;
  bgScene: BgScene;
  bgColors: [string, string, string]; // top, mid, accent
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: "gojo",
    name: "Satoru Gojo",
    shortName: "SATORU GOJO",
    series: "Jujutsu Kaisen",
    baseWishlists: 24,
    portraitUrl: "/portraits/gojo.png",
    bgScene: "void_sky",
    bgColors: ["#0E1630", "#1E3060", "#42E8FF"],
  },
  {
    id: "frieren",
    name: "Frieren",
    shortName: "FRIEREN",
    series: "Beyond Journey's End",
    baseWishlists: 21,
    portraitUrl: "/portraits/frieren.png",
    bgScene: "starry_meadow",
    bgColors: ["#14203B", "#263B5E", "#7BE8B4"],
  },
  {
    id: "levi",
    name: "Levi Ackerman",
    shortName: "LEVI ACKERMAN",
    series: "Attack on Titan",
    baseWishlists: 19,
    portraitUrl: "/portraits/levi.webp",
    bgScene: "wall_dusk",
    bgColors: ["#232230", "#473D4A", "#D99268"],
  },
  {
    id: "makima",
    name: "Makima",
    shortName: "MAKIMA",
    series: "Chainsaw Man",
    baseWishlists: 18,
    portraitUrl: "/portraits/makima.png",
    bgScene: "blood_moon",
    bgColors: ["#240E18", "#4A1826", "#E0505A"],
  },
  {
    id: "toji",
    name: "Toji Fushiguro",
    shortName: "TOJI FUSHIGURO",
    series: "Jujutsu Kaisen",
    baseWishlists: 16,
    portraitUrl: "/portraits/toji.jpg",
    bgScene: "moon_shrine",
    bgColors: ["#141A29", "#26334A", "#93B0D4"],
  },
  {
    id: "killua",
    name: "Killua Zoldyck",
    shortName: "KILLUA ZOLDYCK",
    series: "Hunter x Hunter",
    baseWishlists: 15,
    portraitUrl: "/portraits/killua.jpg",
    bgScene: "storm_grid",
    bgColors: ["#0D1833", "#1A3263", "#59E3FF"],
  },
  {
    id: "sukuna",
    name: "Ryomen Sukuna",
    shortName: "RYOMEN SUKUNA",
    series: "Jujutsu Kaisen",
    baseWishlists: 14,
    portraitUrl: "/portraits/sukuna.png",
    bgScene: "crimson_domain",
    bgColors: ["#21080E", "#4D111C", "#FF4A4A"],
  },
  {
    id: "jinwoo",
    name: "Sung Jinwoo",
    shortName: "SUNG JINWOO",
    series: "Solo Leveling",
    baseWishlists: 22,
    portraitUrl: "/portraits/jinwoo.webp",
    bgScene: "shadow_dungeon",
    bgColors: ["#110E24", "#251E4A", "#8C5EFF"],
  },
  {
    id: "yuta",
    name: "Yuta Okkotsu",
    shortName: "YUTA OKKOTSU",
    series: "Jujutsu Kaisen",
    baseWishlists: 11,
    portraitUrl: "/portraits/yuta.jpg",
    bgScene: "indigo_mist",
    bgColors: ["#13162B", "#262D54", "#6CE0E8"],
  },
  {
    id: "zerotwo",
    name: "Zero Two",
    shortName: "ZERO TWO",
    series: "Darling in the Franxx",
    baseWishlists: 17,
    portraitUrl: "/portraits/zerotwo.png",
    bgScene: "cherry_dusk",
    bgColors: ["#2E1529", "#5C2847", "#FFA3C2"],
  },
  {
    id: "denji",
    name: "Denji",
    shortName: "DENJI",
    series: "Chainsaw Man",
    baseWishlists: 9,
    portraitUrl: "/portraits/denji.png",
    bgScene: "sunset_city",
    bgColors: ["#2E1918", "#6B3026", "#FF933B"],
  },
  {
    id: "guts",
    name: "Guts",
    shortName: "GUTS",
    series: "Berserk",
    baseWishlists: 16,
    portraitUrl: "/portraits/guts.png",
    bgScene: "eclipse_cliff",
    bgColors: ["#1C0A0E", "#421418", "#E0513A"],
  },
];

export function getCharacterById(id: string): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export function getCharacterMonogram(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

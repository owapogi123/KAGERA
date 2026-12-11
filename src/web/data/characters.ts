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

export interface LimitedEditionMeta {
  /** Edition label shown on the card in place of stars & print (e.g. "December 2026") */
  editionLabel: string;
  /** Short badge label (e.g. "LIMITED") */
  badge: string;
  /** Inclusive UTC start timestamp of the limited claim window */
  startsAt: number;
  /** Exclusive UTC end timestamp of the limited claim window */
  endsAt: number;
  /** Hide star quality and print number everywhere on the card & embeds */
  hideStarsAndPrint: boolean;
}

export interface CharacterDef {
  id: string;
  name: string;
  shortName: string;
  series: string;
  /** Default real 2D illustration path, or empty string when unassigned (renders minimalist card back) */
  portraitUrl: string;
  bgScene: BgScene;
  bgColors: [string, string, string]; // top, mid, accent
  /** Optional limited-time event metadata (no stars, no print number, edition date plaque) */
  limitedEdition?: LimitedEditionMeta;
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: "gojo",
    name: "Satoru Gojo",
    shortName: "SATORU GOJO",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/gojo.png",
    bgScene: "void_sky",
    bgColors: ["#0E1630", "#1E3060", "#42E8FF"],
  },
  {
    id: "frieren",
    name: "Frieren",
    shortName: "FRIEREN",
    series: "Beyond Journey's End",
    portraitUrl: "/portraits/frieren.png",
    bgScene: "starry_meadow",
    bgColors: ["#14203B", "#263B5E", "#7BE8B4"],
  },
  {
    id: "levi",
    name: "Levi Ackerman",
    shortName: "LEVI ACKERMAN",
    series: "Attack on Titan",
    portraitUrl: "/portraits/levi.webp",
    bgScene: "wall_dusk",
    bgColors: ["#232230", "#473D4A", "#D99268"],
  },
  {
    id: "makima",
    name: "Makima",
    shortName: "MAKIMA",
    series: "Chainsaw Man",
    portraitUrl: "/portraits/makima.png",
    bgScene: "blood_moon",
    bgColors: ["#240E18", "#4A1826", "#E0505A"],
  },
  {
    id: "toji",
    name: "Toji Fushiguro",
    shortName: "TOJI FUSHIGURO",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/toji.jpg",
    bgScene: "moon_shrine",
    bgColors: ["#141A29", "#26334A", "#93B0D4"],
  },
  {
    id: "killua",
    name: "Killua Zoldyck",
    shortName: "KILLUA ZOLDYCK",
    series: "Hunter x Hunter",
    portraitUrl: "/portraits/killua.jpg",
    bgScene: "storm_grid",
    bgColors: ["#0D1833", "#1A3263", "#59E3FF"],
  },
  {
    id: "sukuna",
    name: "Ryomen Sukuna",
    shortName: "RYOMEN SUKUNA",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/sukuna.png",
    bgScene: "crimson_domain",
    bgColors: ["#21080E", "#4D111C", "#FF4A4A"],
  },
  {
    id: "jinwoo",
    name: "Sung Jinwoo",
    shortName: "SUNG JINWOO",
    series: "Solo Leveling",
    portraitUrl: "/portraits/jinwoo.webp",
    bgScene: "shadow_dungeon",
    bgColors: ["#110E24", "#251E4A", "#8C5EFF"],
  },
  {
    id: "yuta",
    name: "Yuta Okkotsu",
    shortName: "YUTA OKKOTSU",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/yuta.jpg",
    bgScene: "indigo_mist",
    bgColors: ["#13162B", "#262D54", "#6CE0E8"],
  },
  {
    id: "zerotwo",
    name: "Zero Two",
    shortName: "ZERO TWO",
    series: "Darling in the Franxx",
    portraitUrl: "/portraits/zerotwo.png",
    bgScene: "cherry_dusk",
    bgColors: ["#2E1529", "#5C2847", "#FFA3C2"],
  },
  {
    id: "denji",
    name: "Denji",
    shortName: "DENJI",
    series: "Chainsaw Man",
    portraitUrl: "/portraits/denji.png",
    bgScene: "sunset_city",
    bgColors: ["#2E1918", "#6B3026", "#FF933B"],
  },
  {
    id: "guts",
    name: "Guts",
    shortName: "GUTS",
    series: "Berserk",
    portraitUrl: "/portraits/guts.png",
    bgScene: "eclipse_cliff",
    bgColors: ["#1C0A0E", "#421418", "#E0513A"],
  },
];

export const KAGERA_DEC_2026_ID = "kagera_dec_2026";

export const LIMITED_CHARACTERS: CharacterDef[] = [
  {
    id: KAGERA_DEC_2026_ID,
    name: "KAGERA",
    shortName: "KAGERA",
    series: "Limited Time Edition",
    portraitUrl: "/assets/aistudio/kagera-logo-2d-1024_2c20016c.png",
    bgScene: "crimson_domain",
    bgColors: ["#07080C", "#120B12", "#E03A4E"],
    limitedEdition: {
      editionLabel: "December 2026",
      badge: "LIMITED",
      startsAt: Date.UTC(2026, 11, 1, 0, 0, 0),
      endsAt: Date.UTC(2027, 0, 1, 0, 0, 0),
      hideStarsAndPrint: true,
    },
  },
];

export const ALL_CHARACTERS: CharacterDef[] = [...CHARACTERS, ...LIMITED_CHARACTERS];

export function getCharacterById(id: string): CharacterDef {
  return ALL_CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export function getLimitedCharacterById(id: string): CharacterDef | null {
  return LIMITED_CHARACTERS.find((c) => c.id === id) ?? null;
}

export function isLimitedEditionCharacter(charOrId: string | CharacterDef): boolean {
  const char = typeof charOrId === "string" ? getCharacterById(charOrId) : charOrId;
  return Boolean(char.limitedEdition);
}

export function isLimitedEditionActive(
  char: CharacterDef,
  now: number = Date.now()
): boolean {
  if (!char.limitedEdition) return false;
  return now >= char.limitedEdition.startsAt && now < char.limitedEdition.endsAt;
}

export function getCharacterMonogram(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

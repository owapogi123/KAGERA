import { CHARACTERS } from "./characters";

const STANDARD_ROSTER_COUNT = CHARACTERS.filter((c) => !c.limitedEdition).length;

export interface EventBannerDef {
  id: string;
  name: string;
  tagline: string;
  accentHex: string;
  featuredCharacterIds: readonly string[];
  featuredRatePerSlot: number;
}

export const PITY_SOFT_START = 12;
export const PITY_HARD_GUARANTEE = 20;
export const PITY_SOFT_STEP_BONUS = 0.06;

export const EVENT_BANNERS: readonly EventBannerDef[] = [
  {
    id: "standard",
    name: "Standard Archive",
    tagline: `All ${STANDARD_ROSTER_COUNT.toLocaleString("en-US")} characters across Anime, Manga, Manhwa, Manhua, Ghibli & Comics via 5-tier Popularity Drop Rates (5% Chase · 11% Popular · 20% Moderate · 28% Unpopular · 36% Obscure).`,
    accentHex: "#EFECE4",
    featuredCharacterIds: [],
    featuredRatePerSlot: 0,
  },
  {
    id: "sovereign_reliquary",
    name: "Sovereign Reliquary",
    tagline: "45% featured rate-up for 18 Ghibli, Anime, Manga & Manhwa icons matched to 1/1 Sovereign Frames.",
    accentHex: "#C084FC",
    featuredCharacterIds: [
      "ciel",
      "vanitas",
      "howl",
      "alucard",
      "kaneki",
      "raizel",
      "dokja",
      "violet",
      "gilgamesh",
      "haku",
      "baam",
      "mob",
      "musashi",
      "joonghyuk",
      "kaonashi",
      "kusuriuri",
      "sesshomaru",
      "san",
    ],
    featuredRatePerSlot: 0.45,
  },
  {
    id: "cursed_shibuya",
    name: "Cursed Domain: Shibuya",
    tagline: "45% featured rate-up for Jujutsu Kaisen sorcerers & curses.",
    accentHex: "#D91B24",
    featuredCharacterIds: [
      "gojo",
      "toji",
      "sukuna",
      "yuta",
      "megumi",
      "yuji",
      "nobara",
      "nanami",
      "geto",
      "choso",
    ],
    featuredRatePerSlot: 0.45,
  },
  {
    id: "shadow_monarch",
    name: "Shadow Monarch Awakening",
    tagline: "45% featured rate-up for Solo Leveling & Hunter × Hunter icons.",
    accentHex: "#8C5EFF",
    featuredCharacterIds: [
      "jinwoo",
      "chahaein",
      "igris",
      "beru",
      "killua",
      "gon",
      "kurapika",
      "hisoka",
      "chrollo",
    ],
    featuredRatePerSlot: 0.45,
  },
  {
    id: "crimson_contracts",
    name: "Crimson Contracts",
    tagline: "45% featured rate-up for Chainsaw Man, Zero Two, Death Note & Code Geass.",
    accentHex: "#F43F5E",
    featuredCharacterIds: [
      "makima",
      "denji",
      "power",
      "aki",
      "reze",
      "kishibe",
      "zerotwo",
      "light",
      "lawliet",
      "lelouch",
    ],
    featuredRatePerSlot: 0.45,
  },
  {
    id: "blade_and_eclipse",
    name: "Blade & Eclipse",
    tagline: "45% featured rate-up for Berserk, Attack on Titan, Bleach, One Piece & Demon Slayer.",
    accentHex: "#F5C84C",
    featuredCharacterIds: [
      "guts",
      "griffith",
      "levi",
      "eren",
      "mikasa",
      "zoro",
      "shanks",
      "ichigo",
      "aizen",
      "ulquiorra",
      "tanjiro",
      "rengoku",
      "thorfinn",
    ],
    featuredRatePerSlot: 0.45,
  },
  {
    id: "multiverse_comics",
    name: "Multiverse Comics",
    tagline: "45% featured rate-up for iconic Marvel, DC, Dark Horse & Image Comics legends.",
    accentHex: "#38BDF8",
    featuredCharacterIds: [
      "cm_batman",
      "cm_deadpool",
      "cm_iron_man",
      "cm_doctor_doom",
      "cm_daredevil",
      "cm_hellboy",
      "cm_flash",
      "cm_harley_quinn",
      "cm_captain_america",
      "cm_ghost_rider",
    ],
    featuredRatePerSlot: 0.45,
  },
];

export function getEventBannerById(id?: string | null): EventBannerDef {
  if (!id) return EVENT_BANNERS[0];
  return EVENT_BANNERS.find((b) => b.id === id) ?? EVENT_BANNERS[0];
}

export function computeEffectiveFiveStarPityChance(pityDropsSince5Star: number): {
  guaranteed: boolean;
  extraBonusChance: number;
} {
  const safeCount = Math.max(0, Math.floor(pityDropsSince5Star));
  const nextDropNumber = safeCount + 1;
  if (nextDropNumber >= PITY_HARD_GUARANTEE) {
    return { guaranteed: true, extraBonusChance: 1 };
  }
  if (nextDropNumber >= PITY_SOFT_START) {
    const steps = nextDropNumber - PITY_SOFT_START + 1;
    return {
      guaranteed: false,
      extraBonusChance: Math.min(0.85, steps * PITY_SOFT_STEP_BONUS),
    };
  }
  return { guaranteed: false, extraBonusChance: 0 };
}

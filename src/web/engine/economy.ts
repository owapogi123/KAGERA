import type { AuraId, FrameId, MorphId } from "../data/cosmetics";
import type { StarTier } from "./gacha";

export type CurrencySlug = "gold" | "tickets" | "gems";
export type DustSlug = "dust_1" | "dust_2" | "dust_3" | "dust_4" | "dust_5";
export type MaterialSlug = DustSlug | "ink_essence";
export type ConsumableSlug =
  | "morph_vial_standard"
  | "morph_vial_mystic"
  | "aura_scroll"
  | "swap_orb";
export type BoosterSlug = "drop_pass" | "wishlist_charm";

export type ItemSlug = CurrencySlug | MaterialSlug | ConsumableSlug | BoosterSlug;

export type InventoryCategory = "currency" | "material" | "consumable" | "booster";

export interface ItemCatalogEntry {
  slug: ItemSlug;
  name: string;
  shortName: string;
  category: InventoryCategory;
  description: string;
  accentHex: string;
}

export type CosmeticInstanceType = "frame" | "aura";

export interface CosmeticInstance {
  id: string;
  ownerId: string;
  type: CosmeticInstanceType;
  presetId: FrameId | AuraId;
  equippedCardCode: string | null;
  createdAt: number;
}

export type InventoryQuantities = Record<ItemSlug, number>;

export const ALL_ITEM_SLUGS: readonly ItemSlug[] = [
  "gold",
  "tickets",
  "gems",
  "dust_1",
  "dust_2",
  "dust_3",
  "dust_4",
  "dust_5",
  "ink_essence",
  "morph_vial_standard",
  "morph_vial_mystic",
  "aura_scroll",
  "swap_orb",
  "drop_pass",
  "wishlist_charm",
];

export const ITEM_CATALOG: readonly ItemCatalogEntry[] = [
  // Currencies
  {
    slug: "gold",
    name: "Gold",
    shortName: "Gold",
    category: "currency",
    description: "Core currency earned from Daily claims and burning cards. Used for crafting, shop purchases, and star polishing.",
    accentHex: "#E8C568",
  },
  {
    slug: "tickets",
    name: "Drop Tickets",
    shortName: "Tickets",
    category: "currency",
    description: "Earned from Daily claims or traded in the Shop. Spend 1 Ticket for an instant 1x Card Pull.",
    accentHex: "#62C8F5",
  },
  {
    slug: "gems",
    name: "Gems",
    shortName: "Gems",
    category: "currency",
    description: "Rare collector currency earned through high-tier achievements and future seasonal rewards.",
    accentHex: "#E06D94",
  },

  // Upgrade Materials
  {
    slug: "dust_1",
    name: "1★ Star Dust",
    shortName: "1★ Dust",
    category: "material",
    description: "Extracted by burning 1★ Worn cards. Required to polish a 1★ card up to 2★.",
    accentHex: "#9BA3B5",
  },
  {
    slug: "dust_2",
    name: "2★ Star Dust",
    shortName: "2★ Dust",
    category: "material",
    description: "Extracted by burning 2★ Weathered cards. Required to polish a 2★ card up to 3★.",
    accentHex: "#B5C3DA",
  },
  {
    slug: "dust_3",
    name: "3★ Star Dust",
    shortName: "3★ Dust",
    category: "material",
    description: "Extracted by burning 3★ Clean cards. Required to polish a 3★ card up to 4★.",
    accentHex: "#8ED4B8",
  },
  {
    slug: "dust_4",
    name: "4★ Star Dust",
    shortName: "4★ Dust",
    category: "material",
    description: "Extracted by burning 4★ Near Mint cards. Required to polish a 4★ card up to 5★.",
    accentHex: "#D2B5F5",
  },
  {
    slug: "dust_5",
    name: "5★ Star Dust",
    shortName: "5★ Dust",
    category: "material",
    description: "Rare luminous residue from burning 5★ Mint cards. Used in prestige crafting.",
    accentHex: "#FFE27A",
  },
  {
    slug: "ink_essence",
    name: "Ink / Essence",
    shortName: "Ink Essence",
    category: "material",
    description: "Distilled pigment from Daily claims and burned cards. Used to craft Frames, Mystic Vials, and Aura Scrolls.",
    accentHex: "#A499F0",
  },

  // Cosmetic Consumables
  {
    slug: "morph_vial_standard",
    name: "Standard Morph Vial",
    shortName: "Std Morph Vial",
    category: "consumable",
    description: "Consumed in the Workshop to apply Champagne Foil, Cobalt Cyan, Crimson Ink, or Silver Matte morph trims.",
    accentHex: "#4ED8F5",
  },
  {
    slug: "morph_vial_mystic",
    name: "Mystic Morph Vial",
    shortName: "Mystic Vial",
    category: "consumable",
    description: "Consumed in the Workshop to apply rare Blush Sakura or Jade Celadon color morph grades.",
    accentHex: "#F0A1C8",
  },
  {
    slug: "aura_scroll",
    name: "Aura Scroll",
    shortName: "Aura Scroll",
    category: "consumable",
    description: "Inscribes and equips a permanent Subtle Aura instance onto a card in the Workshop.",
    accentHex: "#E8C568",
  },
  {
    slug: "swap_orb",
    name: "Swap Orb",
    shortName: "Swap Orb",
    category: "consumable",
    description: "Safely unbinds or swaps an equipped Frame or Aura back into your Inventory without destroying it.",
    accentHex: "#7CE0A6",
  },

  // Drop & Wishlist Boosters
  {
    slug: "drop_pass",
    name: "Drop Pass",
    shortName: "Drop Pass",
    category: "booster",
    description: "Bypasses the 3-Card Drop cooldown immediately so you can run another triple drop on demand.",
    accentHex: "#E04F5F",
  },
  {
    slug: "wishlist_charm",
    name: "Wishlist Charm",
    shortName: "Wishlist Charm",
    category: "booster",
    description: "Activates a 30-minute blessing that triples spawn weight for your wishlisted characters in drops.",
    accentHex: "#F05A76",
  },
];

export const ITEM_CATALOG_MAP: Record<ItemSlug, ItemCatalogEntry> = Object.fromEntries(
  ITEM_CATALOG.map((entry) => [entry.slug, entry])
) as Record<ItemSlug, ItemCatalogEntry>;

export function createEmptyInventory(): InventoryQuantities {
  return {
    gold: 0,
    tickets: 0,
    gems: 0,
    dust_1: 0,
    dust_2: 0,
    dust_3: 0,
    dust_4: 0,
    dust_5: 0,
    ink_essence: 0,
    morph_vial_standard: 0,
    morph_vial_mystic: 0,
    aura_scroll: 0,
    swap_orb: 0,
    drop_pass: 0,
    wishlist_charm: 0,
  };
}

export const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const DROP_COOLDOWN_MS = 5 * 60 * 1000;
export const GRAB_COOLDOWN_MS = 3 * 60 * 1000;
export const WORK_COOLDOWN_MS = 60 * 60 * 1000;
export const MINIGAME_COOLDOWN_MS = 10 * 60 * 1000;
export const WISHLIST_CHARM_DURATION_MS = 30 * 60 * 1000;
export const SINGLE_PULL_TICKET_COST = 1;

export const DAILY_REWARD: Readonly<Partial<Record<ItemSlug, number>>> = {
  gold: 250,
  tickets: 3,
  ink_essence: 15,
};

export type ReminderKind = "drop" | "grab" | "work" | "minigame" | "daily";

export const ALL_REMINDER_KINDS: readonly ReminderKind[] = [
  "drop",
  "grab",
  "work",
  "minigame",
  "daily",
];

export interface ReminderMeta {
  kind: ReminderKind;
  label: string;
  emoji: string;
  cooldownMs: number;
  commandHint: string;
  description: string;
}

export const REMINDER_CATALOG: readonly ReminderMeta[] = [
  {
    kind: "drop",
    label: "Drop",
    emoji: "🃏",
    cooldownMs: DROP_COOLDOWN_MS,
    commandHint: "drop",
    description: "3-Card full-art drop timer (5m)",
  },
  {
    kind: "grab",
    label: "Grab",
    emoji: "✊",
    cooldownMs: GRAB_COOLDOWN_MS,
    commandHint: "claim",
    description: "Card claim / grab cooldown (3m)",
  },
  {
    kind: "work",
    label: "Work",
    emoji: "💼",
    cooldownMs: WORK_COOLDOWN_MS,
    commandHint: "work",
    description: "Collector work shift for Gold & Ink (1h)",
  },
  {
    kind: "minigame",
    label: "Minigame",
    emoji: "🎮",
    cooldownMs: MINIGAME_COOLDOWN_MS,
    commandHint: "mg",
    description: "Anime trivia minigame for Gold & Tickets (10m)",
  },
  {
    kind: "daily",
    label: "Daily",
    emoji: "🎁",
    cooldownMs: DAILY_COOLDOWN_MS,
    commandHint: "daily",
    description: "24-hour stipend for Gold, Tickets & Ink (24h)",
  },
];

export const REMINDER_CATALOG_MAP: Record<ReminderKind, ReminderMeta> = Object.fromEntries(
  REMINDER_CATALOG.map((entry) => [entry.kind, entry])
) as Record<ReminderKind, ReminderMeta>;

export type ReminderPreferences = Record<ReminderKind, boolean>;

export function createEmptyReminderPreferences(): ReminderPreferences {
  return {
    drop: false,
    grab: false,
    work: false,
    minigame: false,
    daily: false,
  };
}

export interface WorkPayout {
  gold: number;
  inkEssence: number;
  cardBonusGold: number;
  mintBonusInk: number;
}

export function calculateWorkPayout(ownedCardCount: number, fiveStarCount: number): WorkPayout {
  const safeCards = Math.max(0, Math.floor(ownedCardCount));
  const safeFiveStars = Math.max(0, Math.floor(fiveStarCount));
  const cardBonusGold = Math.min(160, safeCards * 8);
  const mintBonusInk = Math.min(6, safeFiveStars);
  return {
    gold: 60 + cardBonusGold,
    inkEssence: 4 + mintBonusInk,
    cardBonusGold,
    mintBonusInk,
  };
}

export const MINIGAME_WIN_REWARD: Readonly<Partial<Record<ItemSlug, number>>> = {
  gold: 90,
  ink_essence: 6,
  tickets: 1,
};

export const MINIGAME_CONSOLATION_REWARD: Readonly<Partial<Record<ItemSlug, number>>> = {
  gold: 20,
};

export interface BurnPayout {
  gold: number;
  dustSlug: DustSlug;
  dustQty: number;
  inkEssence: number;
}

export interface AggregatedBurnPayout {
  gold: number;
  inkEssence: number;
  dust: Partial<Record<DustSlug, number>>;
}

export function getDustSlugForStar(stars: StarTier): DustSlug {
  return `dust_${stars}` as DustSlug;
}

export function calculateBurnPayout(stars: StarTier, printNumber: number): BurnPayout {
  const baseGoldByStar: Record<StarTier, number> = {
    1: 35,
    2: 65,
    3: 110,
    4: 190,
    5: 340,
  };
  const baseInkByStar: Record<StarTier, number> = {
    1: 4,
    2: 7,
    3: 12,
    4: 20,
    5: 35,
  };

  const printGoldBonus = printNumber <= 9 ? 120 : printNumber <= 99 ? 45 : 0;
  const printInkBonus = printNumber <= 9 ? 10 : printNumber <= 99 ? 4 : 0;
  const dustQty = printNumber <= 9 ? 2 : 1;

  return {
    gold: baseGoldByStar[stars] + printGoldBonus,
    dustSlug: getDustSlugForStar(stars),
    dustQty,
    inkEssence: baseInkByStar[stars] + printInkBonus,
  };
}

export function calculateMultiBurnPayout(
  cards: readonly { stars: StarTier; printNumber: number }[]
): AggregatedBurnPayout {
  let gold = 0;
  let inkEssence = 0;
  const dust: Partial<Record<DustSlug, number>> = {};

  for (const card of cards) {
    const single = calculateBurnPayout(card.stars, card.printNumber);
    gold += single.gold;
    inkEssence += single.inkEssence;
    dust[single.dustSlug] = (dust[single.dustSlug] ?? 0) + single.dustQty;
  }

  return { gold, inkEssence, dust };
}

export interface StarUpgradeCost {
  fromStars: 1 | 2 | 3 | 4;
  toStars: StarTier;
  gold: number;
  dustSlug: DustSlug;
  dustQty: number;
  inkEssence: number;
}

export const STAR_UPGRADE_COSTS: Readonly<Record<1 | 2 | 3 | 4, StarUpgradeCost>> = {
  1: { fromStars: 1, toStars: 2, gold: 80, dustSlug: "dust_1", dustQty: 1, inkEssence: 0 },
  2: { fromStars: 2, toStars: 3, gold: 150, dustSlug: "dust_2", dustQty: 2, inkEssence: 5 },
  3: { fromStars: 3, toStars: 4, gold: 260, dustSlug: "dust_3", dustQty: 2, inkEssence: 12 },
  4: { fromStars: 4, toStars: 5, gold: 450, dustSlug: "dust_4", dustQty: 3, inkEssence: 25 },
};

export function getStarUpgradeCost(stars: StarTier): StarUpgradeCost | null {
  if (stars === 5) return null;
  return STAR_UPGRADE_COSTS[stars];
}

export function getRequiredMorphVial(morphId: MorphId): "morph_vial_standard" | "morph_vial_mystic" {
  if (morphId === "pastel_sakura" || morphId === "gameboy_classic") {
    return "morph_vial_mystic";
  }
  return "morph_vial_standard";
}

export interface ShopCostItem {
  slug: ItemSlug;
  quantity: number;
}

export interface ShopItemDef {
  id: string;
  name: string;
  section: "frames" | "consumables" | "boosters";
  description: string;
  costs: readonly ShopCostItem[];
  reward:
    | { kind: "frame_instance"; presetId: Exclude<FrameId, "common_silver"> }
    | { kind: "stackable"; slug: ItemSlug; quantity: number };
}

export const SHOP_CATALOG: readonly ShopItemDef[] = [
  // Physical Frames (mints unique cosmetic_instances rows)
  {
    id: "craft_frame_glitch_crt",
    name: "Minimalist Obsidian Border",
    section: "frames",
    description: "Crafts 1 physical Obsidian Border frame instance for your Inventory.",
    costs: [
      { slug: "gold", quantity: 120 },
      { slug: "ink_essence", quantity: 5 },
    ],
    reward: { kind: "frame_instance", presetId: "glitch_crt" },
  },
  {
    id: "craft_frame_arcade_cabinet",
    name: "Corner Bracket Collector Slab",
    section: "frames",
    description: "Crafts 1 physical Collector Slab bracket frame instance for your Inventory.",
    costs: [
      { slug: "gold", quantity: 140 },
      { slug: "ink_essence", quantity: 6 },
    ],
    reward: { kind: "frame_instance", presetId: "arcade_cabinet" },
  },
  {
    id: "craft_frame_retro_rpg",
    name: "Thin Gold Foil Pinstripe",
    section: "frames",
    description: "Crafts 1 physical Gold Foil Pinstripe frame instance for your Inventory.",
    costs: [
      { slug: "gold", quantity: 160 },
      { slug: "ink_essence", quantity: 8 },
    ],
    reward: { kind: "frame_instance", presetId: "retro_rpg" },
  },
  {
    id: "craft_frame_pixel_shrine",
    name: "Subtle Shrine Seal",
    section: "frames",
    description: "Crafts 1 physical Shrine Seal torii crest frame instance for your Inventory.",
    costs: [
      { slug: "gold", quantity: 190 },
      { slug: "ink_essence", quantity: 10 },
    ],
    reward: { kind: "frame_instance", presetId: "pixel_shrine" },
  },

  // Cosmetic Consumables
  {
    id: "buy_morph_vial_standard",
    name: "Standard Morph Vial",
    section: "consumables",
    description: "Applies Champagne Foil, Cobalt Cyan, Crimson Ink, or Silver Matte morphs in Workshop.",
    costs: [{ slug: "gold", quantity: 75 }],
    reward: { kind: "stackable", slug: "morph_vial_standard", quantity: 1 },
  },
  {
    id: "buy_morph_vial_mystic",
    name: "Mystic Morph Vial",
    section: "consumables",
    description: "Applies rare Blush Sakura or Jade Celadon color morphs in Workshop.",
    costs: [
      { slug: "gold", quantity: 140 },
      { slug: "ink_essence", quantity: 10 },
    ],
    reward: { kind: "stackable", slug: "morph_vial_mystic", quantity: 1 },
  },
  {
    id: "buy_aura_scroll",
    name: "Aura Scroll",
    section: "consumables",
    description: "Inscribes and equips a permanent Subtle Aura instance onto a card in Workshop.",
    costs: [
      { slug: "gold", quantity: 180 },
      { slug: "ink_essence", quantity: 12 },
    ],
    reward: { kind: "stackable", slug: "aura_scroll", quantity: 1 },
  },
  {
    id: "buy_swap_orb",
    name: "Swap Orb",
    section: "consumables",
    description: "Unbinds or swaps an equipped Frame or Aura back into your Inventory.",
    costs: [
      { slug: "gold", quantity: 90 },
      { slug: "ink_essence", quantity: 5 },
    ],
    reward: { kind: "stackable", slug: "swap_orb", quantity: 1 },
  },

  // Boosters & Tickets
  {
    id: "buy_drop_pass",
    name: "Drop Pass",
    section: "boosters",
    description: "Bypasses the 3-Card Drop cooldown immediately for another triple drop.",
    costs: [{ slug: "gold", quantity: 100 }],
    reward: { kind: "stackable", slug: "drop_pass", quantity: 1 },
  },
  {
    id: "buy_wishlist_charm",
    name: "Wishlist Charm",
    section: "boosters",
    description: "Boosts wishlisted character drop rates 3x for 30 minutes once activated.",
    costs: [{ slug: "gold", quantity: 120 }],
    reward: { kind: "stackable", slug: "wishlist_charm", quantity: 1 },
  },
  {
    id: "buy_ticket_single",
    name: "Drop Ticket (1×)",
    section: "boosters",
    description: "Exchange earned Gold for 1 Drop Ticket to run an instant 1x Pull.",
    costs: [{ slug: "gold", quantity: 90 }],
    reward: { kind: "stackable", slug: "tickets", quantity: 1 },
  },
];

export const SHOP_CATALOG_MAP: Record<string, ShopItemDef> = Object.fromEntries(
  SHOP_CATALOG.map((item) => [item.id, item])
);

export function formatCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

export function canAffordCosts(
  inventory: Readonly<InventoryQuantities>,
  costs: readonly ShopCostItem[]
): boolean {
  return costs.every((c) => (inventory[c.slug] ?? 0) >= c.quantity);
}

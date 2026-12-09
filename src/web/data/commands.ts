export type BotCommandCategoryId = "cards" | "info" | "economy" | "utility";

export interface BotCommandCategory {
  id: BotCommandCategoryId;
  label: string;
  shortLabel: string;
  description: string;
}

export interface BotCommandEntry {
  id: string;
  name: string;
  category: BotCommandCategoryId;
  /** Primary prefix keyword without the prefix itself (e.g. "drop", "cd", "rm") */
  primaryToken: string;
  /** Additional prefix aliases without the prefix (e.g. ["d"]) */
  aliases: readonly string[];
  /** Optional arguments template (e.g. "<code>", "[@user]", "[name]") */
  args?: string;
  /** Discord slash command equivalent (e.g. "/drop") */
  slash: string;
  /** One-line concise description */
  summary: string;
  /** Concrete example without prefix (e.g. "view k7m") or custom note if non-typed like Grab */
  exampleToken?: string;
  /** Optional cooldown badge text (e.g. "10m", "5m", "1h", "24h") */
  cooldown?: string;
  /** True for interactive button actions (like Grab) rather than a typed prefix command */
  isButtonAction?: boolean;
}

export const BOT_COMMAND_CATEGORIES: readonly BotCommandCategory[] = [
  {
    id: "cards",
    label: "Cards & Drops",
    shortLabel: "Cards",
    description: "Drop full-art cards, grab from drops, browse your vault, and burn duplicates.",
  },
  {
    id: "info",
    label: "Info & Lookup",
    shortLabel: "Info",
    description: "Inspect character stats, drop/grab timestamps, wishlists, and collector profiles.",
  },
  {
    id: "economy",
    label: "Economy & Daily",
    shortLabel: "Economy",
    description: "Check balances, claim daily streaks & monthly prizes, work shifts, and play trivia.",
  },
  {
    id: "utility",
    label: "Wishlist, Timers & Settings",
    shortLabel: "Timers",
    description: "Manage wishlists, track cooldowns, toggle reminders, and set your personal prefix.",
  },
];

export const BOT_COMMANDS: readonly BotCommandEntry[] = [
  // Cards & Drops
  {
    id: "drop",
    name: "Drop Cards",
    category: "cards",
    primaryToken: "drop",
    aliases: ["d"],
    args: "[pass]",
    slash: "/drop",
    summary: "Drop 3 full-art cards with Claim #1–#3 buttons. Pass `pass` to spend a Drop Pass.",
    exampleToken: "d",
    cooldown: "10m",
  },
  {
    id: "grab",
    name: "Grab Card",
    category: "cards",
    primaryToken: "grab",
    aliases: ["claim"],
    slash: "Claim #1–#3 buttons",
    summary: "Click a Claim button under any active drop to grab a card. Faster grabs boost Quickness & Effort stats.",
    cooldown: "5m",
    isButtonAction: true,
  },
  {
    id: "collection",
    name: "Collection",
    category: "cards",
    primaryToken: "collection",
    aliases: ["c", "col", "coll"],
    args: "[print|stars|recent]",
    slash: "/collection",
    summary: "Browse your owned cards and view your 1★–5★ Star Quality Distribution bar chart.",
    exampleToken: "c stars",
  },
  {
    id: "view",
    name: "View Card",
    category: "cards",
    primaryToken: "view",
    aliases: ["v"],
    args: "<code>",
    slash: "/view",
    summary: "Render any full-art card at full 600×840 resolution with its equipped frame, morph, and aura.",
    exampleToken: "v k7m",
  },
  {
    id: "burn",
    name: "Burn Card",
    category: "cards",
    primaryToken: "burn",
    aliases: ["b"],
    args: "<code>",
    slash: "/burn",
    summary: "Permanently dismantle an unequipped card you own for Gold, Ink Essence, and matching Star Dust.",
    exampleToken: "b k7m",
  },

  // Info & Lookup
  {
    id: "lookup",
    name: "Character Lookup",
    category: "info",
    primaryToken: "lu",
    aliases: ["lookup", "char", "character"],
    args: "[name]",
    slash: "/lookup",
    summary: "Show a character's series, total wishlists, and how many cards are claimed per star tier (1★–5★).",
    exampleToken: "lu gojo",
  },
  {
    id: "charinfo",
    name: "Character / Card Info",
    category: "info",
    primaryToken: "ci",
    aliases: ["charinfo", "cardinfo", "info"],
    args: "[code]",
    slash: "/charinfo",
    summary: "Show a card's character, series, when and who dropped it, grab time, and grab speed.",
    exampleToken: "ci k7m",
  },
  {
    id: "workerinfo",
    name: "Worker / Card Stats",
    category: "info",
    primaryToken: "wi",
    aliases: ["workerinfo", "stats", "cs", "cardstats"],
    args: "[code]",
    slash: "/workerinfo",
    summary: "Inspect a card's Effort rank, Toughness, Quickness, and Style calculated from star tier and grab speed.",
    exampleToken: "wi k7m",
  },
  {
    id: "userinfo",
    name: "User Profile Info",
    category: "info",
    primaryToken: "ui",
    aliases: ["u", "userinfo", "profile"],
    args: "[@user]",
    slash: "/userinfo",
    summary: "View collector profile stats, wallet totals, top card, wishlist count, and account activity.",
    exampleToken: "ui",
  },

  // Economy & Daily
  {
    id: "inventory",
    name: "Inventory",
    category: "economy",
    primaryToken: "inv",
    aliases: ["i", "inventory", "bag", "bal", "wallet"],
    args: "[wallet|materials|items|cosmetics]",
    slash: "/inventory",
    summary: "Open your Wallet, Star Dust Materials, Boosters, and Owned Cosmetics with interactive tabs.",
    exampleToken: "inv",
  },
  {
    id: "daily",
    name: "Daily Stipend",
    category: "economy",
    primaryToken: "daily",
    aliases: [],
    slash: "/daily",
    summary: "Claim +250 Gold, +3 Tickets & +15 Ink, grow your Daily Streak, and unlock Monthly Prizes (10/20/30 days).",
    exampleToken: "daily",
    cooldown: "24h",
  },
  {
    id: "work",
    name: "Work Shift",
    category: "economy",
    primaryToken: "work",
    aliases: ["w", "wk", "shift"],
    slash: "/work",
    summary: "Complete a collector shift to earn Gold and Ink Essence scaled by your card collection.",
    exampleToken: "w",
    cooldown: "1h",
  },
  {
    id: "minigame",
    name: "Trivia Minigame",
    category: "economy",
    primaryToken: "mg",
    aliases: ["minigame", "game", "trivia"],
    slash: "/minigame",
    summary: "Answer an anime trivia question with interactive buttons to win Gold, Ink Essence, and a Drop Ticket.",
    exampleToken: "mg",
    cooldown: "10m",
  },

  // Wishlist, Timers & Settings
  {
    id: "wishlist_add",
    name: "Wishlist Add",
    category: "utility",
    primaryToken: "wa",
    aliases: ["wishadd", "wish"],
    args: "[character]",
    slash: "/wishlist add",
    summary: "Add a character to your wishlist. Partial names or blank queries open a quick picker menu.",
    exampleToken: "wa zero two",
  },
  {
    id: "wishlist_remove",
    name: "Wishlist Remove",
    category: "utility",
    primaryToken: "wr",
    aliases: ["wishremove", "unwish"],
    args: "[character]",
    slash: "/wishlist remove",
    summary: "Remove a character from your wishlist directly or via an interactive picker.",
    exampleToken: "wr zero two",
  },
  {
    id: "wishlist_list",
    name: "Wishlist View",
    category: "utility",
    primaryToken: "wl",
    aliases: ["wishlist"],
    slash: "/wishlist list",
    summary: "Display all characters currently on your personal wishlist.",
    exampleToken: "wl",
  },
  {
    id: "cooldown",
    name: "Cooldowns",
    category: "utility",
    primaryToken: "cd",
    aliases: ["cooldown", "cooldowns"],
    slash: "/cooldown",
    summary: "Check the exact remaining minutes and seconds on your Grab and Drop cooldowns.",
    exampleToken: "cd",
  },
  {
    id: "reminders",
    name: "Cooldown Reminders",
    category: "utility",
    primaryToken: "rm",
    aliases: ["remind", "reminder", "reminders"],
    args: "[drop|grab|work|mg|daily|on|off]",
    slash: "/reminders",
    summary: "View timers and toggle automatic pings when your Drop, Grab, Work, Minigame, or Daily is ready.",
    exampleToken: "rm",
  },
  {
    id: "prefix",
    name: "Personal Prefix",
    category: "utility",
    primaryToken: "prefix",
    aliases: [],
    args: "[new_prefix|reset]",
    slash: "/prefix",
    summary: "Set your own short command prefix (for example `k` so you can type `kd`, `kc`, `kinv`, `kcd`).",
    exampleToken: "prefix k",
  },
  {
    id: "help",
    name: "Command Help",
    category: "utility",
    primaryToken: "help",
    aliases: ["h", "commands", "cmds"],
    args: "[command|category]",
    slash: "/help",
    summary: "Show this full command reference or inspect detailed usage and aliases for a specific command.",
    exampleToken: "help drop",
  },
];

export function formatCommandSyntax(entry: BotCommandEntry, prefix: string): string {
  if (entry.isButtonAction) {
    return entry.slash;
  }
  const cleanPrefix = prefix.trim() || "k!";
  return `${cleanPrefix}${entry.primaryToken}${entry.args ? ` ${entry.args}` : ""}`;
}

export function formatCommandAliases(entry: BotCommandEntry, prefix: string): string[] {
  if (entry.isButtonAction) return [];
  const cleanPrefix = prefix.trim() || "k!";
  return entry.aliases.map((a) => `${cleanPrefix}${a}`);
}

export function formatCommandExample(entry: BotCommandEntry, prefix: string): string {
  if (entry.isButtonAction) {
    return "Click Claim #1, #2, or #3 under a drop";
  }
  const cleanPrefix = prefix.trim() || "k!";
  return `${cleanPrefix}${entry.exampleToken ?? entry.primaryToken}`;
}

export function filterBotCommands(
  category: BotCommandCategoryId | "all",
  query: string
): BotCommandEntry[] {
  const normalized = query.trim().toLowerCase().replace(/^[k!./?]+/, "");
  return BOT_COMMANDS.filter((cmd) => {
    if (category !== "all" && cmd.category !== category) {
      return false;
    }
    if (!normalized) return true;
    const haystack = [
      cmd.id,
      cmd.name,
      cmd.primaryToken,
      ...cmd.aliases,
      cmd.slash,
      cmd.summary,
      cmd.args ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function findBotCommandByQuery(rawQuery: string): BotCommandEntry | null {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return null;
  // Strip optional leading k! / k / /
  const stripped = trimmed.replace(/^(?:k!|\/)/, "");

  for (const cmd of BOT_COMMANDS) {
    if (
      cmd.id === stripped ||
      cmd.primaryToken === stripped ||
      cmd.aliases.includes(stripped) ||
      cmd.slash.toLowerCase() === `/${stripped}` ||
      cmd.name.toLowerCase() === stripped
    ) {
      return cmd;
    }
  }

  // Fallback partial match on name or token
  for (const cmd of BOT_COMMANDS) {
    if (
      cmd.name.toLowerCase().includes(stripped) ||
      cmd.primaryToken.includes(stripped) ||
      cmd.aliases.some((a) => a.includes(stripped))
    ) {
      return cmd;
    }
  }

  return null;
}

export function resolveHelpCategoryQuery(rawQuery: string): BotCommandCategoryId | "all" | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q || q === "all") return "all";
  if (q === "cards" || q === "card" || q === "drops" || q === "drop") return "cards";
  if (q === "info" || q === "lookup" || q === "stats") return "info";
  if (q === "economy" || q === "econ" || q === "daily" || q === "money") return "economy";
  if (q === "utility" || q === "timers" || q === "timer" || q === "settings" || q === "wishlist") {
    return "utility";
  }
  return null;
}

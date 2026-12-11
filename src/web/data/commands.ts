export type BotCommandCategoryId = "cards" | "info" | "economy" | "social" | "utility";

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
    label: "Cards, Tags & Burn",
    shortLabel: "Cards",
    description: "Drop full-art cards, browse your vault, tag/lock cards, and burn with Burn/Cancel confirmation.",
  },
  {
    id: "info",
    label: "Info & Cosmetics",
    shortLabel: "Info & Style",
    description: "Inspect card stats, character lookup, polish stars, and apply Frames, Morphs, and Auras.",
  },
  {
    id: "economy",
    label: "Economy, Shop & Work",
    shortLabel: "Economy",
    description: "Manage your wallet, shop, daily streaks, Job Board worker slots, shifts, and trivia.",
  },
  {
    id: "social",
    label: "Trading, Market & Ranks",
    shortLabel: "Social",
    description: "Trade or gift cards and Gold, list cards on the Marketplace, and climb server Leaderboards.",
  },
  {
    id: "utility",
    label: "Wishlist, Timers & Settings",
    shortLabel: "Timers",
    description: "Manage wishlists, track cooldowns, toggle reminders, and set your personal prefix.",
  },
];

export const BOT_COMMANDS: readonly BotCommandEntry[] = [
  // Cards, Tags & Burn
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
    cooldown: "5m",
  },
  {
    id: "grab",
    name: "Grab Card",
    category: "cards",
    primaryToken: "grab",
    aliases: ["claim"],
    slash: "Claim #1–#3 buttons",
    summary: "Click a Claim button under any drop to grab or steal a card (dropper always has priority during the 2.5s fight window, and claim embeds show how many players tried to click).",
    cooldown: "3m",
    isButtonAction: true,
  },
  {
    id: "collection",
    name: "Collection & Karuta Filters",
    category: "cards",
    primaryToken: "collection",
    aliases: ["c", "col", "coll"],
    args: "[o:p|o:e|o:w|o:q s:<series> c:<char> t:<tag> p<10 framed:true]",
    slash: "/collection",
    summary: "Browse your owned cards using Karuta-style sort & filter tokens (`o:p`, `o:e`, `o:w`, `s:`, `c:`, `t:`, `p<10`, `dyed`, `bonded`).",
    exampleToken: "c o:p s:jujutsu p<100",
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
    args: "<code... | dupes>",
    slash: "/burn",
    summary: "Dismantle one or more cards (or `dupes` for 1★–2★ duplicates) with Burn / Cancel confirmation for Gold & Star Dust.",
    exampleToken: "b k7m",
  },
  {
    id: "multiburn",
    name: "Multi-Burn & Quick-Burn",
    category: "cards",
    primaryToken: "mb",
    aliases: ["multiburn", "qburn"],
    args: "<code1 code2... | dupes>",
    slash: "/multiburn",
    summary: "Burn multiple card codes at once or run `dupes` to melt all unequipped, unlocked 1★–2★ duplicates with Burn / Cancel confirmation.",
    exampleToken: "mb dupes",
  },
  {
    id: "lock",
    name: "Lock / Unlock Card",
    category: "cards",
    primaryToken: "lock",
    aliases: ["unlock", "lk"],
    args: "<code>",
    slash: "/lock",
    summary: "Lock a prized card so it cannot be burned, gifted, traded, or sold on the Marketplace. Use `unlock` to release it.",
    exampleToken: "lock k7m",
  },
  {
    id: "tag",
    name: "Tag Card",
    category: "cards",
    primaryToken: "tag",
    aliases: ["t"],
    args: "<code> [tag|clear]",
    slash: "/tag",
    summary: "Organize cards into custom folders (like `fav`, `fs`, `work`) or pass `clear` to remove a card's tag.",
    exampleToken: "tag k7m fav",
  },
  {
    id: "multitag",
    name: "Multi-Tag Cards",
    category: "cards",
    primaryToken: "mt",
    aliases: ["multitag"],
    args: "<tag|clear> <code1> <code2>...",
    slash: "/multitag",
    summary: "Apply or clear a tag across multiple cards in a single command.",
    exampleToken: "mt fav k7m ab3 cd9",
  },
  {
    id: "album",
    name: "Card Albums (8 Slots)",
    category: "cards",
    primaryToken: "album",
    aliases: ["ka", "alb"],
    args: "[list | create <name> [theme] | add <name> <1-8> <code> | view <name>]",
    slash: "/album",
    summary: "Build 8-card (4x2) showcase albums and render them as a composite PNG sheet.",
    exampleToken: "album view Favorites",
  },
  {
    id: "serverdrop",
    name: "Server Drops",
    category: "cards",
    primaryToken: "sdrop",
    aliases: ["serverdrop"],
    args: "[now | on [minutes] | off]",
    slash: "/serverdrop",
    summary: "Trigger or schedule automatic Server Drops with zero dropper priority and automatic wishlist pings.",
    exampleToken: "sdrop on 15",
  },

  // Info & Cosmetics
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
  {
    id: "upgrade",
    name: "Polish / Upgrade Star Tier",
    category: "info",
    primaryToken: "upgrade",
    aliases: ["up", "polish"],
    args: "<code>",
    slash: "/upgrade",
    summary: "Polish a card up 1 star tier (up to 5★ Polished Mint) using Gold, matching Star Dust, and Ink Essence.",
    exampleToken: "upgrade k7m",
  },
  {
    id: "frame",
    name: "Preview Frame",
    category: "info",
    primaryToken: "frame",
    aliases: ["fr"],
    args: "<code> [frame]",
    slash: "/frame",
    summary: "Render a full 600×840 preview of how any collector Frame looks on a card without consuming or binding it.",
    exampleToken: "frame k7m bracket",
  },
  {
    id: "useframe",
    name: "Use / Apply Frame",
    category: "info",
    primaryToken: "useframe",
    aliases: ["uf"],
    args: "<code> [frame|remove]",
    slash: "/useframe",
    summary: "Apply an owned Frame onto a card (or pass `remove` with 1 Swap Orb) with a live preview and Apply / Cancel confirmation.",
    exampleToken: "uf k7m bracket",
  },
  {
    id: "morph",
    name: "Apply Color Morph",
    category: "info",
    primaryToken: "morph",
    aliases: ["mo"],
    args: "<code> [preset]",
    slash: "/morph",
    summary: "Apply a Standard or Mystic Color Morph onto a card using a Morph Vial from your inventory.",
    exampleToken: "morph k7m gold",
  },
  {
    id: "aura",
    name: "Equip / Inscribe Aura",
    category: "info",
    primaryToken: "aura",
    aliases: ["au"],
    args: "<code> [aura|remove]",
    slash: "/aura",
    summary: "Equip an owned Aura instance or spend an Aura Scroll to inscribe a Subtle Aura onto a card.",
    exampleToken: "aura k7m stardust",
  },
  {
    id: "dye",
    name: "Random & Mystic Dyes",
    category: "info",
    primaryToken: "dye",
    aliases: ["dyes", "rolldye"],
    args: "[list | roll [mystic] | <code> <dye_id> | remove <code>]",
    slash: "/dye",
    summary: "Uncork Dye Bottles for unique RGB hex or dual-hex Mystic dyes and apply them to cards.",
    exampleToken: "dye roll mystic",
  },
  {
    id: "alias",
    name: "Card Alias",
    category: "info",
    primaryToken: "alias",
    aliases: ["al"],
    args: "<code> <nickname|clear>",
    slash: "/alias",
    summary: "Inscribe a custom nickname onto a card's name plate (10 Ink Essence; free to clear).",
    exampleToken: "alias k7m Honored One",
  },
  {
    id: "visit",
    name: "Visit / Date Minigame",
    category: "info",
    primaryToken: "visit",
    aliases: ["date"],
    args: "[code]",
    slash: "/visit",
    summary: "Play the interactive 5x5 Visit board with a card to earn Affection and boost Effort.",
    exampleToken: "visit k7m",
    cooldown: "2h",
  },
  {
    id: "bond",
    name: "Koibito Bond",
    category: "info",
    primaryToken: "bond",
    aliases: ["koibito"],
    args: "<code>",
    slash: "/bond",
    summary: "Seal a permanent Koibito Bond on a card with 100+ Affection for a card badge and +10 Effort.",
    exampleToken: "bond k7m",
  },

  // Economy, Shop & Work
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
    id: "shop",
    name: "Shop & Gem Store",
    category: "economy",
    primaryToken: "shop",
    aliases: ["sh", "store"],
    args: "[gems|ink|tickets|frames|consumables|boosters]",
    slash: "/shop",
    summary: "Browse the real-money USD Gem Store, Gem-only Collector Frames, Ink Essence & Drop Tickets, Vials, and Boosters.",
    exampleToken: "shop gems",
  },
  {
    id: "buy",
    name: "Buy / Craft Item",
    category: "economy",
    primaryToken: "buy",
    aliases: ["craft"],
    args: "<item> [amount]",
    slash: "/buy",
    summary: "Buy Extra Drops (`buy drop [amount]`) or Extra Grabs (`buy grab [amount]`) for 1 Ticket each, or buy Frames, Ink, Vials, and Boosters.",
    exampleToken: "buy drop 3",
  },
  {
    id: "vote",
    name: "Vote for Drop Ticket",
    category: "economy",
    primaryToken: "vote",
    aliases: ["vt"],
    slash: "/vote",
    summary: "Vote every 12 hours to earn +1 Drop Ticket — the only free way to earn Drop Tickets.",
    exampleToken: "vote",
    cooldown: "12h",
  },
  {
    id: "event",
    name: "Limited Event Card",
    category: "cards",
    primaryToken: "event",
    aliases: ["limited", "dec2026"],
    slash: "/event",
    summary: "Claim the limited-time December 2026 KAGERA commemorative card (1 per collector, available December 2026 only).",
    exampleToken: "event",
  },
  {
    id: "daily",
    name: "Daily Stipend",
    category: "economy",
    primaryToken: "daily",
    aliases: [],
    slash: "/daily",
    summary: "Claim +250 Gold (scaling 1.0× to 2.5× with your Daily Streak) and unlock Monthly Prizes (10/20/30 days).",
    exampleToken: "daily",
    cooldown: "24h",
  },
  {
    id: "jobboard",
    name: "Job Board (5 Workers)",
    category: "economy",
    primaryToken: "jb",
    aliases: ["jobboard", "jobs", "workers"],
    args: "[set <1-5> <code> | remove <1-5> | auto]",
    slash: "/jobboard",
    summary: "Assign up to 5 high-Effort cards to your Job Board (or run `auto`) to boost your `work` Gold payouts.",
    exampleToken: "jb auto",
  },
  {
    id: "work",
    name: "Work Shift",
    category: "economy",
    primaryToken: "work",
    aliases: ["w", "wk", "shift"],
    slash: "/work",
    summary: "Complete a collector shift to earn Gold scaled by your collection and Job Board Effort.",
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
    summary: "Answer an anime trivia question with interactive buttons to win Gold.",
    exampleToken: "mg",
    cooldown: "10m",
  },

  // Social: Trading, Market & Leaderboards
  {
    id: "trade",
    name: "Player Trade",
    category: "social",
    primaryToken: "trade",
    aliases: ["tr"],
    args: "<@user>",
    slash: "/trade",
    summary: "Open a live trade window, then just type card codes (e.g. `xtg2`) or inventory items (`250 gold`, `3 tickets`, `1 drop pass`, `2 4* dust`) right in chat to offer them. Use `-code` to remove.",
    exampleToken: "trade @friend",
  },
  {
    id: "give",
    name: "Gift Card or Currency",
    category: "social",
    primaryToken: "give",
    aliases: ["gift"],
    args: "<@user> <code | 100g | 2t>",
    slash: "/give",
    summary: "Directly transfer an unlocked card, Gold (e.g. `250g`), or Drop Tickets (e.g. `2t`) to another collector.",
    exampleToken: "give @friend k7m",
  },
  {
    id: "market",
    name: "Player Marketplace",
    category: "social",
    primaryToken: "market",
    aliases: ["mk", "ah"],
    args: "[search | mine]",
    slash: "/market",
    summary: "Browse active player-listed cards for Gold, search by character/series, or view your own listings.",
    exampleToken: "market",
  },
  {
    id: "sell",
    name: "Sell Card on Market",
    category: "social",
    primaryToken: "sell",
    aliases: ["list"],
    args: "<code> <price_gold>",
    slash: "/sell",
    summary: "List an unlocked card on the Player Marketplace for Gold so other players can buy it anytime.",
    exampleToken: "sell k7m 500",
  },
  {
    id: "mbuy",
    name: "Buy from Market",
    category: "social",
    primaryToken: "mbuy",
    aliases: ["marketbuy"],
    args: "<listing_id | code>",
    slash: "/market buy",
    summary: "Purchase an active card listing from the Player Marketplace using your Gold.",
    exampleToken: "mbuy k7m",
  },
  {
    id: "mcancel",
    name: "Cancel Market Listing",
    category: "social",
    primaryToken: "mcancel",
    aliases: ["unlist"],
    args: "<listing_id | code>",
    slash: "/market cancel",
    summary: "Remove one of your active Marketplace listings and return the card to your regular vault.",
    exampleToken: "mcancel k7m",
  },
  {
    id: "leaderboard",
    name: "Leaderboards",
    category: "social",
    primaryToken: "lb",
    aliases: ["top", "leaderboard", "ranks"],
    args: "[effort|mints|gold|streak|cards]",
    slash: "/leaderboard",
    summary: "View server rankings for Total Effort, 5★ Natural Mints, Gold, Daily Streaks, and Collection Size.",
    exampleToken: "lb effort",
  },
  {
    id: "blackmarket",
    name: "Black Market Auctions",
    category: "social",
    primaryToken: "bm",
    aliases: ["blackmarket"],
    args: "[list <code> <bid> [gold|tickets] | bid <id> <amt> | spawn]",
    slash: "/blackmarket",
    summary: "Bid with Gold or Tickets on real player-listed cards and recovered burned cards with atomic escrow.",
    exampleToken: "bm",
  },
  {
    id: "clan",
    name: "Clans & Guilds",
    category: "social",
    primaryToken: "clan",
    aliases: ["guild"],
    args: "[create <TAG> <Name> | join <TAG> | donate <gold> | upgrade <work|drop> | top]",
    slash: "/clan",
    summary: "Found or join a Clan (500 Gold), donate to the treasury, and upgrade Work & Drop cooldown perks.",
    exampleToken: "clan top",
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
  // Strip optional leading k! / /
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
  if (q === "cards" || q === "card" || q === "drops" || q === "drop" || q === "tags") return "cards";
  if (q === "info" || q === "lookup" || q === "stats" || q === "cosmetics" || q === "style") {
    return "info";
  }
  if (q === "economy" || q === "econ" || q === "daily" || q === "money" || q === "shop" || q === "work") {
    return "economy";
  }
  if (q === "social" || q === "trade" || q === "market" || q === "ranks" || q === "leaderboard" || q === "lb") {
    return "social";
  }
  if (q === "utility" || q === "timers" || q === "timer" || q === "settings" || q === "wishlist") {
    return "utility";
  }
  return null;
}

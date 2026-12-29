import { FRAMES } from "./cosmetics";

const COLLECTABLE_FRAME_COUNT = FRAMES.filter((f) => f.id !== "common_silver").length;
const LIMITED_FRAME_COUNT = FRAMES.filter((f) => typeof f.maxGlobalSupply === "number").length;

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
    cooldown: "15m",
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
    name: "Collection",
    category: "cards",
    primaryToken: "collection",
    aliases: ["c", "col", "coll"],
    args: "[s:5|p<20|dupes|framed|morphed|wl|sort:effort|print|stars]",
    slash: "/collection",
    summary: "Browse your cards with stackable power filters (`s:5`, `p<20`, `dupes`, `framed`, `morphed`, `wl`) and sort by Print, Stars, Effort, or Recent.",
    exampleToken: "c s:5 p<20 sort:effort",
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
    name: "Multi-Burn & Safe Burn Dupes",
    category: "cards",
    primaryToken: "mb",
    aliases: ["multiburn", "qburn"],
    args: "<code1 code2... | dupes>",
    slash: "/multiburn",
    summary: "Burn multiple codes or run `mb dupes` to safely melt extra duplicates (auto-protects Best copies, Locked, #1–#25, 5★, Wishlisted & Framed/Morphed).",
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
    args: "[code] <frame>",
    slash: "/frame",
    summary: "Render a full 600×840 animated preview of any collector Frame on a card (omit code to target your latest card).",
    exampleToken: "frame toji",
  },
  {
    id: "frames",
    name: "Frame Vault & Dismantle",
    category: "info",
    primaryToken: "frames",
    aliases: ["fv", "framevault"],
    slash: "/frames",
    summary: `View your collected Frame Codex progress (out of ${COLLECTABLE_FRAME_COUNT}, including ${LIMITED_FRAME_COUNT} Sovereign 1/1 Limiteds) and dismantle spare duplicates in 1 click.`,
    exampleToken: "frames",
  },
  {
    id: "useframe",
    name: "Use / Apply Frame",
    category: "info",
    primaryToken: "useframe",
    aliases: ["uf"],
    args: "[code] <frame|remove>",
    slash: "/useframe",
    summary: "Apply an owned Frame onto a card (or pass `remove` with 1 Swap Orb) with a live preview and Apply / Cancel confirmation.",
    exampleToken: "uf toji",
  },
  {
    id: "morph",
    name: "Color Morphs & Catalog",
    category: "info",
    primaryToken: "morph",
    aliases: ["mo"],
    args: "[code] [preset|clear]",
    slash: "/morph",
    summary: "Browse all 6 Color Morphs (no args), spend Glass Star Entities (earned exclusively from Job Board kwork) to Morph a card, or reset free with `clear`.",
    exampleToken: "morph crimson",
  },
  {
    id: "aura",
    name: "Living Auras & Catalog",
    category: "info",
    primaryToken: "aura",
    aliases: ["au"],
    args: "[code] [aura|remove]",
    slash: "/aura",
    summary: "Browse Living Auras (no args), equip/inscribe an Aura with a Scroll, or unbind with `remove` (1 Swap Orb).",
    exampleToken: "aura holographic",
  },
  {
    id: "album",
    name: "3×3 Collector Album",
    category: "cards",
    primaryToken: "album",
    aliases: ["alb", "al", "binder"],
    args: "[set <1-9> <code> | auto | clear <1-9>]",
    slash: "/album",
    summary: "Render your 3×3 Collector Showcase Binder PNG with 1-click Auto-Fill to flex your best cards.",
    exampleToken: "album",
  },
  {
    id: "banner",
    name: "Rate-Up Banners & Pity",
    category: "cards",
    primaryToken: "banner",
    aliases: ["banners", "bn", "pity"],
    args: "[banner name]",
    slash: "/banner",
    summary: "Inspect active seasonal Rate-Up Banners, 5★ Hard Pity counter, and switch your active drop banner.",
    exampleToken: "banner",
  },
  {
    id: "quests",
    name: "Daily & Weekly Quests",
    category: "economy",
    primaryToken: "quests",
    aliases: ["quest", "q"],
    slash: "/quests",
    summary: "Track live Daily & Weekly Collector Quests and claim Gold, Ink, and Dust rewards in 1 click.",
    exampleToken: "quests",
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
    summary: "Open your Wallet, Star Dust Materials, Boosters, and Owned Cosmetics with owner-locked tabs.",
    exampleToken: "inv",
  },
  {
    id: "shop",
    name: "Shop & Sumi-e Relics",
    category: "economy",
    primaryToken: "shop",
    aliases: ["sh", "store"],
    args: "[frames|ink|tickets|consumables|boosters|gems]",
    slash: "/shop",
    summary: "Invoke Sumi-e Celestial Frame Relics (dynamic scarcity gacha) and buy Ink, Tickets, Vials, Orbs, and Boosters.",
    exampleToken: "shop frames",
  },
  {
    id: "buy",
    name: "Bulk Buy & Invoke Relics",
    category: "economy",
    primaryToken: "buy",
    aliases: ["craft"],
    args: "<item|relic> [amount|max]",
    slash: "/buy",
    summary: "Buy any shop item in bulk (e.g. `buy drop pass 100`, `buy ticket max`) or invoke Sumi-e Frame Relics (`buy common/legendary/mythic`).",
    exampleToken: "buy drop pass 10",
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
    name: "Weekly Events & Weekend Boosts",
    category: "cards",
    primaryToken: "event",
    aliases: ["events", "race", "tournament"],
    args: "[drops | duels | winners | limited]",
    slash: "/event",
    summary: "View live Weekend 2× Boosts (2× Wishlist luck + 15% Bonus Glass Star on drops), Weekly Drop & Duel Race leaderboards & prizes, or claim the Dec 2026 card.",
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
    summary: "Assign up to 5 high-Power cards to your Job Board (required before `kwork`!) to raise Gold payouts and Glass Star Entity drop & Bulk rates.",
    exampleToken: "jb auto",
  },
  {
    id: "work",
    name: "Work Shift",
    category: "economy",
    primaryToken: "work",
    aliases: ["w", "wk", "shift"],
    slash: "/work",
    summary: "Run a Job Board shift (requires ≥1 assigned card on `kjb`) to earn Gold and harvest Glass Star Entities (Morph exclusive) scaled by Job Board Power.",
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
    name: "Player Card Exchange",
    category: "social",
    primaryToken: "market",
    aliases: ["mk", "ah"],
    args: "[search | mine | gold | tickets | s:5 | p<25 | framed | morphed | sort:price|effort|print]",
    slash: "/market",
    summary: "Browse active player-listed cards for Gold or Drop Tickets with 1-click Quick-Buy, power filters, 5% Gold fee, and 0% (1–19t) / 1t (20t+) Ticket whale fee.",
    exampleToken: "market tickets",
  },
  {
    id: "value",
    name: "Market Price Tracker",
    category: "social",
    primaryToken: "value",
    aliases: ["val", "price"],
    args: "<character>",
    slash: "/value",
    summary: "Check real server Marketplace & Auction sale prices and estimated Gold value by print tier for any character.",
    exampleToken: "value gojo",
  },
  {
    id: "history",
    name: "Trade & Gift History",
    category: "social",
    primaryToken: "history",
    aliases: ["th", "tradehistory"],
    slash: "/history",
    summary: "View your latest completed Trades, Gifts, Marketplace buys, and Auction wins.",
    exampleToken: "history",
  },
  {
    id: "giveaway",
    name: "Interactive Giveaway",
    category: "social",
    primaryToken: "giveaway",
    aliases: ["gw", "gaw"],
    args: "<code | 5000g | 5t> [duration]",
    slash: "/giveaway",
    summary: "Host a timed Card, Gold, or Drop Ticket giveaway with a Join Giveaway button and automatic winner payout.",
    exampleToken: "giveaway 2000g 10m",
  },
  {
    id: "rain",
    name: "Server Rain & Drop Party",
    category: "social",
    primaryToken: "rain",
    aliases: ["party", "dropparty"],
    args: "<1000g | 5t | party>",
    slash: "/rain",
    summary: "Split Gold or Drop Tickets across recent active chatters, or launch a 30-minute Server Drop Party (+100% Wishlist Luck & +50g per drop).",
    exampleToken: "rain 1000g",
  },
  {
    id: "invites",
    name: "Server Invite Leaderboard",
    category: "social",
    primaryToken: "invites",
    aliases: ["invite", "inviters"],
    slash: "/invites",
    summary: "View the live Server Invite Leaderboard and your tracked invite count (rejoins ignored, new accounts flagged).",
    exampleToken: "invites",
  },
  {
    id: "swap",
    name: "Cosmetic Transfer / Swap",
    category: "info",
    primaryToken: "swap",
    aliases: ["transfer"],
    args: "<fromCode> <toCode>",
    slash: "/swap",
    summary: "Transfer or swap equipped Frame, Morph, and Glow between two of your cards using 1× Swap Orb with live preview confirmation.",
    exampleToken: "swap k7m k2a",
  },
  {
    id: "mostwished",
    name: "Most-Wishlisted Rankings",
    category: "social",
    primaryToken: "mostwished",
    aliases: ["mw", "wl top"],
    slash: "/mostwished",
    summary: "View the Top 15 Most-Wishlisted characters across the server with live wishlist counts and estimated Low-Print Gold values.",
    exampleToken: "mostwished",
  },
  {
    id: "codex",
    name: "Series Completion Codex",
    category: "cards",
    primaryToken: "codex",
    aliases: ["series", "cdx"],
    args: "[series | claim]",
    slash: "/codex",
    summary: "Track collected characters per anime/manga series and claim Gold, Tickets, Glass Stars, and exclusive Series Master titles.",
    exampleToken: "codex jjk",
  },
  {
    id: "title",
    name: "Collector Titles",
    category: "info",
    primaryToken: "title",
    aliases: ["titles"],
    args: "[name | clear]",
    slash: "/title",
    summary: "View and equip unlocked collector titles (Drop Sovereign, Duel Champion, Series Master, Server Booster) on your kprofile & kui.",
    exampleToken: "title",
  },
  {
    id: "bio",
    name: "Profile Motto",
    category: "info",
    primaryToken: "bio",
    aliases: ["motto"],
    args: "<text | clear>",
    slash: "/bio",
    summary: "Set a short collector motto (up to 48 characters) displayed on your heirloom kprofile card.",
    exampleToken: "bio Chasing Gojo #1",
  },
  {
    id: "theme",
    name: "Heirloom Profile Themes",
    category: "info",
    primaryToken: "theme",
    aliases: ["themes"],
    args: "[theme name]",
    slash: "/theme",
    summary: "Browse, unlock, and equip museum-paper kprofile backdrops (Crimson Mulberry, Obsidian Wax, Ivory Parchment, Midnight Velvet).",
    exampleToken: "theme",
  },
  {
    id: "sell",
    name: "List Card on Exchange",
    category: "social",
    primaryToken: "sell",
    aliases: ["list"],
    args: "<code> <price_g | price_t>",
    slash: "/sell",
    summary: "List an unlocked card on the offline Card Exchange for Gold (e.g. 2500g) or Drop Tickets (e.g. 15t).",
    exampleToken: "list k7m 15t",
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
    id: "visit",
    name: "Card Affinity Visit",
    category: "social",
    primaryToken: "visit",
    aliases: ["date", "bond", "affinity"],
    args: "[code | title <code> <title>]",
    slash: "/visit",
    summary: "Spend Visit Energy (3/3, +1 every 2h) bonding with a card to raise Bond Lv.0–10 (+30 permanent Effort & custom titles).",
    exampleToken: "visit k7m",
  },
  {
    id: "duel",
    name: "Tactical Card Duels (PvP / AI)",
    category: "social",
    primaryToken: "duel",
    aliases: ["pvp", "battle"],
    args: "[@user] [code] [1v1|3v3|5v5|top] [wager]",
    slash: "/duel",
    summary: "Battle another collector or AI using your saved `kteam` loadout, with escrow wagers and 1-click Rematch!",
    exampleToken: "duel @friend 2000g",
  },
  {
    id: "team",
    name: "Saved Duel Loadout",
    category: "social",
    primaryToken: "team",
    aliases: ["teams", "loadout", "deck"],
    args: "[set <code1> [code2] [code3] | clear]",
    slash: "/team",
    summary: "Save 1–3 cards as your permanent Duel Loadout (auto-used in `kduel` 1v1 / 3v3 & Rematches).",
    exampleToken: "team set abc def ghi",
  },
  {
    id: "wanted",
    name: "WANTED Arena Champions",
    category: "social",
    primaryToken: "wanted",
    aliases: ["wtd"],
    args: "",
    slash: "/wanted",
    summary: "View the Neo-Pop WANTED poster & live server-funded Gold bounties on undefeated 5+ win-streak Duel champions.",
    exampleToken: "wanted",
  },
  {
    id: "bounty",
    name: "Escrow Bounty Board",
    category: "economy",
    primaryToken: "bounty",
    aliases: ["bounties", "bty"],
    args: "[character gold [#print] [5*] | claim | cancel]",
    slash: "/bounty",
    summary: "Post scam-proof escrowed Gold bounties for target cards or turn in matching drops for instant Gold payouts.",
    exampleToken: "bounty mahoraga 15000 #20",
  },
  {
    id: "legacy",
    name: "Living Card Legacy Slab",
    category: "info",
    primaryToken: "legacy",
    aliases: ["leg", "provenance", "cert"],
    args: "[code]",
    slash: "/legacy",
    summary: "Render a card's Graded TCG Legacy Certificate showing Duel KOs, steal history, peak sale, stamps, and permanent autograph.",
    exampleToken: "legacy k7m",
  },
  {
    id: "sign",
    name: "Permanent Card Autograph",
    category: "info",
    primaryToken: "sign",
    aliases: ["autograph"],
    args: "<code> <message>",
    slash: "/sign",
    summary: "Original dropper permanently etches a 1-line autograph onto a card's Legacy slab before trading or auctioning it.",
    exampleToken: "sign k7m Launch Week #1!",
  },
  {
    id: "raid",
    name: "World Boss Raid",
    category: "social",
    primaryToken: "raid",
    aliases: ["boss", "wb"],
    args: "[strike | claim | spawn]",
    slash: "/raid",
    summary: "Team up with your server's Job Board squads to defeat World Raid Bosses for Gold, Ink, Drop Tickets & Mythic Frames.",
    exampleToken: "raid strike",
  },
  {
    id: "clan",
    name: "Collector Clans & Clan Wars",
    category: "social",
    primaryToken: "clan",
    aliases: ["guild", "cl"],
    args: "[war | create <TAG> <Name> | join <TAG> | donate <gold> | upkeep | upgrade | crest <id> | top]",
    slash: "/clan",
    summary: "Found or join a Collector Clan, compete in Effort-driven Weekly Clan Wars (`kclan war`) for Treasury Gold, Ink & Glass Stars, and wear your [TAG] crest on profiles.",
    exampleToken: "clan war",
  },
  {
    id: "auction",
    name: "Player Card Auctions",
    category: "social",
    primaryToken: "auction",
    aliases: ["auc", "ah"],
    args: "[code startPrice duration | cancel <id>]",
    slash: "/auction",
    summary: "List unlocked cards in timed player-to-player auctions with escrow locks, 5% listing fee & tax burn sinks, and 2-minute anti-snipe overtime.",
    exampleToken: "auction k7m 500 6h",
  },
  {
    id: "bid",
    name: "Place Auction / Black Market Bid",
    category: "social",
    primaryToken: "bid",
    aliases: [],
    args: "<A-D | auctionId | code> <amount>",
    slash: "/bid",
    summary: "Place an atomic escrowed bid on a Black Market slot (A–D) or live Player Card Auction. Outbid funds return instantaneously.",
    exampleToken: "bid A 150",
  },
  {
    id: "blackmarket",
    name: "Global Black Market",
    category: "social",
    primaryToken: "bm",
    aliases: ["blackmarket"],
    args: "",
    slash: "/blackmarket",
    summary: "Inspect the 6-hour curated Black Market (Slots A–D) featuring live framed & glowed low-print cards. 100% of winning Gems, Gold & Ink are burned.",
    exampleToken: "bm",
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
    id: "privacy",
    name: "Privacy Settings",
    category: "utility",
    primaryToken: "private",
    aliases: ["privacy", "priv"],
    args: "[inv|col|profile|wl|album|lb|all|off]",
    slash: "/privacy",
    summary: "Private your Inventory, Collection, Profile/Rank, Wishlist, Album, or go Anonymous on Leaderboards with 1-click buttons.",
    exampleToken: "private",
  },
  {
    id: "rank",
    name: "Server Rank Card",
    category: "social",
    primaryToken: "rank",
    aliases: ["r", "level", "lvl", "xp"],
    args: "[@user]",
    slash: "/rank",
    summary: "Render your custom KAGERA Server Rank Card PNG showing Chat XP, Voice Call XP, Level, and Prestige Tier emblem.",
    exampleToken: "rank",
  },
  {
    id: "levels",
    name: "Prestige Rank Tiers & XP Board",
    category: "social",
    primaryToken: "levels",
    aliases: ["lvls", "xplb", "tiers"],
    slash: "/levels",
    summary: "View all 6 Prestige Rank Roles (Lv.5, 10, 15, 30, 45 & 50), their custom emblems, and the server XP leaderboard.",
    exampleToken: "levels",
  },
  {
    id: "crown",
    name: "The Global Cursed Crown",
    category: "social",
    primaryToken: "crown",
    aliases: ["cursedcrown", "throne", "koth"],
    slash: "/crown",
    summary: "One Global Crown across all servers! Hold it for 2× 5★ Drop Luck + 25% bonus Gold, defend against 1-click steals, and survive 24h to win 10 Drop Tickets + 1,000g + 3 Glass Stars + Cursed Sovereign title (24h winner cooldown).",
    exampleToken: "crown",
  },
  {
    id: "forge",
    name: "Card Forge",
    category: "cards",
    primaryToken: "forge",
    aliases: ["craft"],
    args: "[code]",
    slash: "/forge",
    summary: "All-in-one Card Craft workspace showing live card artwork with 1-click Polish Star, Roll Morph, Awaken, and Lock controls.",
    exampleToken: "forge abc",
  },
  {
    id: "pass",
    name: "Collector Season Pass",
    category: "economy",
    primaryToken: "pass",
    aliases: ["seasonpass", "bp"],
    slash: "/pass",
    summary: "30-Tier monthly collector reward track powered by core card play (kd, kwork, kforge, kmarket, kcrown). Awards Gold, Ink Essence, 4★ Dust, Glass Stars, Titles & a Tier-30 Crown Mythic Frame (0 Tickets).",
    exampleToken: "pass",
  },
  {
    id: "surge",
    name: "100-Drop Server Surge",
    category: "cards",
    primaryToken: "surge",
    aliases: ["dropsurge"],
    slash: "/surge",
    summary: "Check the server's live 0/100 kd Surge meter. On drop #100, a guaranteed 5★ Natural Mint low-print Boss Card drops with a secret ticking fuse — last player holding it keeps it forever!",
    exampleToken: "surge",
  },
  {
    id: "awaken",
    name: "Mythic Card Awakening",
    category: "cards",
    primaryToken: "awaken",
    aliases: ["awk", "ascend"],
    args: "[code]",
    slash: "/awaken",
    summary: "4-tier Awakening Enhancement (5→10→15→25 Tickets · 100%→65%→40%→20% Pure RNG · 0% Downgrade). Unlocks Character Title, engraved Tier I–IV card seals, and up to +30% permanent Effort!",
    exampleToken: "awaken abc",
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

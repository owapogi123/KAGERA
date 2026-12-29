import fs from "node:fs";
import path from "node:path";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from "discord.js";
import { renderSingleCardPng, renderTripleDropSpreadPng } from "../render";
import {
  CHARACTERS,
  type CharacterDef,
  KAGERA_DEC_2026_ID,
  getCharacterById,
} from "../web/data/characters";
import {
  BOT_COMMANDS,
  BOT_COMMAND_CATEGORIES,
  type BotCommandCategoryId,
  findBotCommandByQuery,
  formatCommandAliases,
  formatCommandExample,
  formatCommandSyntax,
  resolveHelpCategoryQuery,
} from "../web/data/commands";
import { AURAS, FRAMES, getMorphById } from "../web/data/cosmetics";
import { computeCardStats, formatGrabSpeedText } from "../web/engine/cardStats";
import { isOgCode } from "../web/engine/codes";
import {
  MEDIA_ORIGIN_LABELS,
  computeCharacterSystemDropRate,
} from "../web/engine/dropRates";
import {
  ALL_REMINDER_KINDS,
  type AggregatedBurnPayout,
  DAILY_COOLDOWN_MS,
  DROP_COOLDOWN_MS,
  DROP_EXPIRATION_MS,
  type DustSlug,
  GRAB_COOLDOWN_MS,
  ITEM_CATALOG_MAP,
  type ItemSlug,
  MINIGAME_COOLDOWN_MS,
  MONTHLY_MAX_MILESTONE_DAYS,
  REMINDER_CATALOG,
  REMINDER_CATALOG_MAP,
  type ReminderKind,
  VOTE_COOLDOWN_MS,
  WORK_COOLDOWN_MS,
  calculateBurnPayout,
  formatMonthLabel,
  formatMonthlyRewardSummary,
  formatStreakMultiplier,
  getDailyStreakBonusTier,
  getNextMonthlyMilestone,
} from "../web/engine/economy";
import {
  type ActiveDropSlot,
  type OwnedCard,
  type StarTier,
  getPrintTier,
} from "../web/engine/gacha";
import { ART_FINISHES } from "../web/engine/painterlyPost";
import type { KageraDatabase } from "./db";
import {
  DEFAULT_PLAYER_ID,
  DROP_CONTEST_WINDOW_MS,
  type DueReminder,
  EconomyError,
  addWishlistTx,
  answerMinigameTx,
  attemptDiscordDropSlotTx,
  burnCardsTx,
  claimDailyReward,
  claimLimitedCardTx,
  claimVoteRewardTx,
  getCardByCode,
  getCharacterLookupStats,
  getCharacterWishlistCountFromDb,
  getEffectiveRosterConfig,
  getFullState,
  getLatestCardForUser,
  getUserCustomPrefix,
  getUserProfileSummary,
  performThreeCardDropTx,
  performWorkTx,
  removeWishlistTx,
  resolveDiscordDropContestTx,
  setAllRemindersTx,
  setUserCustomPrefixTx,
  startMinigameTx,
  toggleReminderTx,
} from "./economyService";
import {
  renderCardInfoCardPng,
  renderCharacterLookupCardPng,
  renderWorkerInfoCardPng,
} from "./infoCardRenderer";
import { renderWorkShiftHarvestPng } from "./workShiftRenderer";
import { renderProfileCardPng } from "./profileCardRenderer";
import { loadSafeNodeImage, resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import {
  claimCompletedQuestsTx,
  getUserBannerAndPity,
  getUserQuestsState,
  getWishlistersForCharacters,
  recordQuestEventTx,
} from "./progressionService";
import { getFrameRelicById } from "../web/engine/frameGacha";
import {
  CODEX_CLAIM_BUTTON_PREFIX,
  GIVEAWAY_BUTTON_PREFIX,
  PRIVACY_BUTTON_PREFIX,
  SWAP_BUTTON_PREFIX,
  THEME_SELECT_PREFIX,
  TITLE_SELECT_PREFIX,
  buildGiveawayReply,
  buildSettledGiveawayEmbed,
  handleBioCommand,
  handleCodexClaimButton,
  handleCodexCommand,
  handleGiveawayButton,
  handleGiveawayCommand,
  handlePrivacyButton,
  handlePrivacyCommand,
  handleProfileThemeCommand,
  handleProfileThemeSelectMenu,
  handleRainCommand,
  handleSwapButton,
  handleSwapCommand,
  handleTesterGiftCommand,
  handleTitleCommand,
  handleTitleSelectMenu,
} from "./discordCommunityFeaturesHandlers";
import {
  getUserPrivacySettings,
  getUserProfileCustomization,
} from "./codexProfileService";
import { handleInvitesCommand } from "./inviteTrackerService";
import {
  VALUE_SELECT_PREFIX,
  WEEKLY_EVENT_BUTTON_PREFIX,
  handleMostWishlistedCommand,
  handleTransferHistoryCommand,
  handleValueCommand,
  handleValueSelectMenu,
  handleWeeklyEventCommand,
  handleWeeklyEventTabButton,
} from "./discordEventValueHandlers";
import {
  GIVE_BUTTON_PREFIX,
  JOBBOARD_AUTOFILL_BUTTON_PREFIX,
  LEADERBOARD_TAB_PREFIX,
  MARKET_BUY_BUTTON_PREFIX,
  MARKET_PAGE_BUTTON_PREFIX,
  MARKET_PICK_SELECT_PREFIX,
  type LiveTradeChatResult,
  MORPH_BUTTON_PREFIX,
  MULTIBURN_BUTTON_PREFIX,
  MYSTIC_DYE_BUTTON_PREFIX,
  RELIC_INVOKE_BUTTON_PREFIX,
  SHOP_TAB_PREFIX,
  STARTER_CLAIM_BUTTON_PREFIX,
  type ShopSectionTab,
  TRADE_BUTTON_PREFIX,
  USEFRAME_BUTTON_PREFIX,
  USEFRAME_SELECT_PREFIX,
  attachShopRelicsShowcaseGif,
  attachTradeSessionImage,
  handleAuraCommand,
  handleBuyCommand,
  handleFrameCommand,
  handleGiveButton,
  handleGiveCommand,
  handleInvokeFrameRelicCommand,
  handleJobBoardAutoFillButton,
  handleJobBoardCommand,
  handleLeaderboardCommand,
  handleLeaderboardTabButton,
  handleLiveTradeChatMessage,
  handleLockCommand,
  handleMarketBuyButton,
  handleMarketBuyCommand,
  handleMarketCancelCommand,
  handleMarketCommand,
  handleMarketPageButton,
  handleMarketPickSelect,
  handleMorphButton,
  handleMorphCommand,
  handleMultiBurnButton,
  handleMultiBurnCommand,
  handleMysticDyeButton,
  handleMysticDyeRollCommand,
  handleRelicInvokeButton,
  handleSellCommand,
  handleShopCommand,
  handleShopTabButton,
  handleStartCommand,
  handleStarterClaimButton,
  handleTagCommand,
  handleTradeButton,
  handleTradeCommand,
  handleUpgradeCommand,
  handleUseFrameButton,
  handleUseFrameCommand,
  handleUseFrameSelectMenu,
  matchFrameOption,
  parseBuyQueryWithQuantity,
} from "./discordSocialHandlers";
import type { LeaderboardCategory } from "./socialService";
import {
  ALBUM_AUTOFILL_BUTTON_PREFIX,
  FRAME_DISMANTLE_BUTTON_PREFIX,
  handleAlbumAutoFillButton,
  handleAlbumCommand,
  handleBannerCommand,
  handleFrameDismantleButton,
  handleFramesVaultCommand,
  handleQuestsCommand,
} from "./discordProgressionHandlers";
import {
  handleLevelsCommand,
  handleRankCommand,
} from "./discordLevelHandlers";
import {
  DUEL_ACTION_BUTTON_PREFIX,
  DUEL_CARD_SELECT_PREFIX,
  DUEL_REMATCH_BUTTON_PREFIX,
  RAID_ACTION_BUTTON_PREFIX,
  TEAM_ACTION_BUTTON_PREFIX,
  VISIT_SCENE_BUTTON_PREFIX,
  handleDuelActionButton,
  handleDuelCardSelectMenu,
  handleDuelCommand,
  handleDuelRematchButton,
  handleRaidActionButton,
  handleRaidCommand,
  handleTeamActionButton,
  handleTeamCommand,
  handleVisitCommand,
  handleVisitSceneButton,
} from "./discordGameplayHandlers";
import {
  BOUNTY_CLAIM_BUTTON_PREFIX,
  buildBountyMatchAlertLine,
  handleBountyActionButton,
  handleBountyCommand,
  handleLegacyCommand,
  handleSignCommand,
  handleWantedCommand,
} from "./discordBountyLegacyHandlers";
import {
  findMatchingOpenBountiesForCard,
  recordCardDropContestLegacy,
} from "./bountyLegacyService";
import {
  AUCTION_ACTION_BUTTON_PREFIX,
  BLACK_MARKET_BUTTON_PREFIX,
  CLAN_ACTION_BUTTON_PREFIX,
  handleAuctionActionButton,
  handleAuctionCommand,
  handleBidCommand,
  handleBlackMarketButton,
  handleBlackMarketCommand,
  handleClanActionButton,
  handleClanCommand,
} from "./discordCompetitiveHandlers";
import { getClanActivePerksForUser } from "./competitiveEconomyService";
import {
  AWAKEN_BUTTON_PREFIX,
  CROWN_BUTTON_PREFIX,
  SURGE_SNATCH_BUTTON_PREFIX,
  buildCrownSettledEmbed,
  buildSurgeMessageReply,
  buildSurgeResolvedEmbed,
  handleAwakenCommand,
  handleAwakenConfirmButton,
  handleCrownActionButton,
  handleCrownCommand,
  handleSurgeCommand,
  handleSurgeSnatchButton,
} from "./discordHypeEventsHandlers";
import type { ActiveSurgeEventRecord } from "./hypeEventsService";
import {
  FORGE_ACTION_BUTTON_PREFIX,
  PASS_ACTION_BUTTON_PREFIX,
  handleClanWarCommand,
  handleForgeActionButton,
  handleForgeCommand,
  handleSeasonPassButton,
  handleSeasonPassCommand,
} from "./discordEconomyProgressionHandlers";
import {
  SEASON_XP_SOURCES,
  awardSeasonPassXpTx,
  recordClanWarPointsTx,
} from "./economyProgressionService";

export {
  ALBUM_AUTOFILL_BUTTON_PREFIX,
  AUCTION_ACTION_BUTTON_PREFIX,
  AWAKEN_BUTTON_PREFIX,
  BLACK_MARKET_BUTTON_PREFIX,
  BOUNTY_CLAIM_BUTTON_PREFIX,
  CLAN_ACTION_BUTTON_PREFIX,
  CROWN_BUTTON_PREFIX,
  DROP_CONTEST_WINDOW_MS,
  DUEL_ACTION_BUTTON_PREFIX,
  DUEL_CARD_SELECT_PREFIX,
  FRAME_DISMANTLE_BUTTON_PREFIX,
  FORGE_ACTION_BUTTON_PREFIX,
  GIVE_BUTTON_PREFIX,
  CODEX_CLAIM_BUTTON_PREFIX,
  GIVEAWAY_BUTTON_PREFIX,
  MARKET_BUY_BUTTON_PREFIX,
  MARKET_PAGE_BUTTON_PREFIX,
  MARKET_PICK_SELECT_PREFIX,
  PASS_ACTION_BUTTON_PREFIX,
  PRIVACY_BUTTON_PREFIX,
  SURGE_SNATCH_BUTTON_PREFIX,
  SWAP_BUTTON_PREFIX,
  THEME_SELECT_PREFIX,
  TITLE_SELECT_PREFIX,
  USEFRAME_SELECT_PREFIX,
  buildCrownSettledEmbed,
  buildGiveawayReply,
  buildSettledGiveawayEmbed,
  buildSurgeMessageReply,
  buildSurgeResolvedEmbed,
  handleAwakenCommand,
  handleAwakenConfirmButton,
  handleBioCommand,
  handleBountyActionButton,
  handleBountyCommand,
  handleClanWarCommand,
  handleCrownActionButton,
  handleCrownCommand,
  handleForgeActionButton,
  handleForgeCommand,
  handleLegacyCommand,
  handleSeasonPassButton,
  handleSeasonPassCommand,
  handlePrivacyButton,
  handlePrivacyCommand,
  handleSignCommand,
  handleSurgeCommand,
  handleSurgeSnatchButton,
  handleWantedCommand,
  handleCodexClaimButton,
  handleCodexCommand,
  handleGiveawayButton,
  handleGiveawayCommand,
  handleInvitesCommand,
  handleMostWishlistedCommand,
  handleProfileThemeCommand,
  handleProfileThemeSelectMenu,
  handleRainCommand,
  handleSwapButton,
  handleSwapCommand,
  handleTesterGiftCommand,
  handleTitleCommand,
  handleTitleSelectMenu,
  handleUseFrameSelectMenu,
  handleDuelCardSelectMenu,
  DUEL_REMATCH_BUTTON_PREFIX,
  TEAM_ACTION_BUTTON_PREFIX,
  handleDuelRematchButton,
  handleTeamActionButton,
  handleTeamCommand,
  VALUE_SELECT_PREFIX,
  WEEKLY_EVENT_BUTTON_PREFIX,
  handleTransferHistoryCommand,
  handleValueCommand,
  handleValueSelectMenu,
  handleWeeklyEventCommand,
  handleWeeklyEventTabButton,
  JOBBOARD_AUTOFILL_BUTTON_PREFIX,
  LEADERBOARD_TAB_PREFIX,
  type LiveTradeChatResult,
  MORPH_BUTTON_PREFIX,
  MULTIBURN_BUTTON_PREFIX,
  MYSTIC_DYE_BUTTON_PREFIX,
  RAID_ACTION_BUTTON_PREFIX,
  RELIC_INVOKE_BUTTON_PREFIX,
  SHOP_TAB_PREFIX,
  STARTER_CLAIM_BUTTON_PREFIX,
  type ShopSectionTab,
  TRADE_BUTTON_PREFIX,
  VISIT_SCENE_BUTTON_PREFIX,
  handleAuctionActionButton,
  handleAuctionCommand,
  handleBidCommand,
  handleBlackMarketButton,
  handleBlackMarketCommand,
  handleClanActionButton,
  handleClanCommand,
  handleDuelActionButton,
  handleDuelCommand,
  handleRaidActionButton,
  handleRaidCommand,
  handleVisitCommand,
  handleVisitSceneButton,
  USEFRAME_BUTTON_PREFIX,
  attachShopRelicsShowcaseGif,
  attachTradeSessionImage,
  handleAlbumAutoFillButton,
  handleAuraCommand,
  handleBuyCommand,
  handleFrameCommand,
  handleFrameDismantleButton,
  handleFramesVaultCommand,
  handleGiveButton,
  handleGiveCommand,
  handleInvokeFrameRelicCommand,
  handleJobBoardAutoFillButton,
  handleJobBoardCommand,
  handleLeaderboardCommand,
  handleLeaderboardTabButton,
  handleLiveTradeChatMessage,
  handleLockCommand,
  handleMarketBuyButton,
  handleMarketBuyCommand,
  handleMarketCancelCommand,
  handleMarketCommand,
  handleMarketPageButton,
  handleMarketPickSelect,
  handleMorphButton,
  handleMorphCommand,
  handleMultiBurnButton,
  handleMultiBurnCommand,
  handleMysticDyeButton,
  handleMysticDyeRollCommand,
  handleRelicInvokeButton,
  handleSellCommand,
  handleShopCommand,
  handleShopTabButton,
  handleStartCommand,
  handleStarterClaimButton,
  handleTagCommand,
  handleTradeButton,
  handleTradeCommand,
  handleUpgradeCommand,
  handleUseFrameButton,
  handleUseFrameCommand,
  matchFrameOption,
  parseBuyQueryWithQuantity,
};

export const CLAIM_BUTTON_PREFIX = "kagera_claim";
export const INVENTORY_TAB_PREFIX = "kagera_inv";
export const WISHLIST_SELECT_PREFIX = "kagera_wish";
export const LOOKUP_SELECT_PREFIX = "kagera_lu";
export const REMINDER_BUTTON_PREFIX = "kagera_rm";
export const MINIGAME_BUTTON_PREFIX = "kagera_mg";
export const HELP_TAB_PREFIX = "kagera_help";
export const BURN_BUTTON_PREFIX = "kagera_burn";
export const VOTE_BUTTON_PREFIX = "kagera_vote";
export const DAILY_HUB_BUTTON_PREFIX = "kagera_hub";
export const COLLECTION_NAV_PREFIX = "kagera_col";

export type InventoryTab = "wallet" | "materials" | "items" | "cosmetics";
export type HelpTab = "all" | BotCommandCategoryId;
export type WishlistAction = "add" | "remove";
export type ReminderTarget = ReminderKind | "all_on" | "all_off" | "view";

export const PREFIX_COMMAND_TOKEN = process.env.DISCORD_PREFIX?.trim() || "k!";

const EMBED_COLOR_PRIMARY = 0xe04f5f;
const EMBED_COLOR_GOLD = 0xf5c84c;
const EMBED_COLOR_SUCCESS = 0x4cc99b;
const EMBED_COLOR_ERROR = 0xd9485b;

// Bespoke KAGERA Discord Application Emojis (globally available in every server)
const ICON_GOLD = "<:kagera_gold:1584477360026296372>";
const ICON_TICKET = "<:kagera_ticket:1584477362870030439>";
const ICON_GEM = "<:kagera_gem:1584477365600526418>";

export interface DiscordButtonSpec {
  customId: string;
  label: string;
  emoji?: string;
  disabled: boolean;
  style: "primary" | "secondary" | "success" | "danger";
}

export interface DiscordSelectOptionSpec {
  label: string;
  value: string;
  description?: string;
  emoji?: string;
}

export interface DiscordSelectMenuSpec {
  customId: string;
  placeholder: string;
  options: DiscordSelectOptionSpec[];
}

export interface DiscordCommandReply {
  content?: string;
  embed: EmbedBuilder;
  attachment?: {
    buffer: Buffer;
    filename: string;
  };
  buttons?: DiscordButtonSpec[];
  buttonRows?: DiscordButtonSpec[][];
  selectMenu?: DiscordSelectMenuSpec;
  ephemeral?: boolean;
  /** Set on trade window embeds so Discord can bind channelId + messageId for live in-place updates */
  tradeId?: string;
  /** Set on giveaway embeds so Discord can bind channelId + messageId for automatic winner settlement */
  giveawayId?: string;
  /** True on a `kd` drop that just hit 100/100 on the Server Surge meter */
  surgeTriggered?: boolean;
  /** Set when staff manually spawns a Surge via `ksurge trigger` / `/surge trigger:true` */
  spawnedSurge?: ActiveSurgeEventRecord;
  /** Optional delayed swap (e.g. play-once duel GIF -> static final VICTORY/DEFEATED PNG + result embed) */
  delayedFinalReply?: {
    delayMs: number;
    embed: EmbedBuilder;
    attachment?: {
      buffer: Buffer;
      filename: string;
    };
    buttons?: DiscordButtonSpec[];
  };
}

export interface DiscordSelectMenuResult {
  ok: boolean;
  ephemeralMessage?: string;
  embed?: EmbedBuilder;
  attachment?: {
    buffer: Buffer;
    filename: string;
  };
}

export interface DiscordInteractiveButtonResult {
  ok: boolean;
  ephemeralMessage?: string;
  reply?: DiscordCommandReply;
  publicAnnouncement?: string;
}

export { DROP_EXPIRATION_MS };

export interface DiscordClaimButtonResult {
  ok: boolean;
  status?: "claimed" | "contested" | "already_claimed" | "expired";
  ephemeralMessage?: string;
  publicAnnouncement?: string;
  embed?: EmbedBuilder;
  updatedButtons?: DiscordButtonSpec[];
  claimedCard?: OwnedCard;
  attemptCount?: number;
  rivalCount?: number;
  wasStolen?: boolean;
  wonByDropperPriority?: boolean;
  contestKey?: string;
  resolvesAt?: number | null;
  isNewContest?: boolean;
  dropOwnerId?: string;
  slotIndex?: number;
  cardCode?: string;
}

export interface DiscordDropContestResolveResult {
  resolved: boolean;
  alreadyClaimed: boolean;
  publicAnnouncement?: string;
  embed?: EmbedBuilder;
  updatedButtons?: DiscordButtonSpec[];
  claimedCard?: OwnedCard;
  winnerUserId?: string | null;
  attemptCount: number;
  rivalCount: number;
  wasStolen: boolean;
  wonByDropperPriority: boolean;
}

export type CollectionSortMode = "print" | "stars" | "effort" | "recent";

export const SLASH_COMMANDS = [
  new SlashCommandBuilder()
    .setName("drop")
    .setDescription("Drop 3 full-art KAGERA cards with interactive claim buttons")
    .addBooleanOption((opt) =>
      opt
        .setName("use_drop_pass")
        .setDescription("Consume 1 Drop Pass to bypass the active drop cooldown")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("view")
    .setDescription("Inspect any KAGERA card by its unique short code")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code (e.g. k7m)")
        .setRequired(true)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("collection")
    .setDescription("Browse your owned KAGERA cards with power filters & sort")
    .addStringOption((opt) =>
      opt
        .setName("sort")
        .setDescription("How to sort your cards")
        .setRequired(false)
        .addChoices(
          { name: "Lowest Print (#1 first)", value: "print" },
          { name: "Highest Stars (5★ first)", value: "stars" },
          { name: "Highest Effort (Strongest first)", value: "effort" },
          { name: "Most Recent", value: "recent" }
        )
    )
    .addStringOption((opt) =>
      opt
        .setName("filter")
        .setDescription("Power filters: s:5, p<20, dupes, framed, morphed, wl, locked, tag:<name>, or character")
        .setRequired(false)
        .setMaxLength(48)
    )
    .addUserOption((opt) =>
      opt
        .setName("user")
        .setDescription("Collector to inspect (defaults to yourself; blocked if Private)")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("burn")
    .setDescription("Burn a card (or 'dupes' / multiple codes) for Star Dust, Gold & Ink")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code, space-separated codes, or 'dupes' (e.g. k7m or dupes)")
        .setRequired(true)
        .setMaxLength(128)
    ),
  new SlashCommandBuilder()
    .setName("inventory")
    .setDescription("View your Gold, Tickets, Gems, and organized bag tabs")
    .addStringOption((opt) =>
      opt
        .setName("tab")
        .setDescription("Inventory section to open")
        .setRequired(false)
        .addChoices(
          { name: "Wallet (Gold, Tickets, Gems)", value: "wallet" },
          { name: "Materials (Star Dust & Ink)", value: "materials" },
          { name: "Items & Boosters", value: "items" },
          { name: "Owned Cosmetics", value: "cosmetics" }
        )
    )
    .addUserOption((opt) =>
      opt
        .setName("user")
        .setDescription("Collector to inspect (defaults to yourself; blocked if Private)")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("daily")
    .setDescription("Claim your 24-hour Gold stipend (scales up to 2.5× with daily streak)"),
  new SlashCommandBuilder()
    .setName("wishlist")
    .setDescription("Add, remove, or view your wishlisted KAGERA characters")
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("Add a character to your wishlist (partial names open a picker)")
        .addStringOption((opt) =>
          opt
            .setName("character")
            .setDescription("Full or partial character name (leave blank to browse all)")
            .setRequired(false)
            .setMaxLength(64)
            .setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Remove a character from your wishlist")
        .addStringOption((opt) =>
          opt
            .setName("character")
            .setDescription("Full or partial character name (leave blank to pick)")
            .setRequired(false)
            .setMaxLength(64)
            .setAutocomplete(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("View all characters currently on your wishlist")
        .addUserOption((opt) =>
          opt
            .setName("user")
            .setDescription("Collector to inspect (defaults to yourself; blocked if Private)")
            .setRequired(false)
        )
    ),
  new SlashCommandBuilder()
    .setName("cooldown")
    .setDescription("Check remaining time on your Grab and Drop cooldowns"),
  new SlashCommandBuilder()
    .setName("userinfo")
    .setDescription("View collector profile stats, wallet, collection, and activity")
    .addUserOption((opt) =>
      opt
        .setName("user")
        .setDescription("Collector to inspect (defaults to yourself)")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("reminders")
    .setDescription("View cooldowns and toggle automatic reminders for Drop, Grab, Work, Minigame & Daily")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("Optional reminder to toggle right away")
        .setRequired(false)
        .addChoices(
          { name: "View Cooldowns & Reminders", value: "view" },
          { name: "Toggle Drop Reminder", value: "drop" },
          { name: "Toggle Grab Reminder", value: "grab" },
          { name: "Toggle Work Reminder", value: "work" },
          { name: "Toggle Minigame Reminder", value: "minigame" },
          { name: "Toggle Daily Reminder", value: "daily" },
          { name: "Enable All Reminders", value: "all_on" },
          { name: "Disable All Reminders", value: "all_off" }
        )
    ),
  new SlashCommandBuilder()
    .setName("prefix")
    .setDescription("View, customize, or reset your personal command prefix (e.g. k, !, ., k!)")
    .addStringOption((opt) =>
      opt
        .setName("set")
        .setDescription("New personal prefix (1-8 chars, no spaces, e.g. k for kd / kinv)")
        .setRequired(false)
        .setMaxLength(8)
    )
    .addBooleanOption((opt) =>
      opt
        .setName("reset")
        .setDescription("Reset your personal prefix back to the default")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("privacy")
    .setDescription("Control privacy for your inventory, collection, profile, wishlist, album & leaderboards")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("Optional quick toggle (leave blank to open interactive controls)")
        .setRequired(false)
        .addChoices(
          { name: "Open Privacy Controls", value: "view" },
          { name: "Toggle Inventory Privacy", value: "inventory" },
          { name: "Toggle Collection Privacy", value: "collection" },
          { name: "Toggle Profile & Rank Privacy", value: "profile" },
          { name: "Toggle Wishlist Privacy", value: "wishlist" },
          { name: "Toggle Showcase Album Privacy", value: "album" },
          { name: "Toggle Leaderboard Anonymity", value: "leaderboard" },
          { name: "Set Everything Private", value: "all_private" },
          { name: "Set Everything Public", value: "all_public" }
        )
    ),
  new SlashCommandBuilder()
    .setName("charinfo")
    .setDescription("Show a card's character name, series, when it dropped, and when it was grabbed")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code (leave blank for your most recently grabbed card)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("workerinfo")
    .setDescription("Inspect a card's balanced stats (Effort, Toughness, Quickness, Style) from grab time and stars")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code (leave blank for your most recently grabbed card)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("lookup")
    .setDescription("Look up a character's series, wishlist count, and claimed cards by star quality")
    .addStringOption((opt) =>
      opt
        .setName("character")
        .setDescription("Character or series name (leave blank to pick from roster)")
        .setRequired(false)
        .setMaxLength(64)
        .setAutocomplete(true)
    ),
  new SlashCommandBuilder()
    .setName("work")
    .setDescription("Complete a collector shift to earn Gold scaled by cards & workers (1h cooldown)"),
  new SlashCommandBuilder()
    .setName("minigame")
    .setDescription("Play an anime trivia minigame to win Gold (10m cooldown)"),
  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show the KAGERA Karuta-style command list or inspect a specific command")
    .addStringOption((opt) =>
      opt
        .setName("query")
        .setDescription("Optional command or category (cards, info, economy, social, timers)")
        .setRequired(false)
        .setMaxLength(32)
    ),
  new SlashCommandBuilder()
    .setName("multiburn")
    .setDescription("Melt multiple cards or all 1★–2★ duplicates in one confirmation")
    .addStringOption((opt) =>
      opt
        .setName("cards")
        .setDescription("Space-separated card codes or 'dupes' for 1★–2★ duplicates")
        .setRequired(true)
        .setMaxLength(160)
    ),
  new SlashCommandBuilder()
    .setName("lock")
    .setDescription("Lock or unlock a card to protect it from burning, trading, and selling")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
    )
    .addBooleanOption((opt) =>
      opt
        .setName("unlock")
        .setDescription("Set to true to unlock instead of lock")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("tag")
    .setDescription("Assign or clear a custom tag on a card (e.g. fav, fs, work)")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt
        .setName("tag")
        .setDescription("Tag name (leave blank or 'clear' to remove)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("jobboard")
    .setDescription("Manage your 5-slot Worker Team to boost k!work Gold & Ink payouts")
    .addSubcommand((sub) =>
      sub.setName("view").setDescription("View your 5 Worker Slots and projected shift payout")
    )
    .addSubcommand((sub) =>
      sub.setName("auto").setDescription("Auto-fill all 5 slots with your highest-Effort cards")
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Assign a card to a specific Worker Slot (1–5)")
        .addIntegerOption((opt) =>
          opt
            .setName("slot")
            .setDescription("Worker slot (1–5)")
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(5)
        )
        .addStringOption((opt) =>
          opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Clear a card from a Worker Slot (1–5)")
        .addIntegerOption((opt) =>
          opt
            .setName("slot")
            .setDescription("Worker slot (1–5)")
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(5)
        )
    ),
  new SlashCommandBuilder()
    .setName("give")
    .setDescription("Gift an unlocked card, Gold (e.g. 250g), or Drop Tickets (e.g. 2t)")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("Recipient collector").setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName("item")
        .setDescription("Card code, Gold (250g), or Tickets (2t)")
        .setRequired(true)
        .setMaxLength(32)
    ),
  new SlashCommandBuilder()
    .setName("trade")
    .setDescription("Start or manage a two-sided player trade with Confirm/Cancel buttons")
    .addSubcommand((sub) =>
      sub
        .setName("start")
        .setDescription("Open a trade window with another collector")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("Collector to trade with").setRequired(true)
        )
    )
    .addSubcommand((sub) => sub.setName("view").setDescription("Inspect your active trade window"))
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("Add an unlocked card to your trade offer")
        .addStringOption((opt) =>
          opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Remove a card from your trade offer")
        .addStringOption((opt) =>
          opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("gold")
        .setDescription("Set the Gold amount in your trade offer")
        .addIntegerOption((opt) =>
          opt
            .setName("amount")
            .setDescription("Gold amount (0 to clear)")
            .setRequired(true)
            .setMinValue(0)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("tickets")
        .setDescription("Set the Drop Tickets in your trade offer")
        .addIntegerOption((opt) =>
          opt
            .setName("amount")
            .setDescription("Drop Ticket count (0 to clear)")
            .setRequired(true)
            .setMinValue(0)
        )
    )
    .addSubcommand((sub) => sub.setName("confirm").setDescription("Confirm your active trade"))
    .addSubcommand((sub) => sub.setName("cancel").setDescription("Cancel your active trade")),
  new SlashCommandBuilder()
    .setName("shop")
    .setDescription("Browse the KAGERA Gem Store (USD), Ink & Tickets, Frames, Vials & Boosters")
    .addStringOption((opt) =>
      opt
        .setName("section")
        .setDescription("Shop section")
        .setRequired(false)
        .addChoices(
          { name: "Gem Store (Real Money · USD)", value: "gems" },
          { name: "Ink Essence & Drop Tickets (Gems)", value: "gem_shop" },
          { name: "Collector Frames (Gems)", value: "frames" },
          { name: "Card Glows · Mystic Dye (Gems)", value: "glows" },
          { name: "Vials, Scrolls & Orbs", value: "consumables" },
          { name: "Boosters (Drop Pass & Charm)", value: "boosters" }
        )
    ),
  new SlashCommandBuilder()
    .setName("vote")
    .setDescription("Vote every 12h to earn +1 Drop Ticket (only free way to earn Tickets)"),
  new SlashCommandBuilder()
    .setName("event")
    .setDescription("View Weekly Drop & Duel Race leaderboards, Weekend 2× Boosts, or claim Dec 2026 Limited Card")
    .addStringOption((opt) =>
      opt
        .setName("tab")
        .setDescription("Event section to open")
        .setRequired(false)
        .addChoices(
          { name: "Weekly Drop Race & Weekend Boost", value: "drops" },
          { name: "Weekly Duel Race", value: "duels" },
          { name: "Previous Week Champions", value: "winners" },
          { name: "Claim Dec 2026 Limited Card", value: "limited" }
        )
    ),
  new SlashCommandBuilder()
    .setName("buy")
    .setDescription("Buy Shop items or invoke Frame Relics (supports bulk amounts like 10 or 100)")
    .addStringOption((opt) =>
      opt
        .setName("item")
        .setDescription("Shop item or Relic (e.g. drop pass, ticket, ink, common, legendary, mythic)")
        .setRequired(true)
        .setMaxLength(64)
    )
    .addIntegerOption((opt) =>
      opt
        .setName("amount")
        .setDescription("How many to buy at once (1–500 for shop items, 1–10 for Frame Relics)")
        .setRequired(false)
        .setMinValue(1)
        .setMaxValue(500)
    ),
  new SlashCommandBuilder()
    .setName("upgrade")
    .setDescription("Polish a card to the next star tier using Gold, Star Dust & Ink Essence")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code to polish").setRequired(true).setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("frame")
    .setDescription("Preview how any collector Frame looks on a card without consuming it")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt
        .setName("frame")
        .setDescription("Frame name or keyword (e.g. bracket, gold, obsidian, shrine)")
        .setRequired(false)
        .setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("useframe")
    .setDescription("Apply an owned Frame onto a card (or remove with Swap Orb) with confirmation")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt
        .setName("frame")
        .setDescription("Owned frame name/ID, or 'remove' to unbind")
        .setRequired(false)
        .setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("morph")
    .setDescription("Roll 10 Color Hunt Morphs on a card using 1× Glass Star Entity (or 'clear' to reset)")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt
        .setName("morph")
        .setDescription("Optional: type 'clear' to reset morph to default")
        .setRequired(false)
        .setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("aura")
    .setDescription("Equip or inscribe an Aura onto a card (or 'remove' to unbind)")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt
        .setName("aura")
        .setDescription("Aura preset name or 'remove'")
        .setRequired(true)
        .setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("View top KAGERA collectors across Effort, 5★ Mints, Gold, Streaks & Vaults")
    .addStringOption((opt) =>
      opt
        .setName("category")
        .setDescription("Ranking category")
        .setRequired(false)
        .addChoices(
          { name: "Total Effort", value: "effort" },
          { name: "5★ Natural Mints", value: "mints" },
          { name: "Richest Gold", value: "gold" },
          { name: "Daily Streaks", value: "streak" },
          { name: "Largest Vaults", value: "cards" }
        )
    ),
  new SlashCommandBuilder()
    .setName("market")
    .setDescription("Browse, buy, or cancel cards on the Player Marketplace")
    .addSubcommand((sub) =>
      sub
        .setName("browse")
        .setDescription("Browse active player listings")
        .addStringOption((opt) =>
          opt
            .setName("search")
            .setDescription("Optional character, series, or card code filter")
            .setRequired(false)
            .setMaxLength(48)
        )
    )
    .addSubcommand((sub) => sub.setName("mine").setDescription("View your active Market listings"))
    .addSubcommand((sub) =>
      sub
        .setName("buy")
        .setDescription("Buy a listed card with Gold")
        .addStringOption((opt) =>
          opt
            .setName("target")
            .setDescription("Listing ID or card code")
            .setRequired(true)
            .setMaxLength(32)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("cancel")
        .setDescription("Cancel one of your active Market listings")
        .addStringOption((opt) =>
          opt
            .setName("target")
            .setDescription("Listing ID or card code")
            .setRequired(true)
            .setMaxLength(32)
        )
    ),
  new SlashCommandBuilder()
    .setName("sell")
    .setDescription("List an unlocked card on the Exchange for Gold or Tickets (e.g. 2500g or 15t)")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code to list").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt
        .setName("price")
        .setDescription("Price in Gold (e.g. 2500g) or Drop Tickets (e.g. 15t)")
        .setRequired(true)
        .setMaxLength(20)
    ),
  new SlashCommandBuilder()
    .setName("announce")
    .setDescription("Post a styled KAGERA server announcement to #announcements or a chosen channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((opt) =>
      opt
        .setName("title")
        .setDescription("Headline for the announcement")
        .setRequired(true)
        .setMaxLength(120)
    )
    .addStringOption((opt) =>
      opt
        .setName("message")
        .setDescription("Announcement body (use \\n for line breaks)")
        .setRequired(true)
        .setMaxLength(2000)
    )
    .addStringOption((opt) =>
      opt
        .setName("style")
        .setDescription("Announcement visual style")
        .setRequired(false)
        .addChoices(
          { name: "Official Announcement (Crimson)", value: "announcement" },
          { name: "Patch Update (Bone Paper)", value: "update" },
          { name: "Limited Event (Gold)", value: "event" },
          { name: "Giveaway Drop (Cyan)", value: "giveaway" },
          { name: "System Alert (Amber)", value: "alert" }
        )
    )
    .addChannelOption((opt) =>
      opt
        .setName("channel")
        .setDescription("Target channel (defaults to configured #announcements)")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("ping")
        .setDescription("Who to notify with this announcement")
        .setRequired(false)
        .addChoices(
          { name: "No Ping", value: "none" },
          { name: "@Drop Ping Role", value: "drop_ping" },
          { name: "@here (Online Members)", value: "here" },
          { name: "@everyone (All Members)", value: "everyone" }
        )
    )
    .addRoleOption((opt) =>
      opt
        .setName("role")
        .setDescription("Optional specific role to ping instead")
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("image_url")
        .setDescription("Optional https:// banner image URL to attach")
        .setRequired(false)
        .setMaxLength(512)
    ),
  new SlashCommandBuilder()
    .setName("welcome")
    .setDescription("Configure or test KAGERA automatic player join welcome banners & auto-role")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName("status").setDescription("View active Welcome, Announcement & Auto-Role settings")
    )
    .addSubcommand((sub) =>
      sub
        .setName("set-channel")
        .setDescription("Set the channel where KAGERA posts welcome banners for joining players")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("Welcome text channel (e.g. #welcome)")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("set-announcements")
        .setDescription("Set the default channel used by /announce")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("Announcements channel (e.g. #announcements)")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("set-role")
        .setDescription("Set (or clear) the starter role auto-assigned when a player joins")
        .addRoleOption((opt) =>
          opt
            .setName("role")
            .setDescription("Role to auto-assign on join (leave blank to disable)")
            .setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("toggle")
        .setDescription("Turn automatic player welcome banners ON or OFF")
        .addBooleanOption((opt) =>
          opt.setName("enabled").setDescription("Enable automatic welcomes?").setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("test")
        .setDescription("Post a live sample KAGERA welcome banner card right now")
    ),
  new SlashCommandBuilder()
    .setName("setup-server")
    .setDescription("Organize this Discord server into clean KAGERA categories, channels & roles")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption((opt) =>
      opt
        .setName("include_starter_messages")
        .setDescription("Seed Rules & Launch Announcement embeds into empty channels (default: true)")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("album")
    .setDescription("View or arrange your 3×3 Collector Showcase Binder PNG to flex in #flex")
    .addSubcommand((sub) =>
      sub
        .setName("view")
        .setDescription("Render your (or another collector's) 3×3 showcase binder PNG")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("Collector to inspect (defaults to yourself)").setRequired(false)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("set")
        .setDescription("Place one of your cards into a binder slot (1–9)")
        .addIntegerOption((opt) =>
          opt.setName("slot").setDescription("Binder slot (1–9)").setRequired(true).setMinValue(1).setMaxValue(9)
        )
        .addStringOption((opt) =>
          opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Clear a card from a binder slot (1–9)")
        .addIntegerOption((opt) =>
          opt.setName("slot").setDescription("Binder slot (1–9)").setRequired(true).setMinValue(1).setMaxValue(9)
        )
    )
    .addSubcommand((sub) =>
      sub.setName("auto").setDescription("Auto-fill all 9 binder slots with your highest-prestige cards")
    )
    .addSubcommand((sub) =>
      sub.setName("clear").setDescription("Clear all 9 slots in your binder")
    ),
  new SlashCommandBuilder()
    .setName("quests")
    .setDescription("View and claim rewards for your rotating Daily & Weekly KAGERA collector quests"),
  new SlashCommandBuilder()
    .setName("banner")
    .setDescription("View your 5★ Natural Mint pity tracker or switch active Rate-Up Event Banners")
    .addStringOption((opt) =>
      opt
        .setName("select")
        .setDescription("Switch your active drop banner")
        .setRequired(false)
        .addChoices(
          { name: `Standard Archive (All ${CHARACTERS.length.toLocaleString("en-US")} Cards · Popularity Rates)`, value: "standard" },
          { name: "Sovereign Reliquary (Ghibli, Manga & Manhwa 45% Rate-Up)", value: "sovereign_reliquary" },
          { name: "Cursed Domain: Shibuya (JJK 45% Rate-Up)", value: "cursed_shibuya" },
          { name: "Shadow Monarch Awakening (Solo Leveling & HxH 45%)", value: "shadow_monarch" },
          { name: "Crimson Contracts (Chainsaw Man, Zero Two & More 45%)", value: "crimson_contracts" },
          { name: "Blade & Eclipse (Berserk, AoT, Bleach, One Piece 45%)", value: "blade_and_eclipse" },
          { name: "Multiverse Comics (Marvel, DC, Dark Horse & Image 45%)", value: "multiverse_comics" }
        )
    ),
  new SlashCommandBuilder()
    .setName("frames")
    .setDescription("View your Frame Vault Codex and dismantle spare duplicate frames for Gold & Ink"),
  new SlashCommandBuilder()
    .setName("rank")
    .setDescription("View your server Level, XP progress card & Prestige Rank emblem")
    .addUserOption((opt) =>
      opt
        .setName("user")
        .setDescription("Member to inspect (defaults to yourself)")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("levels")
    .setDescription("View all 6 Prestige Rank Tiers (Lv.5 → Lv.50) and the server XP leaderboard"),
  new SlashCommandBuilder()
    .setName("visit")
    .setDescription("Bond with a favorite card to raise Affinity Lv.0–10 (+30 permanent Effort & custom titles)")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code (defaults to your latest card) or `title <code> <custom title>`")
        .setRequired(false)
        .setMaxLength(64)
    ),
  new SlashCommandBuilder()
    .setName("duel")
    .setDescription("Challenge a collector or AI to a 1v1, 3v3, or 5v5 card duel (optional specific card & wager)")
    .addUserOption((opt) =>
      opt
        .setName("opponent")
        .setDescription("Collector to challenge (leave blank to duel Archive Champion AI)")
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("card")
        .setDescription("Specific card code to fight with (auto-selects 1v1 unless format is set)")
        .setRequired(false)
        .setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt
        .setName("format")
        .setDescription("Battle format or leaderboard")
        .setRequired(false)
        .addChoices(
          { name: "1v1 Single-Card Duel", value: "1v1" },
          { name: "3v3 Tactical Duel", value: "3v3" },
          { name: "5v5 Full Squad Duel", value: "5v5" },
          { name: "Seasonal Duel Rankings", value: "top" }
        )
    )
    .addStringOption((opt) =>
      opt
        .setName("wager")
        .setDescription("Optional escrow wager for PvP (e.g. 2000g or 5t)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("raid")
    .setDescription("View or strike the active Server World Raid Boss with your Job Board squad")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("Raid action")
        .setRequired(false)
        .addChoices(
          { name: "View Active Boss", value: "view" },
          { name: "Strike Boss", value: "strike" },
          { name: "Claim Raid Spoils", value: "claim" },
          { name: "Summon Next Boss", value: "spawn" }
        )
    ),
  new SlashCommandBuilder()
    .setName("clan")
    .setDescription("Collector Clans: found/join a Clan, pool Effort & Drops, pay upkeep, and climb rankings")
    .addStringOption((opt) =>
      opt
        .setName("args")
        .setDescription("e.g. `create KGR Crimson Pine`, `join KGR`, `donate 500`, `upkeep`, `upgrade`, `top`")
        .setRequired(false)
        .setMaxLength(100)
    ),
  new SlashCommandBuilder()
    .setName("auction")
    .setDescription("Player-to-player timed Card Auctions with escrow lock & 2-minute anti-snipe overtime")
    .addStringOption((opt) =>
      opt
        .setName("args")
        .setDescription("Leave blank to browse, or `<code> <startPrice> [duration]` / `cancel <id>`")
        .setRequired(false)
        .setMaxLength(80)
    ),
  new SlashCommandBuilder()
    .setName("bid")
    .setDescription("Place an atomic escrowed bid on a Black Market slot (A–D) or Player Card Auction")
    .addStringOption((opt) =>
      opt
        .setName("target")
        .setDescription("Black Market slot (A, B, C, D) or Auction ID / card code")
        .setRequired(true)
        .setMaxLength(32)
    )
    .addIntegerOption((opt) =>
      opt
        .setName("amount")
        .setDescription("Bid amount (Gems / Gold / Ink for Black Market, Gold for Player Auctions)")
        .setRequired(true)
        .setMinValue(1)
    ),
  new SlashCommandBuilder()
    .setName("blackmarket")
    .setDescription("Inspect the 6-hour Curated Black Market (Slots A–D) with 100% currency burn & live framed cards"),
  new SlashCommandBuilder()
    .setName("start")
    .setDescription("View your 3-step Starter Guide checklist and claim your Starter Reward"),
  new SlashCommandBuilder()
    .setName("value")
    .setDescription("Check real server Marketplace & Auction sale prices and estimated Gold value for a character")
    .addStringOption((opt) =>
      opt
        .setName("character")
        .setDescription("Character name to price-check (e.g. Satoru Gojo)")
        .setRequired(true)
        .setMaxLength(64)
    ),
  new SlashCommandBuilder()
    .setName("history")
    .setDescription("View your recent completed Trades, Gifts, Marketplace & Auction transfers"),
  new SlashCommandBuilder()
    .setName("giveaway")
    .setDescription("Host a timed Card, Gold, or Drop Ticket giveaway with a Join Giveaway button")
    .addStringOption((opt) =>
      opt
        .setName("prize")
        .setDescription("Card code (e.g. k7m), Gold (e.g. 5000g), or Tickets (e.g. 5t)")
        .setRequired(true)
        .setMaxLength(32)
    )
    .addStringOption((opt) =>
      opt
        .setName("duration")
        .setDescription("Duration (e.g. 5m, 30m, 2h, 1d — default 10m)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("codex")
    .setDescription("View your Series Completion Codex progress or claim series completion rewards & titles")
    .addStringOption((opt) =>
      opt
        .setName("series")
        .setDescription("Series name (e.g. Jujutsu Kaisen, jjk) or 'claim' to claim completed rewards")
        .setRequired(false)
        .setMaxLength(64)
    ),
  new SlashCommandBuilder()
    .setName("title")
    .setDescription("View and equip unlocked collector titles on your kprofile & kui")
    .addStringOption((opt) =>
      opt
        .setName("name")
        .setDescription("Title name, number, or 'clear' (leave blank to pick from menu)")
        .setRequired(false)
        .setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("tester")
    .setDescription("Claim your exclusive Advance Christmas Tester frame (Arcane Jinx) & limited title"),
  new SlashCommandBuilder()
    .setName("bio")
    .setDescription("Set a short collector motto (up to 48 characters) displayed on your kprofile")
    .addStringOption((opt) =>
      opt
        .setName("text")
        .setDescription("Your collector motto, or 'clear' to remove it")
        .setRequired(false)
        .setMaxLength(64)
    ),
  new SlashCommandBuilder()
    .setName("theme")
    .setDescription("Unlock and equip heirloom kprofile backdrops (Obsidian Wax, Ivory Parchment, Midnight Velvet)")
    .addStringOption((opt) =>
      opt
        .setName("name")
        .setDescription("Theme name (leave blank to browse & pick from menu)")
        .setRequired(false)
        .setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("rain")
    .setDescription("Rain Gold or Drop Tickets on recent active chatters, or launch a 30m Server Drop Party")
    .addStringOption((opt) =>
      opt
        .setName("amount")
        .setDescription("e.g. '1000g', '5t', or 'party' to start a 30m Drop Party")
        .setRequired(false)
        .setMaxLength(24)
    ),
  new SlashCommandBuilder()
    .setName("invites")
    .setDescription("View the live Server Invite Leaderboard and your tracked invite count"),
  new SlashCommandBuilder()
    .setName("swap")
    .setDescription("Transfer or swap Frame, Morph, and Glow between two of your cards using 1× Swap Orb")
    .addStringOption((opt) =>
      opt.setName("from").setDescription("Source card code").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt.setName("to").setDescription("Destination card code").setRequired(true).setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("mostwished")
    .setDescription("View the Top 15 Most-Wishlisted characters in the server with estimated Gold values"),
  new SlashCommandBuilder()
    .setName("bounty")
    .setDescription("Escrow Bounty Board: post Gold bounties for target cards or turn in matching drops")
    .addStringOption((opt) =>
      opt
        .setName("args")
        .setDescription("Leave blank to view, or `<character> <gold> [#maxprint] [5*]` / `claim <id> <code>` / `cancel <id>`")
        .setRequired(false)
        .setMaxLength(96)
    ),
  new SlashCommandBuilder()
    .setName("legacy")
    .setDescription("Inspect a card's Living Legacy certificate: battle KOs, steal history, peak sale & autograph")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code (defaults to your latest card)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("sign")
    .setDescription("Permanently autograph a card you originally dropped (etched forever on its Legacy slab)")
    .addStringOption((opt) =>
      opt.setName("code").setDescription("Card code").setRequired(true).setMaxLength(16)
    )
    .addStringOption((opt) =>
      opt.setName("message").setDescription("Short autograph message (2–48 chars)").setRequired(true).setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("wanted")
    .setDescription("View the Neo-Pop WANTED poster & Gold bounties on undefeated 5+ win-streak Duel champions"),
  new SlashCommandBuilder()
    .setName("team")
    .setDescription("Save or view your 1–3 card Duel Loadout (auto-used in kduel 1v1 / 3v3 & Rematches)")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("View, set, or clear your Duel Loadout")
        .setRequired(false)
        .addChoices(
          { name: "View Loadout", value: "view" },
          { name: "Set Loadout Cards", value: "set" },
          { name: "Clear Loadout", value: "clear" }
        )
    )
    .addStringOption((opt) =>
      opt
        .setName("cards")
        .setDescription("1 to 3 card codes separated by spaces (e.g. abc def ghi)")
        .setRequired(false)
        .setMaxLength(48)
    ),
  new SlashCommandBuilder()
    .setName("crown")
    .setDescription("Global Cursed Crown — 1-click steal the 10-Ticket + 1,000g Global Throne"),
  new SlashCommandBuilder()
    .setName("surge")
    .setDescription("Check the 100-Drop Server Surge meter for the next 5★ Hot-Potato Snatch Boss Drop")
    .addBooleanOption((opt) =>
      opt
        .setName("trigger")
        .setDescription("Moderators only: manually unleash a live 5★ Hot-Potato Surge drop right now")
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("awaken")
    .setDescription("Mythic Card Awakening — enhance a 5★ card across Tiers I–IV (5→10→15→25 Tickets) for +30% Effort")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code (leave blank for your most recent card)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("forge")
    .setDescription("All-in-one Card Forge — polish stars, roll morphs, awaken & lock from one live view")
    .addStringOption((opt) =>
      opt
        .setName("code")
        .setDescription("Card code to forge (leave blank for your most recent card)")
        .setRequired(false)
        .setMaxLength(16)
    ),
  new SlashCommandBuilder()
    .setName("pass")
    .setDescription("30-Tier Collector Season Pass — earn Gold, Ink, Dust, Glass Stars & Tier-30 Mythic Frame"),
].map((cmd) => cmd.toJSON());

export function formatStars(stars: StarTier): string {
  return "★".repeat(stars) + "☆".repeat(5 - stars);
}

export function formatPrintTierTag(printNumber: number): string {
  const tier = getPrintTier(printNumber);
  if (tier === "gold") return `#${printNumber} (Gold Low-Print)`;
  if (tier === "silver") return `#${printNumber} (Silver Chrome)`;
  return `#${printNumber}`;
}

export function formatDurationMs(ms: number): string {
  const safe = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function formatOwnerDisplay(ownerId: string): string {
  if (ownerId === DEFAULT_PLAYER_ID) {
    return "Web Studio Vault";
  }
  if (/^\d{15,22}$/.test(ownerId)) {
    return `<@${ownerId}>`;
  }
  return `Collector \`${ownerId.slice(0, 24)}\``;
}

export function buildClaimCustomId(
  dropOwnerId: string,
  slotIndex: number,
  cardCode: string
): string {
  return `${CLAIM_BUTTON_PREFIX}:${dropOwnerId}:${slotIndex}:${cardCode}`;
}

export function parseClaimCustomId(
  customId: string
): { dropOwnerId: string; slotIndex: number; cardCode: string } | null {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== CLAIM_BUTTON_PREFIX) return null;
  const [, dropOwnerId, slotRaw, cardCode] = parts;
  if (!dropOwnerId || dropOwnerId.length > 64) return null;
  if (!/^[0-2]$/.test(slotRaw)) return null;
  if (!cardCode || !/^[a-z0-9-]{2,16}$/i.test(cardCode)) return null;
  return {
    dropOwnerId,
    slotIndex: Number(slotRaw),
    cardCode,
  };
}

export function buildClaimButtonSpecs(
  dropOwnerId: string,
  slots: readonly ActiveDropSlot[]
): DiscordButtonSpec[] {
  return slots.map((slot) => {
    const slotNum = slot.slotIndex + 1;
    const attemptCount = slot.attemptCount ?? 0;

    if (slot.claimed) {
      return {
        customId: buildClaimCustomId(dropOwnerId, slot.slotIndex, slot.card.code),
        label: String(slotNum),
        disabled: true,
        style: "secondary",
      };
    }

    if (slot.contestResolvesAt && attemptCount > 0) {
      return {
        customId: buildClaimCustomId(dropOwnerId, slot.slotIndex, slot.card.code),
        label: String(slotNum),
        disabled: false,
        style: "danger",
      };
    }

    return {
      customId: buildClaimCustomId(dropOwnerId, slot.slotIndex, slot.card.code),
      label: String(slotNum),
      disabled: false,
      style: "primary",
    };
  });
}

export function buildInventoryCustomId(
  viewerUserId: string,
  tab: InventoryTab,
  targetUserId?: string
): string {
  if (targetUserId && targetUserId !== viewerUserId) {
    return `${INVENTORY_TAB_PREFIX}:${viewerUserId}:${targetUserId}:${tab}`;
  }
  return `${INVENTORY_TAB_PREFIX}:${viewerUserId}:${tab}`;
}

export function parseInventoryCustomId(
  customId: string
): { userId: string; targetUserId: string; tab: InventoryTab } | null {
  const parts = customId.split(":");
  if (parts[0] !== INVENTORY_TAB_PREFIX) return null;
  let userId = "";
  let targetUserId = "";
  let tab = "";
  if (parts.length === 3) {
    [, userId, tab] = parts;
    targetUserId = userId;
  } else if (parts.length === 4) {
    [, userId, targetUserId, tab] = parts;
  } else {
    return null;
  }
  if (!userId || userId.length > 64 || !targetUserId || targetUserId.length > 64) return null;
  if (tab !== "wallet" && tab !== "materials" && tab !== "items" && tab !== "cosmetics") {
    return null;
  }
  return { userId, targetUserId, tab };
}

export function buildInventoryTabButtons(
  viewerUserId: string,
  activeTab: InventoryTab,
  targetUserId?: string
): DiscordButtonSpec[] {
  const tabs: { id: InventoryTab; label: string }[] = [
    { id: "wallet", label: "Wallet" },
    { id: "materials", label: "Materials" },
    { id: "items", label: "Items" },
    { id: "cosmetics", label: "Cosmetics" },
  ];

  return tabs.map((t) => ({
    customId: buildInventoryCustomId(viewerUserId, t.id, targetUserId),
    label: t.label,
    disabled: t.id === activeTab,
    style: t.id === activeTab ? "primary" : "secondary",
  }));
}

export function buildWishlistSelectCustomId(
  action: WishlistAction,
  ownerUserId: string
): string {
  return `${WISHLIST_SELECT_PREFIX}:${action}:${ownerUserId}`;
}

export function parseWishlistSelectCustomId(
  customId: string
): { action: WishlistAction; ownerUserId: string } | null {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== WISHLIST_SELECT_PREFIX) return null;
  const [, action, ownerUserId] = parts;
  if (action !== "add" && action !== "remove") return null;
  if (!ownerUserId || ownerUserId.length > 64) return null;
  return { action, ownerUserId };
}

export function buildDiscordSelectRow(
  spec: DiscordSelectMenuSpec
): ActionRowBuilder<StringSelectMenuBuilder> {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(spec.customId)
    .setPlaceholder(spec.placeholder)
    .addOptions(
      spec.options.slice(0, 25).map((opt) => {
        const option = new StringSelectMenuOptionBuilder()
          .setLabel(opt.label.slice(0, 100))
          .setValue(opt.value.slice(0, 100));
        if (opt.description) {
          option.setDescription(opt.description.slice(0, 100));
        }
        if (opt.emoji) {
          option.setEmoji(opt.emoji);
        }
        return option;
      })
    );

  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

export function buildReplyComponents(
  reply: DiscordCommandReply
): Array<ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>> {
  const rows: Array<
    ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>
  > = [];
  if (reply.selectMenu && reply.selectMenu.options.length > 0) {
    rows.push(buildDiscordSelectRow(reply.selectMenu));
  }
  if (reply.buttonRows && reply.buttonRows.length > 0) {
    for (const rowButtons of reply.buttonRows) {
      if (rowButtons.length > 0) {
        rows.push(buildDiscordActionRow(rowButtons.slice(0, 5)));
      }
    }
  } else if (reply.buttons && reply.buttons.length > 0) {
    rows.push(buildDiscordActionRow(reply.buttons.slice(0, 5)));
  }
  return rows;
}

export function buildDiscordActionRow(
  buttons: readonly DiscordButtonSpec[]
): ActionRowBuilder<ButtonBuilder> {
  const row = new ActionRowBuilder<ButtonBuilder>();
  for (const spec of buttons) {
    const style =
      spec.style === "success"
        ? ButtonStyle.Success
        : spec.style === "danger"
          ? ButtonStyle.Danger
          : spec.style === "secondary"
            ? ButtonStyle.Secondary
            : ButtonStyle.Primary;
    const btn = new ButtonBuilder()
      .setCustomId(spec.customId)
      .setLabel(spec.label)
      .setStyle(style)
      .setDisabled(spec.disabled);
    if (spec.emoji) {
      btn.setEmoji(spec.emoji);
    }
    row.addComponents(btn);
  }
  return row;
}

export function toDiscordAttachment(attachment: {
  buffer: Buffer;
  filename: string;
}): AttachmentBuilder {
  return new AttachmentBuilder(attachment.buffer, { name: attachment.filename });
}

function errorReply(title: string, description: string): DiscordCommandReply {
  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_ERROR)
      .setTitle(title)
      .setDescription(description),
  };
}

function formatDustPayout(payout: AggregatedBurnPayout): string {
  const entries = (Object.entries(payout.dust) as [DustSlug, number][]).filter(
    ([, qty]) => qty > 0
  );
  if (entries.length === 0) return "None";
  return entries
    .map(([slug, qty]) => {
      const starNum = slug.replace("dust_", "");
      return `**+${qty}×** ${starNum}★ Star Dust`;
    })
    .join(" · ");
}

export async function handleDropCommand(
  db: KageraDatabase,
  userId: string,
  options: {
    useDropPass?: boolean;
    guildId?: string | null;
    now?: number;
    randomFn?: () => number;
    allowRemoteAutoFetch?: boolean;
  } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const useDropPass = Boolean(options.useDropPass);

  let slots: ActiveDropSlot[];
  let dropState: ReturnType<typeof performThreeCardDropTx>["state"];
  let weekendBoostActive = false;
  let bonusGlassStarAwarded = false;
  let dropPartyActive = false;
  let dropPartyGoldBonus = 0;
  let crownLuckActive = false;
  let surgeProgress: { drops: number; threshold: number; triggered: boolean } | null = null;
  try {
    const result = performThreeCardDropTx(db, userId, {
      useDropPass,
      guildId: options.guildId ?? null,
      now,
      randomFn: options.randomFn,
    });
    slots = result.drop;
    dropState = result.state;
    weekendBoostActive = result.weekendBoostActive;
    bonusGlassStarAwarded = result.bonusGlassStarAwarded;
    dropPartyActive = result.dropPartyActive;
    dropPartyGoldBonus = result.dropPartyGoldBonus;
    crownLuckActive = result.crownLuckActive;
    surgeProgress = result.surgeProgress;
    // Season Pass XP + Effort-Driven Clan War drop points (4★ = +20, 5★ = +80)
    awardSeasonPassXpTx(db, userId, SEASON_XP_SOURCES.drop, now);
    const warDropPts = slots.reduce(
      (sum, s) => sum + (s.card.stars >= 5 ? 80 : s.card.stars === 4 ? 20 : 0),
      0
    );
    if (warDropPts > 0) recordClanWarPointsTx(db, userId, "drop", warDropPts, now);
  } catch (err) {
    if (err instanceof EconomyError) {
      const state = getFullState(db, userId, now);
      const remainingMs =
        state.lastDropAt !== null
          ? Math.max(0, state.lastDropAt + DROP_COOLDOWN_MS - now)
          : 0;
      const message =
        remainingMs > 0
          ? `Wait **${formatDurationMs(remainingMs)}** before dropping again.`
          : err.message;
      return errorReply("Drop Unavailable", message);
    }
    throw err;
  }

  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);

  const renderInputs = await Promise.all(
    slots.map(async (slot) => {
      const resolved = await resolveAndLoadServerCardArtwork(
        db,
        slot.card.characterId,
        rosterArtUrls,
        rosterArtCrops,
        slot.card.customPortraitUrl,
        { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
      );
      const wishlistCount = getCharacterWishlistCountFromDb(db, slot.card.characterId);
      const isWishlisted = dropState.wishlistedCharacterIds.includes(slot.card.characterId);
      return {
        card: slot.card,
        wishlistCount,
        isWishlisted,
        artwork: resolved.artwork,
        crop: resolved.crop,
        timeSec: 0.75 + slot.slotIndex * 0.45,
      };
    })
  );

  const pngBuffer = await renderTripleDropSpreadPng(renderInputs);
  const filename = `kagera-drop-${slots.map((s) => s.card.code).join("-")}.png`;

  const hasLowPrintOrMint = slots.some(
    (s) => s.card.printNumber <= 9 || s.card.stars === 5
  );
  const charmActive =
    dropState.wishlistCharmUntil !== null && dropState.wishlistCharmUntil > now;

  const bannerPity = getUserBannerAndPity(db, userId);
  const modifiers = [
    useDropPass ? "Drop Pass" : null,
    crownLuckActive ? "Cursed Crown 2× 5★" : null,
    weekendBoostActive ? "Weekend 2×" : null,
    dropPartyActive ? "Drop Party" : null,
    charmActive ? "Wishlist Charm" : null,
    bannerPity.banner.id !== "standard" ? bannerPity.banner.name : null,
  ].filter((m): m is string => m !== null);

  // Live Wishlist Drop Alerts: ping players whose wishlisted character just spawned
  const wishlistersMap = getWishlistersForCharacters(
    db,
    slots.map((s) => s.card.characterId)
  );
  const alertSegments: string[] = [];
  const pingedUsers = new Set<string>();
  for (const slot of slots) {
    const users = (wishlistersMap.get(slot.card.characterId) ?? []).filter((uid) => {
      if (pingedUsers.size >= 10) return false;
      pingedUsers.add(uid);
      return true;
    });
    if (users.length > 0) {
      const ch = getCharacterById(slot.card.characterId);
      alertSegments.push(`${users.map((u) => `<@${u}>`).join(" ")} — **${ch.name}** dropped!`);
    }
  }
  const wishlistAlertContent =
    alertSegments.length > 0 ? `Wishlist Alert: ${alertSegments.join(" · ")}` : undefined;

  const bountyDropTags: string[] = [];
  for (const slot of slots) {
    const matches = findMatchingOpenBountiesForCard(
      db,
      {
        characterId: slot.card.characterId,
        printNumber: slot.card.printNumber,
        stars: slot.card.stars,
      },
      now
    );
    if (matches.length > 0) {
      const ch = getCharacterById(slot.card.characterId);
      bountyDropTags.push(`**${ch.name}** — **${matches[0].rewardGold.toLocaleString()}g**`);
    }
  }

  const bonusLines = [
    bonusGlassStarAwarded ? "✦ **Weekend Bonus:** +1 Glass Star Entity!" : null,
    dropPartyGoldBonus > 0 ? `✦ **Drop Party Bonus:** +${dropPartyGoldBonus} Gold!` : null,
    bountyDropTags.length > 0 ? `🎯 **BOUNTY ON BOARD:** ${bountyDropTags.join(" · ")}` : null,
  ].filter((l): l is string => l !== null);
  const weekendBonusLine = bonusLines.length > 0 ? `\n${bonusLines.join(" · ")}` : "";

  const surgeFooterPart = surgeProgress
    ? surgeProgress.triggered
      ? ` · Surge: 100/100`
      : ` · Surge: ${surgeProgress.drops}/${surgeProgress.threshold}`
    : "";

  const embed = new EmbedBuilder()
    .setColor(hasLowPrintOrMint ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY)
    .setDescription(
      `${formatOwnerDisplay(userId)} is dropping 3 cards!${modifiers.length > 0 ? ` (${modifiers.join(" · ")})` : ""}${weekendBonusLine}`
    )
    .setFooter({
      text: `Banner: ${bannerPity.banner.name} · 5★ Pity: ${bannerPity.pityDropsSince5Star}/${bannerPity.hardPityTarget}${surgeFooterPart}`,
    })
    .setImage(`attachment://${filename}`);

  return {
    content: wishlistAlertContent,
    embed,
    attachment: { buffer: pngBuffer, filename },
    buttons: buildClaimButtonSpecs(userId, slots),
    surgeTriggered: Boolean(surgeProgress?.triggered),
  };
}

function buildClaimOutcomeEmbed(params: {
  claimedCard: OwnedCard;
  dropOwnerId: string;
  winnerUserId: string;
  attemptCount: number;
  rivalCount: number;
  wasStolen: boolean;
  wonByDropperPriority: boolean;
}): { announcement: string; embed: EmbedBuilder } {
  const {
    claimedCard,
    dropOwnerId,
    winnerUserId,
    attemptCount,
    wasStolen,
  } = params;

  const ch = getCharacterById(claimedCard.characterId);

  let announcement: string;
  if (attemptCount > 1) {
    announcement = `**${attemptCount} players** fought for **${ch.name}** — ${formatOwnerDisplay(winnerUserId)} took \`${claimedCard.code}\`.`;
  } else if (wasStolen) {
    announcement = `${formatOwnerDisplay(winnerUserId)} took **${ch.name}** \`${claimedCard.code}\` from ${formatOwnerDisplay(dropOwnerId)}'s drop.`;
  } else {
    announcement = `${formatOwnerDisplay(winnerUserId)} took **${ch.name}** \`${claimedCard.code}\`.`;
  }

  const embedColor =
    claimedCard.printNumber <= 9 || claimedCard.stars === 5
      ? EMBED_COLOR_GOLD
      : wasStolen
        ? EMBED_COLOR_PRIMARY
        : EMBED_COLOR_SUCCESS;

  const embed = new EmbedBuilder()
    .setColor(embedColor)
    .setTitle("Card Claimed")
    .setDescription(announcement);

  return { announcement, embed };
}

export function handleClaimButton(
  db: KageraDatabase,
  claimerUserId: string,
  customId: string,
  now: number = Date.now(),
  options: { contestWindowMs?: number } = {}
): DiscordClaimButtonResult {
  const parsed = parseClaimCustomId(customId);
  if (!parsed) {
    return {
      ok: false,
      ephemeralMessage: "Invalid claim button payload.",
    };
  }

  try {
    const result = attemptDiscordDropSlotTx(
      db,
      parsed.dropOwnerId,
      claimerUserId,
      parsed.slotIndex,
      parsed.cardCode,
      {
        now,
        contestWindowMs: options.contestWindowMs ?? 0,
      }
    );

    const updatedButtons = buildClaimButtonSpecs(parsed.dropOwnerId, result.slots);
    const slotNum = parsed.slotIndex + 1;
    const ch = getCharacterById(result.characterId);
    const playerWord = result.attemptCount === 1 ? "player" : "players";

    if (result.status === "already_claimed") {
      const ownerNote = result.claimedBy ? ` by ${formatOwnerDisplay(result.claimedBy)}` : "";
      return {
        ok: false,
        status: "already_claimed",
        ephemeralMessage: `**${ch.name}** \`[${result.cardCode}]\` already claimed${ownerNote} (${result.attemptCount} ${playerWord}).`,
        updatedButtons,
        attemptCount: result.attemptCount,
        rivalCount: result.rivalCount,
        dropOwnerId: parsed.dropOwnerId,
        slotIndex: parsed.slotIndex,
        cardCode: result.cardCode,
      };
    }

    if (result.status === "contested") {
      const contestKey = `${parsed.dropOwnerId}:${parsed.slotIndex}:${result.cardCode.toLowerCase()}`;
      const ephemeralMessage = result.alreadyTriedByClaimer
        ? `Already fighting for #${slotNum} **${ch.name}** (${result.attemptCount} fighting).`
        : `Fighting for #${slotNum} **${ch.name}** (${result.attemptCount} fighting).`;

      return {
        ok: true,
        status: "contested",
        ephemeralMessage,
        updatedButtons,
        attemptCount: result.attemptCount,
        rivalCount: result.rivalCount,
        contestKey,
        resolvesAt: result.resolvesAt,
        isNewContest: result.isNewContest,
        dropOwnerId: parsed.dropOwnerId,
        slotIndex: parsed.slotIndex,
        cardCode: result.cardCode,
      };
    }

    if (!result.claimedCard) {
      return {
        ok: false,
        ephemeralMessage: "Unable to complete claim for this card.",
      };
    }

    recordQuestEventTx(db, claimerUserId, "claim", 1, now);
    if (result.wasStolen || result.rivalCount > 0) {
      recordCardDropContestLegacy(db, result.claimedCard.code, {
        wasStolen: Boolean(result.wasStolen),
        rivalCount: result.rivalCount,
        winnerId: claimerUserId,
        dropperId: parsed.dropOwnerId,
        now,
      });
    }

    const { announcement: baseAnnouncement, embed } = buildClaimOutcomeEmbed({
      claimedCard: result.claimedCard,
      dropOwnerId: parsed.dropOwnerId,
      winnerUserId: claimerUserId,
      attemptCount: result.attemptCount,
      rivalCount: result.rivalCount,
      wasStolen: Boolean(result.wasStolen),
      wonByDropperPriority: Boolean(result.wonByDropperPriority),
    });
    const bountyAlert = buildBountyMatchAlertLine(
      db,
      { ...result.claimedCard, ownerId: claimerUserId },
      now
    );
    const announcement = bountyAlert ? `${baseAnnouncement}\n${bountyAlert}` : baseAnnouncement;

    return {
      ok: true,
      status: "claimed",
      publicAnnouncement: announcement,
      embed,
      updatedButtons,
      claimedCard: result.claimedCard,
      attemptCount: result.attemptCount,
      rivalCount: result.rivalCount,
      wasStolen: Boolean(result.wasStolen),
      wonByDropperPriority: Boolean(result.wonByDropperPriority),
      dropOwnerId: parsed.dropOwnerId,
      slotIndex: parsed.slotIndex,
      cardCode: result.cardCode,
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      if (err.statusCode === 410) {
        const disabledButtons: DiscordButtonSpec[] = [0, 1, 2].map((idx) => ({
          customId: buildClaimCustomId(parsed.dropOwnerId, idx, `exp${idx}`),
          label: String(idx + 1),
          disabled: true,
          style: "secondary",
        }));
        return {
          ok: false,
          status: "expired",
          ephemeralMessage: err.message,
          updatedButtons: disabledButtons,
        };
      }
      return {
        ok: false,
        ephemeralMessage: err.message,
      };
    }
    throw err;
  }
}

export function handleResolveDropContest(
  db: KageraDatabase,
  dropOwnerId: string,
  slotIndex: number,
  cardCode: string,
  now: number = Date.now()
): DiscordDropContestResolveResult {
  const res = resolveDiscordDropContestTx(db, dropOwnerId, slotIndex, cardCode, now);
  const updatedButtons =
    res.slots.length > 0 ? buildClaimButtonSpecs(dropOwnerId, res.slots) : undefined;

  if (!res.resolved || !res.claimedCard || !res.winnerUserId) {
    return {
      resolved: false,
      alreadyClaimed: res.alreadyClaimed,
      updatedButtons,
      winnerUserId: res.winnerUserId,
      attemptCount: res.attemptCount,
      rivalCount: res.rivalCount,
      wasStolen: res.wasStolen,
      wonByDropperPriority: res.wonByDropperPriority,
    };
  }

  recordQuestEventTx(db, res.winnerUserId, "claim", 1, now);
  if (res.wasStolen || res.rivalCount > 0) {
    recordCardDropContestLegacy(db, res.claimedCard.code, {
      wasStolen: Boolean(res.wasStolen),
      rivalCount: res.rivalCount,
      winnerId: res.winnerUserId,
      dropperId: dropOwnerId,
      now,
    });
  }

  const { announcement: baseAnnouncement, embed } = buildClaimOutcomeEmbed({
    claimedCard: res.claimedCard,
    dropOwnerId,
    winnerUserId: res.winnerUserId,
    attemptCount: res.attemptCount,
    rivalCount: res.rivalCount,
    wasStolen: res.wasStolen,
    wonByDropperPriority: res.wonByDropperPriority,
  });
  const bountyAlert = buildBountyMatchAlertLine(
    db,
    { ...res.claimedCard, ownerId: res.winnerUserId },
    now
  );
  const announcement = bountyAlert ? `${baseAnnouncement}\n${bountyAlert}` : baseAnnouncement;

  return {
    resolved: true,
    alreadyClaimed: false,
    publicAnnouncement: announcement,
    embed,
    updatedButtons,
    claimedCard: res.claimedCard,
    winnerUserId: res.winnerUserId,
    attemptCount: res.attemptCount,
    rivalCount: res.rivalCount,
    wasStolen: res.wasStolen,
    wonByDropperPriority: res.wonByDropperPriority,
  };
}

export async function handleViewCommand(
  db: KageraDatabase,
  viewerUserId: string,
  rawCode: string,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const cleaned = rawCode.trim();
  const lookup = cleaned
    ? getCardByCode(db, cleaned)
    : getLatestCardForUser(db, viewerUserId);

  if (!lookup) {
    if (!cleaned) {
      return errorReply(
        "No Cards Yet",
        "You don't own any claimed cards yet. Run `/drop` first or pass a card code (e.g. `/view k7m`)."
      );
    }
    return errorReply(
      "Card Not Found",
      `No card with code \`[${cleaned}]\` exists in the KAGERA vault.`
    );
  }

  const { card, ownerId, wishlistCount, isOwnerWishlisted } = lookup;
  const character = getCharacterById(card.characterId);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, ownerId);

  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    card.characterId,
    rosterArtUrls,
    rosterArtCrops,
    card.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const pngBuffer = await renderSingleCardPng({
    card,
    wishlistCount,
    isWishlisted: isOwnerWishlisted,
    artwork: resolved.artwork,
    crop: resolved.crop,
    timeSec: 1.1,
  });

  const filename = `kagera-card-${card.code}.png`;
  const limited = character.limitedEdition;
  const codeDisplay = isOgCode(card.code)
    ? `\`[${card.code}]\` · OG 3-Char`
    : `\`[${card.code}]\``;

  if (limited?.hideStarsAndPrint) {
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_GOLD)
      .setTitle(`${character.name} · ${limited.editionLabel}`)
      .setDescription(
        `Owner: ${formatOwnerDisplay(ownerId)}${ownerId === viewerUserId ? " *(You)*" : ""}`
      )
      .addFields(
        { name: "Card Code", value: `\`[${card.code}]\``, inline: true },
        { name: "Edition", value: `**${limited.editionLabel}**`, inline: true },
        { name: "Availability", value: "Limited Time Only", inline: true }
      )
      .setImage(`attachment://${filename}`);

    return {
      embed,
      attachment: { buffer: pngBuffer, filename },
    };
  }

  const conditionText =
    card.stars === 5
      ? card.isNaturalMint
        ? "★★★★★ · Natural Mint (Original 5★ Pull)"
        : "★★★★★ · Polished Mint (Upgraded)"
      : `${formatStars(card.stars)} (${card.stars}★ Condition)`;

  const embed = new EmbedBuilder()
    .setColor(
      card.isAwakened || card.printNumber <= 9 || card.stars === 5
        ? EMBED_COLOR_GOLD
        : EMBED_COLOR_PRIMARY
    )
    .setTitle(
      card.isAwakened && card.awakenedTitle
        ? `✦ ${character.name} — ${card.awakenedTitle} · ${character.series}`
        : `${character.name} · ${character.series}`
    )
    .setDescription(
      `Owner: ${formatOwnerDisplay(ownerId)}${ownerId === viewerUserId ? " *(You)*" : ""}`
    )
    .addFields(
      { name: "Card Code", value: codeDisplay, inline: true },
      { name: "Print Number", value: formatPrintTierTag(card.printNumber), inline: true },
      {
        name: "Quality",
        value: card.isAwakened
          ? `${conditionText} · ✦ **${card.awakenedTier === 4 ? "Mythic IV (+30%)" : card.awakenedTier === 3 ? "Awakened III (+22%)" : card.awakenedTier === 2 ? "Awakened II (+15%)" : "Awakened I (+8%)"} Effort**`
          : conditionText,
        inline: false,
      }
    )
    .setImage(`attachment://${filename}`);

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
  };
}

export async function handleLimitedEventCommand(
  db: KageraDatabase,
  userId: string,
  options: { now?: number; eventId?: string; allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const eventId = options.eventId ?? KAGERA_DEC_2026_ID;
  try {
    const { card, character } = claimLimitedCardTx(db, userId, eventId, now);
    const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);
    const resolved = await resolveAndLoadServerCardArtwork(
      db,
      card.characterId,
      rosterArtUrls,
      rosterArtCrops,
      card.customPortraitUrl,
      { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
    );
    const pngBuffer = await renderSingleCardPng({
      card,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: resolved.artwork,
      crop: resolved.crop,
      timeSec: 1.1,
    });
    const filename = `kagera-limited-${card.code}.png`;
    const editionLabel = character.limitedEdition?.editionLabel ?? "December 2026";
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_GOLD)
      .setTitle(`Limited Edition · ${editionLabel}`)
      .setDescription(
        `${formatOwnerDisplay(userId)} claimed **${character.name}** (${editionLabel}) · \`[${card.code}]\`.`
      )
      .setImage(`attachment://${filename}`);

    return {
      embed,
      attachment: { buffer: pngBuffer, filename },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return errorReply("Limited Edition Unavailable", err.message);
    }
    throw err;
  }
}

const COLLECTION_PAGE_SIZE = 15;

export function buildCollectionNavCustomId(
  viewerUserId: string,
  page: number,
  sort: CollectionSortMode,
  filter: string,
  slot: "prev" | "next" | "sort" = "sort",
  targetUserId?: string
): string {
  const rawFilter = filter.trim().slice(0, 36);
  const payload =
    targetUserId && targetUserId !== viewerUserId ? `@${targetUserId}|${rawFilter}` : rawFilter;
  const safeFilter = encodeURIComponent(payload).slice(0, 56);
  return `${COLLECTION_NAV_PREFIX}:${viewerUserId}:${slot}:${page}:${sort}:${safeFilter}`;
}

function parseCollectionSortToken(raw: string): CollectionSortMode | null {
  const lower = raw.trim().toLowerCase();
  if (lower === "print" || lower === "p" || lower === "lp") return "print";
  if (lower === "stars" || lower === "star" || lower === "s" || lower === "quality") return "stars";
  if (lower === "effort" || lower === "eff" || lower === "e" || lower === "power") return "effort";
  if (lower === "recent" || lower === "newest" || lower === "new" || lower === "r" || lower === "date") {
    return "recent";
  }
  return null;
}

export function handleCollectionCommand(
  db: KageraDatabase,
  userId: string,
  options: {
    sort?: CollectionSortMode;
    filter?: string;
    page?: number;
    now?: number;
    viewerUserId?: string;
  } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const viewerUserId = options.viewerUserId ?? userId;
  const isSelf = viewerUserId === userId;
  const privacy = getUserPrivacySettings(db, userId);

  if (!isSelf && privacy.hideCollection) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("🔒 Private Collection")
        .setDescription(`${formatOwnerDisplay(userId)} has set their **Collection** to private.`),
    };
  }

  let sort: CollectionSortMode = options.sort ?? "print";
  const rawFilterInput = (options.filter ?? "").trim();
  const state = getFullState(db, userId, now);

  if (state.cards.length === 0) {
    return {
      ephemeral: isSelf && privacy.hideCollection,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("KAGERA Collection · 0 Cards")
        .setDescription(
          isSelf
            ? `${formatOwnerDisplay(userId)}, your vault is currently empty.\nRun \`/drop\` to pull 3 full-art cards or \`/daily\` to claim your daily Gold & Drop Tickets.`
            : `${formatOwnerDisplay(userId)}'s vault is currently empty.`
        ),
    };
  }

  // Pre-compute duplicate character counts & player's wishlist set for instant power filters
  const charCounts = new Map<string, number>();
  for (const c of state.cards) {
    charCounts.set(c.characterId, (charCounts.get(c.characterId) ?? 0) + 1);
  }
  let wishlistSet: Set<string> | null = null;
  const getWishlistSet = (): Set<string> => {
    if (!wishlistSet) {
      const rows = db
        .prepare(`SELECT character_id FROM user_wishlists WHERE user_id = ?`)
        .all(userId) as Array<{ character_id: string }>;
      wishlistSet = new Set(rows.map((r) => r.character_id));
    }
    return wishlistSet;
  };

  let filteredCards = state.cards;
  const badgeParts: string[] = [];
  const freeTextTokens: string[] = [];
  let dupesFiltered = false;

  const filterTokens = rawFilterInput.split(/\s+/).filter(Boolean);
  for (const rawTok of filterTokens) {
    const tok = rawTok.toLowerCase();

    const sortMatch = /^(?:sort|order|o):([a-z]+)$/.exec(tok);
    if (sortMatch) {
      const parsedSort = parseCollectionSortToken(sortMatch[1]);
      if (parsedSort) {
        sort = parsedSort;
        continue;
      }
    }

    const starExpr = /^(?:(?:s|star|stars)(:|>=|<=|>|<|=)([1-5])|([1-5])(?:\*|★)?)$/.exec(tok);
    if (starExpr) {
      const op = starExpr[1] ?? "=";
      const val = Number(starExpr[2] ?? starExpr[3]) as StarTier;
      filteredCards = filteredCards.filter((c) => {
        if (op === ">=") return c.stars >= val;
        if (op === "<=") return c.stars <= val;
        if (op === ">") return c.stars > val;
        if (op === "<") return c.stars < val;
        return c.stars === val;
      });
      badgeParts.push(op === "=" || op === ":" ? `${val}★` : `s${op}${val}★`);
      continue;
    }

    const printExpr = /^(?:p|print)(:|>=|<=|>|<|=)(\d+)$/.exec(tok);
    if (printExpr) {
      const op = printExpr[1];
      const val = Number.parseInt(printExpr[2], 10);
      filteredCards = filteredCards.filter((c) => {
        if (op === ">=") return c.printNumber >= val;
        if (op === "<=") return c.printNumber <= val;
        if (op === ">") return c.printNumber > val;
        if (op === "<") return c.printNumber < val;
        return c.printNumber === val;
      });
      badgeParts.push(op === ":" || op === "=" ? `#${val}` : `p${op}${val}`);
      continue;
    }

    if (tok === "dupes" || tok === "dupe" || tok === "duplicates") {
      filteredCards = filteredCards.filter((c) => (charCounts.get(c.characterId) ?? 0) >= 2);
      badgeParts.push("Dupes");
      dupesFiltered = true;
    } else if (tok === "locked" || tok === "lock") {
      filteredCards = filteredCards.filter((c) => Boolean(c.isLocked));
      badgeParts.push("Locked");
    } else if (tok === "unlocked" || tok === "unlock") {
      filteredCards = filteredCards.filter((c) => !c.isLocked);
      badgeParts.push("Unlocked");
    } else if (tok === "tagged") {
      filteredCards = filteredCards.filter((c) => Boolean(c.tag && c.tag.trim().length > 0));
      badgeParts.push("Tagged");
    } else if (tok === "untagged") {
      filteredCards = filteredCards.filter((c) => !c.tag || c.tag.trim().length === 0);
      badgeParts.push("Untagged");
    } else if (tok === "mint" || tok === "natural") {
      filteredCards = filteredCards.filter((c) => Boolean(c.isNaturalMint));
      badgeParts.push("Natural Mint");
    } else if (tok === "lp" || tok === "lowprint" || tok === "low") {
      filteredCards = filteredCards.filter((c) => c.printNumber <= 9);
      badgeParts.push("Low-Print");
    } else if (tok === "og") {
      filteredCards = filteredCards.filter((c) => isOgCode(c.code));
      badgeParts.push("OG");
    } else if (tok === "framed" || tok === "frame") {
      filteredCards = filteredCards.filter((c) => Boolean(c.frameInstanceId));
      badgeParts.push("Framed");
    } else if (tok === "unframed") {
      filteredCards = filteredCards.filter((c) => !c.frameInstanceId);
      badgeParts.push("Unframed");
    } else if (tok === "morphed" || tok === "morph") {
      filteredCards = filteredCards.filter(
        (c) => Boolean(c.cosmetics.morph && c.cosmetics.morph !== "default_silver")
      );
      badgeParts.push("Morphed");
    } else if (tok === "unmorphed") {
      filteredCards = filteredCards.filter(
        (c) => !c.cosmetics.morph || c.cosmetics.morph === "default_silver"
      );
      badgeParts.push("Unmorphed");
    } else if (tok === "glow" || tok === "aura" || tok === "dyed") {
      filteredCards = filteredCards.filter((c) => Boolean(c.auraInstanceId));
      badgeParts.push("Glow/Aura");
    } else if (tok === "awakened" || tok === "awk" || tok === "mythic") {
      filteredCards = filteredCards.filter((c) => Boolean(c.isAwakened));
      badgeParts.push("✦ Awakened");
    } else if (tok === "wl" || tok === "wish" || tok === "wishlisted") {
      const wl = getWishlistSet();
      filteredCards = filteredCards.filter((c) => wl.has(c.characterId));
      badgeParts.push("Wishlisted");
    } else if (tok.startsWith("tag:") || tok.startsWith("#")) {
      const tagQuery = tok.startsWith("tag:") ? tok.slice(4) : tok.slice(1);
      filteredCards = filteredCards.filter((c) => (c.tag ?? "").toLowerCase() === tagQuery);
      badgeParts.push(`#${tagQuery}`);
    } else {
      freeTextTokens.push(tok);
    }
  }

  if (freeTextTokens.length > 0) {
    const queryStr = freeTextTokens.join(" ");
    filteredCards = filteredCards.filter((c) => {
      const ch = getCharacterById(c.characterId);
      return (
        ch.name.toLowerCase().includes(queryStr) ||
        ch.series.toLowerCase().includes(queryStr) ||
        c.code.toLowerCase() === queryStr ||
        (c.tag ?? "").toLowerCase().includes(queryStr)
      );
    });
    badgeParts.push(`"${queryStr}"`);
  }

  const filterBadge = badgeParts.length > 0 ? ` · ${badgeParts.join(" · ")}` : "";
  const canonicalFilter = filterTokens
    .filter((t) => !/^(?:sort|order|o):[a-z]+$/i.test(t))
    .join(" ")
    .toLowerCase();

  if (filteredCards.length === 0) {
    return {
      ephemeral: isSelf && privacy.hideCollection,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle(`KAGERA Collection${filterBadge} · 0 Matches`)
        .setDescription(
          `No cards matched \`${rawFilterInput}\`. Try \`kc s:5\`, \`kc p<20\`, \`kc dupes\`, \`kc framed\`, \`kc sort:effort\`, or \`kc gojo\`.`
        ),
    };
  }

  const effortCache = new Map<string, number>();
  const getEffort = (card: OwnedCard): number => {
    const hit = effortCache.get(card.code);
    if (hit !== undefined) return hit;
    const eff = computeCardStats(card).effort;
    effortCache.set(card.code, eff);
    return eff;
  };

  const sorted = [...filteredCards].sort((a, b) => {
    if (sort === "print") {
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      if (b.stars !== a.stars) return b.stars - a.stars;
      return b.droppedAt - a.droppedAt;
    }
    if (sort === "stars") {
      if (b.stars !== a.stars) return b.stars - a.stars;
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      return b.droppedAt - a.droppedAt;
    }
    if (sort === "effort") {
      const diff = getEffort(b) - getEffort(a);
      if (diff !== 0) return diff;
      if (a.printNumber !== b.printNumber) return a.printNumber - b.printNumber;
      return b.stars - a.stars;
    }
    return b.droppedAt - a.droppedAt;
  });

  const totalPages = Math.max(1, Math.ceil(sorted.length / COLLECTION_PAGE_SIZE));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(options.page ?? 1)));
  const offset = (safePage - 1) * COLLECTION_PAGE_SIZE;
  const displaySlice = sorted.slice(offset, offset + COLLECTION_PAGE_SIZE);

  const lines = displaySlice.map((card, idx) => {
    const ch = getCharacterById(card.characterId);
    const ogTag = isOgCode(card.code) ? " `OG`" : "";
    const awkTier = Math.max(card.isAwakened ? 1 : 0, Math.min(4, Math.floor(card.awakenedTier ?? 0)));
    const awkTag =
      awkTier === 4
        ? " `✦IV`"
        : awkTier === 3
          ? " `✦III`"
          : awkTier === 2
            ? " `✦II`"
            : awkTier === 1
              ? " `✦I`"
              : "";
    const mintTag = card.isNaturalMint ? " (Mint)" : "";
    const lockTag = card.isLocked ? " [Locked]" : "";
    const marketTag = card.isListedOnMarket ? " [Market]" : "";
    const tagBadge = card.tag ? ` \`#${card.tag}\`` : "";
    const effortTag = sort === "effort" ? ` · **${getEffort(card)} Eff**` : "";
    const printBadge = card.printNumber <= 9 ? `**#${card.printNumber}**` : `#${card.printNumber}`;
    const num = String(offset + idx + 1).padStart(2, " ");
    if (ch.limitedEdition?.hideStarsAndPrint) {
      return `\`${num}.\` \`[${card.code}]\`${lockTag}${marketTag} · **${ch.limitedEdition.editionLabel}** — **${ch.name}**${tagBadge}`;
    }
    return `\`${num}.\` \`[${card.code}]\`${ogTag}${awkTag}${lockTag}${marketTag} · ${printBadge} · ${formatStars(card.stars)}${mintTag}${effortTag} — **${ch.name}** *(${ch.series})*${tagBadge}`;
  });

  const sortLabel =
    sort === "print"
      ? "Lowest Print"
      : sort === "stars"
        ? "Highest Stars"
        : sort === "effort"
          ? "Highest Effort"
          : "Most Recent";
  const privSuffix = isSelf && privacy.hideCollection ? " · 🔒 Private" : "";
  const footerNote = dupesFiltered
    ? `Page ${safePage}/${totalPages} · ${filteredCards.length} cards (${sortLabel}) · Tip: kmb dupes safely melts extra dupes${privSuffix}`
    : `Page ${safePage}/${totalPages} · ${filteredCards.length} card${filteredCards.length === 1 ? "" : "s"} (${sortLabel}) · Try kc s:5, kc p<20, kc dupes, kc framed${privSuffix}`;

  const sortRow: DiscordButtonSpec[] = (["print", "stars", "effort", "recent"] as const).map((mode) => ({
    customId: buildCollectionNavCustomId(viewerUserId, 1, mode, canonicalFilter, "sort", userId),
    label:
      mode === "print"
        ? "Sort: Print"
        : mode === "stars"
          ? "Sort: Stars"
          : mode === "effort"
            ? "Sort: Effort"
            : "Sort: Recent",
    disabled: mode === sort,
    style: mode === sort ? "primary" : "secondary",
  }));

  const buttonRows: DiscordButtonSpec[][] = [];
  if (totalPages > 1) {
    buttonRows.push([
      {
        customId: buildCollectionNavCustomId(
          viewerUserId,
          Math.max(1, safePage - 1),
          sort,
          canonicalFilter,
          "prev",
          userId
        ),
        label: "◀ Prev",
        disabled: safePage <= 1,
        style: "secondary",
      },
      {
        customId: `${COLLECTION_NAV_PREFIX}:${viewerUserId}:noop:${safePage}:${sort}:0`,
        label: `Page ${safePage} / ${totalPages}`,
        disabled: true,
        style: "secondary",
      },
      {
        customId: buildCollectionNavCustomId(
          viewerUserId,
          Math.min(totalPages, safePage + 1),
          sort,
          canonicalFilter,
          "next",
          userId
        ),
        label: "Next ▶",
        disabled: safePage >= totalPages,
        style: "secondary",
      },
    ]);
  }
  buttonRows.push(sortRow);

  const ownerHeader = !isSelf ? `${formatOwnerDisplay(userId)}\n\n` : "";

  return {
    ephemeral: isSelf && privacy.hideCollection,
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle(`Collection${filterBadge} · ${filteredCards.length}`)
      .setDescription(`${ownerHeader}${lines.join("\n")}`)
      .setFooter({ text: footerNote }),
    buttonRows,
  };
}

export function handleCollectionNavButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length < 5 || parts[0] !== COLLECTION_NAV_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid collection navigation button." };
  }
  const ownerId = parts[1];
  const hasSlot =
    parts[2] === "prev" || parts[2] === "next" || parts[2] === "sort" || parts[2] === "noop";
  const slot = hasSlot ? parts[2] : "legacy";
  const rawPage = hasSlot ? parts[3] : parts[2];
  const rawSort = hasSlot ? parts[4] : parts[3];
  const encodedFilter = hasSlot ? parts.slice(5).join(":") : parts.slice(4).join(":");

  if (ownerId !== clickingUserId) {
    return { ok: false, ephemeralMessage: "Open your own `kc` or `/collection` to browse pages." };
  }
  if (slot === "noop" || rawPage === "noop") {
    return { ok: false, ephemeralMessage: "Current page." };
  }
  const page = Number.parseInt(rawPage, 10);
  const sort: CollectionSortMode =
    rawSort === "stars" || rawSort === "effort" || rawSort === "recent" || rawSort === "print"
      ? rawSort
      : "print";
  let filter = "";
  try {
    filter = decodeURIComponent(encodedFilter);
  } catch {
    filter = encodedFilter;
  }

  let targetUserId = clickingUserId;
  const targetMatch = /^@([^|]+)\|([\s\S]*)$/.exec(filter);
  if (targetMatch) {
    targetUserId = targetMatch[1];
    filter = targetMatch[2];
  }

  const reply = handleCollectionCommand(db, targetUserId, {
    page: Number.isFinite(page) ? page : 1,
    sort,
    filter,
    now,
    viewerUserId: clickingUserId,
  });
  return { ok: true, reply };
}

export function buildBurnButtonCustomId(
  ownerId: string,
  action: "confirm" | "cancel",
  cardCode: string
): string {
  return `${BURN_BUTTON_PREFIX}:${ownerId}:${action}:${cardCode}`;
}

export function handleBurnCommand(
  db: KageraDatabase,
  userId: string,
  rawCode: string,
  now: number = Date.now()
): DiscordCommandReply {
  const cleaned = rawCode.trim();
  if (!cleaned) {
    return errorReply(
      "Missing Code",
      "Specify a card code (`k!b k7m`), multiple codes (`k!b c1 c2`), or `k!b dupes`."
    );
  }

  const tokens = cleaned.split(/[\s,]+/).filter(Boolean);
  const isDupesKeyword =
    tokens.length === 1 &&
    ["dupes", "dupe", "duplicates", "low", "quick"].includes(tokens[0].toLowerCase());
  if (tokens.length > 1 || isDupesKeyword) {
    return handleMultiBurnCommand(db, userId, cleaned, now);
  }

  const existing = getCardByCode(db, cleaned);
  if (!existing || existing.ownerId !== userId) {
    return errorReply("Cannot Burn Card", `Card [${cleaned}] was not found in your collection.`);
  }

  const { card } = existing;
  if (card.isLocked) {
    return errorReply(
      "Card Is Locked",
      `Card [${card.code}] is locked. Unlock it with \`k!unlock ${card.code}\` first.`
    );
  }
  if (card.isListedOnMarket) {
    return errorReply(
      "Card Listed on Market",
      `Card [${card.code}] is currently listed on the Marketplace. Cancel it with \`k!mcancel ${card.code}\` first.`
    );
  }
  if (card.frameInstanceId || card.auraInstanceId) {
    return errorReply(
      "Cannot Burn Card",
      `Card [${card.code}] has an equipped Frame or Aura. Unbind it with a Swap Orb before burning.`
    );
  }

  const ch = getCharacterById(card.characterId);
  const payout = calculateBurnPayout(card.stars, card.printNumber);
  const highValueNote =
    card.printNumber <= 9 || card.stars === 5 || isOgCode(card.code)
      ? "\nWarning: This is a valuable card and cannot be recovered once burned."
      : "";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_GOLD)
    .setTitle("Confirm Card Burn")
    .setDescription(
      `Burn **${ch.name}** \`[${card.code}]\` · #${card.printNumber} · ${formatStars(card.stars)}?${highValueNote}`
    )
    .addFields(
      { name: "Gold Payout", value: `+${payout.gold.toLocaleString()} Gold`, inline: true },
      {
        name: "Star Dust",
        value: `+${payout.dustQty}× ${ITEM_CATALOG_MAP[payout.dustSlug].name}`,
        inline: true,
      }
    );

  return {
    embed,
    buttons: [
      {
        customId: buildBurnButtonCustomId(userId, "confirm", card.code),
        label: "Burn",
        disabled: false,
        style: "danger",
      },
      {
        customId: buildBurnButtonCustomId(userId, "cancel", card.code),
        label: "Cancel",
        disabled: false,
        style: "secondary",
      },
    ],
  };
}

export function handleBurnButton(
  db: KageraDatabase,
  clickerId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 4 || parts[0] !== BURN_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid burn button payload." };
  }
  const [, ownerId, action, cardCode] = parts;
  if (!ownerId || !cardCode || (action !== "confirm" && action !== "cancel")) {
    return { ok: false, ephemeralMessage: "Invalid burn button payload." };
  }
  if (clickerId !== ownerId) {
    return {
      ok: false,
      ephemeralMessage: "Only the card owner who started this burn can confirm or cancel it.",
    };
  }

  const existing = getCardByCode(db, cardCode);
  const charName = existing ? getCharacterById(existing.card.characterId).name : null;
  const printNumber = existing ? existing.card.printNumber : null;
  const stars = existing ? existing.card.stars : null;

  if (action === "cancel") {
    return {
      ok: true,
      reply: {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_PRIMARY)
          .setTitle("Burn Cancelled")
          .setDescription(
            `Cancelled burning **${charName ?? "Card"}** \`[${cardCode}]\`. Your card is safe.`
          ),
      },
    };
  }

  try {
    const { state, burnedCodes, payout } = burnCardsTx(db, ownerId, [cardCode], now);
    const burnedCode = burnedCodes[0] ?? cardCode;

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_SUCCESS)
      .setTitle("Card Burned")
      .setDescription(
        `Permanently burned **${charName ?? "Card"}** \`[${burnedCode}]\`${printNumber ? ` · #${printNumber}` : ""}${stars ? ` · ${formatStars(stars)}` : ""}.`
      )
      .addFields(
        { name: "Gold Earned", value: `+${payout.gold.toLocaleString()} Gold`, inline: true },
        { name: "Star Dust", value: formatDustPayout(payout), inline: true },
        {
          name: "Updated Vault Balance",
          value: `Gold: **${state.inventory.gold.toLocaleString()}** · Cards Left: **${state.cards.length}**`,
          inline: false,
        }
      );

    return { ok: true, reply: { embed } };
  } catch (err) {
    if (err instanceof EconomyError) {
      return {
        ok: true,
        reply: errorReply("Cannot Burn Card", err.message),
      };
    }
    throw err;
  }
}

export function handleInventoryCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now(),
  tab: InventoryTab = "wallet",
  options: { viewerUserId?: string } = {}
): DiscordCommandReply {
  const viewerUserId = options.viewerUserId ?? userId;
  const isSelf = viewerUserId === userId;
  const privacy = getUserPrivacySettings(db, userId);

  if (!isSelf && privacy.hideInventory) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("🔒 Private Inventory")
        .setDescription(`${formatOwnerDisplay(userId)} has set their **Inventory** to private.`),
    };
  }

  const state = getFullState(db, userId, now);
  const inv = state.inventory;

  const charmRemainingMs =
    state.wishlistCharmUntil !== null && state.wishlistCharmUntil > now
      ? state.wishlistCharmUntil - now
      : 0;

  const dailyReady =
    state.lastDailyAt === null || now - state.lastDailyAt >= DAILY_COOLDOWN_MS;
  const dailyCountdown =
    state.lastDailyAt !== null
      ? Math.max(0, state.lastDailyAt + DAILY_COOLDOWN_MS - now)
      : 0;

  const totalDust = inv.dust_1 + inv.dust_2 + inv.dust_3 + inv.dust_4 + inv.dust_5;
  const totalItems =
    inv.glass_star_entity +
    inv.morph_vial_standard +
    inv.morph_vial_mystic +
    inv.mystic_dye +
    inv.aura_scroll +
    inv.swap_orb +
    inv.drop_pass +
    inv.wishlist_charm;
  const totalCosmetics = state.cosmeticInstances.length;

  const baseFooter = dailyReady
    ? `Daily ready`
    : `Next daily in ${formatDurationMs(dailyCountdown)}`;
  const footerText = isSelf && privacy.hideInventory ? `${baseFooter} · 🔒 Private` : baseFooter;
  const isPrivateSelf = isSelf && privacy.hideInventory;

  const cardCountDisplay = !isSelf && privacy.hideCollection ? "Private" : `**${state.cards.length}** Card${state.cards.length === 1 ? "" : "s"}`;
  const headerLine = `${formatOwnerDisplay(userId)} · ${cardCountDisplay}`;
  const buttons = buildInventoryTabButtons(viewerUserId, tab, userId);

  if (tab === "materials") {
    const materialLines: string[] = [];
    for (const tier of [1, 2, 3, 4, 5] as const) {
      const qty = inv[`dust_${tier}` as ItemSlug];
      if (qty > 0) {
        materialLines.push(`**${tier}★ Star Dust** — \`${qty.toLocaleString()}\``);
      }
    }
    if (inv.ink_essence > 0) {
      materialLines.push(`**Ink Essence** — \`${inv.ink_essence.toLocaleString()}\``);
    }

    const body =
      materialLines.length > 0
        ? materialLines.join("\n")
        : `*No upgrade materials yet.*`;

    return {
      ephemeral: isPrivateSelf,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Inventory · Materials")
        .setDescription(`${headerLine}\n\n${body}`)
        .setFooter({ text: footerText }),
      buttons,
    };
  }

  if (tab === "items") {
    const itemEntries: { label: string; qty: number; note?: string }[] = [
      { label: "Glass Star Entity", qty: inv.glass_star_entity, note: " *(Morph exclusive)*" },
      { label: "Mystic Dye", qty: inv.mystic_dye },
      { label: "Standard Morph Vial", qty: inv.morph_vial_standard },
      { label: "Mystic Morph Vial", qty: inv.morph_vial_mystic },
      { label: "Aura Scroll", qty: inv.aura_scroll },
      { label: "Swap Orb", qty: inv.swap_orb },
      { label: "Drop Pass", qty: inv.drop_pass },
      {
        label: "Wishlist Charm",
        qty: inv.wishlist_charm,
        note: charmRemainingMs > 0 ? ` *(Active · ${formatDurationMs(charmRemainingMs)})*` : "",
      },
    ];

    const lines = itemEntries
      .filter((entry) => entry.qty > 0 || (entry.note && entry.note.length > 0))
      .map(
        (entry) =>
          `**${entry.label}** — \`${entry.qty.toLocaleString()}\`${entry.note ?? ""}`
      );

    const body = lines.length > 0 ? lines.join("\n") : "*No items yet.*";

    return {
      ephemeral: isPrivateSelf,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Inventory · Items")
        .setDescription(`${headerLine}\n\n${body}`)
        .setFooter({ text: footerText }),
      buttons,
    };
  }

  if (tab === "cosmetics") {
    const cosmeticLines =
      state.cosmeticInstances.length === 0
        ? "*No frames or auras owned yet.*"
        : state.cosmeticInstances
            .slice(0, 12)
            .map((inst) => {
              const frameName =
                FRAMES.find((f) => f.id === inst.presetId)?.name ?? inst.presetId;
              const auraName =
                AURAS.find((a) => a.id === inst.presetId)?.name ?? inst.presetId;
              const label =
                inst.type === "frame" ? `**${frameName}**` : `**${auraName}**`;
              const status = inst.equippedCardCode
                ? `Equipped on \`[${inst.equippedCardCode}]\``
                : "Unequipped";
              return `${label} — ${status}`;
            })
            .join("\n") +
          (state.cosmeticInstances.length > 12
            ? `\n*…and ${state.cosmeticInstances.length - 12} more*`
            : "");

    return {
      ephemeral: isPrivateSelf,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle(`Inventory · Cosmetics (${totalCosmetics})`)
        .setDescription(`${headerLine}\n\n${cosmeticLines}`)
        .setFooter({ text: footerText }),
      buttons,
    };
  }

  const walletLines = [
    `${ICON_GOLD} **Gold** — \`${inv.gold.toLocaleString()}\``,
    `${ICON_TICKET} **Tickets** — \`${inv.tickets.toLocaleString()}\``,
    `${ICON_GEM} **Gems** — \`${inv.gems.toLocaleString()}\``,
  ];

  const bagSummaryParts: string[] = [];
  if (totalDust > 0 || inv.ink_essence > 0) {
    const matCount = totalDust + inv.ink_essence;
    bagSummaryParts.push(`${matCount.toLocaleString()} Materials`);
  }
  if (totalItems > 0) {
    bagSummaryParts.push(`${totalItems.toLocaleString()} Item${totalItems === 1 ? "" : "s"}`);
  }
  if (totalCosmetics > 0) {
    bagSummaryParts.push(
      `${totalCosmetics.toLocaleString()} Cosmetic${totalCosmetics === 1 ? "" : "s"}`
    );
  }

  const extraLines: string[] = [];
  if (charmRemainingMs > 0) {
    extraLines.push(`Wishlist Charm active — **${formatDurationMs(charmRemainingMs)}**`);
  }
  if (bagSummaryParts.length > 0) {
    extraLines.push(`**Bag:** ${bagSummaryParts.join(" · ")}`);
  }

  const description = [
    headerLine,
    "",
    walletLines.join("\n"),
    ...(extraLines.length > 0 ? ["", extraLines.join("\n")] : []),
  ].join("\n");

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle("Inventory")
    .setDescription(description)
    .setFooter({ text: footerText });

  return { ephemeral: isPrivateSelf, embed, buttons };
}

export function handleInventoryTabButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parsed = parseInventoryCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid inventory tab." };
  }
  if (parsed.userId !== actorUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the player who opened this Inventory can switch its tabs.",
    };
  }
  return {
    ok: true,
    reply: handleInventoryCommand(db, parsed.targetUserId, now, parsed.tab, {
      viewerUserId: actorUserId,
    }),
  };
}

export function handleDailyCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DiscordCommandReply {
  try {
    const { state, streakPayout, unlockedMonthlyTiers, crownBonusGold } = claimDailyReward(
      db,
      userId,
      now
    );
    awardSeasonPassXpTx(db, userId, SEASON_XP_SOURCES.daily, now);
    const goldReward = streakPayout.total.gold + crownBonusGold;
    const crownTag = crownBonusGold > 0 ? ` · +${crownBonusGold.toLocaleString()}g Crown` : "";
    const multLabel = formatStreakMultiplier(streakPayout.multiplier);
    const nextTier = getDailyStreakBonusTier(state.dailyStreak + 1);
    const monthLabel = formatMonthLabel(state.monthlyMonthKey);
    const nextMilestone = getNextMonthlyMilestone(state.monthlyDailyCount);
    const monthlyProgressLine = nextMilestone
      ? `**${state.monthlyDailyCount} / ${MONTHLY_MAX_MILESTONE_DAYS}** days in ${monthLabel} · Next: **${nextMilestone.name}** (${nextMilestone.requiredDays - state.monthlyDailyCount}d left)`
      : `**${state.monthlyDailyCount} / ${MONTHLY_MAX_MILESTONE_DAYS}** days in ${monthLabel} · All monthly tiers unlocked`;

    const streakMultiplierText =
      streakPayout.bonusPercent > 0
        ? streakPayout.isMaxMultiplier
          ? `**${multLabel} MAX** (+${streakPayout.bonusPercent}%)`
          : `**${multLabel}** (+${streakPayout.bonusPercent}%)`
        : `**${multLabel}** (Base)`;
    const nextStreakHint = streakPayout.isMaxMultiplier
      ? `Max **${multLabel}** active — claim within 48h to keep it!`
      : `Next: Day ${state.dailyStreak + 1} (**${formatStreakMultiplier(nextTier.multiplier)}** · +${nextTier.bonusPercent}%)`;

    const fields = [
      {
        name: "Reward",
        value:
          streakPayout.bonus.gold > 0
            ? `${ICON_GOLD} **+${goldReward.toLocaleString()} Gold** *(+${streakPayout.bonus.gold} streak${crownTag})*`
            : `${ICON_GOLD} **+${goldReward.toLocaleString()} Gold**${crownTag}`,
        inline: true,
      },
      {
        name: "Streak",
        value: `**Day ${state.dailyStreak}** · ${streakMultiplierText}`,
        inline: true,
      },
    ];

    if (unlockedMonthlyTiers.length > 0) {
      const unlockedLines = unlockedMonthlyTiers.map(
        (tier) =>
          `**${tier.name}** (${tier.requiredDays}d) — ${formatMonthlyRewardSummary(tier.rewards)}`
      );
      fields.push({
        name: "Monthly Prize Unlocked",
        value: unlockedLines.join("\n"),
        inline: false,
      });
    }

    const monthlyFooter = nextMilestone
      ? `${monthLabel}: ${state.monthlyDailyCount}/${MONTHLY_MAX_MILESTONE_DAYS} days · Next: ${nextMilestone.name} (${nextMilestone.requiredDays - state.monthlyDailyCount}d left)`
      : `${monthLabel}: ${state.monthlyDailyCount}/${MONTHLY_MAX_MILESTONE_DAYS} days · All monthly tiers unlocked`;

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_GOLD)
      .setTitle(
        unlockedMonthlyTiers.length > 0
          ? `Daily Claimed · ${unlockedMonthlyTiers[unlockedMonthlyTiers.length - 1].name}`
          : "Daily Claimed"
      )
      .setDescription(
        streakPayout.bonusPercent > 0
          ? `${formatOwnerDisplay(userId)} claimed Day **${state.dailyStreak}** (**${multLabel}**).`
          : `${formatOwnerDisplay(userId)} claimed daily reward.`
      )
      .addFields(fields)
      .setFooter({ text: monthlyFooter });

    return { embed };
  } catch (err) {
    if (err instanceof EconomyError) {
      const state = getFullState(db, userId, now);
      const remainingMs =
        state.lastDailyAt !== null
          ? Math.max(0, state.lastDailyAt + DAILY_COOLDOWN_MS - now)
          : 0;
      const monthLabel = formatMonthLabel(state.monthlyMonthKey);
      const nextMilestone = getNextMonthlyMilestone(state.monthlyDailyCount);
      const monthlyHint = nextMilestone
        ? `\nMonthly Progress (${monthLabel}): **${state.monthlyDailyCount} / ${MONTHLY_MAX_MILESTONE_DAYS}** (Next: **${nextMilestone.name}** at ${nextMilestone.requiredDays} days)`
        : `\nMonthly Progress (${monthLabel}): **${state.monthlyDailyCount} / ${MONTHLY_MAX_MILESTONE_DAYS}** (Extra Supreme unlocked)`;
      return errorReply(
        "Daily On Cooldown",
        `You have already claimed your daily stipend. Next claim available in **${formatDurationMs(remainingMs)}**.${monthlyHint}`
      );
    }
    throw err;
  }
}

export function matchCharactersForWishlist(
  rawQuery: string,
  pool: readonly CharacterDef[] = CHARACTERS
): { exact: CharacterDef | null; candidates: CharacterDef[] } {
  const q = rawQuery.trim().replace(/\s+/g, " ").toLowerCase();
  if (!q) {
    return { exact: null, candidates: [...pool] };
  }

  const exact = pool.find((ch) => ch.name.toLowerCase() === q) ?? null;
  if (exact) {
    return { exact, candidates: [exact] };
  }

  const scored = pool
    .map((ch) => {
      const nameLower = ch.name.toLowerCase();
      const seriesLower = ch.series.toLowerCase();
      const idLower = ch.id.toLowerCase();
      const words = nameLower.split(/\s+/);

      if (nameLower.startsWith(q)) return { ch, rank: 0 };
      if (words.some((w) => w.startsWith(q))) return { ch, rank: 1 };
      if (nameLower.includes(q) || idLower.includes(q)) return { ch, rank: 2 };
      if (seriesLower.includes(q)) return { ch, rank: 3 };
      return null;
    })
    .filter((entry): entry is { ch: CharacterDef; rank: number } => entry !== null)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (b.ch.popularityScore ?? 0) - (a.ch.popularityScore ?? 0) ||
        a.ch.name.localeCompare(b.ch.name)
    );

  return {
    exact: null,
    candidates: scored.map((entry) => entry.ch),
  };
}

function buildWishlistAddedEmbed(
  db: KageraDatabase,
  userId: string,
  character: CharacterDef,
  added: boolean,
  totalWishlisted: number
): EmbedBuilder {
  const count = getCharacterWishlistCountFromDb(db, character.id);
  return new EmbedBuilder()
    .setColor(added ? EMBED_COLOR_SUCCESS : EMBED_COLOR_PRIMARY)
    .setTitle(added ? "Added to Wishlist" : "Already on Wishlist")
    .setDescription(
      added
        ? `${formatOwnerDisplay(userId)} added **${character.name}** (${character.series}) · Wishlists: **${count.toLocaleString()}** · Yours: **${totalWishlisted}**`
        : `**${character.name}** (${character.series}) is already on your wishlist · Wishlists: **${count.toLocaleString()}**`
    );
}

function buildWishlistRemovedEmbed(
  db: KageraDatabase,
  userId: string,
  character: CharacterDef,
  removed: boolean,
  totalWishlisted: number
): EmbedBuilder {
  const count = getCharacterWishlistCountFromDb(db, character.id);
  return new EmbedBuilder()
    .setColor(removed ? EMBED_COLOR_PRIMARY : EMBED_COLOR_ERROR)
    .setTitle(removed ? "Removed from Wishlist" : "Not on Wishlist")
    .setDescription(
      removed
        ? `${formatOwnerDisplay(userId)} removed **${character.name}** (${character.series}) · Wishlists: **${count.toLocaleString()}** · Remaining: **${totalWishlisted}**`
        : `**${character.name}** is not on your wishlist.`
    );
}

export function handleWishlistAddCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = "",
  now: number = Date.now()
): DiscordCommandReply {
  const trimmed = rawQuery.trim();
  const state = getFullState(db, userId, now);
  const wishSet = new Set(state.wishlistedCharacterIds);
  const { exact, candidates } = matchCharactersForWishlist(trimmed, CHARACTERS);

  // Full character name typed -> add immediately
  if (exact) {
    const result = addWishlistTx(db, userId, exact.id, now);
    return {
      embed: buildWishlistAddedEmbed(
        db,
        userId,
        exact,
        result.added,
        result.state.wishlistedCharacterIds.length
      ),
    };
  }

  // Partial name, empty query, or no match -> show interactive character picker
  const hasMatches = candidates.length > 0;
  const listToDisplay = hasMatches ? candidates.slice(0, 25) : CHARACTERS.slice(0, 25);

  const lines = listToDisplay.map((ch, idx) => {
    const count = getCharacterWishlistCountFromDb(db, ch.id);
    const badge = wishSet.has(ch.id) ? " · Wishlisted" : "";
    return `\`${String(idx + 1).padStart(2, " ")}.\` **${ch.name}** (${ch.series}) · ${count.toLocaleString()}${badge}`;
  });

  const intro = !trimmed
    ? "Select a character to wishlist:"
    : hasMatches
      ? `Matches for \`${trimmed}\`:`
      : `No match for \`${trimmed}\`. Select from roster:`;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle("Select a Character to Wishlist")
    .setDescription(`${intro}\n\n${lines.join("\n")}`);

  const selectMenu: DiscordSelectMenuSpec = {
    customId: buildWishlistSelectCustomId("add", userId),
    placeholder: "Choose a character...",
    options: listToDisplay.map((ch) => ({
      label: ch.name,
      value: ch.id,
      description: `${ch.series}${wishSet.has(ch.id) ? " · Wishlisted" : ""}`,
    })),
  };

  return { embed, selectMenu };
}

export function handleWishlistRemoveCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = "",
  now: number = Date.now()
): DiscordCommandReply {
  const state = getFullState(db, userId, now);
  const wishlistedChars = CHARACTERS.filter((ch) =>
    state.wishlistedCharacterIds.includes(ch.id)
  );

  if (wishlistedChars.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Wishlist Empty")
        .setDescription(`${formatOwnerDisplay(userId)}, your wishlist is empty.`),
    };
  }

  const trimmed = rawQuery.trim();
  const { exact, candidates } = matchCharactersForWishlist(trimmed, wishlistedChars);

  if (exact) {
    const result = removeWishlistTx(db, userId, exact.id, now);
    return {
      embed: buildWishlistRemovedEmbed(
        db,
        userId,
        exact,
        result.removed,
        result.state.wishlistedCharacterIds.length
      ),
    };
  }

  const listToDisplay = candidates.length > 0 ? candidates : wishlistedChars;
  const lines = listToDisplay.map((ch, idx) => {
    const count = getCharacterWishlistCountFromDb(db, ch.id);
    return `\`${String(idx + 1).padStart(2, " ")}.\` **${ch.name}** (${ch.series}) · ${count.toLocaleString()}`;
  });

  const intro =
    trimmed && candidates.length === 0
      ? `No match for \`${trimmed}\`. Select from your wishlist:`
      : "Select a character to remove:";

  return {
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle("Remove from Wishlist")
      .setDescription(`${intro}\n\n${lines.join("\n")}`),
    selectMenu: {
      customId: buildWishlistSelectCustomId("remove", userId),
      placeholder: "Choose a character...",
      options: listToDisplay.map((ch) => ({
        label: ch.name,
        value: ch.id,
        description: ch.series,
      })),
    },
  };
}

export function handleWishlistListCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now(),
  options: { viewerUserId?: string } = {}
): DiscordCommandReply {
  const viewerUserId = options.viewerUserId ?? userId;
  const isSelf = viewerUserId === userId;
  const privacy = getUserPrivacySettings(db, userId);

  if (!isSelf && privacy.hideWishlist) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("🔒 Private Wishlist")
        .setDescription(`${formatOwnerDisplay(userId)} has set their **Wishlist** to private.`),
    };
  }

  const state = getFullState(db, userId, now);
  const wishlistedChars = CHARACTERS.filter((ch) =>
    state.wishlistedCharacterIds.includes(ch.id)
  );
  const charmRemainingMs =
    state.wishlistCharmUntil !== null && state.wishlistCharmUntil > now
      ? state.wishlistCharmUntil - now
      : 0;

  const isPrivateSelf = isSelf && privacy.hideWishlist;

  if (wishlistedChars.length === 0) {
    const emptyEmbed = new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle("Wishlist · 0 Characters")
      .setDescription(
        isSelf
          ? `${formatOwnerDisplay(userId)}, your wishlist is empty.`
          : `${formatOwnerDisplay(userId)}'s wishlist is empty.`
      );
    if (isPrivateSelf) {
      emptyEmbed.setFooter({ text: "🔒 Private · Others can't view your wishlist" });
    }
    return { ephemeral: isPrivateSelf, embed: emptyEmbed };
  }

  const lines = wishlistedChars.map((ch, idx) => {
    const count = getCharacterWishlistCountFromDb(db, ch.id);
    return `\`${String(idx + 1).padStart(2, " ")}.\` **${ch.name}** (${ch.series}) · ${count.toLocaleString()}`;
  });

  const charmLine =
    charmRemainingMs > 0
      ? `\n\nWishlist Charm active — **${formatDurationMs(charmRemainingMs)}**`
      : "";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle(
      `Wishlist · ${wishlistedChars.length} Character${wishlistedChars.length === 1 ? "" : "s"}`
    )
    .setDescription(`${formatOwnerDisplay(userId)}\n\n${lines.join("\n")}${charmLine}`);
  if (isPrivateSelf) {
    embed.setFooter({ text: "🔒 Private · Others can't view your wishlist" });
  }

  return { ephemeral: isPrivateSelf, embed };
}

export function handleWishlistSelectMenu(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  selectedCharacterId: string,
  now: number = Date.now()
): DiscordSelectMenuResult {
  const parsed = parseWishlistSelectCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid wishlist selection menu." };
  }
  if (actorUserId !== parsed.ownerUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the collector who opened this wishlist picker can choose a character.",
    };
  }

  const character = CHARACTERS.find((ch) => ch.id === selectedCharacterId);
  if (!character) {
    return { ok: false, ephemeralMessage: "Selected character was not found." };
  }

  if (parsed.action === "add") {
    const result = addWishlistTx(db, actorUserId, character.id, now);
    return {
      ok: true,
      embed: buildWishlistAddedEmbed(
        db,
        actorUserId,
        character,
        result.added,
        result.state.wishlistedCharacterIds.length
      ),
    };
  }

  const result = removeWishlistTx(db, actorUserId, character.id, now);
  return {
    ok: true,
    embed: buildWishlistRemovedEmbed(
      db,
      actorUserId,
      character,
      result.removed,
      result.state.wishlistedCharacterIds.length
    ),
  };
}

export function buildReminderButtonCustomId(
  userId: string,
  action: ReminderKind | "all_on" | "all_off"
): string {
  return `${REMINDER_BUTTON_PREFIX}:${userId}:${action}`;
}

export function parseReminderButtonCustomId(
  customId: string
): { userId: string; action: ReminderKind | "all_on" | "all_off" } | null {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== REMINDER_BUTTON_PREFIX) return null;
  const [, userId, action] = parts;
  if (!userId || userId.length > 64) return null;
  if (
    action !== "all_on" &&
    action !== "all_off" &&
    !ALL_REMINDER_KINDS.includes(action as ReminderKind)
  ) {
    return null;
  }
  return { userId, action: action as ReminderKind | "all_on" | "all_off" };
}

export function buildMinigameButtonCustomId(userId: string, choiceIndex: number): string {
  return `${MINIGAME_BUTTON_PREFIX}:${userId}:${choiceIndex}`;
}

export function parseMinigameButtonCustomId(
  customId: string
): { userId: string; choiceIndex: number } | null {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== MINIGAME_BUTTON_PREFIX) return null;
  const [, userId, indexRaw] = parts;
  if (!userId || userId.length > 64) return null;
  if (!/^[0-3]$/.test(indexRaw)) return null;
  return { userId, choiceIndex: Number(indexRaw) };
}

function getLastAtForReminder(
  state: ReturnType<typeof getFullState>,
  kind: ReminderKind
): number | null {
  switch (kind) {
    case "drop":
      return state.lastDropAt;
    case "grab":
      return state.lastGrabAt;
    case "work":
      return state.lastWorkAt;
    case "minigame":
      return state.lastMinigameAt;
    case "daily":
      return state.lastDailyAt;
  }
}

function formatCooldownStatusLine(
  state: ReturnType<typeof getFullState>,
  kind: ReminderKind,
  now: number
): string {
  const meta = REMINDER_CATALOG_MAP[kind];
  const lastAt = getLastAtForReminder(state, kind);
  const readyAt = lastAt !== null ? lastAt + meta.cooldownMs : 0;
  const remainingMs = Math.max(0, readyAt - now);
  if (remainingMs === 0) {
    return `**${meta.label}** — Ready`;
  }
  return `**${meta.label}** — \`${formatDurationMs(remainingMs)}\``;
}

export function getEffectiveUserPrefix(db: KageraDatabase, userId: string): string {
  return getUserCustomPrefix(db, userId) ?? PREFIX_COMMAND_TOKEN;
}

export function handlePrefixCommand(
  db: KageraDatabase,
  userId: string,
  options: { set?: string | null; reset?: boolean; now?: number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const rawSet = options.set?.trim() ?? "";
  const lowerSet = rawSet.toLowerCase();
  const wantsReset = options.reset === true || lowerSet === "reset" || lowerSet === "default";

  const formatExamples = (p: string) =>
    `\`${p}d\`, \`${p}inv\`, \`${p}cd\`, \`${p}rm\`, \`${p}ui\`, \`${p}wa\`, \`${p}work\`, \`${p}mg\``;

  if (wantsReset) {
    setUserCustomPrefixTx(db, userId, null, now);
    const active = PREFIX_COMMAND_TOKEN;
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_SUCCESS)
        .setTitle("Prefix Reset")
        .setDescription(
          `${formatOwnerDisplay(userId)}\n\n` +
            `Your personal prefix has been reset to the default: \`${active}\`\n` +
            `Examples: ${formatExamples(active)}`
        )
        .setFooter({
          text: `Set a custom prefix anytime with ${active}prefix <new> or /prefix`,
        }),
    };
  }

  if (rawSet.length > 0) {
    try {
      const next =
        rawSet === PREFIX_COMMAND_TOKEN
          ? setUserCustomPrefixTx(db, userId, null, now).customPrefix
          : setUserCustomPrefixTx(db, userId, rawSet, now).customPrefix;
      const active = next ?? PREFIX_COMMAND_TOKEN;
      return {
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_SUCCESS)
          .setTitle("Prefix Updated")
          .setDescription(
            `${formatOwnerDisplay(userId)}\n\n` +
              `Your personal prefix is now \`${active}\`.\n` +
              `Examples: ${formatExamples(active)}`
          )
          .setFooter({
            text: `Reset anytime with ${active}prefix reset, ${PREFIX_COMMAND_TOKEN}prefix reset, or /prefix`,
          }),
      };
    } catch (err) {
      if (err instanceof EconomyError) {
        return {
          ephemeral: true,
          embed: new EmbedBuilder()
            .setColor(EMBED_COLOR_ERROR)
            .setTitle("Invalid Prefix")
            .setDescription(
              `${err.message}\nExamples: \`${PREFIX_COMMAND_TOKEN}prefix k\`, \`${PREFIX_COMMAND_TOKEN}prefix !\`, or \`${PREFIX_COMMAND_TOKEN}prefix .\``
            ),
        };
      }
      throw err;
    }
  }

  const custom = getUserCustomPrefix(db, userId);
  const active = custom ?? PREFIX_COMMAND_TOKEN;
  const modeLabel = custom ? "custom" : "default";

  return {
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle("Prefix")
      .setDescription(
        `${formatOwnerDisplay(userId)}\n\n` +
          `Current prefix: \`${active}\` (${modeLabel})\n` +
          `Examples: ${formatExamples(active)}\n\n` +
          `Change it with \`${active}prefix <new>\` (e.g. \`${active}prefix k\` for \`kd\` and \`kinv\`) or reset with \`${active}prefix reset\`.`
      )
      .setFooter({
        text: `Only affects your own commands · /prefix and ${PREFIX_COMMAND_TOKEN}prefix always work`,
      }),
  };
}

export type DailyHubAction = "daily" | "work" | "quests" | "minigame" | "drop";

export function handleCooldownCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now(),
  statusBanner?: string
): DiscordCommandReply {
  const state = getFullState(db, userId, now);

  const isReady = (kind: ReminderKind) => {
    const meta = REMINDER_CATALOG_MAP[kind];
    const lastAt = getLastAtForReminder(state, kind);
    return lastAt === null || now - lastAt >= meta.cooldownMs;
  };

  const grabReady = isReady("grab");
  const dropReady = isReady("drop");

  const lines = [
    formatCooldownStatusLine(state, "grab", now),
    formatCooldownStatusLine(state, "drop", now),
  ];

  const embed = new EmbedBuilder()
    .setColor(grabReady && dropReady ? EMBED_COLOR_SUCCESS : EMBED_COLOR_PRIMARY)
    .setTitle("Cooldowns")
    .setDescription(
      [
        statusBanner ? `${statusBanner}\n` : null,
        `${formatOwnerDisplay(userId)}`,
        "",
        ...lines,
      ]
        .filter((line): line is string => line !== null)
        .join("\n")
    );

  return { embed };
}

export async function handleDailyHubButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  options: { now?: number; randomFn?: () => number; allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordInteractiveButtonResult & { mode?: "update_hub" | "new_reply" }> {
  const now = options.now ?? Date.now();
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== DAILY_HUB_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Daily Hub button." };
  }
  const [, ownerId, actionRaw] = parts;
  if (ownerId !== clickingUserId) {
    return { ok: false, ephemeralMessage: "Run your own `kcd` or `/cooldown` to use quick actions." };
  }
  const action = actionRaw as DailyHubAction;

  if (action === "daily") {
    try {
      const res = claimDailyReward(db, clickingUserId, now);
      return {
        ok: true,
        mode: "update_hub",
        reply: handleCooldownCommand(
          db,
          clickingUserId,
          now,
          `Daily claimed (**Day ${res.state.dailyStreak}**): **+${res.streakPayout.total.gold.toLocaleString()} Gold**!`
        ),
      };
    } catch (err) {
      return {
        ok: false,
        ephemeralMessage: err instanceof EconomyError ? err.message : "Daily is on cooldown.",
      };
    }
  }

  if (action === "work") {
    try {
      const res = performWorkTx(db, clickingUserId, now);
      const starBit =
        res.glassStarHarvest.quantity > 0
          ? ` · **+${res.glassStarHarvest.quantity}× Glass Star ${res.glassStarHarvest.quantity === 1 ? "Entity" : "Entities"}**${res.glassStarHarvest.isBulk ? " *(BULK)*" : ""}`
          : "";
      return {
        ok: true,
        mode: "update_hub",
        reply: handleCooldownCommand(
          db,
          clickingUserId,
          now,
          `Work shift complete: **+${res.payout.gold.toLocaleString()} Gold**${res.payout.inkEssence > 0 ? ` · **+${res.payout.inkEssence} Ink**` : ""}${starBit}!`
        ),
      };
    } catch (err) {
      return {
        ok: false,
        ephemeralMessage: err instanceof EconomyError ? err.message : "Work is on cooldown.",
      };
    }
  }

  if (action === "quests") {
    const res = claimCompletedQuestsTx(db, clickingUserId, now);
    if (res.claimedQuests.length === 0) {
      return { ok: false, ephemeralMessage: "No completed quests ready to claim yet." };
    }
    const rewardBits = (Object.entries(res.totalRewards) as [ItemSlug, number][])
      .filter(([, q]) => q > 0)
      .map(([slug, q]) => `+${q.toLocaleString()} ${ITEM_CATALOG_MAP[slug].shortName}`)
      .join(" · ");
    return {
      ok: true,
      mode: "update_hub",
      reply: handleCooldownCommand(
        db,
        clickingUserId,
        now,
        `Claimed **${res.claimedQuests.length}** quest${res.claimedQuests.length > 1 ? "s" : ""}: **${rewardBits}**!`
      ),
    };
  }

  if (action === "minigame") {
    const reply = handleMinigameCommand(db, clickingUserId, { now, randomFn: options.randomFn });
    if (reply.ephemeral) {
      return { ok: false, ephemeralMessage: reply.embed.toJSON().description ?? "Minigame on cooldown." };
    }
    return { ok: true, mode: "new_reply", reply };
  }

  if (action === "drop") {
    const reply = await handleDropCommand(db, clickingUserId, {
      now,
      randomFn: options.randomFn,
      allowRemoteAutoFetch: options.allowRemoteAutoFetch,
    });
    if (reply.ephemeral) {
      return { ok: false, ephemeralMessage: reply.embed.toJSON().description ?? "Drop on cooldown." };
    }
    return { ok: true, mode: "new_reply", reply };
  }

  return { ok: false, ephemeralMessage: "Unknown Daily Hub action." };
}

export function handleUserInfoCommand(
  db: KageraDatabase,
  targetUserId: string,
  options: {
    displayName?: string;
    avatarUrl?: string | null;
    guildId?: string | null;
    isSelf?: boolean;
    now?: number;
  } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const isSelf = options.isSelf ?? true;
  const privacy = getUserPrivacySettings(db, targetUserId);
  if (!isSelf && privacy.hideProfile) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("🔒 Private Profile")
        .setDescription(`${formatOwnerDisplay(targetUserId)} has set their **Profile** to private.`),
    };
  }

  const profile = getUserProfileSummary(db, targetUserId, {
    createIfMissing: isSelf,
    now,
  });

  if (!profile) {
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("User Info")
        .setDescription(
          `${formatOwnerDisplay(targetUserId)} hasn't started playing KAGERA yet.`
        ),
    };
  }

  const joinedSec = Math.floor(profile.createdAt / 1000);
  const titleBase = options.displayName?.trim()
    ? `User Info — ${options.displayName.trim()}`
    : "User Info";
  const clanPerks = getClanActivePerksForUser(db, profile.userId, now);
  const eventTitleRow = db
    .prepare(`SELECT event_title FROM users WHERE user_id = ?`)
    .get(profile.userId) as { event_title: string | null } | undefined;
  const eventTitle = eventTitleRow?.event_title ?? null;

  const hideCol = !isSelf && privacy.hideCollection;
  const hideWl = !isSelf && privacy.hideWishlist;
  const hideInv = !isSelf && privacy.hideInventory;

  const lines = [
    `${formatOwnerDisplay(profile.userId)}`,
    `Joined: <t:${joinedSec}:D> (<t:${joinedSec}:R>)`,
  ];
  if (eventTitle) {
    lines.push(`Title: **${eventTitle}**`);
  }
  if (clanPerks) {
    lines.push(`Clan: **[${clanPerks.clanTag}] ${clanPerks.clanName}** (Lv.${clanPerks.level})`);
  }

  const collectionLine = hideCol
    ? `Cards: **Private** · Wishlist: **${hideWl ? "Private" : profile.collection.wishlistCount}**`
    : `Cards: **${profile.collection.totalCards.toLocaleString()}** · Low Prints: **${profile.collection.lowPrintCount}** · 5★: **${profile.collection.fiveStarCount}** · Wishlist: **${hideWl ? "Private" : profile.collection.wishlistCount}**`;

  const walletLine = hideInv
    ? `Wallet: **Private**`
    : `${ICON_GOLD} **${profile.wallet.gold.toLocaleString()}** · ${ICON_TICKET} **${profile.wallet.tickets.toLocaleString()}** · ${ICON_GEM} **${profile.wallet.gems.toLocaleString()}**`;

  lines.push(
    "",
    collectionLine,
    `Drops: **${profile.lifetime.dropsCount.toLocaleString()}** · Grabs: **${profile.lifetime.grabsCount.toLocaleString()}** · Burns: **${profile.lifetime.burnsCount.toLocaleString()}** · Work: **${profile.lifetime.worksCount.toLocaleString()}**`,
    walletLine
  );

  const grabFooter =
    profile.cooldowns.grabRemainingMs > 0
      ? formatDurationMs(profile.cooldowns.grabRemainingMs)
      : "Ready";
  const dropFooter =
    profile.cooldowns.dropRemainingMs > 0
      ? formatDurationMs(profile.cooldowns.dropRemainingMs)
      : "Ready";
  const privFooter = isSelf && privacy.hideProfile ? " · 🔒 Private" : "";

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle(clanPerks ? `[${clanPerks.clanTag}] ${titleBase}` : titleBase)
    .setDescription(lines.join("\n"))
    .setFooter({ text: `Grab: ${grabFooter} · Drop: ${dropFooter}${privFooter}` });

  if (options.avatarUrl) {
    embed.setThumbnail(options.avatarUrl);
  }

  return { ephemeral: isSelf && privacy.hideProfile, embed };
}

export async function handleProfileCommand(
  db: KageraDatabase,
  targetUserId: string,
  options: {
    displayName?: string;
    avatarUrl?: string | null;
    guildId?: string | null;
    isSelf?: boolean;
    allowRemoteAutoFetch?: boolean;
    now?: number;
  } = {}
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const isSelf = options.isSelf ?? true;
  const privacy = getUserPrivacySettings(db, targetUserId);
  if (!isSelf && privacy.hideProfile) {
    return {
      ephemeral: true,
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("🔒 Private Profile")
        .setDescription(`${formatOwnerDisplay(targetUserId)} has set their **Profile** to private.`),
    };
  }

  const profile = getUserProfileSummary(db, targetUserId, {
    createIfMissing: isSelf,
    now,
  });

  if (!profile) {
    return {
      embed: new EmbedBuilder()
        .setColor(EMBED_COLOR_PRIMARY)
        .setTitle("Profile")
        .setDescription(
          `${formatOwnerDisplay(targetUserId)} hasn't started playing KAGERA yet.`
        ),
    };
  }

  const joinedSec = Math.floor(profile.createdAt / 1000);
  const displayName = options.displayName?.trim() || "Collector";
  const clanPerks = getClanActivePerksForUser(db, profile.userId, now);

  const xpRow = options.guildId
    ? (db
        .prepare(`SELECT level FROM guild_member_xp WHERE guild_id = ? AND user_id = ?`)
        .get(options.guildId, profile.userId) as { level: number } | undefined)
    : (db
        .prepare(`SELECT MAX(level) AS level FROM guild_member_xp WHERE user_id = ?`)
        .get(profile.userId) as { level: number | null } | undefined);
  const level = xpRow?.level ?? null;

  const allowRemote = options.allowRemoteAutoFetch !== false;
  const avatar =
    options.avatarUrl && allowRemote ? await loadSafeNodeImage(options.avatarUrl) : null;

  const custom = getUserProfileCustomization(db, profile.userId);
  const pngBuffer = await renderProfileCardPng({
    displayName,
    clanTag: clanPerks?.clanTag ?? null,
    clanName: clanPerks?.clanName ?? null,
    level,
    activeTitle: custom.activeTitle,
    bio: custom.bio,
    themeId: custom.activeTheme.id,
    joinedAt: profile.createdAt,
    totalCards: profile.collection.totalCards,
    lowPrintCount: profile.collection.lowPrintCount,
    dropsCount: profile.lifetime.dropsCount,
    grabsCount: profile.lifetime.grabsCount,
    gold: profile.wallet.gold,
    hideCollectionStats: !isSelf && privacy.hideCollection,
    hideGold: !isSelf && privacy.hideInventory,
    avatar,
  });
  const filename = `kagera-profile-${profile.userId}.png`;

  const title = clanPerks ? `[${clanPerks.clanTag}] ${displayName}` : displayName;
  const embed = new EmbedBuilder()
    .setColor(0x7c1c28)
    .setTitle(title)
    .setDescription(`${formatOwnerDisplay(profile.userId)} · Joined <t:${joinedSec}:D>`)
    .setImage(`attachment://${filename}`);
  if (isSelf && privacy.hideProfile) {
    embed.setFooter({ text: "🔒 Private · Others can't view your profile" });
  }

  return {
    ephemeral: isSelf && privacy.hideProfile,
    embed,
    attachment: { buffer: pngBuffer, filename },
  };
}

export function buildLookupSelectCustomId(userId: string): string {
  return `${LOOKUP_SELECT_PREFIX}:${userId}`;
}

export function parseLookupSelectCustomId(customId: string): { ownerUserId: string } | null {
  const parts = customId.split(":");
  if (parts.length !== 2 || parts[0] !== LOOKUP_SELECT_PREFIX) return null;
  const [, ownerUserId] = parts;
  if (!ownerUserId || ownerUserId.length > 64) return null;
  return { ownerUserId };
}

function resolveLookupPortraitThumbnail(
  db: KageraDatabase,
  userId: string,
  character: CharacterDef
): { thumbnailUrl?: string; attachment?: { buffer: Buffer; filename: string } } {
  const { rosterArtUrls } = getEffectiveRosterConfig(db, userId);
  const configured = rosterArtUrls[character.id]?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return { thumbnailUrl: configured };
  }

  const relPath = (configured?.startsWith("/portraits/") ? configured : character.portraitUrl).replace(
    /^\/+/,
    ""
  );
  const absPath = path.resolve(process.cwd(), "public", relPath);
  const publicRoot = path.resolve(process.cwd(), "public");
  if (!absPath.startsWith(publicRoot + path.sep)) {
    return {};
  }
  try {
    if (fs.existsSync(absPath)) {
      const buffer = fs.readFileSync(absPath);
      const ext = path.extname(absPath).toLowerCase() || ".png";
      const filename = `lookup_${character.id}${ext}`;
      return {
        thumbnailUrl: `attachment://${filename}`,
        attachment: { buffer, filename },
      };
    }
  } catch {
    // Fallback cleanly without thumbnail if file cannot be read
  }
  return {};
}

async function buildCharacterLookupReply(
  db: KageraDatabase,
  userId: string,
  character: CharacterDef,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const stats = getCharacterLookupStats(db, character.id);
  const prefix = getEffectiveUserPrefix(db, userId);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, userId);
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    character.id,
    rosterArtUrls,
    rosterArtCrops,
    undefined,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const pngBuffer = await renderCharacterLookupCardPng({
    character,
    wishlistCount: stats.wishlistCount,
    totalClaimed: stats.totalClaimed,
    totalGenerated: stats.totalGenerated,
    naturalMintCount: stats.naturalMintCount,
    byStars: stats.byStars,
    artwork: resolved.artwork,
    crop: resolved.crop,
  });
  const filename = `kagera-klu-${character.id}.png`;

  const dropInfo = computeCharacterSystemDropRate(character, CHARACTERS);
  const mediaLabel = MEDIA_ORIGIN_LABELS[character.mediaOrigin ?? "anime"];
  const dropPctStr =
    dropInfo.perSlotRate * 100 < 0.01
      ? `${(dropInfo.perSlotRate * 100).toFixed(4)}%`
      : `${(dropInfo.perSlotRate * 100).toFixed(3)}%`;

  const starSupply = ([5, 4, 3, 2, 1] as StarTier[])
    .map((s) => `${s}★ \`${stats.byStars[s] ?? 0}\``)
    .join(" · ");

  const lines = [
    `**${character.name}** · *${character.series}* (${mediaLabel})`,
    `Tier: **${dropInfo.tierSpec.label}** (\`${dropPctStr}/slot\`) · Wishlists: **${stats.wishlistCount.toLocaleString()}** · Claimed: **${stats.totalClaimed.toLocaleString()}** · Prints: **${stats.totalGenerated.toLocaleString()}**`,
    `5★ Natural Mints: **${stats.naturalMintCount.toLocaleString()}** · ${starSupply}`,
  ];

  const embed = new EmbedBuilder()
    .setColor(character.limitedEdition ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY)
    .setTitle("Character Lookup")
    .setDescription(lines.join("\n"))
    .setImage(`attachment://${filename}`)
    .setFooter({
      text: `Use ${prefix}wa ${character.name.toLowerCase()} to wishlist this character.`,
    });

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
  };
}

export function formatGrabDelta(droppedAt: number, grabbedAt: number): string {
  const deltaMs = Math.max(0, grabbedAt - droppedAt);
  if (deltaMs === 0) return "Instant";
  if (deltaMs < 60_000) {
    return `${(deltaMs / 1000).toFixed(1)}s`;
  }
  return formatDurationMs(deltaMs);
}

export async function handleCharInfoCommand(
  db: KageraDatabase,
  viewerUserId: string,
  rawCode: string = "",
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const cleaned = rawCode.trim();
  const prefix = getEffectiveUserPrefix(db, viewerUserId);

  const lookup = cleaned
    ? getCardByCode(db, cleaned)
    : getLatestCardForUser(db, viewerUserId);

  if (!lookup) {
    if (cleaned) {
      return errorReply(
        "Card Not Found",
        `No card with code \`[${cleaned}]\` exists in the KAGERA vault.`
      );
    }
    return errorReply(
      "No Cards Yet",
      `You don't own any claimed cards yet. Run \`${prefix}d\` to drop cards and claim one first, or pass a card code like \`${prefix}ci <code>\`.`
    );
  }

  const { card, ownerId, droppedBy, grabbedBy, grabbedAt, wishlistCount } = lookup;
  const character = getCharacterById(card.characterId);
  const droppedSec = Math.floor(card.droppedAt / 1000);
  const grabbedSec = Math.floor(grabbedAt / 1000);
  const grabDelta = formatGrabDelta(card.droppedAt, grabbedAt);
  const ownerState = getFullState(db, ownerId);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, ownerId);
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    card.characterId,
    rosterArtUrls,
    rosterArtCrops,
    card.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const pngBuffer = await renderCardInfoCardPng({
    card,
    character,
    grabDeltaText: grabDelta,
    grabbedAt,
    wishlistCount,
    isWishlisted: ownerState.wishlistedCharacterIds.includes(card.characterId),
    artwork: resolved.artwork,
    crop: resolved.crop,
  });
  const filename = `kagera-kci-${card.code}.png`;

  const frameDef = FRAMES.find((f) => f.id === card.cosmetics.frame) ?? FRAMES[0];
  const morphDef = getMorphById(card.cosmetics.morph);
  const auraDef = AURAS.find((a) => a.id === card.cosmetics.aura) ?? AURAS[0];
  const finishDef =
    ART_FINISHES.find((f) => f.id === card.cosmetics.artFinish) ?? ART_FINISHES[0];
  const bondBit =
    card.bondLevel && card.bondLevel > 0 ? ` · Bond **Lv.${card.bondLevel}**` : "";

  const lines = [
    `**${character.name}** \`[${card.code}]\` · Owner: ${formatOwnerDisplay(ownerId)}`,
    `Print **#${card.printNumber}** · ${formatStars(card.stars)} · Wishlists: **${wishlistCount.toLocaleString()}**${bondBit}`,
    `Cosmetics: Frame **${card.frameInstanceId ? frameDef.name : "Default Silver"}** · Morph **${morphDef.name}** · Aura **${card.auraInstanceId ? auraDef.name : "None"}** · Finish **${finishDef.name}**`,
    `Dropped: <t:${droppedSec}:F> (<t:${droppedSec}:R>) · by ${formatOwnerDisplay(droppedBy)}`,
    `Grabbed: <t:${grabbedSec}:F> (<t:${grabbedSec}:R>) · by ${formatOwnerDisplay(grabbedBy)} (**${grabDelta}**)`,
  ];

  const embed = new EmbedBuilder()
    .setColor(
      card.printNumber <= 9 || card.stars === 5 ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY
    )
    .setTitle("Character Info")
    .setDescription(lines.join("\n"))
    .setImage(`attachment://${filename}`)
    .setFooter({
      text: `Use ${prefix}wi ${card.code} for worker stats.`,
    });

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
  };
}

export async function handleWorkerInfoCommand(
  db: KageraDatabase,
  viewerUserId: string,
  rawCode: string = "",
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const cleaned = rawCode.trim();
  const prefix = getEffectiveUserPrefix(db, viewerUserId);

  const lookup = cleaned
    ? getCardByCode(db, cleaned)
    : getLatestCardForUser(db, viewerUserId);

  if (!lookup) {
    if (cleaned) {
      return errorReply(
        "Card Not Found",
        `No card with code \`[${cleaned}]\` exists in the KAGERA vault.`
      );
    }
    return errorReply(
      "No Cards Yet",
      `You don't own any claimed cards yet. Run \`${prefix}d\` to drop cards and claim one first, or pass a card code like \`${prefix}wi <code>\`.`
    );
  }

  const { card, ownerId, wishlistCount } = lookup;
  const character = getCharacterById(card.characterId);
  const stats = computeCardStats(card);
  const grabText = formatGrabSpeedText(stats.grabDeltaMs);
  const ownerState = getFullState(db, ownerId);
  const { rosterArtUrls, rosterArtCrops } = getEffectiveRosterConfig(db, ownerId);
  const resolved = await resolveAndLoadServerCardArtwork(
    db,
    card.characterId,
    rosterArtUrls,
    rosterArtCrops,
    card.customPortraitUrl,
    { allowRemoteAutoFetch: options.allowRemoteAutoFetch }
  );

  const pngBuffer = await renderWorkerInfoCardPng({
    card,
    character,
    stats,
    grabSpeedText: grabText,
    wishlistCount,
    isWishlisted: ownerState.wishlistedCharacterIds.includes(card.characterId),
    artwork: resolved.artwork,
    crop: resolved.crop,
  });
  const filename = `kagera-kwi-${card.code}.png`;

  const bondNote =
    stats.bondEffortBonus > 0 ? ` · Bond **+${stats.bondEffortBonus}**` : "";
  const awakenedNote =
    stats.awakenedEffortBonus > 0
      ? ` · ✦ Awakened **+${stats.awakenedEffortBonus}** (${card.awakenedTitle ?? "AWAKENED"})`
      : "";
  const lines = [
    `**${character.name}** \`[${card.code}]\` · Print **#${card.printNumber}** · ${formatStars(card.stars)}`,
    `Owner: ${formatOwnerDisplay(ownerId)} · Rank **${stats.overallGrade}** · **${stats.effort} Effort**${bondNote}${awakenedNote}`,
    `Toughness **${stats.toughness}** · Quickness **${stats.quickness}** · Style **${stats.style}** · Grab: **${grabText}**`,
  ];

  const embed = new EmbedBuilder()
    .setColor(
      stats.overallGrade === "S+" || stats.overallGrade === "S"
        ? EMBED_COLOR_GOLD
        : EMBED_COLOR_PRIMARY
    )
    .setTitle("Worker Info")
    .setDescription(lines.join("\n"))
    .setImage(`attachment://${filename}`)
    .setFooter({
      text: `Grab Bonus: +${stats.grabSpeed.bonusPercent}% · Print Bonus: +${stats.printBonusPercent}% · Use ${prefix}ci ${card.code} for provenance.`,
    });

  return {
    embed,
    attachment: { buffer: pngBuffer, filename },
  };
}

export async function handleLookupCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = "",
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordCommandReply> {
  const trimmed = rawQuery.trim();
  const { exact, candidates } = matchCharactersForWishlist(trimmed, CHARACTERS);

  // Instant lookup if exact match or unique partial match (e.g. "klu gojo")
  if (exact) {
    return buildCharacterLookupReply(db, userId, exact, options);
  }
  if (trimmed.length > 0 && candidates.length === 1) {
    return buildCharacterLookupReply(db, userId, candidates[0], options);
  }

  const hasMatches = candidates.length > 0;
  const listToDisplay = hasMatches ? candidates.slice(0, 25) : CHARACTERS.slice(0, 25);
  const prefix = getEffectiveUserPrefix(db, userId);

  const lines = listToDisplay.slice(0, 12).map((ch, idx) => {
    const stats = getCharacterLookupStats(db, ch.id);
    return `\`${String(idx + 1).padStart(2, " ")}.\` **${ch.name}** · *${ch.series}* · ♥ ${stats.wishlistCount.toLocaleString()}`;
  });
  const overflowNote =
    listToDisplay.length > 12 ? `\n*…and ${listToDisplay.length - 12} more in the menu below.*` : "";

  const intro = !trimmed
    ? "Pick a character from the menu below:"
    : hasMatches
      ? `Found **${listToDisplay.length}** matches for \`${trimmed}\` — select one below:`
      : `No character matched \`${trimmed}\`. Pick from the roster below:`;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle("Character Lookup")
    .setDescription(`${intro}\n\n${lines.join("\n")}${overflowNote}`)
    .setFooter({
      text: `Tip: Run ${prefix}lu <character name> to look up directly.`,
    });

  const selectMenu: DiscordSelectMenuSpec = {
    customId: buildLookupSelectCustomId(userId),
    placeholder: "Choose a character to look up...",
    options: listToDisplay.map((ch) => ({
      label: ch.name,
      value: ch.id,
      description: ch.series,
    })),
  };

  return { embed, selectMenu };
}

export async function handleLookupSelectMenu(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  selectedCharacterId: string,
  options: { allowRemoteAutoFetch?: boolean } = {}
): Promise<DiscordSelectMenuResult> {
  const parsed = parseLookupSelectCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid lookup selection menu." };
  }
  if (actorUserId !== parsed.ownerUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the collector who opened this lookup list can choose a character.",
    };
  }

  const character = CHARACTERS.find((ch) => ch.id === selectedCharacterId);
  if (!character) {
    return { ok: false, ephemeralMessage: "Selected character was not found." };
  }

  const reply = await buildCharacterLookupReply(db, actorUserId, character, options);
  return {
    ok: true,
    embed: reply.embed,
    attachment: reply.attachment,
  };
}

export function buildRemindersReply(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now(),
  statusBanner?: string
): DiscordCommandReply {
  const state = getFullState(db, userId, now);

  const lines = REMINDER_CATALOG.map((meta) => {
    const enabled = state.reminders[meta.kind];
    return `${formatCooldownStatusLine(state, meta.kind, now)} · \`${enabled ? "ON" : "OFF"}\``;
  });

  const enabledCount = ALL_REMINDER_KINDS.filter((k) => state.reminders[k]).length;
  const header = `${formatOwnerDisplay(userId)} · **${enabledCount}/${ALL_REMINDER_KINDS.length}** active`;
  const bannerBlock = statusBanner ? `\n> ${statusBanner}` : "";
  const prefix = getEffectiveUserPrefix(db, userId);

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR_PRIMARY)
    .setTitle("Reminders")
    .setDescription(`${header}${bannerBlock}\n\n${lines.join("\n")}`)
    .setFooter({
      text: `Click a button below or run ${prefix}rm <drop|grab|work|mg|daily|all|off>`,
    });

  const toggleRow: DiscordButtonSpec[] = REMINDER_CATALOG.map((meta) => {
    const on = state.reminders[meta.kind];
    return {
      customId: buildReminderButtonCustomId(userId, meta.kind),
      label: `${meta.label}: ${on ? "ON" : "OFF"}`,
      disabled: false,
      style: on ? "success" : "secondary",
    };
  });

  const bulkRow: DiscordButtonSpec[] = [
    {
      customId: buildReminderButtonCustomId(userId, "all_on"),
      label: "Enable All",
      disabled: enabledCount === ALL_REMINDER_KINDS.length,
      style: "primary",
    },
    {
      customId: buildReminderButtonCustomId(userId, "all_off"),
      label: "Disable All",
      disabled: enabledCount === 0,
      style: "secondary",
    },
  ];

  return {
    embed,
    buttonRows: [toggleRow, bulkRow],
  };
}

export function handleRemindersCommand(
  db: KageraDatabase,
  userId: string,
  target: ReminderTarget = "view",
  options: { now?: number; channelId?: string | null } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  const channelId = options.channelId;

  if (target === "all_on") {
    setAllRemindersTx(db, userId, true, { channelId, now });
    return buildRemindersReply(
      db,
      userId,
      now,
      "All 5 cooldown reminders are now **ON**. You will be pinged as soon as each timer finishes."
    );
  }
  if (target === "all_off") {
    setAllRemindersTx(db, userId, false, { channelId, now });
    return buildRemindersReply(db, userId, now, "All cooldown reminders are now **OFF**.");
  }
  if (target !== "view") {
    const res = toggleReminderTx(db, userId, target, { channelId, now });
    const meta = REMINDER_CATALOG_MAP[target];
    return buildRemindersReply(
      db,
      userId,
      now,
      `**${meta.label}** reminder turned **${res.enabled ? "ON" : "OFF"}**.`
    );
  }

  return buildRemindersReply(db, userId, now);
}

export function handleReminderButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  options: { now?: number; channelId?: string | null } = {}
): DiscordInteractiveButtonResult {
  const parsed = parseReminderButtonCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid reminder button." };
  }
  if (actorUserId !== parsed.userId) {
    return {
      ok: false,
      ephemeralMessage: `Only the collector who opened this panel can toggle these reminders. Run \`${PREFIX_COMMAND_TOKEN}rm\` for your own!`,
    };
  }

  const reply = handleRemindersCommand(db, actorUserId, parsed.action, options);
  return { ok: true, reply };
}

export async function handleWorkCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): Promise<DiscordCommandReply> {
  try {
    const res = performWorkTx(db, userId, now, randomFn);
    awardSeasonPassXpTx(db, userId, SEASON_XP_SOURCES.work, now);
    recordClanWarPointsTx(
      db,
      userId,
      "effort",
      Math.max(10, Math.round(res.payout.workerEffortTotal / 15)),
      now
    );
    const clanTagLine = res.clanBonus
      ? ` · [${res.clanBonus.clanTag}] +${res.clanBonus.bonusGold.toLocaleString()}g`
      : "";
    const crownTagLine =
      res.crownBonusGold > 0 ? ` · +${res.crownBonusGold.toLocaleString()}g Crown` : "";
    const inkEarnedText =
      res.payout.inkEssence > 0 ? ` · **+${res.payout.inkEssence} Ink**` : "";

    const harvest = res.glassStarHarvest;
    const dropPct = Math.round(harvest.odds.dropChance * 100);
    const starLine =
      harvest.quantity > 0
        ? `\n✦ **+${harvest.quantity}× Glass Star ${harvest.quantity === 1 ? "Entity" : "Entities"}**${harvest.isBulk ? " *(Bulk)*" : ""} · Owned: **${res.state.inventory.glass_star_entity.toLocaleString()}×**`
        : `\n○ No Glass Star Entity *(${dropPct}% chance · ${res.payout.workerEffortTotal.toLocaleString()} Power)*`;

    const png = await renderWorkShiftHarvestPng({
      workerCount: res.workerCount,
      payout: res.payout,
      clanBonus: res.clanBonus,
      harvest,
      totalEntitiesOwned: res.state.inventory.glass_star_entity,
    });

    const embed = new EmbedBuilder()
      .setColor(harvest.quantity > 0 ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY)
      .setTitle(
        harvest.isBulk
          ? `Work Complete · Bulk Harvest (+${harvest.quantity}×)`
          : harvest.quantity > 0
            ? `Work Complete · +${harvest.quantity}× Glass Star`
            : "Work Complete"
      )
      .setDescription(
        `${formatOwnerDisplay(userId)} earned ${ICON_GOLD} **+${res.payout.gold.toLocaleString()} Gold**${inkEarnedText}${clanTagLine}${crownTagLine}${starLine}`
      )
      .setImage("attachment://kagera-work-harvest.png")
      .setFooter({
        text: `Job Board ${res.workerCount}/5 (${res.payout.workerEffortTotal.toLocaleString()} Power) · Spend Glass Stars on kmorph`,
      });
    return {
      embed,
      attachment: { filename: "kagera-work-harvest.png", buffer: png },
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      const state = getFullState(db, userId, now);
      const remaining =
        state.lastWorkAt !== null
          ? Math.max(0, state.lastWorkAt + WORK_COOLDOWN_MS - now)
          : 0;
      if (remaining > 0) {
        return {
          ephemeral: true,
          embed: new EmbedBuilder()
            .setColor(EMBED_COLOR_ERROR)
            .setTitle("Work On Cooldown")
            .setDescription(`Ready in **${formatDurationMs(remaining)}**.`),
        };
      }
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_ERROR)
          .setTitle("Job Board Required")
          .setDescription(err.message),
      };
    }
    throw err;
  }
}

export function handleVoteCommand(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DiscordCommandReply {
  const state = getFullState(db, userId, now);
  const remainingMs =
    state.lastVoteAt !== null ? Math.max(0, state.lastVoteAt + VOTE_COOLDOWN_MS - now) : 0;
  const ready = remainingMs === 0;
  const voteUrl = process.env.KAGERA_VOTE_URL?.trim();
  const voteLinkLine = voteUrl ? `\nVote page: ${voteUrl}` : "";

  const embed = new EmbedBuilder()
    .setColor(ready ? EMBED_COLOR_GOLD : EMBED_COLOR_PRIMARY)
    .setTitle("Vote")
    .setDescription(
      `${formatOwnerDisplay(userId)} · Reward: **+1 Drop Ticket** every 12h\n` +
        `Votes: **${state.votesCount.toLocaleString()}** · Tickets: **${state.inventory.tickets.toLocaleString()}**\n` +
        `Status: ${ready ? "**Ready**" : `Ready in **${formatDurationMs(remainingMs)}**`}` +
        `${voteLinkLine}`
    );

  if (!ready) {
    return { embed };
  }

  return {
    embed,
    buttons: [
      {
        customId: `${VOTE_BUTTON_PREFIX}:${userId}:claim`,
        label: "Vote & Claim +1 Ticket",
        disabled: false,
        style: "success",
      },
    ],
  };
}

export function handleVoteButton(
  db: KageraDatabase,
  clickerId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== VOTE_BUTTON_PREFIX || parts[2] !== "claim") {
    return { ok: false, ephemeralMessage: "Invalid vote button." };
  }
  const ownerId = parts[1];
  if (clickerId !== ownerId) {
    return {
      ok: false,
      ephemeralMessage: `Run \`${PREFIX_COMMAND_TOKEN}vote\` to claim your own vote.`,
    };
  }
  try {
    const res = claimVoteRewardTx(db, clickerId, now);
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_SUCCESS)
      .setTitle("Vote Claimed")
      .setDescription(
        `${formatOwnerDisplay(clickerId)} received **+${res.granted.tickets ?? 1} Drop Ticket**.\n` +
          `Votes: **${res.votesCount.toLocaleString()}** · Tickets: **${res.state.inventory.tickets.toLocaleString()}**`
      );
    return { ok: true, reply: { embed } };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function handleMinigameCommand(
  db: KageraDatabase,
  userId: string,
  options: { now?: number; randomFn?: () => number } = {}
): DiscordCommandReply {
  const now = options.now ?? Date.now();
  try {
    const res = startMinigameTx(db, userId, { now, randomFn: options.randomFn });
    const letters = ["A", "B", "C", "D"];
    const optionLines = res.challenge.options.map((opt, idx) => `**${letters[idx]}.** ${opt}`);
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle(res.resumed ? "Minigame (Active)" : "Minigame")
      .setDescription(
        `${formatOwnerDisplay(userId)}\n\n${res.challenge.prompt}\n\n${optionLines.join("\n")}`
      );

    const buttons: DiscordButtonSpec[] = res.challenge.options.map((opt, idx) => ({
      customId: buildMinigameButtonCustomId(userId, idx),
      label: `${letters[idx]}. ${opt}`.slice(0, 80),
      disabled: false,
      style: "primary",
    }));

    return { embed, buttons };
  } catch (err) {
    if (err instanceof EconomyError) {
      const state = getFullState(db, userId, now);
      const remaining =
        state.lastMinigameAt !== null
          ? Math.max(0, state.lastMinigameAt + MINIGAME_COOLDOWN_MS - now)
          : 0;
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(EMBED_COLOR_ERROR)
          .setTitle("Minigame On Cooldown")
          .setDescription(`Ready in **${formatDurationMs(remaining)}**.`),
      };
    }
    throw err;
  }
}

export function handleMinigameButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string,
  now: number = Date.now()
): DiscordInteractiveButtonResult {
  const parsed = parseMinigameButtonCustomId(customId);
  if (!parsed) {
    return { ok: false, ephemeralMessage: "Invalid minigame answer button." };
  }
  if (actorUserId !== parsed.userId) {
    return {
      ok: false,
      ephemeralMessage: `Only the player who started this minigame can answer.`,
    };
  }

  try {
    const res = answerMinigameTx(db, actorUserId, parsed.choiceIndex, now);
    const rewardParts: string[] = [];
    if (res.granted.gold) {
      const crownBit = res.crownBonusGold > 0 ? ` *(+${res.crownBonusGold}g Crown)*` : "";
      rewardParts.push(`**+${res.granted.gold} Gold**${crownBit}`);
    }
    if (res.granted.ink_essence) rewardParts.push(`**+${res.granted.ink_essence} Ink Essence**`);
    if (res.granted.tickets) rewardParts.push(`**+${res.granted.tickets} Drop Ticket**`);

    const embed = new EmbedBuilder()
      .setColor(res.correct ? EMBED_COLOR_SUCCESS : EMBED_COLOR_ERROR)
      .setTitle(res.correct ? "Correct" : "Incorrect")
      .setDescription(
        `${formatOwnerDisplay(actorUserId)} · ${res.selectedOption}${res.correct ? "" : ` (Answer: **${res.correctOption}**)`}\n` +
          `Rewards: ${rewardParts.join(" · ")}`
      );

    return { ok: true, reply: { embed } };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

export function buildDueReminderMessage(
  due: DueReminder,
  _prefix: string = PREFIX_COMMAND_TOKEN
): string {
  const meta = REMINDER_CATALOG_MAP[due.kind];
  return `${formatOwnerDisplay(due.userId)} Your **${meta.label}** is ready`;
}

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseReminderTargetArg(rawArg: string): ReminderTarget {
  const arg = rawArg.trim().toLowerCase();
  if (!arg || arg === "list" || arg === "view" || arg === "status") return "view";
  if (arg === "all" || arg === "on" || arg === "enable" || arg === "all_on") return "all_on";
  if (arg === "off" || arg === "none" || arg === "disable" || arg === "all_off") return "all_off";
  if (arg === "d" || arg === "drop" || arg === "drops") return "drop";
  if (arg === "g" || arg === "grab" || arg === "claim" || arg === "grabs") return "grab";
  if (arg === "w" || arg === "wk" || arg === "work" || arg === "shift") return "work";
  if (arg === "mg" || arg === "m" || arg === "minigame" || arg === "minigames" || arg === "game" || arg === "trivia") {
    return "minigame";
  }
  if (arg === "daily" || arg === "day") return "daily";
  return "view";
}

function parseDiscordUserIdArg(rawArg: string): string | null {
  const trimmed = rawArg.trim();
  if (!trimmed) return null;
  const mention = /^<@!?(\d{15,22})>$/.exec(trimmed);
  if (mention) return mention[1];
  const rawId = /^(\d{15,22})$/.exec(trimmed);
  if (rawId) return rawId[1];
  return null;
}

export type ParsedPrefixCommand =
  | { command: "drop"; useDropPass: boolean }
  | { command: "collection"; sort: CollectionSortMode; filter: string; targetUserId: string | null }
  | { command: "view"; code: string }
  | { command: "burn"; code: string }
  | { command: "multiburn"; args: string }
  | { command: "lock"; code: string; locked: boolean }
  | { command: "tag"; code: string; tag: string }
  | { command: "inventory"; tab: InventoryTab; targetUserId: string | null }
  | { command: "daily" }
  | { command: "vote" }
  | { command: "event" }
  | { command: "weekly_event"; sub: string }
  | { command: "value"; query: string }
  | { command: "history" }
  | { command: "wishlist_add"; query: string }
  | { command: "wishlist_remove"; query: string }
  | { command: "wishlist_list"; targetUserId: string | null }
  | { command: "cooldown" }
  | { command: "userinfo"; targetUserId: string | null }
  | { command: "profile"; targetUserId: string | null; sub?: string }
  | { command: "privacy"; arg: string }
  | { command: "giveaway"; args: string }
  | { command: "codex"; query: string }
  | { command: "title"; arg: string }
  | { command: "tester" }
  | { command: "bio"; text: string }
  | { command: "theme"; arg: string }
  | { command: "rain"; arg: string }
  | { command: "invites" }
  | { command: "swap"; fromCode: string; toCode: string }
  | { command: "mostwished" }
  | { command: "charinfo"; code: string }
  | { command: "workerinfo"; code: string }
  | { command: "lookup"; query: string }
  | { command: "prefix"; arg: string }
  | { command: "reminders"; target: ReminderTarget }
  | { command: "work" }
  | { command: "minigame" }
  | { command: "jobboard"; args: string }
  | { command: "give"; targetUserId: string | null; itemArg: string }
  | { command: "trade"; args: string }
  | { command: "shop"; section: ShopSectionTab }
  | { command: "buy"; query: string }
  | { command: "upgrade"; code: string }
  | { command: "frame"; code: string; query: string }
  | { command: "useframe"; code: string; query: string }
  | { command: "morph"; code: string; query: string }
  | { command: "aura"; code: string; query: string }
  | { command: "dye"; code: string }
  | { command: "leaderboard"; category: LeaderboardCategory }
  | { command: "market"; query: string }
  | { command: "sell"; code: string; price: string }
  | { command: "mbuy"; target: string }
  | { command: "mcancel"; target: string }
  | { command: "album"; args: string }
  | { command: "banner"; select: string }
  | { command: "quests" }
  | { command: "frames_vault" }
  | { command: "rank"; targetUserId: string | null }
  | { command: "levels" }
  | { command: "visit"; args: string }
  | { command: "duel"; args: string }
  | { command: "team"; args: string }
  | { command: "raid"; args: string }
  | { command: "clan"; args: string }
  | { command: "auction"; args: string }
  | { command: "bid"; args: string }
  | { command: "blackmarket" }
  | { command: "bounty"; args: string }
  | { command: "legacy"; args: string }
  | { command: "sign"; args: string }
  | { command: "wanted" }
  | { command: "crown" }
  | { command: "surge"; trigger: boolean }
  | { command: "awaken"; code: string }
  | { command: "forge"; code: string }
  | { command: "pass" }
  | { command: "start" }
  | { command: "help"; query: string };

const HELP_TAB_BUTTONS: readonly { id: HelpTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "cards", label: "Cards" },
  { id: "info", label: "Info & Style" },
  { id: "economy", label: "Economy" },
  { id: "social", label: "Social" },
  { id: "utility", label: "Timers" },
];

function buildHelpTabButtonRows(userId: string, activeTab: HelpTab): DiscordButtonSpec[][] {
  const allButtons = HELP_TAB_BUTTONS.map((tab) => ({
    customId: `${HELP_TAB_PREFIX}:${userId}:${tab.id}`,
    label: tab.label,
    disabled: tab.id === activeTab,
    style: (tab.id === activeTab ? "primary" : "secondary") as DiscordButtonSpec["style"],
  }));
  return [allButtons.slice(0, 3), allButtons.slice(3)];
}

export function handleHelpCommand(
  db: KageraDatabase,
  userId: string,
  rawQuery: string = ""
): DiscordCommandReply {
  const prefix = getEffectiveUserPrefix(db, userId);
  const trimmed = rawQuery.trim();

  // Check if user requested a specific command (e.g. `k!help drop` or `k!help rm`)
  if (trimmed) {
    const categoryMatch = resolveHelpCategoryQuery(trimmed);
    if (!categoryMatch) {
      const cmdMatch = findBotCommandByQuery(trimmed);
      if (cmdMatch) {
        const syntax = formatCommandSyntax(cmdMatch, prefix);
        const aliases = formatCommandAliases(cmdMatch, prefix);
        const example = formatCommandExample(cmdMatch, prefix);
        const cat = BOT_COMMAND_CATEGORIES.find((c) => c.id === cmdMatch.category);

        const lines = [
          cmdMatch.summary,
          "",
          `Usage — \`${syntax}\``,
          !cmdMatch.isButtonAction ? `Slash — \`${cmdMatch.slash}\`` : null,
          aliases.length > 0 ? `Aliases — ${aliases.map((a) => `\`${a}\``).join(", ")}` : null,
          cmdMatch.cooldown ? `Cooldown — \`${cmdMatch.cooldown}\`` : null,
          `Example — \`${example}\``,
        ].filter((line): line is string => line !== null);

        return {
          embed: new EmbedBuilder()
            .setColor(EMBED_COLOR_PRIMARY)
            .setTitle(`Command Help — ${cmdMatch.name}`)
            .setDescription(lines.join("\n"))
            .setFooter({
              text: `${cat?.label ?? "Commands"} · Active prefix: ${prefix} · Use ${prefix}help for all commands`,
            }),
          buttons: [
            {
              customId: `${HELP_TAB_PREFIX}:${userId}:all`,
              label: "All Commands",
              disabled: false,
              style: "secondary",
            },
          ],
        };
      }
    }
  }

  const activeTab: HelpTab = trimmed ? resolveHelpCategoryQuery(trimmed) ?? "all" : "all";

  if (activeTab === "all") {
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle("KAGERA Commands")
      .setDescription(
        `Active prefix: \`${prefix}\` (or use \`/\` slash commands). Change anytime with \`${prefix}prefix k\`.\nUse \`${prefix}help <command>\` for aliases & examples.`
      )
      .setFooter({ text: `KAGERA Help · ${BOT_COMMANDS.length} commands · Click a category tab below` });

    for (const cat of BOT_COMMAND_CATEGORIES) {
      const entries = BOT_COMMANDS.filter((c) => c.category === cat.id);
      const value = entries
        .map((c) => {
          const shortToken = c.isButtonAction
            ? "Claim #1–#3"
            : `\`${prefix}${c.primaryToken}\`${c.aliases[0] ? ` (\`${prefix}${c.aliases[0]}\`)` : ""}`;
          const cdTag = c.cooldown ? ` · *${c.cooldown}*` : "";
          return `${shortToken} — ${c.name}${cdTag}`;
        })
        .join("\n");
      embed.addFields({ name: cat.label, value: value.slice(0, 1024), inline: false });
    }

    return {
      embed,
      buttonRows: buildHelpTabButtonRows(userId, "all"),
    };
  }

  const categoryMeta =
    BOT_COMMAND_CATEGORIES.find((c) => c.id === activeTab) ?? BOT_COMMAND_CATEGORIES[0];
  const entries = BOT_COMMANDS.filter((c) => c.category === categoryMeta.id);

  const lines = entries.map((c) => {
    const syntax = formatCommandSyntax(c, prefix);
    const aliases = formatCommandAliases(c, prefix);
    const aliasText = aliases.length > 0 ? ` · Aliases: ${aliases.map((a) => `\`${a}\``).join(", ")}` : "";
    const cdText = c.cooldown ? ` · Cooldown: \`${c.cooldown}\`` : "";
    return `\`${syntax}\` — **${c.name}**${cdText}\n${c.summary}${aliasText}`;
  });

  return {
    embed: new EmbedBuilder()
      .setColor(EMBED_COLOR_PRIMARY)
      .setTitle(`KAGERA Commands — ${categoryMeta.label}`)
      .setDescription(lines.join("\n\n").slice(0, 4000))
      .setFooter({
        text: `Active prefix: ${prefix} · Use ${prefix}help <command> for details`,
      }),
    buttonRows: buildHelpTabButtonRows(userId, activeTab),
  };
}

export function handleHelpTabButton(
  db: KageraDatabase,
  actorUserId: string,
  customId: string
): DiscordInteractiveButtonResult {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== HELP_TAB_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid help category." };
  }
  const [, ownerId, rawTab] = parts;
  if (!ownerId) {
    return { ok: false, ephemeralMessage: "Invalid help category." };
  }
  if (ownerId !== actorUserId) {
    return {
      ok: false,
      ephemeralMessage: "Only the player who opened this Help menu can switch its tabs.",
    };
  }
  if (
    rawTab !== "all" &&
    rawTab !== "cards" &&
    rawTab !== "info" &&
    rawTab !== "economy" &&
    rawTab !== "social" &&
    rawTab !== "utility"
  ) {
    return { ok: false, ephemeralMessage: "Invalid help category." };
  }
  return { ok: true, reply: handleHelpCommand(db, ownerId, rawTab) };
}

function parseLeaderboardCategoryArg(raw: string): LeaderboardCategory {
  const q = raw.trim().toLowerCase();
  if (q === "mint" || q === "mints" || q === "5" || q === "5star") return "mints";
  if (q === "gold" || q === "g" || q === "rich" || q === "bal") return "gold";
  if (q === "streak" || q === "streaks" || q === "daily") return "streak";
  if (q === "cards" || q === "card" || q === "vault" || q === "collection") return "cards";
  return "effort";
}

export function parsePrefixCommand(
  rawContent: string,
  prefix: string = PREFIX_COMMAND_TOKEN
): ParsedPrefixCommand | null {
  if (typeof rawContent !== "string") return null;
  const normalizedPrefix = prefix.trim();
  if (!normalizedPrefix) return null;
  const trimmed = rawContent.trim();
  if (trimmed.length < normalizedPrefix.length + 1 || trimmed.length > 256) return null;

  const pattern = new RegExp(`^${escapeRegexLiteral(normalizedPrefix)}([a-z][a-z0-9]*)(?:\\s+([\\s\\S]*))?$`, "i");
  const match = pattern.exec(trimmed);
  if (!match) return null;

  const alias = match[1].toLowerCase();
  const rest = (match[2] ?? "").trim();
  const tokens = rest.split(/\s+/).filter(Boolean);
  const firstArg = tokens[0] ?? "";
  const afterFirstArg = tokens.slice(1).join(" ");

  switch (alias) {
    case "d":
    case "drop": {
      const argLower = firstArg.toLowerCase();
      const useDropPass =
        argLower === "pass" || argLower === "drop_pass" || argLower === "droppass";
      return { command: "drop", useDropPass };
    }
    case "c":
    case "col":
    case "coll":
    case "collection": {
      let sort: CollectionSortMode = "print";
      let targetUserId: string | null = null;
      const filterTokens: string[] = [];
      for (const tok of tokens) {
        const mentionId = parseDiscordUserIdArg(tok);
        if (mentionId && !targetUserId) {
          targetUserId = mentionId;
          continue;
        }
        const lower = tok.toLowerCase();
        if (lower === "stars" || lower === "effort" || lower === "recent" || lower === "print") {
          sort = lower;
        } else {
          const sortFlag = /^(?:sort|order|o):([a-z]+)$/.exec(lower);
          if (sortFlag) {
            const parsedSort = parseCollectionSortToken(sortFlag[1]);
            if (parsedSort) {
              sort = parsedSort;
              continue;
            }
          }
          filterTokens.push(tok);
        }
      }
      return {
        command: "collection",
        sort,
        filter: filterTokens.join(" ").slice(0, 48),
        targetUserId,
      };
    }
    case "v":
    case "view":
      return { command: "view", code: firstArg.slice(0, 16) };
    case "b":
    case "burn":
      return { command: "burn", code: rest.slice(0, 160) };
    case "mb":
    case "multiburn":
    case "qburn":
    case "quickburn":
      return {
        command: "multiburn",
        args: (alias === "qburn" || alias === "quickburn") && !rest ? "dupes" : rest.slice(0, 160),
      };
    case "lock":
    case "lk":
      return { command: "lock", code: rest.slice(0, 120), locked: true };
    case "unlock":
    case "ulk":
      return { command: "lock", code: rest.slice(0, 120), locked: false };
    case "tag":
    case "t":
      return { command: "tag", code: firstArg.slice(0, 24), tag: afterFirstArg.slice(0, 120) };
    case "i":
    case "inv":
    case "bag":
    case "bal":
    case "wallet":
    case "inventory": {
      let targetUserId: string | null = null;
      let tab: InventoryTab = "wallet";
      for (const tok of tokens) {
        const mentionId = parseDiscordUserIdArg(tok);
        if (mentionId && !targetUserId) {
          targetUserId = mentionId;
          continue;
        }
        const argLower = tok.toLowerCase();
        if (argLower === "materials" || argLower === "mat" || argLower === "dust") {
          tab = "materials";
        } else if (argLower === "items" || argLower === "boosters" || argLower === "bag") {
          tab = "items";
        } else if (argLower === "cosmetics" || argLower === "frames" || argLower === "auras") {
          tab = "cosmetics";
        }
      }
      return { command: "inventory", tab, targetUserId };
    }
    case "daily":
      return { command: "daily" };
    case "vote":
    case "vt":
      return { command: "vote" };
    case "event":
    case "events":
    case "race":
    case "tournament":
      return { command: "weekly_event", sub: firstArg.slice(0, 24) };
    case "limited":
    case "dec2026":
      return { command: "event" };
    case "value":
    case "val":
    case "price":
      return { command: "value", query: rest.slice(0, 64) };
    case "history":
    case "th":
    case "tradehistory":
    case "gifthistory":
      return { command: "history" };
    case "wa":
    case "wishadd":
    case "wish":
      return { command: "wishlist_add", query: rest.slice(0, 64) };
    case "wr":
    case "wishremove":
    case "unwish":
      return { command: "wishlist_remove", query: rest.slice(0, 64) };
    case "wl":
    case "wishlist": {
      const subWl = firstArg.toLowerCase();
      if (subWl === "top" || subWl === "lb" || subWl === "most" || subWl === "rank") {
        return { command: "mostwished" };
      }
      return { command: "wishlist_list", targetUserId: parseDiscordUserIdArg(firstArg) };
    }
    case "mostwished":
    case "mw":
    case "topwish":
    case "wltop":
      return { command: "mostwished" };
    case "swap":
    case "transfer": {
      const toks = rest.split(/\s+/).filter(Boolean);
      return {
        command: "swap",
        fromCode: (toks[0] ?? "").slice(0, 20),
        toCode: (toks[1] ?? "").slice(0, 20),
      };
    }
    case "cd":
    case "cooldown":
    case "cooldowns":
      return { command: "cooldown" };
    case "ui":
    case "u":
    case "userinfo":
      return { command: "userinfo", targetUserId: parseDiscordUserIdArg(firstArg) };
    case "profile":
    case "prof": {
      const lowerSub = firstArg.toLowerCase();
      if (lowerSub === "theme" || lowerSub === "themes") {
        return { command: "theme", arg: afterFirstArg.slice(0, 48) };
      }
      if (lowerSub === "bio" || lowerSub === "motto") {
        return { command: "bio", text: afterFirstArg.slice(0, 64) };
      }
      if (lowerSub === "title" || lowerSub === "titles") {
        return { command: "title", arg: afterFirstArg.slice(0, 48) };
      }
      return { command: "profile", targetUserId: parseDiscordUserIdArg(firstArg) };
    }
    case "giveaway":
    case "gw":
    case "gaw":
      return { command: "giveaway", args: rest.slice(0, 64) };
    case "codex":
    case "series":
    case "cdx":
      return { command: "codex", query: rest.slice(0, 64) };
    case "title":
    case "titles":
      return { command: "title", arg: rest.slice(0, 48) };
    case "tester":
    case "testergift":
    case "xmas":
    case "christmas":
      return { command: "tester" };
    case "bio":
    case "motto":
      return { command: "bio", text: rest.slice(0, 64) };
    case "theme":
    case "themes":
      return { command: "theme", arg: rest.slice(0, 48) };
    case "rain":
      return { command: "rain", arg: rest.slice(0, 32) };
    case "party":
    case "dropparty":
      return { command: "rain", arg: "party" };
    case "invites":
    case "invite":
    case "inviter":
    case "inviters":
      return { command: "invites" };
    case "ci":
    case "charinfo":
    case "cardinfo":
    case "info":
      return { command: "charinfo", code: firstArg.slice(0, 16) };
    case "wi":
    case "workerinfo":
    case "stats":
    case "cs":
    case "cardstats":
      return { command: "workerinfo", code: firstArg.slice(0, 16) };
    case "lu":
    case "lookup":
    case "char":
    case "character":
      return { command: "lookup", query: rest.slice(0, 64) };
    case "prefix":
      return { command: "prefix", arg: rest.slice(0, 32) };
    case "private":
    case "privacy":
    case "priv":
      return { command: "privacy", arg: rest.slice(0, 32) };
    case "rm":
    case "remind":
    case "reminder":
    case "reminders":
      return { command: "reminders", target: parseReminderTargetArg(firstArg) };
    case "w":
    case "wk":
    case "work":
    case "shift":
      return { command: "work" };
    case "mg":
    case "minigame":
    case "game":
    case "trivia":
      return { command: "minigame" };
    case "jb":
    case "jobboard":
    case "jobs":
    case "workers":
      return { command: "jobboard", args: rest.slice(0, 64) };
    case "give":
    case "gift":
      return {
        command: "give",
        targetUserId: parseDiscordUserIdArg(firstArg),
        itemArg: afterFirstArg.slice(0, 32),
      };
    case "trade":
    case "tr":
      return { command: "trade", args: rest.slice(0, 64) };
    case "shop":
    case "sh":
    case "store": {
      const argLower = firstArg.toLowerCase();
      const section: ShopSectionTab =
        argLower === "ink" || argLower === "ticket" || argLower === "tickets" || argLower === "gem_shop" || argLower === "exchange"
          ? "gem_shop"
          : argLower === "frames" || argLower === "frame"
            ? "frames"
            : argLower === "glows" || argLower === "glow" || argLower === "dye" || argLower === "dyes" || argLower === "mysticdye"
              ? "glows"
              : argLower === "consumables" || argLower === "vials" || argLower === "scrolls" || argLower === "orbs"
                ? "consumables"
                : argLower === "boosters" || argLower === "booster" || argLower === "pass" || argLower === "charm"
                  ? "boosters"
                  : "gems";
      return { command: "shop", section };
    }
    case "buy":
    case "craft":
      return { command: "buy", query: rest.slice(0, 64) };
    case "upgrade":
    case "up":
    case "polish":
      return { command: "upgrade", code: rest.slice(0, 48) };
    case "frames":
    case "frvault":
    case "framevault":
    case "codex":
      return { command: "frames_vault" };
    case "frame":
    case "fr":
      return { command: "frame", code: firstArg.slice(0, 16), query: afterFirstArg.slice(0, 48) };
    case "useframe":
    case "uf":
      return {
        command: "useframe",
        code: firstArg.slice(0, 16),
        query: afterFirstArg.slice(0, 48),
      };
    case "morph":
    case "mo":
      return { command: "morph", code: firstArg.slice(0, 16), query: afterFirstArg.slice(0, 48) };
    case "aura":
    case "au":
    case "glow":
    case "glows":
      return { command: "aura", code: firstArg.slice(0, 16), query: afterFirstArg.slice(0, 48) };
    case "dye":
    case "mysticdye":
    case "mdye":
      return { command: "dye", code: firstArg.slice(0, 16) };
    case "lb":
    case "top":
    case "leaderboard":
    case "ranks":
      return { command: "leaderboard", category: parseLeaderboardCategoryArg(firstArg) };
    case "market":
    case "mk":
    case "ah":
      return { command: "market", query: rest.slice(0, 48) };
    case "sell":
    case "list":
      return { command: "sell", code: firstArg.slice(0, 16), price: tokens[1] ?? "" };
    case "mbuy":
    case "marketbuy":
      return { command: "mbuy", target: firstArg.slice(0, 32) };
    case "mcancel":
    case "unlist":
      return { command: "mcancel", target: firstArg.slice(0, 32) };
    case "album":
    case "alb":
    case "al":
    case "binder":
      return { command: "album", args: rest.slice(0, 64) };
    case "banner":
    case "banners":
    case "bn":
    case "pity":
      return { command: "banner", select: rest.slice(0, 48) };
    case "quests":
    case "quest":
    case "q":
      return { command: "quests" };
    case "start":
    case "guide":
    case "tutorial":
      return { command: "start" };
    case "r":
    case "rank":
    case "level":
    case "lvl":
    case "xp":
      return { command: "rank", targetUserId: parseDiscordUserIdArg(firstArg) };
    case "levels":
    case "lvls":
    case "xplb":
    case "tiers":
      return { command: "levels" };
    case "visit":
    case "date":
    case "bond":
    case "affinity":
      return { command: "visit", args: rest.slice(0, 64) };
    case "duel":
    case "pvp":
    case "battle":
      return { command: "duel", args: rest.slice(0, 64) };
    case "team":
    case "teams":
    case "loadout":
    case "deck":
      return { command: "team", args: rest.slice(0, 64) };
    case "raid":
    case "boss":
    case "wb":
      return { command: "raid", args: rest.slice(0, 32) };
    case "clan":
    case "guild":
    case "cl":
      return { command: "clan", args: rest.slice(0, 96) };
    case "auction":
    case "auc":
    case "ah":
      return { command: "auction", args: rest.slice(0, 80) };
    case "bid":
      return { command: "bid", args: rest.slice(0, 64) };
    case "bm":
    case "blackmarket":
      return { command: "blackmarket" };
    case "bounty":
    case "bounties":
    case "bty":
      return { command: "bounty", args: rest.slice(0, 96) };
    case "legacy":
    case "leg":
    case "provenance":
    case "cert":
      return { command: "legacy", args: rest.slice(0, 32) };
    case "sign":
    case "autograph":
      return { command: "sign", args: rest.slice(0, 80) };
    case "wanted":
    case "wtd":
      return { command: "wanted" };
    case "crown":
    case "cursedcrown":
    case "koth":
    case "throne":
      return { command: "crown" };
    case "surge":
    case "dropsurge":
    case "hotpotato": {
      const sub = firstArg.toLowerCase();
      return { command: "surge", trigger: sub === "trigger" || sub === "spawn" || sub === "start" };
    }
    case "awaken":
    case "awk":
    case "ascend":
      return { command: "awaken", code: firstArg.slice(0, 16) };
    case "forge":
    case "craft":
      return { command: "forge", code: firstArg.slice(0, 16) };
    case "pass":
    case "seasonpass":
    case "bp":
      return { command: "pass" };
    case "h":
    case "help":
    case "commands":
    case "cmds":
      return { command: "help", query: rest.slice(0, 32) };
    default:
      return null;
  }
}

export function parsePrefixCommandForUser(
  db: KageraDatabase,
  userId: string,
  rawContent: string
): ParsedPrefixCommand | null {
  const customPrefix = getUserCustomPrefix(db, userId);
  const activePrefix = customPrefix ?? PREFIX_COMMAND_TOKEN;
  const direct = parsePrefixCommand(rawContent, activePrefix);
  if (direct) return direct;

  // For default players (no custom prefix set), seamlessly accept both `k` and `k!`
  // so brand-new players typing `kd`, `kcd`, `krm`, `kc`, `kshop`, etc. always work out of the box.
  if (!customPrefix) {
    const lowerActive = activePrefix.toLowerCase();
    const companionPrefix = lowerActive === "k!" ? "k" : lowerActive === "k" ? "k!" : null;
    if (companionPrefix) {
      const companion = parsePrefixCommand(rawContent, companionPrefix);
      if (companion) return companion;
    }
  }

  // Always allow default prefix for `prefix` and `help` so a player can never get stuck
  if (activePrefix.toLowerCase() !== PREFIX_COMMAND_TOKEN.toLowerCase()) {
    const rescue = parsePrefixCommand(rawContent, PREFIX_COMMAND_TOKEN);
    if (rescue?.command === "prefix" || rescue?.command === "help") {
      return rescue;
    }
  }
  return null;
}

export async function handlePrefixMessage(
  db: KageraDatabase,
  userId: string,
  rawContent: string,
  options: {
    now?: number;
    randomFn?: () => number;
    allowRemoteAutoFetch?: boolean;
    channelId?: string | null;
    guildId?: string | null;
    guildName?: string;
    targetDisplayName?: string;
    targetUsername?: string;
    targetAvatarUrl?: string | null;
    isAdmin?: boolean;
    isServerBooster?: boolean;
    isTesterRole?: boolean;
    liveInviteTotals?: ReadonlyMap<string, number> | null;
    resolveDisplayName?: (uid: string) => string;
    resolveUserProfile?: (
      uid: string
    ) => Promise<{ displayName: string; avatarUrl: string | null } | null>;
  } = {}
): Promise<DiscordCommandReply | null> {
  const parsed = parsePrefixCommandForUser(db, userId, rawContent);
  if (!parsed) return null;

  switch (parsed.command) {
    case "drop":
      return handleDropCommand(db, userId, {
        useDropPass: parsed.useDropPass,
        guildId: options.guildId ?? null,
        now: options.now,
        randomFn: options.randomFn,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "collection": {
      const targetId = parsed.targetUserId ?? userId;
      return handleCollectionCommand(db, targetId, {
        sort: parsed.sort,
        filter: parsed.filter,
        now: options.now,
        viewerUserId: userId,
      });
    }
    case "view":
      return handleViewCommand(db, userId, parsed.code, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "burn":
      return handleBurnCommand(db, userId, parsed.code, options.now);
    case "multiburn":
      return handleMultiBurnCommand(db, userId, parsed.args, options.now);
    case "lock":
      return handleLockCommand(db, userId, parsed.code, parsed.locked, options.now);
    case "tag":
      return handleTagCommand(db, userId, parsed.code, parsed.tag, options.now);
    case "inventory": {
      const targetId = parsed.targetUserId ?? userId;
      return handleInventoryCommand(db, targetId, options.now, parsed.tab, {
        viewerUserId: userId,
      });
    }
    case "daily":
      return handleDailyCommand(db, userId, options.now);
    case "vote":
      return handleVoteCommand(db, userId, options.now);
    case "event":
      return handleLimitedEventCommand(db, userId, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "weekly_event": {
      const sub = parsed.sub.trim().toLowerCase();
      if (sub === "limited" || sub === "dec2026") {
        return handleLimitedEventCommand(db, userId, {
          now: options.now,
          allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        });
      }
      return handleWeeklyEventCommand(db, userId, sub, { now: options.now });
    }
    case "value":
      return handleValueCommand(db, userId, parsed.query, {
        prefix: getEffectiveUserPrefix(db, userId),
      });
    case "history":
      return handleTransferHistoryCommand(db, userId);
    case "giveaway":
      return handleGiveawayCommand(db, userId, parsed.args, {
        guildId: options.guildId ?? null,
        channelId: options.channelId ?? null,
        now: options.now,
      });
    case "codex":
      return handleCodexCommand(db, userId, parsed.query, { now: options.now });
    case "title":
      return handleTitleCommand(db, userId, parsed.arg, {
        isServerBooster: options.isServerBooster,
        isTesterRole: options.isTesterRole,
        now: options.now,
      });
    case "tester":
      return handleTesterGiftCommand(db, userId, {
        isTesterRole: options.isTesterRole,
        prefix: getEffectiveUserPrefix(db, userId),
        now: options.now,
      });
    case "bio":
      return handleBioCommand(db, userId, parsed.text, options.now);
    case "theme":
      return handleProfileThemeCommand(db, userId, parsed.arg, { now: options.now });
    case "rain":
      return handleRainCommand(db, userId, parsed.arg, {
        guildId: options.guildId ?? null,
        channelId: options.channelId ?? null,
        isAdmin: options.isAdmin,
        now: options.now,
      });
    case "invites":
      return handleInvitesCommand(db, options.guildId ?? "global", userId, {
        liveTotalsByUserId: options.liveInviteTotals ?? null,
      });
    case "swap":
      return handleSwapCommand(db, userId, parsed.fromCode, parsed.toCode, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        prefix: getEffectiveUserPrefix(db, userId),
      });
    case "mostwished":
      return handleMostWishlistedCommand(db, 15);
    case "wishlist_add":
      return handleWishlistAddCommand(db, userId, parsed.query, options.now);
    case "wishlist_remove":
      return handleWishlistRemoveCommand(db, userId, parsed.query, options.now);
    case "wishlist_list": {
      const targetId = parsed.targetUserId ?? userId;
      return handleWishlistListCommand(db, targetId, options.now, {
        viewerUserId: userId,
      });
    }
    case "cooldown":
      return handleCooldownCommand(db, userId, options.now);
    case "userinfo": {
      const targetId = parsed.targetUserId ?? userId;
      return handleUserInfoCommand(db, targetId, {
        displayName: options.targetDisplayName,
        avatarUrl: options.targetAvatarUrl,
        guildId: options.guildId,
        isSelf: targetId === userId,
        now: options.now,
      });
    }
    case "profile": {
      const targetId = parsed.targetUserId ?? userId;
      return handleProfileCommand(db, targetId, {
        displayName: options.targetDisplayName,
        avatarUrl: options.targetAvatarUrl,
        guildId: options.guildId,
        isSelf: targetId === userId,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        now: options.now,
      });
    }
    case "charinfo":
      return handleCharInfoCommand(db, userId, parsed.code, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "workerinfo":
      return handleWorkerInfoCommand(db, userId, parsed.code, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "lookup":
      return handleLookupCommand(db, userId, parsed.query, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "prefix":
      return handlePrefixCommand(db, userId, {
        set: parsed.arg,
        now: options.now,
      });
    case "privacy":
      return handlePrivacyCommand(db, userId, parsed.arg, options.now);
    case "reminders":
      return handleRemindersCommand(db, userId, parsed.target, {
        now: options.now,
        channelId: options.channelId,
      });
    case "work":
      return handleWorkCommand(db, userId, options.now);
    case "minigame":
      return handleMinigameCommand(db, userId, {
        now: options.now,
        randomFn: options.randomFn,
      });
    case "jobboard":
      return handleJobBoardCommand(db, userId, parsed.args, {
        now: options.now,
        ownerDisplayName: options.targetDisplayName ?? options.targetUsername,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "give":
      return handleGiveCommand(db, userId, parsed.targetUserId, parsed.itemArg, options.now);
    case "trade":
      return handleTradeCommand(db, userId, parsed.args, null, options.now, options.channelId);
    case "shop":
      return attachShopRelicsShowcaseGif(
        handleShopCommand(db, userId, parsed.section, options.now),
        parsed.section
      );
    case "buy": {
      const parsedBuy = parseBuyQueryWithQuantity(parsed.query);
      if (getFrameRelicById(parsedBuy.itemQuery)) {
        return handleInvokeFrameRelicCommand(
          db,
          userId,
          parsedBuy.itemQuery,
          options.now,
          parsedBuy.quantity
        );
      }
      return handleBuyCommand(db, userId, parsed.query, options.now);
    }
    case "upgrade":
      return handleUpgradeCommand(db, userId, parsed.code, options.now);
    case "frame":
      return handleFrameCommand(db, userId, parsed.code, parsed.query, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        prefix: getEffectiveUserPrefix(db, userId),
      });
    case "useframe":
      return handleUseFrameCommand(db, userId, parsed.code, parsed.query, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        prefix: getEffectiveUserPrefix(db, userId),
      });
    case "morph":
      return handleMorphCommand(db, userId, parsed.code, parsed.query, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        prefix: getEffectiveUserPrefix(db, userId),
      });
    case "aura":
      return handleAuraCommand(db, userId, parsed.code, parsed.query, options.now, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "dye":
      return handleMysticDyeRollCommand(db, userId, parsed.code, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "leaderboard":
      return handleLeaderboardCommand(db, userId, parsed.category, options.now);
    case "market":
      return handleMarketCommand(db, userId, parsed.query);
    case "sell":
      return handleSellCommand(db, userId, parsed.code, parsed.price, options.now);
    case "mbuy":
      return handleMarketBuyCommand(db, userId, parsed.target, options.now);
    case "mcancel":
      return handleMarketCancelCommand(db, userId, parsed.target, options.now);
    case "album": {
      const toks = parsed.args.trim().split(/\s+/).filter(Boolean);
      const sub = (toks[0] ?? "").toLowerCase();
      if (!sub) {
        return handleAlbumCommand(db, userId, {
          action: "view",
          ownerDisplayName: options.targetDisplayName,
          allowRemoteAutoFetch: options.allowRemoteAutoFetch,
          now: options.now,
        });
      }
      if (sub === "auto" || sub === "autofill" || sub === "fill") {
        return handleAlbumCommand(db, userId, {
          action: "auto",
          ownerDisplayName: options.targetDisplayName,
          allowRemoteAutoFetch: options.allowRemoteAutoFetch,
          now: options.now,
        });
      }
      if (sub === "clear" || sub === "reset") {
        return handleAlbumCommand(db, userId, {
          action: "clear",
          ownerDisplayName: options.targetDisplayName,
          allowRemoteAutoFetch: options.allowRemoteAutoFetch,
          now: options.now,
        });
      }
      if (sub === "set" || sub === "add" || sub === "put") {
        const slot = Number.parseInt(toks[1] ?? "", 10);
        const code = toks[2] ?? "";
        return handleAlbumCommand(db, userId, {
          action: "set",
          slot: Number.isFinite(slot) ? slot : 1,
          code,
          ownerDisplayName: options.targetDisplayName,
          allowRemoteAutoFetch: options.allowRemoteAutoFetch,
          now: options.now,
        });
      }
      if (sub === "remove" || sub === "rm" || sub === "del" || sub === "delete") {
        const slot = Number.parseInt(toks[1] ?? "", 10);
        return handleAlbumCommand(db, userId, {
          action: "remove",
          slot: Number.isFinite(slot) ? slot : 1,
          ownerDisplayName: options.targetDisplayName,
          allowRemoteAutoFetch: options.allowRemoteAutoFetch,
          now: options.now,
        });
      }
      // Shorthand: `kalbum 1 abc` -> set slot 1 to card abc
      if (/^[1-9]$/.test(sub) && toks[1]) {
        return handleAlbumCommand(db, userId, {
          action: "set",
          slot: Number.parseInt(sub, 10),
          code: toks[1],
          ownerDisplayName: options.targetDisplayName,
          allowRemoteAutoFetch: options.allowRemoteAutoFetch,
          now: options.now,
        });
      }
      // View another user's album: `kalbum @user`
      const mentionTarget = parseDiscordUserIdArg(toks[0]);
      return handleAlbumCommand(db, userId, {
        action: "view",
        targetUserId: mentionTarget ?? undefined,
        ownerDisplayName: options.targetDisplayName,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        now: options.now,
      });
    }
    case "banner": {
      const cleaned = parsed.select.trim().replace(/^(?:set|select|switch|use)\s+/i, "").trim();
      return handleBannerCommand(db, userId, cleaned || null, options.now);
    }
    case "quests":
      return handleQuestsCommand(db, userId, options.now);
    case "start":
      return handleStartCommand(db, userId, {
        now: options.now,
        prefix: getEffectiveUserPrefix(db, userId),
      });
    case "frames_vault":
      return handleFramesVaultCommand(db, userId, options.now);
    case "rank": {
      const targetId = parsed.targetUserId ?? userId;
      return handleRankCommand(db, {
        guildId: options.guildId ?? "global",
        guildName: options.guildName ?? "Kagera",
        userId: targetId,
        viewerUserId: userId,
        displayName: options.targetDisplayName ?? `Collector ${targetId.slice(-4)}`,
        username: options.targetUsername ?? options.targetDisplayName ?? targetId,
        avatarUrl: options.targetAvatarUrl ?? null,
        allowRemoteAvatar: options.allowRemoteAutoFetch,
      });
    }
    case "levels":
      return handleLevelsCommand(db, {
        guildId: options.guildId ?? "global",
        guildName: options.guildName ?? "Kagera",
        viewerUserId: userId,
      });
    case "visit":
      return handleVisitCommand(db, userId, parsed.args, {
        now: options.now,
        randomFn: options.randomFn,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "duel":
      return handleDuelCommand(db, userId, parsed.args, {
        now: options.now,
        channelId: options.channelId,
        challengerName: options.targetDisplayName ?? options.targetUsername,
        randomFn: options.randomFn,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "team":
      return handleTeamCommand(db, userId, parsed.args, { now: options.now });
    case "raid":
      return handleRaidCommand(db, options.guildId ?? "global", userId, parsed.args, {
        now: options.now,
        randomFn: options.randomFn,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "clan": {
      const toks = parsed.args.trim().split(/\s+/).filter(Boolean);
      return handleClanCommand(db, userId, toks, {
        now: options.now,
        memberNames: options.targetDisplayName
          ? { [userId]: options.targetDisplayName }
          : undefined,
      });
    }
    case "auction": {
      const toks = parsed.args.trim().split(/\s+/).filter(Boolean);
      return handleAuctionCommand(db, userId, toks, { now: options.now });
    }
    case "bid": {
      const toks = parsed.args.trim().split(/\s+/).filter(Boolean);
      return handleBidCommand(db, userId, toks, { now: options.now });
    }
    case "blackmarket":
      return handleBlackMarketCommand(db, userId, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        randomFn: options.randomFn,
      });
    case "bounty":
      return handleBountyCommand(db, userId, parsed.args, { now: options.now });
    case "legacy":
      return handleLegacyCommand(db, userId, parsed.args, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        resolveDisplayName: options.resolveDisplayName,
      });
    case "sign":
      return handleSignCommand(db, userId, parsed.args, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        resolveDisplayName: options.resolveDisplayName,
      });
    case "wanted":
      return handleWantedCommand(db, userId, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        resolveDisplayName: options.resolveDisplayName,
      });
    case "crown":
      return handleCrownCommand(db, userId, {
        guildId: options.guildId ?? null,
        guildName: options.guildName,
        channelId: options.channelId ?? null,
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
        resolveUserProfile: options.resolveUserProfile,
      });
    case "surge":
      return handleSurgeCommand(db, {
        guildId: options.guildId ?? null,
        channelId: options.channelId ?? null,
        triggerRequested: parsed.trigger,
        isStaff: options.isAdmin,
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "awaken":
      return handleAwakenCommand(db, userId, parsed.code, {
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "forge":
      return handleForgeCommand(db, userId, parsed.code, {
        now: options.now,
        allowRemoteAutoFetch: options.allowRemoteAutoFetch,
      });
    case "pass":
      return handleSeasonPassCommand(db, userId, { now: options.now });
    case "help":
      return handleHelpCommand(db, userId, parsed.query);
  }
}

export { GRAB_COOLDOWN_MS };



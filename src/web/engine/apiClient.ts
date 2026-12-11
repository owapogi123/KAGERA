import type { AuraId, MorphId } from "../data/cosmetics";
import type { ArtCropConfig } from "./cardLayout";
import type {
  AggregatedBurnPayout,
  DailyStipendPayout,
  GemStorePackDef,
  ItemSlug,
  MonthlyPrizeTierDef,
  ReminderKind,
  WorkPayout,
} from "./economy";
import type { DateBoardState, DateDirection } from "./dateEngine";
import type { DyeInstance, DyeTier } from "./dyeUtils";
import type {
  ActiveDropSlot,
  ActiveMinigameState,
  AlbumSummary,
  GachaState,
  OwnedCard,
  StarTier,
} from "./gacha";
import type { ArtFinishId } from "./painterlyPost";

async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

export function fetchStateApi(): Promise<{ state: GachaState }> {
  return apiRequest<{ state: GachaState }>("/api/state", { method: "GET" });
}

export function claimDailyApi(): Promise<{
  state: GachaState;
  granted: Partial<Record<ItemSlug, number>>;
  streakPayout: DailyStipendPayout;
  unlockedMonthlyTiers: MonthlyPrizeTierDef[];
}> {
  return apiRequest("/api/daily", { method: "POST", body: JSON.stringify({}) });
}

export function claimVoteApi(): Promise<{
  state: GachaState;
  granted: Partial<Record<ItemSlug, number>>;
  votesCount: number;
}> {
  return apiRequest("/api/vote", { method: "POST", body: JSON.stringify({}) });
}

export function claimLimitedCardApi(eventId?: string): Promise<{
  state: GachaState;
  card: OwnedCard;
}> {
  return apiRequest("/api/event/claim", {
    method: "POST",
    body: JSON.stringify(eventId ? { eventId } : {}),
  });
}

export interface DropWishlistMatchApi {
  characterId: string;
  userIds: string[];
}

export function tripleDropApi(useDropPass: boolean): Promise<{
  state: GachaState;
  drop: ActiveDropSlot[];
  usedDropPass: boolean;
  usedExtraDrop: boolean;
  wishlistMatches?: DropWishlistMatchApi[];
}> {
  return apiRequest("/api/drop/triple", {
    method: "POST",
    body: JSON.stringify({ useDropPass }),
  });
}

export function singlePullApi(): Promise<{
  state: GachaState;
  pulledCard: OwnedCard;
}> {
  return apiRequest("/api/drop/single", { method: "POST", body: JSON.stringify({}) });
}

export function claimDropSlotApi(slotIndex: number): Promise<{
  state: GachaState;
  claimedCard: OwnedCard;
  usedExtraGrab: boolean;
}> {
  return apiRequest("/api/drop/claim", {
    method: "POST",
    body: JSON.stringify({ slotIndex }),
  });
}

export function activateWishlistCharmApi(): Promise<{
  state: GachaState;
  activeUntil: number;
}> {
  return apiRequest("/api/boosters/wishlist-charm", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function burnCardsApi(cardCodes: string[]): Promise<{
  state: GachaState;
  burnedCodes: string[];
  payout: AggregatedBurnPayout;
}> {
  return apiRequest("/api/cards/burn", {
    method: "POST",
    body: JSON.stringify({ cardCodes }),
  });
}

export function upgradeCardStarApi(cardCode: string): Promise<{
  state: GachaState;
  card: OwnedCard;
}> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/upgrade`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function buyShopItemApi(
  shopItemId: string,
  quantity: number = 1
): Promise<{
  state: GachaState;
  createdInstanceId: string | null;
  quantity: number;
}> {
  return apiRequest("/api/shop/buy", {
    method: "POST",
    body: JSON.stringify({ shopItemId, quantity }),
  });
}

export function checkoutGemPackApi(packId: string): Promise<{
  state: GachaState;
  pack: GemStorePackDef;
  orderId: string;
}> {
  return apiRequest("/api/shop/gems/checkout", {
    method: "POST",
    body: JSON.stringify({ packId }),
  });
}

export type ClientWorkshopAction =
  | { action: "equip_frame"; instanceId: string }
  | { action: "remove_frame" }
  | { action: "apply_morph"; morphId: MorphId }
  | { action: "equip_aura_instance"; instanceId: string }
  | { action: "inscribe_aura"; auraId: Exclude<AuraId, "none"> }
  | { action: "remove_aura" }
  | { action: "set_art_finish"; artFinish: ArtFinishId };

export function applyWorkshopCosmeticApi(
  cardCode: string,
  payload: ClientWorkshopAction
): Promise<{ state: GachaState; card: OwnedCard }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/cosmetics`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCardPortraitApi(
  cardCode: string,
  customPortraitUrl: string | undefined
): Promise<{ state: GachaState }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/portrait`, {
    method: "POST",
    body: JSON.stringify({ customPortraitUrl: customPortraitUrl ?? null }),
  });
}

export function toggleWishlistApi(characterId: string): Promise<{ state: GachaState }> {
  return apiRequest("/api/wishlist/toggle", {
    method: "POST",
    body: JSON.stringify({ characterId }),
  });
}

export function updateRosterArtApi(
  characterId: string,
  artUrl: string | undefined
): Promise<{ state: GachaState }> {
  return apiRequest("/api/roster/art", {
    method: "POST",
    body: JSON.stringify({ characterId, artUrl: artUrl ?? null }),
  });
}

export function batchUpdateRosterArtApi(
  updates: Record<string, string>
): Promise<{ state: GachaState }> {
  return apiRequest("/api/roster/art/batch", {
    method: "POST",
    body: JSON.stringify({ updates }),
  });
}

export function updateRosterCropApi(
  characterId: string,
  patch: Partial<ArtCropConfig> | undefined
): Promise<{ state: GachaState }> {
  return apiRequest("/api/roster/crop", {
    method: "POST",
    body: JSON.stringify({ characterId, patch: patch ?? null }),
  });
}

export function runWorkApi(): Promise<{
  state: GachaState;
  payout: WorkPayout;
  ownedCardCount: number;
  fiveStarCount: number;
}> {
  return apiRequest("/api/work", { method: "POST", body: JSON.stringify({}) });
}

export function startMinigameApi(): Promise<{
  state: GachaState;
  challenge: ActiveMinigameState;
  resumed: boolean;
}> {
  return apiRequest("/api/minigame/start", { method: "POST", body: JSON.stringify({}) });
}

export interface MinigameAnswerApiResponse {
  state: GachaState;
  correct: boolean;
  selectedOption: string;
  correctOption: string;
  prompt: string;
  granted: Partial<Record<ItemSlug, number>>;
}

export function answerMinigameApi(choiceIndex: number): Promise<MinigameAnswerApiResponse> {
  return apiRequest("/api/minigame/answer", {
    method: "POST",
    body: JSON.stringify({ choiceIndex }),
  });
}

export function toggleReminderApi(
  kind: ReminderKind,
  enabled?: boolean
): Promise<{ state: GachaState; kind: ReminderKind; enabled: boolean }> {
  return apiRequest("/api/reminders/toggle", {
    method: "POST",
    body: JSON.stringify({ kind, enabled }),
  });
}

export function setAllRemindersApi(
  enabled: boolean
): Promise<{ state: GachaState; enabled: boolean }> {
  return apiRequest("/api/reminders/all", {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}

export function setCardLockApi(
  cardCode: string,
  locked: boolean
): Promise<{ state: GachaState; card: OwnedCard; locked: boolean }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/lock`, {
    method: "POST",
    body: JSON.stringify({ locked }),
  });
}

export function setCardTagApi(
  cardCode: string,
  tag: string | null
): Promise<{ state: GachaState; card: OwnedCard; tag: string | null }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/tag`, {
    method: "POST",
    body: JSON.stringify({ tag }),
  });
}

export interface JobBoardSlotApiEntry {
  slotIndex: number;
  card: OwnedCard | null;
  effort: number;
  toughness: number;
  quickness: number;
  style: number;
  grade: string | null;
}

export interface JobBoardSummaryApi {
  slots: JobBoardSlotApiEntry[];
  assignedCount: number;
  totalEffort: number;
  projectedPayout: WorkPayout;
}

export function fetchJobBoardApi(): Promise<{ jobBoard: JobBoardSummaryApi }> {
  return apiRequest("/api/jobboard", { method: "GET" });
}

export function assignJobBoardSlotApi(
  slotIndex: number,
  cardCode: string
): Promise<{ state: GachaState; jobBoard: JobBoardSummaryApi }> {
  return apiRequest("/api/jobboard/assign", {
    method: "POST",
    body: JSON.stringify({ slotIndex, cardCode }),
  });
}

export function clearJobBoardSlotApi(
  slotIndex: number
): Promise<{ state: GachaState; jobBoard: JobBoardSummaryApi }> {
  return apiRequest("/api/jobboard/clear", {
    method: "POST",
    body: JSON.stringify({ slotIndex }),
  });
}

export function autoFillJobBoardApi(): Promise<{
  state: GachaState;
  jobBoard: JobBoardSummaryApi;
}> {
  return apiRequest("/api/jobboard/auto", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface MarketListingApiEntry {
  id: string;
  cardCode: string;
  sellerId: string;
  priceGold: number;
  status: "active" | "sold" | "cancelled";
  buyerId: string | null;
  createdAt: number;
  resolvedAt: number | null;
  card: OwnedCard;
  effort: number;
}

export function fetchMarketListingsApi(): Promise<{
  listings: MarketListingApiEntry[];
  currentUserId: string;
}> {
  return apiRequest("/api/market", { method: "GET" });
}

export function listCardOnMarketApi(
  cardCode: string,
  priceGold: number
): Promise<{
  state: GachaState;
  listing: MarketListingApiEntry;
  listings: MarketListingApiEntry[];
}> {
  return apiRequest("/api/market/list", {
    method: "POST",
    body: JSON.stringify({ cardCode, priceGold }),
  });
}

export function buyMarketListingApi(listingId: string): Promise<{
  state: GachaState;
  listing: MarketListingApiEntry;
  listings: MarketListingApiEntry[];
}> {
  return apiRequest("/api/market/buy", {
    method: "POST",
    body: JSON.stringify({ listingId }),
  });
}

export function cancelMarketListingApi(listingId: string): Promise<{
  state: GachaState;
  cancelledId: string;
  cardCode: string;
  listings: MarketListingApiEntry[];
}> {
  return apiRequest("/api/market/cancel", {
    method: "POST",
    body: JSON.stringify({ listingId }),
  });
}

export type LeaderboardCategoryApi = "effort" | "mints" | "gold" | "streak" | "cards";

export interface LeaderboardEntryApi {
  rank: number;
  userId: string;
  primaryValue: number;
  secondaryValue: number;
  summaryText: string;
}

export function fetchLeaderboardApi(category: LeaderboardCategoryApi): Promise<{
  category: LeaderboardCategoryApi;
  entries: LeaderboardEntryApi[];
  currentUserId: string;
}> {
  return apiRequest(`/api/leaderboards?category=${encodeURIComponent(category)}`, {
    method: "GET",
  });
}

// ---------------------------------------------------------------------------
// Karuta Features API (Multi-Tag, Aliases, Dyes, Albums, Black Market, Dating, Clans, Server Drop)
// ---------------------------------------------------------------------------

export function multiTagCardsApi(
  cardCodes: string[],
  tag: string | null
): Promise<{ state: GachaState; updatedCodes: string[]; tag: string | null }> {
  return apiRequest("/api/cards/multi-tag", {
    method: "POST",
    body: JSON.stringify({ cardCodes, tag }),
  });
}

export function setCardAliasApi(
  cardCode: string,
  alias: string | null
): Promise<{ state: GachaState; card: OwnedCard; inkSpent: number }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/alias`, {
    method: "POST",
    body: JSON.stringify({ alias }),
  });
}

export function bondCardApi(cardCode: string): Promise<{ state: GachaState; card: OwnedCard }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/bond`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function rollDyeBottleApi(
  tier: DyeTier
): Promise<{ state: GachaState; dye: DyeInstance }> {
  return apiRequest("/api/dyes/roll", {
    method: "POST",
    body: JSON.stringify({ tier }),
  });
}

export function equipDyeOnCardApi(
  cardCode: string,
  dyeId: string
): Promise<{ state: GachaState; card: OwnedCard; dye: DyeInstance }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/dye/equip`, {
    method: "POST",
    body: JSON.stringify({ dyeId }),
  });
}

export function removeDyeFromCardApi(
  cardCode: string
): Promise<{ state: GachaState; card: OwnedCard }> {
  return apiRequest(`/api/cards/${encodeURIComponent(cardCode)}/dye/remove`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function createAlbumApi(
  name: string,
  theme: string = "obsidian"
): Promise<{ state: GachaState; album: AlbumSummary }> {
  return apiRequest("/api/albums", {
    method: "POST",
    body: JSON.stringify({ name, theme }),
  });
}

export function setAlbumSlotApi(
  albumId: string,
  slotIndex: number,
  cardCode: string
): Promise<{ state: GachaState; album: AlbumSummary }> {
  return apiRequest(`/api/albums/${encodeURIComponent(albumId)}/slot`, {
    method: "POST",
    body: JSON.stringify({ slotIndex, cardCode }),
  });
}

export function clearAlbumSlotApi(
  albumId: string,
  slotIndex: number
): Promise<{ state: GachaState; album: AlbumSummary }> {
  return apiRequest(`/api/albums/${encodeURIComponent(albumId)}/slot/clear`, {
    method: "POST",
    body: JSON.stringify({ slotIndex }),
  });
}

export function deleteAlbumApi(
  albumId: string
): Promise<{ state: GachaState; deletedName: string }> {
  return apiRequest(`/api/albums/${encodeURIComponent(albumId)}`, {
    method: "DELETE",
  });
}

export type BlackMarketCurrencyApi = "gold" | "tickets";

export interface BlackMarketAuctionApi {
  id: string;
  cardCode: string;
  characterId: string;
  printNumber: number;
  stars: StarTier;
  isNaturalMint: boolean;
  source: "burned" | "player";
  sellerId: string | null;
  currency: BlackMarketCurrencyApi;
  startingBid: number;
  currentBid: number;
  highestBidderId: string | null;
  bidCount: number;
  endsAt: number;
  status: "active" | "settled" | "expired";
  createdAt: number;
}

export interface BlackMarketOverviewApi {
  activeAuctions: BlackMarketAuctionApi[];
  recentSettled: BlackMarketAuctionApi[];
  burnedArchiveCount: number;
  serverNow: number;
  currentUserId?: string;
}

export function fetchBlackMarketApi(): Promise<BlackMarketOverviewApi> {
  return apiRequest("/api/blackmarket", { method: "GET" });
}

export function listBlackMarketAuctionApi(
  cardCode: string,
  startingBid: number,
  currency: BlackMarketCurrencyApi = "gold",
  durationMinutes: number = 60
): Promise<{
  state: GachaState;
  auction: BlackMarketAuctionApi;
  overview: BlackMarketOverviewApi;
}> {
  return apiRequest("/api/blackmarket/list", {
    method: "POST",
    body: JSON.stringify({ cardCode, startingBid, currency, durationMinutes }),
  });
}

export function spawnBurnedAuctionApi(
  durationMinutes: number = 60
): Promise<{ auction: BlackMarketAuctionApi; overview: BlackMarketOverviewApi }> {
  return apiRequest("/api/blackmarket/spawn-burned", {
    method: "POST",
    body: JSON.stringify({ durationMinutes }),
  });
}

export function bidBlackMarketApi(
  auctionId: string,
  amount: number
): Promise<{
  state: GachaState;
  auction: BlackMarketAuctionApi;
  outbidUserId: string | null;
  overview: BlackMarketOverviewApi;
}> {
  return apiRequest("/api/blackmarket/bid", {
    method: "POST",
    body: JSON.stringify({ auctionId, amount }),
  });
}

export function startDateVisitApi(
  cardCode: string
): Promise<{ state: GachaState; board: DateBoardState; resumed: boolean }> {
  return apiRequest("/api/date/start", {
    method: "POST",
    body: JSON.stringify({ cardCode }),
  });
}

export function moveDateVisitApi(direction: DateDirection): Promise<{
  state: GachaState;
  board: DateBoardState;
  finished: boolean;
  message: string;
  totalCardAffection: number;
}> {
  return apiRequest("/api/date/move", {
    method: "POST",
    body: JSON.stringify({ direction }),
  });
}

export function finishDateVisitApi(): Promise<{
  state: GachaState;
  cardCode: string;
  affectionEarned: number;
  totalCardAffection: number;
}> {
  return apiRequest("/api/date/finish", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface ClanMemberEntryApi {
  userId: string;
  role: "leader" | "officer" | "member";
  donatedGold: number;
  joinedAt: number;
}

export interface ClanDetailApi {
  id: string;
  name: string;
  tag: string;
  leaderId: string;
  treasuryGold: number;
  level: number;
  workBoostLevel: number;
  dropBoostLevel: number;
  memberCount: number;
  totalEffort: number;
  createdAt: number;
  members: ClanMemberEntryApi[];
}

export interface ClanLeaderboardEntryApi {
  rank: number;
  clanId: string;
  name: string;
  tag: string;
  level: number;
  treasuryGold: number;
  memberCount: number;
  totalEffort: number;
  workBoostLevel: number;
  dropBoostLevel: number;
}

export function fetchClanLeaderboardApi(): Promise<{
  entries: ClanLeaderboardEntryApi[];
  currentUserId: string;
}> {
  return apiRequest("/api/clans/leaderboard", { method: "GET" });
}

export function fetchClanDetailApi(clanId: string): Promise<{ clan: ClanDetailApi }> {
  return apiRequest(`/api/clans/${encodeURIComponent(clanId)}`, { method: "GET" });
}

export function createClanApi(
  name: string,
  tag: string
): Promise<{
  state: GachaState;
  clan: ClanDetailApi;
  leaderboard: ClanLeaderboardEntryApi[];
}> {
  return apiRequest("/api/clans/create", {
    method: "POST",
    body: JSON.stringify({ name, tag }),
  });
}

export function joinClanApi(query: string): Promise<{
  state: GachaState;
  clan: ClanDetailApi;
  leaderboard: ClanLeaderboardEntryApi[];
}> {
  return apiRequest("/api/clans/join", {
    method: "POST",
    body: JSON.stringify({ query }),
  });
}

export function leaveClanApi(): Promise<{
  state: GachaState;
  clanName: string;
  disbanded: boolean;
  leaderboard: ClanLeaderboardEntryApi[];
}> {
  return apiRequest("/api/clans/leave", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function donateToClanApi(amount: number): Promise<{
  state: GachaState;
  clan: ClanDetailApi;
  donated: number;
  leaderboard: ClanLeaderboardEntryApi[];
}> {
  return apiRequest("/api/clans/donate", {
    method: "POST",
    body: JSON.stringify({ amount }),
  });
}

export function upgradeClanPerkApi(perk: "work" | "drop"): Promise<{
  state: GachaState;
  clan: ClanDetailApi;
  perk: "work" | "drop";
  newLevel: number;
  costGold: number;
  leaderboard: ClanLeaderboardEntryApi[];
}> {
  return apiRequest("/api/clans/upgrade", {
    method: "POST",
    body: JSON.stringify({ perk }),
  });
}

export interface ServerDropAttemptApiResult {
  status: "contested" | "claimed" | "already_claimed";
  channelId: string;
  slotIndex: number;
  cardCode: string;
  characterId: string;
  printNumber: number;
  stars: StarTier;
  attemptCount: number;
  isNewContest: boolean;
  resolvesAt: number | null;
  claimedBy: string | null;
  claimedCard?: OwnedCard;
  slots: ActiveDropSlot[];
}

export function fetchServerDropApi(): Promise<{
  channelId: string;
  slots: ActiveDropSlot[];
}> {
  return apiRequest("/api/server-drop", { method: "GET" });
}

export function triggerServerDropApi(): Promise<{
  channelId: string;
  drop: ActiveDropSlot[];
  wishlistMatches: DropWishlistMatchApi[];
}> {
  return apiRequest("/api/server-drop/trigger", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function claimServerDropApi(
  slotIndex: number,
  cardCode: string
): Promise<ServerDropAttemptApiResult> {
  return apiRequest("/api/server-drop/claim", {
    method: "POST",
    body: JSON.stringify({ slotIndex, cardCode }),
  });
}




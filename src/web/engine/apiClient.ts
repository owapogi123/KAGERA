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
import type { ActiveDropSlot, ActiveMinigameState, GachaState, OwnedCard } from "./gacha";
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

export function tripleDropApi(useDropPass: boolean): Promise<{
  state: GachaState;
  drop: ActiveDropSlot[];
  usedDropPass: boolean;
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

export function buyShopItemApi(shopItemId: string): Promise<{
  state: GachaState;
  createdInstanceId: string | null;
}> {
  return apiRequest("/api/shop/buy", {
    method: "POST",
    body: JSON.stringify({ shopItemId }),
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



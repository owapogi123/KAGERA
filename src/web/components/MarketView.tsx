import {
  CheckCircle2,
  Clock,
  Coins,
  Flame,
  Gavel,
  PlusCircle,
  Search,
  ShoppingBag,
  Store,
  Ticket,
  XCircle,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getCharacterById } from "../data/characters";
import {
  type BlackMarketAuctionApi,
  type BlackMarketCurrencyApi,
  type BlackMarketOverviewApi,
  type MarketListingApiEntry,
  bidBlackMarketApi,
  buyMarketListingApi,
  cancelMarketListingApi,
  fetchBlackMarketApi,
  fetchMarketListingsApi,
  listBlackMarketAuctionApi,
  listCardOnMarketApi,
  spawnBurnedAuctionApi,
} from "../engine/apiClient";
import { formatCountdown } from "../engine/economy";
import { type GachaState, getStarLabel } from "../engine/gacha";

interface MarketViewProps {
  state: GachaState;
  onSyncState: (next: GachaState) => void;
  onGoToDrop: () => void;
}

type MarketSort = "newest" | "price_asc" | "price_desc" | "effort_desc";
type MarketMode = "marketplace" | "blackmarket";

function formatSellerLabel(sellerId: string | null, currentUserId: string | null): string {
  if (!sellerId) return "Burned Vault Archive";
  if (currentUserId && sellerId === currentUserId) return "Your Listing";
  if (/^\d{15,22}$/.test(sellerId)) return `Discord Collector #${sellerId.slice(-4)}`;
  return sellerId;
}

export function MarketView({ state, onSyncState, onGoToDrop }: MarketViewProps) {
  const [mode, setMode] = useState<MarketMode>("marketplace");
  const [listings, setListings] = useState<MarketListingApiEntry[]>([]);
  const [blackMarket, setBlackMarket] = useState<BlackMarketOverviewApi | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<MarketSort>("newest");
  const [mineOnly, setMineOnly] = useState(false);

  const [selectedCardCode, setSelectedCardCode] = useState("");
  const [askPrice, setAskPrice] = useState("250");

  // Black Market listing & bidding form state
  const [bmCardCode, setBmCardCode] = useState("");
  const [bmStartBid, setBmStartBid] = useState("100");
  const [bmCurrency, setBmCurrency] = useState<BlackMarketCurrencyApi>("gold");
  const [bmDuration, setBmDuration] = useState("60");
  const [bidDrafts, setBidDrafts] = useState<Record<string, string>>({});
  const [tickNow, setTickNow] = useState(() => Date.now());

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadListings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, bmRes] = await Promise.all([fetchMarketListingsApi(), fetchBlackMarketApi()]);
      setListings(mRes.listings);
      setCurrentUserId(mRes.currentUserId);
      setBlackMarket(bmRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Marketplace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadListings();
  }, [loadListings]);

  const listableCards = useMemo(() => {
    return state.cards.filter((c) => !c.isLocked && !c.isListedOnMarket);
  }, [state.cards]);

  useEffect(() => {
    if (selectedCardCode && listableCards.some((c) => c.code === selectedCardCode)) {
      return;
    }
    setSelectedCardCode(listableCards[0]?.code ?? "");
  }, [listableCards, selectedCardCode]);

  useEffect(() => {
    if (bmCardCode && listableCards.some((c) => c.code === bmCardCode)) {
      return;
    }
    setBmCardCode(listableCards[0]?.code ?? "");
  }, [listableCards, bmCardCode]);

  const filteredListings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const subset = listings.filter((entry) => {
      if (mineOnly && entry.sellerId !== currentUserId) return false;
      if (!q) return true;
      const ch = getCharacterById(entry.card.characterId);
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.series.toLowerCase().includes(q) ||
        entry.cardCode.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q)
      );
    });

    return [...subset].sort((a, b) => {
      if (sortBy === "price_asc") return a.priceGold - b.priceGold;
      if (sortBy === "price_desc") return b.priceGold - a.priceGold;
      if (sortBy === "effort_desc") return b.effort - a.effort;
      return b.createdAt - a.createdAt;
    });
  }, [listings, mineOnly, currentUserId, search, sortBy]);

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCardCode) return;
    const price = Number(askPrice);
    if (!Number.isInteger(price) || price < 10) {
      setError("Enter a whole-number Gold price of at least 10 Gold.");
      return;
    }
    setBusyId("list");
    setError(null);
    setNotice(null);
    try {
      const res = await listCardOnMarketApi(selectedCardCode, price);
      onSyncState(res.state);
      setListings(res.listings);
      const ch = getCharacterById(res.listing.card.characterId);
      setNotice(
        `Listed ${ch.name} [${res.listing.cardCode}] on the Marketplace for ${res.listing.priceGold.toLocaleString()} Gold!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not list card.");
    } finally {
      setBusyId(null);
    }
  };

  const handleBuy = async (listing: MarketListingApiEntry) => {
    setBusyId(`buy:${listing.id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await buyMarketListingApi(listing.id);
      onSyncState(res.state);
      setListings(res.listings);
      const ch = getCharacterById(res.listing.card.characterId);
      setNotice(
        `Purchased ${ch.name} [${res.listing.cardCode}] for ${res.listing.priceGold.toLocaleString()} Gold!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not buy listing.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (listing: MarketListingApiEntry) => {
    setBusyId(`cancel:${listing.id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await cancelMarketListingApi(listing.id);
      onSyncState(res.state);
      setListings(res.listings);
      setNotice(`Cancelled Marketplace listing for [${res.cardCode}].`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel listing.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateBlackMarketAuction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bmCardCode) return;
    const startBid = Number(bmStartBid);
    const duration = Number(bmDuration);
    if (!Number.isInteger(startBid) || startBid < 1) {
      setError("Enter a whole-number starting bid of at least 1.");
      return;
    }
    setBusyId("bm_list");
    setError(null);
    setNotice(null);
    try {
      const res = await listBlackMarketAuctionApi(bmCardCode, startBid, bmCurrency, duration);
      onSyncState(res.state);
      setBlackMarket(res.overview);
      const ch = getCharacterById(res.auction.characterId);
      setNotice(
        `Opened Black Market auction ${res.auction.id} for ${ch.name} [${res.auction.cardCode}] (${res.auction.startingBid} ${res.auction.currency}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not list card on Black Market.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSpawnBurnedAuction = async () => {
    setBusyId("bm_spawn");
    setError(null);
    setNotice(null);
    try {
      const res = await spawnBurnedAuctionApi(60);
      setBlackMarket(res.overview);
      const ch = getCharacterById(res.auction.characterId);
      setNotice(
        `Recovered burned ${ch.name} #${res.auction.printNumber} (${res.auction.stars}★) into live Black Market auction ${res.auction.id}!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not recover burned card.");
    } finally {
      setBusyId(null);
    }
  };

  const handlePlaceBid = async (auction: BlackMarketAuctionApi) => {
    const minBid =
      auction.currentBid > 0
        ? auction.currentBid + (auction.currency === "tickets" ? 1 : 10)
        : auction.startingBid;
    const raw = bidDrafts[auction.id];
    const amount = raw !== undefined && raw.trim() !== "" ? Number(raw) : minBid;
    if (!Number.isInteger(amount) || amount < minBid) {
      setError(`Bid must be a whole number of at least ${minBid} ${auction.currency}.`);
      return;
    }
    setBusyId(`bid:${auction.id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await bidBlackMarketApi(auction.id, amount);
      onSyncState(res.state);
      setBlackMarket(res.overview);
      setNotice(
        `Placed leading bid of ${amount.toLocaleString()} ${auction.currency} on auction ${auction.id} (funds escrowed).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not place bid.");
    } finally {
      setBusyId(null);
    }
  };

  const activeAuctions = blackMarket?.activeAuctions ?? [];
  const burnedArchiveCount = blackMarket?.burnedArchiveCount ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            {mode === "marketplace" ? "Player Marketplace" : "Black Market Auctions"}
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            {mode === "marketplace" ? (
              <>
                List unlocked cards for Gold or buy collector listings across Web &amp; Discord (
                <code className="font-mono text-[#D6DCE8]">k!market</code> ·{" "}
                <code className="font-mono text-[#D6DCE8]">k!sell</code> ·{" "}
                <code className="font-mono text-[#D6DCE8]">k!mbuy</code>).
              </>
            ) : (
              <>
                Live Gold &amp; Ticket auctions for real player listings and real burned 3★+/low-print
                vault recoveries (<code className="font-mono text-[#D6DCE8]">k!bm</code> ·{" "}
                <code className="font-mono text-[#D6DCE8]">k!bm bid</code>).
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Market view mode"
            className="flex items-center gap-1 rounded-lg border border-[#1E2330] bg-[#12151E] p-1"
          >
            <button
              type="button"
              role="tab"
              data-testid="market-mode-marketplace"
              aria-selected={mode === "marketplace"}
              onClick={() => {
                setMode("marketplace");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === "marketplace"
                  ? "bg-[#23293A] text-white"
                  : "text-[#9AA3B5] hover:text-white"
              }`}
            >
              <Store className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Marketplace ({listings.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="market-mode-blackmarket"
              aria-selected={mode === "blackmarket"}
              onClick={() => {
                setMode("blackmarket");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === "blackmarket"
                  ? "bg-[#2C1821] text-[#FFB5BE]"
                  : "text-[#9AA3B5] hover:text-white"
              }`}
            >
              <Gavel className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Black Market ({activeAuctions.length})</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-2.5 rounded-lg border border-[#252B3B] bg-[#12151E] px-3 py-2 font-mono text-xs tabular-nums">
            <span className="inline-flex items-center gap-1 text-[#FFE27A]">
              <Coins className="h-3.5 w-3.5" aria-hidden="true" />
              {state.inventory.gold.toLocaleString()}g
            </span>
            <span className="text-[#2D3548]">·</span>
            <span className="inline-flex items-center gap-1 text-[#62C8F5]">
              <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
              {state.inventory.tickets}t
            </span>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#6E2632] bg-[#241117] px-4 py-3 text-sm text-[#FFB5BE]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-[#273E31] bg-[#121F18] px-4 py-3 text-xs text-[#9AE6B4]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {mode === "marketplace" ? (
        <>
          {/* List a Card Panel */}
          <section
            aria-label="List a card for sale"
            className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4 sm:p-5"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F5F7FB]">
                <PlusCircle className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
                <span>List a Card for Sale</span>
              </h2>
              <span className="text-xs text-[#7D879D]">
                Locked cards are hidden to keep prized pulls safe
              </span>
            </div>

            {listableCards.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1F2536] bg-[#0D1018] px-4 py-3 text-xs text-[#9AA3B5]">
                <span>No unlocked, unlisted cards available to sell right now.</span>
                {state.cards.length === 0 && (
                  <button
                    type="button"
                    onClick={onGoToDrop}
                    className="font-semibold text-[#E04F5F] hover:underline cursor-pointer"
                  >
                    Go to Drop Screen
                  </button>
                )}
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleCreateListing(e)}
                className="flex flex-col gap-3 sm:flex-row sm:items-end"
              >
                <label className="flex flex-1 flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
                  <span>Card to List</span>
                  <select
                    aria-label="Select card to list on Marketplace"
                    value={selectedCardCode}
                    onChange={(e) => setSelectedCardCode(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 py-2 text-xs text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-[#E04F5F]"
                  >
                    {listableCards.map((card) => {
                      const ch = getCharacterById(card.characterId);
                      return (
                        <option key={card.code} value={card.code}>
                          {ch.name} [{card.code}] · #{card.printNumber} · {card.stars}★{" "}
                          {getStarLabel(card.stars, card.isNaturalMint)}
                        </option>
                      );
                    })}
                  </select>
                </label>

                <label className="flex w-full flex-col gap-1 text-[11px] font-medium text-[#8F99AC] sm:w-44">
                  <span>Asking Price (Gold)</span>
                  <input
                    type="number"
                    min={10}
                    max={1000000}
                    step={10}
                    aria-label="Asking price in Gold"
                    value={askPrice}
                    onChange={(e) => setAskPrice(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 py-2 font-mono text-xs text-[#FFE27A] tabular-nums focus-visible:outline-2 focus-visible:outline-[#E04F5F]"
                  />
                </label>

                <button
                  type="submit"
                  data-testid="market-list-submit-btn"
                  disabled={busyId === "list" || !selectedCardCode}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#E04F5F] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Store className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busyId === "list" ? "Listing..." : "List Card"}</span>
                </button>
              </form>
            )}
          </section>

          {/* Search & Filter Toolbar */}
          <section className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7D879D]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search character, series, code, or listing ID..."
                aria-label="Search marketplace listings"
                className="min-h-[38px] w-full rounded-lg border border-[#252B3B] bg-[#11141C] pl-9 pr-3 text-xs text-[#EEF1F6] placeholder:text-[#6E788E] focus-visible:outline-2 focus-visible:outline-[#E04F5F]"
              />
            </div>

            <select
              aria-label="Sort marketplace listings"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as MarketSort)}
              className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#11141C] px-3 text-xs text-[#EEF1F6]"
            >
              <option value="newest">Newest Listed</option>
              <option value="price_asc">Price: Low → High</option>
              <option value="price_desc">Price: High → Low</option>
              <option value="effort_desc">Effort: Highest First</option>
            </select>

            <button
              type="button"
              onClick={() => setMineOnly((v) => !v)}
              aria-pressed={mineOnly}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium transition-colors cursor-pointer ${
                mineOnly
                  ? "border-[#E04F5F] bg-[#29131B] text-[#FFB5BE]"
                  : "border-[#252B3B] bg-[#11141C] text-[#9AA3B5] hover:text-white"
              }`}
            >
              <span>My Listings Only</span>
            </button>
          </section>

          {/* Active Listings Grid */}
          {loading ? (
            <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-8 text-center text-sm text-[#9AA3B5]">
              Loading Marketplace listings...
            </div>
          ) : filteredListings.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-14 text-center">
              <Store className="mb-2 h-6 w-6 text-[#5E6880]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#F5F7FB]">No active listings found</h2>
              <p className="mt-1 max-w-md text-xs text-[#8F99AC]">
                List one of your unlocked cards above or use{" "}
                <code className="font-mono">k!sell &lt;code&gt; &lt;gold&gt;</code> in Discord to
                open the market.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredListings.map((entry) => {
                const ch = getCharacterById(entry.card.characterId);
                const isMine = currentUserId !== null && entry.sellerId === currentUserId;
                const canAfford = state.inventory.gold >= entry.priceGold;
                return (
                  <article
                    key={entry.id}
                    data-testid={`market-listing-${entry.cardCode}`}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-[#1E2330] bg-[#11141C] p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-[#F5F7FB]">{ch.name}</h3>
                          <p className="truncate text-xs text-[#8F99AC]">{ch.series}</p>
                        </div>
                        <span className="shrink-0 rounded border border-[#3B3322] bg-[#1E1910] px-2 py-0.5 font-mono text-xs font-bold text-[#FFE27A] tabular-nums">
                          {entry.priceGold.toLocaleString()}g
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#CFD6E3] tabular-nums">
                        <span>[{entry.cardCode}]</span>
                        <span>·</span>
                        <span>#{entry.card.printNumber}</span>
                        <span>·</span>
                        <span>
                          {entry.card.stars}★{" "}
                          {getStarLabel(entry.card.stars, entry.card.isNaturalMint)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[#7D879D]">
                        <span className="inline-flex items-center gap-1 font-mono text-[#A6B0C3]">
                          <Zap className="h-3 w-3 text-[#FFE27A]" aria-hidden="true" />
                          {entry.effort} Effort
                        </span>
                        <span className="font-mono">
                          {formatSellerLabel(entry.sellerId, currentUserId)}
                        </span>
                      </div>
                    </div>

                    {isMine ? (
                      <button
                        type="button"
                        data-testid={`market-cancel-${entry.cardCode}`}
                        disabled={busyId === `cancel:${entry.id}`}
                        onClick={() => void handleCancel(entry)}
                        className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#3B2630] bg-[#1D1217] px-3 py-2 text-xs font-semibold text-[#FFB5BE] transition-colors hover:border-[#E04F5F] hover:text-white disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {busyId === `cancel:${entry.id}` ? "Cancelling..." : "Cancel Listing"}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canAfford || busyId === `buy:${entry.id}`}
                        onClick={() => void handleBuy(entry)}
                        className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                          canAfford
                            ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                            : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                        }`}
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {busyId === `buy:${entry.id}`
                            ? "Buying..."
                            : canAfford
                              ? `Buy for ${entry.priceGold.toLocaleString()} Gold`
                              : "Insufficient Gold"}
                        </span>
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* BLACK MARKET AUCTIONS MODE (100% REAL CARDS & REAL ESCROW BIDS) */
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
            {/* Start Player Auction */}
            <section className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F5F7FB]">
                  <Gavel className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
                  <span>Open a Black Market Auction</span>
                </h2>
                <span className="text-xs text-[#7D879D]">
                  Atomic escrow · Outbid players refunded automatically
                </span>
              </div>

              {listableCards.length === 0 ? (
                <p className="rounded-lg border border-[#1F2536] bg-[#0D1018] px-4 py-3 text-xs text-[#9AA3B5]">
                  No unlocked, unlisted cards available to auction right now.
                </p>
              ) : (
                <form
                  onSubmit={(e) => void handleCreateBlackMarketAuction(e)}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_110px_110px_110px_auto] xl:items-end"
                >
                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
                    <span>Card</span>
                    <select
                      aria-label="Select card to auction on Black Market"
                      value={bmCardCode}
                      onChange={(e) => setBmCardCode(e.target.value)}
                      className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 text-xs text-[#EEF1F6]"
                    >
                      {listableCards.map((c) => {
                        const ch = getCharacterById(c.characterId);
                        return (
                          <option key={c.code} value={c.code}>
                            {ch.name} [{c.code}] #{c.printNumber} · {c.stars}★
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
                    <span>Start Bid</span>
                    <input
                      type="number"
                      min={1}
                      value={bmStartBid}
                      onChange={(e) => setBmStartBid(e.target.value)}
                      aria-label="Starting bid amount"
                      className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 font-mono text-xs text-[#FFE27A] tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
                    <span>Currency</span>
                    <select
                      aria-label="Auction currency"
                      value={bmCurrency}
                      onChange={(e) => setBmCurrency(e.target.value as BlackMarketCurrencyApi)}
                      className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 text-xs text-[#EEF1F6]"
                    >
                      <option value="gold">Gold</option>
                      <option value="tickets">Tickets</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
                    <span>Duration</span>
                    <select
                      aria-label="Auction duration"
                      value={bmDuration}
                      onChange={(e) => setBmDuration(e.target.value)}
                      className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 text-xs text-[#EEF1F6]"
                    >
                      <option value="30">30 min</option>
                      <option value="60">1 hour</option>
                      <option value="360">6 hours</option>
                      <option value="1440">24 hours</option>
                    </select>
                  </label>
                  <button
                    type="submit"
                    data-testid="bm-list-submit-btn"
                    disabled={busyId === "bm_list" || !bmCardCode}
                    className="min-h-[38px] rounded-lg bg-[#E04F5F] px-4 text-xs font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {busyId === "bm_list" ? "Opening..." : "Start Auction"}
                  </button>
                </form>
              )}
            </section>

            {/* Burned Vault Recovery */}
            <section className="flex flex-col justify-between gap-3 rounded-xl border border-[#3B2630] bg-[#161015] p-4 sm:p-5">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F5F7FB]">
                  <Flame className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
                  <span>Burned Vault Archive</span>
                </h2>
                <p className="text-xs text-[#A6B0C3]">
                  Real 3★+ or low-print cards burned by collectors are archived here:{" "}
                  <strong className="font-mono text-[#FFE27A] tabular-nums">
                    {burnedArchiveCount}
                  </strong>{" "}
                  available.
                </p>
              </div>
              <button
                type="button"
                data-testid="bm-spawn-burned-btn"
                disabled={burnedArchiveCount === 0 || busyId === "bm_spawn"}
                onClick={() => void handleSpawnBurnedAuction()}
                className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                  burnedArchiveCount > 0
                    ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                    : "border border-[#2A2027] bg-[#110D11] text-[#697388] cursor-not-allowed"
                }`}
              >
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {busyId === "bm_spawn"
                    ? "Recovering..."
                    : burnedArchiveCount > 0
                      ? "Auction Burned Card"
                      : "Archive Empty (Burn 3★+ First)"}
                </span>
              </button>
            </section>
          </div>

          {/* Live Auctions */}
          {loading ? (
            <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-8 text-center text-sm text-[#9AA3B5]">
              Loading Black Market auctions...
            </div>
          ) : activeAuctions.length === 0 ? (
            <div
              data-testid="bm-empty-state"
              className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-14 text-center"
            >
              <Gavel className="mb-2 h-6 w-6 text-[#5E6880]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#F5F7FB]">
                No active Black Market auctions
              </h2>
              <p className="mt-1 max-w-md text-xs text-[#8F99AC]">
                Zero fake auctions are ever seeded. Open a real player auction above, recover a
                burned 3★+/low-print card from the archive, or run{" "}
                <code className="font-mono">k!bm list &lt;code&gt; &lt;bid&gt;</code> in Discord.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {activeAuctions.map((auction) => {
                const ch = getCharacterById(auction.characterId);
                const remainingMs = Math.max(0, auction.endsAt - tickNow);
                const minBid =
                  auction.currentBid > 0
                    ? auction.currentBid + (auction.currency === "tickets" ? 1 : 10)
                    : auction.startingBid;
                const isSeller = currentUserId !== null && auction.sellerId === currentUserId;
                const isLeader =
                  currentUserId !== null && auction.highestBidderId === currentUserId;
                const curLabel = auction.currency === "tickets" ? "Tickets" : "Gold";

                return (
                  <article
                    key={auction.id}
                    data-testid={`bm-auction-${auction.id}`}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-[#2C2230] bg-[#12131C] p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-[#F5F7FB]">{ch.name}</h3>
                          <p className="truncate text-xs text-[#8F99AC]">{ch.series}</p>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            auction.source === "burned"
                              ? "border-[#5B2530] bg-[#261218] text-[#FF9EA9]"
                              : "border-[#2B3752] bg-[#131B2A] text-[#90C8FF]"
                          }`}
                        >
                          {auction.source === "burned" ? "Burned Archive" : "Player"}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#CFD6E3] tabular-nums">
                        <span>[{auction.cardCode}]</span>
                        <span>·</span>
                        <span>#{auction.printNumber}</span>
                        <span>·</span>
                        <span>
                          {auction.stars}★ {getStarLabel(auction.stars, auction.isNaturalMint)}
                        </span>
                      </div>

                      <div className="rounded-lg border border-[#1E2434] bg-[#0D1018] p-2.5 font-mono text-xs tabular-nums">
                        <div className="flex items-center justify-between">
                          <span className="text-[#8F99AC]">
                            {auction.currentBid > 0 ? "Current Bid" : "Starting Bid"}
                          </span>
                          <span className="font-bold text-[#FFE27A]">
                            {(auction.currentBid > 0
                              ? auction.currentBid
                              : auction.startingBid
                            ).toLocaleString()}{" "}
                            {curLabel}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[#7D879D]">
                          <span>{auction.bidCount} bid(s)</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {remainingMs > 0 ? formatCountdown(remainingMs) : "Settling..."}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isSeller ? (
                      <div className="rounded-lg border border-[#252B3B] bg-[#0F121A] px-3 py-2 text-center font-mono text-[11px] text-[#8F99AC]">
                        Your Auction · Settles Automatically
                      </div>
                    ) : isLeader ? (
                      <div className="rounded-lg border border-[#273E31] bg-[#121F18] px-3 py-2 text-center font-mono text-[11px] font-semibold text-[#9AE6B4]">
                        You Hold the Highest Bid
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={minBid}
                          value={bidDrafts[auction.id] ?? String(minBid)}
                          onChange={(e) =>
                            setBidDrafts((prev) => ({ ...prev, [auction.id]: e.target.value }))
                          }
                          aria-label={`Bid amount for ${auction.id}`}
                          className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 font-mono text-xs text-[#FFE27A] tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busyId === `bid:${auction.id}`}
                          onClick={() => void handlePlaceBid(auction)}
                          className="min-h-[38px] rounded-lg bg-[#E04F5F] px-3.5 text-xs font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {busyId === `bid:${auction.id}` ? "Bidding..." : "Place Bid"}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}


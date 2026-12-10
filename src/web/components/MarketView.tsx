import {
  CheckCircle2,
  Coins,
  PlusCircle,
  Search,
  ShoppingBag,
  Store,
  XCircle,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getCharacterById } from "../data/characters";
import {
  type MarketListingApiEntry,
  buyMarketListingApi,
  cancelMarketListingApi,
  fetchMarketListingsApi,
  listCardOnMarketApi,
} from "../engine/apiClient";
import { type GachaState, getStarLabel } from "../engine/gacha";

interface MarketViewProps {
  state: GachaState;
  onSyncState: (next: GachaState) => void;
  onGoToDrop: () => void;
}

type MarketSort = "newest" | "price_asc" | "price_desc" | "effort_desc";

function formatSellerLabel(sellerId: string, currentUserId: string | null): string {
  if (currentUserId && sellerId === currentUserId) return "Your Listing";
  if (/^\d{15,22}$/.test(sellerId)) return `Discord Collector #${sellerId.slice(-4)}`;
  return sellerId;
}

export function MarketView({ state, onSyncState, onGoToDrop }: MarketViewProps) {
  const [listings, setListings] = useState<MarketListingApiEntry[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<MarketSort>("newest");
  const [mineOnly, setMineOnly] = useState(false);

  const [selectedCardCode, setSelectedCardCode] = useState("");
  const [askPrice, setAskPrice] = useState("250");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadListings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMarketListingsApi();
      setListings(res.listings);
      setCurrentUserId(res.currentUserId);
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
    if (
      selectedCardCode &&
      listableCards.some((c) => c.code === selectedCardCode)
    ) {
      return;
    }
    setSelectedCardCode(listableCards[0]?.code ?? "");
  }, [listableCards, selectedCardCode]);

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

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Player Marketplace
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            List unlocked cards for Gold or buy collector listings across Web &amp; Discord (
            <code className="font-mono text-[#D6DCE8]">k!market</code> ·{" "}
            <code className="font-mono text-[#D6DCE8]">k!sell</code> ·{" "}
            <code className="font-mono text-[#D6DCE8]">k!mbuy</code>).
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-3.5 py-2 font-mono text-xs text-[#FFE27A] tabular-nums">
          <Coins className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{state.inventory.gold.toLocaleString()} Gold Available</span>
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
            <span>
              No unlocked, unlisted cards available to sell right now.
            </span>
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
            List one of your unlocked cards above or use <code className="font-mono">k!sell &lt;code&gt; &lt;gold&gt;</code> in Discord to open the market.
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
                      {entry.card.stars}★ {getStarLabel(entry.card.stars, entry.card.isNaturalMint)}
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
    </div>
  );
}

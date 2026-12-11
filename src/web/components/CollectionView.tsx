import {
  ArrowDownWideNarrow,
  Calendar,
  Check,
  CheckCircle2,
  Flame,
  Heart,
  Layers,
  Lock,
  LockOpen,
  RotateCcw,
  Sliders,
  Sparkles,
  Star,
  Tag,
  Terminal,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { getCharacterById } from "../data/characters";
import { multiTagCardsApi } from "../engine/apiClient";
import { isOgCode } from "../engine/codes";
import {
  type AggregatedBurnPayout,
  ITEM_CATALOG_MAP,
  calculateBurnPayout,
  calculateMultiBurnPayout,
  getStarUpgradeCost,
} from "../engine/economy";
import {
  type CollectionFilter,
  type GachaState,
  type GrabDateRangeFilter,
  type LockStatusFilter,
  type OwnedCard,
  type SortMode,
  type StarTier,
  filterAndSortCards,
  getAvailableSeries,
  getCardGrabTimestamp,
  getCollectionFilterCounts,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
  selectLowStarDuplicateBurnTargets,
} from "../engine/gacha";
import {
  applyKarutaCollectionQuery,
  describeKarutaOrder,
  parseKarutaCollectionQuery,
} from "../engine/karutaQuery";
import { ConfirmBurnModal } from "./ConfirmBurnModal";
import { PixelCardCanvas } from "./PixelCardCanvas";

interface CollectionViewProps {
  state: GachaState;
  busyAction: string | null;
  onSyncState: (next: GachaState) => void;
  onOpenWorkshop: (cardCode: string) => void;
  onBurnCards: (cardCodes: string[]) => Promise<AggregatedBurnPayout | null>;
  onUpgradeCardStar: (cardCode: string) => Promise<OwnedCard | null>;
  onToggleCardLock: (cardCode: string, locked: boolean) => Promise<boolean>;
  onSetCardTag: (cardCode: string, tag: string | null) => Promise<boolean>;
  onGoToDrop: () => void;
  onGoToInventory: () => void;
}

const FILTER_OPTIONS: { id: CollectionFilter; label: string }[] = [
  { id: "all", label: "All Cards" },
  { id: "og", label: "OG 3-Char" },
  { id: "low_print", label: "Low Print (#1–#9)" },
  { id: "mint", label: "5★ Mint" },
  { id: "natural_mint", label: "Natural Mint" },
  { id: "wishlisted", label: "Wishlisted" },
];

const STAR_TIERS_DESC: readonly StarTier[] = [5, 4, 3, 2, 1];

type TagStatusToggle = "all" | "tagged" | "untagged";

export function CollectionView({
  state,
  busyAction,
  onSyncState,
  onOpenWorkshop,
  onBurnCards,
  onUpgradeCardStar,
  onToggleCardLock,
  onSetCardTag,
  onGoToDrop,
  onGoToInventory,
}: CollectionViewProps) {
  const [filter, setFilter] = useState<CollectionFilter>("all");
  const [selectedSeries, setSelectedSeries] = useState<string>("all");
  const [selectedStarTiers, setSelectedStarTiers] = useState<StarTier[]>([]);
  const [lockStatus, setLockStatus] = useState<LockStatusFilter>("all");
  const [tagStatus, setTagStatus] = useState<TagStatusToggle>("all");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [grabDateRange, setGrabDateRange] = useState<GrabDateRangeFilter>("all");
  const [sort, setSort] = useState<SortMode>("newest");
  const [karutaQueryInput, setKarutaQueryInput] = useState<string>("");
  const [burnMode, setBurnMode] = useState(false);
  const [multiTagMode, setMultiTagMode] = useState(false);
  const [selectedForMultiTag, setSelectedForMultiTag] = useState<string[]>([]);
  const [multiTagDraft, setMultiTagDraft] = useState("");
  const [multiTagBusy, setMultiTagBusy] = useState(false);
  const [multiTagError, setMultiTagError] = useState<string | null>(null);
  const [selectedForBurn, setSelectedForBurn] = useState<string[]>([]);
  const [burnConfirmTarget, setBurnConfirmTarget] = useState<"selected" | "quick_dupes" | null>(
    null
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [polishCardCode, setPolishCardCode] = useState<string | null>(null);
  const [editingTagCode, setEditingTagCode] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState<string>("");

  const seriesOptions = useMemo(() => getAvailableSeries(state.cards), [state.cards]);
  const filterCounts = useMemo(() => getCollectionFilterCounts(state.cards), [state.cards]);
  const parsedKarutaQuery = useMemo(
    () => parseKarutaCollectionQuery(karutaQueryInput),
    [karutaQueryInput]
  );

  // Keep selectedTags pruned to tags that still exist on owned cards
  const activeTagSet = useMemo(
    () => new Set(filterCounts.tags.map((t) => t.tag)),
    [filterCounts.tags]
  );
  const effectiveSelectedTags = useMemo(
    () => selectedTags.filter((t) => activeTagSet.has(t)),
    [selectedTags, activeTagSet]
  );

  const visibleCards = useMemo(() => {
    const tagModeValue =
      tagStatus === "untagged"
        ? "__untagged__"
        : tagStatus === "tagged"
        ? "__tagged__"
        : null;

    const base = filterAndSortCards(
      state.cards,
      filter,
      sort,
      state.wishlistedCharacterIds,
      state.wishlistCounts,
      {
        series: selectedSeries,
        starTiers: selectedStarTiers.length > 0 ? selectedStarTiers : null,
        lockStatus,
        tag: tagModeValue,
        tags: effectiveSelectedTags.length > 0 ? effectiveSelectedTags : null,
        grabDateRange,
        now: state.serverNow || Date.now(),
      }
    );

    if (!karutaQueryInput.trim()) return base;
    return applyKarutaCollectionQuery(base, parsedKarutaQuery, state.wishlistCounts);
  }, [
    state.cards,
    state.wishlistedCharacterIds,
    state.wishlistCounts,
    state.serverNow,
    filter,
    sort,
    selectedSeries,
    selectedStarTiers,
    lockStatus,
    tagStatus,
    effectiveSelectedTags,
    grabDateRange,
    karutaQueryInput,
    parsedKarutaQuery,
  ]);

  const hasActiveFilters =
    filter !== "all" ||
    selectedSeries !== "all" ||
    selectedStarTiers.length > 0 ||
    lockStatus !== "all" ||
    tagStatus !== "all" ||
    effectiveSelectedTags.length > 0 ||
    grabDateRange !== "all" ||
    sort !== "newest" ||
    karutaQueryInput.trim().length > 0;

  const handleResetAllFilters = () => {
    setFilter("all");
    setSelectedSeries("all");
    setSelectedStarTiers([]);
    setLockStatus("all");
    setTagStatus("all");
    setSelectedTags([]);
    setGrabDateRange("all");
    setSort("newest");
    setKarutaQueryInput("");
  };

  const handleToggleStarTier = (stars: StarTier) => {
    setSelectedStarTiers((prev) =>
      prev.includes(stars) ? prev.filter((s) => s !== stars) : [...prev, stars]
    );
    if (stars !== 5 && (filter === "mint" || filter === "natural_mint")) {
      setFilter("all");
    }
  };

  const handleToggleTagChip = (tag: string) => {
    setTagStatus((prev) => (prev === "untagged" ? "all" : prev));
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  // Clean out any codes no longer in collection
  const ownedCodeSet = new Set(state.cards.map((c) => c.code));
  const validBurnSelection = selectedForBurn.filter((code) => ownedCodeSet.has(code));
  const validMultiTagSelection = selectedForMultiTag.filter((code) => ownedCodeSet.has(code));
  const selectedBurnCards = state.cards.filter((c) => validBurnSelection.includes(c.code));
  const burnPreview = calculateMultiBurnPayout(selectedBurnCards);

  const lowStarDupes = useMemo(
    () => selectLowStarDuplicateBurnTargets(state.cards),
    [state.cards]
  );
  const lowStarDupePayout = useMemo(
    () => calculateMultiBurnPayout(lowStarDupes.targets),
    [lowStarDupes.targets]
  );

  const polishCard = polishCardCode
    ? state.cards.find((c) => c.code === polishCardCode) ?? null
    : null;
  const polishCost = polishCard ? getStarUpgradeCost(polishCard.stars) : null;

  const toggleBurnSelection = (card: OwnedCard) => {
    if (
      card.frameInstanceId ||
      card.auraInstanceId ||
      card.dyeInstanceId ||
      card.isLocked ||
      card.isListedOnMarket
    ) {
      return;
    }
    setBurnConfirmTarget(null);
    setSelectedForBurn((prev) =>
      prev.includes(card.code) ? prev.filter((c) => c !== card.code) : [...prev, card.code]
    );
  };

  const toggleMultiTagSelection = (cardCode: string) => {
    setSelectedForMultiTag((prev) =>
      prev.includes(cardCode) ? prev.filter((c) => c !== cardCode) : [...prev, cardCode]
    );
  };

  const handleApplyMultiTag = async (nextTag: string | null) => {
    if (validMultiTagSelection.length === 0) return;
    setMultiTagBusy(true);
    setMultiTagError(null);
    try {
      const res = await multiTagCardsApi(validMultiTagSelection, nextTag);
      onSyncState(res.state);
      setStatusNotice(
        res.tag
          ? `Applied tag #${res.tag} to ${res.updatedCodes.length} card${res.updatedCodes.length === 1 ? "" : "s"}.`
          : `Cleared tags from ${res.updatedCodes.length} card${res.updatedCodes.length === 1 ? "" : "s"}.`
      );
      setSelectedForMultiTag([]);
      setMultiTagDraft("");
      setMultiTagMode(false);
    } catch (err) {
      setMultiTagError(err instanceof Error ? err.message : "Could not multi-tag selected cards.");
    } finally {
      setMultiTagBusy(false);
    }
  };

  const handleSaveTag = async (cardCode: string, nextTag: string | null) => {
    const ok = await onSetCardTag(cardCode, nextTag);
    if (ok) {
      setEditingTagCode(null);
      setTagDraft("");
      setStatusNotice(
        nextTag ? `Tagged [${cardCode}] with #${nextTag.toLowerCase()}.` : `Cleared tag from [${cardCode}].`
      );
    }
  };

  const handleToggleLockClick = async (card: OwnedCard) => {
    const nextLocked = !card.isLocked;
    const ok = await onToggleCardLock(card.code, nextLocked);
    if (ok) {
      setStatusNotice(
        nextLocked
          ? `Locked [${card.code}] — protected from burning, trading, and selling.`
          : `Unlocked [${card.code}].`
      );
    }
  };

  const handleConfirmBurn = async () => {
    if (validBurnSelection.length === 0) return;
    const count = validBurnSelection.length;
    const payout = await onBurnCards(validBurnSelection);
    if (payout) {
      const dustText = Object.entries(payout.dust)
        .map(([slug, qty]) => `+${qty} ${ITEM_CATALOG_MAP[slug as keyof typeof ITEM_CATALOG_MAP].shortName}`)
        .join(", ");
      setStatusNotice(
        `Burned ${count} card${count === 1 ? "" : "s"} for +${payout.gold} Gold${dustText ? `, ${dustText}` : ""}.`
      );
      setSelectedForBurn([]);
      setBurnConfirmTarget(null);
      setBurnMode(false);
    }
  };

  const handleConfirmQuickBurnLowStarDupes = async () => {
    if (lowStarDupes.codes.length === 0) return;
    const targetCodes = lowStarDupes.codes;
    const payout = await onBurnCards(targetCodes);
    if (payout) {
      const dustText = Object.entries(payout.dust)
        .map(([slug, qty]) => `+${qty} ${ITEM_CATALOG_MAP[slug as keyof typeof ITEM_CATALOG_MAP].shortName}`)
        .join(", ");
      setStatusNotice(
        `Melted ${targetCodes.length} 1★–2★ duplicate card${targetCodes.length === 1 ? "" : "s"} for +${payout.gold} Gold${dustText ? `, ${dustText}` : ""}.`
      );
      setSelectedForBurn([]);
      setBurnConfirmTarget(null);
      setBurnMode(false);
    }
  };

  const handleConfirmPolish = async () => {
    if (!polishCard) return;
    const updated = await onUpgradeCardStar(polishCard.code);
    if (updated) {
      setStatusNotice(
        `Polished [${updated.code}] to ${updated.stars}★ ${getStarLabel(updated.stars, updated.isNaturalMint)}.`
      );
      if (updated.stars >= 5) {
        setPolishCardCode(null);
      }
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Collection
          </h1>
          <p className="text-sm text-[#9AA3B5] tabular-nums">
            {visibleCards.length} of {state.cards.length} cards shown · Burn duplicates for Star
            Dust &amp; Gold, or Polish cards up to 5★
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="quick-burn-dupes-btn"
            disabled={lowStarDupes.codes.length === 0 || busyAction === "burn"}
            onClick={() => setBurnConfirmTarget("quick_dupes")}
            title={
              lowStarDupes.codes.length > 0
                ? `Melt ${lowStarDupes.codes.length} unequipped 1★–2★ duplicate${lowStarDupes.codes.length === 1 ? "" : "s"} for +${lowStarDupePayout.gold}g & Star Dust`
                : "No unequipped 1★ or 2★ duplicate cards to melt (best copy of every character is always protected)"
            }
            aria-label={
              lowStarDupes.codes.length > 0
                ? `Melt ${lowStarDupes.codes.length} 1-star and 2-star duplicate cards`
                : "Melt 1-star and 2-star duplicates (0 eligible)"
            }
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              lowStarDupes.codes.length > 0
                ? "border-[#8C2B3B] bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                : "border-[#252B3B] bg-[#12151E] text-[#6E788E] cursor-not-allowed"
            }`}
          >
            <Flame className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {busyAction === "burn" && lowStarDupes.codes.length > 0
                ? "Melting..."
                : `Quick-Burn 1★–2★ Dupes (${lowStarDupes.codes.length})`}
            </span>
          </button>

          {state.cards.length > 0 && (
            <>
              <button
                type="button"
                data-testid="multi-tag-mode-btn"
                onClick={() => {
                  setMultiTagMode((v) => !v);
                  setBurnMode(false);
                  setSelectedForMultiTag([]);
                  setMultiTagError(null);
                }}
                aria-pressed={multiTagMode}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  multiTagMode
                    ? "border-[#7C4DA1] bg-[#241630] text-[#E6B8FF]"
                    : "border-[#2B3245] bg-[#151924] text-[#EEF1F6] hover:border-[#7C4DA1]"
                }`}
              >
                <Tag className="h-3.5 w-3.5 text-[#E6B8FF]" aria-hidden="true" />
                <span>{multiTagMode ? "Exit Multi-Tag" : "Multi-Tag (k!mt)"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBurnMode((v) => !v);
                  setMultiTagMode(false);
                  setSelectedForBurn([]);
                  setBurnConfirmTarget(null);
                }}
                aria-pressed={burnMode}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  burnMode
                    ? "border-[#E04F5F] bg-[#29131B] text-[#FF9EA9]"
                    : "border-[#2B3245] bg-[#151924] text-[#EEF1F6] hover:border-[#E04F5F]"
                }`}
              >
                <Flame className="h-3.5 w-3.5 text-[#E04F5F]" aria-hidden="true" />
                <span>{burnMode ? "Exit Burn Mode" : "Burn Cards"}</span>
              </button>
            </>
          )}

          <div
            role="group"
            aria-label="Filter collection"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#12151E] p-1 border border-[#1E2330]"
          >
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setFilter(opt.id);
                  if (opt.id === "mint" || opt.id === "natural_mint") {
                    setSelectedStarTiers([5]);
                  } else if (opt.id === "all") {
                    setSelectedStarTiers([]);
                  }
                }}
                aria-pressed={filter === opt.id}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === opt.id
                    ? "bg-[#23293A] text-white"
                    : "text-[#9AA3B5] hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Advanced Sorting & Interactive Filter Toggles (Karuta Query, Star Tier, Lock Status, Tags, Series, Date, Sort) */}
      <section
        aria-label="Advanced sorting and filtering"
        data-testid="collection-advanced-controls"
        className="flex flex-col gap-3.5 rounded-xl border border-[#1E2330] bg-[#11141C] p-4"
      >
        {/* Karuta-style Collection Query Bar (k!c o:p o:e s:... p<10 t:...) */}
        <div className="flex flex-col gap-2 border-b border-[#1A1F2D] pb-3.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Terminal
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#E8C568]"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="karuta-query-input"
              value={karutaQueryInput}
              onChange={(e) => setKarutaQueryInput(e.target.value)}
              placeholder="Karuta filter: o:p  o:e  o:w  s:jujutsu  c:gojo  p<10  t:fav  dyed  bonded"
              aria-label="Karuta collection query"
              className="min-h-[38px] w-full rounded-lg border border-[#252B3B] bg-[#0D1018] pl-9 pr-3 font-mono text-xs text-[#EEF1F6] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#E04F5F]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { label: "o:p", title: "Order by lowest print" },
              { label: "o:e", title: "Order by highest Effort" },
              { label: "o:w", title: "Order by wishlists" },
              { label: "p<10", title: "Single-digit low prints" },
              { label: "dyed", title: "Dyed cards only" },
              { label: "bonded", title: "Bonded cards only" },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                title={chip.title}
                onClick={() =>
                  setKarutaQueryInput((prev) =>
                    prev.includes(chip.label)
                      ? prev.replace(chip.label, "").replace(/\s+/g, " ").trim()
                      : `${prev} ${chip.label}`.trim()
                  )
                }
                className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                  karutaQueryInput.includes(chip.label)
                    ? "border-[#E04F5F] bg-[#29131B] text-[#FFB5BE]"
                    : "border-[#22283A] bg-[#0D1018] text-[#9AA3B5] hover:border-[#3A435C] hover:text-white"
                }`}
              >
                {chip.label}
              </button>
            ))}
            {karutaQueryInput.trim() && (
              <span className="font-mono text-[11px] text-[#E8C568]">
                Order: {describeKarutaOrder(parsedKarutaQuery)}
              </span>
            )}
          </div>
        </div>

        {/* Row 1: Interactive Toggle Groups for Star Tier & Lock Status */}
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8F99AC] whitespace-nowrap">
              <Star className="h-3.5 w-3.5 text-[#F5D378]" aria-hidden="true" />
              <span>Star Tier</span>
            </span>
            <div
              role="group"
              aria-label="Filter by star tier"
              data-testid="star-tier-toggles"
              className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1E2434] bg-[#0D1018] p-1"
            >
              <button
                type="button"
                onClick={() => setSelectedStarTiers([])}
                aria-pressed={selectedStarTiers.length === 0}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedStarTiers.length === 0
                    ? "bg-[#23293A] text-white"
                    : "text-[#9AA3B5] hover:text-white"
                }`}
              >
                <span>All</span>
              </button>
              {STAR_TIERS_DESC.map((tier) => {
                const isActive = selectedStarTiers.includes(tier);
                const count = filterCounts.byStar[tier];
                return (
                  <button
                    key={tier}
                    type="button"
                    data-testid={`star-toggle-${tier}`}
                    onClick={() => handleToggleStarTier(tier)}
                    aria-pressed={isActive}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? tier === 5
                          ? "bg-[#342A14] text-[#FFE27A] ring-1 ring-inset ring-[#6E5926]"
                          : "bg-[#23293A] text-white ring-1 ring-inset ring-[#3B445E]"
                        : "text-[#9AA3B5] hover:bg-[#161B28] hover:text-white"
                    }`}
                  >
                    <span>{tier}★</span>
                    <span
                      className={`font-mono text-[11px] ${
                        isActive ? "opacity-90" : "text-[#6D778D]"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8F99AC] whitespace-nowrap">
              <Lock className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
              <span>Lock Status</span>
            </span>
            <div
              role="group"
              aria-label="Filter by lock status"
              data-testid="lock-status-toggles"
              className="flex items-center gap-1 rounded-lg border border-[#1E2434] bg-[#0D1018] p-1"
            >
              <button
                type="button"
                data-testid="lock-toggle-all"
                onClick={() => setLockStatus("all")}
                aria-pressed={lockStatus === "all"}
                className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lockStatus === "all"
                    ? "bg-[#23293A] text-white"
                    : "text-[#9AA3B5] hover:text-white"
                }`}
              >
                <span>All</span>
                <span className="font-mono text-[11px] text-[#7D879D]">{filterCounts.total}</span>
              </button>
              <button
                type="button"
                data-testid="lock-toggle-locked"
                onClick={() => setLockStatus((prev) => (prev === "locked" ? "all" : "locked"))}
                aria-pressed={lockStatus === "locked"}
                className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lockStatus === "locked"
                    ? "bg-[#342A14] text-[#FFE27A] ring-1 ring-inset ring-[#6E5926]"
                    : "text-[#9AA3B5] hover:bg-[#161B28] hover:text-white"
                }`}
              >
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>Locked</span>
                <span
                  className={`font-mono text-[11px] ${
                    lockStatus === "locked" ? "text-[#FFE27A]/90" : "text-[#6D778D]"
                  }`}
                >
                  {filterCounts.locked}
                </span>
              </button>
              <button
                type="button"
                data-testid="lock-toggle-unlocked"
                onClick={() => setLockStatus((prev) => (prev === "unlocked" ? "all" : "unlocked"))}
                aria-pressed={lockStatus === "unlocked"}
                className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lockStatus === "unlocked"
                    ? "bg-[#23293A] text-white ring-1 ring-inset ring-[#3B445E]"
                    : "text-[#9AA3B5] hover:bg-[#161B28] hover:text-white"
                }`}
              >
                <LockOpen className="h-3 w-3" aria-hidden="true" />
                <span>Unlocked</span>
                <span
                  className={`font-mono text-[11px] ${
                    lockStatus === "unlocked" ? "text-white/85" : "text-[#6D778D]"
                  }`}
                >
                  {filterCounts.unlocked}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Interactive Tag Filter Toggles */}
        <div className="flex flex-wrap items-center gap-2.5 border-t border-[#1A1F2D] pt-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8F99AC] whitespace-nowrap">
            <Tag className="h-3.5 w-3.5 text-[#F08FA0]" aria-hidden="true" />
            <span>Tags</span>
          </span>
          <div
            role="group"
            aria-label="Filter by tag status and custom tags"
            data-testid="tag-filter-toggles"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1E2434] bg-[#0D1018] p-1"
          >
            <button
              type="button"
              data-testid="tag-toggle-all"
              onClick={() => {
                setTagStatus("all");
                setSelectedTags([]);
              }}
              aria-pressed={tagStatus === "all" && effectiveSelectedTags.length === 0}
              className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tagStatus === "all" && effectiveSelectedTags.length === 0
                  ? "bg-[#23293A] text-white"
                  : "text-[#9AA3B5] hover:text-white"
              }`}
            >
              <span>All</span>
            </button>
            <button
              type="button"
              data-testid="tag-toggle-tagged"
              onClick={() =>
                setTagStatus((prev) => (prev === "tagged" ? "all" : "tagged"))
              }
              aria-pressed={tagStatus === "tagged"}
              className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tagStatus === "tagged"
                  ? "bg-[#2A1E33] text-[#E6B8FF] ring-1 ring-inset ring-[#5A3D6E]"
                  : "text-[#9AA3B5] hover:bg-[#161B28] hover:text-white"
              }`}
            >
              <span>Tagged</span>
              <span
                className={`font-mono text-[11px] ${
                  tagStatus === "tagged" ? "text-[#E6B8FF]/90" : "text-[#6D778D]"
                }`}
              >
                {filterCounts.tagged}
              </span>
            </button>
            <button
              type="button"
              data-testid="tag-toggle-untagged"
              onClick={() => {
                setSelectedTags([]);
                setTagStatus((prev) => (prev === "untagged" ? "all" : "untagged"));
              }}
              aria-pressed={tagStatus === "untagged"}
              className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tagStatus === "untagged"
                  ? "bg-[#23293A] text-white ring-1 ring-inset ring-[#3B445E]"
                  : "text-[#9AA3B5] hover:bg-[#161B28] hover:text-white"
              }`}
            >
              <span>Untagged</span>
              <span
                className={`font-mono text-[11px] ${
                  tagStatus === "untagged" ? "text-white/85" : "text-[#6D778D]"
                }`}
              >
                {filterCounts.untagged}
              </span>
            </button>

            {filterCounts.tags.length > 0 && (
              <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#22283A]" />
            )}

            {filterCounts.tags.map((opt) => {
              const isSelected = effectiveSelectedTags.includes(opt.tag);
              return (
                <button
                  key={opt.tag}
                  type="button"
                  data-testid={`tag-toggle-chip-${opt.tag}`}
                  onClick={() => handleToggleTagChip(opt.tag)}
                  aria-pressed={isSelected}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? "bg-[#2A1E33] text-[#E6B8FF] ring-1 ring-inset ring-[#7C4DA1]"
                      : "text-[#B4BCD0] hover:bg-[#161B28] hover:text-white"
                  }`}
                >
                  <span>#{opt.tag}</span>
                  <span
                    className={`text-[11px] ${
                      isSelected ? "text-[#E6B8FF]/90" : "text-[#6D778D]"
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: Series, Grab Date, Advanced Sort Selector, and Reset */}
        <div className="flex flex-wrap items-end gap-3 border-t border-[#1A1F2D] pt-3">
          <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-[11px] font-medium text-[#8F99AC] sm:flex-initial">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-3 w-3 text-[#9AA3B5]" aria-hidden="true" />
              <span>Series</span>
            </span>
            <select
              aria-label="Filter by series"
              value={selectedSeries}
              onChange={(e) => setSelectedSeries(e.target.value)}
              className="min-h-[36px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 py-1.5 text-xs font-medium text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F]"
            >
              <option value="all">All Series</option>
              {seriesOptions.map((opt) => (
                <option key={opt.series} value={opt.series}>
                  {opt.series} ({opt.count})
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-w-[160px] flex-1 flex-col gap-1 text-[11px] font-medium text-[#8F99AC] sm:flex-initial">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3 w-3 text-[#8ED4B8]" aria-hidden="true" />
              <span>Grab Date</span>
            </span>
            <select
              aria-label="Filter by grab date"
              value={grabDateRange}
              onChange={(e) => setGrabDateRange(e.target.value as GrabDateRangeFilter)}
              className="min-h-[36px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 py-1.5 text-xs font-medium text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F]"
            >
              <option value="all">Any Grab Date</option>
              <option value="today">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
            </select>
          </label>

          <label className="flex min-w-[215px] flex-1 flex-col gap-1 text-[11px] font-medium text-[#8F99AC] sm:ml-auto sm:flex-initial">
            <span className="inline-flex items-center gap-1.5">
              <ArrowDownWideNarrow className="h-3 w-3 text-[#C2B8FF]" aria-hidden="true" />
              <span>Sort By</span>
            </span>
            <select
              aria-label="Sort collection"
              data-testid="collection-sort-select"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              className="min-h-[36px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 py-1.5 text-xs font-medium text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F]"
            >
              <option value="newest">Grab Date (Newest)</option>
              <option value="oldest">Grab Date (Oldest)</option>
              <option value="stars_desc">Star Tier (5★ → 1★)</option>
              <option value="stars_asc">Star Tier (1★ → 5★)</option>
              <option value="locked_first">Lock Status (Locked First)</option>
              <option value="unlocked_first">Lock Status (Unlocked First)</option>
              <option value="tag_asc">Tag (A → Z)</option>
              <option value="tag_desc">Tag (Z → A)</option>
              <option value="print_asc">Print # (Lowest)</option>
              <option value="print_desc">Print # (Highest)</option>
              <option value="series_asc">Series (A → Z)</option>
              <option value="series_desc">Series (Z → A)</option>
              <option value="code_asc">Code (Shortest / A–Z)</option>
              <option value="wishlist_desc">Wishlists (Highest)</option>
            </select>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              data-testid="collection-reset-filters-btn"
              onClick={handleResetAllFilters}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2B3245] bg-[#161B28] px-3 py-1.5 text-xs font-medium text-[#D6DCE8] transition-colors hover:border-[#E04F5F] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </section>

      {statusNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#273E31] bg-[#121F18] px-4 py-3 text-xs text-[#9AE6B4]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusNotice}</span>
          </span>
          <button
            type="button"
            onClick={onGoToInventory}
            className="font-semibold text-white underline-offset-4 hover:underline cursor-pointer"
          >
            View Inventory
          </button>
        </div>
      )}

      {multiTagMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#5A3D6E] bg-[#1A1224] px-4 py-3 text-xs text-[#E6B8FF]">
          <div className="space-y-0.5">
            <p className="font-semibold text-white">
              Multi-Tag Mode (k!mt) — Click cards below to batch-apply or clear a custom tag
            </p>
            <p className="text-[#C7A6DB]">
              {validMultiTagSelection.length} card{validMultiTagSelection.length === 1 ? "" : "s"}{" "}
              selected.
            </p>
            {multiTagError && <p className="text-[#FFB5BE]">{multiTagError}</p>}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleApplyMultiTag(multiTagDraft.trim() || null);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              maxLength={16}
              value={multiTagDraft}
              onChange={(e) => setMultiTagDraft(e.target.value)}
              placeholder="fav, fs, work..."
              aria-label="Tag to apply to selected cards"
              data-testid="multi-tag-input"
              className="min-h-[34px] w-36 rounded-lg border border-[#4D3460] bg-[#0D1018] px-2.5 font-mono text-xs text-white"
            />
            <button
              type="submit"
              data-testid="multi-tag-apply-btn"
              disabled={multiTagBusy || validMultiTagSelection.length === 0 || !multiTagDraft.trim()}
              className="min-h-[34px] rounded-lg bg-[#E04F5F] px-3.5 font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer"
            >
              {multiTagBusy ? "Tagging..." : `Apply Tag (${validMultiTagSelection.length})`}
            </button>
            <button
              type="button"
              disabled={multiTagBusy || validMultiTagSelection.length === 0}
              onClick={() => void handleApplyMultiTag(null)}
              className="min-h-[34px] rounded-lg border border-[#4D3460] bg-[#140E1C] px-3 font-medium text-[#E6B8FF] hover:text-white disabled:opacity-50 cursor-pointer"
            >
              Clear Tag
            </button>
          </form>
        </div>
      )}

      {burnMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#5B2530] bg-[#1C1116] px-4 py-3 text-xs text-[#F5CCD2]">
          <div className="space-y-0.5">
            <p className="font-semibold text-white">
              Burn Mode Active — Select unequipped cards to permanently dismantle
            </p>
            <p className="text-[#D4A4AC]">
              Each burned card awards Gold and matching-tier Star Dust (with bonus payouts for low
              prints #1–#99). Cards with equipped Frames, Auras, or Dyes are protected.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {lowStarDupes.codes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedForBurn(lowStarDupes.codes);
                  setBurnConfirmTarget(null);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#7E2D3B] bg-[#2E141B] px-3 py-1.5 text-xs font-semibold text-[#FFB5BE] hover:bg-[#3C1822] cursor-pointer"
              >
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Select 1★–2★ Dupes ({lowStarDupes.codes.length})</span>
              </button>
            )}
            {validBurnSelection.length > 0 && (
              <span className="font-mono font-semibold text-white tabular-nums">
                {validBurnSelection.length} selected
              </span>
            )}
          </div>
        </div>
      )}

      {visibleCards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-16 text-center">
          <h2 className="text-base font-semibold text-[#F5F7FB]">
            {state.cards.length === 0 ? "Your collection is empty" : "No matching cards"}
          </h2>
          <p className="mt-1 max-w-md text-sm text-[#8F99AC]">
            {state.cards.length === 0
              ? "New accounts start cleanly at 0 cards. Run a Free 3-Card Drop or Vote in Inventory for Drop Tickets to pull your first full-art cards."
              : "Try switching filters or pulling more cards."}
          </p>
          <button
            type="button"
            onClick={state.cards.length === 0 ? onGoToDrop : handleResetAllFilters}
            className="mt-4 inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#E04F5F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
          >
            {state.cards.length === 0 ? "Go to Drop Screen" : "Show All Cards"}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleCards.map((card) => {
            const char = getCharacterById(card.characterId);
            const wlCount = getWishlistCount(char.id, state.wishlistCounts);
            const isWishlisted = state.wishlistedCharacterIds.includes(char.id);
            const printTier = getPrintTier(card.printNumber);
            const og = isOgCode(card.code);
            const hasEquippedCosmetic = Boolean(
              card.frameInstanceId || card.auraInstanceId || card.dyeInstanceId
            );
            const isProtectedFromBurn =
              hasEquippedCosmetic || Boolean(card.isLocked) || Boolean(card.isListedOnMarket);
            const protectionLabel = card.isLocked
              ? "Locked"
              : card.isListedOnMarket
              ? "Listed"
              : "Equipped";
            const isBurnSelected = validBurnSelection.includes(card.code);
            const isMultiTagSelected = validMultiTagSelection.includes(card.code);
            const cardBurnPayout = calculateBurnPayout(card.stars, card.printNumber);
            const isEditingTag = editingTagCode === card.code;

            return (
              <article
                key={card.code}
                data-testid={`collection-card-${card.code}`}
                className="flex flex-col items-center gap-3"
              >
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (burnMode) {
                        toggleBurnSelection(card);
                      } else if (multiTagMode) {
                        toggleMultiTagSelection(card.code);
                      } else {
                        onOpenWorkshop(card.code);
                      }
                    }}
                    disabled={burnMode && isProtectedFromBurn}
                    className={`group relative block rounded-xl transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E04F5F] ${
                      burnMode && isProtectedFromBurn
                        ? "opacity-55 cursor-not-allowed"
                        : "hover:-translate-y-1 cursor-pointer"
                    } ${
                      isBurnSelected
                        ? "ring-2 ring-[#E04F5F] ring-offset-2 ring-offset-[#0C0E13]"
                        : isMultiTagSelected
                          ? "ring-2 ring-[#C084FC] ring-offset-2 ring-offset-[#0C0E13]"
                          : ""
                    }`}
                    aria-label={
                      burnMode
                        ? isProtectedFromBurn
                          ? `${char.name} (${card.code}) is protected (${protectionLabel}) and cannot be burned`
                          : `${isBurnSelected ? "Deselect" : "Select"} ${char.name} (${card.code}) for burning`
                        : multiTagMode
                          ? `${isMultiTagSelected ? "Deselect" : "Select"} ${char.name} (${card.code}) for multi-tag`
                          : `Open ${char.name} (${card.code}) in Cosmetic Workshop`
                    }
                  >
                    <PixelCardCanvas
                      card={card}
                      wishlistCount={wlCount}
                      isWishlisted={isWishlisted}
                      rosterArtUrls={state.rosterArtUrls}
                      rosterArtCrops={state.rosterArtCrops}
                      size="sm"
                      animate={card.cosmetics.aura !== "none" || card.stars === 5}
                    />

                    {!burnMode && !multiTagMode && card.isLocked && (
                      <span
                        title="Card is locked"
                        className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-md border border-[#4E4224] bg-[#11141C]/90 px-2 py-0.5 text-[10px] font-semibold text-[#FFE27A]"
                      >
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        <span>Locked</span>
                      </span>
                    )}

                    {multiTagMode && (
                      <span
                        className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold shadow-sm ${
                          isMultiTagSelected
                            ? "bg-[#7C4DA1] text-white"
                            : "border border-[#2C3347] bg-[#11141C]/85 text-[#D6DCE8]"
                        }`}
                      >
                        {isMultiTagSelected ? (
                          <>
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Tag</span>
                          </>
                        ) : (
                          <span>Select</span>
                        )}
                      </span>
                    )}

                    {burnMode && (
                      <span
                        className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold shadow-sm ${
                          isProtectedFromBurn
                            ? "bg-[#11141C]/90 text-[#E8C568] border border-[#4E4224]"
                            : isBurnSelected
                            ? "bg-[#E04F5F] text-white"
                            : "bg-[#11141C]/85 text-[#D6DCE8] border border-[#2C3347]"
                        }`}
                      >
                        {isProtectedFromBurn ? (
                          <>
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            <span>{protectionLabel}</span>
                          </>
                        ) : isBurnSelected ? (
                          <>
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Burn</span>
                          </>
                        ) : (
                          <span>Select</span>
                        )}
                      </span>
                    )}
                  </button>
                </div>

                <div className="flex w-full max-w-[250px] flex-col gap-2 px-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[#F5F7FB]">
                        <span className="truncate">{card.alias || char.name}</span>
                        {card.dyeHex && (
                          <span
                            title={`Dyed ${card.dyeHex}`}
                            style={{ backgroundColor: card.dyeHex }}
                            className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/40"
                          />
                        )}
                        {isWishlisted && (
                          <Heart
                            className="h-3.5 w-3.5 shrink-0 fill-[#F05A76] text-[#F05A76]"
                            aria-label="Wishlisted"
                          />
                        )}
                      </div>
                      <p className="font-mono text-xs text-[#9AA3B5] tabular-nums">
                        <span className={og ? "text-[#FFE27A]" : "text-[#CFD6E3]"}>
                          {card.code}
                        </span>{" "}
                        ·{" "}
                        {char.limitedEdition?.hideStarsAndPrint ? (
                          <span className="text-[#F4CE70]">
                            {char.limitedEdition.editionLabel} · Limited
                          </span>
                        ) : (
                          <>
                            <span
                              className={
                                printTier === "gold"
                                  ? "text-[#F5C445]"
                                  : printTier === "silver"
                                  ? "text-[#DCE4F2]"
                                  : "text-[#9AA3B5]"
                              }
                            >
                              #{card.printNumber}
                            </span>{" "}
                            ·{" "}
                            <span
                              className={
                                card.stars === 5
                                  ? card.isNaturalMint
                                    ? "text-[#FFE27A]"
                                    : "text-[#B4B9F8]"
                                  : "text-[#C4CCDB]"
                              }
                            >
                              {card.stars}★ {getStarLabel(card.stars, card.isNaturalMint)}
                            </span>
                          </>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[#7D879D]">
                        {char.series} · Grabbed{" "}
                        {new Date(getCardGrabTimestamp(card)).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                      </p>
                    </div>

                    {!burnMode && (
                      <button
                        type="button"
                        data-testid={`lock-card-${card.code}`}
                        disabled={busyAction === `lock:${card.code}`}
                        onClick={() => void handleToggleLockClick(card)}
                        title={
                          card.isLocked
                            ? "Unlock card (allows burning, trading & selling)"
                            : "Lock card (protects from burning, trading & selling)"
                        }
                        aria-label={card.isLocked ? `Unlock ${card.code}` : `Lock ${card.code}`}
                        aria-pressed={Boolean(card.isLocked)}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                          card.isLocked
                            ? "border-[#5E4E24] bg-[#211B10] text-[#FFE27A] hover:border-[#FFE27A]"
                            : "border-[#252B3B] bg-[#141824] text-[#8F99AC] hover:border-[#E04F5F] hover:text-white"
                        }`}
                      >
                        {card.isLocked ? (
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>

                  {/* Card Tag Row */}
                  {!burnMode && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isEditingTag ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSaveTag(card.code, tagDraft.trim() || null);
                          }}
                          className="flex w-full items-center gap-1.5"
                        >
                          <input
                            type="text"
                            maxLength={16}
                            value={tagDraft}
                            onChange={(e) => setTagDraft(e.target.value)}
                            placeholder="fav, fs, work..."
                            aria-label={`Tag for ${card.code}`}
                            data-testid={`tag-input-${card.code}`}
                            className="min-h-[28px] min-w-0 flex-1 rounded border border-[#323A52] bg-[#0D1018] px-2 text-[11px] font-mono text-white focus-visible:outline-1 focus-visible:outline-[#E04F5F]"
                          />
                          <button
                            type="submit"
                            data-testid={`tag-save-${card.code}`}
                            disabled={busyAction === `tag:${card.code}`}
                            className="rounded bg-[#E04F5F] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTagCode(null);
                              setTagDraft("");
                            }}
                            aria-label="Cancel tag edit"
                            className="rounded border border-[#252B3B] bg-[#141824] px-1.5 py-1 text-[11px] text-[#9AA3B5] hover:text-white cursor-pointer"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            data-testid={`tag-edit-${card.code}`}
                            onClick={() => {
                              setEditingTagCode(card.code);
                              setTagDraft(card.tag ?? "");
                            }}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer ${
                              card.tag
                                ? "border-[#3A293C] bg-[#1C1422] text-[#E6B8FF] hover:border-[#C084FC]"
                                : "border-[#22283A] bg-[#121622] text-[#7D879D] hover:border-[#3A435C] hover:text-[#D6DCE8]"
                            }`}
                          >
                            <Tag className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>{card.tag ? `#${card.tag}` : "Add Tag"}</span>
                          </button>
                          {card.isListedOnMarket && (
                            <span className="rounded border border-[#4E4224] bg-[#1E1910] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FFE27A]">
                              On Market
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {burnMode ? (
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#A6B0C3] tabular-nums">
                      {card.isLocked ? (
                        <span className="text-[#E8C568]">Locked — unlock before burning</span>
                      ) : card.isListedOnMarket ? (
                        <span className="text-[#E8C568]">Listed on Market — cancel listing first</span>
                      ) : hasEquippedCosmetic ? (
                        <span className="text-[#E8C568]">Unbind cosmetics via Swap Orb first</span>
                      ) : (
                        <span>
                          Payout: +{cardBurnPayout.gold}g · +{cardBurnPayout.dustQty}{" "}
                          {ITEM_CATALOG_MAP[cardBurnPayout.dustSlug].shortName}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenWorkshop(card.code)}
                        aria-label={`Customize ${char.name} ${card.code}`}
                        className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-md border border-[#252B3B] bg-[#141824] px-2.5 py-1.5 text-xs font-medium text-[#D6DCE8] transition-colors hover:border-[#E04F5F] hover:text-white cursor-pointer"
                      >
                        <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Workshop</span>
                      </button>

                      {char.limitedEdition?.hideStarsAndPrint ? (
                        <span className="inline-flex min-h-[34px] flex-1 items-center justify-center rounded-md border border-[#472933] bg-[#1E1318] px-2 font-mono text-[11px] font-medium text-[#F4CE70]">
                          {char.limitedEdition.editionLabel}
                        </span>
                      ) : card.stars < 5 ? (
                        <button
                          type="button"
                          onClick={() => setPolishCardCode(card.code)}
                          aria-label={`Polish star tier for ${char.name} ${card.code}`}
                          className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-md border border-[#3B3322] bg-[#1D1912] px-2.5 py-1.5 text-xs font-semibold text-[#F5D378] transition-colors hover:border-[#E8C568] hover:text-white cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Polish ★</span>
                        </button>
                      ) : (
                        <span className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-md border border-[#2A2F3D] bg-[#12151E] px-2 text-[11px] font-mono font-medium text-[#FFE27A]">
                          <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span>{card.isNaturalMint ? "Natural 5★" : "Polished 5★"}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Sticky Multi-Select Burn Confirmation Bar */}
      {burnMode && validBurnSelection.length > 0 && (
        <div
          role="region"
          aria-label="Card burn payout summary"
          className="sticky bottom-4 z-10 flex flex-col gap-3 rounded-xl border border-[#6E2632] bg-[#1A1015]/95 p-4 shadow-2xl backdrop-blur-md sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white tabular-nums">
              Burn {validBurnSelection.length} card{validBurnSelection.length === 1 ? "" : "s"} —
              Guaranteed Payout:
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
              <span className="text-[#FFE27A]">+{burnPreview.gold} Gold</span>
              {burnPreview.inkEssence > 0 && (
                <span className="text-[#C2B8FF]">+{burnPreview.inkEssence} Ink Essence</span>
              )}
              {Object.entries(burnPreview.dust).map(([slug, qty]) => (
                <span key={slug} className="text-[#9EE7C2]">
                  +{qty} {ITEM_CATALOG_MAP[slug as keyof typeof ITEM_CATALOG_MAP].shortName}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedForBurn([]);
                setBurnConfirmTarget(null);
              }}
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#3B2630] bg-[#141017] px-3.5 py-2 text-xs font-medium text-[#D6DCE8] hover:text-white cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={busyAction === "burn"}
              onClick={() => setBurnConfirmTarget("selected")}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-60 cursor-pointer"
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Burn {validBurnSelection.length} Selected</span>
            </button>
          </div>
        </div>
      )}

      <ConfirmBurnModal
        open={burnConfirmTarget !== null}
        title={
          burnConfirmTarget === "quick_dupes"
            ? "Confirm Quick-Burn (1★–2★ Dupes)"
            : "Confirm Card Burn"
        }
        subtitle={
          burnConfirmTarget === "quick_dupes"
            ? `Permanently melt ${lowStarDupes.targets.length} unequipped 1★–2★ duplicate card${lowStarDupes.targets.length === 1 ? "" : "s"}? Your best copy of every character is protected.`
            : undefined
        }
        cards={burnConfirmTarget === "quick_dupes" ? lowStarDupes.targets : selectedBurnCards}
        payout={burnConfirmTarget === "quick_dupes" ? lowStarDupePayout : burnPreview}
        isBusy={busyAction === "burn"}
        onCancel={() => setBurnConfirmTarget(null)}
        onConfirm={() => {
          if (burnConfirmTarget === "quick_dupes") {
            void handleConfirmQuickBurnLowStarDupes();
          } else {
            void handleConfirmBurn();
          }
        }}
      />

      {/* Star Polishing Modal */}
      {polishCard && polishCost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="polish-modal-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#262D40] bg-[#11151F] p-5 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="polish-modal-title" className="text-lg font-bold text-[#F5F7FB]">
                  Polish Card Quality
                </h2>
                <p className="mt-0.5 text-xs text-[#9AA3B5]">
                  {getCharacterById(polishCard.characterId).name} · [{polishCard.code}] · #
                  {polishCard.printNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPolishCardCode(null)}
                aria-label="Close star polishing modal"
                className="rounded-lg p-1.5 text-[#9AA3B5] hover:bg-[#1B2130] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#22283A] bg-[#0D1018] px-4 py-3 text-sm">
              <div className="space-y-0.5">
                <span className="text-[11px] uppercase tracking-wider text-[#7F899E]">Current</span>
                <p className="font-mono font-semibold text-[#CFD6E3]">
                  {polishCard.stars}★ {getStarLabel(polishCard.stars, polishCard.isNaturalMint)}
                </p>
              </div>
              <span aria-hidden="true" className="font-mono text-[#E8C568]">
                →
              </span>
              <div className="space-y-0.5 text-right">
                <span className="text-[11px] uppercase tracking-wider text-[#E8C568]">Next</span>
                <p className="font-mono font-semibold text-[#FFE27A]">
                  {polishCost.toStars}★ {getStarLabel(polishCost.toStars, false)}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#D6DCE8]">Required Materials</p>
              <div className="space-y-1.5 rounded-xl border border-[#1E2434] bg-[#0D1018] p-3 text-xs font-mono tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[#9AA3B5]">Gold</span>
                  <span
                    className={
                      state.inventory.gold >= polishCost.gold ? "text-[#7CE0A6]" : "text-[#FF8A96]"
                    }
                  >
                    {state.inventory.gold} / {polishCost.gold}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9AA3B5]">
                    {ITEM_CATALOG_MAP[polishCost.dustSlug].name}
                  </span>
                  <span
                    className={
                      state.inventory[polishCost.dustSlug] >= polishCost.dustQty
                        ? "text-[#7CE0A6]"
                        : "text-[#FF8A96]"
                    }
                  >
                    {state.inventory[polishCost.dustSlug]} / {polishCost.dustQty}
                  </span>
                </div>
                {polishCost.inkEssence > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#9AA3B5]">Ink / Essence</span>
                    <span
                      className={
                        state.inventory.ink_essence >= polishCost.inkEssence
                          ? "text-[#7CE0A6]"
                          : "text-[#FF8A96]"
                      }
                    >
                      {state.inventory.ink_essence} / {polishCost.inkEssence}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-[#8F99AC]">
              Upgraded cards advance cleanly to{" "}
              <strong className="text-[#D6DCE8]">Polished Mint</strong> at 5★. The{" "}
              <strong className="text-[#FFE27A]">Natural Mint</strong> distinction is permanently
              reserved for cards pulled organically at 5★.
            </p>

            {(() => {
              const canPolish =
                state.inventory.gold >= polishCost.gold &&
                state.inventory[polishCost.dustSlug] >= polishCost.dustQty &&
                state.inventory.ink_essence >= polishCost.inkEssence;

              return (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPolishCardCode(null)}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center rounded-lg border border-[#252B3B] bg-[#141824] px-4 py-2 text-xs font-medium text-[#D6DCE8] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!canPolish || busyAction === `upgrade:${polishCard.code}`}
                    onClick={() => void handleConfirmPolish()}
                    className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                      canPolish
                        ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                        : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {busyAction === `upgrade:${polishCard.code}`
                        ? "Polishing..."
                        : canPolish
                        ? `Polish to ${polishCost.toStars}★`
                        : "Need More Materials"}
                    </span>
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}

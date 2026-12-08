import { ArrowDownWideNarrow, Heart, Sliders } from "lucide-react";
import { useState } from "react";
import { getCharacterById } from "../data/characters";
import { isOgCode } from "../engine/codes";
import {
  type CollectionFilter,
  type GachaState,
  type SortMode,
  filterAndSortCards,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
} from "../engine/gacha";
import { PixelCardCanvas } from "./PixelCardCanvas";

interface CollectionViewProps {
  state: GachaState;
  onOpenWorkshop: (cardCode: string) => void;
  onGoToDrop: () => void;
}

const FILTER_OPTIONS: { id: CollectionFilter; label: string }[] = [
  { id: "all", label: "All Cards" },
  { id: "og", label: "OG 3-Char" },
  { id: "low_print", label: "Low Print (#1–#9)" },
  { id: "mint", label: "5★ Mint" },
  { id: "wishlisted", label: "Wishlisted" },
];

export function CollectionView({ state, onOpenWorkshop, onGoToDrop }: CollectionViewProps) {
  const [filter, setFilter] = useState<CollectionFilter>("all");
  const [sort, setSort] = useState<SortMode>("newest");

  const visibleCards = filterAndSortCards(
    state.cards,
    filter,
    sort,
    state.wishlistedCharacterIds
  );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Collection
          </h1>
          <p className="text-sm text-[#9AA3B5] tabular-nums">
            {visibleCards.length} of {state.cards.length} cards shown · Click any card to customize
            in Workshop
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Filter collection"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#12151E] p-1 border border-[#1E2330]"
          >
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                aria-pressed={filter === opt.id}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === opt.id
                    ? "bg-[#23293A] text-white"
                    : "text-[#9AA3B5] hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#9AA3B5]">
            <ArrowDownWideNarrow className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">Sort cards</span>
            <select
              aria-label="Sort collection"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#12151E] px-3 py-1.5 text-xs font-medium text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F]"
            >
              <option value="newest">Newest Pulled</option>
              <option value="print_asc">Print # (Lowest)</option>
              <option value="stars_desc">Stars (Highest)</option>
              <option value="code_asc">Code (Shortest / A–Z)</option>
              <option value="wishlist_desc">Wishlists (Highest)</option>
            </select>
          </label>
        </div>
      </section>

      {visibleCards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-16 text-center">
          <h2 className="text-base font-semibold text-[#F5F7FB]">No matching cards</h2>
          <p className="mt-1 text-sm text-[#8F99AC]">
            {state.cards.length === 0
              ? "Run a drop to collect your first full-art cards."
              : "Try switching filters or pulling more cards."}
          </p>
          <button
            type="button"
            onClick={state.cards.length === 0 ? onGoToDrop : () => setFilter("all")}
            className="mt-4 inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#E04F5F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
          >
            {state.cards.length === 0 ? "Go to Drop Screen" : "Show All Cards"}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleCards.map((card) => {
            const char = getCharacterById(card.characterId);
            const wlCount = getWishlistCount(char, state.wishlistedCharacterIds);
            const isWishlisted = state.wishlistedCharacterIds.includes(char.id);
            const printTier = getPrintTier(card.printNumber);
            const og = isOgCode(card.code);

            return (
              <article key={card.code} className="flex flex-col items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenWorkshop(card.code)}
                  className="group relative transition-transform duration-150 hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E04F5F] cursor-pointer"
                  aria-label={`Open ${char.name} (${card.code}) in Cosmetic Workshop`}
                >
                  <PixelCardCanvas
                    card={card}
                    wishlistCount={wlCount}
                    isWishlisted={isWishlisted}
                    size="sm"
                    animate={card.cosmetics.aura !== "none" || card.stars === 5}
                  />
                </button>

                <div className="flex w-full max-w-[250px] items-center justify-between gap-2 px-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-[#F5F7FB]">
                      <span className="truncate">{char.name}</span>
                      {isWishlisted && (
                        <Heart
                          className="h-3.5 w-3.5 shrink-0 fill-[#F05A76] text-[#F05A76]"
                          aria-label="Wishlisted"
                        />
                      )}
                    </div>
                    <p className="font-mono text-xs text-[#9AA3B5] tabular-nums">
                      <span className={og ? "text-[#FFE27A]" : "text-[#CFD6E3]"}>{card.code}</span>{" "}
                      ·{" "}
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
                      · {card.stars}★ {getStarLabel(card.stars)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenWorkshop(card.code)}
                    aria-label={`Customize ${char.name} ${card.code}`}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md border border-[#252B3B] bg-[#141824] px-2.5 py-1.5 text-xs font-medium text-[#D6DCE8] transition-colors hover:border-[#E04F5F] hover:text-white cursor-pointer"
                  >
                    <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

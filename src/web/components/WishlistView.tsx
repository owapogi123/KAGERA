import { Heart } from "lucide-react";
import { CHARACTERS } from "../data/characters";
import { type GachaState, getPrintTier, getWishlistCount } from "../engine/gacha";
import { PixelAvatarCanvas } from "./PixelCardCanvas";

interface WishlistViewProps {
  state: GachaState;
  onToggleWishlist: (characterId: string) => void;
}

export function WishlistView({ state, onToggleWishlist }: WishlistViewProps) {
  const sortedChars = [...CHARACTERS].sort((a, b) => {
    const wlB = getWishlistCount(b.id, state.wishlistCounts);
    const wlA = getWishlistCount(a.id, state.wishlistCounts);
    return wlB - wlA || a.name.localeCompare(b.name);
  });

  return (
    <div className="flex flex-col gap-6">
      <section className="space-y-1 border-b border-[#1E2330] pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
          Character Roster &amp; Wishlists
        </h1>
        <p className="text-sm text-[#9AA3B5] tabular-nums">
          {state.wishlistedCharacterIds.length} wishlisted · Wishlisted characters highlight in
          drops and show live heart counts on cards
        </p>
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sortedChars.map((char) => {
          const isWished = state.wishlistedCharacterIds.includes(char.id);
          const wlCount = getWishlistCount(char.id, state.wishlistCounts);
          const printed = state.printCounters[char.id] ?? 0;
          const nextPrint = printed + 1;
          const nextTier = getPrintTier(nextPrint);

          return (
            <article
              key={char.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <PixelAvatarCanvas
                  characterId={char.id}
                  rosterArtUrls={state.rosterArtUrls}
                  rosterArtCrops={state.rosterArtCrops}
                  size={56}
                />
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[#F5F7FB]">{char.name}</h2>
                  <p className="truncate text-xs text-[#8F99AC]">{char.series}</p>
                  <p className="mt-1 font-mono text-xs text-[#A5AEBF] tabular-nums">
                    Next{" "}
                    <span
                      className={
                        nextTier === "gold"
                          ? "text-[#F5C445]"
                          : nextTier === "silver"
                          ? "text-[#DCE4F2]"
                          : "text-[#9AA3B5]"
                      }
                    >
                      #{nextPrint}
                    </span>{" "}
                    · ♥ {wlCount}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onToggleWishlist(char.id)}
                aria-pressed={isWished}
                aria-label={
                  isWished
                    ? `Remove ${char.name} from wishlist`
                    : `Add ${char.name} to wishlist`
                }
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] whitespace-nowrap cursor-pointer ${
                  isWished
                    ? "border-[#E04F5F] bg-[#28131B] text-[#FF99A8]"
                    : "border-[#252B3B] bg-[#161A26] text-[#CBD2DF] hover:border-[#495572] hover:text-white"
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${isWished ? "fill-[#E04F5F] text-[#E04F5F]" : ""}`}
                  aria-hidden="true"
                />
                <span>{isWished ? "Wishlisted" : "Wishlist"}</span>
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}

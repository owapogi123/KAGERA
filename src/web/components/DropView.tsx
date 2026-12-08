import { Check, FastForward, Heart, Sliders, Sparkles, Volume2, VolumeX } from "lucide-react";
import { getCharacterById } from "../data/characters";
import { OG_CODE_THRESHOLD, isOgCode } from "../engine/codes";
import {
  type ActiveDropSlot,
  type GachaState,
  SINGLE_PULL_COST,
  TRIPLE_DROP_COST,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
} from "../engine/gacha";
import { PixelCardCanvas } from "./PixelCardCanvas";

interface DropViewProps {
  state: GachaState;
  errorMessage: string | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onSinglePull: () => void;
  onThreeCardDrop: () => void;
  onClaimSlot: (slotIndex: number) => void;
  onOpenWorkshop: (cardCode: string) => void;
  onBoostPrints: (delta: number) => void;
}

export function DropView({
  state,
  errorMessage,
  soundEnabled,
  onToggleSound,
  onSinglePull,
  onThreeCardDrop,
  onClaimSlot,
  onOpenWorkshop,
  onBoostPrints,
}: DropViewProps) {
  const ogRemaining = Math.max(0, OG_CODE_THRESHOLD - state.totalDropsIssued);
  const activeSlots: ActiveDropSlot[] = state.activeDrop ?? [];
  const isSinglePreview = activeSlots.length === 1;

  return (
    <div className="flex flex-col gap-8">
      {/* Workspace Action & Economy Bar */}
      <section
        aria-label="Drop controls"
        className="flex flex-col gap-5 border-b border-[#1E2330] pb-6 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Full-Art Card Drop
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#9AA3B5]">
            <span>
              Gems:{" "}
              <strong className="font-mono font-semibold text-[#F5F7FB] tabular-nums">
                {state.gems}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Collection:{" "}
              <strong className="font-mono font-semibold text-[#F5F7FB] tabular-nums">
                {state.cards.length}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs text-[#E8C568] tabular-nums">
              {ogRemaining > 0
                ? `${ogRemaining} OG 3-char codes left`
                : "4-char code era active"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onThreeCardDrop}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EE5D6D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>3-Card Drop ({TRIPLE_DROP_COST} Gems)</span>
          </button>

          <button
            type="button"
            onClick={onSinglePull}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#2B3245] bg-[#151924] px-4 py-2.5 text-sm font-semibold text-[#EEF1F6] transition-colors hover:border-[#495572] hover:bg-[#1B2030] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>1x Pull ({SINGLE_PULL_COST} Gems)</span>
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? "Mute retro sound effects" : "Enable retro sound effects"}
            aria-pressed={soundEnabled}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#252B3B] bg-[#12151E] px-3 text-[#A6B0C3] transition-colors hover:border-[#3F4963] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-[#6E2632] bg-[#241117] px-4 py-3 text-sm text-[#FFB5BE]"
        >
          {errorMessage}
        </div>
      )}

      {/* Active Drop Stage */}
      {activeSlots.length === 0 ? (
        <section
          aria-label="Drop stage"
          className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-12 text-center"
        >
          <div className="mb-6 flex flex-wrap items-center justify-center gap-6">
            {state.cards.slice(0, 3).map((sample) => {
              const char = getCharacterById(sample.characterId);
              const wlCount = getWishlistCount(char, state.wishlistedCharacterIds);
              const wished = state.wishlistedCharacterIds.includes(char.id);
              return (
                <button
                  key={sample.code}
                  type="button"
                  onClick={() => onOpenWorkshop(sample.code)}
                  className="group flex flex-col items-center gap-2 transition-transform duration-150 hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E04F5F] cursor-pointer"
                  aria-label={`Customize ${char.name} (${sample.code}) in Workshop`}
                >
                  <PixelCardCanvas
                    card={sample}
                    wishlistCount={wlCount}
                    isWishlisted={wished}
                    size="md"
                  />
                  <span className="font-mono text-xs text-[#9AA3B5] group-hover:text-white">
                    {sample.code} · #{sample.printNumber} · {sample.stars}★
                  </span>
                </button>
              );
            })}
          </div>
          <h2 className="text-lg font-semibold text-[#F5F7FB]">
            Drop 3 cards or click any starter card to customize
          </h2>
          <p className="mt-1.5 max-w-xl text-sm text-[#8F99AC]">
            Early pulls mint scarce 3-character OG codes and low-print gold stamps (#1–#9). Claim
            your pick from a 3-card drop, then open the Workshop to test minimalist frames, color
            morphs, subtle auras, or your own 2D illustrations.
          </p>
        </section>
      ) : (
        <section aria-label="Active drop results" className="space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-[#F5F7FB]">
              {isSinglePreview ? "1x Pull Result" : "3-Card Drop — Choose Cards to Claim"}
            </h2>
            <p className="text-xs text-[#8F99AC]">
              {isSinglePreview
                ? "Automatically added to your collection"
                : "Click Claim on any card below to save it to your collection"}
            </p>
          </div>

          <div
            className={`grid gap-8 ${
              isSinglePreview
                ? "grid-cols-1 place-items-center"
                : "grid-cols-1 place-items-center md:grid-cols-3"
            }`}
          >
            {activeSlots.map((slot) => {
              const { card, claimed, slotIndex } = slot;
              const char = getCharacterById(card.characterId);
              const wlCount = getWishlistCount(char, state.wishlistedCharacterIds);
              const isWishlisted = state.wishlistedCharacterIds.includes(char.id);
              const printTier = getPrintTier(card.printNumber);
              const og = isOgCode(card.code);

              return (
                <article
                  key={`${card.code}-${slotIndex}`}
                  className="flex flex-col items-center gap-4"
                >
                  <div className="relative">
                    <PixelCardCanvas
                      card={card}
                      wishlistCount={wlCount}
                      isWishlisted={isWishlisted}
                      size="md"
                    />
                  </div>

                  {/* Clean Unboxed Card Metadata */}
                  <div className="flex flex-col items-center gap-1 text-center">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F5F7FB]">
                      <span>{char.name}</span>
                      {isWishlisted && (
                        <Heart
                          className="h-3.5 w-3.5 fill-[#F05A76] text-[#F05A76]"
                          aria-label="Wishlisted character"
                        />
                      )}
                    </div>
                    <p className="font-mono text-xs text-[#9AA3B5] tabular-nums">
                      <span className={og ? "text-[#FFE27A]" : "text-[#CFD6E3]"}>
                        [{card.code}]
                      </span>
                      {og ? " OG" : ""} ·{" "}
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
                      · {card.stars}★ {getStarLabel(card.stars)} · ♥ {wlCount}
                    </p>
                  </div>

                  {/* Interactive Claim / Customize Action */}
                  <div className="flex w-full max-w-[288px] items-center gap-2">
                    {!claimed ? (
                      <button
                        type="button"
                        onClick={() => onClaimSlot(slotIndex)}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#EE5D6D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer"
                      >
                        <span>Claim Card #{slotIndex + 1}</span>
                      </button>
                    ) : (
                      <>
                        <span className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#28352E] bg-[#131F19] px-3 py-2 text-sm font-medium text-[#7CE0A6]">
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span>Claimed</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenWorkshop(card.code)}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#2C3347] bg-[#161A26] px-3 py-2 text-sm font-semibold text-[#F5F7FB] transition-colors hover:border-[#E04F5F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] whitespace-nowrap cursor-pointer"
                        >
                          <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Customize</span>
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Compact Print-Tier Sandbox Utility */}
      <section
        aria-label="Economy test controls"
        className="flex flex-wrap items-center justify-between gap-4 border-t border-[#1E2330] pt-5 text-xs text-[#8F99AC]"
      >
        <p>
          Test Print Tiers: Gold stamps appear on prints #1–#9, Silver Chrome on #10–#99, and
          Standard on #100+.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onBoostPrints(10)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#252B3B] bg-[#12151E] px-3 py-1.5 font-mono text-xs font-medium text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white whitespace-nowrap cursor-pointer"
          >
            <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Simulate +10 Prints</span>
          </button>
          <button
            type="button"
            onClick={() => onBoostPrints(100)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#252B3B] bg-[#12151E] px-3 py-1.5 font-mono text-xs font-medium text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white whitespace-nowrap cursor-pointer"
          >
            <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Simulate +100 Prints</span>
          </button>
        </div>
      </section>
    </div>
  );
}

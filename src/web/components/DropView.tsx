import {
  Check,
  Clock,
  Gift,
  Heart,
  Sliders,
  Sparkles,
  Ticket,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  KAGERA_DEC_2026_ID,
  getCharacterById,
  isLimitedEditionActive,
} from "../data/characters";
import { OG_CODE_THRESHOLD, isOgCode } from "../engine/codes";
import {
  DAILY_COOLDOWN_MS,
  DROP_COOLDOWN_MS,
  GRAB_COOLDOWN_MS,
  SINGLE_PULL_TICKET_COST,
  formatCountdown,
} from "../engine/economy";
import {
  type ActiveDropSlot,
  type GachaState,
  type OwnedCard,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
} from "../engine/gacha";
import { PixelCardCanvas } from "./PixelCardCanvas";

const PREVIEW_LIMITED_DEC_2026_CARD: OwnedCard = {
  code: "kgr",
  characterId: KAGERA_DEC_2026_ID,
  printNumber: 1,
  stars: 5,
  isNaturalMint: true,
  droppedAt: Date.UTC(2026, 11, 1),
  frameInstanceId: null,
  auraInstanceId: null,
  cosmetics: {
    frame: "common_silver",
    morph: "default_silver",
    aura: "none",
    artFinish: "raw_original",
  },
};

interface DropViewProps {
  state: GachaState;
  serverTimeOffsetMs: number;
  errorMessage: string | null;
  busyAction: string | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onSinglePull: () => Promise<void>;
  onThreeCardDrop: (useDropPass: boolean) => Promise<void>;
  onClaimSlot: (slotIndex: number) => Promise<void>;
  onClaimLimitedCard: () => Promise<void>;
  onOpenWorkshop: (cardCode: string) => void;
  onGoToInventory: () => void;
  onGoToShop: () => void;
}

export function DropView({
  state,
  serverTimeOffsetMs,
  errorMessage,
  busyAction,
  soundEnabled,
  onToggleSound,
  onSinglePull,
  onThreeCardDrop,
  onClaimSlot,
  onClaimLimitedCard,
  onOpenWorkshop,
  onGoToInventory,
  onGoToShop,
}: DropViewProps) {
  const [tickNow, setTickNow] = useState(() => Date.now() + serverTimeOffsetMs);

  useEffect(() => {
    setTickNow(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => {
      setTickNow(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverTimeOffsetMs]);

  const ogRemaining = Math.max(0, OG_CODE_THRESHOLD - state.totalDropsIssued);
  const activeSlots: ActiveDropSlot[] = state.activeDrop ?? [];
  const isSinglePreview = activeSlots.length === 1;

  const dropCooldownMs =
    state.lastDropAt !== null
      ? Math.max(0, state.lastDropAt + DROP_COOLDOWN_MS - tickNow)
      : 0;
  const dropReady = dropCooldownMs === 0;

  const grabCooldownMs =
    state.lastGrabAt !== null
      ? Math.max(0, state.lastGrabAt + GRAB_COOLDOWN_MS - tickNow)
      : 0;
  const grabReady = grabCooldownMs === 0;

  const dailyReady =
    state.lastDailyAt === null || state.lastDailyAt + DAILY_COOLDOWN_MS <= tickNow;

  const charmRemainingMs =
    state.wishlistCharmUntil !== null
      ? Math.max(0, state.wishlistCharmUntil - tickNow)
      : 0;
  const charmActive = charmRemainingMs > 0;

  const dropPasses = state.inventory.drop_pass;
  const tickets = state.inventory.tickets;

  const limitedChar = getCharacterById(KAGERA_DEC_2026_ID);
  const limitedActive = isLimitedEditionActive(limitedChar, tickNow);
  const limitedAlreadyClaimed = (state.claimedLimitedIds ?? []).includes(KAGERA_DEC_2026_ID);
  const ownedLimitedCard = state.cards.find((c) => c.characterId === KAGERA_DEC_2026_ID) ?? null;
  const limitedDisplayCard = ownedLimitedCard ?? PREVIEW_LIMITED_DEC_2026_CARD;

  return (
    <div className="flex flex-col gap-8">
      {/* Workspace Action & Real Economy Bar */}
      <section
        aria-label="Drop controls"
        className="flex flex-col gap-5 border-b border-[#1E2330] pb-6 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
              Full-Art Card Drop
            </h1>
            {charmActive && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#5B2435] bg-[#26121A] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#FF99A8] tabular-nums">
                <Heart className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Wishlist Charm 3× · {formatCountdown(charmRemainingMs)}</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#9AA3B5]">
            <span>
              Gold:{" "}
              <strong className="font-mono font-semibold text-[#FFE27A] tabular-nums">
                {state.inventory.gold.toLocaleString()}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Tickets:{" "}
              <strong className="font-mono font-semibold text-[#62C8F5] tabular-nums">
                {tickets}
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
          {dropReady ? (
            <button
              type="button"
              disabled={busyAction === "triple_drop"}
              onClick={() => void onThreeCardDrop(false)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{busyAction === "triple_drop" ? "Dropping..." : "Free 3-Card Drop"}</span>
            </button>
          ) : dropPasses > 0 ? (
            <button
              type="button"
              disabled={busyAction === "triple_drop"}
              onClick={() => void onThreeCardDrop(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Use Drop Pass ({dropPasses} owned)</span>
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-4 py-2.5 font-mono text-xs font-medium text-[#9AA3B5] tabular-nums whitespace-nowrap shrink-0 cursor-not-allowed"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>Next Drop in {formatCountdown(dropCooldownMs)}</span>
            </button>
          )}

          <button
            type="button"
            disabled={tickets < SINGLE_PULL_TICKET_COST || busyAction === "single_pull"}
            onClick={() => void onSinglePull()}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tickets >= SINGLE_PULL_TICKET_COST
                ? "border-[#2B3245] bg-[#151924] text-[#EEF1F6] hover:border-[#495572] hover:bg-[#1B2030] cursor-pointer"
                : "border-[#202533] bg-[#0F121A] text-[#697388] cursor-not-allowed"
            }`}
          >
            <Ticket className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
            <span>
              {busyAction === "single_pull"
                ? "Pulling..."
                : `1x Pull (${SINGLE_PULL_TICKET_COST} Ticket)`}
            </span>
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
          {state.cards.length > 0 ? (
            <>
              <div className="mb-6 flex flex-wrap items-center justify-center gap-6">
                {state.cards.slice(0, 3).map((sample) => {
                  const char = getCharacterById(sample.characterId);
                  const wlCount = getWishlistCount(char.id, state.wishlistCounts);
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
                        rosterArtUrls={state.rosterArtUrls}
                        rosterArtCrops={state.rosterArtCrops}
                        size="md"
                      />
                      <span className="font-mono text-xs text-[#9AA3B5] group-hover:text-white">
                        {char.limitedEdition?.hideStarsAndPrint
                          ? `${sample.code} · ${char.limitedEdition.editionLabel} · Limited`
                          : `${sample.code} · #${sample.printNumber} · ${sample.stars}★`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <h2 className="text-lg font-semibold text-[#F5F7FB]">
                Ready for your next Drop or Workshop session
              </h2>
              <p className="mt-1.5 max-w-xl text-sm text-[#8F99AC]">
                Run a Free 3-Card Drop when your timer is ready, spend Tickets for instant 1x pulls,
                or burn duplicates in Collection for Gold and Dust to unlock Morph Vials and Star Upgrades.
              </p>
            </>
          ) : (
            <div className="max-w-lg space-y-4 py-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#3B2630] bg-[#211319]">
                <Sparkles className="h-6 w-6 text-[#E04F5F]" aria-hidden="true" />
              </div>
              <h2 className="text-xl font-bold text-[#F5F7FB]">
                Fresh Collector Ledger — Zero Starting Cards
              </h2>
              <p className="text-sm leading-relaxed text-[#9AA3B5]">
                Every card, currency, material, and cosmetic in KAGERA is earned through real
                gameplay and persisted to SQLite. Start by running your first Free 3-Card Drop or
                claiming your 24-hour Daily Stipend in Inventory.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {dropReady && (
                  <button
                    type="button"
                    disabled={busyAction === "triple_drop"}
                    onClick={() => void onThreeCardDrop(false)}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Run First Free 3-Card Drop</span>
                  </button>
                )}
                {dailyReady && (
                  <button
                    type="button"
                    onClick={onGoToInventory}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#2C3347] bg-[#161A26] px-4 py-2 text-xs font-semibold text-[#EEF1F6] hover:border-[#E04F5F] cursor-pointer"
                  >
                    <Gift className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
                    <span>Claim Daily in Inventory</span>
                  </button>
                )}
              </div>
            </div>
          )}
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
                : "Claim cards below to save them to your SQLite collection"}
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
              const wlCount = getWishlistCount(char.id, state.wishlistCounts);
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
                      rosterArtUrls={state.rosterArtUrls}
                      rosterArtCrops={state.rosterArtCrops}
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
                      · {card.stars}★ {getStarLabel(card.stars, card.isNaturalMint)} · ♥ {wlCount}
                    </p>
                  </div>

                  {/* Interactive Claim / Customize Action */}
                  <div className="flex w-full max-w-[288px] items-center gap-2">
                    {!claimed ? (
                      <button
                        type="button"
                        disabled={busyAction === `claim:${slotIndex}` || !grabReady}
                        onClick={() => void onClaimSlot(slotIndex)}
                        className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] ${
                          grabReady
                            ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] disabled:opacity-60 cursor-pointer"
                            : "border border-[#252B3B] bg-[#12151E] font-mono text-xs text-[#9AA3B5] tabular-nums cursor-not-allowed"
                        }`}
                      >
                        {!grabReady && <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
                        <span>
                          {busyAction === `claim:${slotIndex}`
                            ? "Claiming..."
                            : !grabReady
                              ? `Grab in ${formatCountdown(grabCooldownMs)}`
                              : `Claim Card #${slotIndex + 1}`}
                        </span>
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
                          <span>Workshop</span>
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

      {/* December 2026 Limited Time Edition Showcase */}
      <section
        aria-label="December 2026 Limited Edition Event"
        data-testid="limited-event-showcase"
        className="grid grid-cols-1 items-center gap-6 rounded-xl border border-[#3C222A] bg-gradient-to-br from-[#161119] via-[#11131B] to-[#171216] p-6 md:grid-cols-[auto_1fr]"
      >
        <div className="flex justify-center">
          <PixelCardCanvas
            card={limitedDisplayCard}
            wishlistCount={getWishlistCount(limitedChar.id, state.wishlistCounts)}
            isWishlisted={state.wishlistedCharacterIds.includes(limitedChar.id)}
            rosterArtUrls={state.rosterArtUrls}
            rosterArtCrops={state.rosterArtCrops}
            size="sm"
          />
        </div>

        <div className="flex flex-col items-start gap-3">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-widest">
            <span className="text-[#F4CE70]">Limited Time Edition</span>
            <span aria-hidden="true" className="text-[#4B3741]">
              ·
            </span>
            <span className="text-[#E04F5F]">
              {limitedChar.limitedEdition?.editionLabel ?? "December 2026"}
            </span>
          </div>

          <h2 className="text-xl font-bold tracking-tight text-[#F5F7FB] sm:text-2xl">
            {limitedChar.name} — {limitedChar.limitedEdition?.editionLabel ?? "December 2026"} Card
          </h2>

          <p className="max-w-2xl text-sm leading-relaxed text-[#A3ACBE]">
            Commemorative full-art KAGERA edition available strictly during{" "}
            <strong className="font-semibold text-[#F4CE70]">December 2026</strong>. Issued with no
            star rating and no print number — strictly 1 claim per collector across Web and Discord.
          </p>

          <p className="font-mono text-xs text-[#8E98AE]">
            Discord: <span className="text-[#E8EDF7]">k!event</span> ·{" "}
            <span className="text-[#E8EDF7]">k!dec2026</span> ·{" "}
            <span className="text-[#E8EDF7]">/event</span>
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {limitedAlreadyClaimed ? (
              <>
                <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#28352E] bg-[#131F19] px-4 py-2 text-xs font-semibold text-[#7CE0A6]">
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>
                    Claimed{ownedLimitedCard ? ` · [${ownedLimitedCard.code}]` : " (1 per collector)"}
                  </span>
                </span>
                {ownedLimitedCard && (
                  <button
                    type="button"
                    onClick={() => onOpenWorkshop(ownedLimitedCard.code)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#2C3347] bg-[#161A26] px-4 py-2 text-xs font-semibold text-[#F5F7FB] transition-colors hover:border-[#E04F5F] cursor-pointer"
                  >
                    <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open in Workshop</span>
                  </button>
                )}
              </>
            ) : limitedActive ? (
              <button
                type="button"
                data-testid="claim-limited-dec2026-btn"
                disabled={busyAction === "claim_limited"}
                onClick={() => void onClaimLimitedCard()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] whitespace-nowrap cursor-pointer"
              >
                <Gift className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busyAction === "claim_limited"
                    ? "Claiming..."
                    : "Claim December 2026 Limited Card"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-4 py-2 text-xs font-medium text-[#8F99AC] cursor-not-allowed"
              >
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Available December 2026 Only</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Honest Economy Progression Hint */}
      <section
        aria-label="Economy progression guide"
        className="flex flex-wrap items-center justify-between gap-4 border-t border-[#1E2330] pt-5 text-xs text-[#8F99AC]"
      >
        <p>
          Low prints #1–#9 carry Gold stamps and yield bonus Gold &amp; Star Dust when burned. Need
          more pulls? Vote every 12h in Inventory for Drop Tickets or buy a Drop Pass in the Shop.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGoToInventory}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#252B3B] bg-[#12151E] px-3 py-1.5 text-xs font-medium text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white whitespace-nowrap cursor-pointer"
          >
            <span>Inventory &amp; Daily</span>
          </button>
          <button
            type="button"
            onClick={onGoToShop}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#252B3B] bg-[#12151E] px-3 py-1.5 text-xs font-medium text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white whitespace-nowrap cursor-pointer"
          >
            <span>Shop &amp; Boosters</span>
          </button>
        </div>
      </section>
    </div>
  );
}

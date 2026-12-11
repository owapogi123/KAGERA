import {
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Flame,
  Frame,
  Gift,
  Heart,
  Package,
  ShoppingBag,
  Sliders,
  Sparkles,
  Ticket,
  Trophy,
  Wand2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AURAS, FRAMES } from "../data/cosmetics";
import {
  type AggregatedBurnPayout,
  DAILY_COOLDOWN_MS,
  DAILY_REWARD,
  DAILY_STREAK_BONUS_TIERS,
  type DailyStipendPayout,
  ITEM_CATALOG,
  ITEM_CATALOG_MAP,
  type ItemCatalogEntry,
  MONTHLY_BADGE_SHEET_PATH,
  MONTHLY_MAX_MILESTONE_DAYS,
  MONTHLY_PRIZE_TIERS,
  type MonthlyPrizeTierDef,
  type MonthlyPrizeTierId,
  VOTE_COOLDOWN_MS,
  VOTE_REWARD,
  calculateDailyStipendPayout,
  calculateMultiBurnPayout,
  computeEffectiveDailyStreak,
  computeEffectiveMonthlyProgress,
  computeNextDailyStreak,
  formatCountdown,
  formatMonthLabel,
  formatMonthResetCountdown,
  formatMonthlyRewardSummary,
  formatStreakMultiplier,
  getDailyStreakBonusTier,
  getDailyStreakWindowRemainingMs,
  getMonthEndTimestampMs,
  getNextMonthlyMilestone,
} from "../engine/economy";
import { type GachaState, selectLowStarDuplicateBurnTargets } from "../engine/gacha";
import { ConfirmBurnModal } from "./ConfirmBurnModal";

export interface DailyClaimFeedback {
  streakPayout: DailyStipendPayout;
  unlockedMonthlyTiers: MonthlyPrizeTierDef[];
}

interface InventoryViewProps {
  state: GachaState;
  serverTimeOffsetMs: number;
  busyAction: string | null;
  onClaimDaily: () => Promise<DailyClaimFeedback | null>;
  onClaimVote: () => Promise<{ ticketsGranted: number; votesCount: number } | null>;
  onActivateWishlistCharm: () => Promise<void>;
  onBurnCards: (cardCodes: string[]) => Promise<AggregatedBurnPayout | null>;
  onOpenWorkshop: (cardCode: string) => void;
  onGoToShop: () => void;
  onGoToDrop: () => void;
}

const FRAME_NAME_MAP = Object.fromEntries(FRAMES.map((f) => [f.id, f.name]));
const AURA_NAME_MAP = Object.fromEntries(AURAS.map((a) => [a.id, a.name]));

const MONTHLY_BADGE_CROP_CLASS: Record<MonthlyPrizeTierId, string> = {
  master: "w-[300px] h-[153px] -left-[81px] -top-[84px]",
  supreme: "w-[280px] h-[142px] -left-[141px] -top-[76px]",
  extra_supreme: "w-[252px] h-[128px] -left-[185px] -top-[64px]",
};

const MONTHLY_TIER_ACCENT_CLASS: Record<
  MonthlyPrizeTierId,
  { unlockedCard: string; unlockedText: string; badgeRing: string }
> = {
  master: {
    unlockedCard: "border-[#5D4390] bg-[#19142A]",
    unlockedText: "text-[#C99BFF]",
    badgeRing: "border-[#5D4390]",
  },
  supreme: {
    unlockedCard: "border-[#7F3D43] bg-[#21151B]",
    unlockedText: "text-[#F8A377]",
    badgeRing: "border-[#7F3D43]",
  },
  extra_supreme: {
    unlockedCard: "border-[#8A6932] bg-[#231B14]",
    unlockedText: "text-[#F5D378]",
    badgeRing: "border-[#8A6932]",
  },
};

export function InventoryView({
  state,
  serverTimeOffsetMs,
  busyAction,
  onClaimDaily,
  onClaimVote,
  onActivateWishlistCharm,
  onBurnCards,
  onOpenWorkshop,
  onGoToShop,
  onGoToDrop,
}: InventoryViewProps) {
  const [tickNow, setTickNow] = useState(() => Date.now() + serverTimeOffsetMs);
  const [burnNotice, setBurnNotice] = useState<string | null>(null);
  const [dailyNotice, setDailyNotice] = useState<DailyClaimFeedback | null>(null);
  const [voteNotice, setVoteNotice] = useState<string | null>(null);
  const [confirmQuickBurnOpen, setConfirmQuickBurnOpen] = useState(false);

  const handleClaimDailyClick = async () => {
    const res = await onClaimDaily();
    if (res) {
      setDailyNotice(res);
    }
  };

  const handleClaimVoteClick = async () => {
    const res = await onClaimVote();
    if (res) {
      setVoteNotice(
        `Vote recorded (#${res.votesCount})! Claimed +${res.ticketsGranted} Drop Ticket. Next vote unlocks in 12 hours.`
      );
    }
  };

  const lowStarDupes = useMemo(
    () => selectLowStarDuplicateBurnTargets(state.cards),
    [state.cards]
  );
  const lowStarDupePayout = useMemo(
    () => calculateMultiBurnPayout(lowStarDupes.targets),
    [lowStarDupes.targets]
  );

  const handleConfirmQuickBurnLowStarDupes = async () => {
    if (lowStarDupes.codes.length === 0) return;
    const count = lowStarDupes.codes.length;
    const payout = await onBurnCards(lowStarDupes.codes);
    if (payout) {
      const dustText = Object.entries(payout.dust)
        .map(([slug, qty]) => `+${qty} ${ITEM_CATALOG_MAP[slug as keyof typeof ITEM_CATALOG_MAP].shortName}`)
        .join(", ");
      setBurnNotice(
        `Melted ${count} 1★–2★ duplicate card${count === 1 ? "" : "s"} for +${payout.gold} Gold${dustText ? `, ${dustText}` : ""}.`
      );
      setConfirmQuickBurnOpen(false);
    }
  };

  useEffect(() => {
    setTickNow(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => {
      setTickNow(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverTimeOffsetMs]);

  const dailyRemainingMs =
    state.lastDailyAt !== null
      ? Math.max(0, state.lastDailyAt + DAILY_COOLDOWN_MS - tickNow)
      : 0;
  const dailyReady = dailyRemainingMs === 0;

  const voteRemainingMs =
    state.lastVoteAt !== null
      ? Math.max(0, state.lastVoteAt + VOTE_COOLDOWN_MS - tickNow)
      : 0;
  const voteReady = voteRemainingMs === 0;

  const effectiveDailyStreak = computeEffectiveDailyStreak(
    state.dailyStreak,
    state.lastDailyAt,
    tickNow
  );
  const streakWindowRemainingMs = getDailyStreakWindowRemainingMs(
    state.dailyStreak,
    state.lastDailyAt,
    tickNow
  );
  const nextClaimStreakDay = computeNextDailyStreak(
    state.dailyStreak,
    state.lastDailyAt,
    tickNow
  );
  const activeStreakTier =
    effectiveDailyStreak > 0 ? getDailyStreakBonusTier(effectiveDailyStreak) : null;
  const nextClaimPayout = calculateDailyStipendPayout(nextClaimStreakDay);
  const streakStatusCopy =
    effectiveDailyStreak > 0 && dailyReady
      ? `Claim within ${formatCountdown(streakWindowRemainingMs)} for Day ${nextClaimStreakDay} (${formatStreakMultiplier(nextClaimPayout.multiplier)} bonus)`
      : effectiveDailyStreak > 0
        ? `Streak active · Come back in ${formatCountdown(dailyRemainingMs)} for Day ${nextClaimStreakDay} (${formatStreakMultiplier(nextClaimPayout.multiplier)})`
        : dailyReady
          ? "Claim today's stipend to start your streak — consecutive days scale up to 2.5×"
          : `Next claim in ${formatCountdown(dailyRemainingMs)} starts Day 1 (1.0×)`;

  const effectiveMonthly = computeEffectiveMonthlyProgress(
    state.monthlyMonthKey,
    state.monthlyDailyCount,
    state.monthlyClaimedTiers,
    tickNow
  );
  const monthlyMonthLabel = formatMonthLabel(effectiveMonthly.monthKey);
  const monthResetRemainingMs = Math.max(0, getMonthEndTimestampMs(tickNow) - tickNow);
  const nextMonthlyMilestone = getNextMonthlyMilestone(effectiveMonthly.count);
  const monthlyProgressRatio = Math.min(1, effectiveMonthly.count / MONTHLY_MAX_MILESTONE_DAYS);
  const monthlyProgressSegments = Math.min(MONTHLY_MAX_MILESTONE_DAYS, effectiveMonthly.count);

  const charmRemainingMs =
    state.wishlistCharmUntil !== null
      ? Math.max(0, state.wishlistCharmUntil - tickNow)
      : 0;
  const charmActive = charmRemainingMs > 0;

  const currencies = ITEM_CATALOG.filter((item) => item.category === "currency");
  const materials = ITEM_CATALOG.filter((item) => item.category === "material");
  const consumables = ITEM_CATALOG.filter((item) => item.category === "consumable");
  const boosters = ITEM_CATALOG.filter((item) => item.category === "booster");

  const ownedFrames = state.cosmeticInstances.filter((c) => c.type === "frame");
  const ownedAuras = state.cosmeticInstances.filter((c) => c.type === "aura");

  const totalStackableCount = Object.values(state.inventory).reduce((sum, n) => sum + n, 0);

  const renderItemCard = (entry: ItemCatalogEntry) => {
    const qty = state.inventory[entry.slug] ?? 0;
    return (
      <article
        key={entry.slug}
        data-testid={`inv-item-${entry.slug}`}
        className="flex flex-col justify-between gap-3 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              style={{ backgroundColor: entry.accentHex }}
              className="h-2.5 w-2.5 shrink-0 rounded-full"
            />
            <h3 className="truncate text-sm font-semibold text-[#F5F7FB]">{entry.name}</h3>
          </div>
          <span
            className={`font-mono text-lg font-bold tabular-nums shrink-0 ${
              qty > 0 ? "text-[#F5F7FB]" : "text-[#5E677A]"
            }`}
          >
            {qty.toLocaleString()}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[#8F99AC]">{entry.description}</p>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Header */}
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Inventory
          </h1>
          <p className="text-sm text-[#9AA3B5] tabular-nums">
            {totalStackableCount.toLocaleString()} total units · {state.cosmeticInstances.length}{" "}
            physical cosmetic instance{state.cosmeticInstances.length === 1 ? "" : "s"} · Live
            SQLite balances
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="inventory-quick-burn-dupes-btn"
            disabled={lowStarDupes.codes.length === 0 || busyAction === "burn"}
            onClick={() => setConfirmQuickBurnOpen(true)}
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
            className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              lowStarDupes.codes.length > 0
                ? "border-[#8C2B3B] bg-[#2D141C] text-[#FFB5BE] hover:bg-[#3D1A25] hover:text-white cursor-pointer"
                : "border-[#252B3B] bg-[#12151E] text-[#6E788E] cursor-not-allowed"
            }`}
          >
            <Flame className="h-3.5 w-3.5 text-[#E04F5F]" aria-hidden="true" />
            <span>
              {busyAction === "burn" && lowStarDupes.codes.length > 0
                ? "Melting..."
                : `Quick-Burn 1★–2★ Dupes (${lowStarDupes.codes.length})`}
            </span>
          </button>
          <button
            type="button"
            onClick={onGoToShop}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] whitespace-nowrap cursor-pointer"
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Shop &amp; Craft</span>
          </button>
          <button
            type="button"
            onClick={onGoToDrop}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#2B3245] bg-[#151924] px-4 py-2 text-xs font-semibold text-[#EEF1F6] transition-colors hover:border-[#495572] hover:bg-[#1B2030] whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
            <span>Go to Drop</span>
          </button>
        </div>
      </section>

      {burnNotice && (
        <div
          role="status"
          data-testid="inventory-burn-notice"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#273E31] bg-[#121F18] px-4 py-3 text-xs text-[#9AE6B4]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{burnNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setBurnNotice(null)}
            className="font-semibold text-white underline-offset-4 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Section 1: Currencies + Real 24h Daily Claim */}
      <section aria-labelledby="inv-currencies-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Coins className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
          <h2 id="inv-currencies-heading" className="text-base font-semibold text-[#F5F7FB]">
            1. Currencies &amp; Daily Claim
          </h2>
        </div>

        {/* Real 24-Hour Daily Claim & Progressive Daily Streak Multiplier Card */}
        <div className="flex flex-col gap-4 rounded-xl border border-[#282E40] bg-[#131722] p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#3B2A30] bg-[#24151B]">
                <Gift className="h-5 w-5 text-[#E04F5F]" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#F5F7FB]">Daily Collector Stipend</h3>
                  <span
                    data-testid="daily-streak-multiplier"
                    className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                      nextClaimPayout.multiplier > 1
                        ? "border-[#5E4722] bg-[#241B0E] text-[#F5D378]"
                        : "border-[#2A3144] bg-[#101420] text-[#9AA3B5]"
                    }`}
                  >
                    {dailyReady ? "Next" : "Upcoming"}: {formatStreakMultiplier(nextClaimPayout.multiplier)}
                    {nextClaimPayout.bonusPercent > 0 ? ` (+${nextClaimPayout.bonusPercent}%)` : ""}
                  </span>
                </div>
                <p
                  data-testid="daily-next-payout"
                  className="text-xs text-[#9AA3B5] tabular-nums"
                >
                  {nextClaimPayout.bonusPercent > 0 ? (
                    <>
                      Day {nextClaimPayout.streakDay} payout:{" "}
                      <strong className="text-[#F5D378]">
                        +{nextClaimPayout.total.gold.toLocaleString()} Gold
                      </strong>
                      {` (+${nextClaimPayout.bonus.gold} streak bonus)`}
                    </>
                  ) : (
                    <>
                      Base Day 1 payout: +{DAILY_REWARD.gold} Gold every 24h — consecutive daily
                      claims scale up to <strong className="text-[#F5D378]">2.5× (625 Gold)</strong>{" "}
                      on Day 7+.
                    </>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="claim-daily-btn"
              disabled={!dailyReady || busyAction === "daily"}
              onClick={() => void handleClaimDailyClick()}
              className={`inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                dailyReady
                  ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                  : "border border-[#252B3B] bg-[#0F121A] text-[#8F99AC] cursor-not-allowed"
              }`}
            >
              {dailyReady ? (
                <>
                  <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {busyAction === "daily"
                      ? "Claiming..."
                      : nextClaimPayout.multiplier > 1
                        ? `Claim Daily (${formatStreakMultiplier(nextClaimPayout.multiplier)})`
                        : "Claim Daily Reward"}
                  </span>
                </>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="font-mono tabular-nums">
                    Next in {formatCountdown(dailyRemainingMs)}
                  </span>
                </>
              )}
            </button>
          </div>

          {dailyNotice && (
            <div
              role="status"
              data-testid="daily-claim-notice"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2F4A39] bg-[#122018] px-3.5 py-2.5 text-xs text-[#A5E8BC] tabular-nums"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Claimed Day <strong>{dailyNotice.streakPayout.streakDay}</strong> stipend (
                  <strong>{formatStreakMultiplier(dailyNotice.streakPayout.multiplier)}</strong>): +
                  {dailyNotice.streakPayout.total.gold.toLocaleString()} Gold
                  {dailyNotice.unlockedMonthlyTiers.length > 0
                    ? ` + ${dailyNotice.unlockedMonthlyTiers.map((t) => t.name).join(", ")} Monthly Prize!`
                    : "."}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setDailyNotice(null)}
                className="font-semibold text-white underline-offset-4 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Daily Streak Counter & Progressive 7-Day Multiplier Ladder */}
          <div
            data-testid="daily-streak-counter"
            className="flex flex-col gap-3.5 border-t border-[#1E2434] pt-3.5"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                    effectiveDailyStreak > 0
                      ? "border-[#4A3A22] bg-[#231B11] text-[#E8C568]"
                      : "border-[#23293A] bg-[#0F131D] text-[#667085]"
                  }`}
                >
                  <Flame className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#9AA3B5]">
                      Daily Streak
                    </span>
                    <span
                      data-testid="daily-streak-value"
                      className={`font-mono text-base font-bold tabular-nums ${
                        effectiveDailyStreak > 0 ? "text-[#F5D378]" : "text-[#F5F7FB]"
                      }`}
                    >
                      {effectiveDailyStreak} {effectiveDailyStreak === 1 ? "Day" : "Days"}
                    </span>
                    {activeStreakTier && (
                      <span className="font-mono text-xs font-semibold text-[#E8C568] tabular-nums">
                        {formatStreakMultiplier(activeStreakTier.multiplier)}
                        {activeStreakTier.isCap ? " MAX" : ""}
                      </span>
                    )}
                    {state.bestDailyStreak > 0 && (
                      <span
                        data-testid="daily-streak-best"
                        className="font-mono text-xs text-[#7E889E] tabular-nums"
                      >
                        Best: {state.bestDailyStreak}d
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#8F99AC] tabular-nums">{streakStatusCopy}</p>
                </div>
              </div>

              <span className="font-mono text-[11px] text-[#8F99AC] tabular-nums">
                48h grace window · Max 2.5× at Day 7+
              </span>
            </div>

            <div
              data-testid="daily-streak-multiplier-ladder"
              className="grid grid-cols-4 gap-1.5 sm:grid-cols-7"
              role="list"
              aria-label="Progressive daily streak bonus multipliers"
            >
              {DAILY_STREAK_BONUS_TIERS.map((tier) => {
                const payout = calculateDailyStipendPayout(tier.day);
                const reached = effectiveDailyStreak >= tier.day;
                const isNextTarget =
                  (tier.isCap && nextClaimStreakDay >= tier.day) ||
                  (!tier.isCap && nextClaimStreakDay === tier.day);

                return (
                  <div
                    key={tier.day}
                    role="listitem"
                    title={`${tier.label} (${formatStreakMultiplier(tier.multiplier)}): +${payout.total.gold} Gold`}
                    className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2 text-center transition-colors ${
                      isNextTarget && dailyReady
                        ? "border-[#E04F5F] bg-[#24141C] text-white"
                        : reached
                          ? "border-[#5E4722] bg-[#20190F] text-[#F5D378]"
                          : isNextTarget
                            ? "border-[#3C4660] bg-[#161B2A] text-[#DCE4F2]"
                            : "border-[#1D2333] bg-[#0F131D] text-[#788299]"
                    }`}
                  >
                    <span className="font-mono text-[10px] font-medium uppercase tracking-wide">
                      {tier.isCap ? "D7+" : `D${tier.day}`}
                    </span>
                    <span
                      className={`mt-0.5 font-mono text-xs font-bold tabular-nums ${
                        isNextTarget && dailyReady
                          ? "text-[#FFD87A]"
                          : reached
                            ? "text-[#F5D378]"
                            : "text-[#CBD3E3]"
                      }`}
                    >
                      {formatStreakMultiplier(tier.multiplier)}
                    </span>
                    <span className="mt-0.5 font-mono text-[10px] text-[#8F99AC] tabular-nums">
                      {payout.total.gold}g
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Vote for Drop Ticket (12h Cooldown — Only Free Source of Drop Tickets) */}
        <div
          data-testid="vote-reward-card"
          className="flex flex-col gap-3 rounded-xl border border-[#243248] bg-[#111724] p-4"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#284560] bg-[#122030]">
                <Ticket className="h-5 w-5 text-[#62C8F5]" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#F5F7FB]">
                    Vote for Drop Ticket
                  </h3>
                  <span className="font-mono text-[11px] font-semibold text-[#62C8F5] tabular-nums">
                    +{VOTE_REWARD.tickets} Ticket / 12h
                  </span>
                  <span className="font-mono text-[11px] text-[#7E889E] tabular-nums">
                    · Votes cast: {state.votesCount}
                  </span>
                </div>
                <p className="text-xs text-[#9AA3B5]">
                  Voting (<code className="font-mono text-[#D6DCE8]">k!vote</code> /{" "}
                  <code className="font-mono text-[#D6DCE8]">/vote</code>) is the only free way to
                  earn Drop Tickets. Extra Drop Tickets and Ink Essence are available in the{" "}
                  <button
                    type="button"
                    onClick={onGoToShop}
                    className="font-semibold text-[#F29CB8] underline-offset-4 hover:underline cursor-pointer"
                  >
                    Gem Store
                  </button>
                  .
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="claim-vote-btn"
              disabled={!voteReady || busyAction === "vote"}
              onClick={() => void handleClaimVoteClick()}
              className={`inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                voteReady
                  ? "bg-[#2374AB] text-white hover:bg-[#2C88C7] cursor-pointer"
                  : "border border-[#252B3B] bg-[#0F121A] text-[#8F99AC] cursor-not-allowed"
              }`}
            >
              {voteReady ? (
                <>
                  <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {busyAction === "vote"
                      ? "Recording Vote..."
                      : `Vote & Claim +${VOTE_REWARD.tickets} Ticket`}
                  </span>
                </>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="font-mono tabular-nums">
                    Next Vote in {formatCountdown(voteRemainingMs)}
                  </span>
                </>
              )}
            </button>
          </div>

          {voteNotice && (
            <div
              role="status"
              data-testid="vote-claim-notice"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#23435C] bg-[#101F2E] px-3.5 py-2.5 text-xs text-[#9FD6FF]"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{voteNotice}</span>
              </span>
              <button
                type="button"
                onClick={() => setVoteNotice(null)}
                className="font-semibold text-white underline-offset-4 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        {/* Monthly Daily Prize Milestones (10 Master -> 20 Supreme -> 30 Extra Supreme) */}
        <div
          data-testid="monthly-prizes-panel"
          className="flex flex-col gap-4 rounded-xl border border-[#242B3D] bg-[#111520] p-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#3B3252] bg-[#1C162B] text-[#C99BFF]">
                <Trophy className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h3 className="text-sm font-semibold text-[#F5F7FB]">
                    Monthly Daily Prizes
                  </h3>
                  <span className="font-mono text-xs text-[#9AA3B5]">{monthlyMonthLabel}</span>
                </div>
                <p className="text-xs text-[#8F99AC] tabular-nums">
                  {nextMonthlyMilestone
                    ? `Every daily claim counts toward ${monthlyMonthLabel} rewards · ${nextMonthlyMilestone.requiredDays - effectiveMonthly.count} more ${nextMonthlyMilestone.requiredDays - effectiveMonthly.count === 1 ? "day" : "days"} for ${nextMonthlyMilestone.name}`
                    : `All monthly prize tiers unlocked for ${monthlyMonthLabel}!`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 sm:text-right">
              <div>
                <div
                  data-testid="monthly-progress-count"
                  className="font-mono text-sm font-bold text-[#F5F7FB] tabular-nums"
                >
                  {effectiveMonthly.count} / {MONTHLY_MAX_MILESTONE_DAYS} Days
                </div>
                <div className="font-mono text-[11px] text-[#7E889E] tabular-nums">
                  Resets in {formatMonthResetCountdown(monthResetRemainingMs)}
                </div>
              </div>
            </div>
          </div>

          {/* 30-Day Segmented Progress Track (10 -> 20 -> 30) */}
          <div
            className="space-y-1.5"
            role="img"
            aria-label={`Monthly daily progress: ${effectiveMonthly.count} of ${MONTHLY_MAX_MILESTONE_DAYS} days (${Math.round(monthlyProgressRatio * 100)}%)`}
          >
            <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-0.5">
              {Array.from({ length: MONTHLY_MAX_MILESTONE_DAYS }, (_, idx) => {
                const dayNum = idx + 1;
                const filled = dayNum <= monthlyProgressSegments;
                const toneClass = !filled
                  ? "bg-[#1B2030]"
                  : dayNum <= 10
                    ? "bg-[#C084FC]"
                    : dayNum <= 20
                      ? "bg-[#F59E6C]"
                      : "bg-[#F5D378]";
                return <span key={dayNum} className={`h-2 rounded-[2px] ${toneClass}`} />;
              })}
            </div>
            <div className="grid grid-cols-3 font-mono text-[11px] text-[#7E889E] tabular-nums">
              <span className="text-right pr-1">10 · Master</span>
              <span className="text-right pr-1">20 · Supreme</span>
              <span className="text-right">30 · Extra Supreme</span>
            </div>
          </div>

          {/* Three Monthly Prize Tier Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {MONTHLY_PRIZE_TIERS.map((tier) => {
              const unlocked = effectiveMonthly.claimedTiers.includes(tier.id);
              const daysRemaining = Math.max(0, tier.requiredDays - effectiveMonthly.count);
              const accents = MONTHLY_TIER_ACCENT_CLASS[tier.id];
              const cropClass = MONTHLY_BADGE_CROP_CLASS[tier.id];
              return (
                <article
                  key={tier.id}
                  data-testid={`monthly-tier-${tier.id}`}
                  className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                    unlocked
                      ? accents.unlockedCard
                      : "border-[#1E2434] bg-[#0E121B]"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`relative h-14 w-16 shrink-0 overflow-hidden rounded-lg border bg-[#1F1D32] ${
                        unlocked ? accents.badgeRing : "border-[#252B3D]"
                      }`}
                    >
                      <img
                        src={MONTHLY_BADGE_SHEET_PATH}
                        alt={`${tier.name} monthly tier badge`}
                        className={`pointer-events-none absolute max-w-none select-none ${cropClass} ${
                          unlocked ? "opacity-100" : "opacity-80 saturate-75"
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4
                          className={`truncate text-sm font-bold ${
                            unlocked ? accents.unlockedText : "text-[#F5F7FB]"
                          }`}
                        >
                          {tier.name}
                        </h4>
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-[#9AA3B5] tabular-nums">
                          {tier.requiredDays}d
                        </span>
                      </div>
                      <p
                        data-testid={`monthly-tier-status-${tier.id}`}
                        className={`inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
                          unlocked ? "text-[#7CE0A6]" : "text-[#8F99AC]"
                        }`}
                      >
                        {unlocked ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Unlocked &amp; Claimed</span>
                          </>
                        ) : (
                          <span>
                            {daysRemaining} {daysRemaining === 1 ? "day" : "days"} remaining
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <p className="border-t border-[#1D2333] pt-2.5 text-xs leading-relaxed text-[#9AA3B5] tabular-nums">
                    {formatMonthlyRewardSummary(tier.rewards)}
                  </p>
                </article>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {currencies.map(renderItemCard)}
        </div>
      </section>

      {/* Section 2: Upgrade Materials */}
      <section aria-labelledby="inv-materials-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
            <h2 id="inv-materials-heading" className="text-base font-semibold text-[#F5F7FB]">
              2. Upgrade Materials
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Burn cards in Collection for Star Dust &amp; Gold · Ink Essence is exclusive to the Gem
            Exchange
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {materials.map(renderItemCard)}
        </div>
      </section>

      {/* Section 3: Cosmetics & Consumables */}
      <section aria-labelledby="inv-cosmetics-heading" className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
            <h2 id="inv-cosmetics-heading" className="text-base font-semibold text-[#F5F7FB]">
              3. Cosmetics &amp; Consumables
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Physical Frames &amp; Auras are individual items; Vials &amp; Scrolls are consumed on
            apply
          </span>
        </div>

        {/* Physical Cosmetic Instances */}
        <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F5F7FB]">
              <Frame className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
              <span>
                Owned Physical Frames ({ownedFrames.length}) &amp; Auras ({ownedAuras.length})
              </span>
            </h3>
            <button
              type="button"
              onClick={onGoToShop}
              className="text-xs font-medium text-[#E8828E] hover:text-white cursor-pointer"
            >
              Craft more in Shop →
            </button>
          </div>

          {state.cosmeticInstances.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#242B3C] bg-[#0D1017] px-4 py-8 text-center">
              <Package className="mb-2 h-6 w-6 text-[#5E677A]" aria-hidden="true" />
              <p className="text-sm font-medium text-[#D6DCE8]">
                No owned Frame or Aura instances yet
              </p>
              <p className="mt-1 max-w-md text-xs text-[#858FA3]">
                Craft a collector Frame in the Shop or inscribe an Aura Scroll in the Workshop.
                Every crafted cosmetic is stored here as an individual equippable item.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {state.cosmeticInstances.map((inst) => {
                const label =
                  inst.type === "frame"
                    ? FRAME_NAME_MAP[inst.presetId] ?? inst.presetId
                    : AURA_NAME_MAP[inst.presetId] ?? inst.presetId;
                const equipped = inst.equippedCardCode !== null;

                return (
                  <article
                    key={inst.id}
                    data-testid={`cosmetic-instance-${inst.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#222838] bg-[#141824] px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#9AA3B5]">
                          {inst.type}
                        </span>
                        <span className="font-mono text-[10px] text-[#667085]">{inst.id}</span>
                      </div>
                      <p className="truncate text-sm font-semibold text-[#F5F7FB]">{label}</p>
                      <p
                        className={`mt-0.5 font-mono text-xs ${
                          equipped ? "text-[#E8C568]" : "text-[#7CE0A6]"
                        }`}
                      >
                        {equipped
                          ? `Equipped on [${inst.equippedCardCode}]`
                          : "Unequipped · In Inventory"}
                      </p>
                    </div>

                    {equipped && inst.equippedCardCode ? (
                      <button
                        type="button"
                        onClick={() => onOpenWorkshop(inst.equippedCardCode!)}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-[#2C3347] bg-[#181D2B] px-2.5 py-1 text-xs font-medium text-[#D6DCE8] hover:border-[#E04F5F] hover:text-white cursor-pointer"
                      >
                        <Sliders className="h-3 w-3" aria-hidden="true" />
                        <span>Inspect</span>
                      </button>
                    ) : state.cards.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => onOpenWorkshop(state.cards[0].code)}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-[#28382F] bg-[#132019] px-2.5 py-1 text-xs font-medium text-[#7CE0A6] hover:border-[#7CE0A6] cursor-pointer"
                      >
                        <span>Equip</span>
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Stackable Cosmetic Consumables */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {consumables.map(renderItemCard)}
        </div>
      </section>

      {/* Section 4: Drop & Wishlist Boosters */}
      <section aria-labelledby="inv-boosters-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Ticket className="h-4 w-4 text-[#F05A76]" aria-hidden="true" />
          <h2 id="inv-boosters-heading" className="text-base font-semibold text-[#F5F7FB]">
            4. Drop &amp; Wishlist Boosters
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {boosters.map((entry) => {
            const qty = state.inventory[entry.slug] ?? 0;
            const isCharm = entry.slug === "wishlist_charm";
            return (
              <article
                key={entry.slug}
                data-testid={`inv-item-${entry.slug}`}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: entry.accentHex }}
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                      />
                      <h3 className="text-sm font-semibold text-[#F5F7FB]">{entry.name}</h3>
                    </div>
                    <span
                      className={`font-mono text-lg font-bold tabular-nums ${
                        qty > 0 ? "text-[#F5F7FB]" : "text-[#5E677A]"
                      }`}
                    >
                      {qty.toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#8F99AC]">{entry.description}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D2230] pt-3">
                  {isCharm ? (
                    <>
                      <span className="font-mono text-xs text-[#F05A76] tabular-nums">
                        {charmActive
                          ? `Active · ${formatCountdown(charmRemainingMs)} left`
                          : "Inactive"}
                      </span>
                      <button
                        type="button"
                        disabled={qty <= 0 || busyAction === "wishlist_charm"}
                        onClick={() => void onActivateWishlistCharm()}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          qty > 0
                            ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                            : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                        }`}
                      >
                        <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {busyAction === "wishlist_charm"
                            ? "Activating..."
                            : "Activate Charm (30m)"}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-xs text-[#8F99AC]">
                        Used on Drop tab to bypass cooldown
                      </span>
                      <button
                        type="button"
                        onClick={onGoToDrop}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2B3245] bg-[#161A26] px-3 py-1.5 text-xs font-semibold text-[#EEF1F6] hover:border-[#E04F5F] cursor-pointer"
                      >
                        <span>Use on Drop Tab</span>
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
      <ConfirmBurnModal
        open={confirmQuickBurnOpen}
        title="Confirm Quick-Burn (1★–2★ Dupes)"
        subtitle={`Permanently melt ${lowStarDupes.targets.length} unequipped 1★–2★ duplicate card${lowStarDupes.targets.length === 1 ? "" : "s"}? Your best copy of every character is protected.`}
        cards={lowStarDupes.targets}
        payout={lowStarDupePayout}
        isBusy={busyAction === "burn"}
        onCancel={() => setConfirmQuickBurnOpen(false)}
        onConfirm={() => void handleConfirmQuickBurnLowStarDupes()}
      />
    </div>
  );
}

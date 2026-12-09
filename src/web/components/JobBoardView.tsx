import {
  Briefcase,
  CheckCircle2,
  Coins,
  Flame,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getCharacterById } from "../data/characters";
import {
  type JobBoardSummaryApi,
  assignJobBoardSlotApi,
  autoFillJobBoardApi,
  clearJobBoardSlotApi,
  fetchJobBoardApi,
} from "../engine/apiClient";
import { computeCardStats } from "../engine/cardStats";
import {
  JOB_BOARD_SLOT_COUNT,
  WORK_COOLDOWN_MS,
  type WorkPayout,
} from "../engine/economy";
import { type GachaState, getStarLabel } from "../engine/gacha";

interface JobBoardViewProps {
  state: GachaState;
  serverTimeOffsetMs: number;
  busyAction: string | null;
  onSyncState: (next: GachaState) => void;
  onRunWork: () => Promise<WorkPayout | null>;
  onGoToDrop: () => void;
}

function formatShortDuration(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function JobBoardView({
  state,
  serverTimeOffsetMs,
  busyAction,
  onSyncState,
  onRunWork,
  onGoToDrop,
}: JobBoardViewProps) {
  const [summary, setSummary] = useState<JobBoardSummaryApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [localBusy, setLocalBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now() + serverTimeOffsetMs);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [serverTimeOffsetMs]);

  const loadJobBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchJobBoardApi();
      setSummary(res.jobBoard);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Job Board.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobBoard();
  }, [loadJobBoard, state.cards.length]);

  const rankedCandidates = useMemo(() => {
    return state.cards
      .filter((c) => !c.isListedOnMarket)
      .map((card) => ({
        card,
        stats: computeCardStats(card),
        char: getCharacterById(card.characterId),
      }))
      .sort(
        (a, b) =>
          b.stats.effort - a.stats.effort ||
          b.card.stars - a.card.stars ||
          a.card.printNumber - b.card.printNumber
      );
  }, [state.cards]);

  const workRemainingMs =
    state.lastWorkAt !== null
      ? Math.max(0, state.lastWorkAt + WORK_COOLDOWN_MS - nowMs)
      : 0;
  const workReady = workRemainingMs === 0;

  const handleAutoFill = async () => {
    setLocalBusy("auto");
    setError(null);
    setNotice(null);
    try {
      const res = await autoFillJobBoardApi();
      onSyncState(res.state);
      setSummary(res.jobBoard);
      setNotice(
        `Auto-assigned your top ${res.jobBoard.assignedCount} highest-Effort worker${res.jobBoard.assignedCount === 1 ? "" : "s"} (${res.jobBoard.totalEffort.toLocaleString()} Effort).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not auto-fill Job Board.");
    } finally {
      setLocalBusy(null);
    }
  };

  const handleAssignSlot = async (slotIndex: number, cardCode: string) => {
    if (!cardCode) return;
    setLocalBusy(`slot:${slotIndex}`);
    setError(null);
    setNotice(null);
    try {
      const res = await assignJobBoardSlotApi(slotIndex, cardCode);
      onSyncState(res.state);
      setSummary(res.jobBoard);
      setNotice(`Assigned [${cardCode}] to Worker Slot #${slotIndex + 1}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign worker.");
    } finally {
      setLocalBusy(null);
    }
  };

  const handleClearSlot = async (slotIndex: number) => {
    setLocalBusy(`clear:${slotIndex}`);
    setError(null);
    setNotice(null);
    try {
      const res = await clearJobBoardSlotApi(slotIndex);
      onSyncState(res.state);
      setSummary(res.jobBoard);
      setNotice(`Cleared Worker Slot #${slotIndex + 1}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear worker slot.");
    } finally {
      setLocalBusy(null);
    }
  };

  const handleRunWorkClick = async () => {
    setNotice(null);
    setError(null);
    const payout = await onRunWork();
    if (payout) {
      setNotice(
        `Shift complete! Earned +${payout.gold} Gold and +${payout.inkEssence} Ink Essence (including +${payout.workerBonusGold}g / +${payout.workerBonusInk} Ink from your workers).`
      );
      void loadJobBoard();
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Job Board
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Assign up to {JOB_BOARD_SLOT_COUNT} cards to your Worker Team — combined Effort
            directly boosts every hourly Work Shift (<code className="font-mono text-[#D6DCE8]">k!work</code> / <code className="font-mono text-[#D6DCE8]">k!jb</code>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="jobboard-autofill-btn"
            disabled={rankedCandidates.length === 0 || localBusy !== null}
            onClick={() => void handleAutoFill()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#3B3322] bg-[#1E1910] px-4 py-2 text-xs font-semibold text-[#FFE27A] transition-colors hover:border-[#F5C84C] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{localBusy === "auto" ? "Assigning..." : "Auto-Fill Best 5"}</span>
          </button>

          <button
            type="button"
            data-testid="jobboard-work-btn"
            disabled={!workReady || busyAction === "work"}
            onClick={() => void handleRunWorkClick()}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              workReady
                ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                : "border border-[#252B3B] bg-[#12151E] text-[#7D879D] cursor-not-allowed"
            }`}
          >
            <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {busyAction === "work"
                ? "Running Shift..."
                : workReady
                ? "Run Work Shift"
                : `Work Ready in ${formatShortDuration(workRemainingMs)}`}
            </span>
          </button>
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

      {/* Team Summary Metrics */}
      {summary && (
        <section
          aria-label="Job Board summary"
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4">
            <div className="flex items-center justify-between text-xs text-[#8F99AC]">
              <span>Active Workers</span>
              <Briefcase className="h-4 w-4 text-[#9AA3B5]" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-bold text-[#F5F7FB] tabular-nums">
              {summary.assignedCount} / {JOB_BOARD_SLOT_COUNT}
            </p>
            <p className="mt-1 text-xs text-[#7D879D]">
              Slots boost Gold (+0.12× Effort, cap +260g) &amp; Ink
            </p>
          </div>

          <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4">
            <div className="flex items-center justify-between text-xs text-[#8F99AC]">
              <span>Combined Team Effort</span>
              <Zap className="h-4 w-4 text-[#FFE27A]" aria-hidden="true" />
            </div>
            <p
              data-testid="jobboard-total-effort"
              className="mt-1.5 font-mono text-2xl font-bold text-[#FFE27A] tabular-nums"
            >
              {summary.totalEffort.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-[#7D879D]">
              Worker Bonus: +{summary.projectedPayout.workerBonusGold}g · +
              {summary.projectedPayout.workerBonusInk} Ink
            </p>
          </div>

          <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4">
            <div className="flex items-center justify-between text-xs text-[#8F99AC]">
              <span>Projected Shift Payout</span>
              <Coins className="h-4 w-4 text-[#8ED4B8]" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-bold text-[#8ED4B8] tabular-nums">
              +{summary.projectedPayout.gold}g · +{summary.projectedPayout.inkEssence} Ink
            </p>
            <p className="mt-1 text-xs text-[#7D879D]">
              Includes base shift + collection + worker bonuses
            </p>
          </div>
        </section>
      )}

      {state.cards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-16 text-center">
          <h2 className="text-base font-semibold text-[#F5F7FB]">No cards available yet</h2>
          <p className="mt-1 max-w-md text-sm text-[#8F99AC]">
            Claim cards from the Drop screen first, then assign your highest-Effort pulls to the
            Job Board.
          </p>
          <button
            type="button"
            onClick={onGoToDrop}
            className="mt-4 inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#E04F5F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
          >
            Go to Drop Screen
          </button>
        </div>
      ) : loading && !summary ? (
        <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-8 text-center text-sm text-[#9AA3B5]">
          Loading Worker Slots...
        </div>
      ) : (
        <section aria-label="Worker Slots" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
          {(summary?.slots ?? []).map((slot) => {
            const char = slot.card ? getCharacterById(slot.card.characterId) : null;
            return (
              <article
                key={slot.slotIndex}
                data-testid={`jobboard-slot-${slot.slotIndex + 1}`}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#1E2330] bg-[#11141C] p-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#8F99AC]">
                      Slot #{slot.slotIndex + 1}
                    </span>
                    {slot.grade && (
                      <span className="rounded border border-[#3B3322] bg-[#1E1910] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#FFE27A]">
                        Rank {slot.grade}
                      </span>
                    )}
                  </div>

                  {slot.card && char ? (
                    <div className="space-y-2">
                      <div>
                        <h2 className="truncate text-sm font-bold text-[#F5F7FB]">{char.name}</h2>
                        <p className="truncate text-xs text-[#8F99AC]">{char.series}</p>
                      </div>
                      <p className="font-mono text-xs text-[#CFD6E3] tabular-nums">
                        [{slot.card.code}] · #{slot.card.printNumber} · {slot.card.stars}★{" "}
                        {getStarLabel(slot.card.stars, slot.card.isNaturalMint)}
                      </p>
                      <div className="rounded-lg border border-[#1F2536] bg-[#0D1018] p-2.5 font-mono text-xs tabular-nums space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[#8F99AC]">Effort</span>
                          <span className="font-bold text-[#FFE27A]">{slot.effort}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1 border-t border-[#1A2030] pt-1.5 text-center text-[10px]">
                          <div>
                            <span className="block text-[#758096]">TGH</span>
                            <span className="font-semibold text-[#CFD6E3]">{slot.toughness}</span>
                          </div>
                          <div>
                            <span className="block text-[#758096]">QCK</span>
                            <span className="font-semibold text-[#CFD6E3]">{slot.quickness}</span>
                          </div>
                          <div>
                            <span className="block text-[#758096]">STY</span>
                            <span className="font-semibold text-[#CFD6E3]">{slot.style}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex min-h-[112px] flex-col items-center justify-center rounded-lg border border-dashed border-[#262D40] bg-[#0D1018] px-3 text-center">
                      <Flame className="mb-1.5 h-4 w-4 text-[#4C566E]" aria-hidden="true" />
                      <p className="text-xs text-[#7D879D]">Empty Worker Slot</p>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <select
                    aria-label={`Assign card to Worker Slot ${slot.slotIndex + 1}`}
                    value={slot.card?.code ?? ""}
                    disabled={localBusy !== null}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) {
                        void handleAssignSlot(slot.slotIndex, val);
                      }
                    }}
                    className="min-h-[36px] w-full rounded-lg border border-[#252B3B] bg-[#0D1018] px-2.5 py-1.5 text-xs text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-[#E04F5F]"
                  >
                    <option value="">Select worker card...</option>
                    {rankedCandidates.map(({ card, stats, char: c }) => (
                      <option key={card.code} value={card.code}>
                        {c.name} [{card.code}] · ⚡{stats.effort} ({card.stars}★)
                      </option>
                    ))}
                  </select>

                  {slot.card && (
                    <button
                      type="button"
                      disabled={localBusy !== null}
                      onClick={() => void handleClearSlot(slot.slotIndex)}
                      className="inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-md border border-[#2A3042] bg-[#141824] px-2.5 py-1 text-xs font-medium text-[#A6B0C3] transition-colors hover:border-[#E04F5F] hover:text-white cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Clear Slot</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}

import {
  Bell,
  BellOff,
  Briefcase,
  CheckCircle2,
  Clock,
  Gamepad2,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { MinigameAnswerApiResponse } from "../engine/apiClient";
import { computeCardStats } from "../engine/cardStats";
import {
  ALL_REMINDER_KINDS,
  MINIGAME_COOLDOWN_MS,
  REMINDER_CATALOG,
  type ReminderKind,
  WORK_COOLDOWN_MS,
  type WorkPayout,
  calculateWorkPayout,
  formatCountdown,
} from "../engine/economy";
import type { GachaState } from "../engine/gacha";

interface RemindersViewProps {
  state: GachaState;
  serverTimeOffsetMs: number;
  busyAction: string | null;
  onToggleReminder: (kind: ReminderKind) => Promise<void>;
  onSetAllReminders: (enabled: boolean) => Promise<void>;
  onRunWork: () => Promise<WorkPayout | null>;
  onStartMinigame: () => Promise<void>;
  onAnswerMinigame: (choiceIndex: number) => Promise<MinigameAnswerApiResponse | null>;
  onGoToDrop: () => void;
  onGoToInventory: () => void;
}

function getLastAt(state: GachaState, kind: ReminderKind): number | null {
  switch (kind) {
    case "drop":
      return state.lastDropAt;
    case "grab":
      return state.lastGrabAt;
    case "work":
      return state.lastWorkAt;
    case "minigame":
      return state.lastMinigameAt;
    case "daily":
      return state.lastDailyAt;
  }
}

function stripMarkdownBold(text: string): string {
  return text.replace(/\*\*(.*?)\*\*/g, "$1");
}

export function RemindersView({
  state,
  serverTimeOffsetMs,
  busyAction,
  onToggleReminder,
  onSetAllReminders,
  onRunWork,
  onStartMinigame,
  onAnswerMinigame,
  onGoToDrop,
  onGoToInventory,
}: RemindersViewProps) {
  const [tickNow, setTickNow] = useState(() => Date.now() + serverTimeOffsetMs);
  const [workNotice, setWorkNotice] = useState<string | null>(null);
  const [mgResult, setMgResult] = useState<MinigameAnswerApiResponse | null>(null);

  useEffect(() => {
    setTickNow(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => {
      setTickNow(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverTimeOffsetMs]);

  const enabledCount = ALL_REMINDER_KINDS.filter((k) => state.reminders[k]).length;

  const workRemainingMs =
    state.lastWorkAt !== null
      ? Math.max(0, state.lastWorkAt + WORK_COOLDOWN_MS - tickNow)
      : 0;
  const workReady = workRemainingMs === 0;

  const fiveStarCount = state.cards.filter((c) => c.stars === 5).length;
  const cardByCode = new Map(state.cards.map((c) => [c.code, c]));
  let workerEffortTotal = 0;
  for (const slotCode of state.jobBoardSlots ?? []) {
    if (!slotCode) continue;
    const worker = cardByCode.get(slotCode);
    if (worker) {
      workerEffortTotal += computeCardStats(worker).effort;
    }
  }
  const expectedWork = calculateWorkPayout(state.cards.length, fiveStarCount, workerEffortTotal);

  const mgRemainingMs =
    state.lastMinigameAt !== null
      ? Math.max(0, state.lastMinigameAt + MINIGAME_COOLDOWN_MS - tickNow)
      : 0;
  const mgReady = mgRemainingMs === 0;

  const handleWorkClick = async () => {
    setWorkNotice(null);
    const payout = await onRunWork();
    if (payout) {
      setWorkNotice(
        `Collector shift complete: +${payout.gold} Gold and +${payout.inkEssence} Ink Essence.`
      );
    }
  };

  const handleStartMinigameClick = async () => {
    setMgResult(null);
    await onStartMinigame();
  };

  const handleAnswerClick = async (idx: number) => {
    const res = await onAnswerMinigame(idx);
    if (res) {
      setMgResult(res);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Cooldowns, Reminders &amp; Activities
          </h1>
          <p className="text-sm text-[#9AA3B5] tabular-nums">
            {enabledCount} of {ALL_REMINDER_KINDS.length} reminders enabled · Synced with Discord{" "}
            <span className="font-mono text-[#D6DCE8]">k!cd</span>,{" "}
            <span className="font-mono text-[#D6DCE8]">k!rm</span>,{" "}
            <span className="font-mono text-[#D6DCE8]">k!work</span>, and{" "}
            <span className="font-mono text-[#D6DCE8]">k!mg</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction === "reminders_all" || enabledCount === ALL_REMINDER_KINDS.length}
            onClick={() => void onSetAllReminders(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#2B3245] bg-[#151924] px-3.5 py-1.5 text-xs font-semibold text-[#EEF1F6] transition-colors hover:border-[#4CC99B] disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            <Bell className="h-3.5 w-3.5 text-[#4CC99B]" aria-hidden="true" />
            <span>Enable All</span>
          </button>
          <button
            type="button"
            disabled={busyAction === "reminders_all" || enabledCount === 0}
            onClick={() => void onSetAllReminders(false)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#252B3B] bg-[#12151E] px-3.5 py-1.5 text-xs font-semibold text-[#9AA3B5] transition-colors hover:border-[#495572] hover:text-white disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Disable All</span>
          </button>
        </div>
      </section>

      {/* Live Cooldowns & Reminder Toggles */}
      <section aria-label="Cooldown reminders" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-[#F5F7FB]">Live Timers &amp; Ping Toggles</h2>
          <span className="text-xs text-[#8F99AC]">
            Discord pings automatically in your last active channel when an enabled timer finishes
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {REMINDER_CATALOG.map((meta) => {
            const lastAt = getLastAt(state, meta.kind);
            const remainingMs =
              lastAt !== null ? Math.max(0, lastAt + meta.cooldownMs - tickNow) : 0;
            const ready = remainingMs === 0;
            const enabled = state.reminders[meta.kind];
            const isToggling = busyAction === `reminder:${meta.kind}`;

            return (
              <article
                key={meta.kind}
                data-testid={`reminder-card-${meta.kind}`}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-semibold text-[#F5F7FB]">{meta.label}</h3>
                    <p className="text-xs text-[#8F99AC]">{meta.description}</p>
                  </div>

                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      ready
                        ? "border-[#274636] bg-[#13221A] text-[#7CE0A6]"
                        : "border-[#3B2E22] bg-[#1F1812] text-[#F5D378]"
                    }`}
                  >
                    {ready ? "Ready" : formatCountdown(remainingMs)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[#1C212E] pt-3">
                  <span className="font-mono text-[11px] text-[#7F899E]">
                    {meta.kind === "grab" ? "Claim button" : `k!${meta.commandHint}`}
                  </span>

                  <button
                    type="button"
                    disabled={isToggling}
                    onClick={() => void onToggleReminder(meta.kind)}
                    aria-pressed={enabled}
                    aria-label={`${enabled ? "Disable" : "Enable"} ${meta.label} reminder`}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      enabled
                        ? "border-[#2F6A50] bg-[#14291F] text-[#8CE6B4] hover:border-[#4CC99B]"
                        : "border-[#252B3B] bg-[#161A26] text-[#A6B0C3] hover:border-[#495572] hover:text-white"
                    }`}
                  >
                    {enabled ? (
                      <Bell className="h-3.5 w-3.5 text-[#4CC99B]" aria-hidden="true" />
                    ) : (
                      <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{enabled ? "Reminder ON" : "Reminder OFF"}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Work Shift + Anime Trivia Minigame */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Collector Work Shift */}
        <section
          aria-label="Collector work shift"
          className="flex flex-col justify-between gap-5 rounded-xl border border-[#1E2330] bg-[#11141C] p-5"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[#F5F7FB]">
                  <Briefcase className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
                  <span>Collector Work Shift</span>
                </h2>
                <p className="text-xs text-[#9AA3B5]">
                  Run once per hour (<span className="font-mono text-[#D6DCE8]">k!work</span>) for
                  guaranteed Gold &amp; Ink Essence scaled by your card collection.
                </p>
              </div>
              <span className="shrink-0 font-mono text-xs text-[#E8C568] tabular-nums">
                +{expectedWork.gold}g · +{expectedWork.inkEssence} Ink
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#1D2230] bg-[#0D1017] p-3 font-mono text-xs tabular-nums">
              <div>
                <span className="text-[#7F899E]">Base + Cards + Workers</span>
                <p className="mt-0.5 font-semibold text-[#FFE27A]">
                  60 + {expectedWork.cardBonusGold} + {expectedWork.workerBonusGold} Gold
                </p>
              </div>
              <div>
                <span className="text-[#7F899E]">Base + 5★ + Workers</span>
                <p className="mt-0.5 font-semibold text-[#C2B8FF]">
                  4 + {expectedWork.mintBonusInk} + {expectedWork.workerBonusInk} Ink Essence
                </p>
              </div>
            </div>

            {workNotice && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-[#273E31] bg-[#121F18] px-3.5 py-2.5 text-xs text-[#9AE6B4]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{workNotice}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1C212E] pt-4">
            {workReady ? (
              <button
                type="button"
                disabled={busyAction === "work"}
                onClick={() => void handleWorkClick()}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-60 cursor-pointer"
              >
                <Briefcase className="h-4 w-4" aria-hidden="true" />
                <span>{busyAction === "work" ? "Working..." : "Run Work Shift"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-4 py-2 font-mono text-xs font-medium text-[#9AA3B5] tabular-nums cursor-not-allowed"
              >
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>Work ready in {formatCountdown(workRemainingMs)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onGoToInventory}
              className="text-xs font-medium text-[#9AA3B5] hover:text-white cursor-pointer"
            >
              Open Inventory →
            </button>
          </div>
        </section>

        {/* Anime Trivia Minigame */}
        <section
          aria-label="Anime trivia minigame"
          className="flex flex-col justify-between gap-5 rounded-xl border border-[#1E2330] bg-[#11141C] p-5"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[#F5F7FB]">
                  <Gamepad2 className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
                  <span>Anime Trivia Minigame</span>
                </h2>
                <p className="text-xs text-[#9AA3B5]">
                  Answer a character/series question (<span className="font-mono text-[#D6DCE8]">k!mg</span>
                  ) every 10 minutes to win +90 Gold, +6 Ink Essence &amp; +1 Drop Ticket.
                </p>
              </div>
            </div>

            {state.activeMinigame ? (
              <div className="space-y-3 rounded-xl border border-[#262D40] bg-[#0D1017] p-4">
                <p className="text-sm font-semibold text-[#F5F7FB]">
                  {stripMarkdownBold(state.activeMinigame.prompt)}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {state.activeMinigame.options.map((opt, idx) => {
                    const letter = ["A", "B", "C", "D"][idx] ?? String(idx + 1);
                    return (
                      <button
                        key={`${opt}-${idx}`}
                        type="button"
                        disabled={busyAction === "minigame_answer"}
                        onClick={() => void handleAnswerClick(idx)}
                        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#2A3246] bg-[#151A27] px-3.5 py-2 text-left text-xs font-medium text-[#EEF1F6] transition-colors hover:border-[#E04F5F] hover:bg-[#1D1722] disabled:opacity-55 cursor-pointer"
                      >
                        <span className="font-mono font-bold text-[#E04F5F]">{letter}.</span>
                        <span className="truncate">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : mgResult ? (
              <div
                role="status"
                className={`space-y-1.5 rounded-lg border px-4 py-3 text-xs ${
                  mgResult.correct
                    ? "border-[#273E31] bg-[#121F18] text-[#9AE6B4]"
                    : "border-[#5B2530] bg-[#1F1216] text-[#FFB5BE]"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {mgResult.correct ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {mgResult.correct
                      ? `Correct! "${mgResult.correctOption}" — earned +${mgResult.granted.gold ?? 0} Gold, +${mgResult.granted.ink_essence ?? 0} Ink & +${mgResult.granted.tickets ?? 0} Ticket.`
                      : `Not quite — picked "${mgResult.selectedOption}", answer was "${mgResult.correctOption}". Participation reward: +${mgResult.granted.gold ?? 0} Gold.`}
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-[#1D2230] bg-[#0D1017] p-3.5 text-xs text-[#8F99AC]">
                Questions pull directly from the live KAGERA character roster. Correct answers grant
                a full Drop Ticket alongside Gold and Ink Essence.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1C212E] pt-4">
            {state.activeMinigame ? (
              <span className="text-xs font-medium text-[#62C8F5]">
                Pick an answer above to claim your reward
              </span>
            ) : mgReady ? (
              <button
                type="button"
                disabled={busyAction === "minigame_start"}
                onClick={() => void handleStartMinigameClick()}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-60 cursor-pointer"
              >
                <Gamepad2 className="h-4 w-4" aria-hidden="true" />
                <span>{busyAction === "minigame_start" ? "Starting..." : "Start Minigame"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-4 py-2 font-mono text-xs font-medium text-[#9AA3B5] tabular-nums cursor-not-allowed"
              >
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>Minigame ready in {formatCountdown(mgRemainingMs)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onGoToDrop}
              className="text-xs font-medium text-[#9AA3B5] hover:text-white cursor-pointer"
            >
              Go to Drop →
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

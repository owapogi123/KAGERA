import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Clock,
  Flag,
  Heart,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getCharacterById } from "../data/characters";
import {
  bondCardApi,
  finishDateVisitApi,
  moveDateVisitApi,
  startDateVisitApi,
} from "../engine/apiClient";
import { computeCardStats } from "../engine/cardStats";
import {
  BOND_REQUIRED_AFFECTION,
  DATE_COOLDOWN_MS,
  DATE_TILE_INFO,
  type DateDirection,
  type DateTileKind,
  computeAffectionEffortBonus,
} from "../engine/dateEngine";
import { formatCountdown } from "../engine/economy";
import { type GachaState, getWishlistCount } from "../engine/gacha";
import { PixelCardCanvas } from "./PixelCardCanvas";

interface DatingViewProps {
  state: GachaState;
  serverTimeOffsetMs: number;
  onSyncState: (next: GachaState) => void;
  onGoToDrop: () => void;
}

function getTileStyle(kind: DateTileKind, isPlayer: boolean, visited: boolean): string {
  if (isPlayer) {
    return "border-[#E04F5F] bg-[#311520] text-white ring-2 ring-[#E04F5F]/60";
  }
  if (visited) {
    return "border-[#1E2434] bg-[#0E1119] text-[#555F75]";
  }
  if (kind === "shrine") return "border-[#5D2430] bg-[#241118] text-[#FF9EA9]";
  if (kind === "gift") return "border-[#4E2F6B] bg-[#1C1329] text-[#D8B4FE]";
  if (kind === "cafe") return "border-[#5D4B24] bg-[#221C0F] text-[#FFE27A]";
  if (kind === "flower") return "border-[#5B2742] bg-[#24121D] text-[#F0A1C8]";
  if (kind === "park") return "border-[#254B3B] bg-[#102019] text-[#7CE0A6]";
  if (kind === "tea") return "border-[#234A5B] bg-[#0E1B24] text-[#62C8F5]";
  if (kind === "rain") return "border-[#313B52] bg-[#141926] text-[#94A3B8]";
  return "border-[#202636] bg-[#121621] text-[#7D879D]";
}

export function DatingView({
  state,
  serverTimeOffsetMs,
  onSyncState,
  onGoToDrop,
}: DatingViewProps) {
  const [tickNow, setTickNow] = useState(() => Date.now() + serverTimeOffsetMs);
  const [selectedCode, setSelectedCode] = useState<string>(state.cards[0]?.code ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setTickNow(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => setTickNow(Date.now() + serverTimeOffsetMs), 1000);
    return () => window.clearInterval(id);
  }, [serverTimeOffsetMs]);

  const activeBoard = state.activeDate ?? null;

  useEffect(() => {
    if (activeBoard) {
      setSelectedCode(activeBoard.cardCode);
      return;
    }
    if (selectedCode && state.cards.some((c) => c.code === selectedCode)) return;
    setSelectedCode(state.cards[0]?.code ?? "");
  }, [activeBoard, selectedCode, state.cards]);

  const selectedCard = useMemo(
    () =>
      state.cards.find((c) => c.code === (activeBoard?.cardCode ?? selectedCode)) ??
      state.cards[0] ??
      null,
    [activeBoard?.cardCode, selectedCode, state.cards]
  );

  const cooldownMs =
    state.lastDateAt != null ? Math.max(0, state.lastDateAt + DATE_COOLDOWN_MS - tickNow) : 0;
  const canStartVisit = !activeBoard && cooldownMs === 0 && Boolean(selectedCard);

  const handleStartVisit = async () => {
    if (!selectedCard) return;
    setBusy("start");
    setError(null);
    setNotice(null);
    try {
      const res = await startDateVisitApi(selectedCard.code);
      onSyncState(res.state);
      const ch = getCharacterById(selectedCard.characterId);
      setNotice(
        res.resumed
          ? `Resumed visit with ${selectedCard.alias || ch.name} [${selectedCard.code}].`
          : `Started a 5×5 Visit with ${selectedCard.alias || ch.name} [${selectedCard.code}]!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start visit.");
    } finally {
      setBusy(null);
    }
  };

  const handleMove = useCallback(
    async (direction: DateDirection) => {
      if (!activeBoard || busy) return;
      setBusy(`move:${direction}`);
      setError(null);
      try {
        const res = await moveDateVisitApi(direction);
        onSyncState(res.state);
        setNotice(
          res.finished
            ? `${res.message} Visit finished — total Affection is now ${res.totalCardAffection}.`
            : res.message
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not move on visit board.");
      } finally {
        setBusy(null);
      }
    },
    [activeBoard, busy, onSyncState]
  );

  const handleFinish = async () => {
    if (!activeBoard || busy) return;
    setBusy("finish");
    setError(null);
    try {
      const res = await finishDateVisitApi();
      onSyncState(res.state);
      setNotice(
        `Finished visit with [${res.cardCode}] (+${res.affectionEarned} Affection · Total ${res.totalCardAffection}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish visit.");
    } finally {
      setBusy(null);
    }
  };

  const handleBond = async () => {
    if (!selectedCard) return;
    setBusy("bond");
    setError(null);
    setNotice(null);
    try {
      const res = await bondCardApi(selectedCard.code);
      onSyncState(res.state);
      const ch = getCharacterById(res.card.characterId);
      setNotice(
        `Formed permanent Koibito Bond with ${res.card.alias || ch.name} [${res.card.code}]!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not bond card.");
    } finally {
      setBusy(null);
    }
  };

  // Keyboard support (Arrows / WASD) when a visit board is active
  useEffect(() => {
    if (!activeBoard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      const map: Record<string, DateDirection> = {
        ArrowUp: "up",
        w: "up",
        W: "up",
        ArrowDown: "down",
        s: "down",
        S: "down",
        ArrowLeft: "left",
        a: "left",
        A: "left",
        ArrowRight: "right",
        d: "right",
        D: "right",
      };
      const dir = map[e.key];
      if (!dir) return;
      e.preventDefault();
      void handleMove(dir);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeBoard, handleMove]);

  if (state.cards.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-16 text-center">
        <Heart className="mb-3 h-7 w-7 text-[#E04F5F]" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[#F5F7FB]">Dating &amp; Koibito Bond</h1>
        <p className="mt-2 max-w-md text-sm text-[#9AA3B5]">
          Claim at least one card to run interactive 5×5 Visit routes, raise real Affection &amp;
          Worker Effort, and unlock the permanent Bond badge at {BOND_REQUIRED_AFFECTION} Affection.
        </p>
        <button
          type="button"
          onClick={onGoToDrop}
          className="mt-5 inline-flex min-h-[42px] items-center justify-center rounded-lg bg-[#E04F5F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
        >
          Go to Drop Screen
        </button>
      </div>
    );
  }

  const char = selectedCard ? getCharacterById(selectedCard.characterId) : null;
  const stats = selectedCard ? computeCardStats(selectedCard) : null;
  const currentAffection = selectedCard?.affection ?? 0;
  const isBonded = Boolean(selectedCard?.isBonded);
  const canBond = Boolean(selectedCard && !isBonded && currentAffection >= BOND_REQUIRED_AFFECTION);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Visit &amp; Koibito Bond
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Navigate a 5×5 route to earn real Affection (+Effort bonus). Reach{" "}
            {BOND_REQUIRED_AFFECTION} Affection to unlock the permanent{" "}
            <strong className="text-[#FFE27A]">BONDED</strong> card badge (
            <code className="font-mono text-[#D6DCE8]">k!visit</code> ·{" "}
            <code className="font-mono text-[#D6DCE8]">k!bond</code>).
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-3.5 py-2 font-mono text-xs text-[#CBD2DF] tabular-nums">
          <Clock className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
          <span>
            {activeBoard
              ? `Active Visit · ${activeBoard.stepsLeft} steps left`
              : cooldownMs > 0
                ? `Next Visit in ${formatCountdown(cooldownMs)}`
                : "Visit Ready"}
          </span>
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
        {/* Left: Card Partner & Bond Panel */}
        <section className="flex flex-col items-center gap-4 rounded-xl border border-[#1E2330] bg-[#11141C] p-5">
          <label className="flex w-full flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
            <span>Select Partner Card</span>
            <select
              aria-label="Select card for dating visit"
              disabled={Boolean(activeBoard)}
              value={selectedCard?.code ?? ""}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="min-h-[38px] w-full rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 py-1.5 text-xs text-[#EEF1F6] disabled:opacity-60"
            >
              {state.cards.map((c) => {
                const ch = getCharacterById(c.characterId);
                return (
                  <option key={c.code} value={c.code}>
                    {c.alias || ch.name} [{c.code}] · {c.affection ?? 0} Aff
                    {c.isBonded ? " · BONDED" : ""}
                  </option>
                );
              })}
            </select>
          </label>

          {selectedCard && char && stats && (
            <>
              <PixelCardCanvas
                card={selectedCard}
                wishlistCount={getWishlistCount(char.id, state.wishlistCounts)}
                isWishlisted={state.wishlistedCharacterIds.includes(char.id)}
                rosterArtUrls={state.rosterArtUrls}
                rosterArtCrops={state.rosterArtCrops}
                size="sm"
              />

              <div className="w-full space-y-2.5 rounded-lg border border-[#1E2434] bg-[#0D1018] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#8F99AC]">Affection</span>
                  <span className="font-mono font-semibold text-[#FF9FB6] tabular-nums">
                    {currentAffection} / {BOND_REQUIRED_AFFECTION}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#1A2030]">
                  <div
                    className="h-full bg-[#E04F5F] transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((currentAffection / BOND_REQUIRED_AFFECTION) * 100))}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8F99AC]">Affection Effort Bonus</span>
                  <span className="font-mono font-semibold text-[#7CE0A6] tabular-nums">
                    +{computeAffectionEffortBonus(currentAffection, isBonded)} Effort
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8F99AC]">Total Card Effort</span>
                  <span className="font-mono font-semibold text-[#FFE27A] tabular-nums">
                    {stats.effort} ({stats.overallGrade})
                  </span>
                </div>
              </div>

              {isBonded ? (
                <div className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#5D4B24] bg-[#221C0F] px-4 py-2 font-mono text-xs font-semibold text-[#FFE27A]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Koibito Bonded (+15 Effort)</span>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="bond-card-btn"
                  disabled={!canBond || busy === "bond"}
                  onClick={() => void handleBond()}
                  className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    canBond
                      ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                      : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                  }`}
                >
                  <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {busy === "bond"
                      ? "Bonding..."
                      : canBond
                        ? "Form Koibito Bond"
                        : `Reach ${BOND_REQUIRED_AFFECTION} Affection to Bond`}
                  </span>
                </button>
              )}
            </>
          )}
        </section>

        {/* Right: Interactive 5x5 Visit Grid */}
        <section className="flex flex-col gap-5 rounded-xl border border-[#1E2330] bg-[#11141C] p-5">
          {!activeBoard ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-[#F5F7FB]">Start a 5×5 Visit Route</h2>
                <p className="max-w-md text-xs leading-relaxed text-[#9AA3B5]">
                  Spend up to 8 steps exploring cafes, parks, boutiques, florists, tea houses
                  (+steps), and the lantern shrine while dodging rain showers.
                </p>
              </div>
              <button
                type="button"
                data-testid="start-visit-btn"
                disabled={!canStartVisit || busy === "start"}
                onClick={() => void handleStartVisit()}
                className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-6 py-2.5 text-sm font-semibold transition-colors ${
                  canStartVisit
                    ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                    : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                }`}
              >
                <Heart className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busy === "start"
                    ? "Starting Visit..."
                    : cooldownMs > 0
                      ? `Visit Cooldown (${formatCountdown(cooldownMs)})`
                      : `Start Visit with ${selectedCard?.alias || char?.name || "Card"}`}
                </span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2330] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#F5F7FB]">
                    Active Visit — {selectedCard?.alias || char?.name} [{activeBoard.cardCode}]
                  </h2>
                  <p className="font-mono text-xs text-[#9AA3B5] tabular-nums">
                    Steps Left: <strong className="text-white">{activeBoard.stepsLeft}</strong> ·
                    Affection Earned:{" "}
                    <strong className="text-[#FF9FB6]">+{activeBoard.affectionEarned}</strong>
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="finish-visit-btn"
                  disabled={Boolean(busy)}
                  onClick={() => void handleFinish()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#323A52] bg-[#161B28] px-3.5 py-1.5 text-xs font-semibold text-[#EEF1F6] hover:border-[#E04F5F] cursor-pointer"
                >
                  <Flag className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
                  <span>Finish &amp; Bank (+{activeBoard.affectionEarned})</span>
                </button>
              </div>

              {/* 5x5 Tile Grid */}
              <div
                data-testid="date-board-grid"
                className="mx-auto grid w-full max-w-[440px] grid-cols-5 gap-2"
              >
                {activeBoard.tiles.map((tile) => {
                  const isPlayer =
                    activeBoard.playerX === tile.x && activeBoard.playerY === tile.y;
                  const info = DATE_TILE_INFO[tile.kind];
                  return (
                    <div
                      key={`tile-${tile.x}-${tile.y}`}
                      title={info.description}
                      className={`flex aspect-square flex-col items-center justify-center rounded-lg border p-1 text-center font-mono transition-colors ${getTileStyle(
                        tile.kind,
                        isPlayer,
                        tile.visited
                      )}`}
                    >
                      <span className="text-xs font-bold">
                        {isPlayer ? "YOU" : tile.visited ? "·" : info.shortCode}
                      </span>
                      {!isPlayer && !tile.visited && info.affectionDelta !== 0 && (
                        <span className="text-[10px] opacity-85">
                          {info.affectionDelta > 0 ? `+${info.affectionDelta}` : info.affectionDelta}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Directional Controls */}
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  data-testid="date-move-up"
                  aria-label="Move Up"
                  disabled={Boolean(busy) || activeBoard.playerY === 0}
                  onClick={() => void handleMove("up")}
                  className="inline-flex h-10 w-24 items-center justify-center gap-1 rounded-lg border border-[#2C3347] bg-[#161A26] text-xs font-semibold text-white hover:border-[#E04F5F] disabled:opacity-40 cursor-pointer"
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  <span>Up</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="date-move-left"
                    aria-label="Move Left"
                    disabled={Boolean(busy) || activeBoard.playerX === 0}
                    onClick={() => void handleMove("left")}
                    className="inline-flex h-10 w-24 items-center justify-center gap-1 rounded-lg border border-[#2C3347] bg-[#161A26] text-xs font-semibold text-white hover:border-[#E04F5F] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Left</span>
                  </button>
                  <button
                    type="button"
                    data-testid="date-move-down"
                    aria-label="Move Down"
                    disabled={Boolean(busy) || activeBoard.playerY >= activeBoard.size - 1}
                    onClick={() => void handleMove("down")}
                    className="inline-flex h-10 w-24 items-center justify-center gap-1 rounded-lg border border-[#2C3347] bg-[#161A26] text-xs font-semibold text-white hover:border-[#E04F5F] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    <span>Down</span>
                  </button>
                  <button
                    type="button"
                    data-testid="date-move-right"
                    aria-label="Move Right"
                    disabled={Boolean(busy) || activeBoard.playerX >= activeBoard.size - 1}
                    onClick={() => void handleMove("right")}
                    className="inline-flex h-10 w-24 items-center justify-center gap-1 rounded-lg border border-[#2C3347] bg-[#161A26] text-xs font-semibold text-white hover:border-[#E04F5F] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    <span>Right</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#7D879D]">
                  Tip: Use Arrow keys or WASD to move across tiles.
                </p>
              </div>

              {/* Event Log */}
              <div className="rounded-lg border border-[#1E2434] bg-[#0D1018] p-3 text-xs text-[#A6B0C3]">
                <p className="mb-1.5 font-mono text-[11px] uppercase tracking-wider text-[#7D879D]">
                  Visit Log
                </p>
                <ul className="space-y-1">
                  {activeBoard.events.slice(-4).map((line, i) => (
                    <li key={`log-${i}`}>{line}</li>
                  ))}
                </ul>
              </div>
            </>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-3 border-t border-[#1E2330] pt-3 font-mono text-[11px] text-[#8F99AC]">
            <span>H Shrine +9</span>
            <span>·</span>
            <span>G Boutique +8</span>
            <span>·</span>
            <span>C Cafe +6</span>
            <span>·</span>
            <span>F Florist +5</span>
            <span>·</span>
            <span>P Park +4</span>
            <span>·</span>
            <span>T Tea +3 (+2 steps)</span>
          </div>
        </section>
      </div>
    </div>
  );
}

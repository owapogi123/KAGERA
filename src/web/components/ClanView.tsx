import {
  CheckCircle2,
  Coins,
  Crown,
  LogOut,
  PlusCircle,
  Shield,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type ClanDetailApi,
  type ClanLeaderboardEntryApi,
  createClanApi,
  donateToClanApi,
  fetchClanDetailApi,
  fetchClanLeaderboardApi,
  joinClanApi,
  leaveClanApi,
  upgradeClanPerkApi,
} from "../engine/apiClient";
import {
  CLAN_CREATE_GOLD_COST,
  CLAN_MAX_PERK_LEVEL,
  CLAN_PERK_BASE_COST,
} from "../engine/economy";
import type { GachaState } from "../engine/gacha";

interface ClanViewProps {
  state: GachaState;
  onSyncState: (next: GachaState) => void;
}

function formatMemberLabel(userId: string): string {
  if (/^\d{15,22}$/.test(userId)) return `Discord Collector #${userId.slice(-4)}`;
  if (userId === "web_default_user") return "Web Studio Vault";
  return userId;
}

export function ClanView({ state, onSyncState }: ClanViewProps) {
  const [leaderboard, setLeaderboard] = useState<ClanLeaderboardEntryApi[]>([]);
  const [myClanDetail, setMyClanDetail] = useState<ClanDetailApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [clanName, setClanName] = useState("");
  const [clanTag, setClanTag] = useState("");
  const [joinQuery, setJoinQuery] = useState("");
  const [donateAmount, setDonateAmount] = useState("200");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const lb = await fetchClanLeaderboardApi();
      setLeaderboard(lb.entries);
      if (state.clan?.clanId) {
        const detail = await fetchClanDetailApi(state.clan.clanId);
        setMyClanDetail(detail.clan);
      } else {
        setMyClanDetail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load clan registry.");
    } finally {
      setLoading(false);
    }
  }, [state.clan?.clanId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      const res = await createClanApi(clanName, clanTag);
      onSyncState(res.state);
      setMyClanDetail(res.clan);
      setLeaderboard(res.leaderboard);
      setClanName("");
      setClanTag("");
      setNotice(`Founded clan [${res.clan.tag}] ${res.clan.name}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create clan.");
    } finally {
      setBusy(null);
    }
  };

  const handleJoin = async (query: string) => {
    const cleaned = query.trim();
    if (!cleaned) {
      setError("Enter a clan tag or name to join.");
      return;
    }
    setBusy(`join:${cleaned}`);
    setError(null);
    setNotice(null);
    try {
      const res = await joinClanApi(cleaned);
      onSyncState(res.state);
      setMyClanDetail(res.clan);
      setLeaderboard(res.leaderboard);
      setJoinQuery("");
      setNotice(`Joined clan [${res.clan.tag}] ${res.clan.name}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join clan.");
    } finally {
      setBusy(null);
    }
  };

  const handleLeave = async () => {
    setBusy("leave");
    setError(null);
    setNotice(null);
    try {
      const res = await leaveClanApi();
      onSyncState(res.state);
      setMyClanDetail(null);
      setLeaderboard(res.leaderboard);
      setNotice(
        res.disbanded
          ? `Left and disbanded [${res.clanName}] (no remaining members).`
          : `Left clan [${res.clanName}].`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not leave clan.");
    } finally {
      setBusy(null);
    }
  };

  const handleDonate = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(donateAmount);
    if (!Number.isInteger(amt) || amt < 10) {
      setError("Enter a whole-number Gold donation of at least 10 Gold.");
      return;
    }
    setBusy("donate");
    setError(null);
    setNotice(null);
    try {
      const res = await donateToClanApi(amt);
      onSyncState(res.state);
      setMyClanDetail(res.clan);
      setLeaderboard(res.leaderboard);
      setNotice(
        `Donated ${res.donated.toLocaleString()} Gold to [${res.clan.tag}] treasury (Level ${res.clan.level}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not donate Gold.");
    } finally {
      setBusy(null);
    }
  };

  const handleUpgrade = async (perk: "work" | "drop") => {
    setBusy(`upgrade:${perk}`);
    setError(null);
    setNotice(null);
    try {
      const res = await upgradeClanPerkApi(perk);
      onSyncState(res.state);
      setMyClanDetail(res.clan);
      setLeaderboard(res.leaderboard);
      setNotice(
        `Upgraded ${perk === "work" ? "Work Gold Boost" : "Drop Cooldown Boost"} to Level ${res.newLevel} (-${res.costGold.toLocaleString()} treasury Gold).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upgrade clan perk.");
    } finally {
      setBusy(null);
    }
  };

  const workNextCost = myClanDetail ? CLAN_PERK_BASE_COST * (myClanDetail.workBoostLevel + 1) : 0;
  const dropNextCost = myClanDetail ? CLAN_PERK_BASE_COST * (myClanDetail.dropBoostLevel + 1) : 0;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Clans &amp; Guilds
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Found or join a collector clan to pool Gold into permanent Work Boost (+5% Gold/lvl) and
            Drop Boost (-15s drop cooldown/lvl) perks (
            <code className="font-mono text-[#D6DCE8]">k!clan</code> /{" "}
            <code className="font-mono text-[#D6DCE8]">k!guild</code>).
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-3.5 py-2 font-mono text-xs text-[#FFE27A] tabular-nums">
          <Coins className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{state.inventory.gold.toLocaleString()} Gold</span>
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

      {myClanDetail ? (
        <section
          aria-label="Your clan management"
          data-testid="my-clan-panel"
          className="space-y-5 rounded-xl border border-[#2C3347] bg-[#11141C] p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E2330] pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="rounded border border-[#5D4B24] bg-[#221C0F] px-2 py-0.5 font-mono text-xs font-bold text-[#FFE27A]">
                  [{myClanDetail.tag}]
                </span>
                <h2 className="text-xl font-bold text-[#F5F7FB]">{myClanDetail.name}</h2>
              </div>
              <p className="font-mono text-xs text-[#9AA3B5] tabular-nums">
                Level {myClanDetail.level} · {myClanDetail.memberCount} member
                {myClanDetail.memberCount === 1 ? "" : "s"} · Treasury:{" "}
                <strong className="text-[#FFE27A]">
                  {myClanDetail.treasuryGold.toLocaleString()}g
                </strong>{" "}
                · Combined Effort:{" "}
                <strong className="text-[#7CE0A6]">
                  {myClanDetail.totalEffort.toLocaleString()}
                </strong>
              </p>
            </div>

            <button
              type="button"
              disabled={busy === "leave"}
              onClick={() => void handleLeave()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#3B2630] bg-[#1D1217] px-3.5 py-1.5 text-xs font-semibold text-[#FFB5BE] hover:border-[#E04F5F] hover:text-white cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{busy === "leave" ? "Leaving..." : "Leave Clan"}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Donate Gold */}
            <form
              onSubmit={(e) => void handleDonate(e)}
              className="flex flex-col justify-between gap-3 rounded-lg border border-[#1E2434] bg-[#0D1018] p-4"
            >
              <div className="space-y-1">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#F5F7FB]">
                  <Coins className="h-4 w-4 text-[#FFE27A]" aria-hidden="true" />
                  <span>Donate to Treasury</span>
                </h3>
                <p className="text-xs text-[#8F99AC]">
                  Every 500 pooled Gold advances Clan Level and funds perk upgrades.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={10}
                  step={10}
                  value={donateAmount}
                  onChange={(e) => setDonateAmount(e.target.value)}
                  aria-label="Gold amount to donate"
                  className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-[#252B3B] bg-[#121621] px-3 font-mono text-xs text-[#FFE27A] tabular-nums"
                />
                <button
                  type="submit"
                  disabled={busy === "donate"}
                  className="min-h-[38px] rounded-lg bg-[#E04F5F] px-4 text-xs font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer"
                >
                  Donate
                </button>
              </div>
            </form>

            {/* Work Boost Perk */}
            <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#1E2434] bg-[#0D1018] p-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#F5F7FB]">
                    <Zap className="h-4 w-4 text-[#7CE0A6]" aria-hidden="true" />
                    <span>Work Gold Boost</span>
                  </h3>
                  <span className="font-mono text-xs text-[#7CE0A6] tabular-nums">
                    Lv {myClanDetail.workBoostLevel}/{CLAN_MAX_PERK_LEVEL}
                  </span>
                </div>
                <p className="text-xs text-[#8F99AC]">
                  Active bonus: +{myClanDetail.workBoostLevel * 5}% Gold on every{" "}
                  <code className="font-mono">k!work</code> shift.
                </p>
              </div>
              <button
                type="button"
                disabled={
                  busy === "upgrade:work" ||
                  myClanDetail.workBoostLevel >= CLAN_MAX_PERK_LEVEL ||
                  myClanDetail.treasuryGold < workNextCost
                }
                onClick={() => void handleUpgrade("work")}
                className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                  myClanDetail.workBoostLevel < CLAN_MAX_PERK_LEVEL &&
                  myClanDetail.treasuryGold >= workNextCost
                    ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                    : "border border-[#252B3B] bg-[#121621] text-[#697388] cursor-not-allowed"
                }`}
              >
                {myClanDetail.workBoostLevel >= CLAN_MAX_PERK_LEVEL
                  ? "Max Level Reached"
                  : `Upgrade (${workNextCost.toLocaleString()}g treasury)`}
              </button>
            </div>

            {/* Drop Boost Perk */}
            <div className="flex flex-col justify-between gap-3 rounded-lg border border-[#1E2434] bg-[#0D1018] p-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#F5F7FB]">
                    <Sparkles className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
                    <span>Drop Cooldown Boost</span>
                  </h3>
                  <span className="font-mono text-xs text-[#62C8F5] tabular-nums">
                    Lv {myClanDetail.dropBoostLevel}/{CLAN_MAX_PERK_LEVEL}
                  </span>
                </div>
                <p className="text-xs text-[#8F99AC]">
                  Active bonus: -{myClanDetail.dropBoostLevel * 15}s off your 3-Card Drop cooldown.
                </p>
              </div>
              <button
                type="button"
                disabled={
                  busy === "upgrade:drop" ||
                  myClanDetail.dropBoostLevel >= CLAN_MAX_PERK_LEVEL ||
                  myClanDetail.treasuryGold < dropNextCost
                }
                onClick={() => void handleUpgrade("drop")}
                className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                  myClanDetail.dropBoostLevel < CLAN_MAX_PERK_LEVEL &&
                  myClanDetail.treasuryGold >= dropNextCost
                    ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                    : "border border-[#252B3B] bg-[#121621] text-[#697388] cursor-not-allowed"
                }`}
              >
                {myClanDetail.dropBoostLevel >= CLAN_MAX_PERK_LEVEL
                  ? "Max Level Reached"
                  : `Upgrade (${dropNextCost.toLocaleString()}g treasury)`}
              </button>
            </div>
          </div>

          {/* Roster */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8F99AC]">
              Clan Members ({myClanDetail.members.length})
            </h3>
            <div className="divide-y divide-[#1A202E] rounded-lg border border-[#1E2434] bg-[#0D1018]">
              {myClanDetail.members.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    {m.role === "leader" && (
                      <Crown className="h-3.5 w-3.5 text-[#FFE27A]" aria-hidden="true" />
                    )}
                    <span className="font-medium text-[#F5F7FB]">
                      {formatMemberLabel(m.userId)}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-[#7D879D]">{m.role}</span>
                  </div>
                  <span className="font-mono text-[#FFE27A] tabular-nums">
                    {m.donatedGold.toLocaleString()}g donated
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Create Clan */}
          <section className="rounded-xl border border-[#1E2330] bg-[#11141C] p-5">
            <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-[#F5F7FB]">
              <PlusCircle className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
              <span>Found a New Clan</span>
            </h2>
            <p className="mb-4 text-xs text-[#8F99AC]">
              Costs <strong className="font-mono text-[#FFE27A]">{CLAN_CREATE_GOLD_COST} Gold</strong>{" "}
              charter fee to establish your clan. Donate Gold afterward to grow the treasury and unlock perks.
            </p>
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_1fr]">
                <label className="flex flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
                  <span>Tag (2–5 chars)</span>
                  <input
                    type="text"
                    maxLength={5}
                    value={clanTag}
                    onChange={(e) => setClanTag(e.target.value.toUpperCase())}
                    placeholder="KGR"
                    aria-label="Clan tag"
                    data-testid="clan-tag-input"
                    className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 font-mono text-xs uppercase text-white"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
                  <span>Clan Name (3–28 chars)</span>
                  <input
                    type="text"
                    maxLength={28}
                    value={clanName}
                    onChange={(e) => setClanName(e.target.value)}
                    placeholder="Crimson Archive"
                    aria-label="Clan name"
                    data-testid="clan-name-input"
                    className="min-h-[38px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 text-xs text-white"
                  />
                </label>
              </div>
              <button
                type="submit"
                data-testid="create-clan-btn"
                disabled={busy === "create" || state.inventory.gold < CLAN_CREATE_GOLD_COST}
                className={`inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                  state.inventory.gold >= CLAN_CREATE_GOLD_COST
                    ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                    : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                }`}
              >
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {busy === "create"
                    ? "Founding..."
                    : state.inventory.gold >= CLAN_CREATE_GOLD_COST
                      ? `Create Clan (${CLAN_CREATE_GOLD_COST} Gold)`
                      : `Need ${CLAN_CREATE_GOLD_COST} Gold to Found`}
                </span>
              </button>
            </form>
          </section>

          {/* Join Clan */}
          <section className="flex flex-col justify-between rounded-xl border border-[#1E2330] bg-[#11141C] p-5">
            <div>
              <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-[#F5F7FB]">
                <Users className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
                <span>Join an Existing Clan</span>
              </h2>
              <p className="mb-4 text-xs text-[#8F99AC]">
                Enter an existing clan tag or name, or pick one from the live Clan Leaderboard
                below.
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleJoin(joinQuery);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={joinQuery}
                onChange={(e) => setJoinQuery(e.target.value)}
                placeholder="Enter clan tag or name..."
                aria-label="Clan tag or name to join"
                className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 text-xs text-white"
              />
              <button
                type="submit"
                disabled={Boolean(busy)}
                className="min-h-[40px] rounded-lg border border-[#2C3347] bg-[#161B28] px-4 text-xs font-semibold text-white hover:border-[#E04F5F] cursor-pointer"
              >
                Join
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Live Real Clan Leaderboard */}
      <section className="overflow-hidden rounded-xl border border-[#1E2330] bg-[#11141C]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2330] bg-[#141824] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#FFE27A]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Live Clan Leaderboard</h2>
          </div>
          <span className="font-mono text-xs text-[#8F99AC]">
            100% Real Player Clans · Ranked by Total Effort &amp; Level
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#9AA3B5]">Loading clans...</div>
        ) : leaderboard.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-[#F5F7FB]">No clans founded yet</p>
            <p className="mt-1 text-xs text-[#8F99AC]">
              Earn {CLAN_CREATE_GOLD_COST} Gold and found the first real clan above or with{" "}
              <code className="font-mono">k!clan create &lt;tag&gt; &lt;name&gt;</code>.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#1A202E]">
            {leaderboard.map((entry) => {
              const isMine = state.clan?.clanId === entry.clanId;
              return (
                <div
                  key={entry.clanId}
                  className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${
                    isMine ? "bg-[#1A1420]" : ""
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 font-mono text-sm font-bold text-[#FFE27A] tabular-nums">
                      #{entry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#F5F7FB]">
                        <span className="mr-1.5 font-mono text-xs text-[#FFE27A]">
                          [{entry.tag}]
                        </span>
                        {entry.name}
                      </p>
                      <p className="font-mono text-[11px] text-[#8F99AC] tabular-nums">
                        Lv {entry.level} · {entry.memberCount} member
                        {entry.memberCount === 1 ? "" : "s"} · Work +{entry.workBoostLevel * 5}% ·
                        Drop -{entry.dropBoostLevel * 15}s
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-semibold text-[#D6DCE8] tabular-nums">
                      {entry.totalEffort.toLocaleString()} Effort
                    </span>
                    {!state.clan && (
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void handleJoin(entry.tag)}
                        className="rounded-md border border-[#2C3347] bg-[#161B28] px-3 py-1 text-xs font-semibold text-[#EEF1F6] hover:border-[#E04F5F] cursor-pointer"
                      >
                        Join
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

import { Coins, Flame, Layers, Shield, Sparkles, Trophy, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type ClanLeaderboardEntryApi,
  type LeaderboardCategoryApi,
  type LeaderboardEntryApi,
  fetchClanLeaderboardApi,
  fetchLeaderboardApi,
} from "../engine/apiClient";

type ExtendedLeaderboardCategory = LeaderboardCategoryApi | "clans";

const CATEGORIES: {
  id: ExtendedLeaderboardCategory;
  label: string;
  description: string;
  icon: typeof Zap;
}[] = [
  {
    id: "effort",
    label: "Total Effort",
    description: "Summed worker Effort across every card in a collector's vault",
    icon: Zap,
  },
  {
    id: "mints",
    label: "5★ Natural Mints",
    description: "Organically pulled 5★ Natural Mint cards",
    icon: Sparkles,
  },
  {
    id: "gold",
    label: "Richest Gold",
    description: "Highest liquid Gold treasury balances",
    icon: Coins,
  },
  {
    id: "streak",
    label: "Daily Streaks",
    description: "Longest consecutive Daily Stipend claim streaks",
    icon: Flame,
  },
  {
    id: "cards",
    label: "Largest Vaults",
    description: "Most total KAGERA cards owned",
    icon: Layers,
  },
  {
    id: "clans",
    label: "Clans",
    description: "Real player clans ranked by combined Effort and Clan Level",
    icon: Shield,
  },
];

function formatCollectorLabel(userId: string, currentUserId: string | null): string {
  if (/^\d{15,22}$/.test(userId)) return `Discord Collector #${userId.slice(-4)}`;
  if (currentUserId && userId === currentUserId) return "Web Studio Vault";
  return userId;
}

export function LeaderboardView() {
  const [category, setCategory] = useState<ExtendedLeaderboardCategory>("effort");
  const [entries, setEntries] = useState<LeaderboardEntryApi[]>([]);
  const [clanEntries, setClanEntries] = useState<ClanLeaderboardEntryApi[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCategory = useCallback(async (cat: ExtendedLeaderboardCategory) => {
    setLoading(true);
    setError(null);
    try {
      if (cat === "clans") {
        const res = await fetchClanLeaderboardApi();
        setClanEntries(res.entries);
        setCurrentUserId(res.currentUserId);
      } else {
        const res = await fetchLeaderboardApi(cat);
        setEntries(res.entries);
        setCurrentUserId(res.currentUserId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leaderboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategory(category);
  }, [category, loadCategory]);

  const activeMeta = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Leaderboards
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Live server rankings shared across Web Studio and Discord (
            <code className="font-mono text-[#D6DCE8]">k!lb</code> ·{" "}
            <code className="font-mono text-[#D6DCE8]">k!clan lb</code>).
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Leaderboard ranking categories"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1E2330] bg-[#12151E] p-1"
        >
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = cat.id === category;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                data-testid={`leaderboard-tab-${cat.id}`}
                aria-selected={active}
                onClick={() => setCategory(cat.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-[#23293A] text-white"
                    : "text-[#9AA3B5] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{cat.label}</span>
              </button>
            );
          })}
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

      <section className="rounded-xl border border-[#1E2330] bg-[#11141C] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2330] bg-[#141824] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-[#FFE27A]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#F5F7FB]">{activeMeta.label}</h2>
          </div>
          <p className="text-xs text-[#8F99AC]">{activeMeta.description}</p>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#9AA3B5]">Loading rankings...</div>
        ) : category === "clans" ? (
          clanEntries.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#8F99AC]">
              No clans founded yet. Create the first real clan in the Clans tab or via{" "}
              <code className="font-mono text-[#D6DCE8]">k!clan create</code>.
            </div>
          ) : (
            <div className="divide-y divide-[#1A202E]">
              {clanEntries.map((clan) => {
                const rankColor =
                  clan.rank === 1
                    ? "text-[#FFE27A]"
                    : clan.rank === 2
                      ? "text-[#DCE4F2]"
                      : clan.rank === 3
                        ? "text-[#E6A972]"
                        : "text-[#7D879D]";
                return (
                  <div
                    key={clan.clanId}
                    data-testid={`clan-leaderboard-row-${clan.rank}`}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className={`w-8 shrink-0 font-mono text-sm font-bold tabular-nums ${rankColor}`}
                      >
                        #{clan.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#F5F7FB]">
                          <span className="mr-1.5 font-mono text-xs text-[#FFE27A]">
                            [{clan.tag}]
                          </span>
                          {clan.name}
                        </p>
                        <p className="font-mono text-[11px] text-[#8F99AC] tabular-nums">
                          Lv {clan.level} · {clan.memberCount} member
                          {clan.memberCount === 1 ? "" : "s"} · Treasury{" "}
                          {clan.treasuryGold.toLocaleString()}g
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-semibold text-[#D6DCE8] tabular-nums sm:text-sm">
                      {clan.totalEffort.toLocaleString()} Effort
                    </span>
                  </div>
                );
              })}
            </div>
          )
        ) : entries.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#8F99AC]">
            No ranked collectors yet. Pull cards and claim dailies to claim the #1 spot!
          </div>
        ) : (
          <div className="divide-y divide-[#1A202E]">
            {entries.map((entry) => {
              const isYou = currentUserId !== null && entry.userId === currentUserId;
              const rankColor =
                entry.rank === 1
                  ? "text-[#FFE27A]"
                  : entry.rank === 2
                    ? "text-[#DCE4F2]"
                    : entry.rank === 3
                      ? "text-[#E6A972]"
                      : "text-[#7D879D]";
              return (
                <div
                  key={entry.userId}
                  data-testid={`leaderboard-row-${entry.rank}`}
                  className={`flex items-center justify-between gap-4 px-5 py-3.5 ${
                    isYou ? "bg-[#1A1420]" : ""
                  }`}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span
                      className={`w-8 shrink-0 font-mono text-sm font-bold tabular-nums ${rankColor}`}
                    >
                      #{entry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#F5F7FB]">
                        {formatCollectorLabel(entry.userId, currentUserId)}
                        {isYou && (
                          <span className="ml-2 rounded border border-[#5B2530] bg-[#29131B] px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[#FFB5BE]">
                            You
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-[#D6DCE8] tabular-nums sm:text-sm">
                    {entry.summaryText}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}


import { Check, Clock, Copy, Search, Terminal, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  BOT_COMMANDS,
  BOT_COMMAND_CATEGORIES,
  type BotCommandCategoryId,
  filterBotCommands,
  formatCommandAliases,
  formatCommandExample,
  formatCommandSyntax,
} from "../data/commands";

const PREFIX_PRESETS: { value: string; label: string; hint: string }[] = [
  { value: "k!", label: "k!", hint: "Default" },
  { value: "k", label: "k", hint: "Karuta Short" },
  { value: "!", label: "!", hint: "Bang" },
  { value: ".", label: ".", hint: "Dot" },
];

export function CommandsView() {
  const [prefix, setPrefix] = useState<string>("k!");
  const [category, setCategory] = useState<BotCommandCategoryId | "all">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredCommands = useMemo(
    () => filterBotCommands(category, searchQuery),
    [category, searchQuery]
  );

  const groupedSections = useMemo(() => {
    const categoriesToShow =
      category === "all"
        ? BOT_COMMAND_CATEGORIES
        : BOT_COMMAND_CATEGORIES.filter((c) => c.id === category);

    return categoriesToShow
      .map((cat) => ({
        category: cat,
        commands: filteredCommands.filter((cmd) => cmd.category === cat.id),
      }))
      .filter((group) => group.commands.length > 0);
  }, [category, filteredCommands]);

  const handleCopyCommand = (id: string, text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1500);
  };

  return (
    <div className="flex flex-col gap-6" data-testid="commands-view">
      {/* Page Header + Prefix Preview */}
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
              Discord Bot Commands
            </h1>
            <span className="rounded-md border border-[#2C3347] bg-[#141824] px-2 py-0.5 font-mono text-xs font-semibold text-[#F5D378]">
              {prefix}help
            </span>
          </div>
          <p className="text-sm text-[#9AA3B5]">
            Karuta-style prefix and slash commands for KAGERA. Run{" "}
            <code className="rounded bg-[#161B28] px-1.5 py-0.5 font-mono text-xs text-[#EEF1F6]">
              k!prefix k
            </code>{" "}
            in Discord anytime to switch to short prefixes like{" "}
            <code className="font-mono text-xs text-[#CFD6E3]">kd</code>,{" "}
            <code className="font-mono text-xs text-[#CFD6E3]">kc</code>, and{" "}
            <code className="font-mono text-xs text-[#CFD6E3]">krm</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[#8F99AC]">Preview prefix:</span>
          <div
            role="group"
            aria-label="Preview command prefix"
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E2330] bg-[#12151E] p-1"
          >
            {PREFIX_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => setPrefix(preset.value)}
                aria-pressed={prefix === preset.value}
                className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  prefix === preset.value
                    ? "bg-[#E04F5F] text-white"
                    : "text-[#9AA3B5] hover:text-white"
                }`}
              >
                {preset.label}{" "}
                <span className="font-sans text-[10px] font-normal opacity-80">
                  ({preset.hint})
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Search + Category Filter Bar */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6F7A91]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search commands (e.g. drop, ${prefix}cd, remind)...`}
            aria-label="Search Discord bot commands"
            className="min-h-[40px] w-full rounded-lg border border-[#252B3B] bg-[#11141C] py-2 pr-9 pl-9 text-sm text-[#F5F7FB] placeholder:text-[#6B758A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear command search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#8F99AC] hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter commands by category"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1E2330] bg-[#12151E] p-1"
        >
          <button
            type="button"
            onClick={() => setCategory("all")}
            aria-pressed={category === "all"}
            className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              category === "all"
                ? "bg-[#23293A] text-white"
                : "text-[#9AA3B5] hover:text-white"
            }`}
          >
            All ({BOT_COMMANDS.length})
          </button>
          {BOT_COMMAND_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              aria-pressed={category === cat.id}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                category === cat.id
                  ? "bg-[#23293A] text-white"
                  : "text-[#9AA3B5] hover:text-white"
              }`}
            >
              {cat.shortLabel}
            </button>
          ))}
        </div>
      </section>

      {/* Command Reference Sections */}
      {groupedSections.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-14 text-center">
          <Terminal className="mb-3 h-7 w-7 text-[#6E788E]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#F5F7FB]">No matching commands</h2>
          <p className="mt-1 max-w-md text-sm text-[#8F99AC]">
            Try searching by short alias (like <code className="font-mono">cd</code>,{" "}
            <code className="font-mono">rm</code>, or <code className="font-mono">lu</code>) or
            clear your filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setCategory("all");
              setSearchQuery("");
            }}
            className="mt-4 inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {groupedSections.map(({ category: cat, commands }) => (
            <section
              key={cat.id}
              aria-labelledby={`cmd-cat-${cat.id}`}
              className="rounded-xl border border-[#1E2330] bg-[#11141C] overflow-hidden"
            >
              <div className="border-b border-[#1D2230] bg-[#141824] px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2
                    id={`cmd-cat-${cat.id}`}
                    className="text-sm font-bold tracking-tight text-[#F5F7FB]"
                  >
                    {cat.label}
                  </h2>
                  <span className="text-xs text-[#8590A6]">{cat.description}</span>
                </div>
              </div>

              <div className="divide-y divide-[#1A1F2C]">
                {commands.map((cmd) => {
                  const syntax = formatCommandSyntax(cmd, prefix);
                  const aliases = formatCommandAliases(cmd, prefix);
                  const example = formatCommandExample(cmd, prefix);
                  const isCopied = copiedId === cmd.id;

                  return (
                    <div
                      key={cmd.id}
                      data-testid={`command-row-${cmd.id}`}
                      className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#141824]/70 sm:flex-row sm:items-start sm:justify-between sm:px-5"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="rounded-md border border-[#2A3145] bg-[#0D1018] px-2 py-0.5 font-mono text-xs font-bold text-[#F5F7FB]">
                            {syntax}
                          </code>
                          <span className="text-sm font-semibold text-[#DCE3F0]">{cmd.name}</span>
                          {cmd.cooldown && (
                            <span className="inline-flex items-center gap-1 rounded border border-[#322C20] bg-[#1B1811] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#F5D378]">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {cmd.cooldown}
                            </span>
                          )}
                        </div>

                        <p className="text-xs leading-relaxed text-[#9AA3B5]">{cmd.summary}</p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[11px] text-[#7D879D]">
                          {!cmd.isButtonAction && (
                            <span>
                              Slash:{" "}
                              <code className="font-mono text-[#B7C1D6]">{cmd.slash}</code>
                            </span>
                          )}
                          {aliases.length > 0 && (
                            <span>
                              Aliases:{" "}
                              <span className="font-mono text-[#B7C1D6]">
                                {aliases.join(", ")}
                              </span>
                            </span>
                          )}
                          <span>
                            Example:{" "}
                            <code className="font-mono text-[#9AE6B4]">{example}</code>
                          </span>
                        </div>
                      </div>

                      {!cmd.isButtonAction && (
                        <button
                          type="button"
                          onClick={() => handleCopyCommand(cmd.id, example)}
                          aria-label={`Copy example ${example}`}
                          className={`inline-flex min-h-[32px] shrink-0 items-center justify-center gap-1.5 self-start rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                            isCopied
                              ? "border-[#2D5E43] bg-[#13261C] text-[#9AE6B4]"
                              : "border-[#252C3F] bg-[#151A26] text-[#C4CCDC] hover:border-[#E04F5F] hover:text-white"
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

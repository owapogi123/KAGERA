import { AnimatePresence, motion } from "framer-motion";
import { Check, Clock, Copy, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  BOT_COMMANDS,
  BOT_COMMAND_CATEGORIES,
  type BotCommandCategoryId,
  filterBotCommands,
  formatCommandExample,
  formatCommandSyntax,
} from "../../data/commands";
import {
  SLASH_EASE,
  SPRING_BLADE,
  VIEWPORT_REVEAL,
  slashRevealVariant,
} from "../motion/variants";
import { KageraButton } from "./KageraButton";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

const PREFIX_OPTIONS = ["k", "k!", "!", "."];
const INITIAL_VISIBLE = 8;

export function CommandAtlas() {
  const [prefix, setPrefix] = useState("k");
  const [category, setCategory] = useState<BotCommandCategoryId | "all">("all");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterBotCommands(category, query),
    [category, query]
  );

  const displayed =
    expanded || query.trim().length > 0 ? filtered : filtered.slice(0, INITIAL_VISIBLE);

  const handleCopy = (id: string, text: string, x: number, y: number) => {
    dispatchSakugaStrike(x, y, "ink");
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1500);
  };

  return (
    <section
      id="commands"
      aria-labelledby="commands-atlas-heading"
      className="relative bg-[#EFECE4] py-24 text-[#0B0B0D] sm:py-32"
    >
      <div aria-hidden="true" className="paper-grain pointer-events-none absolute inset-0" />

      <div className="relative z-10 mx-auto max-w-[1400px] px-5 sm:px-9">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-16">
          {/* LEFT STICKY SPECIMEN MANUAL SIDEBAR (Reference 2 Layout DNA) */}
          <motion.div
            variants={slashRevealVariant}
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_REVEAL}
            className="lg:sticky lg:top-24 lg:col-span-4 lg:self-start"
          >
            <div className="mb-4 flex items-center gap-3 font-mono text-[11px] font-bold tracking-[0.28em] text-[#D91B24] uppercase">
              <span className="h-[2px] w-8 bg-[#D91B24]" aria-hidden="true" />
              <span>CHAPTER 04 // FIELD MANUAL</span>
            </div>

            <h2
              id="commands-atlas-heading"
              className="font-display text-4xl leading-[0.98] font-black tracking-[-0.03em] text-[#0B0B0D] uppercase sm:text-5xl"
            >
              FAST ALIASES.
              <span className="font-editorial mt-1 block text-[1.12em] font-bold text-[#D91B24] normal-case italic">
                Zero Friction.
              </span>
            </h2>

            <p className="mt-4 text-sm leading-relaxed font-medium text-[#3A3935]">
              Run slash commands or swap your personal speed-prefix anytime with{" "}
              <code className="border border-[#0B0B0D] bg-[#0B0B0D] px-1.5 py-0.5 font-mono text-xs text-[#EFECE4]">
                k!prefix k
              </code>{" "}
              for instant drops.
            </p>

            {/* Stark Ink-Bordered Search Input */}
            <div className="relative mt-7 border-b-[2px] border-[#0B0B0D] pb-2 focus-within:border-[#D91B24]">
              <Search
                className="pointer-events-none absolute top-1.5 left-0 h-4 w-4 text-[#0B0B0D]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Filter (${prefix}d, ${prefix}value, ${prefix}event, ${prefix}codex)...`}
                aria-label="Search KAGERA commands"
                className="w-full bg-transparent py-1 pr-7 pl-7 font-mono text-sm font-semibold text-[#0B0B0D] placeholder:text-[#78746A] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear command search"
                  className="absolute top-1 right-0 p-1 text-[#0B0B0D] hover:text-[#D91B24] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Square-Cut Prefix Switcher */}
            <div className="mt-6 flex items-center justify-between gap-3">
              <span className="font-mono text-[10px] font-bold tracking-[0.22em] text-[#53514B] uppercase">
                PREVIEW PREFIX
              </span>
              <div
                role="group"
                aria-label="Choose prefix preview"
                className="inline-flex border-[1.5px] border-[#0B0B0D] bg-[#F6F4EE]"
              >
                {PREFIX_OPTIONS.map((opt) => {
                  const active = opt === prefix;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setPrefix(opt)}
                      aria-pressed={active}
                      className={`relative border-r border-[#0B0B0D]/20 px-3 py-1.5 font-mono text-xs font-bold transition-colors last:border-r-0 cursor-pointer ${
                        active
                          ? "text-[#EFECE4]"
                          : "text-[#0B0B0D] hover:bg-[#0B0B0D]/10"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="atlas-prefix-block"
                          transition={SPRING_BLADE}
                          className="absolute inset-0 bg-[#D91B24]"
                        />
                      )}
                      <span className="relative z-10">{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Numbered Editorial Category Ledger */}
            <div
              role="group"
              aria-label="Filter by category"
              className="mt-7 flex flex-wrap gap-1.5 lg:flex-col lg:gap-1"
            >
              <button
                type="button"
                onClick={() => {
                  setCategory("all");
                  setExpanded(false);
                }}
                aria-pressed={category === "all"}
                className={`relative flex items-center justify-between border px-3.5 py-2.5 text-left font-display text-[11px] font-bold tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                  category === "all"
                    ? "border-[#0B0B0D] bg-[#0B0B0D] text-[#EFECE4]"
                    : "border-[#0B0B0D]/20 bg-[#F6F4EE] text-[#0B0B0D] hover:border-[#0B0B0D]"
                }`}
              >
                <span>All Commands</span>
                <span className="ml-3 font-mono text-[11px] opacity-75">
                  {BOT_COMMANDS.length}
                </span>
              </button>

              {BOT_COMMAND_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                const count = BOT_COMMANDS.filter((c) => c.category === cat.id).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setCategory(cat.id);
                      setExpanded(true);
                    }}
                    aria-pressed={active}
                    className={`relative flex items-center justify-between border px-3.5 py-2.5 text-left font-display text-[11px] font-bold tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                      active
                        ? "border-[#0B0B0D] bg-[#0B0B0D] text-[#EFECE4]"
                        : "border-[#0B0B0D]/20 bg-[#F6F4EE] text-[#0B0B0D] hover:border-[#0B0B0D]"
                    }`}
                  >
                    <span>{cat.shortLabel}</span>
                    <span className="ml-3 font-mono text-[11px] opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>

          {/* RIGHT: Crisp Japanese Print Specimen Command Index */}
          <div className="lg:col-span-8">
            <div className="divide-y-[1.5px] divide-[#0B0B0D]/20 border-y-[2px] border-[#0B0B0D] bg-[#F6F4EE]/75">
              <AnimatePresence mode="popLayout">
                {displayed.map((cmd) => {
                  const syntax = formatCommandSyntax(cmd, prefix);
                  const example = formatCommandExample(cmd, prefix);
                  const isCopied = copiedId === cmd.id;

                  return (
                    <motion.div
                      key={cmd.id}
                      layout
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.22, ease: SLASH_EASE }}
                      className="group relative flex flex-col justify-between gap-4 px-5 py-5 transition-colors hover:bg-[#0B0B0D]/[0.04] sm:flex-row sm:items-center"
                    >
                      {/* Surgical Vermilion Left Blade Indicator */}
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-[4px] origin-top scale-y-0 bg-[#D91B24] transition-transform duration-200 group-hover:scale-y-100"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="font-display text-sm font-black tracking-tight text-[#0B0B0D] uppercase">
                            {cmd.name}
                          </h3>
                          <code className="max-w-full overflow-x-auto whitespace-nowrap border border-[#0B0B0D] bg-[#0B0B0D] px-2.5 py-0.5 font-mono text-xs font-bold text-[#EFECE4]">
                            {syntax}
                          </code>
                          {!cmd.isButtonAction && (
                            <span className="font-mono text-[11px] font-bold text-[#53514B]">
                              {cmd.slash}
                            </span>
                          )}
                          {cmd.cooldown && (
                            <span className="inline-flex items-center gap-1 border border-[#D91B24]/45 bg-[#D91B24]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#9C1118]">
                              <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                              {cmd.cooldown}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed font-medium text-[#3F3E39] sm:text-[13px]">
                          {cmd.summary}
                        </p>
                      </div>

                      {!cmd.isButtonAction && (
                        <button
                          type="button"
                          onClick={(e) =>
                            handleCopy(cmd.id, example, e.clientX, e.clientY)
                          }
                          aria-label={`Copy ${example}`}
                          className={`chamfer-sm inline-flex shrink-0 items-center gap-1.5 self-start border-[1.5px] px-3.5 py-2 font-mono text-[11px] font-bold transition-colors cursor-pointer sm:self-center ${
                            isCopied
                              ? "border-[#0B0B0D] bg-[#D91B24] text-[#EFECE4]"
                              : "border-[#0B0B0D] bg-[#EFECE4] text-[#0B0B0D] hover:bg-[#0B0B0D] hover:text-[#EFECE4]"
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>COPIED</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              <span>{example}</span>
                            </>
                          )}
                        </button>
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>

            {filtered.length > INITIAL_VISIBLE && query.trim().length === 0 && (
              <div className="mt-8 flex justify-center lg:justify-start">
                <KageraButton
                  variant="outline-light"
                  size="md"
                  strikeMode="ink"
                  onClick={() => setExpanded((v) => !v)}
                >
                  {expanded
                    ? "Collapse Command Atlas"
                    : `View All ${filtered.length} Commands`}
                </KageraButton>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

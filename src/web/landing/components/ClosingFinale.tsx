import { motion } from "framer-motion";
import { ArrowRight, Check, Copy } from "lucide-react";
import { useState } from "react";
import { DEFAULT_DISCORD_SERVER_INVITE } from "../data/links";
import { VIEWPORT_REVEAL, slashRevealVariant } from "../motion/variants";
import { KageraButton } from "./KageraButton";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

interface ClosingFinaleProps {
  onOpenInvite: () => void;
}

export function ClosingFinale({ onOpenInvite }: ClosingFinaleProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyDrop = (e: React.MouseEvent<HTMLButtonElement>) => {
    dispatchSakugaStrike(e.clientX, e.clientY, "prism");
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText("/drop").catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <footer
      id="summon"
      className="relative overflow-hidden bg-[#0B0B0D] text-[#EFECE4]"
    >
      <div aria-hidden="true" className="ink-grain pointer-events-none absolute inset-0" />

      {/* Monumental Diagonal Vermilion Battle Slash Backdrop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1600 560"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <polygon
          points="-40,460 660,210 600,260 1640,35 1640,68 560,295 620,248 -40,498"
          fill="#D91B24"
          fillOpacity="0.88"
        />
        <line
          x1="0"
          y1="440"
          x2="1600"
          y2="16"
          stroke="#EFECE4"
          strokeOpacity="0.16"
          strokeWidth="1.5"
        />
      </svg>

      <div className="relative z-10 mx-auto max-w-[1400px] px-5 pt-24 pb-12 sm:px-9 sm:pt-32">
        <motion.div
          variants={slashRevealVariant}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_REVEAL}
          className="mx-auto flex max-w-3xl flex-col items-center text-center"
        >
          {/* Chamfered Official KAGERA Emblem */}
          <div className="relative mb-8">
            <span
              aria-hidden="true"
              className="chamfer-md absolute inset-0 translate-x-[5px] translate-y-[5px] bg-[#D91B24]"
            />
            <div className="chamfer-md relative h-24 w-24 overflow-hidden border-[2px] border-[#EFECE4] bg-[#070709]">
              <img
                src="/brand/kagera-model.jpg"
                alt="KAGERA Bot"
                className="h-full w-full object-cover"
              />
            </div>
          </div>

          <div className="mb-4 flex items-center justify-center gap-3 font-mono text-[10px] font-bold tracking-[0.3em] text-[#D91B24] uppercase">
            <span className="h-[1.5px] w-6 bg-[#D91B24]" aria-hidden="true" />
            <span>CHAPTER 05 // FINAL SUMMON</span>
            <span className="h-[1.5px] w-6 bg-[#D91B24]" aria-hidden="true" />
          </div>

          <h2 className="font-display text-4xl leading-[0.98] font-black tracking-[-0.03em] text-[#EFECE4] uppercase sm:text-6xl">
            BRING KAGERA TO
            <span className="font-editorial mt-1 block text-[1.12em] font-bold text-[#EFECE4] normal-case italic">
              Your Discord Server.
            </span>
          </h2>

          <p className="mt-5 max-w-lg text-sm leading-relaxed text-[#B8B4A9] sm:text-base">
            Free to invite, instant to run. Trigger your first 3-card full-art showdown in
            seconds and turn every channel into a collector warzone.
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-5">
            <KageraButton
              variant="bone"
              size="lg"
              strikeMode="crimson"
              onClick={onOpenInvite}
            >
              <span>Add to Discord</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </KageraButton>

            <KageraButton
              variant="outline-dark"
              size="lg"
              strikeMode="prism"
              onClick={handleCopyDrop}
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-[#18D688]" aria-hidden="true" />
                  <span>COPIED /DROP</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>COPY /DROP</span>
                </>
              )}
            </KageraButton>
          </div>
        </motion.div>

        {/* Brutalist Japanese Editorial Colophon */}
        <div className="mt-24 flex flex-col items-center justify-between gap-4 border-t-[1.5px] border-[#EFECE4]/20 pt-8 sm:flex-row">
          <div className="flex items-center gap-3">
            <span className="chamfer-sm h-8 w-8 overflow-hidden border border-[#EFECE4]/40 bg-[#070709]">
              <img
                src="/brand/kagera-model.jpg"
                alt="KAGERA"
                className="h-full w-full object-cover"
              />
            </span>
            <span className="font-display text-xs font-black tracking-[0.24em] text-[#EFECE4] uppercase">
              KAGERA
            </span>
            <span aria-hidden="true" className="font-mono text-[#D91B24]">
              //
            </span>
            <span className="font-mono text-[11px] text-[#9A968C]">
              カゲラ&apos;26 · ANIME CARD COLLECTOR BOT
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-6 font-mono text-[10px] font-bold tracking-[0.22em] text-[#9A968C] uppercase">
            <a href="#top" className="transition-colors hover:text-[#EFECE4]">
              00 TOP
            </a>
            <a href="#identity" className="transition-colors hover:text-[#EFECE4]">
              01 IDENTITY
            </a>
            <a href="#collection" className="transition-colors hover:text-[#EFECE4]">
              02 ARENA
            </a>
            <a href="#arsenal" className="transition-colors hover:text-[#EFECE4]">
              03 ARSENAL
            </a>
            <a href="#commands" className="transition-colors hover:text-[#EFECE4]">
              04 ATLAS
            </a>
            <a href="/terms" className="transition-colors hover:text-[#EFECE4]">
              TERMS
            </a>
            <a href="/privacy" className="transition-colors hover:text-[#EFECE4]">
              PRIVACY
            </a>
            <a
              href={DEFAULT_DISCORD_SERVER_INVITE}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#D91B24] transition-colors hover:text-[#EFECE4]"
            >
              DISCORD SERVER ↗
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}

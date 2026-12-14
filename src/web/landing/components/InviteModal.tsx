import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, ExternalLink, MessageSquare, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  DEFAULT_BOT_INVITE_URL,
  DEFAULT_DISCORD_SERVER_INVITE,
} from "../data/links";
import { SLASH_EASE } from "../motion/variants";
import { KageraButton } from "./KageraButton";
import { dispatchSakugaStrike } from "./SakugaVfxOverlay";

interface InviteModalProps {
  open: boolean;
  onClose: () => void;
}

const STARTER_COMMANDS = [
  { cmd: "/drop", desc: "Summon a live 3-card full-art drop in any channel" },
  { cmd: "k!d", desc: "Instant fast-prefix drop for competitive speed runs" },
  { cmd: "k!prefix k", desc: "Switch to ultra-short commands like kd, kc, kv" },
  { cmd: "/help", desc: "Browse every command interactively right inside Discord" },
];

export function InviteModal({ open, onClose }: InviteModalProps) {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [botInviteUrl, setBotInviteUrl] = useState(DEFAULT_BOT_INVITE_URL);
  const [serverInviteUrl, setServerInviteUrl] = useState(DEFAULT_DISCORD_SERVER_INVITE);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/api/public-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { botInviteUrl?: string; serverInviteUrl?: string } | null) => {
        if (!active || !data) return;
        if (typeof data.botInviteUrl === "string" && data.botInviteUrl.startsWith("https://")) {
          setBotInviteUrl(data.botInviteUrl);
        }
        if (typeof data.serverInviteUrl === "string" && data.serverInviteUrl.startsWith("https://")) {
          setServerInviteUrl(data.serverInviteUrl);
        }
      })
      .catch(() => {
        // Keep safe default invite links
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleCopy = (cmd: string, x: number, y: number) => {
    dispatchSakugaStrike(x, y, "crimson");
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(cmd).catch(() => {});
    }
    setCopiedCmd(cmd);
    window.setTimeout(() => {
      setCopiedCmd((prev) => (prev === cmd ? null : prev));
    }, 1500);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0B0B0D]/82 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.3, ease: SLASH_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[560px]"
          >
            {/* Brutalist Offset Vermilion Shadow Backing */}
            <div
              aria-hidden="true"
              className="chamfer-lg pointer-events-none absolute inset-0 translate-x-[8px] translate-y-[8px] bg-[#D91B24]"
            />

            <div className="chamfer-lg relative overflow-hidden border-[2px] border-[#0B0B0D] bg-[#EFECE4] text-[#0B0B0D]">
              {/* Top Crimson Header Band */}
              <div className="flex items-center justify-between border-b-[1.5px] border-[#0B0B0D] bg-[#0B0B0D] px-6 py-2.5 text-[#EFECE4]">
                <span className="font-mono text-[10px] font-bold tracking-[0.26em] uppercase">
                  SUMMON DOSSIER // KGR-BOT
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close invite modal"
                  className="inline-flex h-7 w-7 items-center justify-center border border-[#EFECE4]/30 text-[#EFECE4] transition-colors hover:border-[#D91B24] hover:bg-[#D91B24] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="p-6 sm:p-8">
                <div className="flex items-center gap-4">
                  <div className="chamfer-sm relative h-16 w-16 shrink-0 overflow-hidden border-[2px] border-[#0B0B0D] bg-[#0B0B0D]">
                    <img
                      src="/brand/kagera-model.jpg"
                      alt="KAGERA Bot"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div>
                    <span className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#D91B24] uppercase">
                      FREE FOR DISCORD SERVERS
                    </span>
                    <h2
                      id="invite-modal-title"
                      className="mt-0.5 font-display text-2xl font-black text-[#0B0B0D] uppercase"
                    >
                      SUMMON KAGERA
                    </h2>
                    <p className="text-xs font-medium text-[#53514B]">
                      Full-art anime drops, cosmetic forging &amp; atomic player trades.
                    </p>
                  </div>
                </div>

                {/* Quick Start Commands */}
                <div className="mt-6 space-y-2 border-y-[1.5px] border-[#0B0B0D] py-5">
                  <p className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#53514B] uppercase">
                    FIRST COMMANDS ONCE INVITED
                  </p>
                  {STARTER_COMMANDS.map((item) => {
                    const isCopied = copiedCmd === item.cmd;
                    return (
                      <div
                        key={item.cmd}
                        className="flex items-center justify-between gap-3 border border-[#0B0B0D]/20 bg-[#F6F4EE] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <code className="bg-[#0B0B0D] px-2 py-0.5 font-mono text-xs font-bold text-[#EFECE4]">
                            {item.cmd}
                          </code>
                          <p className="mt-1 truncate text-[11px] font-medium text-[#3F3E39]">
                            {item.desc}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleCopy(item.cmd, e.clientX, e.clientY)}
                          aria-label={`Copy ${item.cmd}`}
                          className={`inline-flex shrink-0 items-center gap-1 border-[1.5px] border-[#0B0B0D] px-2.5 py-1 font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                            isCopied
                              ? "bg-[#D91B24] text-[#EFECE4]"
                              : "bg-[#EFECE4] text-[#0B0B0D] hover:bg-[#0B0B0D] hover:text-[#EFECE4]"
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
                      </div>
                    );
                  })}
                </div>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <KageraButton
                    href={botInviteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="crimson"
                    size="md"
                    className="flex-1 whitespace-nowrap"
                  >
                    <span>Authorize on Discord</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </KageraButton>
                  <KageraButton
                    href={serverInviteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="outline-light"
                    size="md"
                    className="whitespace-nowrap"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#D91B24]" aria-hidden="true" />
                    <span>Join Server</span>
                  </KageraButton>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

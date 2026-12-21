import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "framer-motion";
import { ArrowUpRight, LogIn, LogOut, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { SLASH_EASE } from "../motion/variants";
import { KageraButton } from "./KageraButton";

interface AuthMeState {
  authenticated: boolean;
  oauthConfigured: boolean;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  } | null;
}

interface NavbarProps {
  onOpenInvite: () => void;
}

const NAV_LINKS = [
  { href: "#identity", code: "01", label: "Identity" },
  { href: "#collection", code: "02", label: "Drop Arena" },
  { href: "#frames", code: "03", label: "Frames" },
  { href: "#arsenal", code: "04", label: "Arsenal" },
  { href: "#commands", code: "05", label: "Atlas" },
];

export function Navbar({ onOpenInvite }: NavbarProps) {
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [auth, setAuth] = useState<AuthMeState>({
    authenticated: false,
    oauthConfigured: false,
    user: null,
  });

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: AuthMeState | null) => {
        if (active && data) setAuth(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setAuth((prev) => ({ ...prev, authenticated: false, user: null }));
    window.location.reload();
  };

  useMotionValueEvent(scrollY, "change", (latest) => {
    setScrolled(latest > 36);
  });

  return (
    <motion.header
      initial={{ y: -24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.6, ease: SLASH_EASE }}
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "border-b-[1.5px] border-[#0B0B0D] bg-[#EFECE4]/95 shadow-[0_8px_28px_rgba(11,11,13,0.12)] backdrop-blur-md"
          : "border-b border-[#0B0B0D]/15 bg-[#EFECE4]/85 backdrop-blur-sm"
      }`}
    >
      <div className="mx-auto flex max-w-[1400px] items-center justify-between px-5 py-3.5 sm:px-9">
        {/* Sharp Chamfered Architectural Brand Lockup */}
        <a
          href="#top"
          className="group inline-flex items-center gap-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D91B24]"
        >
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center">
            <span
              aria-hidden="true"
              className="chamfer-sm absolute inset-0 translate-x-[2.5px] translate-y-[2.5px] bg-[#D91B24] transition-transform duration-200 group-hover:translate-x-[4px] group-hover:translate-y-[4px]"
            />
            <span className="chamfer-sm relative z-10 h-full w-full overflow-hidden border-[1.5px] border-[#0B0B0D] bg-[#0B0B0D]">
              <img
                src="/brand/kagera-model.jpg"
                alt="KAGERA Bot"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </span>
          </span>

          <div className="flex flex-col leading-none">
            <span className="font-display text-[13px] font-black tracking-[0.22em] text-[#0B0B0D] uppercase">
              KAGERA
            </span>
            <span className="mt-1 font-mono text-[9px] font-bold tracking-[0.22em] text-[#53514B] uppercase">
              カゲラ&apos;26 // BOT
            </span>
          </div>
        </a>

        {/* Brutalist Specimen Navigation with Diagonal Slash Dividers */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-5 md:flex lg:gap-7"
        >
          {NAV_LINKS.map((item, idx) => (
            <div key={item.href} className="flex items-center gap-5 lg:gap-7">
              {idx > 0 && (
                <span
                  aria-hidden="true"
                  className="font-mono text-[11px] font-bold text-[#0B0B0D]/25 select-none"
                >
                  /
                </span>
              )}
              <a
                href={item.href}
                className="group relative inline-flex items-center gap-2 py-1 font-display text-[10px] font-bold tracking-[0.2em] text-[#0B0B0D]/80 uppercase transition-colors hover:text-[#0B0B0D] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D91B24]"
              >
                <span className="font-mono text-[9px] text-[#D91B24]">{item.code}</span>
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-0.5 h-[2px] origin-left scale-x-0 bg-[#D91B24] transition-transform duration-200 ease-out group-hover:scale-x-100"
                />
              </a>
            </div>
          ))}
        </nav>

        {/* Primary Chamfered CTA + Discord Vault Sync */}
        <div className="hidden items-center gap-2.5 md:flex">
          {auth.authenticated && auth.user ? (
            <div className="chamfer-sm inline-flex items-center gap-2 border-[1.5px] border-[#0B0B0D] bg-[#EFECE4] px-2.5 py-1.5">
              {auth.user.avatarUrl && (
                <img
                  src={auth.user.avatarUrl}
                  alt={auth.user.displayName}
                  className="h-5 w-5 rounded-full border border-[#0B0B0D]/30 object-cover"
                />
              )}
              <span className="max-w-[110px] truncate font-mono text-[10px] font-bold tracking-[0.12em] text-[#0B0B0D] uppercase">
                {auth.user.displayName}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out of Discord Vault"
                className="text-[#53514B] transition-colors hover:text-[#D91B24] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : auth.oauthConfigured ? (
            <a
              href="/api/auth/discord"
              className="chamfer-sm inline-flex items-center gap-1.5 border-[1.5px] border-[#0B0B0D] bg-transparent px-3 py-2 font-mono text-[10px] font-bold tracking-[0.16em] text-[#0B0B0D] uppercase transition-colors hover:bg-[#0B0B0D] hover:text-[#EFECE4]"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Vault Login</span>
            </a>
          ) : null}

          <KageraButton
            variant="ink"
            size="sm"
            strikeMode="crimson"
            onClick={onOpenInvite}
          >
            <span>Add to Discord</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </KageraButton>
        </div>

        {/* Mobile Menu Trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileOpen}
          className="chamfer-sm inline-flex h-11 w-11 items-center justify-center border-[1.5px] border-[#0B0B0D] bg-[#EFECE4] text-[#0B0B0D] transition-colors hover:bg-[#0B0B0D] hover:text-[#EFECE4] md:hidden cursor-pointer"
        >
          {mobileOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Brutalist Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.28, ease: SLASH_EASE }}
            className="overflow-hidden border-t-[1.5px] border-[#0B0B0D] bg-[#EFECE4] md:hidden"
          >
            <div className="flex flex-col divide-y divide-[#0B0B0D]/15 px-6 py-4">
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-between py-3.5 font-display text-xs font-bold tracking-[0.22em] text-[#0B0B0D] uppercase hover:text-[#D91B24]"
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[11px] text-[#D91B24]">/{item.code}</span>
                </a>
              ))}
              <div className="pt-4 pb-2">
                <KageraButton
                  variant="crimson"
                  size="md"
                  className="w-full"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenInvite();
                  }}
                >
                  <span>Add to Discord</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </KageraButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  );
}

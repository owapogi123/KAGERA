import { motion } from "framer-motion";
import type { MouseEvent, ReactNode } from "react";
import { dispatchSakugaStrike, type SakugaStrikeMode } from "./SakugaVfxOverlay";

export type KageraButtonVariant =
  | "ink"
  | "crimson"
  | "bone"
  | "outline-light"
  | "outline-dark";

interface BaseProps {
  children: ReactNode;
  variant?: KageraButtonVariant;
  size?: "sm" | "md" | "lg";
  strikeMode?: SakugaStrikeMode;
  className?: string;
  ariaLabel?: string;
}

type ButtonProps = BaseProps & {
  href?: undefined;
  type?: "button" | "submit" | "reset";
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
};

type AnchorProps = BaseProps & {
  href: string;
  target?: string;
  rel?: string;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
};

export type KageraButtonProps = ButtonProps | AnchorProps;

const VARIANT_STYLES: Record<
  KageraButtonVariant,
  {
    face: string;
    wipe: string;
    shadow: string;
    hoverText: string;
    notch: string;
  }
> = {
  ink: {
    face: "bg-[#0B0B0D] text-[#EFECE4] border-[#0B0B0D]",
    wipe: "bg-[#D91B24]",
    shadow: "bg-[#D91B24]",
    hoverText: "group-hover:text-[#EFECE4]",
    notch: "bg-[#D91B24] group-hover:bg-[#EFECE4]",
  },
  crimson: {
    face: "bg-[#D91B24] text-[#EFECE4] border-[#0B0B0D]",
    wipe: "bg-[#0B0B0D]",
    shadow: "bg-[#0B0B0D]",
    hoverText: "group-hover:text-[#EFECE4]",
    notch: "bg-[#EFECE4] group-hover:bg-[#D91B24]",
  },
  bone: {
    face: "bg-[#EFECE4] text-[#0B0B0D] border-[#EFECE4]",
    wipe: "bg-[#D91B24]",
    shadow: "bg-[#D91B24]",
    hoverText: "group-hover:text-[#EFECE4]",
    notch: "bg-[#D91B24] group-hover:bg-[#EFECE4]",
  },
  "outline-light": {
    face: "bg-[#EFECE4] text-[#0B0B0D] border-[#0B0B0D]",
    wipe: "bg-[#0B0B0D]",
    shadow: "bg-[#0B0B0D]",
    hoverText: "group-hover:text-[#EFECE4]",
    notch: "bg-[#D91B24] group-hover:bg-[#EFECE4]",
  },
  "outline-dark": {
    face: "bg-[#131317] text-[#EFECE4] border-[#EFECE4]/40",
    wipe: "bg-[#EFECE4]",
    shadow: "bg-[#D91B24]",
    hoverText: "group-hover:text-[#0B0B0D]",
    notch: "bg-[#D91B24] group-hover:bg-[#0B0B0D]",
  },
};

const SIZE_STYLES = {
  sm: "min-h-[40px] px-4 py-2 text-[10px] tracking-[0.2em]",
  md: "min-h-[48px] px-6 py-3 text-[11px] tracking-[0.22em]",
  lg: "min-h-[54px] px-8 py-3.5 text-xs tracking-[0.24em]",
};

/**
 * Architectural chamfered slash-cut button with brutalist offset plate,
 * diagonal vermilion hover wipe, and Sakuga impact star burst on click.
 */
export function KageraButton(props: KageraButtonProps) {
  const {
    children,
    variant = "ink",
    size = "md",
    strikeMode = variant === "crimson" ? "crimson" : "prism",
    className = "",
    ariaLabel,
  } = props;

  const s = VARIANT_STYLES[variant];

  const innerContent = (
    <>
      {/* Solid Offset Brutalist Architectural Shadow Plate */}
      <span
        aria-hidden="true"
        className={`chamfer-sm pointer-events-none absolute inset-0 translate-x-[4px] translate-y-[4px] transition-transform duration-150 ease-out group-hover:translate-x-[6px] group-hover:translate-y-[6px] group-active:translate-x-[1px] group-active:translate-y-[1px] ${s.shadow}`}
      />

      {/* Primary Chamfered Ink Face */}
      <span
        className={`chamfer-sm relative z-10 inline-flex w-full items-center justify-center gap-2.5 overflow-hidden border-[1.5px] font-display font-bold uppercase transition-colors duration-200 ${SIZE_STYLES[size]} ${s.face} ${s.hoverText}`}
      >
        {/* Diagonal Sword-Slash Hover Fill */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-x-6 inset-y-0 -translate-x-[112%] -skew-x-[22deg] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0 ${s.wipe}`}
        />

        {/* Top-Right Chamfer Registration Tick */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-[5px] right-[12px] z-20 h-[4px] w-[4px] rotate-45 transition-colors duration-200 ${s.notch}`}
        />

        <span className="relative z-20 inline-flex items-center gap-2.5">
          {children}
        </span>
      </span>
    </>
  );

  if (props.href !== undefined) {
    const { href, target, rel, onClick } = props;
    return (
      <motion.a
        href={href}
        target={target}
        rel={rel}
        aria-label={ariaLabel}
        whileTap={{ scale: 0.985 }}
        onClick={(e) => {
          dispatchSakugaStrike(e.clientX, e.clientY, strikeMode);
          onClick?.(e);
        }}
        className={`group relative inline-flex cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D91B24] ${className}`}
      >
        {innerContent}
      </motion.a>
    );
  }

  const { type = "button", onClick } = props;
  return (
    <motion.button
      type={type}
      aria-label={ariaLabel}
      whileTap={{ scale: 0.985 }}
      onClick={(e) => {
        dispatchSakugaStrike(e.clientX, e.clientY, strikeMode);
        onClick?.(e);
      }}
      className={`group relative inline-flex cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D91B24] ${className}`}
    >
      {innerContent}
    </motion.button>
  );
}

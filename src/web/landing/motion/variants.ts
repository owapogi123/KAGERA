import type { Transition, Variants } from "framer-motion";

export const SLASH_EASE = [0.16, 1, 0.3, 1] as const;
export const KAGERA_EASE = [0.22, 1, 0.36, 1] as const;
export const SNAP_EASE = [0.76, 0, 0.24, 1] as const;

export const SPRING_BLADE: Transition = {
  type: "spring",
  stiffness: 460,
  damping: 36,
  mass: 0.75,
};

export const SPRING_WEIGHTED: Transition = {
  type: "spring",
  stiffness: 200,
  damping: 28,
  mass: 1.0,
};

export const VIEWPORT_REVEAL = {
  once: true,
  amount: 0.01,
} as const;

/**
 * Razor-diagonal ink curtain reveal (echoing the diagonal crimson battle slash)
 */
export const slashRevealVariant: Variants = {
  hidden: {
    opacity: 0,
    y: 32,
    clipPath: "polygon(0 18%, 100% 0%, 100% 100%, 0% 100%)",
  },
  visible: (delay: number = 0) => ({
    opacity: 1,
    y: 0,
    clipPath: "polygon(0 0%, 100% 0%, 100% 100%, 0% 100%)",
    transition: {
      duration: 0.78,
      delay,
      ease: SLASH_EASE,
    },
  }),
};

/**
 * Crisp brutalist ink-stamp rise (weighted editorial entry)
 */
export const inkRiseVariant: Variants = {
  hidden: {
    opacity: 0,
    y: 26,
  },
  visible: (delay: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.68,
      delay,
      ease: KAGERA_EASE,
    },
  }),
};

/**
 * Kinetic horizontal blade wipe for structural bars & rules
 */
export const bladeWipeVariant: Variants = {
  hidden: {
    scaleX: 0,
    opacity: 0,
  },
  visible: (delay: number = 0) => ({
    scaleX: 1,
    opacity: 1,
    transition: {
      duration: 0.72,
      delay,
      ease: SLASH_EASE,
    },
  }),
};

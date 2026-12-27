import { type OwnedCard, type StarTier, getPrintTier, getStarLabel } from "./gacha";

export type StatGrade = "S+" | "S" | "A" | "B" | "C" | "D";

export interface GrabSpeedTier {
  grade: Exclude<StatGrade, "S+">;
  label: string;
  multiplier: number;
  quicknessBase: number;
  bonusPercent: number;
}

export interface CardStats {
  effort: number;
  overallGrade: StatGrade;
  toughness: number;
  toughnessGrade: StatGrade;
  quickness: number;
  quicknessGrade: StatGrade;
  style: number;
  styleGrade: StatGrade;
  grabDeltaMs: number;
  grabSpeed: GrabSpeedTier;
  qualityLabel: string;
  printBonusPercent: number;
  cosmeticEffortBonus: number;
  bondEffortBonus: number;
  awakenedEffortBonus: number;
}

interface StarStatProfile {
  baseEffort: number;
  toughnessBase: number;
  quicknessBonus: number;
  styleBase: number;
}

const STAR_STAT_PROFILES: Record<StarTier, StarStatProfile> = {
  1: { baseEffort: 24, toughnessBase: 20, quicknessBonus: 0, styleBase: 18 },
  2: { baseEffort: 42, toughnessBase: 36, quicknessBonus: 3, styleBase: 32 },
  3: { baseEffort: 64, toughnessBase: 54, quicknessBonus: 6, styleBase: 48 },
  4: { baseEffort: 92, toughnessBase: 74, quicknessBonus: 10, styleBase: 64 },
  5: { baseEffort: 124, toughnessBase: 88, quicknessBonus: 12, styleBase: 76 },
};

const NATURAL_MINT_PROFILE: StarStatProfile = {
  baseEffort: 140,
  toughnessBase: 96,
  quicknessBonus: 14,
  styleBase: 82,
};

export function getGrabSpeedTier(grabDeltaMs: number): GrabSpeedTier {
  const safeMs = Number.isFinite(grabDeltaMs) ? Math.max(0, grabDeltaMs) : 0;
  if (safeMs <= 1_500) {
    return {
      grade: "S",
      label: "Lightning",
      multiplier: 1.25,
      quicknessBase: 86,
      bonusPercent: 25,
    };
  }
  if (safeMs <= 3_500) {
    return {
      grade: "A",
      label: "Swift",
      multiplier: 1.18,
      quicknessBase: 74,
      bonusPercent: 18,
    };
  }
  if (safeMs <= 7_000) {
    return {
      grade: "B",
      label: "Quick",
      multiplier: 1.11,
      quicknessBase: 60,
      bonusPercent: 11,
    };
  }
  if (safeMs <= 15_000) {
    return {
      grade: "C",
      label: "Steady",
      multiplier: 1.05,
      quicknessBase: 46,
      bonusPercent: 5,
    };
  }
  return {
    grade: "D",
    label: "Late",
    multiplier: 1.0,
    quicknessBase: 32,
    bonusPercent: 0,
  };
}

export function gradeForScore100(score: number): StatGrade {
  if (score >= 95) return "S+";
  if (score >= 82) return "S";
  if (score >= 68) return "A";
  if (score >= 52) return "B";
  if (score >= 35) return "C";
  return "D";
}

export function gradeForEffort(effort: number): StatGrade {
  if (effort >= 170) return "S+";
  if (effort >= 135) return "S";
  if (effort >= 100) return "A";
  if (effort >= 68) return "B";
  if (effort >= 42) return "C";
  return "D";
}

export function formatGrabSpeedText(grabDeltaMs: number): string {
  const safeMs = Number.isFinite(grabDeltaMs) ? Math.max(0, grabDeltaMs) : 0;
  if (safeMs === 0) return "Instant";
  if (safeMs < 60_000) {
    return `${(safeMs / 1000).toFixed(1)}s`;
  }
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
}

export const AWAKENED_TIER_EFFORT_PCT: Readonly<Record<number, number>> = {
  0: 0,
  1: 8,
  2: 15,
  3: 22,
  4: 30,
};

export function getEffectiveAwakenedTier(card: Pick<OwnedCard, "isAwakened" | "awakenedTier">): number {
  const raw = Math.floor(card.awakenedTier ?? 0);
  if (raw >= 1) return Math.min(4, raw);
  return card.isAwakened ? 1 : 0;
}

export function computeCardStats(card: OwnedCard): CardStats {
  const profile =
    card.stars === 5 && card.isNaturalMint
      ? NATURAL_MINT_PROFILE
      : STAR_STAT_PROFILES[card.stars];

  const grabbedAt = card.grabbedAt ?? card.droppedAt;
  const grabDeltaMs = Math.max(0, grabbedAt - card.droppedAt);
  const grabSpeed = getGrabSpeedTier(grabDeltaMs);

  const printTier = getPrintTier(card.printNumber);
  const printMultiplier =
    printTier === "gold" ? 1.12 : printTier === "silver" ? 1.05 : 1.0;
  const printBonusPercent =
    printTier === "gold" ? 12 : printTier === "silver" ? 5 : 0;
  const printToughnessBonus =
    printTier === "gold" ? 4 : printTier === "silver" ? 2 : 0;
  const printStyleBonus =
    printTier === "gold" ? 10 : printTier === "silver" ? 5 : 0;

  const hasFrame = card.cosmetics.frame !== "common_silver";
  const hasMorph = card.cosmetics.morph !== "default_silver";
  const hasAura = card.cosmetics.aura !== "none";

  const cosmeticStyleBonus = (hasFrame ? 3 : 0) + (hasMorph ? 2 : 0) + (hasAura ? 3 : 0);
  const cosmeticEffortBonus = (hasFrame ? 4 : 0) + (hasMorph ? 3 : 0) + (hasAura ? 5 : 0);
  const bondLevel = Math.min(10, Math.max(0, Math.floor(card.bondLevel ?? 0)));
  const bondEffortBonus = bondLevel * 3;

  const toughness = Math.min(100, profile.toughnessBase + printToughnessBonus);
  const quickness = Math.min(100, grabSpeed.quicknessBase + profile.quicknessBonus);
  const style = Math.min(100, profile.styleBase + printStyleBonus + cosmeticStyleBonus);

  const rawEffort = Math.round(
    profile.baseEffort * grabSpeed.multiplier * printMultiplier +
      cosmeticEffortBonus +
      bondEffortBonus
  );
  const awakenedTier = getEffectiveAwakenedTier(card);
  const awakenedPct = AWAKENED_TIER_EFFORT_PCT[awakenedTier] ?? 0;
  const awakenedEffortBonus =
    awakenedPct > 0 ? Math.max(1, Math.round((rawEffort * awakenedPct) / 100)) : 0;
  const effort = rawEffort + awakenedEffortBonus;

  return {
    effort,
    overallGrade: gradeForEffort(effort),
    toughness,
    toughnessGrade: gradeForScore100(toughness),
    quickness,
    quicknessGrade: gradeForScore100(quickness),
    style,
    styleGrade: gradeForScore100(style),
    grabDeltaMs,
    grabSpeed,
    qualityLabel: `${card.stars}★ ${getStarLabel(card.stars, card.isNaturalMint)}`,
    printBonusPercent,
    cosmeticEffortBonus,
    bondEffortBonus,
    awakenedEffortBonus,
  };
}

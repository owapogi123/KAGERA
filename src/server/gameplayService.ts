import crypto from "node:crypto";
import { getCharacterById, getReleasedCharacters } from "../web/data/characters";
import { FRAMES, type FrameId } from "../web/data/cosmetics";
import { computeCardStats } from "../web/engine/cardStats";
import type { ItemSlug } from "../web/engine/economy";
import type { OwnedCard } from "../web/engine/gacha";
import type { KageraDatabase } from "./db";
import {
  EconomyError,
  consumeItemQty,
  ensureUserExists,
  getCardByCode,
  getFullState,
} from "./economyService";
import {
  type DuelWantedRecord,
  processDuelWantedUpdateTx,
  recordCardDuelLegacy,
  recordCardRaidBossKillLegacy,
} from "./bountyLegacyService";
import { recordWeeklyDuelWin } from "./weeklyEventService";

// ===========================================================================
// INTERNAL ATOMIC INVENTORY / COSMETIC HELPERS
// ===========================================================================

function addItemQty(db: KageraDatabase, userId: string, slug: ItemSlug, delta: number): void {
  if (delta <= 0) return;
  db.prepare(
    `INSERT INTO user_inventory (user_id, item_slug, quantity)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, item_slug) DO UPDATE SET quantity = quantity + excluded.quantity`
  ).run(userId, slug, delta);
}

function mintMythicRaidFrameInstance(
  db: KageraDatabase,
  userId: string,
  now: number,
  randomFn: () => number
): { instanceId: string; frameId: FrameId; frameName: string } {
  const mythFrames = FRAMES.filter((f) => f.id.startsWith("myth_"));
  const pool = mythFrames.length > 0 ? mythFrames : FRAMES.filter((f) => f.id !== "common_silver");
  const chosen = pool[Math.floor(randomFn() * pool.length) % pool.length];
  const instanceId = `frm_${crypto.randomBytes(8).toString("hex")}`;
  db.prepare(
    `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
     VALUES (?, ?, 'frame', ?, ?)`
  ).run(instanceId, userId, chosen.id, now);
  return { instanceId, frameId: chosen.id, frameName: chosen.name };
}

function utcDayKey(now: number): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

// ===========================================================================
// 1. AFFINITY / VISIT SYSTEM (kvisit / kdate)
// ===========================================================================

export const VISIT_MAX_ENERGY = 3;
export const VISIT_REGEN_MS = 2 * 60 * 60 * 1000; // 1 Visit Energy every 2 hours
export const BOND_MAX_LEVEL = 10;
export const BOND_EFFORT_PER_LEVEL = 3; // Up to +30 permanent Effort at Lv.10!
export const CUSTOM_TITLE_MIN_BOND_LEVEL = 5;

export const BOND_LEVEL_THRESHOLDS: readonly number[] = [
  0, // Lv.0
  60, // Lv.1
  140, // Lv.2
  240, // Lv.3
  360, // Lv.4
  500, // Lv.5 (Unlocks Custom Titles!)
  670, // Lv.6
  870, // Lv.7
  1100, // Lv.8
  1360, // Lv.9
  1650, // Lv.10 Soulbound
];

export type VisitSceneId = "shrine_walk" | "moonlit_tea" | "sparring_trial" | "stargazing";

export interface VisitSceneDef {
  id: VisitSceneId;
  label: string;
  shortDesc: string;
  minXp: number;
  maxXp: number;
  flavorSuccess: string;
  flavorGreat: string;
}

export const VISIT_SCENES: readonly VisitSceneDef[] = [
  {
    id: "shrine_walk",
    label: "Shrine Walk",
    shortDesc: "Quiet lantern path through the cedar gates",
    minXp: 28,
    maxXp: 44,
    flavorSuccess: "walked quietly beneath the vermilion torii gates beside you.",
    flavorGreat: "paused by the stone lanterns and shared a rare, unguarded smile.",
  },
  {
    id: "moonlit_tea",
    label: "Moonlit Tea",
    shortDesc: "Warm matcha & calm conversation at dusk",
    minXp: 30,
    maxXp: 42,
    flavorSuccess: "savored the roasted tea while exchanging stories of past battles.",
    flavorGreat: "lingered long after the pot emptied — your bond deepened effortlessly.",
  },
  {
    id: "sparring_trial",
    label: "Sparring Trial",
    shortDesc: "High-risk duel practice for peak Affinity bursts",
    minXp: 22,
    maxXp: 58,
    flavorSuccess: "tested your reflexes in a crisp exchange of stances.",
    flavorGreat: "matched your rhythm strike for strike — fierce mutual respect ignited!",
  },
  {
    id: "stargazing",
    label: "Stargazing",
    shortDesc: "Watch constellations drift above the Archive roof",
    minXp: 26,
    maxXp: 48,
    flavorSuccess: "watched the silver constellations drift across the pine ridge with you.",
    flavorGreat: "pointed out a falling star and made a quiet vow to stay by your side.",
  },
] as const;

export function getVisitSceneById(id: string): VisitSceneDef | null {
  return VISIT_SCENES.find((s) => s.id === id) ?? null;
}

export function computeBondLevelFromXp(xp: number): number {
  const safe = Math.max(0, Math.floor(xp));
  let lvl = 0;
  for (let i = 1; i < BOND_LEVEL_THRESHOLDS.length; i += 1) {
    if (safe >= BOND_LEVEL_THRESHOLDS[i]) lvl = i;
  }
  return Math.min(BOND_MAX_LEVEL, lvl);
}

export function getDefaultBondRankTitle(level: number): string {
  if (level >= 10) return "Soulbound";
  if (level >= 7) return "Kindred Spirit";
  if (level >= 5) return "Sworn Ally";
  if (level >= 3) return "Confidant";
  if (level >= 1) return "Acquaintance";
  return "Unbonded";
}

export interface VisitEnergyState {
  energy: number;
  maxEnergy: number;
  nextRegenInMs: number;
}

export interface CardBondSummary {
  cardCode: string;
  bondXp: number;
  bondLevel: number;
  maxLevel: number;
  currentLevelFloorXp: number;
  nextLevelXp: number | null;
  effortBonus: number;
  visitsCount: number;
  rankTitle: string;
  customTitle: string | null;
  activeDisplayTitle: string;
  customTitleUnlocked: boolean;
  lastVisitedAt: number | null;
}

export function getVisitEnergyState(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): VisitEnergyState {
  const row = db
    .prepare(`SELECT energy, last_regen_at FROM user_visit_energy WHERE user_id = ?`)
    .get(userId) as { energy: number; last_regen_at: number } | undefined;

  if (!row) {
    return { energy: VISIT_MAX_ENERGY, maxEnergy: VISIT_MAX_ENERGY, nextRegenInMs: 0 };
  }

  if (row.energy >= VISIT_MAX_ENERGY) {
    return { energy: VISIT_MAX_ENERGY, maxEnergy: VISIT_MAX_ENERGY, nextRegenInMs: 0 };
  }

  const elapsed = Math.max(0, now - row.last_regen_at);
  const gained = Math.floor(elapsed / VISIT_REGEN_MS);
  const effectiveEnergy = Math.min(VISIT_MAX_ENERGY, row.energy + gained);
  const nextRegenInMs =
    effectiveEnergy >= VISIT_MAX_ENERGY ? 0 : VISIT_REGEN_MS - (elapsed % VISIT_REGEN_MS);

  return {
    energy: effectiveEnergy,
    maxEnergy: VISIT_MAX_ENERGY,
    nextRegenInMs,
  };
}

export function getCardBondSummary(db: KageraDatabase, cardCode: string): CardBondSummary {
  const row = db
    .prepare(
      `SELECT card_code, bond_xp, bond_level, visits_count, custom_title, last_visited_at
       FROM card_bonds WHERE LOWER(card_code) = LOWER(?)`
    )
    .get(cardCode) as
    | {
        card_code: string;
        bond_xp: number;
        bond_level: number;
        visits_count: number;
        custom_title: string | null;
        last_visited_at: number | null;
      }
    | undefined;

  const bondXp = row?.bond_xp ?? 0;
  const bondLevel = Math.min(BOND_MAX_LEVEL, Math.max(0, row?.bond_level ?? computeBondLevelFromXp(bondXp)));
  const currentLevelFloorXp = BOND_LEVEL_THRESHOLDS[bondLevel] ?? 0;
  const nextLevelXp =
    bondLevel < BOND_MAX_LEVEL ? BOND_LEVEL_THRESHOLDS[bondLevel + 1] : null;
  const rankTitle = getDefaultBondRankTitle(bondLevel);
  const customTitle = row?.custom_title ?? null;

  return {
    cardCode: row?.card_code ?? cardCode,
    bondXp,
    bondLevel,
    maxLevel: BOND_MAX_LEVEL,
    currentLevelFloorXp,
    nextLevelXp,
    effortBonus: bondLevel * BOND_EFFORT_PER_LEVEL,
    visitsCount: row?.visits_count ?? 0,
    rankTitle,
    customTitle,
    activeDisplayTitle: customTitle || rankTitle,
    customTitleUnlocked: bondLevel >= CUSTOM_TITLE_MIN_BOND_LEVEL,
    lastVisitedAt: row?.last_visited_at ?? null,
  };
}

export interface PerformCardVisitResult {
  card: OwnedCard;
  scene: VisitSceneDef;
  xpGained: number;
  wasGreatMoment: boolean;
  leveledUp: boolean;
  previousLevel: number;
  newLevel: number;
  levelUpGoldBonus: number;
  levelUpInkBonus: number;
  bond: CardBondSummary;
  energy: VisitEnergyState;
  narrative: string;
}

export function performCardVisitTx(
  db: KageraDatabase,
  userId: string,
  rawCardCode: string,
  sceneId: VisitSceneId,
  options: { now?: number; randomFn?: () => number } = {}
): PerformCardVisitResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const scene = getVisitSceneById(sceneId);
  if (!scene) {
    throw new EconomyError(400, "Unknown visit activity.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const lookup = getCardByCode(db, rawCardCode);
    if (!lookup) {
      throw new EconomyError(404, `Card \`[${rawCardCode}]\` was not found.`);
    }
    if (lookup.ownerId !== userId) {
      throw new EconomyError(403, "You can only visit cards that you own.");
    }

    // Regenerate and spend 1 Visit Energy atomically
    const curRow = db
      .prepare(`SELECT energy, last_regen_at FROM user_visit_energy WHERE user_id = ?`)
      .get(userId) as { energy: number; last_regen_at: number } | undefined;

    let currentEnergy = VISIT_MAX_ENERGY;
    let baseRegenAt = now;
    if (curRow) {
      if (curRow.energy >= VISIT_MAX_ENERGY) {
        currentEnergy = VISIT_MAX_ENERGY;
        baseRegenAt = now;
      } else {
        const elapsed = Math.max(0, now - curRow.last_regen_at);
        const gained = Math.floor(elapsed / VISIT_REGEN_MS);
        currentEnergy = Math.min(VISIT_MAX_ENERGY, curRow.energy + gained);
        baseRegenAt =
          currentEnergy >= VISIT_MAX_ENERGY ? now : curRow.last_regen_at + gained * VISIT_REGEN_MS;
      }
    }

    if (currentEnergy <= 0) {
      const waitMin = Math.ceil((VISIT_REGEN_MS - Math.max(0, now - baseRegenAt)) / 60_000);
      throw new EconomyError(
        400,
        `Out of Visit Energy (**0/${VISIT_MAX_ENERGY}**). Your next charge restores in ~**${Math.max(1, waitMin)}m**.`
      );
    }

    const nextEnergy = currentEnergy - 1;
    const nextRegenAt = currentEnergy === VISIT_MAX_ENERGY ? now : baseRegenAt;
    db.prepare(
      `INSERT INTO user_visit_energy (user_id, energy, last_regen_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET energy = excluded.energy, last_regen_at = excluded.last_regen_at`
    ).run(userId, nextEnergy, nextRegenAt);

    // Compute Affinity XP gain
    const roll = randomFn();
    const xpSpan = scene.maxXp - scene.minXp;
    const xpGained = scene.minXp + Math.round(roll * xpSpan);
    const wasGreatMoment = roll >= 0.72;

    const prevBond = getCardBondSummary(db, lookup.card.code);
    const nextXp = prevBond.bondXp + xpGained;
    const nextLevel = computeBondLevelFromXp(nextXp);
    const leveledUp = nextLevel > prevBond.bondLevel;

    db.prepare(
      `INSERT INTO card_bonds (card_code, bond_xp, bond_level, visits_count, custom_title, last_visited_at)
       VALUES (?, ?, ?, 1, NULL, ?)
       ON CONFLICT(card_code) DO UPDATE SET
         bond_xp = excluded.bond_xp,
         bond_level = excluded.bond_level,
         visits_count = card_bonds.visits_count + 1,
         last_visited_at = excluded.last_visited_at`
    ).run(lookup.card.code, nextXp, nextLevel, now);

    let levelUpGoldBonus = 0;
    let levelUpInkBonus = 0;
    if (leveledUp) {
      const levelsGained = nextLevel - prevBond.bondLevel;
      levelUpGoldBonus = levelsGained * (45 + nextLevel * 15);
      levelUpInkBonus = levelsGained * (nextLevel >= 5 ? 3 : 1);
      addItemQty(db, userId, "gold", levelUpGoldBonus);
      addItemQty(db, userId, "ink_essence", levelUpInkBonus);
    }

    const ch = getCharacterById(lookup.card.characterId);
    const updatedLookup = getCardByCode(db, lookup.card.code)!;
    const bond = getCardBondSummary(db, lookup.card.code);
    const energy = getVisitEnergyState(db, userId, now);

    return {
      card: updatedLookup.card,
      scene,
      xpGained,
      wasGreatMoment,
      leveledUp,
      previousLevel: prevBond.bondLevel,
      newLevel: nextLevel,
      levelUpGoldBonus,
      levelUpInkBonus,
      bond,
      energy,
      narrative: `**${ch.name}** ${wasGreatMoment ? scene.flavorGreat : scene.flavorSuccess}`,
    };
  });

  return tx();
}

export function setCardBondTitleTx(
  db: KageraDatabase,
  userId: string,
  rawCardCode: string,
  rawTitle: string,
  now: number = Date.now()
): CardBondSummary {
  const cleaned = rawTitle.trim().replace(/\s+/g, " ");
  if (cleaned.length < 2 || cleaned.length > 28) {
    throw new EconomyError(400, "Custom Bond Title must be between 2 and 28 characters.");
  }
  if (!/^[A-Za-z0-9 .,'\-&!★✦]+$/.test(cleaned)) {
    throw new EconomyError(400, "Custom Bond Title contains unsupported symbols.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const lookup = getCardByCode(db, rawCardCode);
    if (!lookup) {
      throw new EconomyError(404, `Card \`[${rawCardCode}]\` was not found.`);
    }
    if (lookup.ownerId !== userId) {
      throw new EconomyError(403, "You can only set a custom title on a card you own.");
    }
    const bond = getCardBondSummary(db, lookup.card.code);
    if (bond.bondLevel < CUSTOM_TITLE_MIN_BOND_LEVEL) {
      throw new EconomyError(
        400,
        `Custom titles unlock at **Bond Lv.${CUSTOM_TITLE_MIN_BOND_LEVEL}** (currently **Lv.${bond.bondLevel}**). Keep visiting with \`kvisit ${lookup.card.code}\`!`
      );
    }
    db.prepare(`UPDATE card_bonds SET custom_title = ? WHERE card_code = ?`).run(
      cleaned,
      lookup.card.code
    );
    return getCardBondSummary(db, lookup.card.code);
  });

  return tx();
}

// ===========================================================================
// 2. CARD DUELS / PvP + ARCHIVE CHAMPION AI (kduel)
// ===========================================================================

export type DuelFormat = "1v1" | "3v3" | "5v5";
export const DUEL_COOLDOWN_MS = 2 * 60 * 1000; // 2 min cooldown between normal duels
export const DUEL_REMATCH_COOLDOWN_MS = 10 * 1000; // 10s breather on 1-click Rematch buttons
export const DUEL_DAILY_REWARD_CAP = 5;
export const DUEL_CHALLENGE_TTL_MS = 3 * 60 * 1000;

export interface DuelRankTier {
  name: string;
  minRating: number;
  accentHex: string;
}

export const DUEL_RANK_TIERS: readonly DuelRankTier[] = [
  { name: "Sovereign", minRating: 1600, accentHex: "#E6C267" },
  { name: "Crimson", minRating: 1350, accentHex: "#D93832" },
  { name: "Gold", minRating: 1180, accentHex: "#E5B454" },
  { name: "Silver", minRating: 1040, accentHex: "#C5CCD6" },
  { name: "Bronze", minRating: 0, accentHex: "#B07C56" },
] as const;

export function getDuelRankTier(rating: number): DuelRankTier {
  for (const t of DUEL_RANK_TIERS) {
    if (rating >= t.minRating) return t;
  }
  return DUEL_RANK_TIERS[DUEL_RANK_TIERS.length - 1];
}

export interface DuelFighterCard {
  code: string;
  characterId: string;
  name: string;
  series: string;
  card: OwnedCard;
  maxHp: number;
  hp: number;
  atk: number;
  def: number;
  speed: number;
  style: number;
  effort: number;
  bondLevel: number;
  damageDealt: number;
  kos: number;
}

export interface DuelTurnEvent {
  turn: number;
  attackerSide: "A" | "B";
  attackerIndex: number;
  defenderIndex: number;
  attackerName: string;
  defenderName: string;
  damage: number;
  isCrit: boolean;
  isTechnique: boolean;
  ko: boolean;
  defenderHpAfter: number;
  defenderMaxHp: number;
  teamAHpPct: number;
  teamBHpPct: number;
}

export interface DuelRecap {
  format: DuelFormat;
  winnerSide: "A" | "B";
  totalTurns: number;
  teamA: DuelFighterCard[];
  teamB: DuelFighterCard[];
  events: DuelTurnEvent[];
  mvpName: string;
  mvpSide: "A" | "B";
  mvpDamage: number;
  teamADamage: number;
  teamBDamage: number;
}

export interface DuelProfileRow {
  userId: string;
  rating: number;
  rankTier: DuelRankTier;
  wins: number;
  losses: number;
  winStreak: number;
  bestStreak: number;
  dailyRewardCount: number;
  lastDuelAt: number | null;
}

export function getDuelProfile(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): DuelProfileRow {
  const row = db
    .prepare(
      `SELECT user_id, rating, wins, losses, win_streak, best_streak, daily_reward_day, daily_reward_count, last_duel_at
       FROM duel_profiles WHERE user_id = ?`
    )
    .get(userId) as
    | {
        user_id: string;
        rating: number;
        wins: number;
        losses: number;
        win_streak: number;
        best_streak: number;
        daily_reward_day: string | null;
        daily_reward_count: number;
        last_duel_at: number | null;
      }
    | undefined;

  const today = utcDayKey(now);
  const rating = row?.rating ?? 1000;
  return {
    userId,
    rating,
    rankTier: getDuelRankTier(rating),
    wins: row?.wins ?? 0,
    losses: row?.losses ?? 0,
    winStreak: row?.win_streak ?? 0,
    bestStreak: row?.best_streak ?? 0,
    dailyRewardCount: row?.daily_reward_day === today ? row.daily_reward_count : 0,
    lastDuelAt: row?.last_duel_at ?? null,
  };
}

export function getDuelLeaderboard(db: KageraDatabase, limit = 10): DuelProfileRow[] {
  const rows = db
    .prepare(
      `SELECT user_id, rating, wins, losses, win_streak, best_streak, daily_reward_day, daily_reward_count, last_duel_at
       FROM duel_profiles
       WHERE (wins + losses) > 0
       ORDER BY rating DESC, wins DESC
       LIMIT ?`
    )
    .all(limit) as Array<{
    user_id: string;
    rating: number;
    wins: number;
    losses: number;
    win_streak: number;
    best_streak: number;
    daily_reward_day: string | null;
    daily_reward_count: number;
    last_duel_at: number | null;
  }>;

  return rows.map((r) => ({
    userId: r.user_id,
    rating: r.rating,
    rankTier: getDuelRankTier(r.rating),
    wins: r.wins,
    losses: r.losses,
    winStreak: r.win_streak,
    bestStreak: r.best_streak,
    dailyRewardCount: r.daily_reward_count,
    lastDuelAt: r.last_duel_at,
  }));
}

function buildFighterFromCard(card: OwnedCard): DuelFighterCard {
  const ch = getCharacterById(card.characterId);
  const stats = computeCardStats(card);
  const maxHp = Math.round(220 + stats.toughness * 3.4 + stats.effort * 0.75);
  return {
    code: card.code,
    characterId: card.characterId,
    name: ch.name,
    series: ch.series,
    card,
    maxHp,
    hp: maxHp,
    atk: Math.round(44 + stats.effort * 0.62 + stats.style * 0.25),
    def: Math.round(12 + stats.toughness * 0.32),
    speed: stats.quickness,
    style: stats.style,
    effort: stats.effort,
    bondLevel: card.bondLevel ?? 0,
    damageDealt: 0,
    kos: 0,
  };
}

export const MAX_SAVED_DUEL_TEAM_SLOTS = 3;

export interface SavedDuelTeamState {
  savedCodes: string[];
  resolvedCards: OwnedCard[];
  missingCodes: string[];
  totalEffort: number;
}

export function getSavedDuelTeam(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): SavedDuelTeamState {
  const row = db
    .prepare(`SELECT saved_team_json FROM duel_profiles WHERE user_id = ?`)
    .get(userId) as { saved_team_json?: string | null } | undefined;

  let savedCodes: string[] = [];
  if (row?.saved_team_json) {
    try {
      const parsed = JSON.parse(row.saved_team_json);
      if (Array.isArray(parsed)) {
        savedCodes = parsed
          .map((c) => String(c ?? "").trim())
          .filter(Boolean)
          .slice(0, MAX_SAVED_DUEL_TEAM_SLOTS);
      }
    } catch {
      savedCodes = [];
    }
  }

  if (savedCodes.length === 0) {
    return { savedCodes: [], resolvedCards: [], missingCodes: [], totalEffort: 0 };
  }

  const state = getFullState(db, userId, now);
  const byCode = new Map(state.cards.map((c) => [c.code.toLowerCase(), c]));
  const resolvedCards: OwnedCard[] = [];
  const missingCodes: string[] = [];
  const seen = new Set<string>();

  for (const code of savedCodes) {
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const card = byCode.get(key);
    if (card) resolvedCards.push(card);
    else missingCodes.push(code);
  }

  const totalEffort = resolvedCards.reduce((sum, c) => sum + computeCardStats(c).effort, 0);
  return { savedCodes, resolvedCards, missingCodes, totalEffort };
}

export function setSavedDuelTeamTx(
  db: KageraDatabase,
  userId: string,
  rawCodes: readonly string[],
  now: number = Date.now()
): SavedDuelTeamState {
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawCodes) {
    const code = raw.trim().replace(/^\[|\]$/g, "");
    if (!code) continue;
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(code);
  }

  if (cleaned.length === 0) {
    throw new EconomyError(
      400,
      "Pass 1 to 3 of your card codes: `kteam set <code1> [code2] [code3]`."
    );
  }
  if (cleaned.length > MAX_SAVED_DUEL_TEAM_SLOTS) {
    throw new EconomyError(
      400,
      `Duel loadouts hold up to **${MAX_SAVED_DUEL_TEAM_SLOTS}** cards (Slot 1 leads 1v1, Slots 1–3 lead 3v3).`
    );
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const state = getFullState(db, userId, now);
    const byCode = new Map(state.cards.map((c) => [c.code.toLowerCase(), c]));
    const resolvedCards: OwnedCard[] = [];
    const canonicalCodes: string[] = [];

    for (const code of cleaned) {
      const found = byCode.get(code.toLowerCase());
      if (!found) {
        throw new EconomyError(404, `Card \`[${code}]\` was not found in your collection.`);
      }
      resolvedCards.push(found);
      canonicalCodes.push(found.code);
    }

    const json = JSON.stringify(canonicalCodes);
    db.prepare(
      `INSERT INTO duel_profiles (user_id, saved_team_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         saved_team_json = excluded.saved_team_json,
         updated_at = excluded.updated_at`
    ).run(userId, json, now);

    const totalEffort = resolvedCards.reduce((sum, c) => sum + computeCardStats(c).effort, 0);
    return {
      savedCodes: canonicalCodes,
      resolvedCards,
      missingCodes: [],
      totalEffort,
    };
  });

  return tx();
}

export function clearSavedDuelTeamTx(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): void {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    db.prepare(
      `INSERT INTO duel_profiles (user_id, saved_team_json, updated_at)
       VALUES (?, '[]', ?)
       ON CONFLICT(user_id) DO UPDATE SET
         saved_team_json = '[]',
         updated_at = excluded.updated_at`
    ).run(userId, now);
  });
  tx();
}

/**
 * Drafts a player's active Duel Squad (size 1, 3, or 5):
 * 1. If `pinnedCardCode` is given, that exact owned card leads Slot 1 (and is the sole fighter in 1v1).
 * 2. Next, loads the player's saved `kteam` Duel Loadout cards from SQLite (`duel_profiles.saved_team_json`).
 * 3. Remaining slots use Job Board workers, then highest-Effort owned cards.
 */
export function draftDuelSquad(
  db: KageraDatabase,
  userId: string,
  format: DuelFormat,
  now: number = Date.now(),
  pinnedCardCode?: string | null
): OwnedCard[] {
  const needed = format === "5v5" ? 5 : format === "1v1" ? 1 : 3;
  const state = getFullState(db, userId, now);
  if (state.cards.length < needed) {
    throw new EconomyError(
      400,
      `You need at least **${needed}** card${needed === 1 ? "" : "s"} in your collection for a **${format}** duel (you have **${state.cards.length}**).`
    );
  }

  const byCode = new Map(state.cards.map((c) => [c.code.toLowerCase(), c]));
  const squad: OwnedCard[] = [];
  const used = new Set<string>();

  if (pinnedCardCode && pinnedCardCode.trim()) {
    const target = byCode.get(pinnedCardCode.trim().toLowerCase());
    if (!target) {
      throw new EconomyError(
        404,
        `Card \`[${pinnedCardCode.trim()}]\` was not found in your collection.`
      );
    }
    squad.push(target);
    used.add(target.code);
    if (squad.length >= needed) return squad;
  }

  // Saved SQL Duel Loadout (`kteam`) takes priority over Job Board / auto-fill
  const savedTeam = getSavedDuelTeam(db, userId, now);
  for (const card of savedTeam.resolvedCards) {
    if (used.has(card.code)) continue;
    squad.push(card);
    used.add(card.code);
    if (squad.length >= needed) return squad;
  }

  for (const code of state.jobBoardSlots ?? []) {
    if (!code || used.has(code)) continue;
    const card = byCode.get(code.toLowerCase());
    if (card) {
      squad.push(card);
      used.add(card.code);
      if (squad.length >= needed) break;
    }
  }

  if (squad.length < needed) {
    const ranked = [...state.cards]
      .filter((c) => !used.has(c.code))
      .sort((a, b) => computeCardStats(b).effort - computeCardStats(a).effort || a.printNumber - b.printNumber);
    for (const c of ranked) {
      squad.push(c);
      used.add(c.code);
      if (squad.length >= needed) break;
    }
  }

  return squad;
}

function buildAiChampionSquad(
  playerSquad: readonly OwnedCard[],
  format: DuelFormat,
  seed: number,
  now: number = Date.now()
): OwnedCard[] {
  const needed = format === "5v5" ? 5 : format === "1v1" ? 1 : 3;
  const avgEffort =
    playerSquad.reduce((s, c) => s + computeCardStats(c).effort, 0) / Math.max(1, playerSquad.length);
  const aiStars = avgEffort >= 155 ? 5 : avgEffort >= 110 ? 4 : avgEffort >= 70 ? 3 : 2;

  const pool = getReleasedCharacters(now).filter(
    (c) => c.popularityTier === "ultra_popular" || c.popularityTier === "popular"
  );
  const chosen: OwnedCard[] = [];
  let s = seed >>> 0;
  const pickedIds = new Set<string>();
  while (chosen.length < needed && pool.length > 0) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const ch = pool[(s >>> 16) % pool.length];
    if (pickedIds.has(ch.id)) continue;
    pickedIds.add(ch.id);
    chosen.push({
      code: `ai${chosen.length + 1}`,
      characterId: ch.id,
      printNumber: 12 + ((s >>> 8) % 60),
      stars: aiStars as 1 | 2 | 3 | 4 | 5,
      isNaturalMint: aiStars === 5 && chosen.length === 0,
      droppedAt: 1_700_000_000_000,
      grabbedAt: 1_700_000_003_200,
      frameInstanceId: null,
      auraInstanceId: null,
      cosmetics: { frame: "common_silver", aura: "none", morph: "default_silver" },
      bondLevel: Math.min(5, Math.floor(avgEffort / 40)),
    });
  }
  return chosen;
}

export function simulateTacticalCardDuel(
  squadACards: readonly OwnedCard[],
  squadBCards: readonly OwnedCard[],
  format: DuelFormat,
  randomFn: () => number = Math.random
): DuelRecap {
  const teamA = squadACards.map(buildFighterFromCard);
  const teamB = squadBCards.map(buildFighterFromCard);

  const totalMaxHpA = teamA.reduce((s, f) => s + f.maxHp, 0);
  const totalMaxHpB = teamB.reduce((s, f) => s + f.maxHp, 0);

  let idxA = 0;
  let idxB = 0;
  let turn = 0;
  const strikeCounterA = teamA.map(() => 0);
  const strikeCounterB = teamB.map(() => 0);
  const events: DuelTurnEvent[] = [];

  const getTeamHpPct = (team: DuelFighterCard[], maxTotal: number) =>
    Math.max(0, Math.min(1, team.reduce((s, f) => s + Math.max(0, f.hp), 0) / Math.max(1, maxTotal)));

  while (idxA < teamA.length && idxB < teamB.length && turn < 40) {
    const fA = teamA[idxA];
    const fB = teamB[idxB];

    // Faster Quickness strikes first (slight tiebreak random roll)
    const aFirst = fA.speed > fB.speed || (fA.speed === fB.speed && randomFn() < 0.5);
    const order: Array<"A" | "B"> = aFirst ? ["A", "B"] : ["B", "A"];

    for (const side of order) {
      if (idxA >= teamA.length || idxB >= teamB.length) break;
      const attacker = side === "A" ? teamA[idxA] : teamB[idxB];
      const defender = side === "A" ? teamB[idxB] : teamA[idxA];
      if (attacker.hp <= 0 || defender.hp <= 0) continue;

      turn += 1;
      const counterArr = side === "A" ? strikeCounterA : strikeCounterB;
      const aIdx = side === "A" ? idxA : idxB;
      const dIdx = side === "A" ? idxB : idxA;
      counterArr[aIdx] += 1;

      const isTechnique = counterArr[aIdx] % 2 === 0;
      const critChance = Math.min(0.42, 0.10 + attacker.speed * 0.0024);
      const isCrit = randomFn() < critChance;

      const variance = 0.90 + randomFn() * 0.22;
      const techMult = isTechnique ? 1.18 + attacker.style * 0.0032 : 1.0;
      const critMult = isCrit ? 1.42 : 1.0;
      const raw = attacker.atk * techMult * critMult * variance - defender.def * 0.55;
      const damage = Math.max(18, Math.round(raw));

      defender.hp = Math.max(0, defender.hp - damage);
      attacker.damageDealt += damage;
      const ko = defender.hp === 0;
      if (ko) {
        attacker.kos += 1;
        if (side === "A") idxB += 1;
        else idxA += 1;
      }

      events.push({
        turn,
        attackerSide: side,
        attackerIndex: aIdx,
        defenderIndex: dIdx,
        attackerName: attacker.name,
        defenderName: defender.name,
        damage,
        isCrit,
        isTechnique,
        ko,
        defenderHpAfter: defender.hp,
        defenderMaxHp: defender.maxHp,
        teamAHpPct: getTeamHpPct(teamA, totalMaxHpA),
        teamBHpPct: getTeamHpPct(teamB, totalMaxHpB),
      });
    }
  }

  const remHpA = teamA.reduce((s, f) => s + Math.max(0, f.hp), 0);
  const remHpB = teamB.reduce((s, f) => s + Math.max(0, f.hp), 0);
  const winnerSide: "A" | "B" = remHpA >= remHpB ? "A" : "B";

  let mvpName = teamA[0].name;
  let mvpSide: "A" | "B" = "A";
  let mvpDamage = -1;
  for (const f of teamA) {
    if (f.damageDealt > mvpDamage) {
      mvpDamage = f.damageDealt;
      mvpName = f.name;
      mvpSide = "A";
    }
  }
  for (const f of teamB) {
    if (f.damageDealt > mvpDamage) {
      mvpDamage = f.damageDealt;
      mvpName = f.name;
      mvpSide = "B";
    }
  }

  return {
    format,
    winnerSide,
    totalTurns: turn,
    teamA,
    teamB,
    events,
    mvpName,
    mvpSide,
    mvpDamage: Math.max(0, mvpDamage),
    teamADamage: teamA.reduce((s, f) => s + f.damageDealt, 0),
    teamBDamage: teamB.reduce((s, f) => s + f.damageDealt, 0),
  };
}

export type DuelWagerCurrency = "gold" | "tickets";
export const DUEL_MIN_GOLD_WAGER = 100;
export const DUEL_MAX_GOLD_WAGER = 250_000;
export const DUEL_MIN_TICKET_WAGER = 1;
export const DUEL_MAX_TICKET_WAGER = 250;

export interface DuelChallengeRecord {
  id: string;
  challengerId: string;
  opponentId: string;
  channelId: string | null;
  format: DuelFormat;
  wagerCurrency: DuelWagerCurrency | null;
  wagerAmount: number;
  challengerCardCode: string | null;
  status: "pending" | "completed" | "declined" | "expired";
  createdAt: number;
  expiresAt: number;
}

export function refundExpiredDuelWagersTx(
  db: KageraDatabase,
  now: number = Date.now()
): number {
  const tx = db.transaction(() => {
    const expired = db
      .prepare(
        `SELECT id, challenger_id, wager_currency, wager_amount
         FROM duel_challenges
         WHERE status = 'pending' AND expires_at <= ?`
      )
      .all(now) as Array<{
      id: string;
      challenger_id: string;
      wager_currency: DuelWagerCurrency | null;
      wager_amount: number;
    }>;

    for (const row of expired) {
      db.prepare(`UPDATE duel_challenges SET status = 'expired' WHERE id = ?`).run(row.id);
      if (row.wager_amount > 0 && (row.wager_currency === "gold" || row.wager_currency === "tickets")) {
        ensureUserExists(db, row.challenger_id, now);
        addItemQty(db, row.challenger_id, row.wager_currency, row.wager_amount);
      }
    }
    return expired.length;
  });
  return tx();
}

export function createDuelChallengeTx(
  db: KageraDatabase,
  challengerId: string,
  opponentId: string,
  format: DuelFormat,
  channelId: string | null = null,
  now: number = Date.now(),
  wager?: { currency: DuelWagerCurrency; amount: number } | null,
  challengerCardCode?: string | null,
  isRematch: boolean = false
): DuelChallengeRecord {
  if (challengerId === opponentId) {
    throw new EconomyError(400, "You cannot challenge yourself. Run `kduel` with no mention to battle the Archive Champion AI!");
  }

  let wagerCurrency: DuelWagerCurrency | null = null;
  let wagerAmount = 0;
  if (wager && wager.amount > 0) {
    wagerCurrency = wager.currency;
    wagerAmount = Math.floor(wager.amount);
    if (wagerCurrency === "gold") {
      if (wagerAmount < DUEL_MIN_GOLD_WAGER || wagerAmount > DUEL_MAX_GOLD_WAGER) {
        throw new EconomyError(
          400,
          `Gold wager must be between **${DUEL_MIN_GOLD_WAGER.toLocaleString()}g** and **${DUEL_MAX_GOLD_WAGER.toLocaleString()}g**.`
        );
      }
    } else if (wagerCurrency === "tickets") {
      if (wagerAmount < DUEL_MIN_TICKET_WAGER || wagerAmount > DUEL_MAX_TICKET_WAGER) {
        throw new EconomyError(
          400,
          `Ticket wager must be between **${DUEL_MIN_TICKET_WAGER}** and **${DUEL_MAX_TICKET_WAGER}** tickets.`
        );
      }
    }
  }

  const tx = db.transaction(() => {
    refundExpiredDuelWagersTx(db, now);
    ensureUserExists(db, challengerId, now);
    ensureUserExists(db, opponentId, now);

    // Check challenger cooldown (10s breather for 1-click Rematch, 2m for normal duels)
    const cooldownMs = isRematch ? DUEL_REMATCH_COOLDOWN_MS : DUEL_COOLDOWN_MS;
    const pA = getDuelProfile(db, challengerId, now);
    if (pA.lastDuelAt !== null && now - pA.lastDuelAt < cooldownMs) {
      const waitSec = Math.ceil((cooldownMs - (now - pA.lastDuelAt)) / 1000);
      throw new EconomyError(400, `Duel cooldown active — ready again in **${waitSec}s**.`);
    }

    // Validate both players have enough cards for the format (and challenger owns pinned card if given)
    const validatedSquadA = draftDuelSquad(db, challengerId, format, now, challengerCardCode);
    const resolvedCardCode = challengerCardCode ? validatedSquadA[0].code : null;
    try {
      draftDuelSquad(db, opponentId, format, now);
    } catch {
      const needed = format === "5v5" ? 5 : format === "1v1" ? 1 : 3;
      throw new EconomyError(
        400,
        `Your opponent needs at least **${needed}** card${needed === 1 ? "" : "s"} in their collection for a **${format}** duel.`
      );
    }

    // Lock challenger's wager in escrow immediately (refunded if declined or expired!)
    if (wagerCurrency && wagerAmount > 0) {
      consumeItemQty(
        db,
        challengerId,
        wagerCurrency,
        wagerAmount,
        wagerCurrency === "gold" ? "Gold" : "Drop Tickets"
      );
    }

    const id = `duel_${crypto.randomBytes(6).toString("hex")}`;
    const expiresAt = now + DUEL_CHALLENGE_TTL_MS;
    db.prepare(
      `INSERT INTO duel_challenges
        (id, challenger_id, opponent_id, channel_id, format, wager_currency, wager_amount, challenger_card_code, status, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).run(id, challengerId, opponentId, channelId, format, wagerCurrency, wagerAmount, resolvedCardCode, now, expiresAt);

    return {
      id,
      challengerId,
      opponentId,
      channelId,
      format,
      wagerCurrency,
      wagerAmount,
      challengerCardCode: resolvedCardCode,
      status: "pending" as const,
      createdAt: now,
      expiresAt,
    };
  });

  return tx();
}

export interface DuelResolutionResult {
  recap: DuelRecap;
  challengerId: string;
  opponentId: string; // "ARCHIVE_AI" for solo champion duel
  isAiOpponent: boolean;
  challengerRatingBefore: number;
  challengerRatingAfter: number;
  challengerDelta: number;
  opponentRatingBefore: number;
  opponentRatingAfter: number;
  opponentDelta: number;
  challengerGold: number;
  challengerInk: number;
  opponentGold: number;
  opponentInk: number;
  challengerProfile: DuelProfileRow;
  wagerCurrency?: DuelWagerCurrency | null;
  wagerAmount?: number;
  wagerPot?: number;
  dethronedUserId?: string | null;
  dethronedStreak?: number;
  claimedWantedGold?: number;
  winnerWantedIssued?: DuelWantedRecord | null;
  winnerNewlyWanted?: boolean;
}

function applyEloAndRewardsTx(
  db: KageraDatabase,
  userId: string,
  won: boolean,
  opponentRating: number,
  isAiOpponent: boolean,
  now: number
): { before: number; after: number; delta: number; gold: number; ink: number } {
  const prof = getDuelProfile(db, userId, now);
  const expected = 1 / (1 + Math.pow(10, (opponentRating - prof.rating) / 400));
  const kFactor = isAiOpponent ? 18 : 32;
  const rawDelta = Math.round(kFactor * ((won ? 1 : 0) - expected));
  const delta = won ? Math.max(8, rawDelta) : Math.min(-6, rawDelta);
  const nextRating = Math.max(800, prof.rating + delta);
  const nextStreak = won ? prof.winStreak + 1 : 0;
  const nextBest = Math.max(prof.bestStreak, nextStreak);
  const today = utcDayKey(now);

  let gold = 0;
  let ink = 0;
  let nextDailyCount = prof.dailyRewardCount;
  if (prof.dailyRewardCount < DUEL_DAILY_REWARD_CAP) {
    nextDailyCount += 1;
    gold = won ? (isAiOpponent ? 85 : 120) : 35;
    ink = won ? (isAiOpponent ? 2 : 4) : 0;
    addItemQty(db, userId, "gold", gold);
    if (ink > 0) addItemQty(db, userId, "ink_essence", ink);
  }

  db.prepare(
    `INSERT INTO duel_profiles
      (user_id, rating, wins, losses, win_streak, best_streak, daily_reward_day, daily_reward_count, last_duel_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       rating = excluded.rating,
       wins = excluded.wins,
       losses = excluded.losses,
       win_streak = excluded.win_streak,
       best_streak = excluded.best_streak,
       daily_reward_day = excluded.daily_reward_day,
       daily_reward_count = excluded.daily_reward_count,
       last_duel_at = excluded.last_duel_at,
       updated_at = excluded.updated_at`
  ).run(
    userId,
    nextRating,
    prof.wins + (won ? 1 : 0),
    prof.losses + (won ? 0 : 1),
    nextStreak,
    nextBest,
    today,
    nextDailyCount,
    now,
    now
  );

  return { before: prof.rating, after: nextRating, delta, gold, ink };
}

export function acceptDuelChallengeTx(
  db: KageraDatabase,
  challengeId: string,
  acceptingUserId: string,
  options: { now?: number; randomFn?: () => number; opponentCardCode?: string | null } = {}
): DuelResolutionResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT * FROM duel_challenges WHERE id = ?`)
      .get(challengeId) as
      | {
          id: string;
          challenger_id: string;
          opponent_id: string;
          format: DuelFormat;
          wager_currency: DuelWagerCurrency | null;
          wager_amount: number;
          challenger_card_code: string | null;
          opponent_card_code: string | null;
          status: string;
          expires_at: number;
        }
      | undefined;

    if (!row) {
      throw new EconomyError(404, "Duel challenge not found.");
    }
    if (row.opponent_id !== acceptingUserId) {
      throw new EconomyError(403, "Only the challenged collector can accept this duel.");
    }
    if (row.status !== "pending") {
      throw new EconomyError(400, "This duel challenge has already been resolved.");
    }
    if (now > row.expires_at) {
      db.prepare(`UPDATE duel_challenges SET status = 'expired' WHERE id = ?`).run(challengeId);
      if (row.wager_amount > 0 && (row.wager_currency === "gold" || row.wager_currency === "tickets")) {
        ensureUserExists(db, row.challenger_id, now);
        addItemQty(db, row.challenger_id, row.wager_currency, row.wager_amount);
      }
      throw new EconomyError(400, "This duel challenge expired (any escrowed wager was refunded).");
    }

    const wagerCurrency =
      row.wager_amount > 0 && (row.wager_currency === "gold" || row.wager_currency === "tickets")
        ? row.wager_currency
        : null;
    const wagerAmount = wagerCurrency ? row.wager_amount : 0;

    // Opponent matches the escrowed wager atomically before battle starts
    if (wagerCurrency && wagerAmount > 0) {
      consumeItemQty(
        db,
        row.opponent_id,
        wagerCurrency,
        wagerAmount,
        wagerCurrency === "gold" ? "Gold" : "Drop Tickets"
      );
    }

    const squadA = draftDuelSquad(db, row.challenger_id, row.format, now, row.challenger_card_code);
    const squadB = draftDuelSquad(
      db,
      row.opponent_id,
      row.format,
      now,
      options.opponentCardCode ?? row.opponent_card_code
    );
    const recap = simulateTacticalCardDuel(squadA, squadB, row.format, randomFn);

    const profA = getDuelProfile(db, row.challenger_id, now);
    const profB = getDuelProfile(db, row.opponent_id, now);
    const resA = applyEloAndRewardsTx(db, row.challenger_id, recap.winnerSide === "A", profB.rating, false, now);
    const resB = applyEloAndRewardsTx(db, row.opponent_id, recap.winnerSide === "B", profA.rating, false, now);

    db.prepare(`UPDATE duel_challenges SET status = 'completed', opponent_card_code = ? WHERE id = ?`).run(
      options.opponentCardCode ?? null,
      challengeId
    );
    const winnerId = recap.winnerSide === "A" ? row.challenger_id : row.opponent_id;
    const loserId = recap.winnerSide === "A" ? row.opponent_id : row.challenger_id;
    recordWeeklyDuelWin(db, winnerId, now);

    // Pay full 2x wager pot to the winner!
    const wagerPot = wagerCurrency && wagerAmount > 0 ? wagerAmount * 2 : 0;
    if (wagerCurrency && wagerPot > 0) {
      addItemQty(db, winnerId, wagerCurrency, wagerPot);
    }

    // Record Living Card Legacy battle stats onto every fighter card
    for (const f of recap.teamA) {
      recordCardDuelLegacy(db, f.code, {
        won: recap.winnerSide === "A",
        kos: f.kos,
        damageDealt: f.damageDealt,
        isMvp: recap.mvpSide === "A" && f.name === recap.mvpName && f.damageDealt === recap.mvpDamage,
        ownerId: row.challenger_id,
        now,
      });
    }
    for (const f of recap.teamB) {
      recordCardDuelLegacy(db, f.code, {
        won: recap.winnerSide === "B",
        kos: f.kos,
        damageDealt: f.damageDealt,
        isMvp: recap.mvpSide === "B" && f.name === recap.mvpName && f.damageDealt === recap.mvpDamage,
        ownerId: row.opponent_id,
        now,
      });
    }

    // Update WANTED 5+ Win Streak Bounties & check if a WANTED champion was DETHRONED!
    const winnerProfAfter = getDuelProfile(db, winnerId, now);
    const wantedRes = processDuelWantedUpdateTx(db, {
      winnerId,
      winnerNewStreak: winnerProfAfter.winStreak,
      loserId,
      now,
    });

    return {
      recap,
      challengerId: row.challenger_id,
      opponentId: row.opponent_id,
      isAiOpponent: false,
      challengerRatingBefore: resA.before,
      challengerRatingAfter: resA.after,
      challengerDelta: resA.delta,
      opponentRatingBefore: resB.before,
      opponentRatingAfter: resB.after,
      opponentDelta: resB.delta,
      challengerGold: resA.gold,
      challengerInk: resA.ink,
      opponentGold: resB.gold,
      opponentInk: resB.ink,
      challengerProfile: getDuelProfile(db, row.challenger_id, now),
      wagerCurrency,
      wagerAmount,
      wagerPot,
      dethronedUserId: wantedRes.dethronedUserId,
      dethronedStreak: wantedRes.dethronedStreak,
      claimedWantedGold: wantedRes.claimedWantedGold,
      winnerWantedIssued: wantedRes.winnerWantedIssued,
      winnerNewlyWanted: wantedRes.winnerNewlyWanted,
    };
  });

  return tx();
}

export function declineDuelChallengeTx(
  db: KageraDatabase,
  challengeId: string,
  actorUserId: string
): { challengerId: string; opponentId: string; refundedWagerCurrency: DuelWagerCurrency | null; refundedWagerAmount: number } {
  const tx = db.transaction(() => {
    const row = db
      .prepare(`SELECT challenger_id, opponent_id, wager_currency, wager_amount, status FROM duel_challenges WHERE id = ?`)
      .get(challengeId) as
      | {
          challenger_id: string;
          opponent_id: string;
          wager_currency: DuelWagerCurrency | null;
          wager_amount: number;
          status: string;
        }
      | undefined;
    if (!row) throw new EconomyError(404, "Duel challenge not found.");
    if (actorUserId !== row.opponent_id && actorUserId !== row.challenger_id) {
      throw new EconomyError(403, "Only participants can decline or cancel this duel.");
    }
    if (row.status !== "pending") {
      throw new EconomyError(400, "This duel challenge is already closed.");
    }
    db.prepare(`UPDATE duel_challenges SET status = 'declined' WHERE id = ?`).run(challengeId);
    let refundedWagerCurrency: DuelWagerCurrency | null = null;
    let refundedWagerAmount = 0;
    if (row.wager_amount > 0 && (row.wager_currency === "gold" || row.wager_currency === "tickets")) {
      refundedWagerCurrency = row.wager_currency;
      refundedWagerAmount = row.wager_amount;
      ensureUserExists(db, row.challenger_id, Date.now());
      addItemQty(db, row.challenger_id, refundedWagerCurrency, refundedWagerAmount);
    }
    return {
      challengerId: row.challenger_id,
      opponentId: row.opponent_id,
      refundedWagerCurrency,
      refundedWagerAmount,
    };
  });
  return tx();
}

export function runAiDuelTx(
  db: KageraDatabase,
  userId: string,
  format: DuelFormat = "3v3",
  options: { now?: number; randomFn?: () => number; cardCode?: string | null; isRematch?: boolean } = {}
): DuelResolutionResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const cooldownMs = options.isRematch ? DUEL_REMATCH_COOLDOWN_MS : DUEL_COOLDOWN_MS;
    const prof = getDuelProfile(db, userId, now);
    if (prof.lastDuelAt !== null && now - prof.lastDuelAt < cooldownMs) {
      const waitSec = Math.ceil((cooldownMs - (now - prof.lastDuelAt)) / 1000);
      throw new EconomyError(400, `Duel cooldown active — ready again in **${waitSec}s**.`);
    }

    const squadA = draftDuelSquad(db, userId, format, now, options.cardCode);
    const squadB = buildAiChampionSquad(squadA, format, Math.floor(now / 1000) ^ userId.length, now);
    const recap = simulateTacticalCardDuel(squadA, squadB, format, randomFn);

    const aiRating = Math.max(950, prof.rating);
    const resA = applyEloAndRewardsTx(db, userId, recap.winnerSide === "A", aiRating, true, now);
    if (recap.winnerSide === "A") {
      recordWeeklyDuelWin(db, userId, now);
    }

    // Record Living Card Legacy battle stats onto every player card that fought
    for (const f of recap.teamA) {
      recordCardDuelLegacy(db, f.code, {
        won: recap.winnerSide === "A",
        kos: f.kos,
        damageDealt: f.damageDealt,
        isMvp: recap.mvpSide === "A" && f.name === recap.mvpName && f.damageDealt === recap.mvpDamage,
        ownerId: userId,
        now,
      });
    }

    const profAfter = getDuelProfile(db, userId, now);
    const wantedRes = processDuelWantedUpdateTx(db, {
      winnerId: recap.winnerSide === "A" ? userId : null,
      winnerNewStreak: profAfter.winStreak,
      loserId: recap.winnerSide === "B" ? userId : null,
      now,
    });

    return {
      recap,
      challengerId: userId,
      opponentId: "ARCHIVE_AI",
      isAiOpponent: true,
      challengerRatingBefore: resA.before,
      challengerRatingAfter: resA.after,
      challengerDelta: resA.delta,
      opponentRatingBefore: aiRating,
      opponentRatingAfter: aiRating,
      opponentDelta: 0,
      challengerGold: resA.gold,
      challengerInk: resA.ink,
      opponentGold: 0,
      opponentInk: 0,
      challengerProfile: profAfter,
      dethronedUserId: wantedRes.dethronedUserId,
      dethronedStreak: wantedRes.dethronedStreak,
      claimedWantedGold: wantedRes.claimedWantedGold,
      winnerWantedIssued: wantedRes.winnerWantedIssued,
      winnerNewlyWanted: wantedRes.winnerNewlyWanted,
    };
  });

  return tx();
}

// ===========================================================================
// 3. SERVER BOSS RAIDS / WORLD EVENTS (kraid)
// ===========================================================================

export const RAID_DURATION_MS = 3 * 60 * 60 * 1000; // 3 hours to defeat boss
export const RAID_RESPAWN_COOLDOWN_MS = 4 * 60 * 60 * 1000; // New boss every 4 hours
export const RAID_STRIKE_COOLDOWN_MS = 15 * 60 * 1000; // 15 min strike cooldown per player

export interface RaidBossDef {
  id: string;
  name: string;
  title: string;
  series: string;
  characterId: string;
  baseHp: number;
  phase2Quote: string;
  phase3Quote: string;
}

export const RAID_BOSSES: readonly RaidBossDef[] = [
  {
    id: "boss_sukuna",
    name: "Ryomen Sukuna",
    title: "King of Curses · Malevolent Shrine",
    series: "Jujutsu Kaisen",
    characterId: "sukuna",
    baseHp: 6400,
    phase2Quote: "Stand proud. You are strong — now endure Dismantle.",
    phase3Quote: "Domain Expansion: Malevolent Shrine!",
  },
  {
    id: "boss_aizen",
    name: "Sosuke Aizen",
    title: "Hogyoku Sovereign · Shattered Illusion",
    series: "Bleach",
    characterId: "aizen",
    baseHp: 6200,
    phase2Quote: "Since when were you under the impression you were landing hits?",
    phase3Quote: "Transcendence — Kurohitsugi descends!",
  },
  {
    id: "boss_beru",
    name: "Beru",
    title: "Jeju Island Ant King · Shadow Marshal",
    series: "Solo Leveling",
    characterId: "beru",
    baseHp: 6000,
    phase2Quote: "KIEEEEEEK! Who among you is the King of Humans?!",
    phase3Quote: "Crimson chitin erupts in abyssal shadow fury!",
  },
  {
    id: "boss_madara",
    name: "Madara Uchiha",
    title: "Ghost of the Uchiha · Shattered Heaven",
    series: "Naruto",
    characterId: "madara",
    baseHp: 6600,
    phase2Quote: "What will you do about the second meteor?",
    phase3Quote: "Perfect Susanoo — cleave the horizon!",
  },
  {
    id: "boss_doom",
    name: "Doctor Doom",
    title: "God Emperor of Latveria",
    series: "Marvel Comics",
    characterId: "cm_doctor_doom",
    baseHp: 6500,
    phase2Quote: "Doom does not fall to mortal collectors!",
    phase3Quote: "Arcane singularity — kneel before Doom!",
  },
  {
    id: "boss_alucard",
    name: "Alucard",
    title: "No-Life King · Restraint Level Zero",
    series: "Hellsing Ultimate",
    characterId: "alucard",
    baseHp: 6800,
    phase2Quote: "Release Control Art Restriction System — Level One.",
    phase3Quote: "Level Zero Unleashed — a crimson sea of familiars rises!",
  },
] as const;

export interface RaidDamageEntry {
  userId: string;
  totalDamage: number;
  strikesCount: number;
  lastStrikeAt: number;
  claimed: boolean;
  sharePct: number;
}

export interface GuildRaidState {
  id: string;
  guildId: string;
  bossId: string;
  bossName: string;
  bossTitle: string;
  bossSeries: string;
  bossCharacterId: string;
  maxHp: number;
  currentHp: number;
  hpPct: number;
  phase: 1 | 2 | 3 | 0; // 0 = Defeated
  status: "active" | "defeated" | "expired";
  spawnedAt: number;
  expiresAt: number;
  defeatedAt: number | null;
  contributors: RaidDamageEntry[];
  totalDamageDealt: number;
  nextRespawnAt: number | null;
}

function hydrateGuildRaidState(db: KageraDatabase, row: {
  id: string;
  guild_id: string;
  boss_id: string;
  boss_name: string;
  boss_title: string;
  boss_series: string;
  boss_character_id: string;
  max_hp: number;
  current_hp: number;
  status: string;
  spawned_at: number;
  expires_at: number;
  defeated_at: number | null;
}): GuildRaidState {
  const dmgRows = db
    .prepare(
      `SELECT user_id, total_damage, strikes_count, last_strike_at, claimed
       FROM guild_raid_damage
       WHERE raid_id = ?
       ORDER BY total_damage DESC, last_strike_at ASC`
    )
    .all(row.id) as Array<{
    user_id: string;
    total_damage: number;
    strikes_count: number;
    last_strike_at: number;
    claimed: number;
  }>;

  const totalDamageDealt = dmgRows.reduce((s, r) => s + r.total_damage, 0);
  const contributors: RaidDamageEntry[] = dmgRows.map((r) => ({
    userId: r.user_id,
    totalDamage: r.total_damage,
    strikesCount: r.strikes_count,
    lastStrikeAt: r.last_strike_at,
    claimed: r.claimed === 1,
    sharePct: totalDamageDealt > 0 ? (r.total_damage / totalDamageDealt) * 100 : 0,
  }));

  const hpPct = row.max_hp > 0 ? Math.max(0, Math.min(1, row.current_hp / row.max_hp)) : 0;
  const phase: 0 | 1 | 2 | 3 =
    row.current_hp <= 0 ? 0 : hpPct <= 0.2 ? 3 : hpPct <= 0.5 ? 2 : 1;

  return {
    id: row.id,
    guildId: row.guild_id,
    bossId: row.boss_id,
    bossName: row.boss_name,
    bossTitle: row.boss_title,
    bossSeries: row.boss_series,
    bossCharacterId: row.boss_character_id,
    maxHp: row.max_hp,
    currentHp: row.current_hp,
    hpPct,
    phase,
    status: row.status as "active" | "defeated" | "expired",
    spawnedAt: row.spawned_at,
    expiresAt: row.expires_at,
    defeatedAt: row.defeated_at,
    contributors,
    totalDamageDealt,
    nextRespawnAt:
      row.status === "active" ? null : row.spawned_at + RAID_RESPAWN_COOLDOWN_MS,
  };
}

export function getOrSpawnGuildRaidTx(
  db: KageraDatabase,
  guildId: string,
  options: { now?: number; forceSpawn?: boolean; randomFn?: () => number } = {}
): { raid: GuildRaidState; newlySpawned: boolean } {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;
  const safeGuild = guildId || "global";

  const tx = db.transaction(() => {
    const latest = db
      .prepare(
        `SELECT * FROM guild_raids WHERE guild_id = ? ORDER BY spawned_at DESC LIMIT 1`
      )
      .get(safeGuild) as
      | {
          id: string;
          guild_id: string;
          boss_id: string;
          boss_name: string;
          boss_title: string;
          boss_series: string;
          boss_character_id: string;
          max_hp: number;
          current_hp: number;
          status: string;
          spawned_at: number;
          expires_at: number;
          defeated_at: number | null;
        }
      | undefined;

    if (latest) {
      // Auto-expire overdue active raid
      if (latest.status === "active" && now >= latest.expires_at) {
        db.prepare(`UPDATE guild_raids SET status = 'expired' WHERE id = ?`).run(latest.id);
        latest.status = "expired";
      }

      if (latest.status === "active") {
        return { raid: hydrateGuildRaidState(db, latest), newlySpawned: false };
      }

      // If previous raid finished recently and not forced, return it so players can claim spoils!
      const cooldownElapsed = now - latest.spawned_at >= RAID_RESPAWN_COOLDOWN_MS;
      if (!options.forceSpawn && !cooldownElapsed) {
        return { raid: hydrateGuildRaidState(db, latest), newlySpawned: false };
      }
    }

    // Spawn a fresh World Raid Boss (avoid immediate repeat when possible)
    const eligible = latest
      ? RAID_BOSSES.filter((b) => b.id !== latest.boss_id)
      : [...RAID_BOSSES];
    const boss = eligible[Math.floor(randomFn() * eligible.length) % eligible.length];
    const id = `raid_${crypto.randomBytes(6).toString("hex")}`;
    const expiresAt = now + RAID_DURATION_MS;

    db.prepare(
      `INSERT INTO guild_raids
        (id, guild_id, boss_id, boss_name, boss_title, boss_series, boss_character_id, max_hp, current_hp, status, spawned_at, expires_at, defeated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL)`
    ).run(
      id,
      safeGuild,
      boss.id,
      boss.name,
      boss.title,
      boss.series,
      boss.characterId,
      boss.baseHp,
      boss.baseHp,
      now,
      expiresAt
    );

    const created = db.prepare(`SELECT * FROM guild_raids WHERE id = ?`).get(id) as typeof latest;
    return { raid: hydrateGuildRaidState(db, created!), newlySpawned: true };
  });

  return tx();
}

export interface StrikeRaidResult {
  raid: GuildRaidState;
  damageDealt: number;
  wasCriticalBurst: boolean;
  squadNames: string[];
  squadSize: number;
  instantGold: number;
  dealtFinishingBlow: boolean;
  phaseTransitionQuote: string | null;
}

export function strikeGuildRaidTx(
  db: KageraDatabase,
  guildId: string,
  userId: string,
  options: { now?: number; randomFn?: () => number } = {}
): StrikeRaidResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const { raid: initialRaid } = getOrSpawnGuildRaidTx(db, guildId, { now, randomFn });
    if (initialRaid.status !== "active") {
      if (initialRaid.status === "defeated") {
        throw new EconomyError(
          400,
          `**${initialRaid.bossName}** has already fallen! Click **Claim Raid Spoils** to collect your rewards.`
        );
      }
      throw new EconomyError(400, "No active World Raid Boss right now. Wait for the next spawn!");
    }

    // Enforce 15-min per-user strike cooldown
    const existingDmg = db
      .prepare(`SELECT last_strike_at FROM guild_raid_damage WHERE raid_id = ? AND user_id = ?`)
      .get(initialRaid.id, userId) as { last_strike_at: number } | undefined;

    if (existingDmg && now - existingDmg.last_strike_at < RAID_STRIKE_COOLDOWN_MS) {
      const remMin = Math.ceil((RAID_STRIKE_COOLDOWN_MS - (now - existingDmg.last_strike_at)) / 60_000);
      throw new EconomyError(
        400,
        `Your Job Board squad is recovering from the last raid strike — ready again in **${remMin}m**.`
      );
    }

    // Assemble up to 5 workers (Job Board first, then top owned cards)
    const state = getFullState(db, userId, now);
    if (state.cards.length === 0) {
      throw new EconomyError(400, "You need at least 1 card to strike the World Raid Boss! Run `kd` first.");
    }
    const byCode = new Map(state.cards.map((c) => [c.code, c]));
    const squad: OwnedCard[] = [];
    const seen = new Set<string>();
    for (const code of state.jobBoardSlots ?? []) {
      if (!code || seen.has(code)) continue;
      const c = byCode.get(code);
      if (c) {
        squad.push(c);
        seen.add(c.code);
      }
    }
    if (squad.length < 5) {
      const extras = [...state.cards]
        .filter((c) => !seen.has(c.code))
        .sort((a, b) => computeCardStats(b).effort - computeCardStats(a).effort);
      for (const c of extras) {
        squad.push(c);
        seen.add(c.code);
        if (squad.length >= 5) break;
      }
    }

    // Calculate real squad damage from Effort + Quickness + Style + Bond!
    let powerSum = 0;
    let avgStyle = 0;
    for (const c of squad) {
      const st = computeCardStats(c);
      powerSum += st.effort * 1.15 + st.toughness * 0.45 + st.quickness * 0.45;
      avgStyle += st.style;
    }
    avgStyle /= Math.max(1, squad.length);

    const critChance = Math.min(0.35, 0.12 + avgStyle * 0.0022);
    const wasCriticalBurst = randomFn() < critChance;
    const variance = 0.90 + randomFn() * 0.24;
    const rawDamage = Math.round(
      Math.max(180, powerSum * variance * (wasCriticalBurst ? 1.38 : 1.0))
    );
    const damageDealt = Math.min(initialRaid.currentHp, rawDamage);
    const nextHp = Math.max(0, initialRaid.currentHp - damageDealt);
    const dealtFinishingBlow = nextHp === 0;

    const prevPhase = initialRaid.phase;
    const nextHpPct = nextHp / Math.max(1, initialRaid.maxHp);
    const nextPhase = nextHp === 0 ? 0 : nextHpPct <= 0.2 ? 3 : nextHpPct <= 0.5 ? 2 : 1;

    db.prepare(
      `UPDATE guild_raids
       SET current_hp = ?,
           status = ?,
           defeated_at = CASE WHEN ? = 1 THEN ? ELSE defeated_at END
       WHERE id = ?`
    ).run(nextHp, dealtFinishingBlow ? "defeated" : "active", dealtFinishingBlow ? 1 : 0, now, initialRaid.id);

    db.prepare(
      `INSERT INTO guild_raid_damage (raid_id, user_id, total_damage, strikes_count, last_strike_at, claimed)
       VALUES (?, ?, ?, 1, ?, 0)
       ON CONFLICT(raid_id, user_id) DO UPDATE SET
         total_damage = guild_raid_damage.total_damage + excluded.total_damage,
         strikes_count = guild_raid_damage.strikes_count + 1,
         last_strike_at = excluded.last_strike_at`
    ).run(initialRaid.id, userId, damageDealt, now);

    const instantGold = 40 + (dealtFinishingBlow ? 75 : 0);
    addItemQty(db, userId, "gold", instantGold);

    if (dealtFinishingBlow && squad.length > 0) {
      const ace = [...squad].sort((a, b) => computeCardStats(b).effort - computeCardStats(a).effort)[0];
      recordCardRaidBossKillLegacy(db, ace.code, {
        bossName: initialRaid.bossName,
        userId,
        now,
      });
    }

    const bossDef = RAID_BOSSES.find((b) => b.id === initialRaid.bossId);
    let phaseTransitionQuote: string | null = null;
    if (bossDef && nextPhase !== prevPhase) {
      if (nextPhase === 2) phaseTransitionQuote = bossDef.phase2Quote;
      else if (nextPhase === 3) phaseTransitionQuote = bossDef.phase3Quote;
    }

    const updatedRow = db.prepare(`SELECT * FROM guild_raids WHERE id = ?`).get(initialRaid.id) as any;
    return {
      raid: hydrateGuildRaidState(db, updatedRow),
      damageDealt,
      wasCriticalBurst,
      squadNames: squad.map((c) => getCharacterById(c.characterId).name),
      squadSize: squad.length,
      instantGold,
      dealtFinishingBlow,
      phaseTransitionQuote,
    };
  });

  return tx();
}

export interface ClaimRaidSpoilsResult {
  raidId: string;
  bossName: string;
  rank: number;
  sharePct: number;
  gold: number;
  inkEssence: number;
  dust: number;
  tickets: number;
  mythicFrameDrop: { instanceId: string; frameId: FrameId; frameName: string } | null;
}

export function claimGuildRaidSpoilsTx(
  db: KageraDatabase,
  raidId: string,
  userId: string,
  options: { now?: number; randomFn?: () => number } = {}
): ClaimRaidSpoilsResult {
  const now = options.now ?? Date.now();
  const randomFn = options.randomFn ?? Math.random;

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const raidRow = db.prepare(`SELECT * FROM guild_raids WHERE id = ?`).get(raidId) as any;
    if (!raidRow) throw new EconomyError(404, "Raid encounter not found.");
    if (raidRow.status !== "defeated") {
      throw new EconomyError(400, "Spoils can only be claimed after the World Raid Boss is defeated!");
    }

    const raid = hydrateGuildRaidState(db, raidRow);
    const rankIdx = raid.contributors.findIndex((c) => c.userId === userId);
    if (rankIdx < 0) {
      throw new EconomyError(403, "You did not deal damage during this raid encounter.");
    }
    const entry = raid.contributors[rankIdx];
    if (entry.claimed) {
      throw new EconomyError(400, "You already claimed your spoils from this raid!");
    }

    const rank = rankIdx + 1;
    const isMvp = rank === 1;
    const isTop3 = rank <= 3;

    // Strict Ticket Economy Law: 0 Tickets from World Raids -> boosted Ink Essence & Star Dust!
    const gold = Math.round(180 + entry.sharePct * 3.2 + (isMvp ? 120 : isTop3 ? 55 : 0));
    const inkEssence = Math.round(10 + entry.sharePct * 0.18 + (isMvp ? 16 : isTop3 ? 8 : 0));
    const dust = Math.round(6 + entry.sharePct * 0.1 + (isMvp ? 15 : isTop3 ? 8 : 0));
    const tickets = 0;

    // Exclusive Mythic Frame Drop Roll: 12% MVP · 6% Top 3 · 3% Participant
    const mythicChance = isMvp ? 0.12 : isTop3 ? 0.06 : 0.03;
    const mythicFrameDrop =
      randomFn() < mythicChance ? mintMythicRaidFrameInstance(db, userId, now, randomFn) : null;

    addItemQty(db, userId, "gold", gold);
    addItemQty(db, userId, "ink_essence", inkEssence);
    if (dust > 0) addItemQty(db, userId, "dust_4", dust);

    const payload: ClaimRaidSpoilsResult = {
      raidId,
      bossName: raid.bossName,
      rank,
      sharePct: entry.sharePct,
      gold,
      inkEssence,
      dust,
      tickets,
      mythicFrameDrop,
    };

    const upd = db
      .prepare(
        `UPDATE guild_raid_damage
         SET claimed = 1, claimed_reward_json = ?
         WHERE raid_id = ? AND user_id = ? AND claimed = 0`
      )
      .run(JSON.stringify(payload), raidId, userId);

    if (upd.changes !== 1) {
      throw new EconomyError(400, "You already claimed your spoils from this raid!");
    }

    return payload;
  });

  return tx();
}

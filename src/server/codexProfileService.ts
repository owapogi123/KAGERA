import crypto from "node:crypto";
import { CHARACTERS, type CharacterDef } from "../web/data/characters";
import { getFrameById } from "../web/data/cosmetics";
import type { KageraDatabase } from "./db";
import {
  EconomyError,
  addItemQty,
  consumeItemQty,
  ensureUserExists,
} from "./economyService";

// ===========================================================================
// 1. HEIRLOOM PROFILE THEMES (`kprofile theme` / `ktheme`)
// ===========================================================================

export type ProfileThemeId =
  | "crimson_mulberry"
  | "obsidian_wax"
  | "ivory_parchment"
  | "midnight_velvet";

export interface ProfileThemeSpec {
  id: ProfileThemeId;
  name: string;
  shortDesc: string;
  assetFilename: string;
  costGold: number;
  costGems: number | null;
  accentColorHex: string;
  /** True for the 3 newer deckle-edge mat layouts where the silk bow sits slightly lower at top-center */
  isBotanicalMatLayout: boolean;
}

export const PROFILE_THEMES: readonly ProfileThemeSpec[] = [
  {
    id: "crimson_mulberry",
    name: "Crimson Mulberry",
    shortDesc: "Oxblood handmade paper · dried rosebuds · crimson laurel seal",
    assetFilename: "kprofile-backdrop.png",
    costGold: 0,
    costGems: null,
    accentColorHex: "#DEC498",
    isBotanicalMatLayout: false,
  },
  {
    id: "obsidian_wax",
    name: "Obsidian Wax",
    shortDesc: "Charcoal-obsidian mulberry · smoked eucalyptus · brushed-gold wax seal",
    assetFilename: "kprofile-obsidian.jpg",
    costGold: 1500,
    costGems: null,
    accentColorHex: "#E3C88B",
    isBotanicalMatLayout: true,
  },
  {
    id: "ivory_parchment",
    name: "Ivory Parchment",
    shortDesc: "Antique cream cotton rag · pressed sage · oxblood wax seal",
    assetFilename: "kprofile-ivory.jpg",
    costGold: 2500,
    costGems: null,
    accentColorHex: "#E7D5B4",
    isBotanicalMatLayout: true,
  },
  {
    id: "midnight_velvet",
    name: "Midnight Velvet",
    shortDesc: "Deep indigo archival paper · silver-blue thistle · sapphire wax seal",
    assetFilename: "kprofile-midnight.jpg",
    costGold: 4000,
    costGems: 50,
    accentColorHex: "#CFE0F5",
    isBotanicalMatLayout: true,
  },
] as const;

export const PROFILE_THEME_MAP: Readonly<Record<ProfileThemeId, ProfileThemeSpec>> =
  Object.fromEntries(PROFILE_THEMES.map((t) => [t.id, t])) as Record<
    ProfileThemeId,
    ProfileThemeSpec
  >;

export function getProfileThemeSpec(rawId: string | null | undefined): ProfileThemeSpec {
  if (rawId && rawId in PROFILE_THEME_MAP) {
    return PROFILE_THEME_MAP[rawId as ProfileThemeId];
  }
  return PROFILE_THEME_MAP.crimson_mulberry;
}

export function matchProfileThemeByQuery(rawQuery: string): ProfileThemeSpec | null {
  const q = rawQuery.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!q) return null;
  for (const theme of PROFILE_THEMES) {
    if (
      theme.id === q ||
      theme.name.toLowerCase() === rawQuery.trim().toLowerCase() ||
      theme.id.startsWith(q) ||
      theme.name.toLowerCase().includes(rawQuery.trim().toLowerCase())
    ) {
      return theme;
    }
  }
  return null;
}

export function getUserProfileCustomization(
  db: KageraDatabase,
  userId: string
): {
  activeTitle: string | null;
  bio: string | null;
  activeTheme: ProfileThemeSpec;
  unlockedThemeIds: ProfileThemeId[];
} {
  const userRow = db
    .prepare(`SELECT event_title, profile_bio, profile_theme FROM users WHERE user_id = ?`)
    .get(userId) as
    | { event_title: string | null; profile_bio: string | null; profile_theme: string | null }
    | undefined;

  const unlockedRows = db
    .prepare(`SELECT theme_id FROM user_profile_themes WHERE user_id = ?`)
    .all(userId) as { theme_id: string }[];

  const unlockedSet = new Set<ProfileThemeId>(["crimson_mulberry"]);
  for (const r of unlockedRows) {
    if (r.theme_id in PROFILE_THEME_MAP) {
      unlockedSet.add(r.theme_id as ProfileThemeId);
    }
  }

  const activeTheme = getProfileThemeSpec(userRow?.profile_theme);
  return {
    activeTitle: userRow?.event_title ?? null,
    bio: userRow?.profile_bio ?? null,
    activeTheme,
    unlockedThemeIds: Array.from(unlockedSet),
  };
}

export function buyOrEquipProfileThemeTx(
  db: KageraDatabase,
  userId: string,
  rawQuery: string,
  options: { payWithGems?: boolean; now?: number } = {}
): { theme: ProfileThemeSpec; purchased: boolean; paidLabel: string | null } {
  const now = options.now ?? Date.now();
  const theme = matchProfileThemeByQuery(rawQuery);
  if (!theme) {
    throw new EconomyError(
      404,
      `Theme \`${rawQuery}\` not found. Available: ${PROFILE_THEMES.map((t) => `\`${t.name}\``).join(", ")}.`
    );
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const alreadyUnlocked =
      theme.id === "crimson_mulberry" ||
      Boolean(
        db
          .prepare(`SELECT 1 FROM user_profile_themes WHERE user_id = ? AND theme_id = ?`)
          .get(userId, theme.id)
      );

    let purchased = false;
    let paidLabel: string | null = null;

    if (!alreadyUnlocked) {
      if (options.payWithGems && theme.costGems && theme.costGems > 0) {
        consumeItemQty(db, userId, "gems", theme.costGems, "Gems");
        paidLabel = `${theme.costGems} Gems`;
      } else {
        consumeItemQty(db, userId, "gold", theme.costGold, "Gold");
        paidLabel = `${theme.costGold.toLocaleString()} Gold`;
      }
      db.prepare(
        `INSERT OR IGNORE INTO user_profile_themes (user_id, theme_id, unlocked_at) VALUES (?, ?, ?)`
      ).run(userId, theme.id, now);
      purchased = true;
    }

    db.prepare(`UPDATE users SET profile_theme = ? WHERE user_id = ?`).run(theme.id, userId);
    return { theme, purchased, paidLabel };
  });

  return tx();
}

// ===========================================================================
// 2. COLLECTOR BIO & TITLE SWITCHER (`kbio` / `ktitle`)
// ===========================================================================

export const MAX_PROFILE_BIO_LENGTH = 48;

export function setUserProfileBioTx(
  db: KageraDatabase,
  userId: string,
  rawBio: string,
  now: number = Date.now()
): { bio: string | null } {
  const cleaned = rawBio.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  const lower = cleaned.toLowerCase();
  const nextBio =
    !cleaned || lower === "clear" || lower === "none" || lower === "reset" ? null : cleaned;

  if (nextBio && nextBio.length > MAX_PROFILE_BIO_LENGTH) {
    throw new EconomyError(
      400,
      `Bio must be **${MAX_PROFILE_BIO_LENGTH} characters** or fewer (yours is ${nextBio.length}).`
    );
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    db.prepare(`UPDATE users SET profile_bio = ? WHERE user_id = ?`).run(nextBio, userId);
    return { bio: nextBio };
  });

  return tx();
}

export interface UnlockedTitleEntry {
  title: string;
  source: string;
  unlockedAt: number;
}

export function grantUserTitleInternal(
  db: KageraDatabase,
  userId: string,
  title: string,
  source: string,
  now: number
): void {
  const clean = title.trim().slice(0, 36);
  if (!clean) return;
  db.prepare(
    `INSERT OR IGNORE INTO user_titles (user_id, title, source, unlocked_at)
     VALUES (?, ?, ?, ?)`
  ).run(userId, clean, source, now);
}

/**
 * Syncs automatic milestone titles (Collector, Low-Print Hunter, Mint Sovereign,
 * Server Booster, and any existing Weekly Event / Series Codex titles) into `user_titles`.
 */
export const TESTER_XMAS_TITLE = "Tester";
export const TESTER_XMAS_FRAME_ID = "lim_arcane_jinx" as const;
/** Exact 12:00:00 AM Christmas Midnight (Dec 25, 2026 00:00:00 UTC+8 / PH Time) */
export const TESTER_XMAS_UNLOCK_AT = Date.UTC(2026, 11, 24, 16, 0, 0);
/** Exact 12:00:00 AM Jan 2, 2027 (UTC+8 / PH Time) — claim window closes */
export const TESTER_XMAS_EXPIRES_AT = Date.UTC(2027, 0, 1, 16, 0, 0);

/** Main Kagera Discord server + `tester` role for the locked Dec 24 snapshot */
export const KAGERA_MAIN_GUILD_ID = "1579637612216590439";
export const KAGERA_TESTER_ROLE_ID = "1585626211969794190";

/**
 * Option B — Locked snapshot of all 38 human members in the Kagera server
 * captured on Dec 24, 2026 (4 bots excluded). At exact 12:00:00 AM Dec 25,
 * these members automatically receive the Discord `@tester` role + `Tester` title.
 */
export const TESTER_XMAS_SNAPSHOT_IDS: readonly string[] = [
  "380001888940195842",
  "478539271117209621",
  "612528688793387018",
  "711476251680047214",
  "727144084824916041",
  "742978516274118696",
  "752139965516873748",
  "762976273201889291",
  "821530058975477801",
  "841919186111954945",
  "882192789335588904",
  "905033478968578100",
  "921075002160316418",
  "927173754126217256",
  "937317590521483286",
  "996772146690928640",
  "1084836681364025384",
  "1090113660225077310",
  "1106963921824395315",
  "1133682821995712636",
  "1134825247443529760",
  "1183294609737129998",
  "1192042613080068146",
  "1198520683060265051",
  "1203140934750179360",
  "1211657268542709811",
  "1230168271475572851",
  "1252686832609529930",
  "1353346349680300032",
  "1435922152506523761",
  "1475917228254695520",
  "1485905229256986656",
  "1492406206138941480",
  "1496349231210823734",
  "1523700649924231208",
  "1533106894753890389",
  "1543044976378642492",
  "1572159881123733569",
];

const TESTER_XMAS_SNAPSHOT_SET = new Set<string>(TESTER_XMAS_SNAPSHOT_IDS);

export function isTesterSnapshotEligible(userId: string): boolean {
  return TESTER_XMAS_SNAPSHOT_SET.has(userId);
}

export function hasDispatchedTesterMidnightRoles(db: KageraDatabase): boolean {
  const row = db
    .prepare(`SELECT value FROM global_meta WHERE key = 'tester_xmas_2026_auto_roles_at'`)
    .get() as { value?: string } | undefined;
  return Boolean(row?.value);
}

export function markTesterMidnightRolesDispatched(
  db: KageraDatabase,
  now: number = Date.now()
): void {
  db.prepare(
    `INSERT INTO global_meta (key, value) VALUES ('tester_xmas_2026_auto_roles_at', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(now));
}

export function hasClaimedTesterChristmasGift(db: KageraDatabase, userId: string): boolean {
  const row = db
    .prepare(`SELECT value FROM global_meta WHERE key = ?`)
    .get(`tester_xmas_2026_claim:${userId}`) as { value?: string } | undefined;
  return Boolean(row?.value);
}

export function grantTesterMidnightTitlesBatchTx(
  db: KageraDatabase,
  userIds: readonly string[],
  now: number = Date.now()
): { grantedCount: number; alreadyDispatched: boolean } {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT value FROM global_meta WHERE key = 'tester_xmas_2026_auto_titles_at'`)
      .get() as { value?: string } | undefined;
    if (existing?.value) {
      return { grantedCount: 0, alreadyDispatched: true };
    }

    let grantedCount = 0;
    const uniqueIds = Array.from(new Set(userIds.map((u) => u.trim()).filter(Boolean)));
    for (const uid of uniqueIds) {
      ensureUserExists(db, uid, now);
      grantUserTitleInternal(db, uid, TESTER_XMAS_TITLE, "tester_xmas_2026", now);
      const userRow = db
        .prepare(`SELECT event_title FROM users WHERE user_id = ?`)
        .get(uid) as { event_title: string | null } | undefined;
      if (!userRow?.event_title) {
        db.prepare(`UPDATE users SET event_title = ? WHERE user_id = ?`).run(TESTER_XMAS_TITLE, uid);
      }
      grantedCount += 1;
    }

    db.prepare(
      `INSERT INTO global_meta (key, value) VALUES ('tester_xmas_2026_auto_titles_at', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(String(now));

    return { grantedCount, alreadyDispatched: false };
  });
  return tx();
}

export function syncAndListUserTitlesTx(
  db: KageraDatabase,
  userId: string,
  options: { isServerBooster?: boolean; isTesterRole?: boolean; now?: number } = {}
): { activeTitle: string | null; titles: UnlockedTitleEntry[] } {
  const now = options.now ?? Date.now();

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);

    // 1. Preserve any existing active event_title in user_titles
    const userRow = db
      .prepare(`SELECT event_title FROM users WHERE user_id = ?`)
      .get(userId) as { event_title: string | null } | undefined;
    if (userRow?.event_title) {
      grantUserTitleInternal(db, userId, userRow.event_title, "weekly_event", now);
    }

    // 2. Sync any weekly_event_awards titles
    const awardTitles = db
      .prepare(
        `SELECT title_awarded, awarded_at FROM weekly_event_awards
         WHERE user_id = ? AND title_awarded IS NOT NULL`
      )
      .all(userId) as { title_awarded: string; awarded_at: number }[];
    for (const a of awardTitles) {
      grantUserTitleInternal(db, userId, a.title_awarded, "weekly_event", a.awarded_at);
    }

    // 3. Sync Series Codex claimed titles
    const codexTitles = db
      .prepare(
        `SELECT title_awarded, claimed_at FROM series_codex_claims
         WHERE user_id = ? AND title_awarded IS NOT NULL`
      )
      .all(userId) as { title_awarded: string; claimed_at: number }[];
    for (const c of codexTitles) {
      grantUserTitleInternal(db, userId, c.title_awarded, "codex", c.claimed_at);
    }

    // 4. Automatic collection milestones
    const cardStats = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN print_number <= 9 THEN 1 ELSE 0 END), 0) AS low_prints,
           COALESCE(SUM(CASE WHEN stars = 5 THEN 1 ELSE 0 END), 0) AS five_stars
         FROM cards WHERE owner_id = ?`
      )
      .get(userId) as { total: number; low_prints: number; five_stars: number } | undefined;

    if ((cardStats?.total ?? 0) >= 10) {
      grantUserTitleInternal(db, userId, "Archivist", "milestone", now);
    }
    if ((cardStats?.low_prints ?? 0) >= 3) {
      grantUserTitleInternal(db, userId, "Low-Print Hunter", "milestone", now);
    }
    if ((cardStats?.five_stars ?? 0) >= 3) {
      grantUserTitleInternal(db, userId, "Mint Sovereign", "milestone", now);
    }
    if (options.isServerBooster) {
      grantUserTitleInternal(db, userId, "Server Booster", "booster", now);
    }
    if ((options.isTesterRole || isTesterSnapshotEligible(userId)) && now >= TESTER_XMAS_UNLOCK_AT) {
      grantUserTitleInternal(db, userId, TESTER_XMAS_TITLE, "tester_xmas_2026", now);
    }

    const rows = db
      .prepare(
        `SELECT title, source, unlocked_at FROM user_titles
         WHERE user_id = ?
         ORDER BY unlocked_at DESC, title ASC`
      )
      .all(userId) as { title: string; source: string; unlocked_at: number }[];

    return {
      activeTitle: userRow?.event_title ?? null,
      titles: rows.map((r) => ({
        title: r.title,
        source: r.source,
        unlockedAt: r.unlocked_at,
      })),
    };
  });

  return tx();
}

export function equipUserTitleTx(
  db: KageraDatabase,
  userId: string,
  rawQuery: string,
  options: { isServerBooster?: boolean; isTesterRole?: boolean; now?: number } = {}
): { activeTitle: string | null } {
  const now = options.now ?? Date.now();
  const synced = syncAndListUserTitlesTx(db, userId, options);
  const trimmed = rawQuery.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "clear" || lower === "none" || lower === "remove" || lower === "unequip") {
    db.prepare(`UPDATE users SET event_title = NULL WHERE user_id = ?`).run(userId);
    return { activeTitle: null };
  }

  // Allow picking by 1-based index OR name match
  const idx = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) - 1 : -1;
  const matched =
    idx >= 0 && idx < synced.titles.length
      ? synced.titles[idx]
      : synced.titles.find((t) => t.title.toLowerCase() === lower) ??
        synced.titles.find((t) => t.title.toLowerCase().includes(lower));

  if (!matched) {
    throw new EconomyError(
      404,
      `You haven't unlocked a title matching \`${trimmed}\`. Run \`ktitle\` to see your unlocked titles.`
    );
  }

  db.prepare(`UPDATE users SET event_title = ? WHERE user_id = ?`).run(matched.title, userId);
  return { activeTitle: matched.title };
}

/**
 * 1-time Advance Christmas 2026 Tester Exclusive Reward (`ktester` / `/tester`):
 * Grants the unobtainable Super Limited "Arcane · Jinx [Tester Limited]" frame
 * and the limited "Christmas Tester" collector title strictly to Discord `tester` role holders.
 */
export function claimTesterChristmasGiftTx(
  db: KageraDatabase,
  userId: string,
  options: { isTesterRole?: boolean; now?: number } = {}
): {
  alreadyClaimed: boolean;
  frameId: typeof TESTER_XMAS_FRAME_ID;
  frameName: string;
  frameInstanceId: string | null;
  title: string;
  autoEquippedTitle: boolean;
} {
  const now = options.now ?? Date.now();
  const frameMeta = getFrameById(TESTER_XMAS_FRAME_ID);
  const claimKey = `tester_xmas_2026_claim:${userId}`;

  if (now < TESTER_XMAS_UNLOCK_AT) {
    const unlockSec = Math.floor(TESTER_XMAS_UNLOCK_AT / 1000);
    throw new EconomyError(
      403,
      `The limited **Arcane · Jinx** frame unlocks at **12:00 AM** (<t:${unlockSec}:R>). Come back at midnight! 🎄`
    );
  }

  const preExistingClaim = db
    .prepare(`SELECT value FROM global_meta WHERE key = ?`)
    .get(claimKey) as { value?: string } | undefined;

  if (preExistingClaim?.value) {
    return {
      alreadyClaimed: true,
      frameId: TESTER_XMAS_FRAME_ID,
      frameName: frameMeta.name,
      frameInstanceId: preExistingClaim.value,
      title: TESTER_XMAS_TITLE,
      autoEquippedTitle: false,
    };
  }

  if (now >= TESTER_XMAS_EXPIRES_AT) {
    const expireSec = Math.floor(TESTER_XMAS_EXPIRES_AT / 1000);
    throw new EconomyError(
      410,
      `The limited **Arcane · Jinx** Christmas claim expired on **<t:${expireSec}:f>** and can no longer be claimed.`
    );
  }

  if (!options.isTesterRole && !isTesterSnapshotEligible(userId)) {
    throw new EconomyError(
      403,
      `This limited **Arcane · Jinx** frame is exclusively reserved for members with the **tester** role.`
    );
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    grantUserTitleInternal(db, userId, TESTER_XMAS_TITLE, "tester_xmas_2026", now);

    const existingClaim = db
      .prepare(`SELECT value FROM global_meta WHERE key = ?`)
      .get(claimKey) as { value?: string } | undefined;

    if (existingClaim?.value) {
      return {
        alreadyClaimed: true,
        frameId: TESTER_XMAS_FRAME_ID,
        frameName: frameMeta.name,
        frameInstanceId: existingClaim.value,
        title: TESTER_XMAS_TITLE,
        autoEquippedTitle: false,
      };
    }

    const instanceId = `frm_jinx_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
       VALUES (?, ?, 'frame', ?, ?)`
    ).run(instanceId, userId, TESTER_XMAS_FRAME_ID, now);

    db.prepare(
      `INSERT INTO global_meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(claimKey, instanceId);

    const userRow = db
      .prepare(`SELECT event_title FROM users WHERE user_id = ?`)
      .get(userId) as { event_title: string | null } | undefined;
    let autoEquippedTitle = false;
    if (!userRow?.event_title) {
      db.prepare(`UPDATE users SET event_title = ? WHERE user_id = ?`).run(TESTER_XMAS_TITLE, userId);
      autoEquippedTitle = true;
    }

    return {
      alreadyClaimed: false,
      frameId: TESTER_XMAS_FRAME_ID,
      frameName: frameMeta.name,
      frameInstanceId: instanceId,
      title: TESTER_XMAS_TITLE,
      autoEquippedTitle,
    };
  });

  return tx();
}

// ===========================================================================
// 3. SERIES COMPLETION CODEX (`kcodex` / `kseries` / `/codex`)
// ===========================================================================

export interface SeriesCodexReward {
  gold: number;
  inkEssence: number;
  dust: number;
  tickets: number;
  glassStars: number;
  title: string;
}

export interface SeriesCodexProgress {
  series: string;
  totalCount: number;
  ownedCount: number;
  completed: boolean;
  claimed: boolean;
  reward: SeriesCodexReward;
  characters: Array<{
    id: string;
    name: string;
    owned: boolean;
  }>;
}

export interface CodexOverview {
  totalSeries: number;
  completedSeries: number;
  claimedSeries: number;
  unclaimedCompleted: SeriesCodexProgress[];
  inProgress: SeriesCodexProgress[];
  completedList: SeriesCodexProgress[];
}

const SERIES_ALIASES: Readonly<Record<string, string>> = {
  jjk: "jujutsu kaisen",
  csm: "chainsaw man",
  hxh: "hunter x hunter",
  aot: "attack on titan",
  snk: "attack on titan",
  ds: "demon slayer",
  kny: "demon slayer",
  op: "one piece",
  bc: "black clover",
  sl: "solo leveling",
  mha: "my hero academia",
  bnha: "my hero academia",
  dbz: "dragon ball",
  fmab: "fullmetal alchemist",
  sao: "sword art online",
};

let cachedSeriesGroups: Map<string, CharacterDef[]> | null = null;

function getSeriesGroups(): Map<string, CharacterDef[]> {
  if (cachedSeriesGroups) return cachedSeriesGroups;
  const groups = new Map<string, CharacterDef[]>();
  for (const ch of CHARACTERS) {
    if (ch.limitedEdition) continue;
    const key = ch.series.trim();
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(ch);
    else groups.set(key, [ch]);
  }
  cachedSeriesGroups = groups;
  return groups;
}

// Strict Ticket Economy Law: 0 Tickets in Codex (pays Cosmetic Ink Essence, Star Dust & Glass Stars!)
export function computeSeriesCodexReward(seriesName: string, totalCount: number): SeriesCodexReward {
  const shortSeries = seriesName.length > 26 ? `${seriesName.slice(0, 25).trim()}…` : seriesName;
  const title = `${shortSeries} Master`;
  if (totalCount >= 10) {
    return { gold: 1500, inkEssence: 90, dust: 60, tickets: 0, glassStars: 2, title };
  }
  if (totalCount >= 6) {
    return { gold: 900, inkEssence: 55, dust: 35, tickets: 0, glassStars: 1, title };
  }
  if (totalCount >= 3) {
    return { gold: 500, inkEssence: 35, dust: 20, tickets: 0, glassStars: 0, title };
  }
  return { gold: 200, inkEssence: 20, dust: 10, tickets: 0, glassStars: 0, title };
}

function getOwnedCharacterIdSet(db: KageraDatabase, userId: string): Set<string> {
  const rows = db
    .prepare(`SELECT DISTINCT character_id FROM cards WHERE owner_id = ?`)
    .all(userId) as { character_id: string }[];
  return new Set(rows.map((r) => r.character_id));
}

function getClaimedSeriesSet(db: KageraDatabase, userId: string): Set<string> {
  const rows = db
    .prepare(`SELECT series_name FROM series_codex_claims WHERE user_id = ?`)
    .all(userId) as { series_name: string }[];
  return new Set(rows.map((r) => r.series_name));
}

function buildSeriesProgress(
  series: string,
  chars: readonly CharacterDef[],
  ownedIds: ReadonlySet<string>,
  claimedSet: ReadonlySet<string>
): SeriesCodexProgress {
  let ownedCount = 0;
  const characters = chars.map((ch) => {
    const owned = ownedIds.has(ch.id);
    if (owned) ownedCount += 1;
    return { id: ch.id, name: ch.name, owned };
  });
  return {
    series,
    totalCount: chars.length,
    ownedCount,
    completed: ownedCount >= chars.length && chars.length > 0,
    claimed: claimedSet.has(series),
    reward: computeSeriesCodexReward(series, chars.length),
    characters,
  };
}

export function getUserCodexOverview(db: KageraDatabase, userId: string): CodexOverview {
  const groups = getSeriesGroups();
  const ownedIds = getOwnedCharacterIdSet(db, userId);
  const claimedSet = getClaimedSeriesSet(db, userId);

  const unclaimedCompleted: SeriesCodexProgress[] = [];
  const inProgress: SeriesCodexProgress[] = [];
  const completedList: SeriesCodexProgress[] = [];

  for (const [series, chars] of groups.entries()) {
    const prog = buildSeriesProgress(series, chars, ownedIds, claimedSet);
    if (prog.completed) {
      completedList.push(prog);
      if (!prog.claimed) unclaimedCompleted.push(prog);
    } else if (prog.ownedCount > 0) {
      inProgress.push(prog);
    }
  }

  inProgress.sort((a, b) => {
    const pctDiff = b.ownedCount / b.totalCount - a.ownedCount / a.totalCount;
    if (Math.abs(pctDiff) > 0.001) return pctDiff;
    return b.ownedCount - a.ownedCount || a.series.localeCompare(b.series);
  });

  completedList.sort((a, b) => b.totalCount - a.totalCount || a.series.localeCompare(b.series));
  unclaimedCompleted.sort((a, b) => b.totalCount - a.totalCount || a.series.localeCompare(b.series));

  return {
    totalSeries: groups.size,
    completedSeries: completedList.length,
    claimedSeries: claimedSet.size,
    unclaimedCompleted,
    inProgress,
    completedList,
  };
}

export function getUserCodexSeriesDetail(
  db: KageraDatabase,
  userId: string,
  rawQuery: string
): SeriesCodexProgress | null {
  const raw = rawQuery.trim().toLowerCase();
  if (!raw) return null;
  const expanded = SERIES_ALIASES[raw] ?? raw;
  const groups = getSeriesGroups();

  let matchedSeries: string | null = null;
  for (const series of groups.keys()) {
    if (series.toLowerCase() === expanded) {
      matchedSeries = series;
      break;
    }
  }
  if (!matchedSeries) {
    for (const series of groups.keys()) {
      if (series.toLowerCase().startsWith(expanded)) {
        matchedSeries = series;
        break;
      }
    }
  }
  if (!matchedSeries) {
    for (const series of groups.keys()) {
      if (series.toLowerCase().includes(expanded)) {
        matchedSeries = series;
        break;
      }
    }
  }
  if (!matchedSeries) return null;

  const ownedIds = getOwnedCharacterIdSet(db, userId);
  const claimedSet = getClaimedSeriesSet(db, userId);
  return buildSeriesProgress(matchedSeries, groups.get(matchedSeries)!, ownedIds, claimedSet);
}

export interface CodexClaimResult {
  claimedSeries: Array<{
    series: string;
    gold: number;
    inkEssence: number;
    dust: number;
    tickets: number;
    glassStars: number;
    title: string;
  }>;
  totalGold: number;
  totalInkEssence: number;
  totalDust: number;
  totalTickets: number;
  totalGlassStars: number;
}

export function claimCompletedCodexSeriesTx(
  db: KageraDatabase,
  userId: string,
  now: number = Date.now()
): CodexClaimResult {
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    const overview = getUserCodexOverview(db, userId);
    const claimedSeries: CodexClaimResult["claimedSeries"] = [];
    let totalGold = 0;
    let totalInkEssence = 0;
    let totalDust = 0;
    let totalTickets = 0;
    let totalGlassStars = 0;

    for (const entry of overview.unclaimedCompleted) {
      const r = entry.reward;
      const inserted = db
        .prepare(
          `INSERT OR IGNORE INTO series_codex_claims
            (user_id, series_name, gold_awarded, tickets_awarded, glass_stars_awarded, title_awarded, claimed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(userId, entry.series, r.gold, r.tickets, r.glassStars, r.title, now);

      if (inserted.changes > 0) {
        if (r.gold > 0) addItemQty(db, userId, "gold", r.gold);
        if (r.inkEssence > 0) addItemQty(db, userId, "ink_essence", r.inkEssence);
        if (r.dust > 0) addItemQty(db, userId, "dust_4", r.dust);
        if (r.tickets > 0) addItemQty(db, userId, "tickets", r.tickets);
        if (r.glassStars > 0) addItemQty(db, userId, "glass_star_entity", r.glassStars);
        grantUserTitleInternal(db, userId, r.title, "codex", now);
        totalGold += r.gold;
        totalInkEssence += r.inkEssence;
        totalDust += r.dust;
        totalTickets += r.tickets;
        totalGlassStars += r.glassStars;
        claimedSeries.push({
          series: entry.series,
          gold: r.gold,
          inkEssence: r.inkEssence,
          dust: r.dust,
          tickets: r.tickets,
          glassStars: r.glassStars,
          title: r.title,
        });
      }
    }

    return { claimedSeries, totalGold, totalInkEssence, totalDust, totalTickets, totalGlassStars };
  });

  return tx();
}

// ===========================================================================
// 5. PLAYER PRIVACY SETTINGS (`kprivate` / `kprivacy` / `/privacy`)
// ===========================================================================

export type PrivacyCategory =
  | "inventory"
  | "collection"
  | "profile"
  | "wishlist"
  | "album"
  | "leaderboard";

export interface UserPrivacySettings {
  hideInventory: boolean;
  hideCollection: boolean;
  hideProfile: boolean;
  hideWishlist: boolean;
  hideAlbum: boolean;
  hideLeaderboard: boolean;
  updatedAt: number;
}

const PRIVACY_COL_BY_CATEGORY: Readonly<Record<PrivacyCategory, string>> = {
  inventory: "hide_inventory",
  collection: "hide_collection",
  profile: "hide_profile",
  wishlist: "hide_wishlist",
  album: "hide_album",
  leaderboard: "hide_leaderboard",
};

interface UserPrivacyRow {
  hide_inventory: number;
  hide_collection: number;
  hide_profile: number;
  hide_wishlist: number;
  hide_album: number;
  hide_leaderboard: number;
  updated_at: number;
}

function mapPrivacyRow(row?: UserPrivacyRow): UserPrivacySettings {
  return {
    hideInventory: Boolean(row?.hide_inventory),
    hideCollection: Boolean(row?.hide_collection),
    hideProfile: Boolean(row?.hide_profile),
    hideWishlist: Boolean(row?.hide_wishlist),
    hideAlbum: Boolean(row?.hide_album),
    hideLeaderboard: Boolean(row?.hide_leaderboard),
    updatedAt: row?.updated_at ?? 0,
  };
}

export function getUserPrivacySettings(
  db: KageraDatabase,
  userId: string
): UserPrivacySettings {
  const row = db
    .prepare(
      `SELECT hide_inventory, hide_collection, hide_profile, hide_wishlist, hide_album, hide_leaderboard, updated_at
       FROM user_privacy
       WHERE user_id = ?`
    )
    .get(userId) as UserPrivacyRow | undefined;
  return mapPrivacyRow(row);
}

export function toggleUserPrivacyTx(
  db: KageraDatabase,
  userId: string,
  category: PrivacyCategory,
  now: number = Date.now()
): { settings: UserPrivacySettings; category: PrivacyCategory; isNowPrivate: boolean } {
  const col = PRIVACY_COL_BY_CATEGORY[category];
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    db.prepare(
      `INSERT OR IGNORE INTO user_privacy (user_id, updated_at) VALUES (?, ?)`
    ).run(userId, now);
    db.prepare(
      `UPDATE user_privacy
       SET ${col} = CASE WHEN ${col} = 1 THEN 0 ELSE 1 END,
           updated_at = ?
       WHERE user_id = ?`
    ).run(now, userId);

    const settings = getUserPrivacySettings(db, userId);
    const isNowPrivate =
      category === "inventory"
        ? settings.hideInventory
        : category === "collection"
          ? settings.hideCollection
          : category === "profile"
            ? settings.hideProfile
            : category === "wishlist"
              ? settings.hideWishlist
              : category === "album"
                ? settings.hideAlbum
                : settings.hideLeaderboard;

    return { settings, category, isNowPrivate };
  });

  return tx();
}

export function setAllUserPrivacyTx(
  db: KageraDatabase,
  userId: string,
  isPrivate: boolean,
  now: number = Date.now()
): UserPrivacySettings {
  const flag = isPrivate ? 1 : 0;
  const tx = db.transaction(() => {
    ensureUserExists(db, userId, now);
    db.prepare(
      `INSERT INTO user_privacy
        (user_id, hide_inventory, hide_collection, hide_profile, hide_wishlist, hide_album, hide_leaderboard, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
        hide_inventory = excluded.hide_inventory,
        hide_collection = excluded.hide_collection,
        hide_profile = excluded.hide_profile,
        hide_wishlist = excluded.hide_wishlist,
        hide_album = excluded.hide_album,
        hide_leaderboard = excluded.hide_leaderboard,
        updated_at = excluded.updated_at`
    ).run(userId, flag, flag, flag, flag, flag, flag, now);
    return getUserPrivacySettings(db, userId);
  });

  return tx();
}

export function getHiddenLeaderboardUserIds(db: KageraDatabase): Set<string> {
  const rows = db
    .prepare(`SELECT user_id FROM user_privacy WHERE hide_leaderboard = 1`)
    .all() as Array<{ user_id: string }>;
  return new Set(rows.map((r) => r.user_id));
}

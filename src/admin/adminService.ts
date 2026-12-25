import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { CHARACTERS, type CharacterDef } from "../web/data/characters";
import { AURAS, FRAMES, type AuraId, type FrameId } from "../web/data/cosmetics";
import { OG_CODE_THRESHOLD, generateUniqueCardCode } from "../web/engine/codes";
import { ALL_ITEM_SLUGS, ITEM_CATALOG_MAP, type ItemSlug } from "../web/engine/economy";
import type { StarTier } from "../web/engine/gacha";
import type { KageraDatabase } from "../server/db";
import {
  EconomyError,
  addItemQty,
  ensureUserExists,
  getFullState,
  getItemQty,
} from "../server/economyService";

// ---------------------------------------------------------------------------
// Separated Founder Admin Engine (100% isolated from public Discord bot)
// ---------------------------------------------------------------------------

export const MIN_ADMIN_SECRET_LENGTH = 12;

export function validateAdminSecret(secret: string | undefined | null): string {
  const trimmed = (secret ?? "").trim();
  if (trimmed.length < MIN_ADMIN_SECRET_LENGTH) {
    throw new Error(
      `KAGERA_ADMIN_SECRET must be set in .env and be at least ${MIN_ADMIN_SECRET_LENGTH} characters long.`
    );
  }
  return trimmed;
}

export function verifyAdminSecretTimingSafe(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    // Compare equal-length dummy buffer to avoid timing leak
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function resolveAdminItemSlug(raw: string): ItemSlug {
  const q = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, ItemSlug> = {
    gold: "gold",
    g: "gold",
    tickets: "tickets",
    ticket: "tickets",
    t: "tickets",
    gems: "gems",
    gem: "gems",
    ink: "ink_essence",
    ink_essence: "ink_essence",
    essence: "ink_essence",
    glass_star: "glass_star_entity",
    glass_stars: "glass_star_entity",
    glass_star_entity: "glass_star_entity",
    gse: "glass_star_entity",
    mystic_dye: "mystic_dye",
    dye: "mystic_dye",
    dyes: "mystic_dye",
    drop_pass: "drop_pass",
    pass: "drop_pass",
    wishlist_charm: "wishlist_charm",
    charm: "wishlist_charm",
    swap_orb: "swap_orb",
    orb: "swap_orb",
    aura_scroll: "aura_scroll",
    scroll: "aura_scroll",
    dust_1: "dust_1",
    dust_2: "dust_2",
    dust_3: "dust_3",
    dust_4: "dust_4",
    dust_5: "dust_5",
  };
  const found = aliases[q] ?? (ALL_ITEM_SLUGS.includes(q as ItemSlug) ? (q as ItemSlug) : null);
  if (!found) {
    throw new EconomyError(
      400,
      `Unknown item "${raw}". Valid items: ${ALL_ITEM_SLUGS.join(", ")}`
    );
  }
  return found;
}

function validateTargetUserId(raw: string): string {
  const cleaned = raw.trim().replace(/^<@!?(\d{15,22})>$/, "$1");
  if (!cleaned || cleaned.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    throw new EconomyError(400, "Provide a valid target Discord User ID (e.g. 123456789012345678).");
  }
  return cleaned;
}

function recordAuditInternal(
  db: KageraDatabase,
  actor: string,
  action: string,
  targetUserId: string,
  details: Record<string, unknown>,
  reason: string | null,
  now: number
): string {
  const id = `adm_${crypto.randomBytes(5).toString("hex")}`;
  db.prepare(
    `INSERT INTO admin_audit_log (id, actor, action, target_user_id, details_json, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, actor, action, targetUserId, JSON.stringify(details), reason?.trim() || null, now);
  return id;
}

export interface AdminUserSummary {
  userId: string;
  createdAt: number;
  cardCount: number;
  gold: number;
  tickets: number;
  gems: number;
  inkEssence: number;
  glassStarEntities: number;
  mysticDyes: number;
  clanTag: string | null;
}

export function adminListUsers(
  db: KageraDatabase,
  query: string = "",
  limit: number = 30
): AdminUserSummary[] {
  const cleaned = query.trim().toLowerCase();
  const rows = cleaned
    ? (db
        .prepare(
          `SELECT u.user_id, u.created_at,
                  (SELECT COUNT(*) FROM cards c WHERE c.owner_id = u.user_id) AS card_count,
                  (SELECT cl.tag FROM clan_members cm JOIN clans cl ON cl.id = cm.clan_id WHERE cm.user_id = u.user_id LIMIT 1) AS clan_tag
           FROM users u
           WHERE LOWER(u.user_id) LIKE ?
           ORDER BY card_count DESC, u.created_at DESC
           LIMIT ?`
        )
        .all(`%${cleaned}%`, Math.max(1, Math.min(100, limit))) as {
        user_id: string;
        created_at: number;
        card_count: number;
        clan_tag: string | null;
      }[])
    : (db
        .prepare(
          `SELECT u.user_id, u.created_at,
                  (SELECT COUNT(*) FROM cards c WHERE c.owner_id = u.user_id) AS card_count,
                  (SELECT cl.tag FROM clan_members cm JOIN clans cl ON cl.id = cm.clan_id WHERE cm.user_id = u.user_id LIMIT 1) AS clan_tag
           FROM users u
           ORDER BY card_count DESC, u.created_at DESC
           LIMIT ?`
        )
        .all(Math.max(1, Math.min(100, limit))) as {
        user_id: string;
        created_at: number;
        card_count: number;
        clan_tag: string | null;
      }[]);

  return rows.map((r) => ({
    userId: r.user_id,
    createdAt: r.created_at,
    cardCount: r.card_count,
    gold: getItemQty(db, r.user_id, "gold"),
    tickets: getItemQty(db, r.user_id, "tickets"),
    gems: getItemQty(db, r.user_id, "gems"),
    inkEssence: getItemQty(db, r.user_id, "ink_essence"),
    glassStarEntities: getItemQty(db, r.user_id, "glass_star_entity"),
    mysticDyes: getItemQty(db, r.user_id, "mystic_dye"),
    clanTag: r.clan_tag,
  }));
}

export interface AdminAuditEntry {
  id: string;
  actor: string;
  action: string;
  targetUserId: string;
  details: Record<string, unknown>;
  reason: string | null;
  createdAt: number;
}

export function adminRecordSecurityAudit(
  db: KageraDatabase,
  options: {
    actor: string;
    action: string;
    targetUserId?: string;
    details?: Record<string, unknown>;
    reason?: string | null;
    now?: number;
  }
): string {
  return recordAuditInternal(
    db,
    options.actor.slice(0, 64),
    options.action.slice(0, 48),
    (options.targetUserId ?? "system").slice(0, 64),
    options.details ?? {},
    options.reason ? options.reason.slice(0, 240) : null,
    options.now ?? Date.now()
  );
}

export function adminGetAuditLog(db: KageraDatabase, limit: number = 40): AdminAuditEntry[] {
  const rows = db
    .prepare(
      `SELECT id, actor, action, target_user_id, details_json, reason, created_at
       FROM admin_audit_log
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(Math.max(1, Math.min(200, limit))) as {
    id: string;
    actor: string;
    action: string;
    target_user_id: string;
    details_json: string;
    reason: string | null;
    created_at: number;
  }[];

  return rows.map((r) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(r.details_json);
    } catch {
      details = {};
    }
    return {
      id: r.id,
      actor: r.actor,
      action: r.action,
      targetUserId: r.target_user_id,
      details,
      reason: r.reason,
      createdAt: r.created_at,
    };
  });
}

export function adminAdjustItemTx(
  db: KageraDatabase,
  options: {
    targetUserId: string;
    itemSlug: string;
    mode: "add" | "set" | "remove";
    amount: number;
    actor?: string;
    reason?: string | null;
    now?: number;
  }
): {
  auditId: string;
  targetUserId: string;
  slug: ItemSlug;
  itemName: string;
  before: number;
  after: number;
} {
  const now = options.now ?? Date.now();
  const targetUserId = validateTargetUserId(options.targetUserId);
  const slug = resolveAdminItemSlug(options.itemSlug);
  const safeAmount = Math.floor(options.amount);

  if (!Number.isFinite(safeAmount) || safeAmount < 0 || safeAmount > 100_000_000) {
    throw new EconomyError(400, "Amount must be a whole number between 0 and 100,000,000.");
  }
  if ((options.mode === "add" || options.mode === "remove") && safeAmount === 0) {
    throw new EconomyError(400, "Amount must be greater than 0.");
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, targetUserId, now);
    const before = getItemQty(db, targetUserId, slug);
    let after = before;

    if (options.mode === "add") {
      addItemQty(db, targetUserId, slug, safeAmount);
      after = before + safeAmount;
    } else if (options.mode === "remove") {
      after = Math.max(0, before - safeAmount);
      db.prepare(
        `INSERT INTO user_inventory (user_id, item_slug, quantity)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id, item_slug) DO UPDATE SET quantity = excluded.quantity`
      ).run(targetUserId, slug, after);
    } else {
      after = safeAmount;
      db.prepare(
        `INSERT INTO user_inventory (user_id, item_slug, quantity)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id, item_slug) DO UPDATE SET quantity = excluded.quantity`
      ).run(targetUserId, slug, after);
    }

    const auditId = recordAuditInternal(
      db,
      options.actor ?? "founder",
      `item_${options.mode}`,
      targetUserId,
      { slug, mode: options.mode, amount: safeAmount, before, after },
      options.reason ?? null,
      now
    );

    return {
      auditId,
      targetUserId,
      slug,
      itemName: ITEM_CATALOG_MAP[slug].name,
      before,
      after,
    };
  });

  return tx();
}

export function adminMintCardTx(
  db: KageraDatabase,
  options: {
    targetUserId: string;
    characterQuery: string;
    stars?: number;
    actor?: string;
    reason?: string | null;
    now?: number;
  }
): {
  auditId: string;
  targetUserId: string;
  code: string;
  character: CharacterDef;
  stars: StarTier;
  printNumber: number;
} {
  const now = options.now ?? Date.now();
  const targetUserId = validateTargetUserId(options.targetUserId);
  const q = options.characterQuery.trim().toLowerCase();
  if (!q) throw new EconomyError(400, "Provide a character ID or name to mint.");

  const character =
    CHARACTERS.find((c) => c.id.toLowerCase() === q) ??
    CHARACTERS.find((c) => c.name.toLowerCase() === q) ??
    CHARACTERS.find((c) => c.name.toLowerCase().includes(q));
  if (!character) {
    throw new EconomyError(404, `No character matched "${options.characterQuery}".`);
  }

  const stars = Math.max(1, Math.min(5, Math.floor(options.stars ?? 5))) as StarTier;

  const tx = db.transaction(() => {
    ensureUserExists(db, targetUserId, now);

    db.prepare(
      `INSERT INTO character_print_counters (character_id, next_print) VALUES (?, 1)
       ON CONFLICT(character_id) DO UPDATE SET next_print = next_print + 1`
    ).run(character.id);
    const pRow = db
      .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
      .get(character.id) as { next_print: number };
    const printNumber = pRow.next_print;

    const used = new Set<string>(
      (db.prepare(`SELECT code FROM cards`).all() as { code: string }[]).map((r) => r.code)
    );
    const metaRow = db
      .prepare(`SELECT value FROM global_meta WHERE key = 'total_drops_issued'`)
      .get() as { value: number } | undefined;
    const dropCounter = metaRow ? metaRow.value : 0;
    const code = generateUniqueCardCode(used, dropCounter, Math.random, OG_CODE_THRESHOLD);

    db.prepare(
      `INSERT INTO global_meta (key, value) VALUES ('total_drops_issued', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(dropCounter + 1);

    db.prepare(
      `INSERT INTO cards (
         code, owner_id, character_id, print_number, stars, is_natural_mint,
         frame_instance_id, morph_preset_id, aura_instance_id, art_finish,
         dropped_at, dropped_by, grabbed_by, grabbed_at, tag, is_locked
       ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, 'painterly_matte', ?, 'founder_mint', ?, ?, NULL, 0)`
    ).run(
      code,
      targetUserId,
      character.id,
      printNumber,
      stars,
      stars === 5 ? 1 : 0,
      now,
      targetUserId,
      now
    );

    const auditId = recordAuditInternal(
      db,
      options.actor ?? "founder",
      "mint_card",
      targetUserId,
      { code, characterId: character.id, characterName: character.name, stars, printNumber },
      options.reason ?? null,
      now
    );

    return { auditId, targetUserId, code, character, stars, printNumber };
  });

  return tx();
}

export function adminGrantCosmeticTx(
  db: KageraDatabase,
  options: {
    targetUserId: string;
    type: "frame" | "aura";
    presetQuery: string;
    actor?: string;
    reason?: string | null;
    now?: number;
  }
): {
  auditId: string;
  instanceId: string;
  targetUserId: string;
  type: "frame" | "aura";
  presetId: FrameId | AuraId;
  presetName: string;
} {
  const now = options.now ?? Date.now();
  const targetUserId = validateTargetUserId(options.targetUserId);
  const q = options.presetQuery.trim().toLowerCase();
  if (!q) throw new EconomyError(400, "Provide a frame or aura/glow ID or name.");

  let presetId: FrameId | AuraId;
  let presetName: string;
  let maxSupply: number | undefined;

  if (options.type === "frame") {
    const frame =
      FRAMES.find((f) => f.id.toLowerCase() === q) ??
      FRAMES.find((f) => f.name.toLowerCase().includes(q));
    if (!frame || frame.id === "common_silver") {
      throw new EconomyError(404, `No collectible frame matched "${options.presetQuery}".`);
    }
    presetId = frame.id;
    presetName = frame.name;
    maxSupply = frame.maxGlobalSupply;
  } else {
    const aura =
      AURAS.find((a) => a.id.toLowerCase() === q) ??
      AURAS.find((a) => a.name.toLowerCase().includes(q));
    if (!aura || aura.id === "none") {
      throw new EconomyError(404, `No aura or glow matched "${options.presetQuery}".`);
    }
    presetId = aura.id;
    presetName = aura.name;
  }

  const tx = db.transaction(() => {
    ensureUserExists(db, targetUserId, now);
    if (options.type === "frame" && maxSupply) {
      const existing = db
        .prepare(`SELECT COUNT(*) AS cnt FROM cosmetic_instances WHERE type = 'frame' AND preset_id = ?`)
        .get(presetId) as { cnt: number };
      if (existing.cnt >= maxSupply) {
        throw new EconomyError(
          409,
          `Sovereign 1/1 frame "${presetName}" is already at global supply cap (${existing.cnt}/${maxSupply}).`
        );
      }
    }

    const instanceId = `${options.type === "frame" ? "frm" : "aur"}_adm_${crypto.randomBytes(4).toString("hex")}`;
    db.prepare(
      `INSERT INTO cosmetic_instances (id, owner_id, type, preset_id, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(instanceId, targetUserId, options.type, presetId, now);

    const auditId = recordAuditInternal(
      db,
      options.actor ?? "founder",
      `grant_${options.type}`,
      targetUserId,
      { instanceId, type: options.type, presetId, presetName },
      options.reason ?? null,
      now
    );

    return { auditId, instanceId, targetUserId, type: options.type, presetId, presetName };
  });

  return tx();
}

export function adminRemoveCosmeticTx(
  db: KageraDatabase,
  options: {
    targetUserId: string;
    type: "frame" | "aura";
    instanceOrPreset: string;
    actor?: string;
    reason?: string | null;
    now?: number;
  }
): {
  auditId: string;
  instanceId: string;
  targetUserId: string;
  type: "frame" | "aura";
  presetId: string;
} {
  const now = options.now ?? Date.now();
  const targetUserId = validateTargetUserId(options.targetUserId);
  const query = options.instanceOrPreset.trim();
  if (!query) throw new EconomyError(400, "Provide a cosmetic instance ID or preset ID to remove.");

  const tx = db.transaction(() => {
    const row = db
      .prepare(
        `SELECT id, preset_id
         FROM cosmetic_instances
         WHERE owner_id = ? AND type = ? AND (LOWER(id) = LOWER(?) OR LOWER(preset_id) = LOWER(?))
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(targetUserId, options.type, query, query) as { id: string; preset_id: string } | undefined;

    if (!row) {
      throw new EconomyError(
        404,
        `No ${options.type} matching "${query}" found in user ${targetUserId}'s inventory.`
      );
    }

    // Unequip cleanly if attached to a card before deleting
    if (options.type === "frame") {
      db.prepare(`UPDATE cards SET frame_instance_id = NULL WHERE frame_instance_id = ?`).run(row.id);
    } else {
      db.prepare(`UPDATE cards SET aura_instance_id = NULL WHERE aura_instance_id = ?`).run(row.id);
    }
    db.prepare(`DELETE FROM cosmetic_instances WHERE id = ?`).run(row.id);

    const auditId = recordAuditInternal(
      db,
      options.actor ?? "founder",
      `remove_${options.type}`,
      targetUserId,
      { instanceId: row.id, type: options.type, presetId: row.preset_id },
      options.reason ?? null,
      now
    );

    return {
      auditId,
      instanceId: row.id,
      targetUserId,
      type: options.type,
      presetId: row.preset_id,
    };
  });

  return tx();
}

export function adminResetCooldownsTx(
  db: KageraDatabase,
  options: {
    targetUserId: string;
    actor?: string;
    reason?: string | null;
    now?: number;
  }
): { auditId: string; targetUserId: string } {
  const now = options.now ?? Date.now();
  const targetUserId = validateTargetUserId(options.targetUserId);

  const tx = db.transaction(() => {
    ensureUserExists(db, targetUserId, now);
    db.prepare(
      `UPDATE users
       SET last_drop_at = NULL,
           last_grab_at = NULL,
           last_work_at = NULL,
           last_daily_at = NULL,
           last_vote_at = NULL,
           last_minigame_at = NULL
       WHERE user_id = ?`
    ).run(targetUserId);

    db.prepare(
      `INSERT INTO user_visit_energy (user_id, energy, last_regen_at)
       VALUES (?, 3, ?)
       ON CONFLICT(user_id) DO UPDATE SET energy = 3, last_regen_at = excluded.last_regen_at`
    ).run(targetUserId, now);

    const auditId = recordAuditInternal(
      db,
      options.actor ?? "founder",
      "reset_cooldowns",
      targetUserId,
      { reset: ["drop", "grab", "work", "daily", "vote", "minigame", "visit_energy"] },
      options.reason ?? null,
      now
    );

    return { auditId, targetUserId };
  });

  return tx();
}

export function adminInspectUser(db: KageraDatabase, rawUserId: string, now: number = Date.now()) {
  const targetUserId = validateTargetUserId(rawUserId);
  return getFullState(db, targetUserId, now);
}

// ---------------------------------------------------------------------------
// Real Member Telemetry, Discord Locale Geo-Mapping & Live Host Metrics
// ---------------------------------------------------------------------------

const DISCORD_LOCALE_GEO: Record<string, { label: string; lat: number; lng: number }> = {
  fil: { label: "Philippines (fil)", lat: 14.5995, lng: 120.9842 },
  tl: { label: "Philippines (tl)", lat: 14.5995, lng: 120.9842 },
  "en-US": { label: "United States (en-US)", lat: 39.8283, lng: -98.5795 },
  "en-GB": { label: "United Kingdom (en-GB)", lat: 54.0, lng: -2.0 },
  ja: { label: "Japan (ja)", lat: 35.6762, lng: 139.6503 },
  ko: { label: "South Korea (ko)", lat: 37.5665, lng: 126.978 },
  id: { label: "Indonesia (id)", lat: -6.2088, lng: 106.8456 },
  vi: { label: "Vietnam (vi)", lat: 21.0278, lng: 105.8342 },
  th: { label: "Thailand (th)", lat: 13.7563, lng: 100.5018 },
  "zh-CN": { label: "China (zh-CN)", lat: 31.2304, lng: 121.4737 },
  "zh-TW": { label: "Taiwan (zh-TW)", lat: 25.033, lng: 121.5654 },
  de: { label: "Germany (de)", lat: 51.1657, lng: 10.4515 },
  fr: { label: "France (fr)", lat: 46.2276, lng: 2.2137 },
  "es-ES": { label: "Spain (es-ES)", lat: 40.4168, lng: -3.7038 },
  "es-419": { label: "Latin America (es-419)", lat: 19.4326, lng: -99.1332 },
  "pt-BR": { label: "Brazil (pt-BR)", lat: -14.235, lng: -51.9253 },
  ru: { label: "Russia (ru)", lat: 55.7558, lng: 37.6173 },
  pl: { label: "Poland (pl)", lat: 52.2297, lng: 21.0122 },
  tr: { label: "Turkey (tr)", lat: 39.9334, lng: 32.8597 },
  nl: { label: "Netherlands (nl)", lat: 52.3676, lng: 4.9041 },
  it: { label: "Italy (it)", lat: 41.9028, lng: 12.4964 },
  "sv-SE": { label: "Sweden (sv-SE)", lat: 59.3293, lng: 18.0686 },
  uk: { label: "Ukraine (uk)", lat: 50.4501, lng: 30.5234 },
  hi: { label: "India (hi)", lat: 28.6139, lng: 77.209 },
  ro: { label: "Romania (ro)", lat: 44.4268, lng: 26.1025 },
  da: { label: "Denmark (da)", lat: 55.6761, lng: 12.5683 },
  fi: { label: "Finland (fi)", lat: 60.1699, lng: 24.9384 },
  no: { label: "Norway (no)", lat: 59.9139, lng: 10.7522 },
  cs: { label: "Czechia (cs)", lat: 50.0755, lng: 14.4378 },
  hu: { label: "Hungary (hu)", lat: 47.4979, lng: 19.0402 },
  el: { label: "Greece (el)", lat: 37.9838, lng: 23.7275 },
  bg: { label: "Bulgaria (bg)", lat: 42.6977, lng: 23.3219 },
  hr: { label: "Croatia (hr)", lat: 45.815, lng: 15.9819 },
  lt: { label: "Lithuania (lt)", lat: 54.6872, lng: 25.2797 },
};

export function resolveDiscordLocaleGeo(locale: string | null | undefined): {
  locale: string | null;
  regionLabel: string;
  lat: number | null;
  lng: number | null;
} {
  const cleaned = (locale ?? "").trim();
  if (!cleaned) {
    return {
      locale: null,
      regionLabel: "Discord Privacy (Locale Pending)",
      lat: null,
      lng: null,
    };
  }
  const exact = DISCORD_LOCALE_GEO[cleaned] ?? DISCORD_LOCALE_GEO[cleaned.split("-")[0] ?? ""];
  if (exact) {
    return { locale: cleaned, regionLabel: exact.label, lat: exact.lat, lng: exact.lng };
  }
  return {
    locale: cleaned,
    regionLabel: `Locale ${cleaned}`,
    lat: null,
    lng: null,
  };
}

export function upsertMemberTelemetry(
  db: KageraDatabase,
  input: {
    userId: string;
    guildId?: string | null;
    username: string;
    displayName: string;
    avatarUrl?: string | null;
    locale?: string | null;
    inviteCode?: string | null;
    inviterId?: string | null;
    joinedAt?: number | null;
    now?: number;
  }
): void {
  const now = input.now ?? Date.now();
  const uid = input.userId.trim();
  if (!uid) return;

  const geo = resolveDiscordLocaleGeo(input.locale);
  const existing = db
    .prepare(
      `SELECT locale, region_label, lat, lng, joined_at, invite_code, inviter_id
       FROM member_telemetry WHERE user_id = ?`
    )
    .get(uid) as
    | {
        locale: string | null;
        region_label: string | null;
        lat: number | null;
        lng: number | null;
        joined_at: number;
        invite_code: string | null;
        inviter_id: string | null;
      }
    | undefined;

  const nextLocale = geo.locale ?? existing?.locale ?? null;
  const nextRegion = geo.locale ? geo.regionLabel : existing?.region_label ?? geo.regionLabel;
  const nextLat = geo.lat ?? existing?.lat ?? null;
  const nextLng = geo.lng ?? existing?.lng ?? null;
  const nextJoined = input.joinedAt ?? existing?.joined_at ?? now;
  const nextInviteCode = input.inviteCode ?? existing?.invite_code ?? null;
  const nextInviterId = input.inviterId ?? existing?.inviter_id ?? null;

  db.prepare(
    `INSERT INTO member_telemetry
       (user_id, guild_id, username, display_name, avatar_url, locale, region_label, lat, lng, invite_code, inviter_id, is_in_guild, joined_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       guild_id = COALESCE(excluded.guild_id, member_telemetry.guild_id),
       username = excluded.username,
       display_name = excluded.display_name,
       avatar_url = COALESCE(excluded.avatar_url, member_telemetry.avatar_url),
       locale = COALESCE(excluded.locale, member_telemetry.locale),
       region_label = CASE
         WHEN excluded.locale IS NOT NULL THEN excluded.region_label
         ELSE COALESCE(member_telemetry.region_label, excluded.region_label)
       END,
       lat = COALESCE(excluded.lat, member_telemetry.lat),
       lng = COALESCE(excluded.lng, member_telemetry.lng),
       invite_code = COALESCE(excluded.invite_code, member_telemetry.invite_code),
       inviter_id = COALESCE(excluded.inviter_id, member_telemetry.inviter_id),
       is_in_guild = 1,
       joined_at = MIN(member_telemetry.joined_at, excluded.joined_at),
       last_seen_at = MAX(member_telemetry.last_seen_at, excluded.last_seen_at)`
  ).run(
    uid,
    input.guildId ?? null,
    input.username.trim() || uid,
    input.displayName.trim() || input.username.trim() || uid,
    input.avatarUrl ?? null,
    nextLocale,
    nextRegion,
    nextLat,
    nextLng,
    nextInviteCode,
    nextInviterId,
    nextJoined,
    now
  );

  if (input.guildId) {
    db.prepare(
      `INSERT INTO guild_memberships (guild_id, user_id, joined_at, is_in_guild)
       VALUES (?, ?, ?, 1)
       ON CONFLICT(guild_id, user_id) DO UPDATE SET
         is_in_guild = 1,
         joined_at = MIN(guild_memberships.joined_at, excluded.joined_at)`
    ).run(input.guildId, uid, nextJoined);
  }
}

export function markMemberLeftGuild(db: KageraDatabase, userId: string, guildId?: string): void {
  const uid = userId.trim();
  if (!uid) return;
  if (guildId) {
    db.prepare(`UPDATE guild_memberships SET is_in_guild = 0 WHERE guild_id = ? AND user_id = ?`).run(
      guildId,
      uid
    );
    const stillActive = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM guild_memberships WHERE user_id = ? AND is_in_guild = 1`)
        .get(uid) as { c?: number } | undefined
    )?.c ?? 0;
    if (stillActive === 0) {
      db.prepare(`UPDATE member_telemetry SET is_in_guild = 0 WHERE user_id = ?`).run(uid);
    }
  } else {
    db.prepare(`UPDATE guild_memberships SET is_in_guild = 0 WHERE user_id = ?`).run(uid);
    db.prepare(`UPDATE member_telemetry SET is_in_guild = 0 WHERE user_id = ?`).run(uid);
  }
}

export function syncGuildMemberPresence(
  db: KageraDatabase,
  guildId: string,
  activeUserIds: readonly string[]
): void {
  const activeSet = new Set(activeUserIds);
  const existing = db
    .prepare(`SELECT user_id FROM guild_memberships WHERE guild_id = ? AND is_in_guild = 1`)
    .all(guildId) as Array<{ user_id: string }>;
  const markGuildLeft = db.prepare(
    `UPDATE guild_memberships SET is_in_guild = 0 WHERE guild_id = ? AND user_id = ?`
  );
  const countOtherGuilds = db.prepare(
    `SELECT COUNT(*) AS c FROM guild_memberships WHERE user_id = ? AND is_in_guild = 1`
  );
  const markGlobalLeft = db.prepare(`UPDATE member_telemetry SET is_in_guild = 0 WHERE user_id = ?`);

  const tx = db.transaction(() => {
    for (const row of existing) {
      if (!activeSet.has(row.user_id)) {
        markGuildLeft.run(guildId, row.user_id);
        const leftAny = ((countOtherGuilds.get(row.user_id) as { c?: number } | undefined)?.c ?? 0) === 0;
        if (leftAny) markGlobalLeft.run(row.user_id);
      }
    }
  });
  tx();
}

export interface ConnectedGuildInfo {
  id: string;
  name: string;
  memberCount: number;
  humanCount: number;
  iconUrl: string | null;
}

export interface BotRuntimeStatsSnapshot {
  startedAt: number;
  cpuPct: number;
  rssMb: number;
  memLimitMb: number;
  pingMs: number;
  guildCount: number;
  memberCount: number;
  guilds?: ConnectedGuildInfo[];
  hostNode: string;
  hostCountry?: string | null;
  hostColo?: string | null;
  cpuHistory?: number[];
  pingHistory?: number[];
  updatedAt: number;
}

export function adminRecordBotRuntimeStats(
  db: KageraDatabase,
  stats: BotRuntimeStatsSnapshot
): void {
  db.prepare(
    `INSERT INTO global_meta (key, value) VALUES ('bot_runtime_stats', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(JSON.stringify(stats));
}

export interface GlobeMemberRecord {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  locale: string | null;
  regionLabel: string;
  lat: number | null;
  lng: number | null;
  geoVerified: boolean;
  inviteCode: string | null;
  inviterId: string | null;
  joinedAt: number;
  lastSeenAt: number;
  cardCount: number;
  gold: number;
  tickets: number;
  gems: number;
  inkEssence: number;
  glassStarEntities: number;
  clanTag: string | null;
}

// Strict Discord Snowflake SQL predicate (excludes local studio / test non-Discord rows like default_player)
const REAL_DISCORD_ID_GLOB = "[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]*";
export const PRIMARY_KAGERA_GUILD_ID = process.env.DISCORD_GUILD_ID?.trim() || "1579637612216590439";

function normalizeScopedGuildId(guildId: string | undefined): string | null {
  if (!guildId) return null;
  const trimmed = guildId.trim();
  if (!trimmed || trimmed === "all") return null;
  if (!/^\d{15,22}$/.test(trimmed)) {
    throw new EconomyError(400, "Invalid guildId filter.");
  }
  return trimmed;
}

export function adminGetGlobeMembers(
  db: KageraDatabase,
  query: string = "",
  limit: number = 300,
  guildId?: string
): GlobeMemberRecord[] {
  const safeLimit = Math.max(1, Math.min(500, limit));
  const cleaned = query.trim().slice(0, 100).toLowerCase();
  const scopedGuildId = normalizeScopedGuildId(guildId);

  const rows = scopedGuildId
    ? (db
        .prepare(
          `SELECT
             mt.user_id AS user_id,
             mt.username AS username,
             mt.display_name AS display_name,
             mt.avatar_url,
             mt.locale,
             COALESCE(mt.region_label, 'Discord Privacy (Locale Pending)') AS region_label,
             mt.lat,
             mt.lng,
             mt.invite_code,
             mt.inviter_id,
             gm.joined_at AS joined_at,
             mt.last_seen_at AS last_seen_at,
             (SELECT COUNT(*) FROM cards c WHERE c.owner_id = mt.user_id) AS card_count,
             (SELECT cl.tag FROM clan_members cm JOIN clans cl ON cl.id = cm.clan_id WHERE cm.user_id = mt.user_id LIMIT 1) AS clan_tag
           FROM guild_memberships gm
           JOIN member_telemetry mt ON mt.user_id = gm.user_id
           WHERE gm.guild_id = ? AND gm.is_in_guild = 1 AND mt.user_id GLOB '${REAL_DISCORD_ID_GLOB}'
           ORDER BY gm.joined_at DESC
           LIMIT ?`
        )
        .all(scopedGuildId, safeLimit * 2) as Array<{
        user_id: string;
        username: string;
        display_name: string;
        avatar_url: string | null;
        locale: string | null;
        region_label: string;
        lat: number | null;
        lng: number | null;
        invite_code: string | null;
        inviter_id: string | null;
        joined_at: number;
        last_seen_at: number;
        card_count: number;
        clan_tag: string | null;
      }>)
    : (db
        .prepare(
          `SELECT
             mt.user_id AS user_id,
             mt.username AS username,
             mt.display_name AS display_name,
             mt.avatar_url,
             mt.locale,
             COALESCE(mt.region_label, 'Discord Privacy (Locale Pending)') AS region_label,
             mt.lat,
             mt.lng,
             mt.invite_code,
             mt.inviter_id,
             mt.joined_at AS joined_at,
             mt.last_seen_at AS last_seen_at,
             (SELECT COUNT(*) FROM cards c WHERE c.owner_id = mt.user_id) AS card_count,
             (SELECT cl.tag FROM clan_members cm JOIN clans cl ON cl.id = cm.clan_id WHERE cm.user_id = mt.user_id LIMIT 1) AS clan_tag
           FROM member_telemetry mt
           WHERE mt.is_in_guild = 1 AND mt.user_id GLOB '${REAL_DISCORD_ID_GLOB}'
           UNION
           SELECT
             u.user_id,
             'Collector #' || substr(u.user_id, -4) AS username,
             'Collector #' || substr(u.user_id, -4) AS display_name,
             NULL AS avatar_url,
             NULL AS locale,
             'Discord Privacy (Locale Pending)' AS region_label,
             NULL AS lat,
             NULL AS lng,
             NULL AS invite_code,
             NULL AS inviter_id,
             u.created_at AS joined_at,
             u.created_at AS last_seen_at,
             (SELECT COUNT(*) FROM cards c WHERE c.owner_id = u.user_id) AS card_count,
             (SELECT cl.tag FROM clan_members cm JOIN clans cl ON cl.id = cm.clan_id WHERE cm.user_id = u.user_id LIMIT 1) AS clan_tag
           FROM users u
           WHERE u.user_id GLOB '${REAL_DISCORD_ID_GLOB}'
             AND NOT EXISTS (SELECT 1 FROM member_telemetry mt2 WHERE mt2.user_id = u.user_id)
           ORDER BY joined_at DESC
           LIMIT ?`
        )
        .all(safeLimit * 2) as Array<{
        user_id: string;
        username: string;
        display_name: string;
        avatar_url: string | null;
        locale: string | null;
        region_label: string;
        lat: number | null;
        lng: number | null;
        invite_code: string | null;
        inviter_id: string | null;
        joined_at: number;
        last_seen_at: number;
        card_count: number;
        clan_tag: string | null;
      }>);

  const filtered = cleaned
    ? rows.filter(
        (r) =>
          r.user_id.toLowerCase().includes(cleaned) ||
          r.username.toLowerCase().includes(cleaned) ||
          r.display_name.toLowerCase().includes(cleaned) ||
          (r.region_label ?? "").toLowerCase().includes(cleaned)
      )
    : rows;

  return filtered.slice(0, safeLimit).map((r) => ({
    userId: r.user_id,
    username: r.username,
    displayName: r.display_name,
    avatarUrl: r.avatar_url,
    locale: r.locale,
    regionLabel: r.region_label || "Discord Privacy (Locale Pending)",
    lat: r.lat,
    lng: r.lng,
    geoVerified: typeof r.lat === "number" && typeof r.lng === "number",
    inviteCode: r.invite_code,
    inviterId: r.inviter_id,
    joinedAt: r.joined_at,
    lastSeenAt: r.last_seen_at,
    cardCount: r.card_count,
    gold: getItemQty(db, r.user_id, "gold"),
    tickets: getItemQty(db, r.user_id, "tickets"),
    gems: getItemQty(db, r.user_id, "gems"),
    inkEssence: getItemQty(db, r.user_id, "ink_essence"),
    glassStarEntities: getItemQty(db, r.user_id, "glass_star_entity"),
    clanTag: r.clan_tag,
  }));
}

const HOST_COUNTRY_GEO: Record<string, { label: string; lat: number; lng: number }> = {
  RO: { label: "Bucharest, RO", lat: 44.4268, lng: 26.1025 },
  DE: { label: "Frankfurt, DE", lat: 50.1109, lng: 8.6821 },
  NL: { label: "Amsterdam, NL", lat: 52.3676, lng: 4.9041 },
  GB: { label: "London, UK", lat: 51.5072, lng: -0.1276 },
  UK: { label: "London, UK", lat: 51.5072, lng: -0.1276 },
  FR: { label: "Paris, FR", lat: 48.8566, lng: 2.3522 },
  PL: { label: "Warsaw, PL", lat: 52.2297, lng: 21.0122 },
  US: { label: "Virginia, US", lat: 39.0438, lng: -77.4874 },
  CA: { label: "Toronto, CA", lat: 43.6532, lng: -79.3832 },
  SG: { label: "Singapore, SG", lat: 1.3521, lng: 103.8198 },
  PH: { label: "Manila, PH", lat: 14.5995, lng: 120.9842 },
  JP: { label: "Tokyo, JP", lat: 35.6762, lng: 139.6503 },
  KR: { label: "Seoul, KR", lat: 37.5665, lng: 126.978 },
  AU: { label: "Sydney, AU", lat: -33.8688, lng: 151.2093 },
  BR: { label: "Sao Paulo, BR", lat: -23.5505, lng: -46.6333 },
  IN: { label: "Mumbai, IN", lat: 19.076, lng: 72.8777 },
  ID: { label: "Jakarta, ID", lat: -6.2088, lng: 106.8456 },
  VN: { label: "Hanoi, VN", lat: 21.0278, lng: 105.8342 },
  TH: { label: "Bangkok, TH", lat: 13.7563, lng: 100.5018 },
  MY: { label: "Kuala Lumpur, MY", lat: 3.139, lng: 101.6869 },
  TW: { label: "Taipei, TW", lat: 25.033, lng: 121.5654 },
  HK: { label: "Hong Kong, HK", lat: 22.3193, lng: 114.1694 },
  ES: { label: "Madrid, ES", lat: 40.4168, lng: -3.7038 },
  IT: { label: "Milan, IT", lat: 45.4642, lng: 9.19 },
  SE: { label: "Stockholm, SE", lat: 59.3293, lng: 18.0686 },
  FI: { label: "Helsinki, FI", lat: 60.1699, lng: 24.9384 },
  NO: { label: "Oslo, NO", lat: 59.9139, lng: 10.7522 },
  CH: { label: "Zurich, CH", lat: 47.3769, lng: 8.5417 },
  CZ: { label: "Prague, CZ", lat: 50.0755, lng: 14.4378 },
  AT: { label: "Vienna, AT", lat: 48.2082, lng: 16.3738 },
  UA: { label: "Kyiv, UA", lat: 50.4501, lng: 30.5234 },
  TR: { label: "Istanbul, TR", lat: 41.0082, lng: 28.9784 },
  MX: { label: "Mexico City, MX", lat: 19.4326, lng: -99.1332 },
  BG: { label: "Sofia, BG", lat: 42.6977, lng: 23.3219 },
  HU: { label: "Budapest, HU", lat: 47.4979, lng: 19.0402 },
};

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  "Asia/Manila": "PH",
  "Europe/Bucharest": "RO",
  "Europe/Berlin": "DE",
  "Europe/Amsterdam": "NL",
  "Europe/London": "GB",
  "Europe/Paris": "FR",
  "Europe/Warsaw": "PL",
  "Asia/Singapore": "SG",
  "Asia/Tokyo": "JP",
  "Asia/Seoul": "KR",
  "America/New_York": "US",
  "America/Chicago": "US",
  "America/Los_Angeles": "US",
  "America/Toronto": "CA",
  "Australia/Sydney": "AU",
};

export interface GlobeServerHub {
  label: string;
  nodeName: string;
  countryCode: string;
  colo: string | null;
  lat: number;
  lng: number;
  pingMs: number | null;
  online: boolean;
}

export type GlobeTelemetryLinkKind = "region_uplink" | "invite" | "trade" | "duel";

export interface GlobeTelemetryLink {
  id: string;
  kind: GlobeTelemetryLinkKind;
  fromLat: number;
  fromLng: number;
  fromLabel: string;
  toLat: number;
  toLng: number;
  toLabel: string;
  memberCount: number;
  eventCount: number;
  totalCards: number;
  lastActivityAt: number;
  memberIds: string[];
}

export interface GlobeTelemetryPayload {
  members: GlobeMemberRecord[];
  serverHub: GlobeServerHub | null;
  links: GlobeTelemetryLink[];
  stats: {
    totalCount: number;
    geoVerifiedCount: number;
    localePendingCount: number;
    uniqueRegionCount: number;
    routeCount: number;
  };
}

function inferCountryCodeFromNodeName(rawNode: string | null | undefined): string | null {
  const upper = (rawNode ?? "").trim().toUpperCase();
  if (!upper) return null;
  // Match datacenter tokens such as FREE-EU-RO-13, EU-DE-02, US-EAST-1, SG-01, PH-MNL
  const tokens = upper.split(/[^A-Z]+/).filter(Boolean);
  for (const tok of tokens) {
    if (tok.length === 2 && HOST_COUNTRY_GEO[tok]) return tok;
  }
  return null;
}

export function resolveHostHubGeo(
  botStats: BotRuntimeStatsSnapshot | null,
  now: number = Date.now()
): GlobeServerHub | null {
  const botFresh = Boolean(botStats && now - botStats.updatedAt < 180_000);
  const rawNode = (botStats?.hostNode || process.env.P_SERVER_LOCATION || os.hostname() || "").trim();
  const explicitCountry = (
    botStats?.hostCountry ||
    process.env.WISPBYTE_NODE_COUNTRY ||
    ""
  )
    .trim()
    .toUpperCase();
  const inferredFromNode = inferCountryCodeFromNodeName(rawNode);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const inferredFromTz = TIMEZONE_TO_COUNTRY[tz] ?? null;

  const countryCode =
    (explicitCountry && HOST_COUNTRY_GEO[explicitCountry] ? explicitCountry : null) ??
    inferredFromNode ??
    inferredFromTz;

  if (!countryCode || !HOST_COUNTRY_GEO[countryCode]) {
    return null;
  }
  const geo = HOST_COUNTRY_GEO[countryCode];
  const colo = botStats?.hostColo?.trim().toUpperCase() || null;
  return {
    label: colo ? `${geo.label} · ${colo}` : geo.label,
    nodeName: rawNode || `NODE-${countryCode}`,
    countryCode,
    colo,
    lat: geo.lat,
    lng: geo.lng,
    pingMs: botFresh && typeof botStats?.pingMs === "number" ? botStats.pingMs : null,
    online: botFresh,
  };
}

export function adminGetGlobeTelemetry(
  db: KageraDatabase,
  query: string = "",
  limit: number = 300,
  guildId?: string,
  now: number = Date.now()
): GlobeTelemetryPayload {
  const members = adminGetGlobeMembers(db, query, limit, guildId);

  let botStats: BotRuntimeStatsSnapshot | null = null;
  try {
    const raw = (
      db.prepare(`SELECT value FROM global_meta WHERE key = 'bot_runtime_stats'`).get() as
        | { value?: string }
        | undefined
    )?.value;
    if (raw) botStats = JSON.parse(raw) as BotRuntimeStatsSnapshot;
  } catch {
    botStats = null;
  }

  const serverHub = resolveHostHubGeo(botStats, now);
  const verifiedMembers = members.filter((m) => m.geoVerified);
  const memberById = new Map<string, GlobeMemberRecord>();
  for (const m of verifiedMembers) memberById.set(m.userId, m);

  // 1. Deduplicated Region Uplinks -> Real Server Core Hub (1 crisp weighted orbital arc per unique verified region)
  const regionGroups = new Map<
    string,
    {
      regionLabel: string;
      lat: number;
      lng: number;
      memberIds: string[];
      totalCards: number;
      lastActivityAt: number;
    }
  >();

  for (const m of verifiedMembers) {
    if (m.lat === null || m.lng === null) continue;
    const key = m.regionLabel;
    const prev = regionGroups.get(key);
    if (prev) {
      prev.memberIds.push(m.userId);
      prev.totalCards += m.cardCount;
      prev.lastActivityAt = Math.max(prev.lastActivityAt, m.lastSeenAt, m.joinedAt);
    } else {
      regionGroups.set(key, {
        regionLabel: m.regionLabel,
        lat: m.lat,
        lng: m.lng,
        memberIds: [m.userId],
        totalCards: m.cardCount,
        lastActivityAt: Math.max(m.lastSeenAt, m.joinedAt),
      });
    }
  }

  const links: GlobeTelemetryLink[] = [];
  if (serverHub) {
    for (const grp of regionGroups.values()) {
      const dLat = Math.abs(grp.lat - serverHub.lat);
      const dLng = Math.abs(grp.lng - serverHub.lng);
      if (dLat < 1.5 && dLng < 1.5) continue;
      links.push({
        id: `uplink:${grp.regionLabel}`,
        kind: "region_uplink",
        fromLat: grp.lat,
        fromLng: grp.lng,
        fromLabel: grp.regionLabel,
        toLat: serverHub.lat,
        toLng: serverHub.lng,
        toLabel: serverHub.label,
        memberCount: grp.memberIds.length,
        eventCount: grp.memberIds.length,
        totalCards: grp.totalCards,
        lastActivityAt: grp.lastActivityAt,
        memberIds: grp.memberIds,
      });
    }
  }

  // Helper to aggregate real cross-region player-to-player SQL links (invites, trades, duels)
  const peerLinkMap = new Map<string, GlobeTelemetryLink>();
  const addPeerLink = (
    kind: "invite" | "trade" | "duel",
    a: GlobeMemberRecord | undefined,
    b: GlobeMemberRecord | undefined,
    ts: number
  ) => {
    if (!a || !b || a.lat === null || a.lng === null || b.lat === null || b.lng === null) return;
    if (a.userId === b.userId) return;
    const dLat = Math.abs(a.lat - b.lat);
    const dLng = Math.abs(a.lng - b.lng);
    if (dLat < 1.5 && dLng < 1.5) return;
    const ordered = a.regionLabel <= b.regionLabel ? [a, b] : [b, a];
    const key = `${kind}:${ordered[0].regionLabel}->${ordered[1].regionLabel}`;
    const existing = peerLinkMap.get(key);
    if (existing) {
      existing.eventCount += 1;
      existing.lastActivityAt = Math.max(existing.lastActivityAt, ts);
      if (!existing.memberIds.includes(a.userId)) existing.memberIds.push(a.userId);
      if (!existing.memberIds.includes(b.userId)) existing.memberIds.push(b.userId);
      existing.memberCount = existing.memberIds.length;
    } else {
      peerLinkMap.set(key, {
        id: key,
        kind,
        fromLat: ordered[0].lat!,
        fromLng: ordered[0].lng!,
        fromLabel: ordered[0].regionLabel,
        toLat: ordered[1].lat!,
        toLng: ordered[1].lng!,
        toLabel: ordered[1].regionLabel,
        memberCount: 2,
        eventCount: 1,
        totalCards: ordered[0].cardCount + ordered[1].cardCount,
        lastActivityAt: ts,
        memberIds: [a.userId, b.userId],
      });
    }
  };

  // 2. Real SQL Invite Routes (member_telemetry.inviter_id)
  for (const m of verifiedMembers) {
    if (m.inviterId) {
      addPeerLink("invite", memberById.get(m.inviterId), m, m.joinedAt);
    }
  }

  // 3. Real SQL Completed Trades
  try {
    const tradeRows = db
      .prepare(
        `SELECT initiator_id, partner_id, updated_at
         FROM trades
         WHERE status = 'completed'
         ORDER BY updated_at DESC
         LIMIT 200`
      )
      .all() as Array<{ initiator_id: string; partner_id: string; updated_at: number }>;
    for (const tr of tradeRows) {
      addPeerLink("trade", memberById.get(tr.initiator_id), memberById.get(tr.partner_id), tr.updated_at);
    }
  } catch {
    // Non-fatal if table empty/migrating
  }

  // 4. Real SQL Completed Duels
  try {
    const duelRows = db
      .prepare(
        `SELECT challenger_id, opponent_id, created_at
         FROM duel_challenges
         WHERE status = 'completed'
         ORDER BY created_at DESC
         LIMIT 200`
      )
      .all() as Array<{ challenger_id: string; opponent_id: string; created_at: number }>;
    for (const dl of duelRows) {
      addPeerLink("duel", memberById.get(dl.challenger_id), memberById.get(dl.opponent_id), dl.created_at);
    }
  } catch {
    // Non-fatal if table empty/migrating
  }

  for (const pl of peerLinkMap.values()) {
    links.push(pl);
  }

  links.sort((a, b) => b.memberCount - a.memberCount || b.eventCount - a.eventCount || b.lastActivityAt - a.lastActivityAt);

  return {
    members,
    serverHub,
    links,
    stats: {
      totalCount: members.length,
      geoVerifiedCount: verifiedMembers.length,
      localePendingCount: members.length - verifiedMembers.length,
      uniqueRegionCount: regionGroups.size,
      routeCount: links.length,
    },
  };
}

let lastAdminCpuUsage = process.cpuUsage();
let lastAdminCpuStamp = Date.now();

export function sampleCurrentProcessCpuPct(): number {
  const now = Date.now();
  const elapsedMs = Math.max(100, now - lastAdminCpuStamp);
  const delta = process.cpuUsage(lastAdminCpuUsage);
  lastAdminCpuUsage = process.cpuUsage();
  lastAdminCpuStamp = now;
  const totalCpuMs = (delta.user + delta.system) / 1000;
  return Math.max(0, Math.min(100, Number(((totalCpuMs / elapsedMs) * 100).toFixed(1))));
}

export function adminGetTelemetryOverview(
  db: KageraDatabase,
  now: number = Date.now(),
  guildId?: string
) {
  const scopedGuildId = normalizeScopedGuildId(guildId);
  const countRow = (sql: string, ...params: unknown[]): number =>
    ((db.prepare(sql).get(...params) as { c?: number } | undefined)?.c ?? 0) as number;

  const memberFilter = scopedGuildId
    ? `IN (SELECT user_id FROM guild_memberships WHERE guild_id = ? AND is_in_guild = 1)`
    : `GLOB '${REAL_DISCORD_ID_GLOB}'`;
  const gParam = scopedGuildId ? [scopedGuildId] : [];

  const totalUsers = countRow(
    `SELECT COUNT(*) AS c FROM users WHERE user_id ${memberFilter}`,
    ...gParam
  );
  const totalMembersTracked = scopedGuildId
    ? countRow(
        `SELECT COUNT(*) AS c FROM guild_memberships WHERE guild_id = ? AND is_in_guild = 1 AND user_id GLOB '${REAL_DISCORD_ID_GLOB}'`,
        scopedGuildId
      )
    : countRow(
        `SELECT COUNT(*) AS c FROM member_telemetry WHERE is_in_guild = 1 AND user_id GLOB '${REAL_DISCORD_ID_GLOB}'`
      );
  const activeCollectors = countRow(
    `SELECT COUNT(DISTINCT owner_id) AS c FROM cards WHERE owner_id ${memberFilter}`,
    ...gParam
  );
  const totalCards = countRow(
    `SELECT COUNT(*) AS c FROM cards WHERE owner_id ${memberFilter}`,
    ...gParam
  );
  const totalCosmetics = countRow(
    `SELECT COUNT(*) AS c FROM cosmetic_instances WHERE owner_id ${memberFilter}`,
    ...gParam
  );
  const totalGold = countRow(
    `SELECT COALESCE(SUM(quantity), 0) AS c FROM user_inventory WHERE item_slug = 'gold' AND user_id ${memberFilter}`,
    ...gParam
  );
  const totalTickets = countRow(
    `SELECT COALESCE(SUM(quantity), 0) AS c FROM user_inventory WHERE item_slug = 'tickets' AND user_id ${memberFilter}`,
    ...gParam
  );
  const totalGems = countRow(
    `SELECT COALESCE(SUM(quantity), 0) AS c FROM user_inventory WHERE item_slug = 'gems' AND user_id ${memberFilter}`,
    ...gParam
  );
  const totalGlassStars = countRow(
    `SELECT COALESCE(SUM(quantity), 0) AS c FROM user_inventory WHERE item_slug = 'glass_star_entity' AND user_id ${memberFilter}`,
    ...gParam
  );
  const activeAuctions = countRow(`SELECT COUNT(*) AS c FROM card_auctions WHERE status = 'active'`);
  const activeBounties = countRow(`SELECT COUNT(*) AS c FROM card_bounties WHERE status = 'open'`);
  const activeGiveaways = countRow(`SELECT COUNT(*) AS c FROM giveaways WHERE status = 'active'`);
  const activeMarket = countRow(`SELECT COUNT(*) AS c FROM market_listings WHERE status = 'active'`);
  const totalAudits = countRow(`SELECT COUNT(*) AS c FROM admin_audit_log`);

  const starRows = db
    .prepare(`SELECT stars, COUNT(*) AS c FROM cards WHERE owner_id ${memberFilter} GROUP BY stars`)
    .all(...gParam) as Array<{ stars: number; c: number }>;
  const starDistribution: Record<string, number> = { "5": 0, "4": 0, "3": 0, "2": 0, "1": 0 };
  for (const r of starRows) {
    const key = String(r.stars);
    if (key in starDistribution) starDistribution[key] = r.c;
  }

  const regionBreakdown = (
    scopedGuildId
      ? db
          .prepare(
            `SELECT COALESCE(mt.region_label, 'Discord Privacy (Locale Pending)') AS region, COUNT(*) AS count
             FROM guild_memberships gm
             JOIN member_telemetry mt ON mt.user_id = gm.user_id
             WHERE gm.guild_id = ? AND gm.is_in_guild = 1 AND mt.user_id GLOB '${REAL_DISCORD_ID_GLOB}'
             GROUP BY COALESCE(mt.region_label, 'Discord Privacy (Locale Pending)')
             ORDER BY count DESC
             LIMIT 6`
          )
          .all(scopedGuildId)
      : db
          .prepare(
            `SELECT COALESCE(region_label, 'Discord Privacy (Locale Pending)') AS region, COUNT(*) AS count
             FROM member_telemetry
             WHERE is_in_guild = 1 AND user_id GLOB '${REAL_DISCORD_ID_GLOB}'
             GROUP BY COALESCE(region_label, 'Discord Privacy (Locale Pending)')
             ORDER BY count DESC
             LIMIT 6`
          )
          .all()
  ) as Array<{ region: string; count: number }>;

  // Real 10-day daily drops & member joins series from SQLite
  const dayMs = 86_400_000;
  const startOfTodayUtc = Date.UTC(
    new Date(now).getUTCFullYear(),
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate()
  );
  const dailySeries: Array<{ day: string; drops: number; joins: number }> = [];
  for (let i = 9; i >= 0; i--) {
    const from = startOfTodayUtc - i * dayMs;
    const to = from + dayMs;
    const label = new Date(from).toISOString().slice(8, 10);
    const drops = countRow(
      `SELECT COUNT(*) AS c FROM cards WHERE owner_id ${memberFilter} AND dropped_at >= ? AND dropped_at < ?`,
      ...gParam,
      from,
      to
    );
    const joins = scopedGuildId
      ? countRow(
          `SELECT COUNT(*) AS c FROM guild_memberships WHERE guild_id = ? AND joined_at >= ? AND joined_at < ?`,
          scopedGuildId,
          from,
          to
        )
      : countRow(
          `SELECT COUNT(*) AS c FROM member_telemetry WHERE user_id GLOB '${REAL_DISCORD_ID_GLOB}' AND joined_at >= ? AND joined_at < ?`,
          from,
          to
        );
    dailySeries.push({ day: label, drops, joins });
  }

  let dbSizeKb = 0;
  try {
    const dbPath = db.name;
    if (dbPath && dbPath !== ":memory:" && fs.existsSync(dbPath)) {
      dbSizeKb = Math.round((fs.statSync(dbPath).size / 1024) * 10) / 10;
    }
  } catch {
    dbSizeKb = 0;
  }

  let botStats: BotRuntimeStatsSnapshot | null = null;
  try {
    const raw = (
      db.prepare(`SELECT value FROM global_meta WHERE key = 'bot_runtime_stats'`).get() as
        | { value?: string }
        | undefined
    )?.value;
    if (raw) {
      botStats = JSON.parse(raw) as BotRuntimeStatsSnapshot;
    }
  } catch {
    botStats = null;
  }

  const adminRssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const adminCpuPct = sampleCurrentProcessCpuPct();
  const memLimitMb = Number(process.env.SERVER_MEMORY) || botStats?.memLimitMb || 512;
  const botFresh = botStats && now - botStats.updatedAt < 180_000;
  const guilds = botFresh && Array.isArray(botStats?.guilds) ? botStats!.guilds : [];
  const matchedGuild = scopedGuildId ? guilds.find((g) => g.id === scopedGuildId) : null;

  const liveMemberCount = scopedGuildId
    ? matchedGuild
      ? matchedGuild.humanCount
      : totalMembersTracked
    : botFresh && botStats!.memberCount > 0
      ? botStats!.memberCount
      : totalMembersTracked;

  const host = {
    online: Boolean(botFresh),
    cpuPct: botFresh ? Number((botStats!.cpuPct + adminCpuPct).toFixed(1)) : adminCpuPct,
    rssMb: botFresh ? botStats!.rssMb + adminRssMb : adminRssMb,
    botRssMb: botFresh ? botStats!.rssMb : 0,
    adminRssMb,
    memLimitMb,
    uptimeMs: botFresh ? Math.max(0, now - botStats!.startedAt) : Math.round(process.uptime() * 1000),
    pingMs: botFresh ? botStats!.pingMs : null,
    guildCount: botFresh ? botStats!.guildCount : guilds.length,
    memberCount: liveMemberCount,
    totalGlobalMembers: botFresh ? botStats!.memberCount : totalMembersTracked,
    guilds,
    selectedGuildId: scopedGuildId ?? "all",
    primaryGuildId: PRIMARY_KAGERA_GUILD_ID,
    hostNode: botStats?.hostNode || os.hostname(),
    cpuHistory: botFresh && Array.isArray(botStats?.cpuHistory) ? botStats!.cpuHistory : [adminCpuPct],
    pingHistory: botFresh && Array.isArray(botStats?.pingHistory) ? botStats!.pingHistory : [],
    dbSizeKb,
    serverTimeIso: new Date(now).toISOString(),
  };

  return {
    economy: {
      totalUsers,
      totalMembersTracked,
      activeCollectors,
      totalCards,
      totalCosmetics,
      totalGold,
      totalTickets,
      totalGems,
      totalGlassStars,
      activeAuctions,
      activeBounties,
      activeGiveaways,
      activeMarket,
      totalAudits,
      rosterSize: CHARACTERS.length,
    },
    starDistribution,
    regionBreakdown,
    dailySeries,
    host,
  };
}

import crypto from "node:crypto";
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

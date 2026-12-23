import "dotenv/config";
import { openKageraDatabase } from "../server/db";
import {
  createCompressedDatabaseBackup,
  getConfiguredBackupChannelIds,
  setBackupChannelInMeta,
} from "../server/dbBackupService";
import { ALL_CHARACTERS, getCharacterById } from "../web/data/characters";
import {
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGrantCosmeticTx,
  adminListUsers,
  adminMintCardTx,
  adminRemoveCosmeticTx,
  adminResetCooldownsTx,
} from "./adminService";

function printHelp(): void {
  console.log(`
KAGERA Private Founder Admin CLI (100% separated from public Discord bot)

Usage:
  npm run admin -- users [query]
  npm run admin -- give <userId> <item> <amount> [reason]
  npm run admin -- set <userId> <item> <amount> [reason]
  npm run admin -- remove <userId> <item> <amount> [reason]
  npm run admin -- card <userId> <character> [stars=5]
  npm run admin -- frame <userId> <frameId|name>
  npm run admin -- glow <userId> <glowId|name>
  npm run admin -- reset-cd <userId>
  npm run admin -- audit

Examples:
  npm run admin -- give 123456789012345678 gold 50000
  npm run admin -- give 123456789012345678 gems 2000
  npm run admin -- give 123456789012345678 glass_star 25
  npm run admin -- card 123456789012345678 "Satoru Gojo" 5
  npm run admin -- reset-cd 123456789012345678
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = (args[0] ?? "").toLowerCase();
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }

  const db = openKageraDatabase(process.env.KAGERA_DB_PATH);
  try {
    if (cmd === "users") {
      const list = adminListUsers(db, args[1] ?? "", 30);
      if (list.length === 0) {
        console.log("No users found in kagera.db.");
        return;
      }
      console.table(
        list.map((u) => ({
          userId: u.userId,
          cards: u.cardCount,
          gold: u.gold,
          tickets: u.tickets,
          gems: u.gems,
          ink: u.inkEssence,
          glassStars: u.glassStarEntities,
          clan: u.clanTag ?? "-",
        }))
      );
      return;
    }

    if (cmd === "give" || cmd === "add" || cmd === "set" || cmd === "remove") {
      const [, userId, item, rawAmount, ...reasonParts] = args;
      if (!userId || !item || !rawAmount) {
        throw new Error(`Usage: npm run admin -- ${cmd} <userId> <item> <amount>`);
      }
      const mode = cmd === "set" ? "set" : cmd === "remove" ? "remove" : "add";
      const res = adminAdjustItemTx(db, {
        targetUserId: userId,
        itemSlug: item,
        mode,
        amount: Number(rawAmount),
        actor: "founder_cli",
        reason: reasonParts.join(" ") || null,
      });
      console.log(
        `✓ [${res.auditId}] ${res.targetUserId} · ${res.itemName}: ${res.before.toLocaleString()} -> ${res.after.toLocaleString()}`
      );
      return;
    }

    if (cmd === "card" || cmd === "mint") {
      const [, userId, character, rawStars] = args;
      if (!userId || !character) {
        throw new Error(`Usage: npm run admin -- card <userId> "<character>" [stars=5]`);
      }
      const res = adminMintCardTx(db, {
        targetUserId: userId,
        characterQuery: character,
        stars: rawStars ? Number(rawStars) : 5,
        actor: "founder_cli",
      });
      console.log(
        `✓ [${res.auditId}] Minted ${res.character.name} #${res.printNumber} [${res.code}] (${res.stars}★) -> ${res.targetUserId}`
      );
      return;
    }

    if (cmd === "frame" || cmd === "glow" || cmd === "aura") {
      const [, userId, ...presetParts] = args;
      const preset = presetParts.join(" ").trim();
      if (!userId || !preset) {
        throw new Error(`Usage: npm run admin -- ${cmd} <userId> <presetId|name>`);
      }
      const res = adminGrantCosmeticTx(db, {
        targetUserId: userId,
        type: cmd === "frame" ? "frame" : "aura",
        presetQuery: preset,
        actor: "founder_cli",
      });
      console.log(
        `✓ [${res.auditId}] Granted ${res.type} "${res.presetName}" (${res.instanceId}) -> ${res.targetUserId}`
      );
      return;
    }

    if (cmd === "remove-frame" || cmd === "remove-glow" || cmd === "remove-aura") {
      const [, userId, ...targetParts] = args;
      const target = targetParts.join(" ").trim();
      if (!userId || !target) {
        throw new Error(`Usage: npm run admin -- ${cmd} <userId> <instanceId|presetId>`);
      }
      const res = adminRemoveCosmeticTx(db, {
        targetUserId: userId,
        type: cmd === "remove-frame" ? "frame" : "aura",
        instanceOrPreset: target,
        actor: "founder_cli",
      });
      console.log(
        `✓ [${res.auditId}] Removed ${res.type} "${res.presetId}" (${res.instanceId}) from ${res.targetUserId}`
      );
      return;
    }

    if (cmd === "reset-cd" || cmd === "reset") {
      const [, userId] = args;
      if (!userId) {
        throw new Error("Usage: npm run admin -- reset-cd <userId>");
      }
      const res = adminResetCooldownsTx(db, {
        targetUserId: userId,
        actor: "founder_cli",
      });
      console.log(`✓ [${res.auditId}] All cooldowns & Visit Energy reset for ${res.targetUserId}.`);
      return;
    }

    if (cmd === "inspect") {
      const codes = args.slice(1).map((c) => c.trim().toLowerCase()).filter(Boolean);
      const validIds = new Set(ALL_CHARACTERS.map((c) => c.id));
      if (codes.length > 0) {
        const placeholders = codes.map(() => "?").join(",");
        const rows = db
          .prepare(
            `SELECT code, owner_id, character_id, print_number, stars, dropped_by, grabbed_by, dropped_at
             FROM cards WHERE LOWER(code) IN (${placeholders})`
          )
          .all(...codes) as Array<{
          code: string;
          owner_id: string;
          character_id: string;
          print_number: number;
          stars: number;
          dropped_by: string | null;
          grabbed_by: string | null;
          dropped_at: number;
        }>;
        console.table(
          rows.map((r) => ({
            code: r.code,
            owner: r.owner_id,
            characterId: r.character_id,
            resolvedName: getCharacterById(r.character_id).name,
            validId: validIds.has(r.character_id),
            print: `#${r.print_number}`,
            stars: r.stars,
            droppedBy: r.dropped_by,
          }))
        );
      }
      const gojoRows = db
        .prepare(
          `SELECT code, owner_id, character_id, print_number, stars FROM cards WHERE character_id = 'gojo'`
        )
        .all() as Array<{ code: string; owner_id: string; character_id: string; print_number: number; stars: number }>;
      const allCardIds = db
        .prepare(`SELECT DISTINCT character_id FROM cards`)
        .all() as Array<{ character_id: string }>;
      const orphanIds = allCardIds.map((r) => r.character_id).filter((id) => !validIds.has(id));
      console.log(`Gojo rows in cards table: ${gojoRows.length}`, gojoRows);
      console.log(`Orphan (unrecognized) character_ids in cards table: ${orphanIds.length}`, orphanIds);
      return;
    }

    if (cmd === "backup") {
      const res = await createCompressedDatabaseBackup(db);
      const kb = (res.compressedBytes / 1024).toFixed(1);
      const rawKb = (res.rawBytes / 1024).toFixed(1);
      const channels = getConfiguredBackupChannelIds(db);
      console.log(
        `✓ Backup created: ${res.filename} (${kb} KB gz / ${rawKb} KB raw · ${res.userCount} users, ${res.cardCount} cards)`
      );
      console.log(`  Local path: ${res.localPath}`);
      console.log(
        `  Configured Discord backup channel(s): ${channels.length > 0 ? channels.join(", ") : "(none — run: admin backup-channel <channelId>)"}`
      );
      return;
    }

    if (cmd === "backup-channel") {
      const rawId = (args[1] ?? "").trim();
      if (!rawId) {
        const cur = getConfiguredBackupChannelIds(db);
        console.log(
          `Configured backup channel(s): ${cur.length > 0 ? cur.join(", ") : "(none)"}`
        );
        return;
      }
      if (rawId.toLowerCase() === "clear" || rawId.toLowerCase() === "off") {
        setBackupChannelInMeta(db, null);
        console.log("✓ Cleared Discord backup channel (local ./backups/ snapshots remain active).");
        return;
      }
      if (!/^\d{17,20}$/.test(rawId)) {
        throw new Error("Provide a valid Discord Channel ID (17-20 digits) or 'clear'.");
      }
      setBackupChannelInMeta(db, rawId);
      console.log(`✓ Automated 12h backups will now upload to Discord channel ${rawId}.`);
      return;
    }

    if (cmd === "audit") {
      const entries = adminGetAuditLog(db, 25);
      console.table(
        entries.map((e) => ({
          time: new Date(e.createdAt).toLocaleString(),
          actor: e.actor,
          action: e.action,
          target: e.targetUserId,
          details: JSON.stringify(e.details),
        }))
      );
      return;
    }

    console.error(`Unknown command: ${cmd}`);
    printHelp();
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});

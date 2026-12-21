import "dotenv/config";
import { openKageraDatabase } from "../server/db";
import {
  adminAdjustItemTx,
  adminGetAuditLog,
  adminGrantCosmeticTx,
  adminListUsers,
  adminMintCardTx,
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

function main(): void {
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

try {
  main();
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

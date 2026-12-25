import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import type { KageraDatabase } from "./db";

const gzipAsync = promisify(zlib.gzip);

export const BACKUP_INTERVAL_MS = 12 * 60 * 60 * 1000; // Every 12 hours
export const DEFAULT_LOCAL_BACKUP_KEEP = 5;

export interface DatabaseBackupResult {
  filename: string;
  localPath: string;
  buffer: Buffer;
  rawBytes: number;
  compressedBytes: number;
  userCount: number;
  cardCount: number;
  createdAt: number;
}

function formatBackupTimestamp(now: number): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
}

/**
 * Safely snapshots the live WAL-mode SQLite database using better-sqlite3's online backup API,
 * compresses it with gzip, writes a rolling copy into `./backups/`, and returns the Buffer
 * ready to be attached to a private Discord backup channel.
 */
export async function createCompressedDatabaseBackup(
  db: KageraDatabase,
  options: {
    backupDir?: string;
    keepLocalCount?: number;
    now?: number;
  } = {}
): Promise<DatabaseBackupResult> {
  const now = options.now ?? Date.now();
  const backupDir = options.backupDir ?? path.resolve(process.cwd(), "backups");
  const keepLocalCount = Math.max(1, options.keepLocalCount ?? DEFAULT_LOCAL_BACKUP_KEEP);
  const stamp = formatBackupTimestamp(now);
  const filename = `kagera-backup-${stamp}.db.gz`;

  await fsp.mkdir(backupDir, { recursive: true });

  const tmpSnapshotPath = path.join(
    os.tmpdir(),
    `kagera-snap-${now}-${Math.random().toString(36).slice(2, 8)}.db`
  );

  try {
    // Online WAL-safe consistent snapshot + non-blocking gzip level 6 (5x lower CPU spike than sync level 9)
    await db.backup(tmpSnapshotPath);
    const rawBuf = await fsp.readFile(tmpSnapshotPath);
    const gzBuf = await gzipAsync(rawBuf, { level: 6 });

    const localPath = path.join(backupDir, filename);
    await fsp.writeFile(localPath, gzBuf);

    // Prune older local backups so Wispbyte's 1 GB disk never fills up
    try {
      const files = (await fsp.readdir(backupDir))
        .filter((f) => f.startsWith("kagera-backup-") && f.endsWith(".db.gz"))
        .sort()
        .reverse();
      for (const stale of files.slice(keepLocalCount)) {
        await fsp.unlink(path.join(backupDir, stale)).catch(() => {});
      }
    } catch {
      // Non-fatal cleanup error
    }

    const userRow = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number };
    const cardRow = db.prepare(`SELECT COUNT(*) AS cnt FROM cards`).get() as { cnt: number };

    db.prepare(
      `INSERT INTO global_meta (key, value) VALUES ('last_backup_at', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(now);

    return {
      filename,
      localPath,
      buffer: gzBuf,
      rawBytes: rawBuf.byteLength,
      compressedBytes: gzBuf.byteLength,
      userCount: userRow?.cnt ?? 0,
      cardCount: cardRow?.cnt ?? 0,
      createdAt: now,
    };
  } finally {
    if (fs.existsSync(tmpSnapshotPath)) {
      await fsp.unlink(tmpSnapshotPath).catch(() => {});
    }
  }
}

export function getLastBackupTimestamp(db: KageraDatabase): number {
  const row = db
    .prepare(`SELECT value FROM global_meta WHERE key = 'last_backup_at'`)
    .get() as { value: number } | undefined;
  return row ? Number(row.value) || 0 : 0;
}

export function setBackupChannelInMeta(db: KageraDatabase, channelId: string | null): void {
  if (!channelId) {
    db.prepare(`DELETE FROM guild_settings WHERE guild_id = '__global_backup__'`).run();
    return;
  }
  const now = Date.now();
  db.prepare(
    `INSERT INTO guild_settings (guild_id, backup_channel_id, updated_at)
     VALUES ('__global_backup__', ?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET backup_channel_id = excluded.backup_channel_id, updated_at = excluded.updated_at`
  ).run(channelId.trim(), now);
}

export function getConfiguredBackupChannelIds(db: KageraDatabase): string[] {
  const ids = new Set<string>();
  const envId = process.env.KAGERA_BACKUP_CHANNEL_ID?.trim();
  if (envId && /^\d{17,20}$/.test(envId)) {
    ids.add(envId);
  }
  try {
    const rows = db
      .prepare(
        `SELECT backup_channel_id FROM guild_settings
         WHERE backup_channel_id IS NOT NULL AND TRIM(backup_channel_id) != ''`
      )
      .all() as { backup_channel_id: string }[];
    for (const r of rows) {
      const cid = r.backup_channel_id.trim();
      if (/^\d{17,20}$/.test(cid)) ids.add(cid);
    }
  } catch {
    // Column not migrated yet
  }
  return [...ids];
}

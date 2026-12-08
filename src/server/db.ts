import Database from "better-sqlite3";
import path from "node:path";

export type KageraDatabase = Database.Database;

const DEFAULT_DB_PATH = path.resolve(process.cwd(), "kagera.db");

export function openKageraDatabase(dbPath: string = DEFAULT_DB_PATH): KageraDatabase {
  const db = new Database(dbPath);
  if (dbPath !== ":memory:") {
    db.pragma("journal_mode = WAL");
  }
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      last_daily_at INTEGER,
      last_drop_at INTEGER,
      wishlist_charm_until INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_inventory (
      user_id TEXT NOT NULL,
      item_slug TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
      PRIMARY KEY (user_id, item_slug),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cosmetic_instances (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('frame', 'aura')),
      preset_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cards (
      code TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      character_id TEXT NOT NULL,
      print_number INTEGER NOT NULL CHECK (print_number >= 1),
      stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
      is_natural_mint INTEGER NOT NULL DEFAULT 0 CHECK (is_natural_mint IN (0, 1)),
      frame_instance_id TEXT UNIQUE,
      morph_preset_id TEXT NOT NULL DEFAULT 'default_silver',
      aura_instance_id TEXT UNIQUE,
      art_finish TEXT NOT NULL DEFAULT 'painterly_matte',
      custom_portrait_url TEXT,
      dropped_at INTEGER NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (frame_instance_id) REFERENCES cosmetic_instances(id) ON DELETE RESTRICT,
      FOREIGN KEY (aura_instance_id) REFERENCES cosmetic_instances(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS character_print_counters (
      character_id TEXT PRIMARY KEY,
      next_print INTEGER NOT NULL DEFAULT 0 CHECK (next_print >= 0)
    );

    CREATE TABLE IF NOT EXISTS global_meta (
      key TEXT PRIMARY KEY,
      value INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS active_drop_slots (
      user_id TEXT NOT NULL,
      slot_index INTEGER NOT NULL CHECK (slot_index >= 0 AND slot_index <= 2),
      code TEXT NOT NULL,
      character_id TEXT NOT NULL,
      print_number INTEGER NOT NULL CHECK (print_number >= 1),
      stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
      is_natural_mint INTEGER NOT NULL DEFAULT 0 CHECK (is_natural_mint IN (0, 1)),
      dropped_at INTEGER NOT NULL,
      claimed INTEGER NOT NULL DEFAULT 0 CHECK (claimed IN (0, 1)),
      PRIMARY KEY (user_id, slot_index),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_wishlists (
      user_id TEXT NOT NULL,
      character_id TEXT NOT NULL,
      PRIMARY KEY (user_id, character_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS roster_art (
      user_id TEXT NOT NULL,
      character_id TEXT NOT NULL,
      art_url TEXT,
      pan_y REAL NOT NULL DEFAULT 0,
      zoom REAL NOT NULL DEFAULT 1,
      PRIMARY KEY (user_id, character_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cards_owner ON cards(owner_id, dropped_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cosmetic_owner ON cosmetic_instances(owner_id, type);
  `);

  return db;
}

let sharedDb: KageraDatabase | null = null;

export function getSharedKageraDatabase(): KageraDatabase {
  if (!sharedDb) {
    sharedDb = openKageraDatabase();
  }
  return sharedDb;
}

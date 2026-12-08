import { DatabaseSync } from "node:sqlite";

export function createDb(dbPath = "kagera.db"): DatabaseSync {
  const database = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    database.exec("PRAGMA journal_mode = WAL;");
  }

  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      gold INTEGER DEFAULT 0,
      last_drop INTEGER DEFAULT 0,
      last_grab INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS characters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      series TEXT NOT NULL,
      image_path TEXT NOT NULL,
      total_prints INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS cards (
      code TEXT PRIMARY KEY,
      character_id INTEGER NOT NULL,
      owner_id TEXT NOT NULL,
      print_number INTEGER NOT NULL,
      condition INTEGER NOT NULL,
      dropped_at INTEGER NOT NULL,
      FOREIGN KEY (character_id) REFERENCES characters(id),
      FOREIGN KEY (owner_id) REFERENCES users(user_id)
    );

    CREATE TABLE IF NOT EXISTS wishlists (
      user_id TEXT NOT NULL,
      character_id INTEGER NOT NULL,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, character_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id),
      FOREIGN KEY (character_id) REFERENCES characters(id)
    );
  `);

  // Seed starter characters if empty
  const countRow = database.prepare("SELECT COUNT(*) as count FROM characters").get() as {
    count: number;
  };
  if (countRow.count === 0) {
    const insert = database.prepare(
      "INSERT INTO characters (name, series, image_path) VALUES (?, ?, ?)"
    );
    const starters = [
      ["Satoru Gojo", "Jujutsu Kaisen", ""],
      ["Toji Fushiguro", "Jujutsu Kaisen", ""],
      ["Ryomen Sukuna", "Jujutsu Kaisen", ""],
      ["Yuta Okkotsu", "Jujutsu Kaisen", ""],
      ["Frieren", "Frieren: Beyond Journey's End", ""],
      ["Denji", "Chainsaw Man", ""],
      ["Makima", "Chainsaw Man", ""],
      ["Killua Zoldyck", "Hunter x Hunter", ""],
      ["Levi Ackerman", "Attack on Titan", ""],
    ];
    for (const [name, series, path] of starters) {
      insert.run(name, series, path);
    }
  }

  // Seed starter community wishlists if wishlists table is empty
  const wlCountRow = database.prepare("SELECT COUNT(*) as count FROM wishlists").get() as {
    count: number;
  };
  if (wlCountRow.count === 0) {
    const seedPopularity: Record<string, number> = {
      "Satoru Gojo": 24,
      "Toji Fushiguro": 16,
      "Ryomen Sukuna": 14,
      "Yuta Okkotsu": 11,
      "Frieren": 21,
      "Denji": 9,
      "Makima": 18,
      "Killua Zoldyck": 15,
      "Levi Ackerman": 19,
    };
    const chars = database.prepare("SELECT id, name FROM characters").all() as {
      id: number;
      name: string;
    }[];
    const insertUser = database.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (?)");
    const insertWish = database.prepare(
      "INSERT OR IGNORE INTO wishlists (user_id, character_id, added_at) VALUES (?, ?, ?)"
    );
    const now = Date.now();
    for (const ch of chars) {
      const target = seedPopularity[ch.name] ?? 5;
      for (let i = 1; i <= target; i++) {
        const collectorId = `collector_${i}`;
        insertUser.run(collectorId);
        insertWish.run(collectorId, ch.id, now - i * 1000);
      }
    }
  }

  return database;
}

const db = createDb("kagera.db");

export default db;
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync("kagera.db");
db.exec("PRAGMA journal_mode = WAL;");

db.exec(`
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
`);

// Seed starter characters if empty
const countRow = db.prepare("SELECT COUNT(*) as count FROM characters").get() as { count: number };
if (countRow.count === 0) {
  const insert = db.prepare("INSERT INTO characters (name, series, image_path) VALUES (?, ?, ?)");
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

export default db;
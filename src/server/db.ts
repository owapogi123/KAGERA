import Database from "better-sqlite3";
import path from "node:path";

export type KageraDatabase = Database.Database;

const DEFAULT_DB_PATH = process.env.KAGERA_DB_PATH?.trim()
  ? path.resolve(process.cwd(), process.env.KAGERA_DB_PATH.trim())
  : path.resolve(process.cwd(), "kagera.db");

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
      last_grab_at INTEGER,
      last_work_at INTEGER,
      last_minigame_at INTEGER,
      last_vote_at INTEGER,
      wishlist_charm_until INTEGER,
      drops_count INTEGER NOT NULL DEFAULT 0,
      grabs_count INTEGER NOT NULL DEFAULT 0,
      burns_count INTEGER NOT NULL DEFAULT 0,
      works_count INTEGER NOT NULL DEFAULT 0,
      minigames_won INTEGER NOT NULL DEFAULT 0,
      votes_count INTEGER NOT NULL DEFAULT 0,
      daily_streak INTEGER NOT NULL DEFAULT 0,
      best_daily_streak INTEGER NOT NULL DEFAULT 0,
      monthly_daily_month TEXT,
      monthly_daily_count INTEGER NOT NULL DEFAULT 0,
      monthly_claimed_tiers TEXT NOT NULL DEFAULT '[]',
      custom_prefix TEXT,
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
      dropped_by TEXT,
      grabbed_by TEXT,
      grabbed_at INTEGER,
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
      claimed_by TEXT,
      contest_started_at INTEGER,
      contest_resolves_at INTEGER,
      PRIMARY KEY (user_id, slot_index),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS active_drop_slot_attempts (
      drop_owner_id TEXT NOT NULL,
      slot_index INTEGER NOT NULL CHECK (slot_index >= 0 AND slot_index <= 2),
      card_code TEXT NOT NULL,
      claimer_user_id TEXT NOT NULL,
      attempted_at INTEGER NOT NULL,
      is_dropper INTEGER NOT NULL DEFAULT 0 CHECK (is_dropper IN (0, 1)),
      PRIMARY KEY (drop_owner_id, slot_index, card_code, claimer_user_id)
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

    CREATE TABLE IF NOT EXISTS user_reminders (
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('drop', 'grab', 'work', 'minigame', 'daily')),
      enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
      channel_id TEXT,
      last_notified_for INTEGER,
      PRIMARY KEY (user_id, kind),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS active_minigames (
      user_id TEXT PRIMARY KEY,
      prompt TEXT NOT NULL,
      character_id TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_index INTEGER NOT NULL CHECK (correct_index >= 0 AND correct_index <= 3),
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS job_board_slots (
      user_id TEXT NOT NULL,
      slot_index INTEGER NOT NULL CHECK (slot_index >= 0 AND slot_index <= 4),
      card_code TEXT NOT NULL UNIQUE,
      assigned_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, slot_index),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trades (
      id TEXT PRIMARY KEY,
      initiator_id TEXT NOT NULL,
      partner_id TEXT NOT NULL,
      initiator_cards_json TEXT NOT NULL DEFAULT '[]',
      partner_cards_json TEXT NOT NULL DEFAULT '[]',
      initiator_gold INTEGER NOT NULL DEFAULT 0 CHECK (initiator_gold >= 0),
      partner_gold INTEGER NOT NULL DEFAULT 0 CHECK (partner_gold >= 0),
      initiator_tickets INTEGER NOT NULL DEFAULT 0 CHECK (initiator_tickets >= 0),
      partner_tickets INTEGER NOT NULL DEFAULT 0 CHECK (partner_tickets >= 0),
      initiator_items_json TEXT NOT NULL DEFAULT '{}',
      partner_items_json TEXT NOT NULL DEFAULT '{}',
      initiator_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (initiator_confirmed IN (0, 1)),
      partner_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (partner_confirmed IN (0, 1)),
      channel_id TEXT,
      message_id TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'cancelled')),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (initiator_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (partner_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS market_listings (
      id TEXT PRIMARY KEY,
      card_code TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      price_gold INTEGER NOT NULL CHECK (price_gold >= 1),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'cancelled')),
      buyer_id TEXT,
      created_at INTEGER NOT NULL,
      resolved_at INTEGER,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE,
      FOREIGN KEY (seller_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pending_burns (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      codes_json TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'multi',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS gem_orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      pack_id TEXT NOT NULL,
      gems_granted INTEGER NOT NULL CHECK (gems_granted >= 1),
      amount_usd_cents INTEGER NOT NULL CHECK (amount_usd_cents >= 1),
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'completed',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS limited_claims (
      user_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      card_code TEXT NOT NULL,
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, event_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS guild_settings (
      guild_id TEXT PRIMARY KEY,
      welcome_channel_id TEXT,
      announcement_channel_id TEXT,
      logs_channel_id TEXT,
      auto_role_id TEXT,
      drop_ping_role_id TEXT,
      welcome_enabled INTEGER NOT NULL DEFAULT 1 CHECK (welcome_enabled IN (0, 1)),
      welcome_message TEXT,
      updated_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS user_albums (
      user_id TEXT NOT NULL,
      album_name TEXT NOT NULL DEFAULT 'main',
      slot_index INTEGER NOT NULL CHECK (slot_index >= 0 AND slot_index <= 8),
      card_code TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, album_name, slot_index),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_quest_progress (
      user_id TEXT NOT NULL,
      period_key TEXT NOT NULL,
      quest_id TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0),
      claimed INTEGER NOT NULL DEFAULT 0 CHECK (claimed IN (0, 1)),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, period_key, quest_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS frame_relic_rolls (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      relic_id TEXT NOT NULL,
      frame_id TEXT NOT NULL,
      rarity_tier TEXT NOT NULL,
      effective_chance_pct REAL NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS guild_member_xp (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
      chat_xp INTEGER NOT NULL DEFAULT 0 CHECK (chat_xp >= 0),
      voice_xp INTEGER NOT NULL DEFAULT 0 CHECK (voice_xp >= 0),
      level INTEGER NOT NULL DEFAULT 0 CHECK (level >= 0),
      messages_counted INTEGER NOT NULL DEFAULT 0 CHECK (messages_counted >= 0),
      voice_minutes INTEGER NOT NULL DEFAULT 0 CHECK (voice_minutes >= 0),
      last_chat_xp_at INTEGER NOT NULL DEFAULT 0,
      last_voice_xp_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS guild_level_roles (
      guild_id TEXT NOT NULL,
      milestone_level INTEGER NOT NULL,
      role_id TEXT NOT NULL,
      custom_emoji TEXT,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, milestone_level)
    );

    CREATE INDEX IF NOT EXISTS idx_relic_rolls_user ON frame_relic_rolls(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_guild_member_xp_rank ON guild_member_xp(guild_id, xp DESC, updated_at ASC);

    CREATE INDEX IF NOT EXISTS idx_cards_owner ON cards(owner_id, dropped_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cosmetic_owner ON cosmetic_instances(owner_id, type);
    CREATE INDEX IF NOT EXISTS idx_reminders_enabled ON user_reminders(enabled, kind);
    CREATE INDEX IF NOT EXISTS idx_job_board_user ON job_board_slots(user_id, slot_index);
    CREATE INDEX IF NOT EXISTS idx_trades_users ON trades(status, initiator_id, partner_id);
    CREATE INDEX IF NOT EXISTS idx_market_status ON market_listings(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_market_card ON market_listings(card_code, status);
    CREATE INDEX IF NOT EXISTS idx_drop_attempts_slot ON active_drop_slot_attempts(drop_owner_id, slot_index, card_code, attempted_at ASC);
    CREATE INDEX IF NOT EXISTS idx_gem_orders_user ON gem_orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_limited_claims_user ON limited_claims(user_id, claimed_at DESC);
  `);

  // Safe migrations for existing kagera.db files created before grab/work/minigame timers
  const userCols = new Set(
    (db.prepare(`PRAGMA table_info(users)`).all() as { name: string }[]).map((c) => c.name)
  );
  if (!userCols.has("last_grab_at")) {
    db.exec(`ALTER TABLE users ADD COLUMN last_grab_at INTEGER`);
  }
  if (!userCols.has("last_work_at")) {
    db.exec(`ALTER TABLE users ADD COLUMN last_work_at INTEGER`);
  }
  if (!userCols.has("last_minigame_at")) {
    db.exec(`ALTER TABLE users ADD COLUMN last_minigame_at INTEGER`);
  }
  if (!userCols.has("drops_count")) {
    db.exec(`ALTER TABLE users ADD COLUMN drops_count INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("grabs_count")) {
    db.exec(`ALTER TABLE users ADD COLUMN grabs_count INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("burns_count")) {
    db.exec(`ALTER TABLE users ADD COLUMN burns_count INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("works_count")) {
    db.exec(`ALTER TABLE users ADD COLUMN works_count INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("minigames_won")) {
    db.exec(`ALTER TABLE users ADD COLUMN minigames_won INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("custom_prefix")) {
    db.exec(`ALTER TABLE users ADD COLUMN custom_prefix TEXT`);
  }
  if (!userCols.has("daily_streak")) {
    db.exec(`ALTER TABLE users ADD COLUMN daily_streak INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("best_daily_streak")) {
    db.exec(`ALTER TABLE users ADD COLUMN best_daily_streak INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("monthly_daily_month")) {
    db.exec(`ALTER TABLE users ADD COLUMN monthly_daily_month TEXT`);
  }
  if (!userCols.has("monthly_daily_count")) {
    db.exec(`ALTER TABLE users ADD COLUMN monthly_daily_count INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("monthly_claimed_tiers")) {
    db.exec(`ALTER TABLE users ADD COLUMN monthly_claimed_tiers TEXT NOT NULL DEFAULT '[]'`);
  }
  if (!userCols.has("last_vote_at")) {
    db.exec(`ALTER TABLE users ADD COLUMN last_vote_at INTEGER`);
  }
  if (!userCols.has("votes_count")) {
    db.exec(`ALTER TABLE users ADD COLUMN votes_count INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("pity_drops_since_5star")) {
    db.exec(`ALTER TABLE users ADD COLUMN pity_drops_since_5star INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("active_banner_id")) {
    db.exec(`ALTER TABLE users ADD COLUMN active_banner_id TEXT`);
  }

  const cardCols = new Set(
    (db.prepare(`PRAGMA table_info(cards)`).all() as { name: string }[]).map((c) => c.name)
  );
  if (!cardCols.has("dropped_by")) {
    db.exec(`ALTER TABLE cards ADD COLUMN dropped_by TEXT`);
  }
  if (!cardCols.has("grabbed_by")) {
    db.exec(`ALTER TABLE cards ADD COLUMN grabbed_by TEXT`);
  }
  if (!cardCols.has("grabbed_at")) {
    db.exec(`ALTER TABLE cards ADD COLUMN grabbed_at INTEGER`);
  }
  if (!cardCols.has("tag")) {
    db.exec(`ALTER TABLE cards ADD COLUMN tag TEXT`);
  }
  if (!cardCols.has("is_locked")) {
    db.exec(`ALTER TABLE cards ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0`);
  }

  const tradeCols = new Set(
    (db.prepare(`PRAGMA table_info(trades)`).all() as { name: string }[]).map((c) => c.name)
  );
  if (!tradeCols.has("initiator_items_json")) {
    db.exec(`ALTER TABLE trades ADD COLUMN initiator_items_json TEXT NOT NULL DEFAULT '{}'`);
  }
  if (!tradeCols.has("partner_items_json")) {
    db.exec(`ALTER TABLE trades ADD COLUMN partner_items_json TEXT NOT NULL DEFAULT '{}'`);
  }
  if (!tradeCols.has("channel_id")) {
    db.exec(`ALTER TABLE trades ADD COLUMN channel_id TEXT`);
  }
  if (!tradeCols.has("message_id")) {
    db.exec(`ALTER TABLE trades ADD COLUMN message_id TEXT`);
  }

  const slotCols = new Set(
    (db.prepare(`PRAGMA table_info(active_drop_slots)`).all() as { name: string }[]).map(
      (c) => c.name
    )
  );
  if (!slotCols.has("claimed_by")) {
    db.exec(`ALTER TABLE active_drop_slots ADD COLUMN claimed_by TEXT`);
  }
  if (!slotCols.has("contest_started_at")) {
    db.exec(`ALTER TABLE active_drop_slots ADD COLUMN contest_started_at INTEGER`);
  }
  if (!slotCols.has("contest_resolves_at")) {
    db.exec(`ALTER TABLE active_drop_slots ADD COLUMN contest_resolves_at INTEGER`);
  }

  const levelRoleCols = new Set(
    (db.prepare(`PRAGMA table_info(guild_level_roles)`).all() as { name: string }[]).map(
      (c) => c.name
    )
  );
  if (!levelRoleCols.has("custom_emoji")) {
    db.exec(`ALTER TABLE guild_level_roles ADD COLUMN custom_emoji TEXT`);
  }

  return db;
}

let sharedDb: KageraDatabase | null = null;

export function getSharedKageraDatabase(): KageraDatabase {
  if (!sharedDb) {
    sharedDb = openKageraDatabase();
  }
  return sharedDb;
}

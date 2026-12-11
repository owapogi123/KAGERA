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

    CREATE TABLE IF NOT EXISTS albums (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'obsidian',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS album_slots (
      album_id TEXT NOT NULL,
      slot_index INTEGER NOT NULL CHECK (slot_index >= 0 AND slot_index <= 7),
      card_code TEXT NOT NULL,
      PRIMARY KEY (album_id, slot_index),
      FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dye_instances (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      hex_color TEXT NOT NULL,
      secondary_hex TEXT,
      tier TEXT NOT NULL CHECK (tier IN ('standard', 'mystic')),
      name TEXT NOT NULL,
      rarity_label TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS burned_card_archive (
      id TEXT PRIMARY KEY,
      original_code TEXT NOT NULL,
      character_id TEXT NOT NULL,
      print_number INTEGER NOT NULL CHECK (print_number >= 1),
      stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
      is_natural_mint INTEGER NOT NULL DEFAULT 0 CHECK (is_natural_mint IN (0, 1)),
      burned_by TEXT NOT NULL,
      burned_at INTEGER NOT NULL,
      auctioned_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS black_market_auctions (
      id TEXT PRIMARY KEY,
      card_code TEXT NOT NULL,
      character_id TEXT NOT NULL,
      print_number INTEGER NOT NULL CHECK (print_number >= 1),
      stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
      is_natural_mint INTEGER NOT NULL DEFAULT 0 CHECK (is_natural_mint IN (0, 1)),
      source TEXT NOT NULL CHECK (source IN ('burned', 'player')),
      seller_id TEXT,
      currency TEXT NOT NULL CHECK (currency IN ('gold', 'tickets')),
      starting_bid INTEGER NOT NULL CHECK (starting_bid >= 1),
      current_bid INTEGER NOT NULL DEFAULT 0 CHECK (current_bid >= 0),
      highest_bidder_id TEXT,
      ends_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'expired')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS black_market_bids (
      id TEXT PRIMARY KEY,
      auction_id TEXT NOT NULL,
      bidder_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount >= 1),
      created_at INTEGER NOT NULL,
      FOREIGN KEY (auction_id) REFERENCES black_market_auctions(id) ON DELETE CASCADE,
      FOREIGN KEY (bidder_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS active_dates (
      user_id TEXT PRIMARY KEY,
      card_code TEXT NOT NULL,
      board_json TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      tag TEXT NOT NULL UNIQUE,
      leader_id TEXT NOT NULL,
      treasury_gold INTEGER NOT NULL DEFAULT 0 CHECK (treasury_gold >= 0),
      level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
      work_boost_level INTEGER NOT NULL DEFAULT 0 CHECK (work_boost_level >= 0),
      drop_boost_level INTEGER NOT NULL DEFAULT 0 CHECK (drop_boost_level >= 0),
      created_at INTEGER NOT NULL,
      FOREIGN KEY (leader_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clan_members (
      user_id TEXT PRIMARY KEY,
      clan_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'officer', 'member')),
      donated_gold INTEGER NOT NULL DEFAULT 0 CHECK (donated_gold >= 0),
      joined_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (clan_id) REFERENCES clans(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS server_drop_channels (
      channel_id TEXT PRIMARY KEY,
      guild_id TEXT,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      interval_minutes INTEGER NOT NULL DEFAULT 15 CHECK (interval_minutes >= 5),
      last_drop_at INTEGER,
      configured_by TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_drop_slots (
      channel_id TEXT NOT NULL,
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
      PRIMARY KEY (channel_id, slot_index)
    );

    CREATE TABLE IF NOT EXISTS server_drop_attempts (
      channel_id TEXT NOT NULL,
      slot_index INTEGER NOT NULL CHECK (slot_index >= 0 AND slot_index <= 2),
      card_code TEXT NOT NULL,
      claimer_user_id TEXT NOT NULL,
      attempted_at INTEGER NOT NULL,
      PRIMARY KEY (channel_id, slot_index, card_code, claimer_user_id)
    );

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
    CREATE INDEX IF NOT EXISTS idx_albums_owner ON albums(owner_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_dyes_owner ON dye_instances(owner_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_bm_status ON black_market_auctions(status, ends_at ASC);
    CREATE INDEX IF NOT EXISTS idx_bm_bids_auction ON black_market_bids(auction_id, amount DESC);
    CREATE INDEX IF NOT EXISTS idx_burned_archive_avail ON burned_card_archive(auctioned_at, burned_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clan_members_clan ON clan_members(clan_id, donated_gold DESC);
    CREATE INDEX IF NOT EXISTS idx_wishlist_char ON user_wishlists(character_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_server_drop_attempts ON server_drop_attempts(channel_id, slot_index, card_code, attempted_at ASC);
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
  if (!userCols.has("last_date_at")) {
    db.exec(`ALTER TABLE users ADD COLUMN last_date_at INTEGER`);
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
  if (!cardCols.has("alias")) {
    db.exec(`ALTER TABLE cards ADD COLUMN alias TEXT`);
  }
  if (!cardCols.has("dye_instance_id")) {
    db.exec(`ALTER TABLE cards ADD COLUMN dye_instance_id TEXT`);
  }
  if (!cardCols.has("affection")) {
    db.exec(`ALTER TABLE cards ADD COLUMN affection INTEGER NOT NULL DEFAULT 0`);
  }
  if (!cardCols.has("is_bonded")) {
    db.exec(`ALTER TABLE cards ADD COLUMN is_bonded INTEGER NOT NULL DEFAULT 0`);
  }
  if (!cardCols.has("last_visit_at")) {
    db.exec(`ALTER TABLE cards ADD COLUMN last_visit_at INTEGER`);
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

  return db;
}

let sharedDb: KageraDatabase | null = null;

export function getSharedKageraDatabase(): KageraDatabase {
  if (!sharedDb) {
    sharedDb = openKageraDatabase();
  }
  return sharedDb;
}

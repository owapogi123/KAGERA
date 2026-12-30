import Database from "better-sqlite3";
import path from "node:path";
import { LEGACY_CHARACTER_ID_ALIASES } from "../web/data/characters";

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
      currency TEXT NOT NULL DEFAULT 'gold' CHECK (currency IN ('gold', 'tickets')),
      price_gold INTEGER NOT NULL DEFAULT 0 CHECK (price_gold >= 0),
      price_tickets INTEGER NOT NULL DEFAULT 0 CHECK (price_tickets >= 0),
      fee_burned INTEGER NOT NULL DEFAULT 0 CHECK (fee_burned >= 0),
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

    CREATE TABLE IF NOT EXISTS card_bonds (
      card_code TEXT PRIMARY KEY,
      bond_xp INTEGER NOT NULL DEFAULT 0 CHECK (bond_xp >= 0),
      bond_level INTEGER NOT NULL DEFAULT 0 CHECK (bond_level >= 0 AND bond_level <= 10),
      visits_count INTEGER NOT NULL DEFAULT 0 CHECK (visits_count >= 0),
      custom_title TEXT,
      last_visited_at INTEGER,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_visit_energy (
      user_id TEXT PRIMARY KEY,
      energy INTEGER NOT NULL DEFAULT 3 CHECK (energy >= 0 AND energy <= 3),
      last_regen_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS duel_profiles (
      user_id TEXT PRIMARY KEY,
      rating INTEGER NOT NULL DEFAULT 1000,
      wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
      losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
      win_streak INTEGER NOT NULL DEFAULT 0 CHECK (win_streak >= 0),
      best_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
      daily_reward_day TEXT,
      daily_reward_count INTEGER NOT NULL DEFAULT 0 CHECK (daily_reward_count >= 0),
      last_duel_at INTEGER,
      saved_team_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS duel_challenges (
      id TEXT PRIMARY KEY,
      challenger_id TEXT NOT NULL,
      opponent_id TEXT NOT NULL,
      channel_id TEXT,
      format TEXT NOT NULL CHECK (format IN ('1v1', '3v3', '5v5')),
      wager_currency TEXT,
      wager_amount INTEGER NOT NULL DEFAULT 0,
      challenger_card_code TEXT,
      opponent_card_code TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'declined', 'expired')),
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guild_raids (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      boss_id TEXT NOT NULL,
      boss_name TEXT NOT NULL,
      boss_title TEXT NOT NULL,
      boss_series TEXT NOT NULL,
      boss_character_id TEXT NOT NULL,
      max_hp INTEGER NOT NULL CHECK (max_hp > 0),
      current_hp INTEGER NOT NULL CHECK (current_hp >= 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'defeated', 'expired')),
      spawned_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      defeated_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS guild_raid_damage (
      raid_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      total_damage INTEGER NOT NULL DEFAULT 0 CHECK (total_damage >= 0),
      strikes_count INTEGER NOT NULL DEFAULT 0 CHECK (strikes_count >= 0),
      last_strike_at INTEGER NOT NULL DEFAULT 0,
      claimed INTEGER NOT NULL DEFAULT 0 CHECK (claimed IN (0, 1)),
      claimed_reward_json TEXT,
      PRIMARY KEY (raid_id, user_id),
      FOREIGN KEY (raid_id) REFERENCES guild_raids(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      tag TEXT NOT NULL UNIQUE COLLATE NOCASE,
      crest_emblem TEXT NOT NULL DEFAULT 'kamon_pine',
      leader_id TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1 AND level <= 5),
      treasury_gold INTEGER NOT NULL DEFAULT 0 CHECK (treasury_gold >= 0),
      treasury_ink INTEGER NOT NULL DEFAULT 0 CHECK (treasury_ink >= 0),
      weekly_drops INTEGER NOT NULL DEFAULT 0 CHECK (weekly_drops >= 0),
      week_key TEXT NOT NULL,
      upkeep_paid_until INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clan_members (
      clan_id TEXT NOT NULL,
      user_id TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'officer', 'member')),
      contributed_gold INTEGER NOT NULL DEFAULT 0 CHECK (contributed_gold >= 0),
      contributed_ink INTEGER NOT NULL DEFAULT 0 CHECK (contributed_ink >= 0),
      total_contrib_pts INTEGER NOT NULL DEFAULT 0 CHECK (total_contrib_pts >= 0),
      weekly_drops INTEGER NOT NULL DEFAULT 0 CHECK (weekly_drops >= 0),
      week_key TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (clan_id, user_id),
      FOREIGN KEY (clan_id) REFERENCES clans(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS card_auctions (
      id TEXT PRIMARY KEY,
      card_code TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      start_price INTEGER NOT NULL CHECK (start_price >= 25),
      listing_fee_burned INTEGER NOT NULL DEFAULT 0 CHECK (listing_fee_burned >= 0),
      current_bid INTEGER NOT NULL DEFAULT 0 CHECK (current_bid >= 0),
      highest_bidder_id TEXT,
      bid_count INTEGER NOT NULL DEFAULT 0 CHECK (bid_count >= 0),
      overtime_count INTEGER NOT NULL DEFAULT 0 CHECK (overtime_count >= 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'expired', 'cancelled')),
      created_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      settled_at INTEGER,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE,
      FOREIGN KEY (seller_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS black_market_slots (
      id TEXT PRIMARY KEY,
      cycle_id TEXT NOT NULL,
      slot_letter TEXT NOT NULL CHECK (slot_letter IN ('A', 'B', 'C', 'D')),
      slot_label TEXT NOT NULL,
      character_id TEXT NOT NULL,
      stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
      print_number INTEGER NOT NULL CHECK (print_number >= 1),
      frame_preset_id TEXT,
      aura_preset_id TEXT,
      currency TEXT NOT NULL CHECK (currency IN ('gold', 'gems', 'ink_essence')),
      min_bid INTEGER NOT NULL CHECK (min_bid > 0),
      current_bid INTEGER NOT NULL DEFAULT 0 CHECK (current_bid >= 0),
      highest_bidder_id TEXT,
      bid_count INTEGER NOT NULL DEFAULT 0 CHECK (bid_count >= 0),
      overtime_count INTEGER NOT NULL DEFAULT 0 CHECK (overtime_count >= 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'expired')),
      minted_card_code TEXT,
      created_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      settled_at INTEGER,
      UNIQUE (cycle_id, slot_letter)
    );

    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target_user_id TEXT NOT NULL,
      details_json TEXT NOT NULL,
      reason TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS member_telemetry (
      user_id TEXT PRIMARY KEY,
      guild_id TEXT,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      locale TEXT,
      region_label TEXT,
      lat REAL,
      lng REAL,
      invite_code TEXT,
      inviter_id TEXT,
      is_in_guild INTEGER NOT NULL DEFAULT 1,
      joined_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guild_memberships (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      is_in_guild INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS user_privacy (
      user_id TEXT PRIMARY KEY,
      hide_inventory INTEGER NOT NULL DEFAULT 0 CHECK (hide_inventory IN (0, 1)),
      hide_collection INTEGER NOT NULL DEFAULT 0 CHECK (hide_collection IN (0, 1)),
      hide_profile INTEGER NOT NULL DEFAULT 0 CHECK (hide_profile IN (0, 1)),
      hide_wishlist INTEGER NOT NULL DEFAULT 0 CHECK (hide_wishlist IN (0, 1)),
      hide_album INTEGER NOT NULL DEFAULT 0 CHECK (hide_album IN (0, 1)),
      hide_leaderboard INTEGER NOT NULL DEFAULT 0 CHECK (hide_leaderboard IN (0, 1)),
      updated_at INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS guild_cursed_crown (
      guild_id TEXT PRIMARY KEY,
      holder_id TEXT,
      channel_id TEXT,
      claimed_at INTEGER NOT NULL DEFAULT 0,
      ends_at INTEGER NOT NULL DEFAULT 0,
      last_challenged_at INTEGER NOT NULL DEFAULT 0,
      steals_count INTEGER NOT NULL DEFAULT 0 CHECK (steals_count >= 0),
      defenses_count INTEGER NOT NULL DEFAULT 0 CHECK (defenses_count >= 0),
      reign_number INTEGER NOT NULL DEFAULT 1 CHECK (reign_number >= 1),
      last_winner_id TEXT,
      last_won_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS crown_challenge_cooldowns (
      guild_id TEXT NOT NULL,
      challenger_id TEXT NOT NULL,
      last_attempt_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, challenger_id)
    );

    CREATE TABLE IF NOT EXISTS guild_surge_progress (
      guild_id TEXT PRIMARY KEY,
      drops_since_surge INTEGER NOT NULL DEFAULT 0 CHECK (drops_since_surge >= 0),
      total_surges INTEGER NOT NULL DEFAULT 0 CHECK (total_surges >= 0),
      last_surge_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS active_surge_events (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT,
      character_id TEXT NOT NULL,
      print_number INTEGER NOT NULL CHECK (print_number >= 1),
      stars INTEGER NOT NULL DEFAULT 5,
      holder_id TEXT,
      snatch_count INTEGER NOT NULL DEFAULT 0 CHECK (snatch_count >= 0),
      snatchers_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'claimed', 'expired')),
      minted_card_code TEXT,
      started_at INTEGER NOT NULL,
      fuse_ends_at INTEGER NOT NULL,
      max_ends_at INTEGER NOT NULL,
      resolved_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_cursed_crown_holder ON guild_cursed_crown(holder_id, ends_at);
    CREATE INDEX IF NOT EXISTS idx_surge_events_status ON active_surge_events(status, fuse_ends_at ASC);

    CREATE INDEX IF NOT EXISTS idx_guild_memberships_guild ON guild_memberships(guild_id, is_in_guild);
    CREATE INDEX IF NOT EXISTS idx_member_telemetry_joined ON member_telemetry(joined_at DESC);
    CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log(created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_clan_members_user ON clan_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_card_auctions_status ON card_auctions(status, ends_at ASC);
    CREATE INDEX IF NOT EXISTS idx_card_auctions_card ON card_auctions(card_code, status);
    CREATE INDEX IF NOT EXISTS idx_black_market_status ON black_market_slots(status, ends_at ASC);
    CREATE INDEX IF NOT EXISTS idx_black_market_cycle ON black_market_slots(cycle_id, slot_letter);

    CREATE INDEX IF NOT EXISTS idx_relic_rolls_user ON frame_relic_rolls(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_guild_member_xp_rank ON guild_member_xp(guild_id, xp DESC, updated_at ASC);
    CREATE INDEX IF NOT EXISTS idx_duel_profiles_rating ON duel_profiles(rating DESC, wins DESC);
    CREATE INDEX IF NOT EXISTS idx_guild_raids_lookup ON guild_raids(guild_id, spawned_at DESC);
    CREATE INDEX IF NOT EXISTS idx_guild_raid_damage_rank ON guild_raid_damage(raid_id, total_damage DESC);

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
  if (!userCols.has("starter_claimed")) {
    db.exec(`ALTER TABLE users ADD COLUMN starter_claimed INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.has("event_title")) {
    db.exec(`ALTER TABLE users ADD COLUMN event_title TEXT`);
  }
  if (!userCols.has("profile_bio")) {
    db.exec(`ALTER TABLE users ADD COLUMN profile_bio TEXT`);
  }
  if (!userCols.has("profile_theme")) {
    db.exec(`ALTER TABLE users ADD COLUMN profile_theme TEXT NOT NULL DEFAULT 'crimson_mulberry'`);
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
  if (!cardCols.has("is_awakened")) {
    db.exec(`ALTER TABLE cards ADD COLUMN is_awakened INTEGER NOT NULL DEFAULT 0`);
  }
  if (!cardCols.has("awakened_tier")) {
    db.exec(`ALTER TABLE cards ADD COLUMN awakened_tier INTEGER NOT NULL DEFAULT 0`);
    db.exec(`UPDATE cards SET awakened_tier = 1 WHERE is_awakened = 1 AND awakened_tier = 0`);
  }
  if (!cardCols.has("awakened_title")) {
    db.exec(`ALTER TABLE cards ADD COLUMN awakened_title TEXT`);
  }
  if (!cardCols.has("awakened_at")) {
    db.exec(`ALTER TABLE cards ADD COLUMN awakened_at INTEGER`);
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

  const guildSettingsCols = new Set(
    (db.prepare(`PRAGMA table_info(guild_settings)`).all() as { name: string }[]).map(
      (c) => c.name
    )
  );
  if (!guildSettingsCols.has("backup_channel_id")) {
    db.exec(`ALTER TABLE guild_settings ADD COLUMN backup_channel_id TEXT`);
  }

  if (!userCols.has("forge_visited")) {
    db.exec(`ALTER TABLE users ADD COLUMN forge_visited INTEGER NOT NULL DEFAULT 0`);
  }

  // Safe migration for cumulative Clan Member Contribution Points (time-to-time activity & donations)
  const clanMemberCols = new Set(
    (db.prepare(`PRAGMA table_info(clan_members)`).all() as { name: string }[]).map((c) => c.name)
  );
  if (!clanMemberCols.has("total_contrib_pts")) {
    db.exec(`
      ALTER TABLE clan_members ADD COLUMN total_contrib_pts INTEGER NOT NULL DEFAULT 0;
      UPDATE clan_members
      SET total_contrib_pts = MAX(0, CAST(contributed_gold / 10 AS INTEGER) + contributed_ink * 5 + weekly_drops * 10);
    `);
  }

  // Safe migration for existing market_listings tables created before dual-currency Gold/Tickets support
  const marketCols = new Set(
    (db.prepare(`PRAGMA table_info(market_listings)`).all() as { name: string }[]).map((c) => c.name)
  );
  if (!marketCols.has("currency")) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE market_listings_v2 (
        id TEXT PRIMARY KEY,
        card_code TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'gold' CHECK (currency IN ('gold', 'tickets')),
        price_gold INTEGER NOT NULL DEFAULT 0 CHECK (price_gold >= 0),
        price_tickets INTEGER NOT NULL DEFAULT 0 CHECK (price_tickets >= 0),
        fee_burned INTEGER NOT NULL DEFAULT 0 CHECK (fee_burned >= 0),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'cancelled')),
        buyer_id TEXT,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE,
        FOREIGN KEY (seller_id) REFERENCES users(user_id) ON DELETE CASCADE
      );
      INSERT INTO market_listings_v2 (id, card_code, seller_id, currency, price_gold, price_tickets, fee_burned, status, buyer_id, created_at, resolved_at)
      SELECT id, card_code, seller_id, 'gold', price_gold, 0, 0, status, buyer_id, created_at, resolved_at FROM market_listings;
      DROP TABLE market_listings;
      ALTER TABLE market_listings_v2 RENAME TO market_listings;
      CREATE INDEX IF NOT EXISTS idx_market_status ON market_listings(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_market_card ON market_listings(card_code, status);
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  const telemetryCols = new Set(
    (db.prepare(`PRAGMA table_info(member_telemetry)`).all() as { name: string }[]).map((c) => c.name)
  );
  if (telemetryCols.size > 0 && !telemetryCols.has("is_in_guild")) {
    db.exec(`ALTER TABLE member_telemetry ADD COLUMN is_in_guild INTEGER NOT NULL DEFAULT 1`);
  }

  const duelChallengeTableSql =
    (
      db
        .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'duel_challenges'`)
        .get() as { sql?: string } | undefined
    )?.sql ?? "";
  if (duelChallengeTableSql && !duelChallengeTableSql.includes("'1v1'")) {
    const existingCols = new Set(
      (db.prepare(`PRAGMA table_info(duel_challenges)`).all() as { name: string }[]).map(
        (c) => c.name
      )
    );
    const hasWagerCols = existingCols.has("wager_currency") && existingCols.has("wager_amount");
    const migrateDuelTable = db.transaction(() => {
      db.exec(`
        CREATE TABLE duel_challenges_v2 (
          id TEXT PRIMARY KEY,
          challenger_id TEXT NOT NULL,
          opponent_id TEXT NOT NULL,
          channel_id TEXT,
          format TEXT NOT NULL CHECK (format IN ('1v1', '3v3', '5v5')),
          wager_currency TEXT,
          wager_amount INTEGER NOT NULL DEFAULT 0,
          challenger_card_code TEXT,
          opponent_card_code TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'declined', 'expired')),
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        INSERT INTO duel_challenges_v2
          (id, challenger_id, opponent_id, channel_id, format, wager_currency, wager_amount, status, created_at, expires_at)
        SELECT
          id, challenger_id, opponent_id, channel_id, format,
          ${hasWagerCols ? "wager_currency" : "NULL"},
          ${hasWagerCols ? "wager_amount" : "0"},
          status, created_at, expires_at
        FROM duel_challenges;
        DROP TABLE duel_challenges;
        ALTER TABLE duel_challenges_v2 RENAME TO duel_challenges;
      `);
    });
    migrateDuelTable();
  }

  const duelChallengeCols = new Set(
    (db.prepare(`PRAGMA table_info(duel_challenges)`).all() as { name: string }[]).map(
      (c) => c.name
    )
  );
  if (!duelChallengeCols.has("wager_currency")) {
    db.exec(`ALTER TABLE duel_challenges ADD COLUMN wager_currency TEXT`);
  }
  if (!duelChallengeCols.has("wager_amount")) {
    db.exec(`ALTER TABLE duel_challenges ADD COLUMN wager_amount INTEGER NOT NULL DEFAULT 0`);
  }
  if (!duelChallengeCols.has("challenger_card_code")) {
    db.exec(`ALTER TABLE duel_challenges ADD COLUMN challenger_card_code TEXT`);
  }
  if (!duelChallengeCols.has("opponent_card_code")) {
    db.exec(`ALTER TABLE duel_challenges ADD COLUMN opponent_card_code TEXT`);
  }

  const duelProfileCols = new Set(
    (db.prepare(`PRAGMA table_info(duel_profiles)`).all() as { name: string }[]).map(
      (c) => c.name
    )
  );
  if (!duelProfileCols.has("saved_team_json")) {
    db.exec(`ALTER TABLE duel_profiles ADD COLUMN saved_team_json TEXT NOT NULL DEFAULT '[]'`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS card_bounties (
      id TEXT PRIMARY KEY,
      poster_id TEXT NOT NULL,
      character_id TEXT NOT NULL,
      reward_gold INTEGER NOT NULL CHECK (reward_gold >= 100),
      max_print INTEGER,
      min_stars INTEGER NOT NULL DEFAULT 1 CHECK (min_stars >= 1 AND min_stars <= 5),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'cancelled', 'expired')),
      fulfilled_by TEXT,
      fulfilled_card_code TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      resolved_at INTEGER,
      FOREIGN KEY (poster_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_card_bounties_open_char
      ON card_bounties (status, character_id, reward_gold DESC);

    CREATE TABLE IF NOT EXISTS card_legacy (
      card_code TEXT PRIMARY KEY,
      duel_wins INTEGER NOT NULL DEFAULT 0 CHECK (duel_wins >= 0),
      duel_losses INTEGER NOT NULL DEFAULT 0 CHECK (duel_losses >= 0),
      duel_kos INTEGER NOT NULL DEFAULT 0 CHECK (duel_kos >= 0),
      duel_damage INTEGER NOT NULL DEFAULT 0 CHECK (duel_damage >= 0),
      raid_finishing_blows INTEGER NOT NULL DEFAULT 0 CHECK (raid_finishing_blows >= 0),
      steals_survived INTEGER NOT NULL DEFAULT 0 CHECK (steals_survived >= 0),
      was_stolen INTEGER NOT NULL DEFAULT 0 CHECK (was_stolen IN (0, 1)),
      trade_count INTEGER NOT NULL DEFAULT 0 CHECK (trade_count >= 0),
      highest_sale_gold INTEGER NOT NULL DEFAULT 0 CHECK (highest_sale_gold >= 0),
      autograph_text TEXT,
      autograph_by TEXT,
      autograph_at INTEGER,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS card_provenance_events (
      id TEXT PRIMARY KEY,
      card_code TEXT NOT NULL,
      event_type TEXT NOT NULL,
      actor_id TEXT,
      target_id TEXT,
      gold_amount INTEGER,
      note TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (card_code) REFERENCES cards(code) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_card_provenance_code
      ON card_provenance_events (card_code, created_at DESC);

    CREATE TABLE IF NOT EXISTS duel_wanted_bounties (
      user_id TEXT PRIMARY KEY,
      streak_count INTEGER NOT NULL DEFAULT 0 CHECK (streak_count >= 0),
      bounty_gold INTEGER NOT NULL DEFAULT 0 CHECK (bounty_gold >= 0),
      issued_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS morph_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      card_code TEXT NOT NULL,
      current_morph_id TEXT NOT NULL,
      rolls_used INTEGER NOT NULL DEFAULT 1,
      max_rolls INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_morph_sessions_user ON morph_sessions(user_id, status);

    CREATE TABLE IF NOT EXISTS card_sale_history (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL CHECK (source IN ('market', 'auction', 'black_market')),
      card_code TEXT NOT NULL,
      character_id TEXT NOT NULL,
      print_number INTEGER NOT NULL CHECK (print_number >= 1),
      stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
      price_gold INTEGER NOT NULL CHECK (price_gold >= 1),
      seller_id TEXT NOT NULL,
      buyer_id TEXT NOT NULL,
      sold_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_card_sale_history_char ON card_sale_history(character_id, sold_at DESC);
    CREATE INDEX IF NOT EXISTS idx_card_sale_history_sold ON card_sale_history(sold_at DESC);

    CREATE TABLE IF NOT EXISTS transfer_history (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('gift_card', 'gift_gold', 'gift_tickets', 'trade', 'market', 'auction')),
      from_user_id TEXT NOT NULL,
      to_user_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_transfer_history_from ON transfer_history(from_user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_transfer_history_to ON transfer_history(to_user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS weekly_event_scores (
      week_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      drops_count INTEGER NOT NULL DEFAULT 0 CHECK (drops_count >= 0),
      duel_wins INTEGER NOT NULL DEFAULT 0 CHECK (duel_wins >= 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (week_key, user_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_weekly_event_drops ON weekly_event_scores(week_key, drops_count DESC, updated_at ASC);
    CREATE INDEX IF NOT EXISTS idx_weekly_event_duels ON weekly_event_scores(week_key, duel_wins DESC, updated_at ASC);

    CREATE TABLE IF NOT EXISTS weekly_event_awards (
      week_key TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('drops', 'duels')),
      rank INTEGER NOT NULL CHECK (rank >= 1 AND rank <= 3),
      user_id TEXT NOT NULL,
      score INTEGER NOT NULL,
      gold_awarded INTEGER NOT NULL DEFAULT 0,
      tickets_awarded INTEGER NOT NULL DEFAULT 0,
      glass_stars_awarded INTEGER NOT NULL DEFAULT 0,
      title_awarded TEXT,
      awarded_at INTEGER NOT NULL,
      PRIMARY KEY (week_key, category, rank)
    );
    CREATE INDEX IF NOT EXISTS idx_weekly_event_awards_user ON weekly_event_awards(user_id, awarded_at DESC);

    CREATE TABLE IF NOT EXISTS user_titles (
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      source TEXT NOT NULL,
      unlocked_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, title),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_titles_user ON user_titles(user_id, unlocked_at DESC);

    CREATE TABLE IF NOT EXISTS user_profile_themes (
      user_id TEXT NOT NULL,
      theme_id TEXT NOT NULL,
      unlocked_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, theme_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS series_codex_claims (
      user_id TEXT NOT NULL,
      series_name TEXT NOT NULL,
      gold_awarded INTEGER NOT NULL DEFAULT 0,
      tickets_awarded INTEGER NOT NULL DEFAULT 0,
      glass_stars_awarded INTEGER NOT NULL DEFAULT 0,
      title_awarded TEXT,
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, series_name),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS giveaways (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL,
      guild_id TEXT,
      channel_id TEXT,
      message_id TEXT,
      prize_kind TEXT NOT NULL CHECK (prize_kind IN ('card', 'gold', 'tickets')),
      card_code TEXT,
      amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled', 'expired')),
      winner_id TEXT,
      created_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      resolved_at INTEGER,
      FOREIGN KEY (host_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_giveaways_status_ends ON giveaways(status, ends_at ASC);
    CREATE INDEX IF NOT EXISTS idx_giveaways_card ON giveaways(card_code, status);

    CREATE TABLE IF NOT EXISTS giveaway_entries (
      giveaway_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (giveaway_id, user_id),
      FOREIGN KEY (giveaway_id) REFERENCES giveaways(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS drop_parties (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      host_id TEXT NOT NULL,
      channel_id TEXT,
      started_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      FOREIGN KEY (host_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_drop_parties_guild_ends ON drop_parties(guild_id, ends_at DESC);

    CREATE TABLE IF NOT EXISTS guild_invite_joins (
      guild_id TEXT NOT NULL,
      joined_user_id TEXT NOT NULL,
      inviter_user_id TEXT,
      invite_code TEXT,
      account_created_at INTEGER,
      is_suspicious_alt INTEGER NOT NULL DEFAULT 0 CHECK (is_suspicious_alt IN (0, 1)),
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, joined_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_guild_invite_joins_inviter ON guild_invite_joins(guild_id, inviter_user_id, joined_at DESC);

    -- 30-Tier Collector Season Pass (kpass / /pass) — Zero Ticket Inflation (Cosmetics & Effort Fuel)
    CREATE TABLE IF NOT EXISTS season_pass_progress (
      season_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (season_key, user_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_season_pass_rank ON season_pass_progress(season_key, xp DESC, updated_at ASC);

    CREATE TABLE IF NOT EXISTS season_pass_claims (
      season_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      tier INTEGER NOT NULL CHECK (tier >= 1 AND tier <= 30),
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (season_key, user_id, tier),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    -- Effort-Driven Weekly Clan Wars (kclan war) — Zero Ticket Inflation
    CREATE TABLE IF NOT EXISTS clan_war_scores (
      week_key TEXT NOT NULL,
      clan_id TEXT NOT NULL,
      effort_pts INTEGER NOT NULL DEFAULT 0 CHECK (effort_pts >= 0),
      drop_pts INTEGER NOT NULL DEFAULT 0 CHECK (drop_pts >= 0),
      craft_pts INTEGER NOT NULL DEFAULT 0 CHECK (craft_pts >= 0),
      battle_pts INTEGER NOT NULL DEFAULT 0 CHECK (battle_pts >= 0),
      crown_pts INTEGER NOT NULL DEFAULT 0 CHECK (crown_pts >= 0),
      total_pts INTEGER NOT NULL DEFAULT 0 CHECK (total_pts >= 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (week_key, clan_id),
      FOREIGN KEY (clan_id) REFERENCES clans(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_clan_war_rank ON clan_war_scores(week_key, total_pts DESC, updated_at ASC);

    CREATE TABLE IF NOT EXISTS clan_war_member_contrib (
      week_key TEXT NOT NULL,
      clan_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      pts INTEGER NOT NULL DEFAULT 0 CHECK (pts >= 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (week_key, clan_id, user_id),
      FOREIGN KEY (clan_id) REFERENCES clans(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clan_war_settlements (
      week_key TEXT NOT NULL,
      rank INTEGER NOT NULL CHECK (rank >= 1 AND rank <= 3),
      clan_id TEXT NOT NULL,
      clan_tag TEXT NOT NULL,
      clan_name TEXT NOT NULL,
      total_pts INTEGER NOT NULL DEFAULT 0,
      gold_treasury INTEGER NOT NULL DEFAULT 0,
      ink_per_member INTEGER NOT NULL DEFAULT 0,
      glass_stars_per_member INTEGER NOT NULL DEFAULT 0,
      members_awarded INTEGER NOT NULL DEFAULT 0,
      settled_at INTEGER NOT NULL,
      PRIMARY KEY (week_key, rank)
    );
  `);

  // Backfill any historical completed Marketplace & Auction sales into card_sale_history (idempotent)
  db.exec(`
    INSERT OR IGNORE INTO card_sale_history
      (id, source, card_code, character_id, print_number, stars, price_gold, seller_id, buyer_id, sold_at)
    SELECT
      'mkt_' || ml.id,
      'market',
      ml.card_code,
      c.character_id,
      c.print_number,
      c.stars,
      ml.price_gold,
      ml.seller_id,
      COALESCE(ml.buyer_id, 'unknown'),
      COALESCE(ml.resolved_at, ml.created_at)
    FROM market_listings ml
    INNER JOIN cards c ON c.code = ml.card_code
    WHERE ml.status = 'sold' AND ml.price_gold >= 1;

    INSERT OR IGNORE INTO card_sale_history
      (id, source, card_code, character_id, print_number, stars, price_gold, seller_id, buyer_id, sold_at)
    SELECT
      'auc_' || ca.id,
      'auction',
      ca.card_code,
      c.character_id,
      c.print_number,
      c.stars,
      ca.current_bid,
      ca.seller_id,
      ca.highest_bidder_id,
      COALESCE(ca.settled_at, ca.ends_at)
    FROM card_auctions ca
    INNER JOIN cards c ON c.code = ca.card_code
    WHERE ca.status = 'settled' AND ca.highest_bidder_id IS NOT NULL AND ca.current_bid >= 1;
  `);

  migrateLegacyCharacterIds(db);

  return db;
}

/**
 * Automatically remaps retired duplicate AniList character IDs (e.g. sukuna_133701 -> sukuna,
 * tanjirou_kamado -> tanjiro) to their canonical IDs across all tables so owned cards never
 * fall back to CHARACTERS[0] (Satoru Gojo) and print numbers never collide.
 */
export function migrateLegacyCharacterIds(db: KageraDatabase): number {
  let totalMigratedCards = 0;
  const tx = db.transaction(() => {
    for (const [legacyId, canonicalId] of Object.entries(LEGACY_CHARACTER_ID_ALIASES)) {
      const legacyCards = db
        .prepare(
          `SELECT code, print_number FROM cards WHERE character_id = ? ORDER BY dropped_at ASC, rowid ASC`
        )
        .all(legacyId) as { code: string; print_number: number }[];

      const canonicalCards = db
        .prepare(`SELECT print_number FROM cards WHERE character_id = ?`)
        .all(canonicalId) as { print_number: number }[];

      const legacyCounter = db
        .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
        .get(legacyId) as { next_print: number } | undefined;
      const canonicalCounter = db
        .prepare(`SELECT next_print FROM character_print_counters WHERE character_id = ?`)
        .get(canonicalId) as { next_print: number } | undefined;

      if (legacyCards.length > 0) {
        const occupiedPrints = new Set<number>(canonicalCards.map((c) => c.print_number));
        let maxPrint = Math.max(
          canonicalCounter?.next_print ?? 0,
          ...canonicalCards.map((c) => c.print_number),
          0
        );

        const updateCard = db.prepare(
          `UPDATE cards SET character_id = ?, print_number = ? WHERE code = ?`
        );
        for (const row of legacyCards) {
          let assignedPrint = row.print_number;
          if (occupiedPrints.has(assignedPrint)) {
            maxPrint += 1;
            assignedPrint = maxPrint;
          } else if (assignedPrint > maxPrint) {
            maxPrint = assignedPrint;
          }
          occupiedPrints.add(assignedPrint);
          updateCard.run(canonicalId, assignedPrint, row.code);
          totalMigratedCards += 1;
        }

        const mergedNextPrint = Math.max(
          maxPrint,
          canonicalCounter?.next_print ?? 0,
          legacyCounter?.next_print ?? 0
        );
        db.prepare(
          `INSERT INTO character_print_counters (character_id, next_print) VALUES (?, ?)
           ON CONFLICT(character_id) DO UPDATE SET next_print = MAX(next_print, excluded.next_print)`
        ).run(canonicalId, mergedNextPrint);
      } else if (legacyCounter) {
        db.prepare(
          `INSERT INTO character_print_counters (character_id, next_print) VALUES (?, ?)
           ON CONFLICT(character_id) DO UPDATE SET next_print = MAX(next_print, excluded.next_print)`
        ).run(canonicalId, legacyCounter.next_print);
      }

      if (legacyCounter) {
        db.prepare(`DELETE FROM character_print_counters WHERE character_id = ?`).run(legacyId);
      }

      db.prepare(`UPDATE active_drop_slots SET character_id = ? WHERE character_id = ?`).run(
        canonicalId,
        legacyId
      );
      db.prepare(`UPDATE active_minigames SET character_id = ? WHERE character_id = ?`).run(
        canonicalId,
        legacyId
      );
      db.prepare(`UPDATE black_market_slots SET character_id = ? WHERE character_id = ?`).run(
        canonicalId,
        legacyId
      );
      db.prepare(`UPDATE guild_raids SET boss_character_id = ? WHERE boss_character_id = ?`).run(
        canonicalId,
        legacyId
      );
      db.prepare(`UPDATE card_sale_history SET character_id = ? WHERE character_id = ?`).run(
        canonicalId,
        legacyId
      );

      // Merge wishlists and roster_art safely without violating composite primary keys
      db.prepare(
        `INSERT OR IGNORE INTO user_wishlists (user_id, character_id)
         SELECT user_id, ? FROM user_wishlists WHERE character_id = ?`
      ).run(canonicalId, legacyId);
      db.prepare(`DELETE FROM user_wishlists WHERE character_id = ?`).run(legacyId);

      db.prepare(
        `INSERT OR IGNORE INTO roster_art (user_id, character_id, art_url, pan_y, zoom)
         SELECT user_id, ?, art_url, pan_y, zoom FROM roster_art WHERE character_id = ?`
      ).run(canonicalId, legacyId);
      db.prepare(`DELETE FROM roster_art WHERE character_id = ?`).run(legacyId);
    }
  });
  tx();
  if (totalMigratedCards > 0) {
    console.log(
      `[KAGERA Migration] Automatically remapped ${totalMigratedCards} legacy card(s) to canonical character IDs.`
    );
  }
  return totalMigratedCards;
}

let sharedDb: KageraDatabase | null = null;

export function getSharedKageraDatabase(): KageraDatabase {
  if (!sharedDb) {
    sharedDb = openKageraDatabase();
  }
  return sharedDb;
}

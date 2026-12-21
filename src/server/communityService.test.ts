import assert from "node:assert/strict";
import test from "node:test";
import { openKageraDatabase } from "./db";
import {
  ANNOUNCEMENT_STYLES,
  buildAnnouncementPayload,
  buildJoinLogEmbed,
  buildWelcomeEmbed,
  createJoinWelcomeDeduplicator,
  getGuildSettings,
  sanitizeAnnouncementImageUrl,
  shouldSuppressSystemJoinMessage,
  upsertGuildSettings,
} from "./communityService";
import {
  buildMissingPermissionsEmbed,
  buildWelcomeMessagePayload,
  handleWelcomeConfigUpdate,
  handleWelcomeStatusCommand,
  prepareAnnouncementCommand,
} from "./discordCommunityHandlers";
import {
  KAGERA_CATEGORY_BLUEPRINTS,
  KAGERA_ROLE_BLUEPRINTS,
  normalizeChannelSlug,
  normalizeDiscordNameKey,
} from "./serverOrganizer";
import {
  WELCOME_CARD_H,
  WELCOME_CARD_W,
  renderWelcomeCardPng,
} from "./welcomeCardRenderer";
import { renderPrivacyPolicyHtml, renderTermsOfServiceHtml } from "./legalPages";

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  assert.equal(buf[0], 0x89);
  assert.equal(buf[1], 0x50);
  assert.equal(buf[2], 0x4e);
  assert.equal(buf[3], 0x47);
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("guild_settings persists partial updates cleanly without wiping existing fields", () => {
  const db = openKageraDatabase(":memory:");
  const guildId = "1579637612216590439";

  const initial = getGuildSettings(db, guildId);
  assert.equal(initial.welcomeEnabled, true);
  assert.equal(initial.welcomeChannelId, null);
  assert.equal(initial.announcementChannelId, null);

  const first = upsertGuildSettings(
    db,
    guildId,
    {
      welcomeChannelId: "111",
      announcementChannelId: "222",
      autoRoleId: "333",
      dropPingRoleId: "444",
    },
    1000
  );
  assert.equal(first.welcomeChannelId, "111");
  assert.equal(first.announcementChannelId, "222");
  assert.equal(first.autoRoleId, "333");
  assert.equal(first.dropPingRoleId, "444");
  assert.equal(first.welcomeEnabled, true);

  // Partial update only toggles welcomeEnabled, preserving all channels & roles
  const toggled = upsertGuildSettings(db, guildId, { welcomeEnabled: false }, 2000);
  assert.equal(toggled.welcomeEnabled, false);
  assert.equal(toggled.welcomeChannelId, "111");
  assert.equal(toggled.announcementChannelId, "222");
  assert.equal(toggled.autoRoleId, "333");
  assert.equal(toggled.dropPingRoleId, "444");

  // Explicit null clears autoRoleId cleanly
  const cleared = upsertGuildSettings(db, guildId, { autoRoleId: null }, 3000);
  assert.equal(cleared.autoRoleId, null);
  assert.equal(cleared.welcomeChannelId, "111");

  db.close();
});

test("buildAnnouncementPayload formats all 5 KAGERA styles, expands \\n, and enforces safe allowedMentions", () => {
  for (const style of Object.keys(ANNOUNCEMENT_STYLES) as Array<keyof typeof ANNOUNCEMENT_STYLES>) {
    const built = buildAnnouncementPayload({
      title: "Season 2 Signature Frames",
      message: "Line one\\nLine two",
      style,
      authorTag: "KageraAdmin",
      guildName: "Kagera",
      now: 1_700_000_000_000,
    });
    const json = built.embed.toJSON();
    assert.equal(json.title, "Season 2 Signature Frames");
    assert.equal(json.description, "Line one\nLine two");
    assert.equal(json.color, ANNOUNCEMENT_STYLES[style].color);
    assert.equal(built.content, undefined);
    assert.deepEqual(built.allowedMentions, { parse: [] });
  }

  const dropPingBuilt = buildAnnouncementPayload({
    title: "5★ Event Live",
    message: "Drop now!",
    style: "event",
    pingMode: "drop_ping",
    dropPingRoleId: "999888777",
    authorTag: "Admin",
  });
  assert.equal(dropPingBuilt.content, "<@&999888777>");
  assert.deepEqual(dropPingBuilt.allowedMentions, { roles: ["999888777"] });

  const everyoneBuilt = buildAnnouncementPayload({
    title: "Major Update",
    message: "Check #updates",
    pingMode: "everyone",
    authorTag: "Admin",
  });
  assert.equal(everyoneBuilt.content, "@everyone");
  assert.deepEqual(everyoneBuilt.allowedMentions, { parse: ["everyone"] });

  assert.equal(sanitizeAnnouncementImageUrl("https://cdn.example.com/banner.png"), "https://cdn.example.com/banner.png");
  assert.equal(sanitizeAnnouncementImageUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeAnnouncementImageUrl("not-a-url"), null);
});

test("prepareAnnouncementCommand rejects malformed image_url and /welcome status & updates reflect DB state", () => {
  const db = openKageraDatabase(":memory:");
  const guildId = "1579637612216590439";

  const badImg = prepareAnnouncementCommand(db, {
    guildId,
    guildName: "Kagera",
    title: "Bad Banner",
    message: "Body",
    imageUrl: "ftp://example.com/file.png",
    authorTag: "Admin",
  });
  assert.equal(badImg.ok, false);

  const updated = handleWelcomeConfigUpdate(
    db,
    guildId,
    { welcomeChannelId: "12345", announcementChannelId: "67890" },
    "Updated"
  );
  assert.equal(updated.ephemeral, true);
  assert.match(updated.embed.toJSON().description ?? "", /<#12345>/);
  assert.match(updated.embed.toJSON().description ?? "", /<#67890>/);

  const status = handleWelcomeStatusCommand(db, guildId);
  assert.match(status.embed.toJSON().description ?? "", /\*\*Enabled\*\*/);
  assert.match(status.embed.toJSON().description ?? "", /<#12345>/);

  const missingEmbed = buildMissingPermissionsEmbed(["Manage Channels", "Manage Roles"]);
  assert.match(missingEmbed.toJSON().description ?? "", /Manage Channels, Manage Roles/);

  db.close();
});

test("renderWelcomeCardPng produces exact 1024x380 PNG banner and buildWelcomeMessagePayload pairs embed + attachment", async () => {
  const db = openKageraDatabase(":memory:");
  const guildId = "1579637612216590439";

  const png = await renderWelcomeCardPng({
    displayName: "Toji Fushiguro Very Long Collector Name",
    username: "toji_zenin",
    guildName: "Kagera",
    memberCount: 42,
    allowRemoteAvatar: false,
  });
  const dims = readPngDimensions(png);
  assert.equal(dims.width, WELCOME_CARD_W);
  assert.equal(dims.height, WELCOME_CARD_H);
  assert.ok(png.byteLength > 25_000);

  const payload = await buildWelcomeMessagePayload(db, {
    guildId,
    guildName: "Kagera",
    userId: "999888777666555444",
    displayName: "Gojo Satoru",
    username: "six_eyes",
    memberCount: 7,
    rulesChannelId: "111",
    arenaChannelId: "222",
    assignedRoleName: "Collector",
    allowRemoteAvatar: false,
  });
  assert.ok(payload.attachment);
  assert.equal(payload.attachment.filename, "kagera-welcome-poster.jpg");
  assert.equal(payload.embed.toJSON().image?.url, "attachment://kagera-welcome-poster.jpg");
  assert.match(payload.embed.toJSON().description ?? "", /Collector #7/);
  assert.match(payload.embed.toJSON().description ?? "", /@Collector/);

  const standaloneWelcome = buildWelcomeEmbed({
    userId: "123",
    displayName: "Test",
    guildName: "Kagera",
    memberCount: 1,
  });
  assert.match(standaloneWelcome.content, /<@123>/);

  const logEmbed = buildJoinLogEmbed({
    userId: "123",
    username: "tester",
    displayName: "Test",
    accountCreatedAtMs: 1_700_000_000_000,
    memberCount: 10,
    autoRoleStatus: "Granted @Collector",
    welcomeDelivered: true,
  });
  assert.match(logEmbed.toJSON().description ?? "", /Granted @Collector/);

  db.close();
});

test("serverOrganizer blueprints cover all 5 categories, 5 roles, and match existing Kagera channel names idempotently", () => {
  assert.equal(KAGERA_CATEGORY_BLUEPRINTS.length, 5);
  assert.equal(KAGERA_ROLE_BLUEPRINTS.length, 5);

  assert.equal(normalizeDiscordNameKey("✦ ── KAGERA ARENA ── ✦"), "kagera arena");
  assert.equal(normalizeDiscordNameKey("vc's"), "vc s");
  assert.equal(normalizeDiscordNameKey("CHANNELS"), "channels");
  assert.equal(normalizeChannelSlug("✦-welcome"), "welcome");
  assert.equal(normalizeChannelSlug("kagera-10"), "kagera-10");
  assert.equal(normalizeChannelSlug("rules-and-info"), "rules-and-info");
});

test("join welcome deduplicator prevents double welcomes and system join suppression protects #general", () => {
  const dedup = createJoinWelcomeDeduplicator(60_000);
  const guildA = "1579637612216590439";
  const user1 = "111222333";
  const user2 = "444555666";

  // First event claims the join; duplicate within TTL is ignored
  assert.equal(dedup.tryClaim(guildA, user1, 1_000), true);
  assert.equal(dedup.tryClaim(guildA, user1, 2_500), false);
  // Different user or guild is unaffected
  assert.equal(dedup.tryClaim(guildA, user2, 2_500), true);
  assert.equal(dedup.tryClaim("other-guild", user1, 2_500), true);
  // Expired entry can be claimed again
  assert.equal(dedup.tryClaim(guildA, user1, 61_001), true);
  // Releasing on send failure allows immediate fallback retry
  dedup.release(guildA, user1);
  assert.equal(dedup.tryClaim(guildA, user1, 61_002), true);

  // Suppress Discord's native join message when posted in #general after #welcome handled it
  assert.equal(
    shouldSuppressSystemJoinMessage({
      messageChannelId: "general-id",
      welcomeChannelId: "welcome-id",
      welcomeHandled: true,
    }),
    true
  );
  // Do NOT delete if the system message is already in #welcome or if welcome wasn't delivered
  assert.equal(
    shouldSuppressSystemJoinMessage({
      messageChannelId: "welcome-id",
      welcomeChannelId: "welcome-id",
      welcomeHandled: true,
    }),
    false
  );
  assert.equal(
    shouldSuppressSystemJoinMessage({
      messageChannelId: "general-id",
      welcomeChannelId: "welcome-id",
      welcomeHandled: false,
    }),
    false
  );
  assert.equal(
    shouldSuppressSystemJoinMessage({
      messageChannelId: "general-id",
      welcomeChannelId: null,
      welcomeHandled: true,
    }),
    false
  );

  // /welcome status surfaces runtime trigger mode and Discord system join warning
  const db = openKageraDatabase(":memory:");
  upsertGuildSettings(db, guildA, { welcomeChannelId: "welcome-id" });
  const status = handleWelcomeStatusCommand(db, guildA, {
    memberIntentActive: false,
    systemChannelId: "general-id",
    systemJoinMessagesEnabled: true,
  });
  const desc = status.embed.toJSON().description ?? "";
  assert.match(desc, /Fallback/);
  assert.match(desc, /<#general-id>/);
  db.close();
});

test("legal pages render complete standalone HTML for Terms of Service and Privacy Policy", () => {
  const tosHtml = renderTermsOfServiceHtml();
  const privacyHtml = renderPrivacyPolicyHtml();

  assert.match(tosHtml, /<!doctype html>/i);
  assert.match(tosHtml, /Terms of Service/);
  assert.match(tosHtml, /KAGERA/);
  assert.match(tosHtml, /discord\.gg\/VVhk25xuTs/);

  assert.match(privacyHtml, /<!doctype html>/i);
  assert.match(privacyHtml, /Privacy Policy/);
  assert.match(privacyHtml, /Data Retention &amp; Deletion Requests/);
  assert.match(privacyHtml, /discord\.gg\/VVhk25xuTs/);
});

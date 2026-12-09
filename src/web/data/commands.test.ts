import assert from "node:assert/strict";
import test from "node:test";
import {
  BOT_COMMANDS,
  BOT_COMMAND_CATEGORIES,
  filterBotCommands,
  findBotCommandByQuery,
  formatCommandAliases,
  formatCommandExample,
  formatCommandSyntax,
  resolveHelpCategoryQuery,
} from "./commands";

test("BOT_COMMANDS includes all core Karuta-style commands across all 4 categories", () => {
  const ids = new Set(BOT_COMMANDS.map((c) => c.id));
  for (const required of [
    "drop",
    "grab",
    "collection",
    "view",
    "burn",
    "lookup",
    "charinfo",
    "workerinfo",
    "userinfo",
    "inventory",
    "daily",
    "work",
    "minigame",
    "wishlist_add",
    "wishlist_remove",
    "wishlist_list",
    "cooldown",
    "reminders",
    "prefix",
    "help",
  ]) {
    assert.ok(ids.has(required), `Expected command ${required} in BOT_COMMANDS`);
  }

  for (const cat of BOT_COMMAND_CATEGORIES) {
    assert.ok(
      BOT_COMMANDS.some((c) => c.category === cat.id),
      `Expected at least one command in category ${cat.id}`
    );
  }
});

test("formatCommandSyntax, formatCommandAliases, and formatCommandExample adapt cleanly to custom prefixes", () => {
  const dropCmd = BOT_COMMANDS.find((c) => c.id === "drop")!;
  assert.equal(formatCommandSyntax(dropCmd, "k!"), "k!drop [pass]");
  assert.equal(formatCommandSyntax(dropCmd, "k"), "kdrop [pass]");
  assert.deepEqual(formatCommandAliases(dropCmd, "k"), ["kd"]);
  assert.equal(formatCommandExample(dropCmd, "k"), "kd");

  const grabCmd = BOT_COMMANDS.find((c) => c.id === "grab")!;
  assert.equal(formatCommandSyntax(grabCmd, "k!"), "Claim #1–#3 buttons");
  assert.deepEqual(formatCommandAliases(grabCmd, "k!"), []);
});

test("filterBotCommands and findBotCommandByQuery match aliases, slash names, and categories", () => {
  const remindMatches = filterBotCommands("all", "remind");
  assert.equal(remindMatches.length, 1);
  assert.equal(remindMatches[0].id, "reminders");

  const economyOnly = filterBotCommands("economy", "");
  assert.ok(economyOnly.every((c) => c.category === "economy"));
  assert.ok(economyOnly.some((c) => c.id === "work"));

  assert.equal(findBotCommandByQuery("k!rm")?.id, "reminders");
  assert.equal(findBotCommandByQuery("wi")?.id, "workerinfo");
  assert.equal(findBotCommandByQuery("/collection")?.id, "collection");
  assert.equal(findBotCommandByQuery("doesnotexist"), null);

  assert.equal(resolveHelpCategoryQuery("cards"), "cards");
  assert.equal(resolveHelpCategoryQuery("timers"), "utility");
  assert.equal(resolveHelpCategoryQuery("unknown"), null);
});

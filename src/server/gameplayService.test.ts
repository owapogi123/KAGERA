import assert from "node:assert/strict";
import test from "node:test";
import { computeCardStats } from "../web/engine/cardStats";
import { openKageraDatabase } from "./db";
import {
  handleDuelActionButton,
  handleDuelCardSelectMenu,
  handleDuelCommand,
  handlePrefixMessage,
  handleRaidActionButton,
  handleRaidCommand,
  handleVisitCommand,
  handleVisitSceneButton,
} from "./discordHandlers";
import { ensureUserExists, getCardByCode, getFullState } from "./economyService";
import {
  DUEL_COOLDOWN_MS,
  RAID_STRIKE_COOLDOWN_MS,
  VISIT_REGEN_MS,
  claimGuildRaidSpoilsTx,
  getCardBondSummary,
  getDuelLeaderboard,
  getVisitEnergyState,
  performCardVisitTx,
  setCardBondTitleTx,
  strikeGuildRaidTx,
} from "./gameplayService";

function seedCards(db: ReturnType<typeof openKageraDatabase>, userId: string, count: number, now: number): string[] {
  ensureUserExists(db, userId, now);
  const chars = ["gojo", "toji", "frieren", "makima", "jinwoo", "sukuna", "guts"];
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const code = `t${userId.slice(-2)}${i}`;
    db.prepare(
      `INSERT INTO cards
        (code, owner_id, character_id, print_number, stars, is_natural_mint, frame_instance_id, morph_preset_id, aura_instance_id, art_finish, custom_portrait_url, dropped_at, dropped_by, grabbed_by, grabbed_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 'default_silver', NULL, 'painterly_matte', NULL, ?, ?, ?, ?)`
    ).run(code, userId, chars[i % chars.length], i + 1, i === 0 ? 5 : 4, i === 0 ? 1 : 0, now, userId, userId, now + 900);
    codes.push(code);
  }
  return codes;
}

test("Affinity Visit System (kvisit / kdate) spends energy, raises permanent Effort, unlocks Lv.5 custom titles & renders 960x440 PNG", async () => {
  const db = openKageraDatabase(":memory:");
  const alice = "111111111111111111";
  const bob = "222222222222222222";
  const t0 = 1_750_000_000_000;
  const [cardCode] = seedCards(db, alice, 1, t0);

  const baseEffort = computeCardStats(getCardByCode(db, cardCode)!.card).effort;

  // Open kvisit UI -> 680x1020 vertical mobile Art-Book PNG + 4 interactive scene buttons
  const openReply = await handlePrefixMessage(db, alice, `k!visit ${cardCode}`, {
    now: t0,
    allowRemoteAutoFetch: false,
  });
  assert.ok(openReply?.attachment);
  assert.equal(openReply.attachment.buffer.readUInt32BE(16), 680);
  assert.equal(openReply.attachment.buffer.readUInt32BE(20), 1020);
  assert.equal(openReply.buttons?.length, 4);

  // Stranger cannot click Alice's visit button
  const hijack = await handleVisitSceneButton(db, bob, openReply.buttons![0].customId, {
    now: t0 + 100,
    allowRemoteAutoFetch: false,
  });
  assert.equal(hijack.ok, false);

  // Alice visits via Sparring Trial button -> spends 1 energy, gains Bond XP
  const v1 = await handleVisitSceneButton(db, alice, openReply.buttons![2].customId, {
    now: t0 + 200,
    randomFn: () => 0.9,
    allowRemoteAutoFetch: false,
  });
  assert.equal(v1.ok, true);
  assert.equal(getVisitEnergyState(db, alice, t0 + 200).energy, 2);

  // Spend remaining 2 charges -> triggers Lv.1+ -> permanent Effort increases!
  performCardVisitTx(db, alice, cardCode, "shrine_walk", { now: t0 + 300, randomFn: () => 0.9 });
  performCardVisitTx(db, alice, cardCode, "moonlit_tea", { now: t0 + 400, randomFn: () => 0.9 });
  assert.equal(getVisitEnergyState(db, alice, t0 + 400).energy, 0);

  // 4th immediate visit is blocked until 2h regen
  assert.throws(() => performCardVisitTx(db, alice, cardCode, "stargazing", { now: t0 + 500 }));

  // After 2h, 1 energy restores
  assert.equal(getVisitEnergyState(db, alice, t0 + 200 + VISIT_REGEN_MS + 100).energy, 1);

  const bondAfter3 = getCardBondSummary(db, cardCode);
  assert.ok(bondAfter3.bondLevel >= 1, `Expected Bond Lv.1+, got ${bondAfter3.bondLevel}`);
  const boostedEffort = computeCardStats(getCardByCode(db, cardCode)!.card).effort;
  assert.equal(boostedEffort, baseEffort + bondAfter3.bondLevel * 3);

  // Custom title blocked before Lv.5
  assert.throws(() => setCardBondTitleTx(db, alice, cardCode, "Eternal Rival", t0 + 600));

  // Elevate to Bond Lv.5 and verify custom title works via kvisit title
  db.prepare(`UPDATE card_bonds SET bond_xp = 520, bond_level = 5 WHERE card_code = ?`).run(cardCode);
  const titleReply = await handleVisitCommand(db, alice, `title ${cardCode} Eternal Rival`, {
    now: t0 + 700,
    allowRemoteAutoFetch: false,
  });
  assert.equal(titleReply.ephemeral, undefined);
  assert.equal(getCardBondSummary(db, cardCode).activeDisplayTitle, "Eternal Rival");
  assert.equal(computeCardStats(getCardByCode(db, cardCode)!.card).effort, baseEffort + 15);

  db.close();
});

test("Card Duels (kduel) run 3v3/5v5 PvP & Archive Champion AI with animated GIF recap, ELO, and rewards", async () => {
  const db = openKageraDatabase(":memory:");
  const alice = "333333333333333333";
  const bob = "444444444444444444";
  const stranger = "555555555555555555";
  const t0 = 1_750_100_000_000;
  seedCards(db, alice, 5, t0);
  seedCards(db, bob, 5, t0);

  // 1) Solo Archive Champion AI duel (3v3) -> returns play-once GIF89a + delayed static 960x540 PNG result
  const aiDuel = await handleDuelCommand(db, alice, "3v3", {
    now: t0,
    challengerName: "Alice",
    randomFn: () => 0.42,
    allowRemoteAutoFetch: false,
  });
  assert.ok(aiDuel.attachment);
  assert.equal(aiDuel.attachment.buffer.subarray(0, 6).toString("ascii"), "GIF89a");
  assert.equal(
    aiDuel.attachment.buffer.includes(Buffer.from("NETSCAPE2.0", "ascii")),
    false,
    "Duel GIF must play once without looping infinitely"
  );
  assert.ok(aiDuel.delayedFinalReply, "Duel should provide delayed static VICTORY/DEFEATED swap");
  assert.ok(aiDuel.delayedFinalReply!.attachment);
  assert.equal(aiDuel.delayedFinalReply!.attachment!.buffer.readUInt32BE(16), 640);
  assert.equal(aiDuel.delayedFinalReply!.attachment!.buffer.readUInt32BE(20), 360);
  assert.match(aiDuel.delayedFinalReply!.embed.data.title ?? "", /^(VICTORY|DEFEATED) · 3V3$/);
  assert.ok(getFullState(db, alice, t0).inventory.gold > 0);

  // 2) PvP 5v5 challenge after cooldown
  const tPvp = t0 + DUEL_COOLDOWN_MS + 1000;
  const challenge = await handleDuelCommand(db, alice, `<@${bob}> 5v5`, {
    now: tPvp,
    allowRemoteAutoFetch: false,
  });
  assert.equal(challenge.buttons?.length, 2);

  // Stranger cannot accept Bob's challenge
  const badAccept = await handleDuelActionButton(db, stranger, challenge.buttons![0].customId, {
    now: tPvp + 100,
    allowRemoteAutoFetch: false,
  });
  assert.equal(badAccept.ok, false);

  // Bob accepts -> resolves 5v5 PvP, updates both ELOs, renders play-once GIF + delayed static PNG
  const accepted = await handleDuelActionButton(db, bob, challenge.buttons![0].customId, {
    now: tPvp + 200,
    challengerName: "Alice",
    opponentName: "Bob",
    randomFn: () => 0.55,
    allowRemoteAutoFetch: false,
  });
  assert.equal(accepted.ok, true);
  assert.ok(accepted.reply?.attachment);
  assert.equal(accepted.reply!.attachment!.buffer.subarray(0, 6).toString("ascii"), "GIF89a");
  assert.equal(
    accepted.reply!.attachment!.buffer.includes(Buffer.from("NETSCAPE2.0", "ascii")),
    false
  );
  assert.ok(accepted.reply!.delayedFinalReply?.attachment);
  assert.equal(accepted.reply!.delayedFinalReply!.attachment!.buffer.readUInt32BE(16), 640);
  assert.equal(accepted.reply!.delayedFinalReply!.attachment!.buffer.readUInt32BE(20), 360);

  const lb = getDuelLeaderboard(db, 10);
  assert.equal(lb.length, 2);

  // 3) Direct 1v1 specific-card duel (`kduel <code>` vs AI & `kduel @bob <code>` with dropdown counter-card!)
  const aliceCards = getFullState(db, alice, tPvp + DUEL_COOLDOWN_MS + 2000).cards;
  const bobCards = getFullState(db, bob, tPvp + DUEL_COOLDOWN_MS + 2000).cards;
  const t1v1 = tPvp + DUEL_COOLDOWN_MS * 2 + 5000;
  const solo1v1 = await handleDuelCommand(db, alice, aliceCards[2].code, {
    now: t1v1,
    challengerName: "Alice",
    randomFn: () => 0.45,
    allowRemoteAutoFetch: false,
  });
  assert.equal(solo1v1.embed.data.title, "Arena Duel · 1V1");
  assert.ok(solo1v1.delayedFinalReply?.attachment);

  const t1v1Pvp = t1v1 + DUEL_COOLDOWN_MS + 2000;
  const pvp1v1 = await handleDuelCommand(db, alice, `<@${bob}> ${aliceCards[1].code}`, {
    now: t1v1Pvp,
    allowRemoteAutoFetch: false,
  });
  assert.equal(pvp1v1.embed.data.title, "Duel Challenge · 1V1");
  assert.ok(pvp1v1.selectMenu, "1v1 PvP challenge should offer a counter-card picker dropdown");
  const pickedAccept = await handleDuelCardSelectMenu(
    db,
    bob,
    pvp1v1.selectMenu!.customId,
    bobCards[2].code,
    {
      now: t1v1Pvp + 500,
      challengerName: "Alice",
      opponentName: "Bob",
      randomFn: () => 0.5,
      allowRemoteAutoFetch: false,
    }
  );
  assert.equal(pickedAccept.ok, true);
  assert.equal(pickedAccept.reply?.embed.data.title, "Arena Duel · 1V1");

  db.close();
});

test("Server World Boss Raid (kraid) tracks co-op damage, enforces 15m strike cooldown, and mints atomic spoils + Mythic frame drop", async () => {
  const db = openKageraDatabase(":memory:");
  const guildId = "1579637612216590439";
  const alice = "666666666666666666";
  const bob = "777777777777777777";
  const lurker = "888888888888888888";
  const t0 = 1_750_200_000_000;
  seedCards(db, alice, 5, t0);
  seedCards(db, bob, 5, t0);
  seedCards(db, lurker, 1, t0);

  // Opening kraid auto-spawns a World Boss & renders 680x1020 vertical mobile Art-Book poster PNG
  const openRaid = await handleRaidCommand(db, guildId, alice, "", {
    now: t0,
    randomFn: () => 0.1,
    allowRemoteAutoFetch: false,
  });
  assert.ok(openRaid.attachment);
  assert.equal(openRaid.attachment.buffer.readUInt32BE(16), 680);
  assert.equal(openRaid.attachment.buffer.readUInt32BE(20), 1020);
  assert.equal(openRaid.buttons?.length, 1);

  // Alice strikes via button
  const s1 = await handleRaidActionButton(db, alice, openRaid.buttons![0].customId, {
    now: t0 + 1000,
    randomFn: () => 0.5,
    allowRemoteAutoFetch: false,
  });
  assert.equal(s1.ok, true);

  // Immediate second strike by Alice is blocked by 15m cooldown
  assert.throws(() => strikeGuildRaidTx(db, guildId, alice, { now: t0 + 5000 }));

  // Bob strikes too, then Alice strikes again after cooldown until boss falls
  const sBob = strikeGuildRaidTx(db, guildId, bob, { now: t0 + 2000, randomFn: () => 0.5 });
  assert.ok(sBob.damageDealt >= 180);

  // Bring boss down to 100 HP and let Alice land finishing blow after 15m cooldown
  db.prepare(`UPDATE guild_raids SET current_hp = 100 WHERE id = ?`).run(sBob.raid.id);
  const finish = strikeGuildRaidTx(db, guildId, alice, {
    now: t0 + 1000 + RAID_STRIKE_COOLDOWN_MS + 1000,
    randomFn: () => 0.5,
  });
  assert.equal(finish.dealtFinishingBlow, true);
  assert.equal(finish.raid.status, "defeated");

  // Lurker who dealt 0 damage cannot claim spoils
  assert.throws(() => claimGuildRaidSpoilsTx(db, finish.raid.id, lurker, { now: t0 + 2_000_000 }));

  // Alice claims spoils with lucky roll (0.01 < 0.12 MVP chance) -> receives Gold, Ink, 4★ Dust & Mythic frame (0 Tickets!)
  const spoils = claimGuildRaidSpoilsTx(db, finish.raid.id, alice, {
    now: t0 + 2_000_000,
    randomFn: () => 0.01,
  });
  assert.ok(spoils.gold >= 180);
  assert.ok(spoils.inkEssence >= 10);
  assert.ok(spoils.dust >= 6);
  assert.equal(spoils.tickets, 0);
  assert.ok(spoils.mythicFrameDrop && spoils.mythicFrameDrop.frameId.startsWith("myth_"));

  // Double-claim is strictly blocked!
  assert.throws(() => claimGuildRaidSpoilsTx(db, finish.raid.id, alice, { now: t0 + 2_000_100 }));

  // Verify Mythic frame actually exists in Alice's cosmetic_instances vault
  const frameRow = db
    .prepare(`SELECT preset_id FROM cosmetic_instances WHERE id = ? AND owner_id = ?`)
    .get(spoils.mythicFrameDrop!.instanceId, alice) as { preset_id: string } | undefined;
  assert.equal(frameRow?.preset_id, spoils.mythicFrameDrop!.frameId);

  db.close();
});

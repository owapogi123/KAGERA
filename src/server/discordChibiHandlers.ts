import { EmbedBuilder } from "discord.js";
import type { KageraDatabase } from "./db";
import type {
  DiscordButtonSpec,
  DiscordCommandReply,
  DiscordInteractiveButtonResult,
  DiscordSelectMenuResult,
  DiscordSelectMenuSpec,
} from "./discordHandlers";
import { EconomyError } from "./economyService";
import {
  CHIBI_ROSTER,
  type ChibiEmote,
  type ChibiId,
  MAX_CHIBI_SPEECH_LEN,
  type RoamingChibiAction,
  type RoamingChibiSpawnRecord,
  createRoamingChibiSpawnTx,
  getChibiDef,
  interactWithRoamingChibiTx,
  joinOrUpdatePlazaMemberTx,
  leavePlazaMemberTx,
  listActivePlazaMembers,
  matchChibiByQuery,
} from "./chibiPlazaService";
import {
  renderChibiPlazaGif,
  renderRoamingChibiGif,
} from "./chibiPlazaRenderer";

export const CHIBI_PLAZA_BUTTON_PREFIX = "kgr_chibi";
export const CHIBI_SELECT_PREFIX = "kgr_chibi_pick";
export const ROAMING_CHIBI_BUTTON_PREFIX = "kgr_roam";

const COLOR_PLAZA = 0xd9383a;
const COLOR_GOLD = 0xe6c267;
const COLOR_MINT = 0x52d6a0;
const COLOR_ERROR = 0xc92a2a;

function buildPlazaButtonRows(guildId: string): DiscordButtonSpec[][] {
  return [
    [
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:join`,
        label: "🚶 Join / Stroll",
        disabled: false,
        style: "primary",
      },
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:wave`,
        label: "👋 Wave",
        disabled: false,
        style: "secondary",
      },
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:heart`,
        label: "💖 Heart",
        disabled: false,
        style: "secondary",
      },
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:snack`,
        label: "🍡 Snack",
        disabled: false,
        style: "secondary",
      },
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:sleep`,
        label: "💤 Nap",
        disabled: false,
        style: "secondary",
      },
    ],
    [
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:switch`,
        label: "🎭 Switch Chibi",
        disabled: false,
        style: "secondary",
      },
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:music`,
        label: "🎵 Vibe",
        disabled: false,
        style: "secondary",
      },
      {
        customId: `${CHIBI_PLAZA_BUTTON_PREFIX}:${guildId}:leave`,
        label: "Leave",
        disabled: false,
        style: "danger",
      },
    ],
  ];
}

export async function buildChibiPlazaStageReply(
  db: KageraDatabase,
  options: {
    guildId: string;
    guildName: string;
    statusNote?: string;
    now?: number;
  }
): Promise<DiscordCommandReply> {
  const now = options.now ?? Date.now();
  const members = listActivePlazaMembers(db, options.guildId, now);
  const gifBuffer = await renderChibiPlazaGif({
    guildName: options.guildName,
    members,
  });
  const filename = `kagera-chibi-plaza-${now % 100_000}.gif`;

  const residentSummary =
    members.length === 0
      ? "*The veranda is quiet — click **Join / Stroll** to spawn your chibi live!*"
      : members
          .map((m) => {
            const def = getChibiDef(m.chibiId);
            return `**${m.displayName}** *(${def.shortName})*`;
          })
          .join(" · ");

  const descParts = [residentSummary];
  if (options.statusNote) {
    descParts.push(`*${options.statusNote}*`);
  }

  const embed = new EmbedBuilder()
    .setColor(COLOR_PLAZA)
    .setTitle(`KAGERA Chibi Plaza · ${members.length}/8`)
    .setDescription(descParts.join("\n"))
    .setImage(`attachment://${filename}`)
    .setFooter({ text: "Use the buttons below or kchibi say <msg> to talk in the plaza" });

  return {
    embed,
    attachment: { buffer: gifBuffer, filename },
    buttonRows: buildPlazaButtonRows(options.guildId),
    isPlazaStage: true,
  };
}

export function buildChibiPickerReply(guildId: string, userId: string): DiscordCommandReply {
  const selectMenu: DiscordSelectMenuSpec = {
    customId: `${CHIBI_SELECT_PREFIX}:${guildId}:${userId}`,
    placeholder: "Pick your chibi character...",
    options: CHIBI_ROSTER.map((c) => ({
      label: c.name,
      value: c.id,
      description: c.series,
    })),
  };

  return {
    ephemeral: true,
    embed: new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle("Choose Your Chibi")
      .setDescription("Pick any character below to spawn or switch on the live Chibi Plaza."),
    selectMenu,
  };
}

export async function handleChibiCommand(
  db: KageraDatabase,
  options: {
    guildId: string;
    guildName: string;
    userId: string;
    displayName: string;
    rawArgs?: string;
    channelId?: string | null;
    isAdmin?: boolean;
    now?: number;
    randomFn?: () => number;
  }
): Promise<DiscordCommandReply & { spawnedRoaming?: RoamingChibiSpawnRecord; isPlazaUpdate?: boolean }> {
  const now = options.now ?? Date.now();
  const trimmed = (options.rawArgs ?? "").trim();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const sub = (tokens[0] ?? "").toLowerCase();
  const rest = tokens.slice(1).join(" ").trim();

  if (sub === "leave" || sub === "exit") {
    const left = leavePlazaMemberTx(db, options.guildId, options.userId);
    const stage = await buildChibiPlazaStageReply(db, {
      guildId: options.guildId,
      guildName: options.guildName,
      statusNote: left ? `${options.displayName} stepped out of the plaza.` : undefined,
      now,
    });
    return { ...stage, isPlazaUpdate: true };
  }

  if (sub === "say" || sub === "talk" || sub === "chat") {
    if (!rest) {
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setTitle("Chibi Speech")
          .setDescription(`Use \`kchibi say <short message>\` (up to ${MAX_CHIBI_SPEECH_LEN} characters).`),
      };
    }
    const res = joinOrUpdatePlazaMemberTx(db, {
      guildId: options.guildId,
      userId: options.userId,
      displayName: options.displayName,
      emote: "wave",
      speech: rest,
      now,
      randomFn: options.randomFn,
    });
    const stage = await buildChibiPlazaStageReply(db, {
      guildId: options.guildId,
      guildName: options.guildName,
      statusNote: `${res.member.displayName} said: “${res.member.speech}”`,
      now,
    });
    return { ...stage, isPlazaUpdate: true };
  }

  if (sub === "switch" || sub === "pick" || sub === "set" || sub === "char") {
    if (!rest) {
      return buildChibiPickerReply(options.guildId, options.userId);
    }
    const matched = matchChibiByQuery(rest);
    if (!matched) {
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setTitle("Chibi Not Found")
          .setDescription(
            `Available chibis: ${CHIBI_ROSTER.map((c) => `\`${c.shortName}\``).join(", ")}.`
          ),
      };
    }
    const res = joinOrUpdatePlazaMemberTx(db, {
      guildId: options.guildId,
      userId: options.userId,
      displayName: options.displayName,
      chibiId: matched.id,
      emote: "wave",
      stroll: true,
      now,
      randomFn: options.randomFn,
    });
    const stage = await buildChibiPlazaStageReply(db, {
      guildId: options.guildId,
      guildName: options.guildName,
      statusNote: `${res.member.displayName} switched to **${matched.name}**!`,
      now,
    });
    return { ...stage, isPlazaUpdate: true };
  }

  if (sub === "roam" || sub === "spawn" || sub === "wander") {
    if (!options.isAdmin) {
      return {
        ephemeral: true,
        embed: new EmbedBuilder()
          .setColor(COLOR_ERROR)
          .setTitle("Server Staff Only")
          .setDescription("Only server admins (**Manage Server**) can manually summon a roaming chibi."),
      };
    }
    const matched = rest ? matchChibiByQuery(rest) : null;
    const spawn = createRoamingChibiSpawnTx(db, {
      guildId: options.guildId,
      channelId: options.channelId ?? "unknown",
      chibiId: matched?.id ?? null,
      now,
      randomFn: options.randomFn,
    });
    const reply = await buildRoamingChibiReply(spawn);
    return { ...reply, roamingSpawnId: spawn.id, spawnedRoaming: spawn };
  }

  if (sub === "join" || sub === "stroll" || sub === "walk") {
    const matched = rest ? matchChibiByQuery(rest) : null;
    const res = joinOrUpdatePlazaMemberTx(db, {
      guildId: options.guildId,
      userId: options.userId,
      displayName: options.displayName,
      chibiId: matched?.id ?? null,
      emote: "wave",
      stroll: true,
      now,
      randomFn: options.randomFn,
    });
    const def = getChibiDef(res.member.chibiId);
    const stage = await buildChibiPlazaStageReply(db, {
      guildId: options.guildId,
      guildName: options.guildName,
      statusNote: `${res.member.displayName} stepped in as **${def.shortName}**!`,
      now,
    });
    return { ...stage, isPlazaUpdate: true };
  }

  // Shorthand: `kchibi jinx` or `kchibi gojo` switches/joins directly!
  if (sub) {
    const directMatch = matchChibiByQuery(trimmed);
    if (directMatch) {
      const res = joinOrUpdatePlazaMemberTx(db, {
        guildId: options.guildId,
        userId: options.userId,
        displayName: options.displayName,
        chibiId: directMatch.id,
        emote: "wave",
        stroll: true,
        now,
        randomFn: options.randomFn,
      });
      const stage = await buildChibiPlazaStageReply(db, {
        guildId: options.guildId,
        guildName: options.guildName,
        statusNote: `${res.member.displayName} stepped in as **${directMatch.name}**!`,
        now,
      });
      return { ...stage, isPlazaUpdate: true };
    }
  }

  // Default: view live Chibi Plaza
  return buildChibiPlazaStageReply(db, {
    guildId: options.guildId,
    guildName: options.guildName,
    now,
  });
}

export async function handleChibiPlazaButton(
  db: KageraDatabase,
  options: {
    clickingUserId: string;
    displayName: string;
    guildName: string;
    customId: string;
    now?: number;
    randomFn?: () => number;
  }
): Promise<DiscordInteractiveButtonResult & { openPickerReply?: DiscordCommandReply }> {
  const parts = options.customId.split(":");
  if (parts.length !== 3 || parts[0] !== CHIBI_PLAZA_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Chibi Plaza button." };
  }
  const [, guildId, action] = parts;
  const now = options.now ?? Date.now();

  if (action === "switch") {
    return {
      ok: true,
      openPickerReply: buildChibiPickerReply(guildId, options.clickingUserId),
    };
  }

  if (action === "leave") {
    const left = leavePlazaMemberTx(db, guildId, options.clickingUserId);
    if (!left) {
      return { ok: false, ephemeralMessage: "You're not currently strolling in the Chibi Plaza." };
    }
    const reply = await buildChibiPlazaStageReply(db, {
      guildId,
      guildName: options.guildName,
      statusNote: `${options.displayName} waved goodbye and left the plaza.`,
      now,
    });
    return { ok: true, reply };
  }

  const emoteActions: Record<string, { emote: ChibiEmote; note: string; stroll: boolean }> = {
    join: { emote: "wave", note: "strolled onto the veranda!", stroll: true },
    wave: { emote: "wave", note: "waved to everyone!", stroll: false },
    heart: { emote: "heart", note: "sent hearts!", stroll: false },
    snack: { emote: "snack", note: "shared dango snacks!", stroll: false },
    sleep: { emote: "sleep", note: "curled up for a nap...", stroll: false },
    music: { emote: "music", note: "started vibing!", stroll: true },
  };

  const spec = emoteActions[action];
  if (!spec) {
    return { ok: false, ephemeralMessage: "Unknown Chibi Plaza action." };
  }

  const res = joinOrUpdatePlazaMemberTx(db, {
    guildId,
    userId: options.clickingUserId,
    displayName: options.displayName,
    emote: spec.emote,
    stroll: spec.stroll,
    now,
    randomFn: options.randomFn,
  });
  const def = getChibiDef(res.member.chibiId);
  const reply = await buildChibiPlazaStageReply(db, {
    guildId,
    guildName: options.guildName,
    statusNote: `${res.member.displayName} (${def.shortName}) ${spec.note}`,
    now,
  });
  return { ok: true, reply };
}

export async function handleChibiSelectMenu(
  db: KageraDatabase,
  options: {
    clickingUserId: string;
    displayName: string;
    guildName: string;
    customId: string;
    selectedChibiId: string;
    now?: number;
    randomFn?: () => number;
  }
): Promise<DiscordSelectMenuResult & { updatedStageReply?: DiscordCommandReply; guildId?: string }> {
  const parts = options.customId.split(":");
  if (parts.length !== 3 || parts[0] !== CHIBI_SELECT_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid Chibi picker." };
  }
  const [, guildId, ownerId] = parts;
  if (ownerId !== options.clickingUserId) {
    return { ok: false, ephemeralMessage: "Click Switch Chibi on the plaza to open your own picker." };
  }
  const matched = matchChibiByQuery(options.selectedChibiId);
  if (!matched) {
    return { ok: false, ephemeralMessage: "Selected chibi not found." };
  }

  const now = options.now ?? Date.now();
  joinOrUpdatePlazaMemberTx(db, {
    guildId,
    userId: options.clickingUserId,
    displayName: options.displayName,
    chibiId: matched.id as ChibiId,
    emote: "wave",
    stroll: true,
    now,
    randomFn: options.randomFn,
  });

  const updatedStageReply = await buildChibiPlazaStageReply(db, {
    guildId,
    guildName: options.guildName,
    statusNote: `${options.displayName} switched to **${matched.name}**!`,
    now,
  });

  return {
    ok: true,
    guildId,
    updatedStageReply,
    embed: new EmbedBuilder()
      .setColor(COLOR_MINT)
      .setTitle(`Switched to Chibi ${matched.name}`)
      .setDescription(`Your chibi is now strolling in the **KAGERA Chibi Plaza**!`),
  };
}

// ===========================================================================
// ROAMING CHIBI ENCOUNTERS ACROSS CHANNELS
// ===========================================================================

function buildRoamingButtons(spawn: RoamingChibiSpawnRecord): DiscordButtonSpec[] {
  const disabled = spawn.status !== "active";
  return [
    {
      customId: `${ROAMING_CHIBI_BUTTON_PREFIX}:${spawn.id}:pat`,
      label: spawn.patsCount > 0 ? `🤚 Headpat (${spawn.patsCount})` : "🤚 Headpat",
      disabled,
      style: "primary",
    },
    {
      customId: `${ROAMING_CHIBI_BUTTON_PREFIX}:${spawn.id}:snack`,
      label: spawn.snacksCount > 0 ? `🍡 Give Snack (${spawn.snacksCount})` : "🍡 Give Snack",
      disabled,
      style: "success",
    },
    {
      customId: `${ROAMING_CHIBI_BUTTON_PREFIX}:${spawn.id}:hi`,
      label: spawn.hiCount > 0 ? `👋 Say Hi (${spawn.hiCount})` : "👋 Say Hi",
      disabled,
      style: "secondary",
    },
  ];
}

export async function buildRoamingChibiReply(
  spawn: RoamingChibiSpawnRecord,
  options: { includeGif?: boolean } = {}
): Promise<DiscordCommandReply> {
  const def = getChibiDef(spawn.chibiId);
  const departed = spawn.status !== "active";
  const expiresSec = Math.floor(spawn.expiresAt / 1000);
  const includeGif = options.includeGif !== false && !departed;

  let attachment: { buffer: Buffer; filename: string } | undefined;
  const filename = `kagera-roam-${spawn.chibiId}-${spawn.id}.gif`;
  if (includeGif) {
    const gifBuffer = await renderRoamingChibiGif({
      chibiId: spawn.chibiId,
      quote: spawn.quote,
      mood: spawn.mood,
    });
    attachment = { buffer: gifBuffer, filename };
  }

  const totalVisitors = spawn.interactorIds.length;
  const embed = new EmbedBuilder()
    .setColor(departed ? 0x4b5563 : COLOR_GOLD)
    .setTitle(
      departed
        ? `Chibi ${def.shortName} Wandered Off`
        : `A Chibi ${def.name} Wandered In!`
    )
    .setDescription(
      departed
        ? `Chibi **${def.name}** waved goodbye after greeting **${totalVisitors}** collector${totalVisitors === 1 ? "" : "s"} and wandered to another channel.`
        : `“${spawn.quote}”\n*Wanders off <t:${expiresSec}:R> · Interact for Gold${def.cardCharacterId ? " & Bond XP" : ""}!*`
    )
    .setFooter({
      text: `${def.series} · ${spawn.patsCount} pats · ${spawn.snacksCount} snacks · ${spawn.hiCount} greetings`,
    });

  if (attachment) {
    embed.setImage(`attachment://${filename}`);
  }

  return {
    embed,
    attachment,
    buttons: buildRoamingButtons(spawn),
  };
}

export function handleRoamingChibiButton(
  db: KageraDatabase,
  clickingUserId: string,
  customId: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): {
  ok: boolean;
  ephemeralMessage: string;
  updatedEmbed?: EmbedBuilder;
  updatedButtons?: DiscordButtonSpec[];
} {
  const parts = customId.split(":");
  if (parts.length !== 3 || parts[0] !== ROAMING_CHIBI_BUTTON_PREFIX) {
    return { ok: false, ephemeralMessage: "Invalid roaming chibi button." };
  }
  const [, spawnId, rawAction] = parts;
  if (rawAction !== "pat" && rawAction !== "snack" && rawAction !== "hi") {
    return { ok: false, ephemeralMessage: "Unknown chibi interaction." };
  }

  try {
    const res = interactWithRoamingChibiTx(
      db,
      spawnId,
      clickingUserId,
      rawAction as RoamingChibiAction,
      now,
      randomFn
    );
    const def = res.chibi;
    const expiresSec = Math.floor(res.spawn.expiresAt / 1000);
    const bondNote =
      res.bondCardCode && res.bondXpAwarded > 0
        ? ` · **+${res.bondXpAwarded} Bond XP** on \`[${res.bondCardCode}]\``
        : "";

    const updatedEmbed = new EmbedBuilder()
      .setColor(COLOR_GOLD)
      .setTitle(`A Chibi ${def.name} Wandered In!`)
      .setDescription(
        `“${res.spawn.quote}”\n*Wanders off <t:${expiresSec}:R> · Interact for Gold & Bond XP!*`
      )
      .setImage(`attachment://kagera-roam-${res.spawn.chibiId}-${res.spawn.id}.gif`)
      .setFooter({
        text: `${def.series} · ${res.spawn.patsCount} pats · ${res.spawn.snacksCount} snacks · ${res.spawn.hiCount} greetings`,
      });

    return {
      ok: true,
      ephemeralMessage: `**Chibi ${def.shortName}:** “${res.replyQuote}”\nReward: **+${res.goldAwarded} Gold**${bondNote}`,
      updatedEmbed,
      updatedButtons: buildRoamingButtons(res.spawn),
    };
  } catch (err) {
    if (err instanceof EconomyError) {
      return { ok: false, ephemeralMessage: err.message };
    }
    throw err;
  }
}

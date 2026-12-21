export const DEFAULT_DISCORD_CLIENT_ID = "1579637688133230674";

/**
 * Minimal-privilege Discord permission bitfield for KAGERA:
 * ViewChannel (1024) + SendMessages (2048) + SendMessagesInThreads (274877906944)
 * + EmbedLinks (16384) + AttachFiles (32768) + ReadMessageHistory (65536)
 * + UseExternalEmojis (262144) + AddReactions (64) = 274878286912
 */
export const KAGERA_BOT_PERMISSIONS = "274878286912";

export const DEFAULT_DISCORD_SERVER_INVITE = "https://discord.gg/VVhk25xuTs";

export function buildDiscordBotInviteUrl(clientId: string): string {
  const cleanId = clientId.trim();
  const params = new URLSearchParams({
    client_id: cleanId,
    permissions: KAGERA_BOT_PERMISSIONS,
    integration_type: "0",
    scope: "bot applications.commands",
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export const DEFAULT_BOT_INVITE_URL = buildDiscordBotInviteUrl(
  DEFAULT_DISCORD_CLIENT_ID
);

import dns from "node:dns";
import net from "node:net";

export const DEFAULT_DISCORD_CONNECT_TIMEOUT_MS = 30_000;
export const DEFAULT_DISCORD_REST_RETRIES = 5;
export const DEFAULT_DISCORD_LOGIN_MAX_ATTEMPTS = 5;

const TRANSIENT_NETWORK_CODES = new Set([
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_CLOSED",
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "ERR_SOCKET_CONNECTION_TIMEOUT",
]);

const NON_RETRYABLE_AUTH_CODES = new Set([
  "TokenInvalid",
  "DisallowedIntents",
  "ShardingInvalid",
  "InvalidToken",
]);

export interface DiscordNetworkConfig {
  connectTimeoutMs: number;
  restRetries: number;
  ipv4Only: boolean;
  proxyUrl: string | null;
}

interface UndiciLikeModule {
  Agent?: new (opts: Record<string, unknown>) => unknown;
  ProxyAgent?: new (opts: Record<string, unknown>) => unknown;
  setGlobalDispatcher?: (dispatcher: unknown) => void;
}

export function resolveDiscordNetworkConfig(
  env: NodeJS.ProcessEnv = process.env
): DiscordNetworkConfig {
  const rawTimeout = Number(env.DISCORD_CONNECT_TIMEOUT_MS);
  const connectTimeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 5_000 && rawTimeout <= 120_000
      ? Math.floor(rawTimeout)
      : DEFAULT_DISCORD_CONNECT_TIMEOUT_MS;

  const ipv4Only = env.DISCORD_IPV6?.trim().toLowerCase() !== "true";
  const proxyUrl =
    env.DISCORD_PROXY_URL?.trim() ||
    env.HTTPS_PROXY?.trim() ||
    env.https_proxy?.trim() ||
    env.HTTP_PROXY?.trim() ||
    env.http_proxy?.trim() ||
    null;

  return {
    connectTimeoutMs,
    restRetries: DEFAULT_DISCORD_REST_RETRIES,
    ipv4Only,
    proxyUrl,
  };
}

/**
 * Forces IPv4-first DNS resolution and disables Node's Happy Eyeballs autoSelectFamily loop
 * by default, preventing the common Windows/ISP `UND_ERR_CONNECT_TIMEOUT` hang on discord.com:443.
 */
export function configureDiscordNetworkDefaults(
  config: DiscordNetworkConfig = resolveDiscordNetworkConfig()
): void {
  if (typeof dns.setDefaultResultOrder === "function") {
    dns.setDefaultResultOrder(config.ipv4Only ? "ipv4first" : "verbatim");
  }
  const netWithDefaults = net as typeof net & {
    setDefaultAutoSelectFamily?: (value: boolean) => void;
    setDefaultAutoSelectFamilyAttemptTimeout?: (value: number) => void;
  };
  if (typeof netWithDefaults.setDefaultAutoSelectFamily === "function") {
    netWithDefaults.setDefaultAutoSelectFamily(!config.ipv4Only);
  }
  if (!config.ipv4Only && typeof netWithDefaults.setDefaultAutoSelectFamilyAttemptTimeout === "function") {
    netWithDefaults.setDefaultAutoSelectFamilyAttemptTimeout(5_000);
  }
}

/**
 * Builds an undici Agent (or ProxyAgent when a proxy URL is configured) with a 30s connect
 * timeout and IPv4 preference, and installs it as the global dispatcher for undici/fetch.
 */
export function createDiscordRestAgent(
  config: DiscordNetworkConfig = resolveDiscordNetworkConfig()
): unknown | undefined {
  let undiciMod: UndiciLikeModule | null = null;
  try {
    // Load undici dynamically from discord.js's dependency tree so no extra top-level package is required
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    undiciMod = require("undici") as UndiciLikeModule;
  } catch {
    return undefined;
  }

  const connectOpts: Record<string, unknown> = {
    timeout: config.connectTimeoutMs,
  };
  if (config.ipv4Only) {
    connectOpts.family = 4;
    connectOpts.autoSelectFamily = false;
  } else {
    connectOpts.autoSelectFamily = true;
    connectOpts.autoSelectFamilyAttemptTimeout = 5_000;
  }

  let agent: unknown;
  if (config.proxyUrl && undiciMod.ProxyAgent) {
    agent = new undiciMod.ProxyAgent({
      uri: config.proxyUrl,
      connectTimeout: config.connectTimeoutMs,
      connect: connectOpts,
    });
  } else if (undiciMod.Agent) {
    agent = new undiciMod.Agent({
      connectTimeout: config.connectTimeoutMs,
      connect: connectOpts,
    });
  }

  if (agent && typeof undiciMod.setGlobalDispatcher === "function") {
    undiciMod.setGlobalDispatcher(agent);
  }

  return agent;
}

export function extractErrorCode(err: unknown, maxDepth = 4): string | null {
  let current: unknown = err;
  for (let depth = 0; depth < maxDepth && current && typeof current === "object"; depth++) {
    const rec = current as { code?: unknown; cause?: unknown };
    if (typeof rec.code === "string" && rec.code.length > 0) {
      return rec.code;
    }
    current = rec.cause;
  }
  return null;
}

export function isTransientDiscordNetworkError(err: unknown): boolean {
  const code = extractErrorCode(err);
  if (code && NON_RETRYABLE_AUTH_CODES.has(code)) {
    return false;
  }
  if (code && TRANSIENT_NETWORK_CODES.has(code)) {
    return true;
  }
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const rec = current as { name?: unknown; message?: unknown; cause?: unknown };
    const name = typeof rec.name === "string" ? rec.name : "";
    const msg = typeof rec.message === "string" ? rec.message : "";
    if (
      name === "ConnectTimeoutError" ||
      /Connect Timeout Error|UND_ERR_CONNECT_TIMEOUT|timed out|fetch failed|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(
        msg
      )
    ) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

export function formatDiscordNetworkErrorHelp(
  err: unknown,
  config: DiscordNetworkConfig = resolveDiscordNetworkConfig()
): string {
  const code = extractErrorCode(err) ?? "NETWORK_TIMEOUT";
  const lines = [
    `Could not reach discord.com:443 (${code}) after retrying.`,
    "Troubleshooting steps on Windows:",
    "  1. Test connectivity in PowerShell: Test-NetConnection discord.com -Port 443",
    "  2. Check if Windows Firewall, antivirus, school/office Wi-Fi, or ISP DNS is blocking Discord.",
    "  3. Switch your Windows DNS to Cloudflare (1.1.1.1) or Google (8.8.8.8), or test over a VPN/mobile hotspot.",
  ];
  if (config.proxyUrl) {
    lines.push(`  4. Verify your configured proxy URL is reachable: ${config.proxyUrl}`);
  } else {
    lines.push(
      "  4. If your network requires a proxy, set DISCORD_PROXY_URL=http://host:port in your .env file."
    );
  }
  return lines.join("\n");
}

export interface LoginRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (attempt: number, maxAttempts: number, delayMs: number, err: unknown) => void;
}

export async function loginDiscordWithRetry<T>(
  loginFn: () => Promise<T>,
  options: LoginRetryOptions = {}
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_DISCORD_LOGIN_MAX_ATTEMPTS);
  const baseDelayMs = Math.max(100, options.baseDelayMs ?? 3_000);
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await loginFn();
    } catch (err) {
      lastError = err;
      if (!isTransientDiscordNetworkError(err) || attempt >= maxAttempts) {
        throw err;
      }
      const delayMs = Math.min(20_000, baseDelayMs * 2 ** (attempt - 1));
      options.onRetry?.(attempt, maxAttempts, delayMs, err);
      await sleep(delayMs);
    }
  }
  throw lastError;
}

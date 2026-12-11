import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_DISCORD_CONNECT_TIMEOUT_MS,
  extractErrorCode,
  formatDiscordNetworkErrorHelp,
  isTransientDiscordNetworkError,
  loginDiscordWithRetry,
  resolveDiscordNetworkConfig,
} from "./discordNetwork";

test("resolveDiscordNetworkConfig defaults to IPv4-only with 30s connect timeout and reads proxy env", () => {
  const defaults = resolveDiscordNetworkConfig({});
  assert.equal(defaults.connectTimeoutMs, DEFAULT_DISCORD_CONNECT_TIMEOUT_MS);
  assert.equal(defaults.ipv4Only, true);
  assert.equal(defaults.proxyUrl, null);

  const custom = resolveDiscordNetworkConfig({
    DISCORD_CONNECT_TIMEOUT_MS: "45000",
    DISCORD_IPV6: "true",
    HTTPS_PROXY: "http://127.0.0.1:7890",
  });
  assert.equal(custom.connectTimeoutMs, 45_000);
  assert.equal(custom.ipv4Only, false);
  assert.equal(custom.proxyUrl, "http://127.0.0.1:7890");
});

test("isTransientDiscordNetworkError classifies connect timeouts as retryable and auth errors as non-retryable", () => {
  const connectTimeout = Object.assign(
    new Error("Connect Timeout Error (attempted address: discord.com:443, timeout: 10000ms)"),
    { name: "ConnectTimeoutError", code: "UND_ERR_CONNECT_TIMEOUT" }
  );
  assert.equal(extractErrorCode(connectTimeout), "UND_ERR_CONNECT_TIMEOUT");
  assert.equal(isTransientDiscordNetworkError(connectTimeout), true);

  const wrappedFetchErr = new Error("fetch failed", { cause: connectTimeout });
  assert.equal(extractErrorCode(wrappedFetchErr), "UND_ERR_CONNECT_TIMEOUT");
  assert.equal(isTransientDiscordNetworkError(wrappedFetchErr), true);

  const invalidToken = Object.assign(new Error("An invalid token was provided."), {
    code: "TokenInvalid",
  });
  assert.equal(isTransientDiscordNetworkError(invalidToken), false);

  const disallowedIntents = Object.assign(new Error("Used disallowed intents"), {
    code: "DisallowedIntents",
  });
  assert.equal(isTransientDiscordNetworkError(disallowedIntents), false);
});

test("loginDiscordWithRetry retries transient connect timeouts with exponential backoff and succeeds", async () => {
  let attempts = 0;
  const delays: number[] = [];

  const result = await loginDiscordWithRetry(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw Object.assign(new Error("Connect Timeout Error"), {
          code: "UND_ERR_CONNECT_TIMEOUT",
        });
      }
      return "token-ok";
    },
    {
      maxAttempts: 4,
      baseDelayMs: 500,
      sleep: async (ms) => {
        delays.push(ms);
      },
    }
  );

  assert.equal(result, "token-ok");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [500, 1000]);
});

test("loginDiscordWithRetry fails immediately on invalid token without wasting retries", async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      loginDiscordWithRetry(
        async () => {
          attempts += 1;
          throw Object.assign(new Error("Invalid token"), { code: "TokenInvalid" });
        },
        {
          maxAttempts: 5,
          baseDelayMs: 100,
          sleep: async () => {},
        }
      ),
    /Invalid token/
  );
  assert.equal(attempts, 1);
});

test("formatDiscordNetworkErrorHelp includes Windows diagnostic guidance and error code", () => {
  const err = Object.assign(new Error("Connect Timeout Error"), {
    code: "UND_ERR_CONNECT_TIMEOUT",
  });
  const help = formatDiscordNetworkErrorHelp(err, resolveDiscordNetworkConfig({}));
  assert.match(help, /UND_ERR_CONNECT_TIMEOUT/);
  assert.match(help, /Test-NetConnection discord\.com -Port 443/);
  assert.match(help, /1\.1\.1\.1/);
});

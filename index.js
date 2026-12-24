// KAGERA 24/7 Cloud Entry Point (compatible with Pterodactyl / Wispbyte / Bot-Hosting.net `node index.js`)
// Includes private Server Console Admin bridge + optional passphrase-protected Founder Admin Web Console.
require("dotenv/config");
const { spawn } = require("node:child_process");
const path = require("node:path");
const readline = require("node:readline");

const tsxCli = require.resolve("tsx/cli");
const targetScript =
  process.env.ENABLE_WEB_STUDIO === "true"
    ? path.resolve(__dirname, "scripts", "start-production.ts")
    : path.resolve(__dirname, "src", "index.ts");
const adminCliScript = path.resolve(__dirname, "src", "admin", "adminCli.ts");
const adminWebScript = path.resolve(__dirname, "src", "admin", "adminServer.ts");

const ADMIN_SUBCOMMANDS = new Set([
  "help",
  "users",
  "give",
  "add",
  "set",
  "remove",
  "card",
  "mint",
  "frame",
  "remove-frame",
  "glow",
  "remove-glow",
  "aura",
  "remove-aura",
  "reset-cd",
  "reset",
  "inspect",
  "backup",
  "backup-channel",
  "audit",
]);

let child = null;
let adminWebChild = null;
let shuttingDown = false;
let adminBusy = false;

function parseConsoleArgs(line) {
  const args = [];
  let current = "";
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) args.push(current);
  return args;
}

function startAdminWeb(modeArg) {
  if (adminWebChild) {
    console.log("[KAGERA Admin Web] Founder Admin Dashboard is already running.");
    return;
  }
  const secret = String(process.env.KAGERA_ADMIN_SECRET || "").trim();
  if (secret.length < 12) {
    console.log(
      "[KAGERA Admin Web] Blocked: add KAGERA_ADMIN_SECRET (12+ chars) to .env first, then restart."
    );
    return;
  }
  const directMode =
    modeArg === "direct" || String(process.env.ADMIN_TUNNEL_MODE || "").trim().toLowerCase() === "off";
  adminWebChild = spawn(process.execPath, [tsxCli, adminWebScript], {
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...process.env,
      NODE_ENV: process.env.NODE_ENV || "production",
      ENABLE_LIVE_ADMIN_WEB: directMode ? "true" : "false",
      ADMIN_TUNNEL_MODE: directMode ? "off" : "cloudflare",
    },
    shell: false,
  });
  adminWebChild.on("exit", (code, signal) => {
    adminWebChild = null;
    if (!shuttingDown && code !== 0) {
      console.error(`[KAGERA Admin Web] Exited (code=${code}, signal=${signal}).`);
    }
  });
}

function stopAdminWeb() {
  if (!adminWebChild) {
    console.log("[KAGERA Admin Web] Dashboard is not running.");
    return;
  }
  try {
    adminWebChild.kill("SIGTERM");
  } catch {
    // ignore
  }
  adminWebChild = null;
  console.log("[KAGERA Admin Web] Dashboard stopped.");
}

function runConsoleAdmin(args) {
  if (adminBusy) {
    console.log("[KAGERA Admin] Previous admin command is still running — please wait a second.");
    return;
  }
  const effectiveArgs = args.length > 0 ? args : ["help"];
  const sub = String(effectiveArgs[0] || "").toLowerCase();

  if (sub === "web") {
    const action = String(effectiveArgs[1] || "start").toLowerCase();
    const extraMode = String(effectiveArgs[2] || "").toLowerCase();
    if (action === "stop" || action === "off") {
      stopAdminWeb();
    } else if (action === "direct") {
      startAdminWeb("direct");
    } else {
      startAdminWeb(extraMode);
    }
    return;
  }

  if (!ADMIN_SUBCOMMANDS.has(sub)) {
    console.log(
      `[KAGERA Admin] Unknown admin command "${effectiveArgs[0]}". Type "admin help" (or "admin web start" / "admin web stop").`
    );
    return;
  }

  adminBusy = true;
  const adminProc = spawn(process.execPath, [tsxCli, adminCliScript, ...effectiveArgs], {
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || "production" },
    shell: false,
  });

  adminProc.on("error", (err) => {
    adminBusy = false;
    console.error(`[KAGERA Admin] Failed to run command: ${err.message}`);
  });

  adminProc.on("exit", () => {
    adminBusy = false;
  });
}

function startConsoleBridge() {
  if (!process.stdin || process.stdin.destroyed) return;
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (rawLine) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    const tokens = parseConsoleArgs(trimmed);
    if (tokens.length === 0) return;

    const first = tokens[0].toLowerCase();
    if (first === "stop" || first === "exit" || first === "quit") {
      stopBot("CONSOLE_STOP");
      return;
    }

    if (first === "admin") {
      runConsoleAdmin(tokens.slice(1));
      return;
    }

    if (ADMIN_SUBCOMMANDS.has(first)) {
      runConsoleAdmin(tokens);
      return;
    }

    console.log(
      '[KAGERA Console] Type "admin help" for Founder Admin commands, "admin web start/stop" for the visual panel, or "stop".'
    );
  });
}

function startBot() {
  if (shuttingDown) return;
  console.log(`[KAGERA] Launching 24/7 runtime (${path.basename(targetScript)})...`);
  console.log(
    '[KAGERA] Private Console Admin active — type "admin help" or "admin web start" in this console.'
  );
  child = spawn(process.execPath, [tsxCli, targetScript], {
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || "production" },
    shell: false,
  });

  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    console.error(`[KAGERA] Process exited (code=${code}, signal=${signal}). Restarting in 5s...`);
    setTimeout(startBot, 5000);
  });
}

function stopBot(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[KAGERA] Received ${signal}, stopping cleanly...`);
  if (adminWebChild) {
    try {
      adminWebChild.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
  if (child) {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
  setTimeout(() => process.exit(0), 1500);
}

process.once("SIGINT", () => stopBot("SIGINT"));
process.once("SIGTERM", () => stopBot("SIGTERM"));

startConsoleBridge();
startBot();
if (process.env.ENABLE_LIVE_ADMIN_WEB === "true") {
  startAdminWeb();
}

// KAGERA 24/7 Cloud Entry Point (compatible with Pterodactyl / Wispbyte / Bot-Hosting.net `node index.js`)
const { spawn } = require("node:child_process");
const path = require("node:path");

const isWin = process.platform === "win32";
const tsxBin = path.resolve(__dirname, "node_modules", ".bin", isWin ? "tsx.cmd" : "tsx");
const targetScript =
  process.env.ENABLE_WEB_STUDIO === "true"
    ? path.resolve(__dirname, "scripts", "start-production.ts")
    : path.resolve(__dirname, "src", "index.ts");

let child = null;
let shuttingDown = false;

function startBot() {
  if (shuttingDown) return;
  console.log(`[KAGERA] Launching 24/7 runtime (${path.basename(targetScript)})...`);
  child = spawn(tsxBin, [targetScript], {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || "production" },
    shell: isWin,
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

startBot();

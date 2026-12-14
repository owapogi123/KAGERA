import "dotenv/config";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

const tsxBin = path.resolve(
  process.cwd(),
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tsx.cmd" : "tsx"
);

const children: ChildProcess[] = [];
let shuttingDown = false;

function launchProcess(label: string, scriptPath: string): ChildProcess {
  const child = spawn(tsxBin, [scriptPath], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: process.env.NODE_ENV || "production",
    },
    shell: process.platform === "win32",
  });

  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    console.error(`[KAGERA] ${label} exited unexpectedly (code=${code}, signal=${signal}).`);
    // Restart automatically after 4s for resilient 24/7 cloud uptime
    setTimeout(() => {
      if (!shuttingDown) {
        console.log(`[KAGERA] Restarting ${label}...`);
        const replacement = launchProcess(label, scriptPath);
        children.push(replacement);
      }
    }, 4_000);
  });

  return child;
}

console.log("[KAGERA] Starting unified 24/7 Web Server + Discord Bot runtime...");
children.push(launchProcess("Web Server", "server.ts"));

if (process.env.DISCORD_TOKEN?.trim()) {
  children.push(launchProcess("Discord Bot", "src/index.ts"));
} else {
  console.warn("[KAGERA] DISCORD_TOKEN is not set — running Web Server only.");
}

const shutdown = (signal: NodeJS.Signals) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[KAGERA] Received ${signal}, shutting down cleanly...`);
  for (const child of children) {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
  setTimeout(() => process.exit(0), 1500);
};

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

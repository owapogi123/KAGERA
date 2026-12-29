import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// ---------------------------------------------------------------------------
// Built-In Zero-Port Cloudflare HTTPS Tunnel Manager
// Keeps Admin Console bound strictly to 127.0.0.1 loopback (0 open public ports!)
// while delivering a real trusted HTTPS padlock via Cloudflare's global edge.
// ---------------------------------------------------------------------------

const CLOUDFLARED_BASE = "https://github.com/cloudflare/cloudflared/releases/latest/download";

export function resolveCloudflaredDownloadAsset(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): { assetName: string; binName: string } {
  if (platform === "linux") {
    if (arch === "arm64") return { assetName: "cloudflared-linux-arm64", binName: "cloudflared" };
    if (arch === "arm") return { assetName: "cloudflared-linux-arm", binName: "cloudflared" };
    return { assetName: "cloudflared-linux-amd64", binName: "cloudflared" };
  }
  if (platform === "win32") {
    return { assetName: "cloudflared-windows-amd64.exe", binName: "cloudflared.exe" };
  }
  if (platform === "darwin") {
    return {
      assetName: arch === "arm64" ? "cloudflared-darwin-arm64.tgz" : "cloudflared-darwin-amd64.tgz",
      binName: "cloudflared",
    };
  }
  throw new Error(`Unsupported platform for automatic cloudflared tunnel: ${platform}/${arch}`);
}

export function extractTryCloudflareUrl(text: string): string | null {
  const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i.exec(text);
  return m ? m[0].toLowerCase() : null;
}

function findSystemCloudflared(): string | null {
  const probe = spawnSync(process.platform === "win32" ? "where" : "which", ["cloudflared"], {
    encoding: "utf8",
    timeout: 3000,
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (probe.status === 0 && probe.stdout) {
    const first = probe.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  }
  return null;
}

export async function ensureCloudflaredBinary(): Promise<string> {
  const systemBin = findSystemCloudflared();
  if (systemBin) return systemBin;

  const { assetName, binName } = resolveCloudflaredDownloadAsset();
  const binDir = path.resolve(process.cwd(), "data", "bin");
  const targetPath = path.join(binDir, binName);
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 5_000_000) {
    return targetPath;
  }

  fs.mkdirSync(binDir, { recursive: true });
  const downloadUrl = `${CLOUDFLARED_BASE}/${assetName}`;
  console.log(`[KAGERA Tunnel] Downloading official Cloudflare Tunnel client (${assetName})...`);

  const res = await fetch(downloadUrl, {
    redirect: "follow",
    headers: { "User-Agent": "KageraFounderTunnel/1.0" },
  });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download cloudflared (${res.status} ${res.statusText}).`);
  }

  const tmpPath = `${targetPath}.tmp`;
  try {
    const nodeStream = Readable.fromWeb(res.body as unknown as import("node:stream/web").ReadableStream);
    await pipeline(nodeStream, fs.createWriteStream(tmpPath));
    if (process.platform !== "win32") {
      fs.chmodSync(tmpPath, 0o755);
    }
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }

  console.log(`[KAGERA Tunnel] Cloudflare Tunnel client cached cleanly at data/bin/${binName}.`);
  return targetPath;
}

export interface ActiveCloudflareTunnel {
  url: string | null;
  mode: "named" | "quick";
  stop: () => void;
}

export async function startCloudflareHttpsTunnel(options: {
  localPort: number;
  tunnelToken?: string;
  publicUrl?: string;
  stealthPath?: string | null;
  onReadyUrl?: (httpsUrl: string) => void;
}): Promise<ActiveCloudflareTunnel> {
  const binPath = await ensureCloudflaredBinary();
  const token = (options.tunnelToken ?? "").trim();
  const mode: "named" | "quick" = token ? "named" : "quick";

  // Use --protocol http2 (TCP 443) + --ha-connections 1 (cuts RAM/CPU ~60% on 512MB containers!)
  const args =
    mode === "named"
      ? [
          "tunnel",
          "--no-autoupdate",
          "--protocol",
          "http2",
          "--ha-connections",
          "1",
          "run",
          "--token",
          token,
        ]
      : [
          "tunnel",
          "--no-autoupdate",
          "--protocol",
          "http2",
          "--ha-connections",
          "1",
          "--url",
          `http://127.0.0.1:${options.localPort}`,
        ];

  const child: ChildProcess = spawn(binPath, args, {
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    windowsHide: true,
  });

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  };

  if (mode === "named") {
    return new Promise<ActiveCloudflareTunnel>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          const pub = options.publicUrl?.trim() || null;
          if (pub && options.onReadyUrl) options.onReadyUrl(pub);
          resolve({ url: pub, mode, stop });
        }
      }, 6000);

      const handleChunk = (buf: Buffer) => {
        const line = buf.toString("utf8");
        if (!settled && /Registered tunnel connection/i.test(line)) {
          settled = true;
          clearTimeout(timer);
          const pub = options.publicUrl?.trim() || null;
          if (pub && options.onReadyUrl) options.onReadyUrl(pub);
          resolve({ url: pub, mode, stop });
        }
      };
      child.stdout?.on("data", handleChunk);
      child.stderr?.on("data", handleChunk);
      child.once("error", (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });
      child.once("exit", (code) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`cloudflared exited before connecting (code=${code}).`));
        }
      });
    });
  }

  // Quick HTTPS Tunnel: parse live https://<random>.trycloudflare.com URL AND wait for tunnel registration!
  return new Promise<ActiveCloudflareTunnel>((resolve, reject) => {
    let settled = false;
    let foundUrl: string | null = null;
    let registered = false;
    let lastErrorLine = "";
    let fallbackResolveTimer: ReturnType<typeof setTimeout> | null = null;

    const finalizeReady = () => {
      if (settled || !foundUrl) return;
      settled = true;
      clearTimeout(timer);
      if (fallbackResolveTimer) {
        clearTimeout(fallbackResolveTimer);
        fallbackResolveTimer = null;
      }
      if (options.onReadyUrl) options.onReadyUrl(foundUrl);
      resolve({ url: foundUrl, mode, stop });
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        if (fallbackResolveTimer) clearTimeout(fallbackResolveTimer);
        stop();
        reject(
          new Error(
            `Timed out waiting for Cloudflare HTTPS tunnel registration.${lastErrorLine ? ` (${lastErrorLine})` : ""}`
          )
        );
      }
    }, 30_000);

    const handleChunk = (buf: Buffer) => {
      const text = buf.toString("utf8");
      if (/ERR|failed|error/i.test(text)) {
        lastErrorLine = text.trim().slice(0, 180);
      }
      const extracted = extractTryCloudflareUrl(text);
      if (extracted && !foundUrl) {
        foundUrl = extracted;
        // Wait briefly for actual edge registration (fallback after 6s if registered log already passed)
        if (registered) {
          finalizeReady();
        } else if (!fallbackResolveTimer) {
          fallbackResolveTimer = setTimeout(() => {
            finalizeReady();
          }, 6_000);
        }
      }
      if (/Registered tunnel connection/i.test(text)) {
        registered = true;
        if (foundUrl) {
          finalizeReady();
        }
      }
    };

    child.stdout?.on("data", handleChunk);
    child.stderr?.on("data", handleChunk);
    child.once("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (fallbackResolveTimer) clearTimeout(fallbackResolveTimer);
        reject(err);
      } else if (!stopped) {
        console.error(`[KAGERA Tunnel] cloudflared error: ${err.message}`);
      }
    });
    child.once("exit", (code, signal) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (fallbackResolveTimer) clearTimeout(fallbackResolveTimer);
        reject(
          new Error(
            `cloudflared exited before connecting (code=${code}, signal=${signal}). ${lastErrorLine}`
          )
        );
      } else if (!stopped) {
        console.error(
          `[KAGERA Tunnel] Cloudflare Tunnel closed unexpectedly (code=${code}, signal=${signal}).${lastErrorLine ? ` ${lastErrorLine}` : ""}\n  Run "admin web stop" then "admin web start" (or "admin web start direct").`
        );
      }
    });
  });
}

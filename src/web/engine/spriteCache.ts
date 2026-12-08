import { isAllowlistedProxyUrl, toCorsSafeImageUrl } from "./animeArtFinder";

const ALPHA_THRESHOLD = 128;

export function detectTransparencyInRgba(rgba: Uint8ClampedArray): boolean {
  let transparentCount = 0;
  const totalPixels = rgba.length / 4;
  if (totalPixels === 0) return false;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < ALPHA_THRESHOLD) {
      transparentCount += 1;
      if (transparentCount / totalPixels > 0.02) return true;
    }
  }
  return false;
}

export interface LoadedArtworkEntry {
  status: "loading" | "loaded" | "error";
  img?: HTMLImageElement;
  isTransparent: boolean;
  corsSafe?: boolean;
}

const imageEntries = new Map<string, LoadedArtworkEntry>();
const loadListeners = new Set<() => void>();

function notifySpriteListeners(): void {
  for (const listener of loadListeners) {
    listener();
  }
}

export function subscribeSpriteLoads(listener: () => void): () => void {
  loadListeners.add(listener);
  return () => {
    loadListeners.delete(listener);
  };
}

function isRemoteHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function toFallbackCorsProxyUrl(rawUrl: string): string {
  const stripped = rawUrl.replace(/^https?:\/\//i, "");
  return `https://wsrv.nl/?url=${encodeURIComponent(stripped)}&output=webp`;
}

function probeCanvasReadabilityAndTransparency(img: HTMLImageElement): {
  corsSafe: boolean;
  isTransparent: boolean;
} {
  try {
    const probe = document.createElement("canvas");
    probe.width = 48;
    probe.height = 64;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    if (!pctx) return { corsSafe: true, isTransparent: false };
    pctx.clearRect(0, 0, 48, 64);
    pctx.drawImage(img, 0, 0, 48, 64);
    const data = pctx.getImageData(0, 0, 48, 64).data;
    return { corsSafe: true, isTransparent: detectTransparencyInRgba(data) };
  } catch {
    return { corsSafe: false, isTransparent: false };
  }
}

interface LoadStrategy {
  src: string;
  crossOrigin: boolean;
}

function buildLoadStrategies(url: string): LoadStrategy[] {
  if (!isRemoteHttpUrl(url)) {
    return [{ src: url, crossOrigin: false }];
  }

  const strategies: LoadStrategy[] = [];
  if (isAllowlistedProxyUrl(url)) {
    // 1. Verified anime CDNs go straight through same-origin /api/image-proxy for guaranteed CORS-safe pixel read & 3x PNG export
    strategies.push({ src: toCorsSafeImageUrl(url), crossOrigin: false });
    strategies.push({ src: url, crossOrigin: true });
    strategies.push({ src: url, crossOrigin: false });
  } else {
    // 2. Arbitrary external URLs: try direct CORS first, then public CORS image proxy fallback, then direct display
    strategies.push({ src: url, crossOrigin: true });
    strategies.push({ src: toFallbackCorsProxyUrl(url), crossOrigin: true });
    strategies.push({ src: url, crossOrigin: false });
  }
  return strategies;
}

/**
 * Loads and caches a full-resolution 2D illustration or transparent PNG render.
 * Always prioritizes CORS-safe canvas readability (same-origin proxy or crossOrigin="anonymous")
 * so Painterly Matte pixel passes and 3x PNG export never break.
 */
export function getLoadedArtwork(url: string): LoadedArtworkEntry {
  if (!url) {
    return { status: "error", isTransparent: false, corsSafe: false };
  }

  const existing = imageEntries.get(url);
  if (existing) return existing;

  const entry: LoadedArtworkEntry = {
    status: "loading",
    isTransparent: false,
    corsSafe: false,
  };
  imageEntries.set(url, entry);

  if (typeof Image === "undefined") {
    return entry;
  }

  const strategies = buildLoadStrategies(url);

  const tryStrategy = (index: number) => {
    if (index >= strategies.length) {
      entry.status = "error";
      notifySpriteListeners();
      return;
    }

    const { src, crossOrigin } = strategies[index];
    const img = new Image();
    if (crossOrigin) {
      img.crossOrigin = "anonymous";
    }
    img.decoding = "async";

    img.onload = () => {
      const probe = probeCanvasReadabilityAndTransparency(img);
      entry.status = "loaded";
      entry.img = img;
      entry.isTransparent = probe.isTransparent;
      entry.corsSafe = probe.corsSafe;
      notifySpriteListeners();
    };

    img.onerror = () => {
      tryStrategy(index + 1);
    };

    img.src = src;
  };

  tryStrategy(0);
  return entry;
}

/**
 * Normalizes an uploaded local 2D image (PNG/JPG/WEBP) or clipboard paste at high resolution
 * (up to 900x1260 so 600x840 cards and 3x exports stay razor-sharp, preserving alpha transparency).
 */
export function prepareUploadedImageDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const maxW = 900;
        const maxH = 1260;
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("Image has zero dimensions."));
          return;
        }
        const scale = Math.min(1, maxW / srcW, maxH / srcH);
        const outW = Math.max(1, Math.round(srcW * scale));
        const outH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement("canvas");
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("Could not initialize image canvas."));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);

        const { isTransparent } = probeCanvasReadabilityAndTransparency(img);
        const dataUrl = isTransparent
          ? canvas.toDataURL("image/png")
          : canvas.toDataURL("image/webp", 0.92);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error("Failed to process image."));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode image file. Try a PNG, JPG, or WEBP illustration."));
    };
    img.src = objectUrl;
  });
}

/**
 * Validates and preloads an external 2D image URL (PNG/JPG/WEBP) or data URL with CORS safety.
 */
export function loadPortraitFromUrl(rawUrl: string): Promise<string> {
  const url = rawUrl.trim();
  if (!url) {
    return Promise.reject(new Error("Enter an image URL or upload a local file."));
  }
  if (!/^https?:\/\/|^data:image\/|^\//i.test(url)) {
    return Promise.reject(new Error("URL must start with https://, http://, or data:image/."));
  }

  return new Promise((resolve, reject) => {
    const strategies = buildLoadStrategies(url);

    const tryStrategy = (index: number) => {
      if (index >= strategies.length) {
        reject(
          new Error(
            "Could not load image from that URL. Verify the direct image link or upload the file."
          )
        );
        return;
      }

      const { src, crossOrigin } = strategies[index];
      const img = new Image();
      if (crossOrigin) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        const probe = probeCanvasReadabilityAndTransparency(img);
        imageEntries.set(url, {
          status: "loaded",
          img,
          isTransparent: probe.isTransparent,
          corsSafe: probe.corsSafe,
        });
        notifySpriteListeners();
        resolve(url);
      };
      img.onerror = () => {
        tryStrategy(index + 1);
      };
      img.src = src;
    };

    tryStrategy(0);
  });
}

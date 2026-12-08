import { detectTransparencyInRgba } from "./pixelizer";

export interface LoadedArtworkEntry {
  status: "loading" | "loaded" | "error";
  img?: HTMLImageElement;
  isTransparent: boolean;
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

function probeTransparency(img: HTMLImageElement): boolean {
  try {
    const probe = document.createElement("canvas");
    probe.width = 48;
    probe.height = 64;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    if (!pctx) return false;
    pctx.clearRect(0, 0, 48, 64);
    pctx.drawImage(img, 0, 0, 48, 64);
    const data = pctx.getImageData(0, 0, 48, 64).data;
    return detectTransparencyInRgba(data);
  } catch {
    // External host without CORS headers: still renders cleanly as opaque full-bleed 2D art
    return false;
  }
}

/**
 * Loads and caches a full-resolution 2D illustration or transparent PNG render.
 * Supports local bundled paths, data URLs, and external HTTPS image URLs cleanly.
 */
export function getLoadedArtwork(url: string): LoadedArtworkEntry {
  if (!url) {
    return { status: "error", isTransparent: false };
  }

  const existing = imageEntries.get(url);
  if (existing) return existing;

  const entry: LoadedArtworkEntry = {
    status: "loading",
    isTransparent: false,
  };
  imageEntries.set(url, entry);

  if (typeof Image === "undefined") {
    return entry;
  }

  const loadWithCrossOrigin = (useCors: boolean) => {
    const img = new Image();
    if (useCors && isRemoteHttpUrl(url)) {
      img.crossOrigin = "anonymous";
    }
    img.decoding = "async";

    img.onload = () => {
      entry.status = "loaded";
      entry.img = img;
      entry.isTransparent = probeTransparency(img);
      notifySpriteListeners();
    };

    img.onerror = () => {
      // Fallback: if remote host rejected CORS preflight, retry without crossOrigin so it still displays
      if (useCors && isRemoteHttpUrl(url)) {
        loadWithCrossOrigin(false);
        return;
      }
      entry.status = "error";
      notifySpriteListeners();
    };

    img.src = url;
  };

  loadWithCrossOrigin(true);
  return entry;
}

/**
 * Normalizes an uploaded local 2D image (PNG/JPG/WEBP) or clipboard paste at high resolution
 * (up to 900x1260 so 600x840 cards stay razor-sharp, preserving alpha transparency for PNG cutouts).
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

        const isTransparent = probeTransparency(img);
        // Preserve lossless alpha for transparent cutouts; use high-quality WebP/JPEG for opaque art to keep localStorage fast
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
 * Validates and loads an external 2D image URL (PNG/JPG/WEBP) or data URL.
 * Works even when third-party hosts omit CORS headers (falls back cleanly to direct URL rendering).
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
    const attemptLoad = (useCors: boolean) => {
      const img = new Image();
      if (useCors && isRemoteHttpUrl(url)) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        // Pre-seed cache with this loaded image so it renders immediately
        const isTransparent = useCors ? probeTransparency(img) : false;
        imageEntries.set(url, { status: "loaded", img, isTransparent });
        notifySpriteListeners();
        resolve(url);
      };
      img.onerror = () => {
        if (useCors && isRemoteHttpUrl(url)) {
          attemptLoad(false);
          return;
        }
        reject(
          new Error(
            "Could not load image from that URL. Verify the direct image link or upload the file."
          )
        );
      };
      img.src = url;
    };

    attemptLoad(true);
  });
}

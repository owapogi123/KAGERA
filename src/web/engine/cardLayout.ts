export const CARD_W = 600;
export const CARD_H = 840;

export interface ArtCropConfig {
  /** Vertical focus pan: -100 (show higher / move face down) to +100 (pan lower / lift face higher above bottom bar). Default 0. */
  panY: number;
  /** Zoom scale multiplier: 1.0 (fit) to 2.2 (close-up). Default 1.0. */
  zoom: number;
}

export const DEFAULT_ART_CROP: ArtCropConfig = {
  panY: 0,
  zoom: 1,
};

export function normalizeArtCrop(crop?: Partial<ArtCropConfig> | null): ArtCropConfig {
  const rawPanY = typeof crop?.panY === "number" && Number.isFinite(crop.panY) ? crop.panY : 0;
  const rawZoom = typeof crop?.zoom === "number" && Number.isFinite(crop.zoom) ? crop.zoom : 1;
  return {
    panY: Math.max(-100, Math.min(100, Math.round(rawPanY))),
    zoom: Math.max(1, Math.min(2.2, Math.round(rawZoom * 100) / 100)),
  };
}

export interface FullBleedDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/**
 * Computes full-resolution 600x840 framing for 2D illustrations with optional Vertical Pan & Zoom:
 * - Opaque illustrations: edge-to-edge full-bleed cover with gentle top bias so faces stay centered
 *   above the bottom [CODE] • #PRINT • ★★★★★ bar, smoothly adjustable via panY (-100..100) and zoom (1.0..2.2).
 * - Transparent PNG cutouts: high-resolution contain anchored cleanly to bottom with headroom above hair,
 *   also adjustable via zoom and panY.
 */
export function computeFullArtFitRect(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  isTransparentCutout: boolean,
  crop?: Partial<ArtCropConfig>
): FullBleedDrawRect {
  if (srcW <= 0 || srcH <= 0 || targetW <= 0 || targetH <= 0) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }

  const { panY, zoom } = normalizeArtCrop(crop);

  if (isTransparentCutout) {
    const topPad = Math.round(targetH * 0.07);
    const sidePad = Math.round(targetW * 0.03);
    const availW = targetW - sidePad * 2;
    const availH = targetH - topPad;
    const baseScale = Math.min(availW / srcW, availH / srcH);
    const scale = baseScale * zoom;
    const dw = Math.round(srcW * scale);
    const dh = Math.round(srcH * scale);
    const dx = Math.round((targetW - dw) / 2);
    // Negative panY shifts subject downward; positive panY lifts subject higher above bottom bar
    const baseDy = targetH - dh;
    const panShiftPx = Math.round((-panY / 100) * targetH * 0.24);
    const dy = baseDy + panShiftPx;
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx, dy, dw, dh };
  }

  const srcRatio = srcW / srcH;
  const targetRatio = targetW / targetH;

  let baseSw: number;
  let baseSh: number;

  if (srcRatio > targetRatio) {
    baseSh = srcH;
    baseSw = srcH * targetRatio;
  } else {
    baseSw = srcW;
    baseSh = srcW / targetRatio;
  }

  // Apply zoom by narrowing the source crop window while keeping full-bleed 600x840 output
  const sw = Math.max(1, Math.min(srcW, Math.round(baseSw / zoom)));
  const sh = Math.max(1, Math.min(srcH, Math.round(baseSh / zoom)));
  const sx = Math.max(0, Math.min(srcW - sw, Math.round((srcW - sw) / 2)));

  // Vertical focus position:
  // Default (panY = 0) keeps gentle top bias (16% down from top slack) so faces never clip.
  // panY = -100 moves crop window all the way up (sy = 0); panY = +100 pans crop window down
  // (lifting the character higher above the bottom flex bar).
  const slackY = Math.max(0, srcH - sh);
  if (slackY > 0) {
    const baseBias = 0.16;
    const t =
      panY >= 0
        ? baseBias + (panY / 100) * (1 - baseBias)
        : baseBias + (panY / 100) * baseBias;
    const sy = Math.max(0, Math.min(slackY, Math.round(slackY * t)));
    return { sx, sy, sw, sh, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }

  // When image height exactly equals sh (zoom === 1 & wide image), allow subtle vertical shift
  // by gently overscaling if user actively pans vertically so no empty border ever appears.
  if (panY !== 0) {
    const autoZoom = 1 + (Math.abs(panY) / 100) * 0.28;
    const zSw = Math.max(1, Math.min(srcW, Math.round(baseSw / autoZoom)));
    const zSh = Math.max(1, Math.min(srcH, Math.round(baseSh / autoZoom)));
    const zSx = Math.max(0, Math.min(srcW - zSw, Math.round((srcW - zSw) / 2)));
    const zSlackY = Math.max(0, srcH - zSh);
    const zT = 0.5 + (panY / 100) * 0.5;
    const zSy = Math.max(0, Math.min(zSlackY, Math.round(zSlackY * zT)));
    return { sx: zSx, sy: zSy, sw: zSw, sh: zSh, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }

  return { sx, sy: 0, sw, sh, dx: 0, dy: 0, dw: targetW, dh: targetH };
}

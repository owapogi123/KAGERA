export const CARD_W = 600;
export const CARD_H = 840;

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
 * Computes full-resolution 600x840 framing for 2D illustrations:
 * - Opaque illustrations: edge-to-edge full-bleed cover with gentle top bias so faces stay centered.
 * - Transparent PNG cutouts: high-resolution contain anchored cleanly to bottom with headroom above hair.
 */
export function computeFullArtFitRect(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  isTransparentCutout: boolean
): FullBleedDrawRect {
  if (srcW <= 0 || srcH <= 0 || targetW <= 0 || targetH <= 0) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }

  if (isTransparentCutout) {
    const topPad = Math.round(targetH * 0.07);
    const sidePad = Math.round(targetW * 0.03);
    const availW = targetW - sidePad * 2;
    const availH = targetH - topPad;
    const scale = Math.min(availW / srcW, availH / srcH);
    const dw = Math.round(srcW * scale);
    const dh = Math.round(srcH * scale);
    const dx = Math.round((targetW - dw) / 2);
    const dy = targetH - dh;
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx, dy, dw, dh };
  }

  const srcRatio = srcW / srcH;
  const targetRatio = targetW / targetH;

  if (srcRatio > targetRatio) {
    const sw = Math.round(srcH * targetRatio);
    const sx = Math.round((srcW - sw) / 2);
    return { sx, sy: 0, sw, sh: srcH, dx: 0, dy: 0, dw: targetW, dh: targetH };
  } else {
    const sh = Math.round(srcW / targetRatio);
    const sy = Math.round((srcH - sh) * 0.16);
    return { sx: 0, sy, sw: srcW, sh, dx: 0, dy: 0, dw: targetW, dh: targetH };
  }
}

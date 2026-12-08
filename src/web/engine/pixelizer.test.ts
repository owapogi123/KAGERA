import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PIXELIZER,
  PIXEL_GRID_DIMENSIONS,
  computeSpriteFitRect,
  detectTransparencyInRgba,
  extractMedianCutPalette,
  quantizeRgbaBuffer,
} from "./pixelizer";

test("pixel grid presets match exact 48x60, 64x80 (default), and 80x100 dimensions", () => {
  assert.equal(DEFAULT_PIXELIZER.grid, "64x80");
  assert.deepEqual(PIXEL_GRID_DIMENSIONS["48x60"], { width: 48, height: 60 });
  assert.deepEqual(PIXEL_GRID_DIMENSIONS["64x80"], { width: 64, height: 80 });
  assert.deepEqual(PIXEL_GRID_DIMENSIONS["80x100"], { width: 80, height: 100 });
});

test("extractMedianCutPalette caps unique colors cleanly at 16 and 32 colors", () => {
  // Build a rich 64x64 RGBA gradient image (4096 pixels with hundreds of distinct RGB colors)
  const w = 64;
  const h = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = Math.floor((x / w) * 255);
      rgba[idx + 1] = Math.floor((y / h) * 255);
      rgba[idx + 2] = Math.floor(((x + y) / (w + h)) * 255);
      rgba[idx + 3] = 255;
    }
  }

  const pal16 = extractMedianCutPalette(rgba, 16);
  const pal32 = extractMedianCutPalette(rgba, 32);

  assert.ok(pal16.length >= 2 && pal16.length <= 16, `expected <= 16 colors, got ${pal16.length}`);
  assert.ok(pal32.length > pal16.length && pal32.length <= 32, `expected <= 32 colors, got ${pal32.length}`);
});

test("quantizeRgbaBuffer enforces palette cap, crisp 1-bit alpha, and distinct 2x2 Bayer dithering", () => {
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      // Left 2 columns transparent, right 14 columns smooth warm gradient
      rgba[idx] = 80 + x * 10;
      rgba[idx + 1] = 60 + y * 10;
      rgba[idx + 2] = 100 + ((x + y) * 4);
      rgba[idx + 3] = x < 2 ? 40 : 220;
    }
  }

  const noDither = quantizeRgbaBuffer(rgba, w, h, { colors: 16, dither: false });
  const withDither = quantizeRgbaBuffer(rgba, w, h, { colors: 16, dither: true });

  // Alpha cutoff check: x < 2 must be strictly 0 alpha; x >= 2 must be strictly 255 alpha
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      assert.equal(withDither.data[idx + 3], x < 2 ? 0 : 255);
      assert.equal(noDither.data[idx + 3], x < 2 ? 0 : 255);
    }
  }

  // Unique opaque output colors must never exceed requested color count
  const uniqueColors = new Set<string>();
  let diffs = 0;
  for (let i = 0; i < withDither.data.length; i += 4) {
    if (withDither.data[i + 3] === 255) {
      uniqueColors.add(`${withDither.data[i]},${withDither.data[i + 1]},${withDither.data[i + 2]}`);
    }
    if (
      withDither.data[i] !== noDither.data[i] ||
      withDither.data[i + 1] !== noDither.data[i + 1] ||
      withDither.data[i + 2] !== noDither.data[i + 2]
    ) {
      diffs += 1;
    }
  }
  assert.ok(uniqueColors.size <= 16, `expected <= 16 output colors, got ${uniqueColors.size}`);
  assert.ok(diffs > 0, "expected 2x2 Bayer dithering to alter gradient boundary pixels");
});

test("computeSpriteFitRect anchors transparent cutouts to bottom with headroom and top-biases opaque covers", () => {
  const transparentFit = computeSpriteFitRect(400, 400, 64, 80, true);
  assert.equal(transparentFit.dy + transparentFit.dh, 80); // bottom-anchored to UI bar
  assert.ok(transparentFit.dy >= 4); // preserves top badge headroom
  assert.equal(transparentFit.dw, transparentFit.dh); // aspect ratio preserved

  const opaqueCover = computeSpriteFitRect(600, 1200, 64, 80, false);
  assert.equal(opaqueCover.dx, 0);
  assert.equal(opaqueCover.dy, 0);
  assert.equal(opaqueCover.dw, 64);
  assert.equal(opaqueCover.dh, 80);
  assert.ok(opaqueCover.sy < 150, "expected top-biased crop so heads are not clipped");
});

test("detectTransparencyInRgba identifies transparent PNG cutouts vs opaque portraits", () => {
  const opaque = new Uint8ClampedArray(100 * 4).fill(255);
  assert.equal(detectTransparencyInRgba(opaque), false);

  const cutout = new Uint8ClampedArray(100 * 4).fill(255);
  for (let i = 0; i < 10; i++) cutout[i * 4 + 3] = 0;
  assert.equal(detectTransparencyInRgba(cutout), true);
});

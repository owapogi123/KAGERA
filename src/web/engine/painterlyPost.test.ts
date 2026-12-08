import assert from "node:assert/strict";
import test from "node:test";
import {
  ART_FINISHES,
  DEFAULT_ART_FINISH,
  applySubtleChromaticAberrationRgba,
} from "./painterlyPost";

test("art finish presets include Painterly Matte (default), Warm Ink, and Original Raw Art", () => {
  assert.equal(DEFAULT_ART_FINISH, "painterly_matte");
  const ids = ART_FINISHES.map((f) => f.id);
  assert.deepEqual(ids, ["painterly_matte", "warm_ink", "raw_original"]);
});

test("applySubtleChromaticAberrationRgba separates R/B channels along edges while preserving G and alpha", () => {
  // 8x2 image with a crisp vertical white stripe at x=4 on black background
  const w = 8;
  const h = 2;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const bright = x === 4 ? 255 : 0;
      src[idx] = bright;
      src[idx + 1] = bright;
      src[idx + 2] = bright;
      src[idx + 3] = 255;
    }
  }

  const out = applySubtleChromaticAberrationRgba(src, w, h, 1.5, 0.5);

  // Green channel stays completely anchored at x=4
  assert.equal(out[4 * 4 + 1], 255);
  assert.equal(out[3 * 4 + 1], 0);
  assert.equal(out[5 * 4 + 1], 0);

  // Blue channel bleeds left (x=3 or x=2), Red channel bleeds right (x=5 or x=6)
  assert.ok(out[5 * 4 + 0] > 0, "expected red channel shifted right at x=5");
  assert.ok(out[3 * 4 + 2] > 0, "expected blue channel shifted left at x=3");
  assert.equal(out[5 * 4 + 2], 0, "blue should not bleed right");
  assert.equal(out[3 * 4 + 0], 0, "red should not bleed left");
});

test("applySubtleChromaticAberrationRgba preserves transparent pixels cleanly", () => {
  const src = new Uint8ClampedArray(4 * 4 * 4); // all transparent
  const out = applySubtleChromaticAberrationRgba(src, 4, 4, 1.5, 0.5);
  for (let i = 0; i < out.length; i++) {
    assert.equal(out[i], 0);
  }
});

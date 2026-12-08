import assert from "node:assert/strict";
import test from "node:test";
import { CARD_H, CARD_W, computeFullArtFitRect } from "./cardLayout";

test("full-art card canvas uses exact 600x840 dimensions", () => {
  assert.equal(CARD_W, 600);
  assert.equal(CARD_H, 840);
});

test("computeFullArtFitRect covers 600x840 edge-to-edge with top bias for opaque illustrations", () => {
  // Tall illustration (900x1600)
  const tallFit = computeFullArtFitRect(900, 1600, CARD_W, CARD_H, false);
  assert.equal(tallFit.dx, 0);
  assert.equal(tallFit.dy, 0);
  assert.equal(tallFit.dw, CARD_W);
  assert.equal(tallFit.dh, CARD_H);
  assert.ok(tallFit.sy < 120, "expected top-biased crop so heads are never clipped");

  // Wide illustration (1200x800)
  const wideFit = computeFullArtFitRect(1200, 800, CARD_W, CARD_H, false);
  assert.equal(wideFit.dx, 0);
  assert.equal(wideFit.dy, 0);
  assert.equal(wideFit.dw, CARD_W);
  assert.equal(wideFit.dh, CARD_H);
  assert.ok(wideFit.sx > 0 && wideFit.sw < 1200);
});

test("computeFullArtFitRect anchors transparent PNG cutouts to bottom with top headroom", () => {
  const cutout = computeFullArtFitRect(800, 1000, CARD_W, CARD_H, true);
  assert.equal(cutout.dy + cutout.dh, CARD_H);
  assert.ok(cutout.dy >= 50, "expected top headroom above hair");
  assert.ok(cutout.dw <= CARD_W);
});

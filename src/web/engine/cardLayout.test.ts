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

test("computeFullArtFitRect applies zoom and vertical pan while keeping full-bleed bounds", () => {
  const base = computeFullArtFitRect(900, 1600, CARD_W, CARD_H, false, { panY: 0, zoom: 1 });
  const zoomed = computeFullArtFitRect(900, 1600, CARD_W, CARD_H, false, { panY: 0, zoom: 1.5 });
  assert.ok(zoomed.sw < base.sw && zoomed.sh < base.sh, "zoom should narrow source crop window");
  assert.equal(zoomed.dw, CARD_W);
  assert.equal(zoomed.dh, CARD_H);

  const pannedUp = computeFullArtFitRect(900, 1600, CARD_W, CARD_H, false, {
    panY: 80,
    zoom: 1.2,
  });
  const pannedTop = computeFullArtFitRect(900, 1600, CARD_W, CARD_H, false, {
    panY: -100,
    zoom: 1.2,
  });
  assert.equal(pannedTop.sy, 0, "panY -100 should align top of illustration cleanly");
  assert.ok(pannedUp.sy > pannedTop.sy, "positive panY should shift source crop lower to lift subject");
  assert.ok(pannedUp.sy + pannedUp.sh <= 1600, "crop must stay within source image height");
});


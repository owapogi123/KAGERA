import assert from "node:assert/strict";
import test from "node:test";
import { AURAS, FRAMES } from "../data/cosmetics";
import {
  CARD_GLOWS,
  buildGlowCssBoxShadow,
  getCardGlowById,
  getCardGlowsByTier,
  getRecommendedGlowForFrame,
} from "./cardGlows";
import { CARD_H, CARD_W } from "./cardLayout";
import {
  computeFrameTransitionEnvelope,
  computeFrameTransitionParticles,
  easeInOutCubic,
  easeOutCubic,
  getFrameEffectTheme,
  getTransitionDurationMs,
} from "./frameEffects";

test("easing helpers stay strictly within [0, 1] and satisfy endpoints", () => {
  assert.equal(easeOutCubic(-0.5), 0);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(1.5), 1);
  assert.ok(easeOutCubic(0.5) > 0.5, "easeOutCubic accelerates early");

  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
});

test("every collector frame preset has a distinct glow theme and duration", () => {
  const primaries = new Set<string>();
  for (const frame of FRAMES) {
    const theme = getFrameEffectTheme(frame.id);
    assert.equal(theme.frameId, frame.id);
    assert.match(theme.primaryHex, /^#[0-9A-F]{6}$/i);
    assert.equal(theme.glowRgb.length, 3);
    primaries.add(theme.primaryHex);
  }
  assert.equal(primaries.size, FRAMES.length, "each frame should have its own distinct glow tint");
  assert.ok(getTransitionDurationMs("apply") > getTransitionDurationMs("preview"));
  assert.ok(getTransitionDurationMs("preview") > getTransitionDurationMs("remove"));
});

test("transition envelope smoothly crossfades in preview mode and flashes in apply mode", () => {
  const previewStart = computeFrameTransitionEnvelope(0, "preview");
  const previewMid = computeFrameTransitionEnvelope(0.45, "preview");
  const previewEnd = computeFrameTransitionEnvelope(1, "preview");

  assert.equal(previewStart.frameBlend, 0);
  assert.equal(previewEnd.frameBlend, 1);
  assert.ok(previewMid.rimGlowAlpha > 0.5, "preview mid-transition should glow");
  assert.ok(previewMid.shimmerAlpha > 0.3, "preview mid-transition should shimmer");
  assert.equal(previewMid.flashAlpha, 0, "preview should not trigger apply flash");

  const applyStart = computeFrameTransitionEnvelope(0, "apply");
  const applyLockIn = computeFrameTransitionEnvelope(0.32, "apply");
  const applyEnd = computeFrameTransitionEnvelope(1, "apply");

  assert.equal(applyStart.frameBlend, 0);
  assert.equal(applyEnd.frameBlend, 1);
  assert.ok(applyLockIn.flashAlpha > 0.4, "apply lock-in should trigger radiant flash");
  assert.ok(applyLockIn.rimGlowAlpha > 0.6, "apply lock-in should peak rim glow");
  assert.ok(applyLockIn.burstRadiusRatio > 0 && applyLockIn.burstRadiusRatio < 1);
});

test("frame transition particles are deterministic and remain inside card bounds", () => {
  const p1 = computeFrameTransitionParticles("retro_rpg", "preview", 0.45);
  const p2 = computeFrameTransitionParticles("retro_rpg", "preview", 0.45);
  assert.deepEqual(p1, p2, "particles must be deterministic for identical inputs");
  assert.ok(p1.length >= 6, "mid-transition should emit multiple visible particles");

  const applyBurst = computeFrameTransitionParticles("arcade_cabinet", "apply", 0.45);
  assert.ok(applyBurst.length >= 10, "apply burst should emit generous celebratory particles");

  for (const particle of [...p1, ...applyBurst]) {
    assert.ok(particle.x >= 0 && particle.x <= CARD_W);
    assert.ok(particle.y >= 0 && particle.y <= CARD_H);
    assert.ok(particle.alpha > 0 && particle.alpha <= 1);
    assert.ok(particle.size > 0);
  }

  // Endpoints should cleanly settle with zero lingering particles
  assert.equal(computeFrameTransitionParticles("pixel_shrine", "preview", 0).length, 0);
  assert.equal(computeFrameTransitionParticles("pixel_shrine", "apply", 1).length, 0);
});

test("all 54 Common, Legendary & Mythic optical card glows register in AURAS, mix solid/gradient & niche/popular, export 3-layer CSS params, and sync across every frame", () => {
  assert.equal(CARD_GLOWS.length, 54);
  assert.equal(getCardGlowsByTier("common").length, 18);
  assert.equal(getCardGlowsByTier("legendary").length, 18);
  assert.equal(getCardGlowsByTier("mythic").length, 18);
  assert.ok(CARD_GLOWS.filter((g) => g.kind === "solid").length >= 12);
  assert.ok(CARD_GLOWS.filter((g) => g.kind === "gradient").length >= 30);
  assert.ok(CARD_GLOWS.filter((g) => g.popularity === "niche").length >= 12);
  assert.ok(CARD_GLOWS.filter((g) => g.popularity === "popular").length >= 20);

  const auraIds = new Set(AURAS.map((a) => a.id));
  const keywords = new Set<string>();
  for (const glow of CARD_GLOWS) {
    assert.ok(auraIds.has(glow.id), `Expected ${glow.id} to be registered in AURAS`);
    assert.ok(!keywords.has(glow.shortKeyword), `Duplicate shortKeyword ${glow.shortKeyword}`);
    keywords.add(glow.shortKeyword);

    const { shadow1, shadow2, shadow3 } = glow.params;
    assert.ok(shadow1.blur < shadow2.blur && shadow2.blur < shadow3.blur, "3-layer blur must scale exponentially");
    assert.ok(shadow1.spread < shadow2.spread && shadow2.spread < shadow3.spread, "3-layer spread must scale outward");
    assert.match(buildGlowCssBoxShadow(glow), /0px 0px \d+px \d+px rgba\(/);
  }

  for (const frame of FRAMES) {
    const rec = getRecommendedGlowForFrame(frame.id);
    assert.ok(getCardGlowById(rec), `Expected valid synchronized glow for frame ${frame.id}`);
  }
});

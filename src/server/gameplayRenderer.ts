import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import { getCharacterById } from "../web/data/characters";
import { getCardGlowById } from "../web/engine/cardGlows";
import { type ArtCropConfig, computeFullArtFitRect } from "../web/engine/cardLayout";
import type { OwnedCard } from "../web/engine/gacha";
import type {
  CardBondSummary,
  DuelRankTier,
  DuelRecap,
  GuildRaidState,
  VisitEnergyState,
} from "./gameplayService";
import {
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  drawArchitecturalMeter,
  drawCelestialStar,
  drawKageraArtBookBackdrop,
  drawStarHairlineRule,
} from "./kageraEditorialTheme";
import type { LoadedNodeArtwork } from "./serverArtResolver";

// Mobile-First Vertical Portrait Dimensions (exact 2:3 ratio!)
export const VISIT_CARD_W = 680;
export const VISIT_CARD_H = 1020;
export const DUEL_GIF_W = 640;
export const DUEL_GIF_H = 960;
export const RAID_CARD_W = 680;
export const RAID_CARD_H = 1020;

function truncate(ctx: SKRSContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawReadingVeil(ctx: SKRSContext2D, W: number, H: number, startY: number): void {
  const veil = ctx.createLinearGradient(0, startY, 0, H);
  veil.addColorStop(0, "rgba(7, 13, 10, 0)");
  veil.addColorStop(0.18, "rgba(7, 13, 10, 0.74)");
  veil.addColorStop(0.88, "rgba(7, 13, 10, 0.84)");
  veil.addColorStop(1, "rgba(7, 13, 10, 0.48)");
  ctx.fillStyle = veil;
  ctx.fillRect(36, startY, W - 72, H - startY - 36);
}

function drawLiveFramedCard(
  ctx: SKRSContext2D,
  card: OwnedCard,
  artwork: LoadedNodeArtwork | null,
  crop: ArtCropConfig | undefined,
  wishlistCount: number,
  isWishlisted: boolean,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const cardCanvas = renderCardToCanvas({
    card,
    wishlistCount,
    isWishlisted,
    artwork,
    crop,
    timeSec: 0,
  });

  const opticalGlow = getCardGlowById(card.cosmetics.aura);
  if (opticalGlow) {
    const innerW = CARD_W - opticalGlow.params.cardInsetX * 2;
    const innerH = CARD_H - opticalGlow.params.cardInsetY * 2;
    const drawW = w * (CARD_W / innerW);
    const drawH = h * (CARD_H / innerH);
    const drawX = x - (drawW - w) / 2;
    const drawY = y - (drawH - h) / 2;
    ctx.drawImage(cardCanvas, drawX, drawY, drawW, drawH);
  } else {
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.82)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.drawImage(cardCanvas, x, y, w, h);
    ctx.restore();
  }
}

// ===========================================================================
// 1. VISIT / AFFINITY VERTICAL MOBILE PORTRAIT (680 × 1020)
// ===========================================================================

export interface RenderVisitDossierOptions {
  card: OwnedCard;
  bond: CardBondSummary;
  energy: VisitEnergyState;
  wishlistCount: number;
  isWishlisted: boolean;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
  lastMomentNote?: string | null;
  xpGained?: number | null;
}

export async function renderVisitDossierPng(options: RenderVisitDossierOptions): Promise<Buffer> {
  await ensureSignatureFrameLoaded(options.card.cosmetics.frame);

  const W = VISIT_CARD_W;
  const H = VISIT_CARD_H;
  const padX = 64;
  const contentW = W - padX * 2;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });
  drawReadingVeil(ctx, W, H, 765);

  const ch = getCharacterById(options.card.characterId);
  const { bond, energy } = options;

  // Minimal Top Eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(
    `AFFINITY SANCTUARY  ·  BOND LV.${bond.bondLevel} ${bond.rankTitle.toUpperCase()}`,
    W / 2,
    78
  );
  ctx.restore();

  // Prominent Framed Card Centered INSIDE Art-Book Border
  const heroW = 456;
  const heroH = 638;
  drawLiveFramedCard(
    ctx,
    options.card,
    options.artwork,
    options.crop,
    options.wishlistCount,
    options.isWishlisted,
    Math.round((W - heroW) / 2),
    120,
    heroW,
    heroH
  );

  // Minimal Bottom Signature + Visit Energy Stars
  drawStarHairlineRule(ctx, padX, W - padX, 804);

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 38px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncate(ctx, ch?.name ?? options.card.characterId, contentW), W / 2, 862);

  const subTitle = bond.customTitle
    ? `« ${bond.customTitle} »  ·  +${bond.effortBonus} Effort`
    : `+${bond.effortBonus} Permanent Effort  ·  [${options.card.code}]`;
  ctx.font = `600 16px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = bond.customTitle ? EDITORIAL_COLORS.gold : EDITORIAL_COLORS.mutedParchment;
  ctx.fillText(truncate(ctx, subTitle, contentW), W / 2, 896);

  // Clean Visit Energy celestial stars
  const pipSpacing = 36;
  const startPipX = W / 2 - ((energy.maxEnergy - 1) * pipSpacing) / 2;
  for (let i = 0; i < energy.maxEnergy; i++) {
    const active = i < energy.energy;
    drawCelestialStar(
      ctx,
      startPipX + i * pipSpacing,
      934,
      active ? 8 : 6,
      active ? 11 : 8,
      active ? EDITORIAL_COLORS.gold : "rgba(221, 208, 184, 0.24)"
    );
  }
  ctx.restore();

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 2. ANIMATED DUEL RECAP VERTICAL MOBILE GIF (640 × 960)
// ===========================================================================

export interface RenderDuelGifOptions {
  recap: DuelRecap;
  nameA: string;
  nameB: string;
  tierA: DuelRankTier;
  tierB: DuelRankTier;
  ratingDeltaA: number;
  artMap: ReadonlyMap<string, { artwork: LoadedNodeArtwork | null; crop?: ArtCropConfig }>;
}

export async function renderDuelRecapGif(options: RenderDuelGifOptions): Promise<Buffer> {
  const { recap } = options;

  await Promise.all([
    ...recap.teamA.map((f) => ensureSignatureFrameLoaded(f.card.cosmetics.frame)),
    ...recap.teamB.map((f) => ensureSignatureFrameLoaded(f.card.cosmetics.frame)),
  ]);

  const W = DUEL_GIF_W;
  const H = DUEL_GIF_H;
  const padX = 48;
  const contentW = W - padX * 2;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const leadA = recap.teamA[0];
  const leadB = recap.teamB[0];
  const cardCanvasA = leadA
    ? renderCardToCanvas({
        card: leadA.card,
        wishlistCount: 0,
        isWishlisted: false,
        artwork: options.artMap.get(leadA.card.characterId)?.artwork ?? null,
        crop: options.artMap.get(leadA.card.characterId)?.crop,
        timeSec: 0,
      })
    : null;
  const cardCanvasB = leadB
    ? renderCardToCanvas({
        card: leadB.card,
        wishlistCount: 0,
        isWishlisted: false,
        artwork: options.artMap.get(leadB.card.characterId)?.artwork ?? null,
        crop: options.artMap.get(leadB.card.characterId)?.crop,
        timeSec: 0,
      })
    : null;

  const totalMaxHpA = Math.max(1, recap.teamA.reduce((s, f) => s + f.maxHp, 0));
  const totalMaxHpB = Math.max(1, recap.teamB.reduce((s, f) => s + f.maxHp, 0));

  const encoder = GIFEncoder();
  const keyRounds = recap.events.slice(0, 6);
  const totalFrames = keyRounds.length + 5; // 1 intro + up to 6 turns + 4 victory hold frames

  let runningHpA = totalMaxHpA;
  let runningHpB = totalMaxHpB;

  for (let f = 0; f < totalFrames; f++) {
    drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });

    const isIntro = f === 0;
    const isVictory = f >= keyRounds.length + 1;
    const roundIdx = Math.min(keyRounds.length - 1, Math.max(0, f - 1));
    const activeRound = !isIntro && !isVictory ? keyRounds[roundIdx] : null;

    if (activeRound) {
      if (activeRound.attackerSide === "A") {
        runningHpB = Math.max(0, runningHpB - activeRound.damage);
      } else {
        runningHpA = Math.max(0, runningHpA - activeRound.damage);
      }
    }
    if (isVictory) {
      runningHpA = recap.winnerSide === "A" ? Math.max(1, runningHpA) : 0;
      runningHpB = recap.winnerSide === "B" ? Math.max(1, runningHpB) : 0;
    }

    // Header
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `700 13px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = EDITORIAL_COLORS.gold;
    ctx.fillText(`KAGERA DUEL ARENA  ·  ${recap.format.toUpperCase()}`, W / 2, 58);
    ctx.restore();

    const cardW = 186;
    const cardH = 260;
    const cardX = Math.round((W - cardW) / 2);

    // ---- TOP OPPONENT ZONE (B) ----
    const shakeB = activeRound?.attackerSide === "A" ? 8 : 0;
    ctx.save();
    ctx.textAlign = "left";
    ctx.font = `700 18px ${EDITORIAL_FONTS.serif}`;
    ctx.fillStyle = EDITORIAL_COLORS.ivory;
    ctx.fillText(truncate(ctx, options.nameB, 280), padX, 96);
    ctx.textAlign = "right";
    ctx.font = `600 13px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = options.tierB.accentHex;
    ctx.fillText(`${options.tierB.name.toUpperCase()} · ${runningHpB} HP`, W - padX, 96);
    ctx.restore();

    drawArchitecturalMeter(
      ctx,
      padX,
      110,
      contentW,
      Math.max(0, runningHpB / totalMaxHpB),
      "#8A1B1A",
      "#F59E6C"
    );

    if (cardCanvasB) {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 24;
      ctx.drawImage(cardCanvasB, cardX + shakeB, 134, cardW, cardH);
      ctx.restore();
    }

    // ---- CENTER CLASH BANNER ----
    const midY = 478;
    drawStarHairlineRule(ctx, padX, W - padX, midY - 46);
    drawStarHairlineRule(ctx, padX, W - padX, midY + 46);

    ctx.save();
    ctx.textAlign = "center";
    if (isIntro) {
      ctx.font = `italic 700 32px ${EDITORIAL_FONTS.serif}`;
      ctx.fillStyle = EDITORIAL_COLORS.gold;
      ctx.fillText("ENGAGE DUEL", W / 2, midY + 6);
    } else if (isVictory) {
      const winnerName = recap.winnerSide === "A" ? options.nameA : options.nameB;
      ctx.font = `700 12px ${EDITORIAL_FONTS.mono}`;
      ctx.fillStyle = EDITORIAL_COLORS.gold;
      ctx.fillText("VICTOR CROWNED", W / 2, midY - 14);

      ctx.font = `italic 700 30px ${EDITORIAL_FONTS.serif}`;
      ctx.fillStyle = EDITORIAL_COLORS.ivory;
      ctx.fillText(truncate(ctx, winnerName, contentW), W / 2, midY + 18);

      const deltaStr = options.ratingDeltaA >= 0 ? `+${options.ratingDeltaA}` : `${options.ratingDeltaA}`;
      ctx.font = `700 13px ${EDITORIAL_FONTS.mono}`;
      ctx.fillStyle = options.ratingDeltaA >= 0 ? EDITORIAL_COLORS.mint : "#F27972";
      ctx.fillText(`${options.nameA}: ${deltaStr} ELO`, W / 2, midY + 38);
    } else if (activeRound) {
      const critTag = activeRound.isCrit ? "  ·  CRIT!" : "";
      ctx.font = `700 12px ${EDITORIAL_FONTS.mono}`;
      ctx.fillStyle = activeRound.isCrit ? EDITORIAL_COLORS.gold : EDITORIAL_COLORS.mutedParchment;
      ctx.fillText(`TURN ${activeRound.turn}${critTag}`, W / 2, midY - 14);

      ctx.font = `italic 700 22px ${EDITORIAL_FONTS.serif}`;
      ctx.fillStyle = EDITORIAL_COLORS.ivory;
      ctx.fillText(
        truncate(ctx, `${activeRound.attackerName} strikes ${activeRound.defenderName}`, contentW),
        W / 2,
        midY + 14
      );

      ctx.font = `700 16px ${EDITORIAL_FONTS.mono}`;
      ctx.fillStyle = activeRound.attackerSide === "A" ? EDITORIAL_COLORS.mint : "#F27972";
      ctx.fillText(`-${activeRound.damage} DMG`, W / 2, midY + 36);
    }
    ctx.restore();

    // ---- BOTTOM CHALLENGER ZONE (A) ----
    const shakeA = activeRound?.attackerSide === "B" ? -8 : 0;
    if (cardCanvasA) {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 24;
      ctx.drawImage(cardCanvasA, cardX + shakeA, 558, cardW, cardH);
      ctx.restore();
    }

    ctx.save();
    ctx.textAlign = "left";
    ctx.font = `700 18px ${EDITORIAL_FONTS.serif}`;
    ctx.fillStyle = EDITORIAL_COLORS.ivory;
    ctx.fillText(truncate(ctx, options.nameA, 280), padX, 858);
    ctx.textAlign = "right";
    ctx.font = `600 13px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = options.tierA.accentHex;
    ctx.fillText(`${options.tierA.name.toUpperCase()} · ${runningHpA} HP`, W - padX, 858);
    ctx.restore();

    drawArchitecturalMeter(
      ctx,
      padX,
      874,
      contentW,
      Math.max(0, runningHpA / totalMaxHpA),
      "#2D8C72",
      EDITORIAL_COLORS.mint
    );

    const imgData = ctx.getImageData(0, 0, W, H);
    const palette = quantize(imgData.data, 128);
    const index = applyPalette(imgData.data, palette);
    encoder.writeFrame(index, W, H, {
      palette,
      delay: isVictory ? 750 : isIntro ? 550 : 520,
      repeat: 0,
    });
  }

  encoder.finish();
  return Buffer.from(encoder.bytes());
}

// ===========================================================================
// 3. WORLD BOSS RAID VERTICAL MOBILE POSTER (680 × 1020)
// ===========================================================================

export interface RenderRaidBossPosterOptions {
  raid: GuildRaidState;
  bossArtwork: LoadedNodeArtwork | null;
  bossCrop?: ArtCropConfig;
  contributorNames: ReadonlyMap<string, string>;
  now?: number;
}

export async function renderRaidBossPosterPng(
  options: RenderRaidBossPosterOptions
): Promise<Buffer> {
  const W = RAID_CARD_W;
  const H = RAID_CARD_H;
  const padX = 64;
  const contentW = W - padX * 2;
  const now = options.now ?? Date.now();
  const { raid } = options;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });
  drawReadingVeil(ctx, W, H, 735);

  const isDefeated = raid.status === "defeated";
  const hpRatio = raid.maxHp > 0 ? Math.max(0, raid.currentHp / raid.maxHp) : 0;
  const remMin = Math.max(0, Math.ceil((raid.expiresAt - now) / 60_000));
  const remLabel = isDefeated
    ? "BOSS SLAIN"
    : remMin >= 60
      ? `CLOSES IN ${Math.floor(remMin / 60)}H ${remMin % 60}M`
      : `CLOSES IN ${remMin}M`;

  // Minimal Top Eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 14px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = isDefeated ? EDITORIAL_COLORS.mint : "#F27972";
  ctx.fillText(`WORLD RAID BOSS  ·  ${remLabel}`, W / 2, 78);
  ctx.restore();

  // Prominent Boss Portrait Centered INSIDE Art-Book Border
  const portW = 456;
  const portH = 604;
  const portX = Math.round((W - portW) / 2);
  const portY = 116;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.88)";
  ctx.shadowBlur = 40;
  ctx.fillStyle = "#090D0B";
  ctx.fillRect(portX, portY, portW, portH);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(portX, portY, portW, portH);
  ctx.clip();
  const bg = ctx.createLinearGradient(portX, portY, portX, portY + portH);
  bg.addColorStop(0, "#2B0B0D");
  bg.addColorStop(1, "#080C0A");
  ctx.fillStyle = bg;
  ctx.fillRect(portX, portY, portW, portH);

  if (options.bossArtwork) {
    const rect = computeFullArtFitRect(
      options.bossArtwork.width,
      options.bossArtwork.height,
      portW,
      portH,
      options.bossArtwork.isTransparent,
      options.bossCrop
    );
    ctx.drawImage(
      options.bossArtwork.image,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      portX + rect.dx,
      portY + rect.dy,
      rect.dw,
      rect.dh
    );
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = isDefeated ? EDITORIAL_COLORS.mint : "rgba(221, 208, 184, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(portX + 0.5, portY + 0.5, portW - 1, portH - 1);
  ctx.restore();

  // Minimal Boss Name + Clean Vitality HP Bar
  drawStarHairlineRule(ctx, padX, W - padX, 764);

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 38px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncate(ctx, raid.bossName, contentW), W / 2, 822);

  ctx.font = `600 15px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(truncate(ctx, raid.bossTitle, contentW), W / 2, 852);
  ctx.restore();

  drawArchitecturalMeter(
    ctx,
    padX,
    884,
    contentW,
    hpRatio,
    "#7A1315",
    isDefeated ? EDITORIAL_COLORS.mint : "#F59E6C"
  );

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 15px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = isDefeated ? EDITORIAL_COLORS.mint : "#F59E6C";
  ctx.fillText(
    `${raid.currentHp.toLocaleString()} / ${raid.maxHp.toLocaleString()} HP  (${Math.round(hpRatio * 100)}%)`,
    W / 2,
    920
  );
  ctx.restore();

  return canvas.toBuffer("image/png");
}

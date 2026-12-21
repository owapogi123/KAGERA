import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import { getCardGlowById } from "../web/engine/cardGlows";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import { computeCardStats } from "../web/engine/cardStats";
import type { OwnedCard } from "../web/engine/gacha";
import {
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  drawCelestialStar,
  drawDiamondPip,
  drawKageraArtBookBackdrop,
  drawStarHairlineRule,
} from "./kageraEditorialTheme";
import type { LoadedNodeArtwork } from "./serverArtResolver";

export const ALBUM_PNG_W = 1400;
export const ALBUM_PNG_H = 1840;

export interface AlbumRenderSlotInput {
  slotNumber: number; // 1..9
  card: OwnedCard | null;
  wishlistCount: number;
  isWishlisted: boolean;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
}

export interface RenderAlbumSheetOptions {
  ownerDisplayName: string;
  albumTitle?: string;
  slots: readonly AlbumRenderSlotInput[];
}

export async function renderCollectorAlbumPng(
  options: RenderAlbumSheetOptions
): Promise<Buffer> {
  const W = ALBUM_PNG_W;
  const H = ALBUM_PNG_H;

  await Promise.all(
    options.slots
      .filter((s) => s.card !== null)
      .map((s) => ensureSignatureFrameLoaded(s.card!.cosmetics.frame))
  );

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. Unified Sumi-Pine, Vermilion Silk-Ink Cloud & Celestial Filigree Art-Book Backdrop
  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });

  // 2. Editorial Header Typography & Vault Summary
  const filledCards = options.slots.map((s) => s.card).filter((c): c is OwnedCard => c !== null);
  const totalEffort = filledCards.reduce((sum, c) => sum + computeCardStats(c).effort, 0);
  const fiveStarCount = filledCards.filter((c) => c.stars === 5).length;

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `700 13px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
  ctx.fillText("K A G E R A   A R C H I V E   ·   3 × 3   C O L L E C T O R   B I N D E R", 78, 72);

  const title = (options.albumTitle?.trim() || `${options.ownerDisplayName}'s Showcase`).toUpperCase();
  ctx.font = `700 42px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(title.slice(0, 32), 78, 114, W - 460);

  ctx.textAlign = "right";
  ctx.font = `700 16px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.parchment;
  ctx.fillText(`${filledCards.length} / 9  SLOTS   ·   ${fiveStarCount}× 5★`, W - 78, 86);
  ctx.font = `700 15px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(`TOTAL EFFORT  ${totalEffort.toLocaleString("en-US")}`, W - 78, 118);
  ctx.textAlign = "left";

  drawStarHairlineRule(ctx, 78, W - 78, 154);
  ctx.restore();

  // 3. 3x3 Card Grid (exact inset-compensated live frames & 3-layer optical glows!)
  const cardDrawW = 354;
  const cardDrawH = Math.round((CARD_H / CARD_W) * cardDrawW); // 496
  const gapX = 68;
  const gapY = 52;
  const startX = Math.round((W - (cardDrawW * 3 + gapX * 2)) / 2);
  const startY = 190;

  for (let i = 0; i < 9; i++) {
    const slot = options.slots[i] ?? {
      slotNumber: i + 1,
      card: null,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: null,
    };
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = startX + col * (cardDrawW + gapX);
    const y = startY + row * (cardDrawH + gapY);

    if (slot.card) {
      const renderedCard = renderCardToCanvas({
        card: slot.card,
        wishlistCount: slot.wishlistCount,
        isWishlisted: slot.isWishlisted,
        artwork: slot.artwork,
        crop: slot.crop,
        timeSec: 0,
      });

      const opticalGlow = getCardGlowById(slot.card.cosmetics.aura);
      if (opticalGlow) {
        const innerW = CARD_W - opticalGlow.params.cardInsetX * 2;
        const innerH = CARD_H - opticalGlow.params.cardInsetY * 2;
        const drawW = cardDrawW * (CARD_W / innerW);
        const drawH = cardDrawH * (CARD_H / innerH);
        const drawX = x - (drawW - cardDrawW) / 2;
        const drawY = y - (drawH - cardDrawH) / 2;
        ctx.drawImage(renderedCard, drawX, drawY, drawW, drawH);
      } else {
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 8;
        ctx.drawImage(renderedCard, x, y, cardDrawW, cardDrawH);
        ctx.restore();
      }

      // Delicate editorial Roman/index numeral tucked cleanly above-left of slot
      ctx.save();
      ctx.font = `700 12px ${EDITORIAL_FONTS.mono}`;
      ctx.fillStyle = "rgba(221, 208, 184, 0.65)";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(`0${slot.slotNumber}`, x + 2, y - 8);
      ctx.restore();
    } else {
      // Minimalist art-book hairline empty sleeve (NO dashed generic SaaS box!)
      ctx.save();
      ctx.fillStyle = "rgba(8, 14, 11, 0.56)";
      ctx.fillRect(x, y, cardDrawW, cardDrawH);

      ctx.strokeStyle = "rgba(221, 208, 184, 0.28)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cardDrawW - 1, cardDrawH - 1);
      ctx.strokeStyle = "rgba(221, 208, 184, 0.12)";
      ctx.strokeRect(x + 8.5, y + 8.5, cardDrawW - 17, cardDrawH - 17);

      for (const [px, py] of [
        [x, y],
        [x + cardDrawW, y],
        [x, y + cardDrawH],
        [x + cardDrawW, y + cardDrawH],
      ]) {
        drawDiamondPip(ctx, px, py, 3, "rgba(221, 208, 184, 0.55)");
      }

      const scx = x + cardDrawW / 2;
      const scy = y + cardDrawH / 2;
      drawCelestialStar(ctx, scx, scy - 26, 7, 14, "rgba(221, 208, 184, 0.42)");

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 22px ${EDITORIAL_FONTS.serif}`;
      ctx.fillStyle = "rgba(221, 208, 184, 0.52)";
      ctx.fillText(`0${slot.slotNumber}`, scx, scy + 8);

      ctx.font = `600 12px ${EDITORIAL_FONTS.mono}`;
      ctx.fillStyle = "rgba(221, 208, 184, 0.28)";
      ctx.fillText(`/album set ${slot.slotNumber} <code>`, scx, scy + 38);
      ctx.restore();
    }
  }

  return await canvas.encode("png");
}

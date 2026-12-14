import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import { computeCardStats } from "../web/engine/cardStats";
import type { OwnedCard } from "../web/engine/gacha";
import type { LoadedNodeArtwork } from "./serverArtResolver";

export const ALBUM_PNG_W = 1400;
export const ALBUM_PNG_H = 1840;

const FONT_DISPLAY = '"Bahnschrift", "Franklin Gothic Medium", "DejaVu Sans", sans-serif';
const FONT_MONO = '"Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';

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

function traceRoundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export async function renderCollectorAlbumPng(
  options: RenderAlbumSheetOptions
): Promise<Buffer> {
  const W = ALBUM_PNG_W;
  const H = ALBUM_PNG_H;

  // Preload any equipped bespoke signature frames across all 9 slots
  await Promise.all(
    options.slots
      .filter((s) => s.card !== null)
      .map((s) => ensureSignatureFrameLoaded(s.card!.cosmetics.frame))
  );

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. Sumi-Ink Void Base + Subtle Technical Grid
  ctx.fillStyle = "#0B0B0D";
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.strokeStyle = "rgba(239, 236, 228, 0.04)";
  ctx.lineWidth = 1;
  for (let x = 40; x < W; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 40; y < H; y += 56) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Crimson Editorial Diagonal Slash Accent in Header
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(W - 360, 0);
  ctx.lineTo(W - 332, 0);
  ctx.lineTo(W - 432, 154);
  ctx.lineTo(W - 460, 154);
  ctx.closePath();
  ctx.fillStyle = "#D91B24";
  ctx.fill();
  ctx.restore();

  // 3. Outer Bone Paper Hairline Frame + Crimson Corner Brackets
  ctx.save();
  traceRoundedRect(ctx, 18, 18, W - 36, H - 36, 18);
  ctx.strokeStyle = "rgba(239, 236, 228, 0.2)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.strokeStyle = "#D91B24";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(18, 76);
  ctx.lineTo(18, 18);
  ctx.lineTo(96, 18);
  ctx.moveTo(W - 18, H - 76);
  ctx.lineTo(W - 18, H - 18);
  ctx.lineTo(W - 96, H - 18);
  ctx.stroke();
  ctx.restore();

  // 4. Header Typography & Vault Stats
  const filledCards = options.slots.map((s) => s.card).filter((c): c is OwnedCard => c !== null);
  const totalEffort = filledCards.reduce((sum, c) => sum + computeCardStats(c).effort, 0);
  const fiveStarCount = filledCards.filter((c) => c.stars === 5).length;

  ctx.save();
  ctx.fillStyle = "#D91B24";
  ctx.fillRect(54, 48, 10, 10);
  ctx.font = `700 16px ${FONT_MONO}`;
  ctx.fillStyle = "#A9A497";
  ctx.textBaseline = "middle";
  ctx.fillText("KAGERA ARCHIVE  //  3×3 COLLECTOR BINDER", 76, 53);

  const title = (options.albumTitle?.trim() || `${options.ownerDisplayName}'s Showcase`).toUpperCase();
  ctx.font = `900 44px ${FONT_DISPLAY}`;
  ctx.fillStyle = "#EFECE4";
  ctx.textBaseline = "top";
  ctx.fillText(title.slice(0, 34), 54, 72, W - 460);

  // Right stats badge box
  ctx.textAlign = "right";
  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillStyle = "#EFECE4";
  ctx.fillText(`${filledCards.length}/9 SLOTS  ·  ${fiveStarCount}× 5★`, W - 54, 62);
  ctx.font = `700 15px ${FONT_MONO}`;
  ctx.fillStyle = "#F5C84C";
  ctx.fillText(`TOTAL EFFORT: ${totalEffort.toLocaleString("en-US")}`, W - 54, 96);
  ctx.textAlign = "left";

  // Header divider line
  ctx.strokeStyle = "rgba(239, 236, 228, 0.16)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(54, 146);
  ctx.lineTo(W - 54, 146);
  ctx.stroke();
  ctx.restore();

  // 5. 3x3 Card Grid (each card scaled to 372 x 520 + 28px slot caption strip)
  const cardDrawW = 372;
  const cardDrawH = Math.round((CARD_H / CARD_W) * cardDrawW); // 521
  const gapX = 52;
  const gapY = 38;
  const startX = Math.round((W - (cardDrawW * 3 + gapX * 2)) / 2);
  const startY = 178;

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
        timeSec: 0.9 + i * 0.15,
      });

      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 8;
      traceRoundedRect(ctx, x, y, cardDrawW, cardDrawH, 14);
      ctx.fillStyle = "#0D0E14";
      ctx.fill();
      ctx.restore();

      ctx.drawImage(renderedCard, x, y, cardDrawW, cardDrawH);

      // Crisp corner slot number stamp
      ctx.save();
      traceRoundedRect(ctx, x + 10, y + 10, 34, 24, 6);
      ctx.fillStyle = "rgba(11, 11, 13, 0.86)";
      ctx.fill();
      ctx.strokeStyle = "#D91B24";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.font = `700 13px ${FONT_MONO}`;
      ctx.fillStyle = "#EFECE4";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`#${slot.slotNumber}`, x + 27, y + 22.5);
      ctx.restore();
    } else {
      // Sleek empty collector sleeve slot
      ctx.save();
      traceRoundedRect(ctx, x, y, cardDrawW, cardDrawH, 14);
      ctx.fillStyle = "rgba(20, 20, 26, 0.72)";
      ctx.fill();
      ctx.setLineDash([8, 8]);
      ctx.strokeStyle = "rgba(239, 236, 228, 0.18)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `700 24px ${FONT_MONO}`;
      ctx.fillStyle = "rgba(239, 236, 228, 0.25)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`SLOT #${slot.slotNumber}`, x + cardDrawW / 2, y + cardDrawH / 2 - 12);

      ctx.font = `600 13px ${FONT_MONO}`;
      ctx.fillStyle = "rgba(239, 236, 228, 0.16)";
      ctx.fillText(`/album set ${slot.slotNumber} <code>`, x + cardDrawW / 2, y + cardDrawH / 2 + 18);
      ctx.restore();
    }
  }

  // 6. Footer Bar
  ctx.save();
  ctx.font = `600 13px ${FONT_MONO}`;
  ctx.fillStyle = "rgba(239, 236, 228, 0.45)";
  ctx.textBaseline = "middle";
  ctx.fillText("// KAGERA COLLECTOR BINDER · USE /album auto OR /album set <1-9> <code>", 54, H - 36);
  ctx.textAlign = "right";
  ctx.fillText("SUMI EDITION", W - 54, H - 36);
  ctx.restore();

  return await canvas.encode("png");
}

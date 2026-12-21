import fs from "node:fs";
import path from "node:path";
import { type Image, type SKRSContext2D, createCanvas, loadImage } from "@napi-rs/canvas";
import { getCharacterById } from "../web/data/characters";
import { ITEM_CATALOG_MAP, type ItemSlug } from "../web/engine/economy";
import type { KageraDatabase } from "./db";
import { getCardByCode } from "./economyService";
import {
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  drawCelestialStar,
  drawDiamondPip,
} from "./kageraEditorialTheme";
import { resolveAndLoadServerCardArtwork } from "./serverArtResolver";
import type { TradeOfferedItems, TradeRecord } from "./socialService";

export const TRADE_UI_W = 1000;
export const TRADE_UI_H = 580;

const ICON_FILE_MAP: Partial<Record<ItemSlug, string>> = {
  gold: "public/icons/kagera_gold.png",
  tickets: "public/icons/kagera_ticket.png",
  gems: "public/icons/kagera_gem.png",
  glass_star_entity: "public/ui/glass_star_entity.png",
};

const iconImageCache = new Map<string, Image | null>();

async function loadCachedIcon(slug: ItemSlug): Promise<Image | null> {
  const relPath = ICON_FILE_MAP[slug];
  if (!relPath) return null;
  if (iconImageCache.has(relPath)) return iconImageCache.get(relPath) ?? null;
  const fullPath = path.resolve(process.cwd(), relPath);
  if (!fs.existsSync(fullPath)) {
    iconImageCache.set(relPath, null);
    return null;
  }
  try {
    const img = await loadImage(fullPath);
    iconImageCache.set(relPath, img);
    return img;
  } catch {
    iconImageCache.set(relPath, null);
    return null;
  }
}

function drawRoundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: SKRSContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawCoverThumbnail(
  ctx: SKRSContext2D,
  img: Image,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.clip();
  const imgRatio = img.width / Math.max(1, img.height);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = Math.max(0, (img.height - sh) * 0.16);
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function drawStarRow(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  stars: number,
  size = 11
): void {
  ctx.save();
  ctx.font = `700 ${size}px ${EDITORIAL_FONTS.display}`;
  ctx.textBaseline = "middle";
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = i < stars ? "#F5C84C" : "rgba(221, 208, 184, 0.22)";
    ctx.fillText("★", x + i * (size + 1), y);
  }
  ctx.restore();
}

interface ResolvedOfferCard {
  code: string;
  name: string;
  series: string;
  printNumber: number;
  stars: number;
  portrait: Image | null;
}

interface OfferChip {
  slug: ItemSlug;
  label: string;
  accentHex: string;
  icon: Image | null;
}

async function resolveSideData(
  db: KageraDatabase,
  cardCodes: readonly string[],
  gold: number,
  tickets: number,
  items: TradeOfferedItems
): Promise<{ cards: ResolvedOfferCard[]; extraCardCount: number; chips: OfferChip[] }> {
  const visibleCodes = cardCodes.slice(0, 3);
  const extraCardCount = Math.max(0, cardCodes.length - visibleCodes.length);

  const cards = await Promise.all(
    visibleCodes.map(async (code): Promise<ResolvedOfferCard> => {
      const lookup = getCardByCode(db, code);
      if (!lookup) {
        return {
          code,
          name: `Card ${code}`,
          series: "Archive",
          printNumber: 0,
          stars: 1,
          portrait: null,
        };
      }
      const ch = getCharacterById(lookup.card.characterId);
      let portrait: Image | null = null;
      try {
        const resolved = await resolveAndLoadServerCardArtwork(
          db,
          lookup.card.characterId,
          {},
          {},
          lookup.card.customPortraitUrl,
          { allowRemoteAutoFetch: false }
        );
        portrait = resolved.artwork?.image ?? null;
      } catch {
        portrait = null;
      }
      return {
        code: lookup.card.code,
        name: ch.name,
        series: ch.series,
        printNumber: lookup.card.printNumber,
        stars: lookup.card.stars,
        portrait,
      };
    })
  );

  const chipSpecs: Array<{ slug: ItemSlug; label: string; accentHex: string }> = [];
  if (gold > 0) {
    chipSpecs.push({
      slug: "gold",
      label: `${gold.toLocaleString()} Gold`,
      accentHex: "#F5C84C",
    });
  }
  if (tickets > 0) {
    chipSpecs.push({
      slug: "tickets",
      label: `${tickets.toLocaleString()} Ticket${tickets === 1 ? "" : "s"}`,
      accentHex: "#F25C66",
    });
  }
  for (const [slug, qty] of Object.entries(items) as [ItemSlug, number][]) {
    if (!qty || qty <= 0) continue;
    const meta = ITEM_CATALOG_MAP[slug];
    chipSpecs.push({
      slug,
      label: `${qty.toLocaleString()} ${meta?.shortName ?? meta?.name ?? slug}`,
      accentHex: meta?.accentHex ?? "#C8D6CD",
    });
  }

  const chips = await Promise.all(
    chipSpecs.map(async (spec) => ({
      ...spec,
      icon: await loadCachedIcon(spec.slug),
    }))
  );

  return { cards, extraCardCount, chips };
}

function drawOfferPanel(
  ctx: SKRSContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    playerName: string;
    confirmed: boolean;
    tradeStatus: TradeRecord["status"];
    cards: ResolvedOfferCard[];
    extraCardCount: number;
    chips: OfferChip[];
  }
): void {
  const { x, y, w, h, playerName, confirmed, tradeStatus, cards, extraCardCount, chips } = opts;

  ctx.save();

  // Panel surface
  const bgGrad = ctx.createLinearGradient(x, y, x, y + h);
  bgGrad.addColorStop(0, confirmed ? "#13221B" : "#111A15");
  bgGrad.addColorStop(1, "#0B120E");
  drawRoundedRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // Luminous border based on state
  const borderStroke =
    tradeStatus === "cancelled"
      ? "rgba(217, 72, 91, 0.42)"
      : confirmed || tradeStatus === "completed"
        ? "rgba(104, 228, 174, 0.72)"
        : "rgba(221, 208, 184, 0.24)";
  ctx.strokeStyle = borderStroke;
  ctx.lineWidth = confirmed || tradeStatus === "completed" ? 1.8 : 1.2;
  ctx.stroke();

  // Subtle top shimmer highlight inside panel
  if (confirmed || tradeStatus === "completed") {
    const glow = ctx.createLinearGradient(x, y, x + w, y);
    glow.addColorStop(0, "rgba(104, 228, 174, 0)");
    glow.addColorStop(0.5, "rgba(104, 228, 174, 0.55)");
    glow.addColorStop(1, "rgba(104, 228, 174, 0)");
    ctx.strokeStyle = glow;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 18, y + 1);
    ctx.lineTo(x + w - 18, y + 1);
    ctx.stroke();
  }

  // Header row: Player name + status pill
  const headerY = y + 26;
  const badgeText =
    tradeStatus === "completed"
      ? "✓ SWAPPED"
      : tradeStatus === "cancelled"
        ? "CANCELLED"
        : confirmed
          ? "✓ CONFIRMED"
          : "WAITING";

  ctx.font = `700 11px ${EDITORIAL_FONTS.mono}`;
  const badgeW = Math.ceil(ctx.measureText(badgeText).width) + 22;
  const badgeH = 24;
  const badgeX = x + w - 16 - badgeW;
  const badgeY = headerY - badgeH / 2;

  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 6);
  if (tradeStatus === "cancelled") {
    ctx.fillStyle = "rgba(217, 72, 91, 0.18)";
    ctx.strokeStyle = "rgba(217, 72, 91, 0.55)";
  } else if (confirmed || tradeStatus === "completed") {
    ctx.fillStyle = "rgba(76, 201, 155, 0.18)";
    ctx.strokeStyle = "rgba(104, 228, 174, 0.65)";
  } else {
    ctx.fillStyle = "rgba(230, 194, 103, 0.14)";
    ctx.strokeStyle = "rgba(230, 194, 103, 0.48)";
  }
  ctx.lineWidth = 1;
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle =
    tradeStatus === "cancelled"
      ? "#F28B96"
      : confirmed || tradeStatus === "completed"
        ? "#7CEEC0"
        : "#F0D17B";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, badgeX + badgeW / 2, headerY + 0.5);

  // Collector name
  ctx.textAlign = "left";
  ctx.font = `700 17px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  const maxNameW = badgeX - (x + 18) - 10;
  const displayLabel = truncateText(ctx, `${playerName}'s Offer`, maxNameW);
  ctx.fillText(displayLabel, x + 18, headerY);

  // Subtle divider under header
  ctx.strokeStyle = "rgba(221, 208, 184, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 16, y + 48);
  ctx.lineTo(x + w - 16, y + 48);
  ctx.stroke();

  const contentX = x + 16;
  const contentW = w - 32;
  let cursorY = y + 60;

  // Empty state if nothing offered
  if (cards.length === 0 && chips.length === 0) {
    const emptyH = 104;
    drawRoundedRect(ctx, contentX, cursorY + 8, contentW, emptyH, 10);
    ctx.fillStyle = "rgba(7, 12, 9, 0.55)";
    ctx.fill();
    ctx.strokeStyle = "rgba(221, 208, 184, 0.16)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Dashed mini card silhouette
    ctx.save();
    ctx.setLineDash([4, 4]);
    drawRoundedRect(ctx, contentX + 18, cursorY + 24, 50, 70, 6);
    ctx.strokeStyle = "rgba(221, 208, 184, 0.28)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `600 16px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = "rgba(244, 239, 228, 0.72)";
    ctx.fillText("Nothing offered yet", contentX + 86, cursorY + 48);

    ctx.font = `400 12.5px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = "rgba(221, 208, 184, 0.45)";
    ctx.fillText("Type a card code or amount in chat", contentX + 86, cursorY + 72);

    ctx.restore();
    return;
  }

  // Render offered card rows (max 3 visible)
  const rowH = cards.length >= 3 ? 64 : 74;
  const rowGap = 8;

  for (const card of cards) {
    const isLowPrint = card.printNumber > 0 && card.printNumber <= 9;
    const isHighStar = card.stars >= 5;

    const cardGrad = ctx.createLinearGradient(contentX, cursorY, contentX + contentW, cursorY + rowH);
    cardGrad.addColorStop(0, isHighStar || isLowPrint ? "rgba(44, 36, 18, 0.78)" : "rgba(22, 33, 27, 0.85)");
    cardGrad.addColorStop(1, "rgba(12, 18, 15, 0.92)");
    drawRoundedRect(ctx, contentX, cursorY, contentW, rowH, 10);
    ctx.fillStyle = cardGrad;
    ctx.fill();
    ctx.strokeStyle =
      isHighStar || isLowPrint ? "rgba(230, 194, 103, 0.58)" : "rgba(221, 208, 184, 0.22)";
    ctx.lineWidth = isHighStar || isLowPrint ? 1.4 : 1;
    ctx.stroke();

    // Portrait thumbnail
    const thumbH = rowH - 12;
    const thumbW = Math.round(thumbH * 0.74);
    const thumbX = contentX + 8;
    const thumbY = cursorY + 6;
    if (card.portrait) {
      drawCoverThumbnail(ctx, card.portrait, thumbX, thumbY, thumbW, thumbH, 6);
    } else {
      drawRoundedRect(ctx, thumbX, thumbY, thumbW, thumbH, 6);
      ctx.fillStyle = "#17241D";
      ctx.fill();
    }
    drawRoundedRect(ctx, thumbX, thumbY, thumbW, thumbH, 6);
    ctx.strokeStyle = isHighStar || isLowPrint ? "rgba(245, 200, 76, 0.65)" : "rgba(221, 208, 184, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Text column
    const textX = thumbX + thumbW + 12;
    const textMaxW = contentX + contentW - textX - 12;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    // Character Name
    ctx.font = `700 15.5px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = EDITORIAL_COLORS.ivory;
    ctx.fillText(truncateText(ctx, card.name, textMaxW), textX, cursorY + rowH * 0.33);

    // Code pill + print + stars row
    const metaY = cursorY + rowH * 0.7;
    const codeText = `[${card.code}]`;
    ctx.font = `700 11.5px ${EDITORIAL_FONTS.mono}`;
    const codeW = Math.ceil(ctx.measureText(codeText).width) + 12;
    drawRoundedRect(ctx, textX, metaY - 10, codeW, 20, 4);
    ctx.fillStyle = "rgba(8, 13, 10, 0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(221, 208, 184, 0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#E8DEC8";
    ctx.fillText(codeText, textX + 6, metaY + 0.5);

    let metaCursorX = textX + codeW + 8;
    if (card.printNumber > 0) {
      const printText = `· #${card.printNumber}`;
      ctx.font = `700 12px ${EDITORIAL_FONTS.mono}`;
      ctx.fillStyle = isLowPrint ? "#F5C84C" : "rgba(221, 208, 184, 0.72)";
      ctx.fillText(printText, metaCursorX, metaY + 0.5);
      metaCursorX += ctx.measureText(printText).width + 8;
    }

    drawStarRow(ctx, metaCursorX, metaY + 0.5, card.stars, 12);

    cursorY += rowH + rowGap;
  }

  if (extraCardCount > 0) {
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `600 11.5px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = "rgba(230, 194, 103, 0.85)";
    ctx.fillText(`+ ${extraCardCount} more card${extraCardCount === 1 ? "" : "s"} in offer`, contentX + 4, cursorY + 8);
    cursorY += 22;
  }

  // Render Currency & Item Chips (flow-wrapped)
  if (chips.length > 0) {
    cursorY += 4;
    let chipX = contentX;
    let chipY = cursorY;
    const chipH = 29;
    const chipGapX = 7;
    const chipGapY = 7;
    const maxY = y + h - 36;

    for (let i = 0; i < chips.length; i += 1) {
      const chip = chips[i];
      ctx.font = `600 12.5px ${EDITORIAL_FONTS.display}`;
      const iconW = chip.icon ? 18 : 8;
      const chipW = Math.min(contentW, Math.ceil(ctx.measureText(chip.label).width) + iconW + 24);

      if (chipX + chipW > contentX + contentW && chipX > contentX) {
        chipX = contentX;
        chipY += chipH + chipGapY;
      }
      if (chipY > maxY) {
        const remaining = chips.length - i;
        ctx.font = `600 11px ${EDITORIAL_FONTS.mono}`;
        ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
        ctx.fillText(`+${remaining} more`, contentX, y + h - 14);
        break;
      }

      drawRoundedRect(ctx, chipX, chipY, chipW, chipH, 7);
      ctx.fillStyle = "rgba(9, 15, 12, 0.9)";
      ctx.fill();
      ctx.strokeStyle = "rgba(221, 208, 184, 0.24)";
      ctx.lineWidth = 1;
      ctx.stroke();

      if (chip.icon) {
        ctx.drawImage(chip.icon, chipX + 8, chipY + (chipH - 17) / 2, 17, 17);
      } else {
        drawDiamondPip(ctx, chipX + 12, chipY + chipH / 2, 4, chip.accentHex);
      }

      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = EDITORIAL_COLORS.ivory;
      ctx.fillText(chip.label, chipX + (chip.icon ? 30 : 21), chipY + chipH / 2 + 0.5);

      chipX += chipW + chipGapX;
    }
  }

  ctx.restore();
}

export interface RenderTradeSessionOptions {
  initiatorName?: string;
  partnerName?: string;
  statusNote?: string;
}

export async function renderTradeSessionPng(
  db: KageraDatabase,
  trade: TradeRecord,
  options: RenderTradeSessionOptions = {}
): Promise<Buffer> {
  const W = TRADE_UI_W;
  const H = TRADE_UI_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // 1. Deep Obsidian-Pine Art-Book Backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, "#080E0B");
  bgGrad.addColorStop(0.5, "#0C1510");
  bgGrad.addColorStop(1, "#070C09");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient gold & emerald studio glow
  const topGlow = ctx.createRadialGradient(W * 0.5, 40, 10, W * 0.5, 40, 420);
  topGlow.addColorStop(0, "rgba(230, 194, 103, 0.09)");
  topGlow.addColorStop(1, "rgba(230, 194, 103, 0)");
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, W, H);

  // Outer museum frame border + corner diamond ornaments
  drawRoundedRect(ctx, 14, 14, W - 28, H - 28, 16);
  ctx.strokeStyle = "rgba(221, 208, 184, 0.24)";
  ctx.lineWidth = 1.25;
  ctx.stroke();

  drawCelestialStar(ctx, W / 2, 14, 7, 10, EDITORIAL_COLORS.gold);
  drawDiamondPip(ctx, 26, 26, 3.5, EDITORIAL_COLORS.gold);
  drawDiamondPip(ctx, W - 26, 26, 3.5, EDITORIAL_COLORS.gold);
  drawDiamondPip(ctx, 26, H - 26, 3.5, EDITORIAL_COLORS.gold);
  drawDiamondPip(ctx, W - 26, H - 26, 3.5, EDITORIAL_COLORS.gold);

  // 2. Top Header Bar
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `700 10.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText("KAGERA EXCHANGE · ATOMIC ESCROW", 36, 39);

  ctx.font = `700 26px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  const headerTitle =
    trade.status === "completed"
      ? "Trade Completed"
      : trade.status === "cancelled"
        ? "Trade Cancelled"
        : "Trade Session";
  ctx.fillText(headerTitle, 36, 67);

  // Trade ID Pill next to title
  const titleW = ctx.measureText(headerTitle).width;
  const idX = 36 + titleW + 14;
  ctx.font = `700 12.5px ${EDITORIAL_FONTS.mono}`;
  const idW = Math.ceil(ctx.measureText(trade.id).width) + 20;
  drawRoundedRect(ctx, idX, 55, idW, 24, 6);
  ctx.fillStyle = "rgba(230, 194, 103, 0.12)";
  ctx.fill();
  ctx.strokeStyle = "rgba(230, 194, 103, 0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#F0D17B";
  ctx.textAlign = "center";
  ctx.fillText(trade.id, idX + idW / 2, 67.5);

  // Top-right overall lock indicator
  const confirmedCount = (trade.initiatorConfirmed ? 1 : 0) + (trade.partnerConfirmed ? 1 : 0);
  const topPillText =
    trade.status === "completed"
      ? "✓ SWAPPED ATOMICALLY"
      : trade.status === "cancelled"
        ? "✕ SESSION CLOSED"
        : confirmedCount === 1
          ? "1 / 2 LOCKED IN"
          : "0 / 2 CONFIRMED";
  ctx.font = `700 11.5px ${EDITORIAL_FONTS.mono}`;
  const topPillW = Math.ceil(ctx.measureText(topPillText).width) + 26;
  const topPillX = W - 36 - topPillW;
  drawRoundedRect(ctx, topPillX, 51, topPillW, 28, 7);
  if (trade.status === "cancelled") {
    ctx.fillStyle = "rgba(217, 72, 91, 0.16)";
    ctx.strokeStyle = "rgba(217, 72, 91, 0.55)";
  } else if (trade.status === "completed" || confirmedCount > 0) {
    ctx.fillStyle = "rgba(76, 201, 155, 0.16)";
    ctx.strokeStyle = "rgba(104, 228, 174, 0.55)";
  } else {
    ctx.fillStyle = "rgba(230, 194, 103, 0.12)";
    ctx.strokeStyle = "rgba(230, 194, 103, 0.42)";
  }
  ctx.lineWidth = 1;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle =
    trade.status === "cancelled"
      ? "#F28B96"
      : trade.status === "completed" || confirmedCount > 0
        ? "#7CEEC0"
        : "#F0D17B";
  ctx.textAlign = "center";
  ctx.fillText(topPillText, topPillX + topPillW / 2, 65.5);

  // 3. Status Banner Strip
  const bannerX = 36;
  const bannerY = 92;
  const bannerW = W - 72;
  const bannerH = 34;
  drawRoundedRect(ctx, bannerX, bannerY, bannerW, bannerH, 8);
  ctx.fillStyle =
    trade.status === "completed"
      ? "rgba(42, 86, 65, 0.34)"
      : trade.status === "cancelled"
        ? "rgba(110, 32, 42, 0.34)"
        : "rgba(62, 49, 24, 0.34)";
  ctx.fill();
  ctx.strokeStyle =
    trade.status === "completed"
      ? "rgba(104, 228, 174, 0.35)"
      : trade.status === "cancelled"
        ? "rgba(217, 72, 91, 0.35)"
        : "rgba(230, 194, 103, 0.32)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const initLabel = options.initiatorName?.trim() || `Collector #${trade.initiatorId.slice(-4)}`;
  const partLabel = options.partnerName?.trim() || `Collector #${trade.partnerId.slice(-4)}`;

  const cleanStatusText =
    trade.status === "completed"
      ? `Trade completed — all cards and currencies swapped between ${initLabel} & ${partLabel}.`
      : trade.status === "cancelled"
        ? `Trade session cancelled — all offers returned.`
        : trade.initiatorConfirmed && !trade.partnerConfirmed
          ? `Waiting for ${partLabel} to confirm · ${initLabel} has locked in.`
          : trade.partnerConfirmed && !trade.initiatorConfirmed
            ? `Waiting for ${initLabel} to confirm · ${partLabel} has locked in.`
            : options.statusNote
              ? options.statusNote.replace(/<@!?\d+>/g, "Collector").replace(/[*`]/g, "")
              : `Live trade active between ${initLabel} and ${partLabel} · Both must confirm to swap.`;

  drawDiamondPip(
    ctx,
    bannerX + 16,
    bannerY + bannerH / 2,
    4,
    trade.status === "completed"
      ? "#7CEEC0"
      : trade.status === "cancelled"
        ? "#F28B96"
        : "#F0D17B"
  );
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `500 13.5px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncateText(ctx, cleanStatusText, bannerW - 44), bannerX + 30, bannerY + bannerH / 2 + 0.5);

  // 4. Resolve both sides concurrently
  const [initData, partData] = await Promise.all([
    resolveSideData(
      db,
      trade.initiatorCards,
      trade.initiatorGold,
      trade.initiatorTickets,
      trade.initiatorItems
    ),
    resolveSideData(
      db,
      trade.partnerCards,
      trade.partnerGold,
      trade.partnerTickets,
      trade.partnerItems
    ),
  ]);

  const panelY = 140;
  const panelH = 358;
  const panelW = 434;

  drawOfferPanel(ctx, {
    x: 36,
    y: panelY,
    w: panelW,
    h: panelH,
    playerName: initLabel,
    confirmed: trade.initiatorConfirmed,
    tradeStatus: trade.status,
    cards: initData.cards,
    extraCardCount: initData.extraCardCount,
    chips: initData.chips,
  });

  drawOfferPanel(ctx, {
    x: W - 36 - panelW,
    y: panelY,
    w: panelW,
    h: panelH,
    playerName: partLabel,
    confirmed: trade.partnerConfirmed,
    tradeStatus: trade.status,
    cards: partData.cards,
    extraCardCount: partData.extraCardCount,
    chips: partData.chips,
  });

  // Center Exchange Medallion (⇄)
  const cx = W / 2;
  const cy = panelY + panelH / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fillStyle = "#101914";
  ctx.fill();
  ctx.strokeStyle =
    trade.status === "completed" ? "rgba(104, 228, 174, 0.7)" : "rgba(230, 194, 103, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Crisp left/right exchange arrows drawn geometrically (never depends on Unicode glyph support!)
  ctx.strokeStyle = trade.status === "completed" ? "#7CEEC0" : "#F0D17B";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Top right-pointing arrow
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy - 5);
  ctx.lineTo(cx + 9, cy - 5);
  ctx.moveTo(cx + 4, cy - 9.5);
  ctx.lineTo(cx + 9, cy - 5);
  ctx.lineTo(cx + 4, cy - 0.5);
  // Bottom left-pointing arrow
  ctx.moveTo(cx + 9, cy + 5);
  ctx.lineTo(cx - 9, cy + 5);
  ctx.moveTo(cx - 4, cy + 0.5);
  ctx.lineTo(cx - 9, cy + 5);
  ctx.lineTo(cx - 4, cy + 9.5);
  ctx.stroke();
  ctx.restore();

  // 5. Bottom Quick-Hint Strip
  const footY = 514;
  const footH = 36;
  drawRoundedRect(ctx, 36, footY, W - 72, footH, 8);
  ctx.fillStyle = "rgba(8, 14, 11, 0.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(221, 208, 184, 0.16)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `500 12.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = "rgba(221, 208, 184, 0.76)";
  ctx.fillText(
    "CHAT TO ADD:  rc84 (card)  ·  250 gold · 3 tickets · 10 ink  ·  -rc84 or 0 gold (remove)",
    W / 2,
    footY + footH / 2 + 0.5
  );

  return canvas.toBuffer("image/png");
}

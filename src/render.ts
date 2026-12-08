import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";

export interface DropCard {
  characterId: number;
  name: string;
  series: string;
  printNumber: number;
  condition: number;
  code: string;
  wishlistCount: number;
  isWishlisted?: boolean;
}

export interface CardFrameTheme {
  outline: string;
  highlight: string;
  light: string;
  mid: string;
  shadow: string;
  groove: string;
  accentText: string;
}

export const COMMON_SILVER_THEME: CardFrameTheme = {
  outline: "#13151A",
  highlight: "#DCE0E6",
  light: "#B6BDC7",
  mid: "#8D94A1",
  shadow: "#5E6572",
  groove: "#393E48",
  accentText: "#C5CBD5",
};

function buildChamferRectPath(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  c: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

export function getPrintTierLabel(printNumber: number): string {
  if (printNumber <= 9) return "LOW PRINT";
  if (printNumber <= 99) return "MID PRINT";
  return "PRINT";
}

function drawSlotBadge(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  slotNumber: number,
  theme: CardFrameTheme
): void {
  const s = 26;
  const c = 4;

  ctx.save();
  buildChamferRectPath(ctx, x, y, s, s, c);
  ctx.fillStyle = "rgba(18, 20, 26, 0.88)";
  ctx.fill();
  ctx.strokeStyle = theme.light;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#F4F6F9";
  ctx.font = 'bold 14px "Liberation Sans", "DejaVu Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(slotNumber), x + s / 2, y + s / 2 + 0.5);
  ctx.restore();
}

function drawWishlistedTag(
  ctx: SKRSContext2D,
  rightEdgeX: number,
  y: number
): void {
  const tagW = 78;
  const tagH = 24;
  const x = rightEdgeX - tagW;

  ctx.save();
  buildChamferRectPath(ctx, x, y, tagW, tagH, 4);
  ctx.fillStyle = "rgba(43, 16, 25, 0.92)";
  ctx.fill();
  ctx.strokeStyle = "#F06478";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.font = 'bold 11px "Liberation Sans", "DejaVu Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#FF8496";
  ctx.fillText("♥ WISHED", x + tagW / 2, y + tagH / 2 + 0.5);
  ctx.restore();
}

function drawConditionFooter(
  ctx: SKRSContext2D,
  ix: number,
  iw: number,
  footerY: number,
  condition: number,
  theme: CardFrameTheme
): void {
  const total = 4;
  const filledCount = Math.max(0, Math.min(total, condition));
  const spacing = 16;
  const groupW = (total - 1) * spacing + 14;
  const cx = ix + iw / 2;
  const startX = cx - ((total - 1) * spacing) / 2;

  ctx.save();
  ctx.font = 'bold 13px "DejaVu Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let i = 0; i < total; i++) {
    const sx = startX + i * spacing;
    const isFilled = i < filledCount;
    ctx.fillStyle = isFilled ? "#D5DBE4" : "#3B404D";
    ctx.fillText(isFilled ? "★" : "☆", sx, footerY);
  }

  const lineGap = 12;
  const lineMargin = 16;
  const leftLineStart = ix + lineMargin;
  const leftLineEnd = cx - groupW / 2 - lineGap;
  const rightLineStart = cx + groupW / 2 + lineGap;
  const rightLineEnd = ix + iw - lineMargin;

  ctx.strokeStyle = theme.shadow;
  ctx.lineWidth = 1.3;
  ctx.lineCap = "round";
  if (leftLineEnd > leftLineStart + 6) {
    ctx.beginPath();
    ctx.moveTo(leftLineStart, footerY);
    ctx.lineTo(leftLineEnd, footerY);
    ctx.stroke();
  }
  if (rightLineEnd > rightLineStart + 6) {
    ctx.beginPath();
    ctx.moveTo(rightLineStart, footerY);
    ctx.lineTo(rightLineEnd, footerY);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPrintAndWishlistPanel(
  ctx: SKRSContext2D,
  ix: number,
  iw: number,
  boxY: number,
  card: DropCard,
  theme: CardFrameTheme
): void {
  const marginX = 14;
  const bx = ix + marginX;
  const bw = iw - marginX * 2;
  const bh = 62;
  const midX = bx + bw / 2;

  ctx.save();
  // Clean recessed stat container
  buildChamferRectPath(ctx, bx, boxY, bw, bh, 5);
  ctx.fillStyle = "#171A23";
  ctx.fill();
  ctx.strokeStyle = card.isWishlisted ? "rgba(240, 100, 120, 0.55)" : "#2B303D";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Center vertical divider
  ctx.beginPath();
  ctx.moveTo(midX, boxY + 10);
  ctx.lineTo(midX, boxY + bh - 10);
  ctx.strokeStyle = "#2E3342";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const leftCx = bx + bw * 0.25;
  const rightCx = bx + bw * 0.75;
  const labelY = boxY + 16;
  const valueY = boxY + 41;

  // LEFT STAT: PRINT NUMBER (focal hero stat)
  const isLowPrint = card.printNumber <= 9;
  const printLabel = getPrintTierLabel(card.printNumber);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = 'bold 10px "JetBrains Mono", "DejaVu Sans Mono", monospace';
  ctx.fillStyle = isLowPrint ? theme.highlight : "#8B93A3";
  ctx.fillText(printLabel, leftCx, labelY);

  ctx.font = 'bold 22px "JetBrains Mono", "DejaVu Sans Mono", monospace';
  ctx.fillStyle = isLowPrint ? "#FFFFFF" : "#E4E8F0";
  ctx.fillText(`#${card.printNumber}`, leftCx, valueY, bw * 0.44);

  // RIGHT STAT: WISHLISTS (focal hero stat)
  ctx.font = 'bold 10px "JetBrains Mono", "DejaVu Sans Mono", monospace';
  ctx.fillStyle = card.isWishlisted ? "#FF8496" : "#8B93A3";
  ctx.fillText("WISHLISTS", rightCx, labelY);

  // Measure heart + number together so they center cleanly
  const countStr = String(card.wishlistCount);
  ctx.font = 'bold 18px "DejaVu Sans", sans-serif';
  const heartW = ctx.measureText("♥").width;
  ctx.font = 'bold 21px "JetBrains Mono", "DejaVu Sans Mono", monospace';
  const numW = ctx.measureText(countStr).width;
  const gap = 5;
  const totalW = heartW + gap + numW;
  const startX = rightCx - totalW / 2;

  ctx.textAlign = "left";
  ctx.font = 'bold 18px "DejaVu Sans", sans-serif';
  ctx.fillStyle = card.isWishlisted ? "#F06478" : "#D67B8B";
  ctx.fillText("♥", startX, valueY);

  ctx.font = 'bold 21px "JetBrains Mono", "DejaVu Sans Mono", monospace';
  ctx.fillStyle = card.isWishlisted ? "#FFFFFF" : "#E4E8F0";
  ctx.fillText(countStr, startX + heartW + gap, valueY);

  ctx.restore();
}

function drawCard(
  ctx: SKRSContext2D,
  card: DropCard,
  slotIndex: number,
  x: number,
  y: number,
  w: number,
  h: number,
  theme: CardFrameTheme = COMMON_SILVER_THEME
): void {
  const outerChamfer = 9;
  const frameInset = 14;
  const innerChamfer = 5;

  const ix = x + frameInset;
  const iy = y + frameInset;
  const iw = w - frameInset * 2;
  const ih = h - frameInset * 2;

  const bannerY = y + 216;
  const bannerH = 42;
  const bannerMidY = bannerY + bannerH / 2;

  // 1. Subtle drop shadow behind card
  ctx.save();
  ctx.translate(-4, 6);
  buildChamferRectPath(ctx, x, y, w, h, outerChamfer);
  ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
  ctx.fill();
  ctx.restore();

  // 2. Simple brushed silver metallic frame (morph-ready neutral base)
  ctx.save();
  buildChamferRectPath(ctx, x, y, w, h, outerChamfer);
  const frameGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  frameGrad.addColorStop(0, theme.highlight);
  frameGrad.addColorStop(0.32, theme.light);
  frameGrad.addColorStop(0.65, theme.mid);
  frameGrad.addColorStop(1, theme.shadow);
  ctx.fillStyle = frameGrad;
  ctx.fill();

  ctx.clip();

  // Top & left light bevel
  ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
  ctx.fillRect(x, y, w, 4);
  ctx.fillRect(x, y, 4, h);

  // Bottom & right shadow bevel
  ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
  ctx.fillRect(x, y + h - 4, w, 4);
  ctx.fillRect(x + w - 4, y, 4, h);

  // Subtle corner miter joins
  ctx.strokeStyle = "rgba(20, 22, 28, 0.35)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 2);
  ctx.lineTo(ix + 2, iy + 2);
  ctx.moveTo(x + w - 2, y + 2);
  ctx.lineTo(ix + iw - 2, iy + 2);
  ctx.moveTo(x + 2, y + h - 2);
  ctx.lineTo(ix + 2, iy + ih - 2);
  ctx.moveTo(x + w - 2, y + h - 2);
  ctx.lineTo(ix + iw - 2, iy + ih - 2);
  ctx.stroke();

  // Subtle inset trim line running evenly around the silver border
  buildChamferRectPath(ctx, x + 6, y + 6, w - 12, h - 12, 6);
  ctx.strokeStyle = theme.groove;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();

  // 3. Inner 3-Zone Content Panel
  ctx.save();
  buildChamferRectPath(ctx, ix, iy, iw, ih, innerChamfer);
  ctx.clip();

  // Zone 1: Artwork Panel
  const artH = bannerY - iy;
  const artGrad = ctx.createLinearGradient(ix, iy, ix, bannerY);
  artGrad.addColorStop(0, "#23262F");
  artGrad.addColorStop(1, "#16181F");
  ctx.fillStyle = artGrad;
  ctx.fillRect(ix, iy, iw, artH);

  // Neutral monogram placeholder (replaced when character art is added)
  const emblemX = ix + iw / 2;
  const emblemY = iy + artH / 2 + 4;

  ctx.beginPath();
  ctx.arc(emblemX, emblemY, 42, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(18, 20, 26, 0.65)";
  ctx.fill();
  ctx.strokeStyle = "rgba(182, 189, 199, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = theme.accentText;
  ctx.font = 'bold 42px "Liberation Sans", "DejaVu Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(card.name.charAt(0).toUpperCase(), emblemX, emblemY + 2);

  // Top-left slot number badge (1, 2, 3)
  drawSlotBadge(ctx, ix + 10, iy + 10, slotIndex + 1, theme);

  // Top-right wishlist highlight tag when the dropping player wishlisted this character
  if (card.isWishlisted) {
    drawWishlistedTag(ctx, ix + iw - 10, iy + 11);
  }

  // Zone 2: Middle Title Banner
  ctx.fillStyle = "#1B1E26";
  ctx.fillRect(ix, bannerY, iw, bannerH);

  // Crisp silver horizontal dividers above & below Title Banner
  for (const divY of [bannerY, bannerY + bannerH]) {
    ctx.fillStyle = theme.outline;
    ctx.fillRect(ix, divY - 2, iw, 4);
    const barGrad = ctx.createLinearGradient(ix, divY, ix + iw, divY);
    barGrad.addColorStop(0, theme.shadow);
    barGrad.addColorStop(0.25, theme.light);
    barGrad.addColorStop(0.5, theme.highlight);
    barGrad.addColorStop(0.75, theme.light);
    barGrad.addColorStop(1, theme.shadow);
    ctx.fillStyle = barGrad;
    ctx.fillRect(ix, divY - 1, iw, 2);
  }

  // Character Name centered in Title Banner
  ctx.save();
  ctx.font = 'bold 20px "Liberation Sans", "DejaVu Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#F5F7FA";
  ctx.fillText(card.name, ix + iw / 2, bannerMidY + 0.5, iw - 24);
  ctx.restore();

  // Zone 3: Bottom Details Panel (Series + Print & Wishlist Hero Focus + Condition Footer)
  const infoY = bannerY + bannerH + 2;
  const infoH = iy + ih - infoY;
  ctx.fillStyle = "#12141A";
  ctx.fillRect(ix, infoY, iw, infoH);

  // Series Name centered neatly above the Print & Wishlist panel
  ctx.save();
  ctx.font = '500 13px "Liberation Sans", "DejaVu Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#AEB5C2";
  ctx.fillText(card.series, ix + iw / 2, infoY + 20, iw - 24);
  ctx.restore();

  // Hero 2-column Print + Wishlist Focus Panel
  drawPrintAndWishlistPanel(ctx, ix, iw, infoY + 36, card, theme);

  // Flanked Condition Stars Footer
  drawConditionFooter(ctx, ix, iw, iy + ih - 19, card.condition, theme);

  ctx.restore(); // End inner window clip

  // 4. Crisp inner & outer outlines
  buildChamferRectPath(ctx, ix, iy, iw, ih, innerChamfer);
  ctx.strokeStyle = theme.outline;
  ctx.lineWidth = 2;
  ctx.stroke();

  buildChamferRectPath(ctx, x, y, w, h, outerChamfer);
  ctx.strokeStyle = theme.outline;
  ctx.lineWidth = 2.2;
  ctx.stroke();
}

export async function renderDropImage(
  cards: DropCard[],
  theme: CardFrameTheme = COMMON_SILVER_THEME
): Promise<Buffer> {
  const cardW = 300;
  const cardH = 420;
  const gap = 24;
  const pad = 24;

  const totalW = pad * 2 + cardW * cards.length + gap * Math.max(0, cards.length - 1);
  const totalH = pad * 2 + cardH;

  const canvas = createCanvas(totalW, totalH);
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, totalW, totalH);

  cards.forEach((card, i) => {
    const cx = pad + i * (cardW + gap);
    const cy = pad;
    drawCard(ctx, card, i, cx, cy, cardW, cardH, theme);
  });

  return await canvas.encode("png");
}
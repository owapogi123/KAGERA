import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import { getCharacterById } from "../web/data/characters";
import { computeCardStats } from "../web/engine/cardStats";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import type { OwnedCard } from "../web/engine/gacha";
import type { CardLegacyProfile, DuelWantedRecord } from "./bountyLegacyService";
import { EDITORIAL_COLORS, EDITORIAL_FONTS } from "./kageraEditorialTheme";
import type { LoadedNodeArtwork } from "./serverArtResolver";

export const LEGACY_CERT_W = 960;
export const LEGACY_CERT_H = 540;
export const WANTED_POSTER_W = 960;
export const WANTED_POSTER_H = 540;

function truncate(ctx: SKRSContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawRoundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawBarcode(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  caption: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  const bars = [2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 2, 3, 1, 2, 1, 3, 1, 2];
  const total = bars.reduce((a, b) => a + b, 0) + bars.length;
  const u = w / total;
  let cx = x;
  for (const b of bars) {
    ctx.fillRect(cx, y, b * u, h);
    cx += (b + 1) * u;
  }
  ctx.font = `700 9px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText(caption, x + w, y + h + 3);
  ctx.restore();
}

// ===========================================================================
// 1. GOTHIC-EDITORIAL HERALDIC CARD LEGACY POSTER PNG (960 × 540)
//    100% hand-coded luxury editorial design: matte obsidian & aged stone
//    colonnade architecture, diagonal crimson argyle silk sash, central
//    pointed heraldic relic shield with radiating gold hairline rays,
//    hanging swallowtail tapestry crest, provenance ledger & autograph seal!
// ===========================================================================

export interface RenderLegacyCertificateOptions {
  card: OwnedCard;
  legacy: CardLegacyProfile;
  ownerName: string;
  dropperName: string;
  autographAuthorName?: string | null;
  wishlistCount: number;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
}

function wrapEditorialLines(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(" ");
        lines.push(truncate(ctx, rest, maxWidth));
        return lines;
      }
    }
  }
  lines.push(truncate(ctx, current, maxWidth));
  return lines.slice(0, maxLines);
}

function drawChevronPill(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tip: number,
  fill: string,
  stroke?: string
): void {
  ctx.beginPath();
  ctx.moveTo(x + tip, y);
  ctx.lineTo(x + w - tip, y);
  ctx.lineTo(x + w, y + h / 2);
  ctx.lineTo(x + w - tip, y + h);
  ctx.lineTo(x + tip, y + h);
  ctx.lineTo(x, y + h / 2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

export async function renderCardLegacyCertificatePng(
  options: RenderLegacyCertificateOptions
): Promise<Buffer> {
  await ensureSignatureFrameLoaded(options.card.cosmetics.frame);

  const W = LEGACY_CERT_W;
  const H = LEGACY_CERT_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const { card, legacy } = options;
  const ch = getCharacterById(card.characterId);
  const stats = computeCardStats(card);

  const OBSIDIAN = "#0A0A0C";
  const STONE_DARK = "#171614";
  const STONE_MID = "#23211D";
  const BONE = "#DDD4BF";
  const BONE_MUTED = "#9B927D";
  const GOLD_LINE = "#C8B88E";
  const CRIMSON = "#D91E2A";
  const CRIMSON_DARK = "#8F1019";

  // 1. Matte Obsidian-Charcoal Architectural Backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0D0C0B");
  bg.addColorStop(0.5, "#11100E");
  bg.addColorStop(1, "#080809");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural stone pillars & lower vaulted colonnade arches (pure flat vector geometry!)
  ctx.save();
  // Vertical gothic stone columns (left & right background framing)
  const columns = [
    { x: 148, w: 30 },
    { x: 300, w: 22 },
    { x: 642, w: 22 },
    { x: 706, w: 28 },
  ];
  for (const col of columns) {
    const colGrad = ctx.createLinearGradient(col.x, 0, col.x + col.w, 0);
    colGrad.addColorStop(0, "#1A1916");
    colGrad.addColorStop(0.5, "#25231E");
    colGrad.addColorStop(1, "#12110F");
    ctx.fillStyle = colGrad;
    ctx.fillRect(col.x, 0, col.w, H);
    // Column capital notches
    ctx.fillStyle = "#2E2B25";
    ctx.fillRect(col.x - 5, 58, col.w + 10, 8);
    ctx.fillRect(col.x - 5, 424, col.w + 10, 8);
  }

  // Lower stone balustrade & shadowed arches
  ctx.fillStyle = STONE_DARK;
  ctx.fillRect(0, 434, W, H - 434);
  ctx.fillStyle = "#0B0B0D";
  for (let ax = 68; ax < W; ax += 156) {
    ctx.beginPath();
    ctx.arc(ax, 540, 58, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "rgba(200, 184, 142, 0.14)";
  ctx.fillRect(0, 434, W, 1.5);
  ctx.restore();

  // 2. Diagonal Regal Crimson Argyle-Diamond Silk Ribbon slashing behind the centerpiece!
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-20, 276);
  ctx.lineTo(W + 20, 174);
  ctx.lineTo(W + 20, 224);
  ctx.lineTo(-20, 326);
  ctx.closePath();
  ctx.fillStyle = CRIMSON_DARK;
  ctx.fill();
  ctx.clip();

  // Argyle diamond check woven pattern along the ribbon
  ctx.translate(W / 2, 250);
  ctx.rotate(-0.105);
  const dW = 34;
  const dH = 44;
  for (let dx = -W; dx <= W; dx += dW) {
    ctx.fillStyle = ((Math.round(dx / dW) & 1) === 0) ? CRIMSON : "#B31520";
    ctx.beginPath();
    ctx.moveTo(dx, -dH / 2);
    ctx.lineTo(dx + dW / 2, 0);
    ctx.lineTo(dx, dH / 2);
    ctx.lineTo(dx - dW / 2, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Subtle ribbon top & bottom dark shadow edges
  ctx.save();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.72)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-20, 276);
  ctx.lineTo(W + 20, 174);
  ctx.moveTo(-20, 326);
  ctx.lineTo(W + 20, 224);
  ctx.stroke();
  ctx.restore();

  // 3. Radiating Fine Gold-Bone Hairline Sunburst Rays behind Center Heraldic Shield
  const shieldCx = 480;
  const shieldCy = 262;
  ctx.save();
  for (let i = 0; i < 36; i++) {
    const ang = (i / 36) * Math.PI * 2;
    const innerR = 134;
    const outerR = i % 3 === 0 ? 236 : i % 2 === 0 ? 198 : 172;
    ctx.strokeStyle =
      i % 3 === 0 ? "rgba(221, 212, 191, 0.42)" : "rgba(200, 184, 142, 0.20)";
    ctx.lineWidth = i % 3 === 0 ? 1.5 : 0.9;
    ctx.beginPath();
    ctx.moveTo(shieldCx + Math.cos(ang) * innerR, shieldCy + Math.sin(ang) * innerR);
    ctx.lineTo(shieldCx + Math.cos(ang) * outerR, shieldCy + Math.sin(ang) * outerR);
    ctx.stroke();
  }
  ctx.restore();

  // 4. CENTERPIECE: Gothic Pointed Heraldic Relic Shield housing the Card
  const shW = 268;
  const shLeft = shieldCx - shW / 2; // 346
  const shRight = shieldCx + shW / 2; // 614
  const shTop = 26;
  const shShoulderY = 434;
  const shTipY = 514;

  const traceShield = (inset = 0) => {
    const l = shLeft + inset;
    const r = shRight - inset;
    const t = shTop + inset;
    const sy = shShoulderY - inset * 0.45;
    const ty = shTipY - inset * 1.15;
    ctx.beginPath();
    ctx.moveTo(l, t);
    ctx.lineTo(r, t);
    ctx.lineTo(r, sy);
    ctx.lineTo(shieldCx, ty);
    ctx.lineTo(l, sy);
    ctx.closePath();
  };

  // Drop shadow behind shield
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.88)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  traceShield(0);
  ctx.fillStyle = "#101013";
  ctx.fill();
  ctx.restore();

  // Inner subtle matte shield gradient
  ctx.save();
  traceShield(0);
  const shGrad = ctx.createLinearGradient(shLeft, shTop, shRight, shTipY);
  shGrad.addColorStop(0, "#1A1918");
  shGrad.addColorStop(0.5, "#111113");
  shGrad.addColorStop(1, "#0B0B0D");
  ctx.fillStyle = shGrad;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = GOLD_LINE;
  ctx.stroke();

  // Inner hairline gothic frame
  traceShield(9);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(200, 184, 142, 0.45)";
  ctx.stroke();

  // Delicate sunburst fan corner ticks at top-left & top-right inside shield
  ctx.strokeStyle = "rgba(200, 184, 142, 0.35)";
  ctx.lineWidth = 1;
  for (let k = 0; k < 5; k++) {
    const aL = 0.15 + k * 0.3;
    ctx.beginPath();
    ctx.moveTo(shLeft + 12, shTop + 12);
    ctx.lineTo(shLeft + 12 + Math.cos(aL) * 28, shTop + 12 + Math.sin(aL) * 28);
    ctx.stroke();

    const aR = Math.PI - 0.15 - k * 0.3;
    ctx.beginPath();
    ctx.moveTo(shRight - 12, shTop + 12);
    ctx.lineTo(shRight - 12 + Math.cos(aR) * 28, shTop + 12 + Math.sin(aR) * 28);
    ctx.stroke();
  }
  ctx.restore();

  // Render live KAGERA card dead-center inside the Gothic Shield
  const cardCanvas = renderCardToCanvas({
    card,
    wishlistCount: options.wishlistCount,
    isWishlisted: false,
    artwork: options.artwork,
    crop: options.crop,
    timeSec: 0,
  });
  const cardW = 224;
  const cardH = 314;
  const cardX = shieldCx - Math.round(cardW / 2);
  const cardY = 66;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  ctx.drawImage(cardCanvas, cardX, cardY, cardW, cardH);
  ctx.restore();

  // Crisp gold hairline border around card inside shield
  ctx.strokeStyle = "rgba(200, 184, 142, 0.55)";
  ctx.lineWidth = 1.25;
  ctx.strokeRect(cardX, cardY, cardW, cardH);

  // Subtle flanking geometric diamonds on the shield rim (reference signature!)
  for (const dx of [shLeft, shRight]) {
    ctx.fillStyle = BONE;
    ctx.beginPath();
    ctx.moveTo(dx, 240);
    ctx.lineTo(dx + 5, 246);
    ctx.lineTo(dx, 252);
    ctx.lineTo(dx - 5, 246);
    ctx.closePath();
    ctx.fill();
  }

  // Sleek horizontal dual nameplate ribbon below the card inside the shield
  const tagY = 398;
  drawChevronPill(ctx, shieldCx - 108, tagY, 114, 24, 9, BONE);
  drawChevronPill(ctx, shieldCx - 2, tagY, 110, 24, 9, CRIMSON);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillStyle = OBSIDIAN;
  ctx.font = `900 11.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(`[${card.code.toUpperCase()}]`, shieldCx - 51, tagY + 12.5);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `900 11.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(`PRINT #${card.printNumber}`, shieldCx + 53, tagY + 12.5);

  // Lower shield tip primary stamp crest
  ctx.fillStyle = GOLD_LINE;
  ctx.font = `800 10.5px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(truncate(ctx, legacy.stamps[0] ?? "ARCHIVE", 160), shieldCx, 450);

  // Subtle bottom point diamond ornament
  ctx.fillStyle = CRIMSON;
  ctx.beginPath();
  ctx.moveTo(shieldCx, 472);
  ctx.lineTo(shieldCx + 5, 479);
  ctx.lineTo(shieldCx, 486);
  ctx.lineTo(shieldCx - 5, 479);
  ctx.closePath();
  ctx.fill();

  // 5. LEFT WING: Luxury Editorial Typography & Battle Record (x = 30..320)
  const lx = 32;
  const lw = 286;

  // Top-left dual chevron tag (`LEGACY` · `GRADE S+`)
  drawChevronPill(ctx, lx, 36, 98, 22, 8, BONE);
  drawChevronPill(ctx, lx + 92, 36, 102, 22, 8, CRIMSON);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = OBSIDIAN;
  ctx.font = `900 10.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("LEGACY", lx + 49, 47.5);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `900 10.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(`GRADE ${legacy.provenanceGrade}`, lx + 143, 47.5);

  // Subtle crimson micro-eyebrow
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = CRIMSON;
  ctx.font = `800 10px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("ARCHIVE PROVENANCE", lx, 72);

  // Dramatic Editorial Display Character Name (wraps cleanly up to 2 lines!)
  ctx.save();
  ctx.font = `900 38px ${EDITORIAL_FONTS.serif}`;
  const nameLines = wrapEditorialLines(ctx, ch.name.toUpperCase(), lw, 2);
  let curNameY = 92;
  for (const line of nameLines) {
    // Hard dark offset shadow
    ctx.fillStyle = OBSIDIAN;
    ctx.fillText(line, lx + 3, curNameY + 3);
    // Warm bone-parchment metallic gradient fill
    const nGrad = ctx.createLinearGradient(lx, curNameY, lx, curNameY + 38);
    nGrad.addColorStop(0, "#F6F0E1");
    nGrad.addColorStop(1, "#B8AB8D");
    ctx.fillStyle = nGrad;
    ctx.fillText(line, lx, curNameY);
    curNameY += 42;
  }
  ctx.restore();

  // Sharp crimson calligraphy slash & star tier pips right beneath character name
  const starsY = curNameY + 6;
  ctx.fillStyle = CRIMSON;
  ctx.fillRect(lx, starsY, 56, 2.5);
  ctx.fillStyle = GOLD_LINE;
  ctx.fillRect(lx + 62, starsY + 0.5, 110, 1);

  ctx.font = `900 16px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = BONE;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("★".repeat(card.stars) + "☆".repeat(5 - card.stars), lx, starsY + 10);

  // Geometric Compass / Astrolabe Emblem + Series / Owner Identity Block (stays cleanly above crimson sash!)
  const astY = nameLines.length > 1 ? starsY + 34 : starsY + 56;
  ctx.save();
  ctx.strokeStyle = "rgba(200, 184, 142, 0.28)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(lx + 24, astY + 18, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(lx + 24, astY + 18, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(lx - 4, astY + 18);
  ctx.lineTo(lx + 52, astY + 18);
  ctx.moveTo(lx + 24, astY - 10);
  ctx.lineTo(lx + 24, astY + 46);
  ctx.stroke();

  // Crimson diamond crest icon inside compass
  ctx.fillStyle = CRIMSON;
  ctx.fillRect(lx + 14, astY + 8, 20, 20);
  ctx.strokeStyle = BONE;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(lx + 14, astY + 8, 20, 20);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `900 11px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(legacy.provenanceGrade, lx + 24, astY + 18.5);
  ctx.restore();

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = BONE_MUTED;
  ctx.font = `800 9.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("SERIES  //  ORIGIN", lx + 58, astY + 2);
  ctx.fillStyle = BONE;
  ctx.font = `800 15px ${EDITORIAL_FONTS.display}`;
  ctx.fillText(truncate(ctx, ch.series.toUpperCase(), lw - 58), lx + 58, astY + 18);

  // Clean Hairline Battle & Market Metrics Grid (2×2 luxury ledger — zero clunky boxes!)
  const gridY = 336;
  ctx.fillStyle = "rgba(200, 184, 142, 0.28)";
  ctx.fillRect(lx, gridY, lw, 1);

  const leftMetrics = [
    { label: "DUEL RECORD", value: `${legacy.duelWins}W – ${legacy.duelLosses}L` },
    { label: "ARENA KOs", value: `${legacy.duelKos}` },
    {
      label: "PEAK SALE",
      value: legacy.highestSaleGold > 0 ? `${legacy.highestSaleGold.toLocaleString()}g` : "UNSOLD",
    },
    { label: "EFFORT", value: `${stats.effort}` },
  ];

  for (let i = 0; i < leftMetrics.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const mx = lx + col * 146;
    const my = gridY + 14 + row * 58;
    ctx.fillStyle = BONE_MUTED;
    ctx.font = `800 9.5px ${EDITORIAL_FONTS.mono}`;
    ctx.fillText(leftMetrics[i].label, mx, my);

    ctx.fillStyle = i === 2 && legacy.highestSaleGold >= 5000 ? "#FFE28A" : BONE;
    ctx.font = `900 22px ${EDITORIAL_FONTS.display}`;
    ctx.fillText(truncate(ctx, leftMetrics[i].value, 138), mx, my + 16);
  }

  // Owner / Dropper line
  ctx.fillStyle = "rgba(200, 184, 142, 0.22)";
  ctx.fillRect(lx, 464, lw, 1);
  ctx.fillStyle = BONE_MUTED;
  ctx.font = `700 11px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(
    truncate(ctx, `OWNER: ${options.ownerName.toUpperCase()}  ·  DROPPER: ${options.dropperName.toUpperCase()}`, lw),
    lx,
    476
  );

  // Subtle corner editorial signature
  ctx.fillStyle = "rgba(221, 212, 191, 0.42)";
  ctx.font = `700 9.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(`KAGERA ARCHIVE  //  ${card.code.toUpperCase()}`, lx, 508);

  // 6. RIGHT WING: Hanging Swallowtail Tapestry Banner + Provenance Ledger + Autograph Seal
  const rx = 640;
  const rw = W - rx - 32; // 288

  // Top-right Hanging Parchment Swallowtail Banner (iconic Arknights sanctuary banner!)
  const banW = 132;
  const banX = W - 32 - banW; // 796
  const banH = 216;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.moveTo(banX, 0);
  ctx.lineTo(banX + banW, 0);
  ctx.lineTo(banX + banW, banH);
  ctx.lineTo(banX + banW / 2, banH - 34);
  ctx.lineTo(banX, banH);
  ctx.closePath();
  const banGrad = ctx.createLinearGradient(banX, 0, banX, banH);
  banGrad.addColorStop(0, "#DDD3BC");
  banGrad.addColorStop(0.65, "#B3A88E");
  banGrad.addColorStop(1, "#7F7663");
  ctx.fillStyle = banGrad;
  ctx.fill();
  ctx.restore();

  // Inner filigree border & radiating crest lines inside hanging tapestry
  ctx.save();
  ctx.strokeStyle = "rgba(18, 17, 15, 0.35)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(banX + 7, 0);
  ctx.lineTo(banX + 7, banH - 12);
  ctx.moveTo(banX + banW - 7, 0);
  ctx.lineTo(banX + banW - 7, banH - 12);
  ctx.stroke();

  // Subtle geometric wings/sun crest at top of tapestry
  const crestCx = banX + banW / 2;
  ctx.strokeStyle = "rgba(18, 17, 15, 0.16)";
  for (let i = -4; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(crestCx, 24);
    ctx.lineTo(crestCx + i * 13, 86);
    ctx.stroke();
  }

  // Bold dark-ink Grade & Seal on the hanging banner
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#161513";
  ctx.font = `900 44px ${EDITORIAL_FONTS.serif}`;
  ctx.fillText(legacy.provenanceGrade, crestCx, 70);

  ctx.fillStyle = "#2A2721";
  ctx.font = `800 9.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("ARCHIVE GRADE", crestCx, 122);
  ctx.fillStyle = CRIMSON_DARK;
  ctx.fillRect(crestCx - 24, 138, 48, 2);
  ctx.fillStyle = "#1E1C18";
  ctx.font = `800 9.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(`${legacy.tradeCount} TRANSFER${legacy.tradeCount === 1 ? "" : "S"}`, crestCx, 148);
  ctx.restore();

  // Earned Legacy Stamps Column tucked cleanly beside the hanging tapestry (x = 640..784)
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = CRIMSON;
  ctx.font = `800 9.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("LEGACY STAMPS", rx, 36);

  let stampY = 58;
  for (const stamp of legacy.stamps.slice(0, 4)) {
    const label = truncate(ctx, stamp.toUpperCase(), 132);
    const isElite =
      label.includes("GENESIS") ||
      label.includes("SIGNED") ||
      label.includes("UNDEFEATED") ||
      label.includes("HIGH-ROLLER");
    ctx.fillStyle = isElite ? "rgba(217, 30, 42, 0.22)" : "rgba(255, 255, 255, 0.06)";
    ctx.fillRect(rx, stampY, 142, 24);
    ctx.fillStyle = isElite ? CRIMSON : GOLD_LINE;
    ctx.fillRect(rx, stampY, 3, 24);

    ctx.fillStyle = isElite ? "#FFF3D6" : BONE;
    ctx.font = `800 10px ${EDITORIAL_FONTS.mono}`;
    ctx.textBaseline = "middle";
    ctx.fillText(label, rx + 10, stampY + 12.5);
    stampY += 32;
  }

  // Provenance Ledger Feed (x = 640..928, y = 250..374)
  const logY = 252;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = GOLD_LINE;
  ctx.font = `800 10px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(
    `PROVENANCE LEDGER  ·  ${legacy.duelDamage.toLocaleString()} DMG`,
    rx,
    logY
  );
  ctx.fillStyle = "rgba(200, 184, 142, 0.30)";
  ctx.fillRect(rx, logY + 17, rw, 1);

  const timelineItems =
    legacy.events.length > 0
      ? legacy.events.slice(0, 3).map((e) => {
          const dt = new Date(e.createdAt).toISOString().slice(5, 10);
          const tag = e.eventType.toUpperCase().replace(/_/g, " ");
          return `${dt} · ${tag} — ${e.note ?? (e.goldAmount ? `${e.goldAmount.toLocaleString()}g` : "Recorded")}`;
        })
      : [
          `${new Date(card.droppedAt).toISOString().slice(5, 10)} · MINTED — Dropped by ${options.dropperName}`,
          `PRINT #${card.printNumber} · ${card.stars}★ ${card.isNaturalMint ? "NATURAL MINT" : "ARCHIVE"}`,
        ];

  ctx.font = `600 11.5px ${EDITORIAL_FONTS.mono}`;
  for (let i = 0; i < timelineItems.length; i++) {
    ctx.fillStyle = i === 0 ? BONE : BONE_MUTED;
    ctx.fillText(truncate(ctx, `▸ ${timelineItems[i]}`, rw), rx, logY + 28 + i * 24);
  }

  // Bottom-Right Permanent Autograph Seal Block (ZERO overlap, generous width!)
  const sigY = 398;
  const sigH = 104;
  ctx.fillStyle = "rgba(18, 17, 15, 0.92)";
  ctx.fillRect(rx, sigY, rw, sigH);
  ctx.strokeStyle = legacy.autographText ? GOLD_LINE : "rgba(200, 184, 142, 0.25)";
  ctx.lineWidth = 1.2;
  ctx.strokeRect(rx, sigY, rw, sigH);
  // Crimson heraldic seal bar on left edge
  ctx.fillStyle = legacy.autographText ? CRIMSON : "#4B463C";
  ctx.fillRect(rx, sigY, 4, sigH);

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = legacy.autographText ? CRIMSON : BONE_MUTED;
  ctx.font = `800 9.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("ORIGINAL DROPPER AUTOGRAPH", rx + 14, sigY + 12);

  if (legacy.autographText) {
    ctx.fillStyle = "#FAF4E4";
    ctx.font = `italic 700 17px ${EDITORIAL_FONTS.serif}`;
    const sigLines = wrapEditorialLines(ctx, `“${legacy.autographText}”`, rw - 28, 2);
    sigLines.forEach((line, idx) => {
      ctx.fillText(line, rx + 14, sigY + 30 + idx * 21);
    });

    const signedDate = legacy.autographAt
      ? new Date(legacy.autographAt).toISOString().slice(0, 10)
      : "";
    ctx.fillStyle = GOLD_LINE;
    ctx.font = `700 10.5px ${EDITORIAL_FONTS.mono}`;
    ctx.fillText(
      truncate(
        ctx,
        `— ${options.autographAuthorName ?? options.dropperName}${signedDate ? `  ·  ${signedDate}` : ""}`,
        rw - 28
      ),
      rx + 14,
      sigY + 78
    );
  } else {
    ctx.fillStyle = BONE_MUTED;
    ctx.font = `italic 600 14px ${EDITORIAL_FONTS.serif}`;
    ctx.fillText("Unsigned Archive Relic", rx + 14, sigY + 34);
    ctx.fillStyle = "rgba(200, 184, 142, 0.65)";
    ctx.font = `700 10.5px ${EDITORIAL_FONTS.mono}`;
    ctx.fillText(
      truncate(ctx, `Original Dropper: ksign ${card.code} <note>`, rw - 28),
      rx + 14,
      sigY + 62
    );
  }

  // Outer fine museum border
  ctx.strokeStyle = "rgba(200, 184, 142, 0.24)";
  ctx.lineWidth = 1;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 2. NEO-POP "WANTED: UNDEFEATED" CHAMPION POSTER PNG (960 × 540)
//    Electric Crimson, Acid Yellow, Halftones, Hazard Tape & Barcode Stamp
// ===========================================================================

export interface RenderWantedPosterOptions {
  champion: DuelWantedRecord;
  championName: string;
  championRating: number;
  championRankName: string;
  aceCard: OwnedCard | null;
  aceArtwork: LoadedNodeArtwork | null;
  aceCrop?: ArtCropConfig;
  totalWantedCount: number;
}

export async function renderWantedPosterPng(
  options: RenderWantedPosterOptions
): Promise<Buffer> {
  if (options.aceCard) {
    await ensureSignatureFrameLoaded(options.aceCard.cosmetics.frame);
  }

  const W = WANTED_POSTER_W;
  const H = WANTED_POSTER_H;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const INK = "#09090D";
  const CRIMSON = "#E8192C";
  const YELLOW = "#FFE600";
  const WHITE = "#FFFFFF";
  const COBALT = "#1652F0";

  // High-impact Neo-Pop Crimson + Sunburst Stage
  ctx.fillStyle = CRIMSON;
  ctx.fillRect(0, 0, W, H);

  // Sunburst rays behind poster
  const cx = 250;
  const cy = 270;
  const rays = 22;
  const step = (Math.PI * 2) / rays;
  for (let i = 0; i < rays; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * 950, cy + Math.sin(a0) * 950);
    ctx.lineTo(cx + Math.cos(a1) * 950, cy + Math.sin(a1) * 950);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? "rgba(255, 230, 0, 0.22)" : "rgba(9, 9, 13, 0.22)";
    ctx.fill();
  }

  // Diagonal dark ink right panel
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(395, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, H);
  ctx.lineTo(340, H);
  ctx.closePath();
  ctx.fill();

  // Acid yellow diagonal slash divider
  ctx.fillStyle = YELLOW;
  ctx.beginPath();
  ctx.moveTo(385, 0);
  ctx.lineTo(405, 0);
  ctx.lineTo(350, H);
  ctx.lineTo(330, H);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = INK;
  ctx.stroke();

  // Ben-Day halftone accent dots
  ctx.fillStyle = "rgba(255, 230, 0, 0.16)";
  for (let y = 50; y < H - 40; y += 16) {
    for (let x = 420; x < W - 30; x += 16) {
      const d = Math.hypot(x - 760, y - 270);
      if (d > 260) continue;
      const r = 4.2 * (1 - d / 260);
      if (r < 1) continue;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Top & Bottom Hazard Tape Stripes
  const drawHazard = (y: number, h: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, W, h);
    ctx.clip();
    ctx.fillStyle = YELLOW;
    ctx.fillRect(0, y, W, h);
    ctx.fillStyle = INK;
    for (let sx = -h; sx < W + h; sx += 34) {
      ctx.beginPath();
      ctx.moveTo(sx, y + h);
      ctx.lineTo(sx + 17, y + h);
      ctx.lineTo(sx + 17 + h, y);
      ctx.lineTo(sx + h, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
  drawHazard(0, 14);
  drawHazard(H - 14, 14);

  // Left: Champion's Ace Card framed in tilted cobalt comic panel
  ctx.save();
  ctx.translate(194, 276);
  ctx.rotate(-0.045);
  ctx.fillStyle = INK;
  ctx.fillRect(-130, -184, 260, 368);
  ctx.fillStyle = COBALT;
  ctx.fillRect(-138, -192, 260, 368);
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = INK;
  ctx.strokeRect(-138, -192, 260, 368);

  if (options.aceCard) {
    const cardCanvas = renderCardToCanvas({
      card: options.aceCard,
      wishlistCount: 0,
      isWishlisted: false,
      artwork: options.aceArtwork,
      crop: options.aceCrop,
      timeSec: 0,
    });
    ctx.drawImage(cardCanvas, -124, -174, 232, 326);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = INK;
    ctx.strokeRect(-124, -174, 232, 326);
  }
  ctx.restore();

  // Right: Bold Neo-Pop WANTED Typography
  const rx = 432;
  const rw = W - rx - 38;

  // White razor-shard eyebrow tag
  ctx.save();
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.moveTo(rx + 12, 46);
  ctx.lineTo(rx + 332, 46);
  ctx.lineTo(rx + 320, 74);
  ctx.lineTo(rx, 74);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = CRIMSON;
  ctx.font = `900 13px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("ARENA BOUNTY NOTICE  //  LIVE", rx + 20, 60);
  ctx.restore();

  // Giant skewed "WANTED" headline
  ctx.save();
  ctx.translate(rx, 134);
  ctx.transform(1, 0, -0.16, 1, 0, 0);
  ctx.font = `900 76px ${EDITORIAL_FONTS.display}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = CRIMSON;
  ctx.fillText("WANTED", 6, 6);
  ctx.lineWidth = 7;
  ctx.strokeStyle = INK;
  ctx.strokeText("WANTED", 0, 0);
  ctx.fillStyle = YELLOW;
  ctx.fillText("WANTED", 0, 0);
  ctx.restore();

  // Champion Name + Streak Pill
  ctx.fillStyle = WHITE;
  ctx.font = `900 34px ${EDITORIAL_FONTS.display}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(truncate(ctx, options.championName.toUpperCase(), rw), rx, 186);

  ctx.fillStyle = "#00D8FF";
  ctx.font = `800 15px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(
    `${options.champion.streakCount}-WIN UNDEFEATED STREAK  ·  ${options.championRating} ELO (${options.championRankName.toUpperCase()})`,
    rx,
    230
  );

  // Giant Bounty Reward Plate
  ctx.save();
  ctx.fillStyle = CRIMSON;
  ctx.beginPath();
  ctx.moveTo(rx + 14, 274);
  ctx.lineTo(rx + rw, 274);
  ctx.lineTo(rx + rw - 14, 376);
  ctx.lineTo(rx, 376);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = YELLOW;
  ctx.stroke();

  ctx.fillStyle = WHITE;
  ctx.font = `800 13px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("DETHRONE REWARD (SERVER-FUNDED)", rx + 26, 288);

  ctx.fillStyle = YELLOW;
  ctx.font = `900 50px ${EDITORIAL_FONTS.display}`;
  ctx.fillText(`${options.champion.bountyGold.toLocaleString()} GOLD`, rx + 24, 310);
  ctx.restore();

  // Call-to-action instructions
  ctx.fillStyle = "#E5E7EB";
  ctx.font = `700 14px ${EDITORIAL_FONTS.display}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(
    "Beat this champion in a PvP kduel @player to claim the entire Gold bounty!",
    rx,
    398
  );
  ctx.fillStyle = "#9CA3AF";
  ctx.font = `700 12px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(
    `BOUNTY GROWS +250g EVERY WIN  ·  ${options.totalWantedCount} ACTIVE WANTED TARGET${options.totalWantedCount === 1 ? "" : "S"}`,
    rx,
    424
  );

  drawBarcode(
    ctx,
    W - 186,
    H - 66,
    148,
    20,
    "rgba(255, 255, 255, 0.78)",
    `KAGERA // WANTED-${options.champion.streakCount}W`
  );

  return canvas.toBuffer("image/png");
}

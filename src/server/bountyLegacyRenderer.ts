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
// 1. GRADED TCG LEGACY CERTIFICATE PNG (960 × 540)
//    100% hand-coded museum obsidian + champagne gold graded slab dossier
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

  // Museum dark obsidian linen background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0C0D12");
  bg.addColorStop(0.55, "#12131A");
  bg.addColorStop(1, "#090A0E");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural grid watermark
  ctx.strokeStyle = "rgba(230, 194, 103, 0.045)";
  ctx.lineWidth = 1;
  for (let gx = 40; gx < W; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 20);
    ctx.lineTo(gx, H - 20);
    ctx.stroke();
  }
  for (let gy = 40; gy < H; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(20, gy);
    ctx.lineTo(W - 20, gy);
    ctx.stroke();
  }

  // Double gold foil certificate border
  ctx.strokeStyle = "rgba(230, 194, 103, 0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.strokeStyle = "rgba(230, 194, 103, 0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(25, 25, W - 50, H - 50);

  // Left: Graded Card Slab Showcase
  const cardCanvas = renderCardToCanvas({
    card,
    wishlistCount: options.wishlistCount,
    isWishlisted: false,
    artwork: options.artwork,
    crop: options.crop,
    timeSec: 0,
  });

  const slabX = 42;
  const slabY = 44;
  const slabW = 304;
  const slabH = 452;

  // Acrylic graded slab casing
  drawRoundedRect(ctx, slabX, slabY, slabW, slabH, 14);
  ctx.fillStyle = "#151721";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(230, 194, 103, 0.45)";
  ctx.stroke();

  // Top PSA-style graded slab label strip
  drawRoundedRect(ctx, slabX + 12, slabY + 12, slabW - 24, 52, 8);
  ctx.fillStyle = "#0B0C10";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#E6C267";
  ctx.stroke();

  ctx.fillStyle = "#E6C267";
  ctx.font = `800 10px ${EDITORIAL_FONTS.mono}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("KAGERA ARCHIVE CERTIFIED", slabX + 22, slabY + 20);

  ctx.fillStyle = "#F5EFE2";
  ctx.font = `800 13px ${EDITORIAL_FONTS.display}`;
  ctx.fillText(
    truncate(ctx, `[${card.code.toUpperCase()}] · #${card.printNumber} · ${card.stars}★`, 185),
    slabX + 22,
    slabY + 36
  );

  // Grade Box on top-right of slab label
  const gradeColor =
    legacy.provenanceGrade === "S+"
      ? "#FFE600"
      : legacy.provenanceGrade === "S"
        ? "#E6C267"
        : legacy.provenanceGrade === "A"
          ? "#38BDF8"
          : "#9CA3AF";
  drawRoundedRect(ctx, slabX + slabW - 64, slabY + 18, 44, 40, 6);
  ctx.fillStyle = gradeColor;
  ctx.fill();
  ctx.fillStyle = "#09090D";
  ctx.font = `900 20px ${EDITORIAL_FONTS.display}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(legacy.provenanceGrade, slabX + slabW - 42, slabY + 39);

  // Card image inside slab
  const cw = 256;
  const chH = 358;
  const cx = slabX + Math.round((slabW - cw) / 2);
  const cy = slabY + 78;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  ctx.drawImage(cardCanvas, cx, cy, cw, chH);
  ctx.restore();

  // Right: Living Provenance Dossier
  const rx = 374;
  const rw = W - rx - 42;

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.font = `800 11px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("LIVING CARD LEGACY  ·  PERMANENT ARCHIVE LEDGER", rx, 46);

  ctx.fillStyle = "#F8F3E8";
  ctx.font = `900 32px ${EDITORIAL_FONTS.display}`;
  ctx.fillText(truncate(ctx, ch.name.toUpperCase(), rw), rx, 66);

  ctx.fillStyle = "#A3ABB8";
  ctx.font = `600 13px ${EDITORIAL_FONTS.display}`;
  ctx.fillText(
    truncate(
      ctx,
      `${ch.series}  ·  Owner: ${options.ownerName}  ·  Dropper: ${options.dropperName}`,
      rw
    ),
    rx,
    106
  );

  // Hairline gold rule
  ctx.fillStyle = "rgba(230, 194, 103, 0.35)";
  ctx.fillRect(rx, 130, rw, 1.5);

  // Earned Legacy Stamp Badges (horizontal pills)
  let px = rx;
  let py = 142;
  ctx.font = `800 11px ${EDITORIAL_FONTS.mono}`;
  for (const stamp of legacy.stamps.slice(0, 5)) {
    const label = stamp.toUpperCase();
    const tw = ctx.measureText(label).width + 20;
    if (px + tw > rx + rw) {
      px = rx;
      py += 30;
    }
    const isElite =
      label.includes("GENESIS") ||
      label.includes("SIGNED") ||
      label.includes("UNDEFEATED") ||
      label.includes("HIGH-ROLLER");
    drawRoundedRect(ctx, px, py, tw, 24, 5);
    ctx.fillStyle = isElite ? "rgba(230, 194, 103, 0.18)" : "rgba(255, 255, 255, 0.06)";
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = isElite ? "#E6C267" : "rgba(255, 255, 255, 0.2)";
    ctx.stroke();

    ctx.fillStyle = isElite ? "#FFE28A" : "#D6DCE6";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, px + 10, py + 12.5);
    px += tw + 8;
  }

  // 4-Column Battle & Market Metrics Strip
  const statY = py + 40;
  const colW = Math.floor((rw - 24) / 4);
  const metrics = [
    { label: "DUEL RECORD", value: `${legacy.duelWins}W – ${legacy.duelLosses}L` },
    { label: "ARENA KOs", value: `${legacy.duelKos}` },
    { label: "PEAK SALE", value: legacy.highestSaleGold > 0 ? `${legacy.highestSaleGold.toLocaleString()}g` : "UNSOLD" },
    { label: "EFFORT", value: `${stats.effort}` },
  ];
  for (let i = 0; i < metrics.length; i++) {
    const mx = rx + i * (colW + 8);
    drawRoundedRect(ctx, mx, statY, colW, 56, 8);
    ctx.fillStyle = "rgba(255, 255, 255, 0.035)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(230, 194, 103, 0.22)";
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#9AA3B2";
    ctx.font = `700 9.5px ${EDITORIAL_FONTS.mono}`;
    ctx.fillText(metrics[i].label, mx + 12, statY + 10);

    ctx.fillStyle = "#F8F3E8";
    ctx.font = `900 18px ${EDITORIAL_FONTS.display}`;
    ctx.fillText(truncate(ctx, metrics[i].value, colW - 22), mx + 12, statY + 26);
  }

  // Provenance Timeline Feed
  const logY = statY + 72;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.font = `800 10.5px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText(
    `PROVENANCE LEDGER  ·  ${legacy.tradeCount} TRANSFER${legacy.tradeCount === 1 ? "" : "S"}  ·  ${legacy.duelDamage.toLocaleString()} TOTAL DUEL DMG`,
    rx,
    logY
  );

  const timelineItems =
    legacy.events.length > 0
      ? legacy.events.slice(0, 3).map((e) => {
          const dt = new Date(e.createdAt).toISOString().slice(0, 10);
          const tag = e.eventType.toUpperCase().replace(/_/g, " ");
          return `[${dt}] ${tag} — ${e.note ?? (e.goldAmount ? `${e.goldAmount.toLocaleString()}g` : "Recorded")}`;
        })
      : [`[${new Date(card.droppedAt).toISOString().slice(0, 10)}] MINTED — Dropped by ${options.dropperName} · Print #${card.printNumber}`];

  ctx.font = `600 12px ${EDITORIAL_FONTS.mono}`;
  for (let i = 0; i < timelineItems.length; i++) {
    ctx.fillStyle = i === 0 ? "#E5E9F0" : "#9BA4B4";
    ctx.fillText(truncate(ctx, `▸ ${timelineItems[i]}`, rw), rx, logY + 22 + i * 21);
  }

  // Bottom: Permanent Autograph Wax Seal Box
  const sigY = 414;
  drawRoundedRect(ctx, rx, sigY, rw, 82, 10);
  ctx.fillStyle = legacy.autographText ? "rgba(230, 194, 103, 0.08)" : "rgba(255, 255, 255, 0.025)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = legacy.autographText ? "#E6C267" : "rgba(255, 255, 255, 0.14)";
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = legacy.autographText ? "#E6C267" : "#7E8796";
  ctx.font = `800 10px ${EDITORIAL_FONTS.mono}`;
  ctx.fillText("ORIGINAL DROPPER AUTOGRAPH", rx + 16, sigY + 12);

  if (legacy.autographText) {
    ctx.fillStyle = "#FFF7E0";
    const sigFontSize = legacy.autographText.length > 28 ? 16 : 20;
    ctx.font = `italic 700 ${sigFontSize}px ${EDITORIAL_FONTS.serif}`;
    ctx.fillText(truncate(ctx, `“${legacy.autographText}”`, rw - 154), rx + 16, sigY + 32);

    const signedDate = legacy.autographAt
      ? new Date(legacy.autographAt).toISOString().slice(0, 10)
      : "";
    ctx.fillStyle = "#C9B37E";
    ctx.font = `700 11px ${EDITORIAL_FONTS.mono}`;
    ctx.fillText(
      `— ${options.autographAuthorName ?? options.dropperName}${signedDate ? ` · ${signedDate}` : ""}`,
      rx + 16,
      sigY + 60
    );
  } else {
    ctx.fillStyle = "#6C7585";
    ctx.font = `italic 600 15px ${EDITORIAL_FONTS.serif}`;
    ctx.fillText("Unsigned — Original Dropper can etch with ksign <code> <note>", rx + 16, sigY + 38);
  }

  drawBarcode(
    ctx,
    rx + rw - 134,
    sigY + 42,
    118,
    18,
    "rgba(230, 194, 103, 0.72)",
    `KGR-${card.code.toUpperCase()}-#${card.printNumber}`
  );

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

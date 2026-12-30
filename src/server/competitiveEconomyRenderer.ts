import { type SKRSContext2D, createCanvas } from "@napi-rs/canvas";
import { CARD_H, CARD_W, ensureSignatureFrameLoaded, renderCardToCanvas } from "../render";
import { getCardGlowById } from "../web/engine/cardGlows";
import type { ArtCropConfig } from "../web/engine/cardLayout";
import type { OwnedCard } from "../web/engine/gacha";
import { DEFAULT_ART_FINISH } from "../web/engine/painterlyPost";
import {
  type BlackMarketCurrency,
  type BlackMarketSlotEntry,
  type ClanCrestId,
  type ClanSummary,
  formatCurrencyLabel,
  formatShortTimeLeft,
} from "./competitiveEconomyService";
import {
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  drawArchitecturalMeter,
  drawCelestialStar,
  drawDiamondPip,
  drawKageraArtBookBackdrop,
  drawStarHairlineRule,
} from "./kageraEditorialTheme";
import type { LoadedNodeArtwork } from "./serverArtResolver";

// Mobile-First Vertical Portrait Dimensions (exact 2:3 ratio!)
export const CLAN_DOSSIER_W = 680;
export const CLAN_DOSSIER_H = 1020;
export const BLACK_MARKET_W = 720;
export const BLACK_MARKET_H = 1080;

function truncateLabel(ctx: SKRSContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

function drawReadingVeil(ctx: SKRSContext2D, W: number, H: number, startY: number): void {
  const veil = ctx.createLinearGradient(0, startY, 0, H);
  veil.addColorStop(0, "rgba(7, 13, 10, 0)");
  veil.addColorStop(0.16, "rgba(7, 13, 10, 0.74)");
  veil.addColorStop(0.9, "rgba(7, 13, 10, 0.84)");
  veil.addColorStop(1, "rgba(7, 13, 10, 0.45)");
  ctx.fillStyle = veil;
  ctx.fillRect(36, startY, W - 72, H - startY - 36);
}

function drawLiveFramedCard(
  ctx: SKRSContext2D,
  card: OwnedCard,
  artwork: LoadedNodeArtwork | null,
  crop: ArtCropConfig | undefined,
  wishlistCount: number,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const cardCanvas = renderCardToCanvas({
    card,
    wishlistCount,
    isWishlisted: false,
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
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.drawImage(cardCanvas, x, y, w, h);
    ctx.restore();
  }
}

function drawClanKamonCrest(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  radius: number,
  crest: ClanCrestId,
  upkeepActive: boolean
): void {
  ctx.save();
  ctx.translate(cx, cy);

  const bg = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius * 1.18);
  bg.addColorStop(0, upkeepActive ? "rgba(164, 37, 34, 0.28)" : "rgba(40, 44, 42, 0.3)");
  bg.addColorStop(0.68, "rgba(9, 16, 12, 0.9)");
  bg.addColorStop(1, "rgba(9, 16, 12, 0)");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.18, 0, Math.PI * 2);
  ctx.fill();

  const accent = upkeepActive ? EDITORIAL_COLORS.gold : "rgba(221, 208, 184, 0.45)";
  const line = upkeepActive ? EDITORIAL_COLORS.parchment : "rgba(221, 208, 184, 0.35)";

  ctx.strokeStyle = line;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(221, 208, 184, 0.32)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.86, 0, Math.PI * 2);
  ctx.stroke();

  drawCelestialStar(ctx, 0, -radius, 7, 10, accent);
  drawCelestialStar(ctx, 0, radius, 7, 10, accent);
  drawDiamondPip(ctx, -radius, 0, 4.5, line);
  drawDiamondPip(ctx, radius, 0, 4.5, line);

  ctx.strokeStyle = accent;
  ctx.fillStyle = accent;
  ctx.lineWidth = 2.4;

  if (crest === "kamon_eclipse") {
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(radius * 0.14, -radius * 0.08, radius * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = EDITORIAL_COLORS.pineDeep;
    ctx.fill();
    ctx.strokeStyle = EDITORIAL_COLORS.vermilionRich;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.56, -Math.PI * 0.75, Math.PI * 0.25);
    ctx.stroke();
    drawCelestialStar(ctx, -radius * 0.16, radius * 0.1, 9, 12, EDITORIAL_COLORS.ivory);
  } else if (crest === "kamon_katana") {
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.rotate(sign * 0.65);
      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.56);
      ctx.lineTo(4.5, radius * 0.28);
      ctx.lineTo(0, radius * 0.36);
      ctx.lineTo(-4.5, radius * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-10, radius * 0.26, 20, 3);
      ctx.fillRect(-2.5, radius * 0.29, 5, radius * 0.24);
      ctx.restore();
    }
    drawDiamondPip(ctx, 0, 0, 7, EDITORIAL_COLORS.vermilionRich);
  } else if (crest === "kamon_lotus") {
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.12);
      ctx.quadraticCurveTo(radius * 0.18, -radius * 0.38, 0, -radius * 0.62);
      ctx.quadraticCurveTo(-radius * 0.18, -radius * 0.38, 0, -radius * 0.12);
      ctx.stroke();
      ctx.restore();
    }
    drawCelestialStar(ctx, 0, 0, 10, 10, EDITORIAL_COLORS.vermilionRich);
  } else if (crest === "kamon_crane") {
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.58);
    ctx.lineTo(radius * 0.54, radius * 0.14);
    ctx.lineTo(radius * 0.12, radius * 0.06);
    ctx.lineTo(0, radius * 0.52);
    ctx.lineTo(-radius * 0.12, radius * 0.06);
    ctx.lineTo(-radius * 0.54, radius * 0.14);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.58);
    ctx.lineTo(0, radius * 0.52);
    ctx.stroke();
    drawCelestialStar(ctx, 0, -radius * 0.1, 8, 8, EDITORIAL_COLORS.ivory);
  } else if (crest === "kamon_star") {
    drawCelestialStar(ctx, 0, 0, radius * 0.58, radius * 0.58, accent);
    drawCelestialStar(ctx, 0, 0, radius * 0.28, radius * 0.28, EDITORIAL_COLORS.pineDeep);
    drawCelestialStar(ctx, 0, 0, radius * 0.16, radius * 0.16, EDITORIAL_COLORS.vermilionRich);
  } else {
    for (const angle of [-0.52, 0, 0.52]) {
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, radius * 0.34);
      ctx.lineTo(0, -radius * 0.54);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-12, -radius * 0.18);
      ctx.lineTo(0, -radius * 0.44);
      ctx.lineTo(12, -radius * 0.18);
      ctx.stroke();
      ctx.restore();
    }
    drawDiamondPip(ctx, 0, radius * 0.34, 7, EDITORIAL_COLORS.vermilionRich);
  }

  ctx.restore();
}

// ===========================================================================
// 1. COLLECTOR CLAN DOSSIER — VERTICAL MOBILE PORTRAIT (680 × 1020)
// ===========================================================================

export interface RenderClanDossierOptions {
  clan: ClanSummary;
  memberNames: Record<string, string>;
  rank?: number | null;
  now?: number;
}

const ROMAN_LEVELS = ["I", "II", "III", "IV", "V"];

export async function renderClanDossierPng(options: RenderClanDossierOptions): Promise<Buffer> {
  const { clan, memberNames, rank } = options;
  const now = options.now ?? Date.now();
  const W = CLAN_DOSSIER_W;
  const H = CLAN_DOSSIER_H;
  const padX = 56;
  const contentW = W - padX * 2;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });
  drawReadingVeil(ctx, W, H, 380);

  const roman = ROMAN_LEVELS[Math.max(0, Math.min(4, clan.level - 1))];
  const upkeepRemMs = Math.max(0, clan.upkeepPaidUntil - now);

  // Top Eyebrow
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 13px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(
    `COLLECTOR CLAN  ·  TIER ${roman} ${clan.levelTitle.toUpperCase()}${rank ? `  ·  RANK #${rank}` : ""}`,
    W / 2,
    62
  );
  ctx.restore();

  // Centered Kamon Crest Medallion
  drawClanKamonCrest(ctx, W / 2, 186, 86, clan.crestEmblem, clan.upkeepActive);

  // [TAG] + Clan Name + Upkeep Status
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `700 18px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(`[ ${clan.tag} ]`, W / 2, 314);

  ctx.font = `italic 700 38px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(truncateLabel(ctx, clan.name, contentW), W / 2, 358);

  ctx.font = `600 15px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = clan.upkeepActive ? EDITORIAL_COLORS.mint : "#F27972";
  ctx.fillText(
    clan.upkeepActive
      ? `UPKEEP ACTIVE · ${formatShortTimeLeft(upkeepRemMs)} left  ·  ${clan.memberCount}/${clan.maxMembers} Members`
      : `UPKEEP DORMANT · Needs ${clan.weeklyUpkeepGold.toLocaleString()}g  ·  ${clan.memberCount}/${clan.maxMembers} Members`,
    W / 2,
    390
  );
  ctx.restore();

  drawStarHairlineRule(ctx, padX, W - padX, 418);

  // 3 Big Essential Metrics (Effort · Drops · Score)
  const stats = [
    { label: "POOLED EFFORT", value: clan.pooledEffort.toLocaleString(), color: EDITORIAL_COLORS.gold },
    { label: "WEEKLY DROPS", value: clan.weeklyDrops.toLocaleString(), color: EDITORIAL_COLORS.ivory },
    { label: "CLAN SCORE", value: clan.clanScore.toLocaleString(), color: EDITORIAL_COLORS.mint },
  ];
  const colW = contentW / 3;
  for (let i = 0; i < 3; i++) {
    const cx = padX + colW * i + colW / 2;
    if (i > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(221, 208, 184, 0.2)";
      ctx.beginPath();
      ctx.moveTo(padX + colW * i, 444);
      ctx.lineTo(padX + colW * i, 514);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `600 12px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
    ctx.fillText(stats[i].label, cx, 458);
    ctx.font = `700 30px ${EDITORIAL_FONTS.serif}`;
    ctx.fillStyle = stats[i].color;
    ctx.fillText(stats[i].value, cx, 500);
    ctx.restore();
  }

  drawStarHairlineRule(ctx, padX, W - padX, 538);

  // Active Perks & Treasury Section
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `600 13px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText("ACTIVE PERKS & TREASURY", W / 2, 574);

  ctx.font = `600 17px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText(
    `+${clan.perks.workGoldBonusPct}% Work Gold   ·   +${clan.perks.workInkBonus} Ink   ·   -${clan.perks.auctionFeeDiscountPct}% Auction Fee`,
    W / 2,
    608
  );

  ctx.font = `600 16px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.parchment;
  ctx.fillText(
    `Treasury: ${clan.treasuryGold.toLocaleString()} Gold  ·  ${clan.treasuryInk.toLocaleString()} Ink`,
    W / 2,
    638
  );
  ctx.restore();

  if (clan.upgradeCostGold !== null && clan.upgradeCostInk !== null) {
    const overallRatio =
      (Math.min(1, clan.treasuryGold / clan.upgradeCostGold) +
        Math.min(1, clan.treasuryInk / clan.upgradeCostInk)) /
      2;
    drawArchitecturalMeter(
      ctx,
      padX,
      664,
      contentW,
      overallRatio,
      EDITORIAL_COLORS.vermilionRich,
      EDITORIAL_COLORS.gold
    );
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `500 12px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
    ctx.fillText(
      `NEXT TIER (LV.${clan.level + 1}): ${clan.upgradeCostGold.toLocaleString()}g + ${clan.upgradeCostInk} Ink`,
      W / 2,
      690
    );
    ctx.restore();
  }

  drawStarHairlineRule(ctx, padX, W - padX, 722);

  // Top 3 Clan Contributors (ongoing live contribution points over time)
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `600 13px ${EDITORIAL_FONTS.display}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText("TOP CLAN CONTRIBUTORS", W / 2, 758);

  const topMembers = clan.members.slice(0, 3);
  topMembers.forEach((m, idx) => {
    const rowY = 804 + idx * 54;
    const rawName = memberNames[m.userId] ?? m.userId;
    const prefix = m.role === "leader" ? "♛" : `#${idx + 1}`;

    ctx.textAlign = "left";
    ctx.font = `600 18px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = m.role === "leader" ? EDITORIAL_COLORS.gold : EDITORIAL_COLORS.ivory;
    ctx.fillText(truncateLabel(ctx, `${prefix}  ${rawName}`, contentW - 210), padX, rowY);

    ctx.textAlign = "right";
    ctx.font = `600 16px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = EDITORIAL_COLORS.parchment;
    const secondary =
      m.contributedGold > 0
        ? `${m.contributedGold.toLocaleString()}g`
        : `${m.weeklyDrops}d`;
    ctx.fillText(`${m.totalContribPts.toLocaleString()} pts · ${secondary}`, W - padX, rowY);

    if (idx < topMembers.length - 1) {
      ctx.strokeStyle = "rgba(221, 208, 184, 0.14)";
      ctx.beginPath();
      ctx.moveTo(padX, rowY + 18);
      ctx.lineTo(W - padX, rowY + 18);
      ctx.stroke();
    }
  });
  ctx.restore();

  return canvas.toBuffer("image/png");
}

// ===========================================================================
// 2. BLACK MARKET 2×2 VERTICAL MOBILE SHOWCASE (720 × 1080)
// ===========================================================================

export interface BlackMarketRenderSlotItem {
  slot: BlackMarketSlotEntry;
  artwork: LoadedNodeArtwork | null;
  crop?: ArtCropConfig;
  wishlistCount: number;
  highestBidderName?: string | null;
}

export interface RenderBlackMarketShowcaseOptions {
  items: BlackMarketRenderSlotItem[];
  now?: number;
}

function getCurrencyAccentColor(currency: BlackMarketCurrency): string {
  if (currency === "gems") return "#A5D8FF";
  if (currency === "ink_essence") return "#E3A7FF";
  return EDITORIAL_COLORS.gold;
}

export async function renderBlackMarketShowcasePng(
  options: RenderBlackMarketShowcaseOptions
): Promise<Buffer> {
  const now = options.now ?? Date.now();
  const W = BLACK_MARKET_W;
  const H = BLACK_MARKET_H;

  await Promise.all(
    options.items.map((item) => ensureSignatureFrameLoaded(item.slot.framePresetId))
  );

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  drawKageraArtBookBackdrop(ctx, W, H, { archCenterRatioX: 0.5 });

  const earliestEnd = options.items.reduce(
    (min, i) => Math.min(min, i.slot.endsAt),
    options.items[0]?.slot.endsAt ?? now
  );
  const timeLeftLabel = formatShortTimeLeft(earliestEnd - now);

  // Masthead
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 700 34px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.ivory;
  ctx.fillText("BLACK MARKET", W / 2, 76);

  ctx.font = `600 13px ${EDITORIAL_FONTS.mono}`;
  ctx.fillStyle = EDITORIAL_COLORS.gold;
  ctx.fillText(`CLOSES IN ${timeLeftLabel.toUpperCase()}  ·  100% BURN SINK`, W / 2, 102);
  ctx.restore();

  drawStarHairlineRule(ctx, 48, W - 48, 122);

  // 2×2 Mobile Pedestal Grid (HUGE crisp cards on phones!)
  const marginX = 48;
  const gapX = 24;
  const gapY = 24;
  const pedW = Math.floor((W - marginX * 2 - gapX) / 2); // 300px
  const pedH = 414;
  const startY = 144;
  const cardW = 186;
  const cardH = 260;

  options.items.slice(0, 4).forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const px = marginX + col * (pedW + gapX);
    const py = startY + row * (pedH + gapY);
    const cx = px + pedW / 2;
    const { slot } = item;
    const currencyColor = getCurrencyAccentColor(slot.currency);

    ctx.save();
    ctx.fillStyle = "rgba(8, 15, 11, 0.72)";
    ctx.fillRect(px, py, pedW, pedH);
    ctx.strokeStyle = "rgba(221, 208, 184, 0.24)";
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, pedW - 1, pedH - 1);

    // Corner brackets
    const t = 12;
    ctx.strokeStyle = EDITORIAL_COLORS.parchment;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(px, py + t);
    ctx.lineTo(px, py);
    ctx.lineTo(px + t, py);
    ctx.moveTo(px + pedW - t, py);
    ctx.lineTo(px + pedW, py);
    ctx.lineTo(px + pedW, py + t);
    ctx.moveTo(px, py + pedH - t);
    ctx.lineTo(px, py + pedH);
    ctx.lineTo(px + t, py + pedH);
    ctx.moveTo(px + pedW - t, py + pedH);
    ctx.lineTo(px + pedW, py + pedH);
    ctx.lineTo(px + pedW, py + pedH - t);
    ctx.stroke();

    // Header inside pedestal
    ctx.textAlign = "left";
    ctx.font = `700 15px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = EDITORIAL_COLORS.ivory;
    ctx.fillText(`SLOT ${slot.slotLetter}`, px + 16, py + 28);

    ctx.textAlign = "right";
    ctx.font = `700 12px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = currencyColor;
    ctx.fillText(formatCurrencyLabel(slot.currency).toUpperCase(), px + pedW - 16, py + 27);
    ctx.restore();

    const previewCard: OwnedCard = {
      code: `bm${slot.slotLetter.toLowerCase()}0`,
      characterId: slot.characterId,
      printNumber: slot.printNumber,
      stars: slot.stars,
      isNaturalMint: slot.stars === 5,
      droppedAt: slot.createdAt,
      frameInstanceId: slot.framePresetId !== "common_silver" ? `bm_prev_f_${slot.slotLetter}` : null,
      auraInstanceId: slot.auraPresetId !== "none" ? `bm_prev_a_${slot.slotLetter}` : null,
      cosmetics: {
        frame: slot.framePresetId,
        morph: "default_silver",
        aura: slot.auraPresetId,
        artFinish: DEFAULT_ART_FINISH,
      },
    };

    const cardX = Math.round(cx - cardW / 2);
    const cardY = py + 44;
    drawLiveFramedCard(ctx, previewCard, item.artwork, item.crop, item.wishlistCount, cardX, cardY, cardW, cardH);

    // Essential Footer below card
    const fy = cardY + cardH + 24;
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = `700 17px ${EDITORIAL_FONTS.serif}`;
    ctx.fillStyle = EDITORIAL_COLORS.ivory;
    ctx.fillText(truncateLabel(ctx, `${slot.character.name} #${slot.printNumber}`, pedW - 24), cx, fy);

    const bidValue = slot.currentBid > 0 ? slot.currentBid : slot.minBid;
    const bidPrefix = slot.currentBid > 0 ? "BID" : "MIN";
    ctx.font = `700 18px ${EDITORIAL_FONTS.mono}`;
    ctx.fillStyle = currencyColor;
    ctx.fillText(`${bidPrefix} ${bidValue.toLocaleString()} ${formatCurrencyLabel(slot.currency)}`, cx, fy + 26);

    ctx.font = `500 13px ${EDITORIAL_FONTS.display}`;
    ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
    const leadLine =
      slot.highestBidderId && item.highestBidderName
        ? `Lead: ${truncateLabel(ctx, item.highestBidderName, 140)} · ${slot.bidCount}b`
        : `kbid ${slot.slotLetter} ${slot.minNextBid}`;
    ctx.fillText(leadLine, cx, fy + 48);
    ctx.restore();
  });

  // Footer prompt cleanly inside frame above bottom celestial star
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = `italic 14px ${EDITORIAL_FONTS.serif}`;
  ctx.fillStyle = EDITORIAL_COLORS.mutedParchment;
  ctx.fillText("Bid via  kbid <A–D> <amount>  ·  2m anti-snipe overtime", W / 2, H - 48);
  ctx.restore();

  return canvas.toBuffer("image/png");
}

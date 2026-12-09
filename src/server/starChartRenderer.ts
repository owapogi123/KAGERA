import { createCanvas } from "@napi-rs/canvas";
import type { OwnedCard } from "../web/engine/gacha";
import { computeStarDistribution } from "../web/engine/starDistribution";

export const DISCORD_STAR_CHART_W = 720;
export const DISCORD_STAR_CHART_H = 260;

function drawRoundedRect(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Renders a crisp dark-mode Star Quality Distribution bar chart PNG for Discord
 * collection embeds (`kc`, `k!c`, `/collection`) using real SQLite card data.
 */
export function renderStarDistributionChartPng(cards: readonly OwnedCard[]): Buffer {
  const summary = computeStarDistribution(cards);
  const canvas = createCanvas(DISCORD_STAR_CHART_W, DISCORD_STAR_CHART_H);
  const ctx = canvas.getContext("2d");

  const W = DISCORD_STAR_CHART_W;
  const H = DISCORD_STAR_CHART_H;

  // Card background
  drawRoundedRect(ctx, 0, 0, W, H, 14);
  ctx.fillStyle = "#11141C";
  ctx.fill();

  drawRoundedRect(ctx, 1, 1, W - 2, H - 2, 13);
  ctx.strokeStyle = "#222838";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header
  ctx.fillStyle = "#F5F7FB";
  ctx.font = "700 17px sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("Star Quality Distribution", 24, 18);

  const fiveStar = summary.buckets[4];
  const subtitle =
    summary.totalCards === 0
      ? "No cards collected yet"
      : `Avg ${summary.averageStars.toFixed(2)}★ across ${summary.totalCards} card${
          summary.totalCards === 1 ? "" : "s"
        }${
          fiveStar.count > 0
            ? `  ·  ${fiveStar.count} Mint${
                fiveStar.naturalMintCount > 0 ? ` (${fiveStar.naturalMintCount} Natural)` : ""
              }`
            : ""
        }`;

  ctx.fillStyle = "#95A0B6";
  ctx.font = "500 13px sans-serif";
  ctx.fillText(subtitle, 24, 41);

  // Right-aligned compact summary breakdown
  ctx.textAlign = "right";
  ctx.font = "600 12px monospace";
  ctx.fillStyle = "#A9B3C8";
  const rightLegend = summary.buckets.map((b) => `${b.stars}★:${b.count}`).join("  ");
  ctx.fillText(rightLegend, W - 24, 24);

  // Plot area bounds
  const marginLeft = 48;
  const marginRight = 26;
  const marginTop = 76;
  const marginBottom = 46;
  const plotW = W - marginLeft - marginRight;
  const plotH = H - marginTop - marginBottom;

  const yMax = Math.max(1, summary.maxCount);
  const tickStep = Math.max(1, Math.ceil(yMax / 4));
  const niceMax = Math.ceil(yMax / tickStep) * tickStep;
  const yTicks: number[] = [];
  for (let v = 0; v <= niceMax; v += tickStep) {
    yTicks.push(v);
  }

  const yToPx = (val: number): number => marginTop + plotH - (val / niceMax) * plotH;

  // Gridlines + Y-axis labels
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = "600 12px monospace";
  for (const tick of yTicks) {
    const y = Math.round(yToPx(tick)) + 0.5;
    ctx.beginPath();
    if (tick === 0) {
      ctx.setLineDash([]);
      ctx.strokeStyle = "#2A3246";
    } else {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "#1D2333";
    }
    ctx.lineWidth = 1;
    ctx.moveTo(marginLeft, y);
    ctx.lineTo(marginLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = "#7E889E";
    ctx.fillText(String(tick), marginLeft - 10, y);
  }
  ctx.setLineDash([]);

  // Bars across 5 star tiers
  const slotW = plotW / summary.buckets.length;
  const barW = Math.min(72, Math.floor(slotW * 0.56));

  for (let i = 0; i < summary.buckets.length; i++) {
    const bucket = summary.buckets[i];
    const centerX = marginLeft + slotW * i + slotW / 2;
    const barX = Math.round(centerX - barW / 2);

    // Subtle background track
    drawRoundedRect(ctx, barX, marginTop, barW, plotH, 7);
    ctx.fillStyle = "rgba(25, 30, 44, 0.72)";
    ctx.fill();

    // Filled value bar
    if (bucket.count > 0) {
      const barTop = yToPx(bucket.count);
      const barH = Math.max(6, marginTop + plotH - barTop);
      drawRoundedRect(ctx, barX, marginTop + plotH - barH, barW, barH, 7);
      ctx.fillStyle = bucket.accentHex;
      ctx.fill();
    }

    // Numeric count label above bar
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = "700 13px monospace";
    const countY = bucket.count > 0 ? yToPx(bucket.count) - 6 : marginTop + plotH - 6;
    ctx.fillStyle = bucket.count > 0 ? "#F5F7FB" : "#5B6479";
    ctx.fillText(String(bucket.count), centerX, countY);

    // X-axis star label
    ctx.textBaseline = "top";
    ctx.font = "700 13px sans-serif";
    ctx.fillStyle = bucket.count > 0 ? "#E6ECF7" : "#9BA4B8";
    ctx.fillText(bucket.label, centerX, marginTop + plotH + 9);

    // X-axis tier name sub-label
    ctx.font = "500 11px sans-serif";
    ctx.fillStyle = "#6E788E";
    ctx.fillText(bucket.tierName, centerX, marginTop + plotH + 26);
  }

  return canvas.toBuffer("image/png");
}

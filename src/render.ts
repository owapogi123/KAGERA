import { createCanvas } from "@napi-rs/canvas";

export interface DropCard {
  characterId: number;
  name: string;
  series: string;
  printNumber: number;
  condition: number;
  code: string;
}

const CONDITION_STARS = ["☆☆☆☆", "★☆☆☆", "★★☆☆", "★★★☆", "★★★★"];

export async function renderDropImage(cards: DropCard[]): Promise<Buffer> {
  const cardW = 280;
  const cardH = 420;
  const gap = 24;
  const pad = 24;

  const totalW = pad * 2 + cardW * cards.length + gap * (cards.length - 1);
  const totalH = pad * 2 + cardH;

  const canvas = createCanvas(totalW, totalH);
  const ctx = canvas.getContext("2d");

  // Transparent background behind the 3 cards
  ctx.clearRect(0, 0, totalW, totalH);

  cards.forEach((card, i) => {
    const x = pad + i * (cardW + gap);
    const y = pad;

    // Card base (matte charcoal)
    ctx.fillStyle = "#0E0E11";
    ctx.fillRect(x, y, cardW, cardH);

    // Outer vermilion border
    ctx.strokeStyle = "#D9383A";
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 2, y + 2, cardW - 4, cardH - 4);

    // Inner art placeholder box
    ctx.fillStyle = "#18181D";
    ctx.fillRect(x + 16, y + 16, cardW - 32, 280);
    ctx.strokeStyle = "#2A2A32";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 16, y + 16, cardW - 32, 280);

    // Slot number badge (1, 2, 3)
    ctx.fillStyle = "#D9383A";
    ctx.fillRect(x + 16, y + 16, 34, 34);
    ctx.fillStyle = "#F2EFE9";
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(i + 1), x + 33, y + 40);

    // Placeholder center monogram (replaced by art later)
    ctx.fillStyle = "#2E2E38";
    ctx.font = "bold 72px sans-serif";
    ctx.fillText(card.name.charAt(0).toUpperCase(), x + cardW / 2, y + 180);

    // Character Name
    ctx.fillStyle = "#F2EFE9";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText(card.name, x + cardW / 2, y + 330, cardW - 24);

    // Series Name
    ctx.fillStyle = "#A09D98";
    ctx.font = "14px sans-serif";
    ctx.fillText(card.series, x + cardW / 2, y + 354, cardW - 24);

    // Print number & condition stars
    ctx.fillStyle = "#D9383A";
    ctx.font = "bold 15px sans-serif";
    ctx.fillText(`#${card.printNumber}  •  ${CONDITION_STARS[card.condition]}`, x + cardW / 2, y + 388);
  });

  return await canvas.encode("png");
}
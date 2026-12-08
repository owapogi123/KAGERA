import type { CharacterDef } from "../data/characters";
import { CARD_H, CARD_W } from "./cardLayout";

/**
 * LAYER 1: Clean, flat/cel-shaded 2D Illustration Scene Backdrop (600x840)
 * Visible behind transparent PNG character cutouts and while full-bleed art loads.
 */
export function drawCharacterBackground(
  ctx: CanvasRenderingContext2D,
  char: CharacterDef
): void {
  const [cTop, cMid, cAccent] = char.bgColors;

  // Smooth editorial 2D sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, CARD_H);
  sky.addColorStop(0, cTop);
  sky.addColorStop(0.62, cMid);
  sky.addColorStop(1, "#0B0D14");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  ctx.save();

  // Subtle flat cel-shaded atmospheric backdrop motif tailored to character scene
  switch (char.bgScene) {
    case "void_sky":
    case "starry_meadow":
    case "indigo_mist": {
      // Soft atmospheric halo behind upper-center subject
      const halo = ctx.createRadialGradient(300, 270, 24, 300, 270, 260);
      halo.addColorStop(0, `${cAccent}38`);
      halo.addColorStop(0.55, `${cAccent}12`);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, CARD_W, CARD_H);

      // Minimalist geometric cel-shaded stars
      const stars = [
        [96, 118, 2.2], [174, 86, 1.8], [438, 126, 2.4], [512, 188, 1.8],
        [136, 286, 1.6], [472, 312, 2.0], [228, 162, 1.5], [386, 82, 1.8],
      ];
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      for (const [sx, sy, sr] of stars) {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "crimson_domain":
    case "blood_moon":
    case "eclipse_cliff": {
      // Clean flat graphic crescent / eclipse disc
      const cx = 300;
      const cy = 246;
      ctx.fillStyle = char.bgScene === "eclipse_cliff" ? "#16080E" : `${cAccent}2E`;
      ctx.beginPath();
      ctx.arc(cx, cy, 134, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `${cAccent}88`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 136, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle architectural pillar silhouettes at outer flanks
      ctx.fillStyle = "rgba(12, 6, 12, 0.55)";
      ctx.fillRect(28, 460, 56, 380);
      ctx.fillRect(516, 430, 56, 410);
      break;
    }
    case "storm_grid":
    case "shadow_dungeon": {
      const aura = ctx.createRadialGradient(300, 290, 20, 300, 290, 280);
      aura.addColorStop(0, `${cAccent}32`);
      aura.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, CARD_W, CARD_H);

      // Subtle architectural gothic arch silhouette
      ctx.strokeStyle = `${cAccent}28`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(300, 320, 224, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(76, 320);
      ctx.lineTo(76, 840);
      ctx.moveTo(524, 320);
      ctx.lineTo(524, 840);
      ctx.stroke();
      break;
    }
    case "moon_shrine":
    case "cherry_dusk": {
      // Clean minimalist torii silhouette in lower distance
      ctx.fillStyle = "rgba(14, 11, 22, 0.42)";
      ctx.fillRect(70, 390, 460, 18);
      ctx.fillRect(108, 430, 384, 13);
      ctx.fillRect(146, 408, 22, 432);
      ctx.fillRect(432, 408, 22, 432);

      const moon = ctx.createRadialGradient(300, 210, 10, 300, 210, 145);
      moon.addColorStop(0, `${cAccent}42`);
      moon.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = moon;
      ctx.fillRect(0, 0, CARD_W, CARD_H);
      break;
    }
    case "sunset_city":
    case "wall_dusk": {
      // Warm horizon band + crisp architectural skyline silhouette
      const horiz = ctx.createLinearGradient(0, 220, 0, 560);
      horiz.addColorStop(0, "rgba(0,0,0,0)");
      horiz.addColorStop(0.6, `${cAccent}2C`);
      horiz.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = horiz;
      ctx.fillRect(0, 220, CARD_W, 340);

      ctx.fillStyle = "rgba(15, 13, 22, 0.56)";
      const buildings = [
        [0, 480, 92], [88, 420, 74], [158, 510, 62],
        [390, 496, 66], [452, 432, 76], [524, 488, 76],
      ];
      for (const [bx, by, bw] of buildings) {
        ctx.fillRect(bx, by, bw, CARD_H - by);
      }
      break;
    }
  }

  ctx.restore();
}

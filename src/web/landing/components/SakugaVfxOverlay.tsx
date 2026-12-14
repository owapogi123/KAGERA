import { useEffect, useRef } from "react";

export type SakugaStrikeMode = "crimson" | "prism" | "ink";

interface StrikeDetail {
  x: number;
  y: number;
  mode: SakugaStrikeMode;
}

const STRIKE_EVENT = "kagera:sakuga-strike";

/**
 * Fires a hand-drawn anime Sakuga impact frame (4-point chromatic stars,
 * black-ink spikes, and curling ink puffs) at viewport coordinates.
 */
export function dispatchSakugaStrike(
  x: number,
  y: number,
  mode: SakugaStrikeMode = "prism"
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<StrikeDetail>(STRIKE_EVENT, {
      detail: { x, y, mode },
    })
  );
}

interface StarParticle {
  kind: "star";
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  fill: string;
  stroke: string;
  life: number;
  maxLife: number;
}

interface SpikeBurst {
  kind: "burst";
  x: number;
  y: number;
  angle: number;
  radius: number;
  accent: string;
  life: number;
  maxLife: number;
  rays: { a: number; len: number; col: string }[];
}

interface InkFleck {
  kind: "fleck";
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  color: string;
  life: number;
  maxLife: number;
}

type Particle = StarParticle | SpikeBurst | InkFleck;

const PRISM_COLORS = ["#00D4FF", "#7B3FF2", "#18D688", "#FFD028", "#D91B24"];
const CRIMSON_COLORS = ["#D91B24", "#EE242E", "#FFD028", "#EFECE4", "#0B0B0D"];
const INK_COLORS = ["#0B0B0D", "#D91B24", "#00D4FF", "#7B3FF2", "#EFECE4"];

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  fill: string,
  stroke: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  const inner = r * 0.28;
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const a = (i * Math.PI) / 4;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, r * 0.14);
  ctx.strokeStyle = stroke;
  ctx.lineJoin = "miter";
  ctx.stroke();
  ctx.restore();
}

export function SakugaVfxOverlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const particles: Particle[] = [];
    let rafId: number | null = null;
    let lastTs = 0;

    const spawnStrike = (x: number, y: number, mode: SakugaStrikeMode) => {
      const palette =
        mode === "crimson"
          ? CRIMSON_COLORS
          : mode === "ink"
            ? INK_COLORS
            : PRISM_COLORS;

      // 1. Hand-drawn Sakuga spiky shockwave core (Reference 3, Study #3)
      const rays = Array.from({ length: 9 }, (_, i) => ({
        a: (i / 9) * Math.PI * 2 + (Math.random() - 0.5) * 0.32,
        len: 0.6 + Math.random() * 0.75,
        col: palette[i % palette.length],
      }));
      particles.push({
        kind: "burst",
        x,
        y,
        angle: -0.35 + (Math.random() - 0.5) * 0.5,
        radius: 36 + Math.random() * 14,
        accent: mode === "crimson" ? "#D91B24" : "#00D4FF",
        life: 0,
        maxLife: 240,
        rays,
      });

      // 2. Crisp 4-point hand-inked chromatic stars
      const starCount = 7;
      for (let i = 0; i < starCount; i++) {
        const a = (i / starCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
        const speed = 135 + Math.random() * 195;
        particles.push({
          kind: "star",
          x: x + Math.cos(a) * 6,
          y: y + Math.sin(a) * 6,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          size: 6 + Math.random() * 7.5,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 8,
          fill: palette[i % palette.length],
          stroke: "#0B0B0D",
          life: 0,
          maxLife: 320 + Math.random() * 160,
        });
      }

      // 3. Sharp black-ink splatter flecks
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = 110 + Math.random() * 240;
        particles.push({
          kind: "fleck",
          x,
          y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          w: 2.2 + Math.random() * 5.2,
          h: 1.5 + Math.random() * 2.4,
          rot: a,
          color: i % 3 === 0 ? "#D91B24" : "#0B0B0D",
          life: 0,
          maxLife: 280 + Math.random() * 150,
        });
      }

      if (rafId === null) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(34, Math.max(8, now - lastTs));
      lastTs = now;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const t = p.life / p.maxLife;
        const inv = 1 - t;

        if (p.kind === "burst") {
          const easeOut = 1 - Math.pow(1 - t, 3);
          const curR = p.radius * (0.35 + easeOut * 1.1);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.globalAlpha = inv;

          // Razor diagonal crimson impact slash line
          ctx.beginPath();
          ctx.moveTo(-curR * 1.45, 0);
          ctx.lineTo(curR * 1.45, 0);
          ctx.strokeStyle = p.accent;
          ctx.lineWidth = Math.max(1, 3.6 * inv);
          ctx.stroke();

          // Chromatic radiating impact needles
          for (const ray of p.rays) {
            const innerR = curR * 0.28;
            const outerR = curR * ray.len * 1.15;
            ctx.beginPath();
            ctx.moveTo(Math.cos(ray.a) * innerR, Math.sin(ray.a) * innerR);
            ctx.lineTo(Math.cos(ray.a) * outerR, Math.sin(ray.a) * outerR);
            ctx.strokeStyle = ray.col;
            ctx.lineWidth = Math.max(1, 2.2 * inv);
            ctx.stroke();
          }

          // Center black-ink star core
          drawFourPointStar(ctx, 0, 0, curR * 0.42 * inv, 0, "#0B0B0D", "#EFECE4");
          ctx.restore();
        } else if (p.kind === "star") {
          const drag = Math.pow(0.91, dt / 16);
          p.vx *= drag;
          p.vy *= drag;
          p.x += (p.vx * dt) / 1000;
          p.y += (p.vy * dt) / 1000;
          p.rot += (p.vrot * dt) / 1000;
          ctx.save();
          ctx.globalAlpha = Math.min(1, inv * 1.5);
          drawFourPointStar(
            ctx,
            p.x,
            p.y,
            p.size * (0.55 + inv * 0.55),
            p.rot,
            p.fill,
            p.stroke
          );
          ctx.restore();
        } else {
          const drag = Math.pow(0.89, dt / 16);
          p.vx *= drag;
          p.vy *= drag;
          p.x += (p.vx * dt) / 1000;
          p.y += (p.vy * dt) / 1000;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = inv;
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }

      if (particles.length > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const onStrike = (e: Event) => {
      const detail = (e as CustomEvent<StrikeDetail>).detail;
      if (!detail) return;
      spawnStrike(detail.x, detail.y, detail.mode);
    };

    window.addEventListener(STRIKE_EVENT, onStrike);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener(STRIKE_EVENT, onStrike);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[95]"
    />
  );
}

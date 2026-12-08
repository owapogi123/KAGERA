// Lightweight 16-bit Web Audio chiptune feedback (gracefully no-ops if muted or unsupported)

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, startOffset: number, duration: number, volume = 0.06) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration);
}

export function playRetroSfx(
  kind: "drop" | "claim" | "mint" | "equip" | "gems",
  enabled: boolean
): void {
  if (!enabled) return;
  try {
    if (kind === "drop") {
      playTone(392, 0, 0.07);
      playTone(523.25, 0.06, 0.08);
      playTone(659.25, 0.12, 0.12);
    } else if (kind === "claim") {
      playTone(587.33, 0, 0.07);
      playTone(880, 0.06, 0.12);
    } else if (kind === "mint") {
      playTone(523.25, 0, 0.07);
      playTone(659.25, 0.06, 0.07);
      playTone(783.99, 0.12, 0.07);
      playTone(1046.5, 0.18, 0.18);
    } else if (kind === "equip") {
      playTone(440, 0, 0.05, 0.045);
      playTone(659.25, 0.045, 0.07, 0.045);
    } else if (kind === "gems") {
      playTone(783.99, 0, 0.06, 0.05);
      playTone(987.77, 0.05, 0.1, 0.05);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

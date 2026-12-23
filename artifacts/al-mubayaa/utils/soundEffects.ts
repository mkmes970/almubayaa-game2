// Lightweight offline sound synthesizer using Web Audio API.
// Works in browser previews and Capacitor WebViews with zero external assets.

type AudioContextCtor = typeof AudioContext;

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    (window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor })
      .AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return null;

  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }

  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }

  return audioCtx;
}

function playTone(
  frequency: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  volume = 0.12,
  delaySec = 0,
  endFrequency?: number,
) {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (endFrequency !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFrequency),
        start + durationSec,
      );
    }

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // Ignore audio errors when autoplay is restricted.
  }
}

export function playDropSound(muted: boolean) {
  if (muted) return;
  playTone(540, 0.055, 'triangle', 0.1, 0, 420);
}

export function playFinalDropSound(muted: boolean) {
  if (muted) return;
  playTone(660, 0.13, 'sine', 0.14, 0, 490);
}

export function playPurchasedDepositSound(muted: boolean) {
  if (muted) return;
  playTone(880, 0.09, 'sine', 0.11, 0, 1040);
}

export function playCaptureSound(muted: boolean) {
  if (muted) return;
  playTone(523.25, 0.12, 'sine', 0.12, 0);
  playTone(659.25, 0.12, 'sine', 0.12, 0.08);
  playTone(783.99, 0.18, 'sine', 0.13, 0.16);
}

export function playWinSound(muted: boolean) {
  if (muted) return;
  playTone(523.25, 0.15, 'triangle', 0.13, 0);
  playTone(659.25, 0.15, 'triangle', 0.13, 0.11);
  playTone(783.99, 0.15, 'triangle', 0.13, 0.22);
  playTone(1046.5, 0.35, 'triangle', 0.15, 0.33);
}

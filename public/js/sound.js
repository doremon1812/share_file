let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(notes) {
  const ctx = getCtx();
  if (!ctx || ctx.state === 'suspended') return;
  const now = ctx.currentTime;
  notes.forEach(([freq, start, dur, peak = 0.08]) => {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(peak, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    } catch {}
  });
}

export function playNotify() {
  playTone([
    [587.33, 0, 0.14, 0.07],
    [880, 0.09, 0.22, 0.08]
  ]);
}

export function playDone() {
  playTone([
    [523.25, 0, 0.12, 0.06],
    [659.25, 0.08, 0.12, 0.07],
    [1046.5, 0.16, 0.26, 0.08]
  ]);
}

export function playError() {
  playTone([
    [330, 0, 0.14, 0.06],
    [261.63, 0.11, 0.18, 0.06]
  ]);
}

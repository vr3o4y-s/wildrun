// Small synthesized sound effects: no extra downloads, created after a user gesture.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = false;
  }
  enable(on) {
    this.enabled = on;
    if (!on) return;
    try {
      this.ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      this.ctx.resume?.();
    } catch {
      this.ctx = null;
    }
  }
  tone({ type = 'sine', from = 440, to = from, time = 0.12, gain = 0.12, delay = 0 }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const start = ctx.currentTime + delay,
      osc = ctx.createOscillator(),
      amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + time);
    amp.gain.setValueAtTime(gain, start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + time);
    osc.connect(amp).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + time + 0.02);
  }
  noise({ time = 0.3, gain = 0.25, filter = 900 }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * time), ctx.sampleRate),
      data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource(),
      lp = ctx.createBiquadFilter(),
      amp = ctx.createGain();
    src.buffer = buffer;
    lp.type = 'lowpass';
    lp.frequency.value = filter;
    amp.gain.value = gain;
    src.connect(lp).connect(amp).connect(ctx.destination);
    src.start();
  }
  play(name) {
    if (!this.enabled || !this.ctx) return;
    switch (name) {
      case 'jump':
        this.tone({ type: 'triangle', from: 330, to: 660, time: 0.16, gain: 0.1 });
        break;
      case 'slide':
        this.noise({ time: 0.22, gain: 0.12, filter: 1800 });
        this.tone({ type: 'sine', from: 300, to: 140, time: 0.18, gain: 0.06 });
        break;
      case 'crash':
        this.noise({ time: 0.45, gain: 0.35, filter: 700 });
        this.tone({ type: 'sawtooth', from: 180, to: 45, time: 0.4, gain: 0.14 });
        break;
      case 'shield':
        this.tone({ type: 'square', from: 520, to: 260, time: 0.18, gain: 0.06 });
        this.tone({ type: 'triangle', from: 780, to: 1040, time: 0.2, gain: 0.08, delay: 0.1 });
        break;
      case 'board':
        this.tone({ type: 'triangle', from: 260, to: 520, time: 0.25, gain: 0.09 });
        break;
      case 'powerup':
        for (const [i, f] of [523, 659, 784].entries())
          this.tone({ type: 'triangle', from: f, time: 0.12, gain: 0.09, delay: i * 0.07 });
        break;
      case 'zone':
        this.tone({ type: 'sine', from: 392, time: 0.3, gain: 0.07 });
        this.tone({ type: 'sine', from: 587, time: 0.4, gain: 0.07, delay: 0.15 });
        break;
      case 'buy':
        this.tone({ type: 'triangle', from: 660, to: 990, time: 0.15, gain: 0.09 });
        break;
    }
  }
}

// Speed-adaptive low-pass filter, following Casiez, Roussel & Vogel (CHI 2012).
// Parameters are tuned for normalized camera coordinates and timestamps in ms.
export class OneEuroFilter {
  constructor({ minCutoff = 4, beta = 12, derivativeCutoff = 1 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.derivativeCutoff = derivativeCutoff;
    this.reset();
  }
  reset() {
    this.time = null;
    this.value = null;
    this.raw = null;
    this.velocity = 0;
  }
  update(value, time) {
    if (this.time === null || time - this.time > 900) {
      this.time = time;
      this.value = this.raw = value;
      this.velocity = 0;
      return value;
    }
    if (time <= this.time) return this.value;
    const dt = (time - this.time) / 1000;
    const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.velocity += alpha(this.derivativeCutoff) * ((value - this.raw) / dt - this.velocity);
    this.value +=
      alpha(this.minCutoff + this.beta * Math.abs(this.velocity)) * (value - this.value);
    this.raw = value;
    this.time = time;
    return this.value;
  }
}

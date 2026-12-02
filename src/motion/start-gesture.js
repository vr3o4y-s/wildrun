const visible = (p) =>
  p &&
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  p.x >= 0 &&
  p.x <= 1 &&
  p.y >= 0 &&
  p.y <= 1 &&
  (p.visibility ?? 0) >= 0.55;
const ARMS = [
  [11, 13, 15],
  [12, 14, 16],
];
// A missing wrist is never interpreted as lowered.
export class StartGesture {
  constructor() {
    this.reset();
  }
  reset() {
    this.since = null;
    this.last = null;
    this.arm = null;
    this.armed = false;
    this.armedAt = null;
    this.lowerSince = null;
    this.fired = false;
    this.progress = 0;
  }
  result(start = false) {
    return { progress: this.progress, armed: this.armed, start };
  }
  update(points, now, enabled = true) {
    if (!enabled) {
      this.reset();
      return this.result();
    }
    if (!Number.isFinite(now) || (this.last !== null && now <= this.last)) return this.result();
    if (this.last !== null && now - this.last > 350) this.reset();
    this.last = now;
    if (this.fired) return this.result();
    const head = (points ?? []).slice(0, 9).filter(visible);
    if (!head.length) {
      this.reset();
      return this.result();
    }
    const headY = Math.min(...head.map((p) => p.y));
    const arms = ARMS.map((ids) =>
      ids.every((i) => visible(points?.[i])) ? ids.map((i) => points[i]) : null,
    );
    const raised = (arm) => arm && arm[2].y < headY - 0.035 && arm[1].y < arm[0].y + 0.06;
    if (this.armed) {
      const arm = arms[this.arm];
      if (!arm || now - this.armedAt > 6000) {
        this.reset();
        return this.result();
      }
      if (arm[2].y > arm[0].y + 0.035) {
        this.lowerSince ??= now;
        if (now - this.lowerSince >= 200) {
          this.fired = true;
          return this.result(true);
        }
      } else this.lowerSince = null;
      return this.result();
    }
    const arm = arms.findIndex(raised);
    if (arm === -1) {
      this.reset();
      return this.result();
    }
    if (arm !== this.arm) {
      this.arm = arm;
      this.since = now;
    }
    this.progress = Math.min(1, (now - this.since) / 1000);
    if (this.progress === 1) {
      this.armed = true;
      this.armedAt = now;
    }
    return this.result();
  }
}

import { OneEuroFilter } from './one-euro-filter.js';
export const DEFAULT_THRESHOLDS = { jump: 0.3, bend: 0.7, margin: 0.15 };
const mean = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const visible = (p) =>
  p &&
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  (p.visibility ?? 0) >= 0.45 &&
  p.x >= 0 &&
  p.x <= 1 &&
  p.y >= 0 &&
  p.y <= 1;
const pair = (points, a, b) =>
  visible(points[a])
    ? visible(points[b])
      ? mean(points[a], points[b])
      : points[a]
    : visible(points[b])
      ? points[b]
      : null;
const average = (samples, key) => samples.reduce((sum, s) => sum + s[key], 0) / samples.length;
function features(points, baseline) {
  if (!points) return null;
  const shoulder = pair(points, 11, 12),
    hip = pair(points, 23, 24);
  const nose = visible(points[0]) ? points[0] : null;
  // Shoulders still track when crouching hides hips or jumping clips the head.
  if (!shoulder || (!baseline && (!nose || !hip))) return null;
  const ankles = visible(points[27]) && visible(points[28]) ? mean(points[27], points[28]) : null;
  const knees = visible(points[25]) && visible(points[26]) ? mean(points[25], points[26]) : null;
  return {
    x: 1 - (nose ?? shoulder).x,
    nose: nose?.y ?? shoulder.y + baseline.nose - baseline.shoulder,
    shoulder: shoulder.y,
    hip: hip?.y ?? null,
    ankle: ankles?.y ?? null,
    knee: knees?.y ?? null,
    torso: hip ? Math.max(0.08, hip.y - shoulder.y) : baseline.torso,
  };
}
export class MotionClassifier {
  constructor() {
    this.baseline = null;
    this.calibrating = false;
    this.samples = [];
    this.smooth = null;
    this.resetTracking();
  }
  resetTracking() {
    this.lane = 1;
    this.laneCandidate = 1;
    this.laneSince = 0;
    this.action = 'Standing';
    this.actionCandidate = 'Standing';
    this.actionSince = 0;
    this.gestureArmed = { Jump: false, 'Bend Down': false };
    this.lastSeen = 0;
    this.horizontal = new OneEuroFilter();
  }
  calibrate() {
    this.baseline = null;
    this.calibrating = true;
    this.samples = [];
    this.smooth = null;
    this.resetTracking();
  }
  get thresholds() {
    const b = this.baseline;
    return b
      ? {
          jump: b.nose - Math.max(0.025, b.torso * 0.14),
          bend: b.nose + Math.max(0.04, b.torso * 0.22),
          left: Math.max(0.08, b.x - 0.15),
          right: Math.min(0.92, b.x + 0.15),
        }
      : { jump: 0.3, bend: 0.7, left: 0.35, right: 0.65 };
  }
  update(points, now) {
    let f = features(points, this.baseline);
    if (!f) {
      this.samples = [];
      if (!this.lastSeen || now - this.lastSeen >= 900) {
        this.smooth = null;
        this.resetTracking();
      }
      return {
        detected: false,
        ready: false,
        lane: this.lane,
        action: this.action,
        event: null,
        progress: 0,
        thresholds: this.thresholds,
      };
    }
    if (this.lastSeen && now - this.lastSeen >= 900) {
      this.smooth = null;
      this.resetTracking();
    }
    const raw = { ...f };
    this.lastSeen = now;
    if (this.smooth) {
      for (const key of Object.keys(f))
        if (key !== 'x' && f[key] !== null && this.smooth[key] !== null)
          f[key] = this.smooth[key] + 0.8 * (f[key] - this.smooth[key]);
    }
    f.x = this.horizontal.update(f.x, now);
    this.smooth = f;
    let progress = 0;
    if (this.calibrating) {
      // Reject moving baselines. Hold a normal standing posture for 1.5 seconds.
      const first = this.samples[0];
      if (
        first &&
        (Math.abs(f.x - first.x) > 0.045 ||
          Math.abs(f.nose - first.nose) > 0.035 ||
          Math.abs(f.hip - first.hip) > 0.035)
      )
        this.samples = [];
      this.samples.push({ ...f, time: now });
      progress = Math.min(1, (now - this.samples[0].time) / 1500);
      if (progress >= 1 && this.samples.length >= 15) {
        this.baseline = {};
        for (const key of ['x', 'nose', 'shoulder', 'hip', 'torso'])
          this.baseline[key] = average(this.samples, key);
        this.baseline.ankle = this.samples.every((s) => s.ankle !== null)
          ? average(this.samples, 'ankle')
          : null;
        this.baseline.knee = this.samples.every((s) => s.knee !== null)
          ? average(this.samples, 'knee')
          : null;
        this.calibrating = false;
        this.samples = [];
        this.actionSince = now;
      }
      return {
        detected: true,
        ready: !!this.baseline,
        lane: 1,
        action: 'Standing',
        event: null,
        progress,
        thresholds: this.thresholds,
      };
    }
    if (!this.baseline)
      return {
        detected: true,
        ready: false,
        lane: 1,
        action: 'Standing',
        event: null,
        progress: 0,
        thresholds: this.thresholds,
      };
    const b = this.baseline,
      t = this.thresholds,
      h = 0.025;
    let lane = f.x < t.left ? 0 : f.x > t.right ? 2 : 1;
    if (this.lane === 0 && f.x < t.left + h) lane = 0;
    if (this.lane === 2 && f.x > t.right - h) lane = 2;
    if (lane !== this.laneCandidate) {
      this.laneCandidate = lane;
      this.laneSince = now;
    }
    if (now - this.laneSince >= 50) this.lane = lane;
    const hipRise = f.hip === null ? null : b.hip - f.hip,
      shoulderRise = b.shoulder - f.shoulder;
    const ankleRise = b.ankle !== null && f.ankle !== null ? b.ankle - f.ankle : null;
    const jumping =
      f.nose < t.jump &&
      shoulderRise > Math.max(0.018, b.torso * 0.1) &&
      (hipRise === null || hipRise > 0.008 || ankleRise > 0.015);
    // An actual crouch may fold at the waist without lowering hips/knees.
    const bending = f.nose > t.bend && f.shoulder - b.shoulder > Math.max(0.025, b.torso * 0.14);
    // A brief jump can fit between two detector frames. Confirm a strong rise
    // across body landmarks immediately instead of waiting another 90 ms.
    const quickJump =
      raw.nose < t.jump &&
      b.shoulder - raw.shoulder > Math.max(0.03, b.torso * 0.16) &&
      (raw.hip === null || b.hip - raw.hip > 0.015);
    let action = jumping || quickJump ? 'Jump' : bending ? 'Bend Down' : 'Standing';
    // A smaller neutral zone keeps threshold jitter from rearming a held gesture.
    if (action === 'Standing' && this.action === 'Jump' && f.nose < t.jump + 0.025) action = 'Jump';
    if (action === 'Standing' && this.action === 'Bend Down' && f.nose > t.bend - 0.025)
      action = 'Bend Down';
    if (action !== this.actionCandidate) {
      this.actionCandidate = action;
      this.actionSince = now;
    }
    let event = null;
    if (
      now - this.actionSince >=
      (action === 'Standing' ? 120 : action === 'Jump' && quickJump ? 0 : 40)
    ) {
      this.action = action;
      if (action === 'Standing') {
        this.gestureArmed.Jump = true;
        this.gestureArmed['Bend Down'] = true;
      } else if (this.gestureArmed[action]) {
        event = action === 'Jump' ? 'jump' : 'slide';
        this.gestureArmed[action] = false;
      }
    }
    return {
      detected: true,
      ready: true,
      lane: this.lane,
      action: this.action,
      event,
      progress: 1,
      thresholds: t,
    };
  }
}

// Absolute camera zones map to the existing relative lane commands.
export function applyMotion(game, result) {
  if (game.state !== 'running' || !result.detected || !result.ready) return;
  for (let step = 0; step < 2 && game.lane !== result.lane; step++)
    game.input(result.lane < game.lane ? 'left' : 'right');
  if (result.event) game.input(result.event);
  // Sustain crouching without replaying the slide sound/event every frame.
  if (result.action === 'Bend Down') game.input('hold-slide');
}

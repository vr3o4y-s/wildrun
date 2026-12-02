// Calorie estimate for Camera / Motion play, from what the body actually does:
// time spent jumping, crouching, side-stepping between lanes, and standing still.
//
// Method:
//  1. Each activity has a MET value (a multiple of resting energy use) from the Compendium of
//     Physical Activities.
//  2. Resting energy use comes from the Mifflin–St Jeor equation, using weight, height and sex.
//     Age is not asked for, so a fixed reference age of 25 is used.
//  3. kcal/min = MET × resting kcal per day / 1440.
// It is an estimate (camera tracking and MET tables both have error), not a medical measurement.

export const MET = {
  still: 1.3, // standing quietly
  step: 3.5, // stepping / walking-pace side steps between lanes
  crouch: 5.0, // squats
  jump: 8.0, // vigorous calisthenics (jumping)
};
export const LIMITS = { weightKg: [30, 250], heightCm: [120, 230] };
const REFERENCE_AGE = 25;

const inRange = (value, [lo, hi]) => Number.isFinite(value) && value >= lo && value <= hi;

// Returns a clean profile. weightKg/heightCm are null when missing or out of range.
export function normalizeProfile(raw = {}) {
  const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));
  const weightKg = num(raw.weightKg),
    heightCm = num(raw.heightCm);
  return {
    character: raw.character === 'girl' ? 'girl' : 'guy',
    weightKg: inRange(weightKg, LIMITS.weightKg) ? Math.round(weightKg * 10) / 10 : null,
    heightCm: inRange(heightCm, LIMITS.heightCm) ? Math.round(heightCm) : null,
  };
}
export const canEstimate = (profile) => !!(profile && profile.weightKg && profile.heightCm);

// Mifflin–St Jeor resting metabolic rate, kcal/day. The runner choice sets the sex term.
export function restingKcalPerDay({ character, weightKg, heightCm }) {
  return 10 * weightKg + 6.25 * heightCm - 5 * REFERENCE_AGE + (character === 'girl' ? -161 : 5);
}

// kcal per minute: the activity's MET value times this person's own resting rate.
export function kcalPerMinute(met, profile) {
  if (!canEstimate(profile)) return 0;
  return (met * Math.max(0, restingKcalPerDay(profile))) / 1440;
}

// Calories are only counted during a run that is being played with the camera switched on.
// Choosing "Camera / Body Motion" in the menu is not enough: the camera must be running.
export function countsCalories({ state, cameraSelected, cameraActive }) {
  return state === 'running' && cameraSelected === true && cameraActive === true;
}

// Accumulates activity time from pose results (about 30 per second).
export class CalorieTracker {
  constructor() {
    this.reset();
  }
  reset() {
    this.kcal = 0;
    this.seconds = { still: 0, step: 0, crouch: 0, jump: 0 };
    this.jumps = 0;
    this.crouches = 0;
    this.last = null;
    this.lastLane = null;
    this.stepUntil = 0;
  }
  // Call while the run is paused or not tracked, so the gap is not counted.
  pause() {
    this.last = null;
  }
  // result: MotionClassifier output ({detected, ready, action, lane, event}); now: ms.
  sample(result, now, profile) {
    if (!result?.detected || !result.ready) {
      this.last = null;
      return null;
    }
    // Gaps over half a second (tab switch, dropped frames) are not credited.
    const dt = this.last === null ? 0 : Math.min(0.5, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.lastLane !== null && result.lane !== this.lastLane) this.stepUntil = now + 600;
    this.lastLane = result.lane;
    if (result.event === 'jump') this.jumps++;
    if (result.event === 'slide') this.crouches++;
    const activity =
      result.action === 'Jump'
        ? 'jump'
        : result.action === 'Bend Down'
          ? 'crouch'
          : now < this.stepUntil
            ? 'step'
            : 'still';
    this.seconds[activity] += dt;
    this.kcal += (kcalPerMinute(MET[activity], profile) * dt) / 60;
    return activity;
  }
}

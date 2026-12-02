import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MET,
  normalizeProfile,
  canEstimate,
  restingKcalPerDay,
  kcalPerMinute,
  CalorieTracker,
  countsCalories,
} from '../src/game/calories.js';

const guy = normalizeProfile({ character: 'guy', weightKg: 70, heightCm: 175 });
const girl = normalizeProfile({ character: 'girl', weightKg: 70, heightCm: 175 });

test('profile validation keeps sensible numbers and rejects the rest', () => {
  assert.deepEqual(
    normalizeProfile({ character: 'girl', weightKg: '62.44', heightCm: '168', age: 40 }),
    { character: 'girl', weightKg: 62.4, heightCm: 168 },
    'age is no longer kept',
  );
  const bad = normalizeProfile({ character: 'x', weightKg: 5, heightCm: 900 });
  assert.deepEqual(bad, { character: 'guy', weightKg: null, heightCm: null });
  assert.equal(canEstimate(bad), false);
  assert.equal(kcalPerMinute(8, bad), 0, 'no estimate without weight and height');
});

test('Mifflin–St Jeor resting rate matches the published formula', () => {
  // Reference age 25 is built in, since age is not asked for.
  assert.equal(restingKcalPerDay(guy), 10 * 70 + 6.25 * 175 - 5 * 25 + 5); // 1673.75
  assert.equal(restingKcalPerDay(girl), 10 * 70 + 6.25 * 175 - 5 * 25 - 161); // 1507.75
});

test('burn rates are in a realistic range and ordered by effort', () => {
  const rate = (a) => kcalPerMinute(MET[a], guy);
  assert(
    rate('still') < rate('step') && rate('step') < rate('crouch') && rate('crouch') < rate('jump'),
  );
  assert(rate('still') > 1 && rate('still') < 2.2, `standing ${rate('still')}`);
  assert(rate('jump') > 8 && rate('jump') < 13, `jumping ${rate('jump')}`);
  // 1 MET is exactly the resting rate, and a lower resting rate must burn less, never more.
  assert(Math.abs(kcalPerMinute(1, guy) * 1440 - 1673.75) < 1e-9);
  assert(Math.abs(kcalPerMinute(8, girl) - (8 * 1507.75) / 1440) < 1e-9);
  assert(kcalPerMinute(8, girl) < kcalPerMinute(8, guy));
  // Heavier people burn more for the same activity.
  assert(kcalPerMinute(8, { ...guy, weightKg: 95 }) > kcalPerMinute(8, guy));
});

test('tracker credits time per activity, counts gestures and ignores gaps', () => {
  const t = new CalorieTracker();
  const frame = (action, lane = 1, event = null) => ({
    detected: true,
    ready: true,
    action,
    lane,
    event,
  });
  let now = 0;
  const run = (seconds, make) => {
    for (let i = 0; i < seconds * 30; i++) {
      t.sample(make(), now, guy);
      now += 1000 / 30;
    }
  };
  run(10, () => frame('Standing'));
  run(2, () => frame('Bend Down'));
  t.sample(frame('Jump', 1, 'jump'), now, guy);
  now += 33;
  run(0.5, () => frame('Jump'));
  t.sample(frame('Standing', 0), now, guy);
  now += 33;
  run(0.5, () => frame('Standing', 0));
  assert.equal(t.jumps, 1);
  assert(Math.abs(t.seconds.still - 10) < 0.15, `still ${t.seconds.still}`);
  assert(Math.abs(t.seconds.crouch - 2) < 0.1);
  assert(t.seconds.jump > 0.45 && t.seconds.step > 0.45);
  const expected =
    (10 * kcalPerMinute(MET.still, guy) +
      2 * kcalPerMinute(MET.crouch, guy) +
      0.5 * kcalPerMinute(MET.jump, guy) +
      0.5 * kcalPerMinute(MET.step, guy)) /
    60;
  assert(Math.abs(t.kcal - expected) / expected < 0.05, `${t.kcal} vs ${expected}`);
  // A pause (or lost tracking) is not credited.
  const before = t.kcal;
  t.pause();
  now += 60000;
  t.sample(frame('Standing', 0), now, guy);
  assert.equal(t.kcal, before);
  t.sample({ detected: false }, now + 5000, guy);
  t.sample(frame('Standing', 0), now + 10000, guy);
  assert.equal(t.kcal, before);
});

test('calories count only in a running game with the camera switched on', () => {
  assert.equal(
    countsCalories({ state: 'running', cameraSelected: true, cameraActive: true }),
    true,
  );
  assert.equal(
    countsCalories({ state: 'running', cameraSelected: true, cameraActive: false }),
    false,
    'camera chosen but not started',
  );
  assert.equal(
    countsCalories({ state: 'running', cameraSelected: false, cameraActive: true }),
    false,
    'keyboard mode',
  );
  assert.equal(
    countsCalories({ state: 'running', cameraSelected: false, cameraActive: false }),
    false,
  );
  for (const state of ['ready', 'paused', 'over'])
    assert.equal(countsCalories({ state, cameraSelected: true, cameraActive: true }), false, state);
});

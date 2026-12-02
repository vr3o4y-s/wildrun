import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MotionClassifier,
  applyMotion,
  DEFAULT_THRESHOLDS,
} from '../src/motion/motion-classifier.js';
import { RunnerGame } from '../src/game/game.js';
import { cameraError } from '../src/motion/motion-camera.js';
function pose({ x = 0.5, dy = 0, noseDy = 0, visibility = 0.99 } = {}) {
  const points = Array.from({ length: 33 }, () => ({ x, y: 0.5, visibility }));
  for (const [id, y] of [
    [0, 0.28],
    [11, 0.4],
    [12, 0.4],
    [23, 0.65],
    [24, 0.65],
    [25, 0.78],
    [26, 0.78],
    [27, 0.93],
    [28, 0.93],
  ])
    points[id] = { x, y: y + dy + (id === 0 ? noseDy : 0), visibility };
  return points;
}
function setup() {
  const c = new MotionClassifier();
  c.calibrate();
  let now = 100;
  const feed = (points, frames = 12) => {
    const out = [];
    for (let i = 0; i < frames; i++) {
      out.push(c.update(points, now));
      now += 70;
    }
    return out;
  };
  feed(pose(), 30);
  return { c, feed };
}
test('defaults match Python thresholds and calibration adapts to standing pose', () => {
  const c = new MotionClassifier();
  assert.deepEqual(DEFAULT_THRESHOLDS, { jump: 0.3, bend: 0.7, margin: 0.15 });
  assert.equal(c.thresholds.jump, 0.3);
  const calibrated = setup().c;
  assert(calibrated.baseline);
  assert(Math.abs(calibrated.baseline.nose - 0.28) < 0.001);
  assert(calibrated.thresholds.jump < 0.28);
  assert(calibrated.thresholds.bend > 0.28);
});
test('mirrored camera zones map to left, center, and right without repeating lane steps', () => {
  const { feed } = setup();
  const g = new RunnerGame();
  g.start();
  g.nextRow = g.nextPower = 1e9;
  for (const [x, lane] of [
    [0.8, 0],
    [0.5, 1],
    [0.2, 2],
  ]) {
    for (const r of feed(pose({ x }), 20)) applyMotion(g, r);
    assert.equal(g.lane, lane);
  }
});
test('body rise triggers one jump until standing rearms it', () => {
  const { feed } = setup();
  let results = feed(pose({ dy: -0.12 }), 40);
  assert.equal(results.filter((r) => r.event === 'jump').length, 1);
  feed(pose(), 20);
  results = feed(pose({ dy: -0.12 }), 15);
  assert.equal(results.filter((r) => r.event === 'jump').length, 1);
});
test('bending triggers one slide; head nod alone does not', () => {
  const { feed } = setup();
  assert(feed(pose({ noseDy: 0.15 }), 20).every((r) => !r.event));
  feed(pose(), 15);
  // Lower legs can leave the image during a crouch; hips remain tracked.
  const crouch = pose({ dy: 0.12 });
  const results = feed(crouch, 35);
  assert.equal(results.filter((r) => r.event === 'slide').length, 1);
});
test('tracking loss suppresses commands and requires neutral posture before retriggering', () => {
  const { feed } = setup();
  feed(pose({ dy: -0.12 }), 15);
  const missing = feed(null, 5);
  assert(missing.every((r) => !r.detected && !r.event));
  assert(feed(pose({ dy: -0.12 }), 15).every((r) => !r.event));
  feed(pose(), 20);
  assert.equal(feed(pose({ dy: -0.12 }), 15).filter((r) => r.event === 'jump').length, 1);
});
test('low confidence and jitter cannot generate movement or an unstable calibration', () => {
  const c = new MotionClassifier();
  c.calibrate();
  for (let i = 0; i < 60; i++) c.update(pose({ x: i % 2 ? 0.2 : 0.8 }), i * 70);
  assert.equal(c.baseline, null);
  const { feed } = setup();
  assert(feed(pose({ visibility: 0.2 })).every((r) => !r.detected));
});
test('real game input receives camera jumps and slides; paused game stays unchanged', () => {
  const { feed } = setup();
  const g = new RunnerGame();
  g.start();
  g.nextRow = g.nextPower = 1e9;
  for (const r of feed(pose({ dy: -0.12 }), 15)) applyMotion(g, r);
  assert(g.vy > 0);
  for (let i = 0; i < 200; i++) g.update(1 / 120);
  feed(pose(), 20);
  for (const r of feed(pose({ dy: 0.12 }), 15)) applyMotion(g, r);
  assert(g.slide > 0);
  g.pause();
  applyMotion(g, { detected: true, ready: true, lane: 0, event: 'jump' });
  assert.equal(g.lane, 1);
});
test('permission, missing-camera, and camera-busy errors give actionable messages', () => {
  assert.match(cameraError({ name: 'NotAllowedError' }), /denied/);
  assert.match(cameraError({ name: 'NotFoundError' }), /No camera/);
  assert.match(cameraError({ name: 'NotReadableError' }), /busy/);
});

test('short modest jump triggers on its first raised frame', () => {
  const { feed } = setup();
  const result = feed(pose({ dy: -0.055 }), 1)[0];
  assert.equal(result.event, 'jump');
  assert(feed(pose({ dy: -0.055 }), 15).every((r) => !r.event));
});
test('crouch with hidden hips and one occluded shoulder remains detected', () => {
  const { feed } = setup();
  const crouch = pose({ dy: 0.1 });
  for (const i of [12, 23, 24]) crouch[i].visibility = 0.1;
  const results = feed(crouch, 15);
  assert(results.every((r) => r.detected && r.ready));
  assert.equal(results.filter((r) => r.event === 'slide').length, 1);
  assert.equal(results.at(-1).action, 'Bend Down');
});
test('waist bend does not require hips or knees to descend', () => {
  const { feed } = setup();
  const crouch = pose();
  for (const i of [0, 11, 12]) crouch[i].y += 0.1;
  assert.equal(feed(crouch, 15).filter((r) => r.event === 'slide').length, 1);
});
test('jump still works when the head briefly leaves the top of the image', () => {
  const { feed } = setup();
  const jump = pose({ dy: -0.08 });
  jump[0].visibility = 0.1;
  assert.equal(feed(jump, 1)[0].event, 'jump');
});
test('brief tracking gap preserves gesture arming without issuing phantom commands', () => {
  const { feed } = setup();
  assert(feed(null, 2).every((r) => !r.event && !r.detected));
  assert.equal(feed(pose({ dy: -0.06 }), 1)[0].event, 'jump');
});
test('held crouch stays low for seconds without repeated slide events, then expires', () => {
  let slides = 0;
  const g = new RunnerGame({
    onEvent: (e) => {
      if (e === 'slide') slides++;
    },
  });
  g.start();
  g.nextRow = g.nextPower = 1e9;
  const { feed } = setup();
  for (const r of feed(pose({ dy: 0.1 }), 65)) {
    applyMotion(g, r);
    for (let j = 0; j < 8; j++) g.update(1 / 120);
    if (r.action === 'Bend Down') assert(g.slide > 0);
  }
  assert.equal(slides, 1);
  assert(g.aliveTime > 4);
  for (let j = 0; j < 120; j++) g.update(1 / 120);
  assert.equal(g.slide, 0);
});

test('lane selection settles within 100 ms at 30 fps without triggering on a single outlier', () => {
  const { c } = setup();
  const now = c.lastSeen;
  c.update(pose({ x: 0.8 }), now + 33);
  c.update(pose({ x: 0.8 }), now + 66);
  assert.equal(c.update(pose({ x: 0.8 }), now + 99).lane, 0);
  const other = setup().c,
    t = other.lastSeen;
  other.update(pose({ x: 0.8 }), t + 33);
  other.update(pose(), t + 66);
  assert.equal(other.update(pose(), t + 99).lane, 1);
});

test('jump and crouch can follow each other without the old shared cooldown', () => {
  const { c } = setup();
  let now = c.lastSeen;
  const events = [];
  const send = (points, frames) => {
    for (let i = 0; i < frames; i++) {
      now += 33;
      const r = c.update(points, now);
      if (r.event) events.push({ event: r.event, time: now });
    }
  };
  send(pose({ dy: -0.08 }), 2);
  send(pose({ dy: 0.1 }), 4);
  assert.deepEqual(
    events.map((r) => r.event),
    ['jump', 'slide'],
  );
  assert(events[1].time - events[0].time < 250);
  send(pose({ dy: 0.1 }), 30);
  assert.equal(events.length, 2);
  send(pose(), 8);
  send(pose({ dy: -0.08 }), 1);
  assert.equal(events.at(-1).event, 'jump');
  assert.equal(events.length, 3);
});

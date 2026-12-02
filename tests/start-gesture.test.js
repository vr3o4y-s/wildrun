import test from 'node:test';
import assert from 'node:assert/strict';
import { StartGesture } from '../src/motion/start-gesture.js';
export function pose(arm = 0, up = true) {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.99 }));
  for (let i = 0; i < 9; i++) p[i].y = 0.3;
  p[11].y = p[12].y = 0.45;
  p[13].y = p[14].y = 0.52;
  p[15].y = p[16].y = 0.6;
  if (up) {
    p[13 + arm].y = 0.35;
    p[15 + arm].y = 0.18;
  }
  return p;
}
function arm(g, side = 0) {
  for (let t = 0; t <= 1000; t += 100) assert.equal(g.update(pose(side), t).start, false);
  assert.equal(g.armed, true);
}
test('either arm requires a full hold then a visible lowering; fires once', () => {
  for (const side of [0, 1]) {
    const g = new StartGesture();
    arm(g, side);
    assert.equal(g.update(pose(side), 1100).start, false);
    assert.equal(g.update(pose(side, false), 1200).start, false);
    assert.equal(g.update(pose(side, false), 1400).start, true);
    assert.equal(g.update(pose(side, false), 1500).start, false);
  }
});
test('brief raises, low confidence, clipped wrists and missing head cannot arm', () => {
  const g = new StartGesture();
  g.update(pose(), 0);
  g.update(pose(), 300);
  assert.equal(g.update(pose(0, false), 400).progress, 0);
  for (const index of [0, 11, 13, 15]) {
    const invalidGate = new StartGesture(),
      bad = pose();
    if (index === 0) for (let i = 0; i < 9; i++) bad[i].visibility = 0;
    else bad[index].visibility = 0.3;
    for (let t = 0; t <= 1200; t += 100) assert.equal(invalidGate.update(bad, t).armed, false);
  }
  const clipped = pose();
  clipped[15].y = -0.1;
  assert.equal(g.update(clipped, 500).progress, 0);
});
test('losing the raised arm, stale gaps or disabling cancels a completed hold', () => {
  for (const kind of ['lost', 'gap', 'disabled']) {
    const g = new StartGesture();
    arm(g);
    const down = pose(0, false);
    if (kind === 'lost') down[15].visibility = 0;
    const result = g.update(down, kind === 'gap' ? 2000 : 1100, kind !== 'disabled');
    assert.equal(result.start, false);
    assert.equal(result.armed, false);
  }
});
test('switching arms restarts the hold; duplicates cannot advance it', () => {
  const g = new StartGesture();
  for (let t = 0; t <= 600; t += 100) g.update(pose(), t);
  assert.equal(g.update(pose(1), 700).progress, 0);
  assert.equal(g.update(pose(1), 700).progress, 0);
  assert.equal(g.update(pose(1), 650).progress, 0);
  assert.equal(g.update(pose(1), 800).progress, 0.1);
});
test('ready state expires and one low frame cannot trigger a start', () => {
  const g = new StartGesture();
  arm(g);
  g.update(pose(0, false), 1100);
  g.update(pose(), 1200);
  assert.equal(g.update(pose(0, false), 1300).start, false);
  assert.equal(g.update(pose(0, false), 1400).start, false);
  const expired = new StartGesture();
  arm(expired);
  for (let t = 1100; t <= 7100; t += 100) expired.update(pose(), t);
  assert.equal(expired.armed, false);
});

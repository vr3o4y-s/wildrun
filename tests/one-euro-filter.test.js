import test from 'node:test';
import assert from 'node:assert/strict';
import { OneEuroFilter } from '../src/motion/one-euro-filter.js';
test('adaptive filtering reduces rest jitter while settling a fast step sooner than the old EMA', () => {
  const filter = new OneEuroFilter();
  let ema = 0.5,
    oldError = 0,
    newError = 0;
  for (let i = 0; i < 120; i++) {
    const x = 0.5 + (i % 2 ? 0.004 : -0.004);
    ema += 0.7 * (x - ema);
    const next = filter.update(x, (i * 1000) / 30);
    if (i > 30) {
      oldError += (ema - 0.5) ** 2;
      newError += (next - 0.5) ** 2;
    }
  }
  assert(newError < oldError * 0.5);
  filter.reset();
  filter.update(0.5, 0);
  ema = 0.5;
  let old95 = Infinity,
    new95 = Infinity;
  for (let i = 1; i <= 10; i++) {
    ema += 0.7 * (0.2 - ema);
    const next = filter.update(0.2, (i * 1000) / 30);
    if (Math.abs(ema - 0.2) < 0.015) old95 = Math.min(old95, i);
    if (Math.abs(next - 0.2) < 0.015) new95 = Math.min(new95, i);
  }
  assert(new95 < old95);
});
test('filter tolerates variable frame spacing and resets after long tracking gaps', () => {
  const f = new OneEuroFilter();
  f.update(0.5, 0);
  let previous = 0.5;
  for (const time of [16, 49, 120, 170]) {
    const value = f.update(0.2, time);
    assert(value >= 0.2 && value <= previous);
    previous = value;
  }
  assert.equal(f.update(0.8, 170), previous);
  assert.equal(f.update(0.8, 1200), 0.8);
});

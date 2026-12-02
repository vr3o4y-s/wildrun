import test from 'node:test';
import assert from 'node:assert/strict';
import { Encouragement } from '../src/game/encouragement.js';
const game = () => ({ state: 'running', distance: 0, coins: 0, score: 0, aliveTime: 10 });
test('milestones produce one message with a quiet interval between praise', () => {
  const c = new Encouragement(),
    g = game();
  g.distance = 250;
  assert.match(c.update(g, 1000), /250 m/);
  assert.equal(c.update(g, 1000), null);
  g.coins = 25;
  g.aliveTime = 12;
  assert.equal(c.update(g, 1000), null);
  g.coins = 50;
  g.aliveTime = 20;
  assert.match(c.update(g, 1000), /50 COINS/);
  g.score = 1100;
  g.aliveTime = 30;
  assert.match(c.update(g, 1000), /PERSONAL BEST/);
  g.aliveTime = 40;
  assert.equal(c.update(g, 1000), null);
});
test('move encouragement is spaced and stops outside gameplay; reset permits new milestones', () => {
  const c = new Encouragement(),
    g = game();
  assert.equal(c.event('jump', g), null);
  c.event('slide', g);
  assert.match(c.event('jump', g), /NICE JUMP/);
  g.state = 'paused';
  g.distance = 500;
  assert.equal(c.update(g, 0), null);
  assert.equal(c.event('slide', g), null);
  c.reset();
  g.state = 'running';
  assert.match(c.update(g, 0), /500 m/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { RunnerGame, makeRow, seededRandom, STEP } from '../src/game/game.js';

function isolated() {
  const game = new RunnerGame({ random: seededRandom(42) });
  game.start();
  game.nextRow = 1e9;
  game.nextPower = 1e9;
  return game;
}
function advance(game, seconds) {
  for (let i = 0; i < Math.ceil(seconds / STEP); i++) game.update(STEP);
}
test('every generated row leaves a lane clear and coins mark it', () => {
  const random = seededRandom(12);
  for (let i = 0; i < 10000; i++) {
    const row = makeRow(random, i * 40);
    assert(!row.objects.some((o) => o.lane === row.safeLane && o.kind !== 'coin'));
    assert.equal(row.objects.filter((o) => o.kind === 'coin').length, 7);
  }
});
test('lane switches stop at bounds and work while jumping', () => {
  const g = isolated();
  g.input('left');
  g.input('left');
  advance(g, 0.2);
  assert.equal(g.lane, 0);
  assert.equal(g.x, -2.8);
  g.input('jump');
  g.input('right');
  advance(g, 0.2);
  assert.equal(g.lane, 1);
  assert(g.y > 0);
});
test('jump clears a hurdle and returns to ground', () => {
  const g = isolated();
  g.add({ kind: 'hurdle', lane: 1, z: -6, length: 1.2 });
  g.input('jump');
  advance(g, 1);
  assert.equal(g.state, 'running');
  assert.equal(g.y, 0);
});
test('standing collision ends run, sliding clears arch', () => {
  const g = isolated();
  g.add({ kind: 'arch', lane: 1, z: -4, length: 1.2 });
  advance(g, 0.4);
  assert.equal(g.state, 'over');
  const slide = isolated();
  slide.add({ kind: 'arch', lane: 1, z: -4, length: 1.2 });
  slide.input('slide');
  advance(slide, 0.4);
  assert.equal(slide.state, 'running');
});
test('downward swipe cancels a jump', () => {
  const g = isolated();
  g.input('jump');
  advance(g, 0.2);
  g.input('slide');
  advance(g, 0.2);
  assert.equal(g.y, 0);
  assert(g.slide > 0);
});
test('ramp lets runner reach train roof without collision', () => {
  const g = isolated();
  g.add({ kind: 'train', lane: 1, z: -20, length: 13 });
  g.add({ kind: 'ramp', lane: 1, z: -11, length: 5 });
  advance(g, 1.2);
  assert.equal(g.state, 'running');
  assert.equal(g.y, 3);
  advance(g, 1.5);
  assert.equal(g.state, 'running');
  assert.equal(g.y, 0);
});
test('train without ramp causes a collision', () => {
  const g = isolated();
  g.add({ kind: 'train', lane: 1, z: -12, length: 13 });
  advance(g, 1);
  assert.equal(g.state, 'over');
});
test('board absorbs one crash and expires', () => {
  const g = isolated();
  g.input('board');
  assert.equal(g.boards, 2);
  g.add({ kind: 'hurdle', lane: 1, z: -2, length: 1.2 });
  advance(g, 0.2);
  assert.equal(g.state, 'running');
  assert.equal(g.board, 0);
  assert(g.invincible > 0);
  advance(g, 3);
  g.hit();
  assert.equal(g.state, 'over');
});
test('coin collection is one-time and magnet attracts across lanes', () => {
  const g = isolated();
  g.add({ kind: 'coin', lane: 1, z: -1, y: 1, length: 0.5 });
  advance(g, 0.3);
  assert.equal(g.coins, 1);
  advance(g, 0.5);
  assert.equal(g.coins, 1);
  g.magnet = 10;
  g.add({ kind: 'coin', lane: 0, z: -8, y: 1, length: 0.5 });
  advance(g, 0.6);
  assert.equal(g.coins, 2);
});
test('jetpack clears obstacles and lands when expired', () => {
  const g = isolated();
  g.jetpack = 2;
  g.add({ kind: 'train', lane: 1, z: -15, length: 13 });
  advance(g, 1);
  assert.equal(g.state, 'running');
  assert(g.y > 6);
  advance(g, 3);
  assert.equal(g.y, 0);
});
test('pause freezes distance and timers; restart clears transient state', () => {
  const g = isolated();
  g.input('board');
  advance(g, 1);
  g.pause();
  const d = g.distance,
    b = g.board;
  advance(g, 5);
  assert.equal(g.distance, d);
  assert.equal(g.board, b);
  g.resume();
  advance(g, 0.1);
  assert(g.distance > d);
  g.start();
  assert.equal(g.distance, 0);
  assert.equal(g.coins, 0);
  assert.equal(g.boards, 3);
  assert.equal(g.board, 0);
  assert.equal(g.state, 'running');
});
test('long runs cap speed and bound world object count', () => {
  const g = new RunnerGame({ random: seededRandom(4) });
  g.start();
  g.invincible = 10000;
  advance(g, 600);
  assert.equal(g.state, 'running');
  assert.equal(g.speed, 30);
  assert(g.objects.length < 100);
  assert(g.objects.every((o) => o.z < 24));
});

test('one-lane response completes within 100 ms without overshoot', () => {
  const g = isolated();
  g.input('left');
  advance(g, 0.1);
  assert.equal(g.x, -2.8);
  g.input('right');
  advance(g, 0.1);
  assert.equal(g.x, 0);
  g.input('right');
  advance(g, 0.1);
  assert.equal(g.x, 2.8);
});
test('boulders are jumpable obstacles that end the run if hit', () => {
  const jumper = isolated();
  jumper.add({ kind: 'rock', lane: 1, z: -6, length: 1.3 });
  jumper.input('jump');
  advance(jumper, 1);
  assert.equal(jumper.state, 'running');
  const runner = isolated();
  runner.add({ kind: 'rock', lane: 1, z: -6, length: 1.3 });
  advance(runner, 1);
  assert.equal(runner.state, 'over');
  assert.equal(runner.crashCause, 'rock');
  const slider = isolated();
  slider.add({ kind: 'rock', lane: 1, z: -6, length: 1.3 });
  slider.input('slide');
  advance(slider, 1);
  assert.equal(slider.state, 'over', 'sliding does not get under a boulder');
  const dodger = isolated();
  dodger.add({ kind: 'rock', lane: 1, z: -6, length: 1.3 });
  dodger.input('left');
  advance(dodger, 1);
  assert.equal(dodger.state, 'running');
});
test('boulders appear in generated rows and a hoverboard shield smashes them', () => {
  const random = seededRandom(5);
  let rocks = 0;
  for (let i = 0; i < 2000; i++)
    rocks += makeRow(random, i * 40, 0.5).objects.filter((o) => o.kind === 'rock').length;
  assert(rocks > 200, `only ${rocks} boulders`);
  const g = isolated();
  g.input('board');
  g.add({ kind: 'rock', lane: 1, z: -2, length: 1.3 });
  advance(g, 0.3);
  assert.equal(g.state, 'running');
  assert(g.invincible > 0);
});

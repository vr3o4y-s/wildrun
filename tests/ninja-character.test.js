import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createNinja } from '../src/graphics/ninja-character.js';

const game = (over) => ({
  state: 'running',
  speed: 20,
  jetpack: 0,
  slide: 0,
  grounded: true,
  vy: 0,
  y: 0,
  ...over,
});
const bounds = (root) => {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
};
const settle = (anim, g, seconds = 1) => {
  for (let t = 0; t < seconds; t += 1 / 120) anim.update(1 / 120, g);
};

test('ninja stands about as tall as the 1.7 m collision box and rests on the ground', () => {
  const { root, animation } = createNinja();
  settle(animation, game({ state: 'ready' }));
  const b = bounds(root);
  assert(b.max.y > 1.6 && b.max.y < 2.0, `height ${b.max.y}`);
  assert(b.min.y > -0.08 && b.min.y < 0.1, `feet ${b.min.y}`);
});

test('sliding ninja fits under hanging barriers (bottom at 1.0 m)', () => {
  for (const variant of ['guy', 'girl']) {
    const { root, animation } = createNinja({ variant });
    animation.play('Slide');
    settle(animation, game({ slide: 1 }), 0.5);
    assert(bounds(root).max.y < 1.0, `${variant} slide top ${bounds(root).max.y}`);
  }
});

test('the girl runner is a distinct build on the same rig and animations', () => {
  const guy = createNinja({ variant: 'guy' }),
    girl = createNinja({ variant: 'girl' });
  assert.equal(girl.variant, 'girl');
  assert.equal(createNinja({ variant: 'nope' }).variant, 'guy');
  settle(girl.animation, game({ state: 'ready' }));
  settle(guy.animation, game({ state: 'ready' }));
  const g = bounds(girl.root);
  assert(g.max.y > 1.55 && g.max.y < 2.0 && g.min.y > -0.08, `girl height ${g.max.y}`);
  const meshes = (r) => {
    let n = 0;
    r.traverse((o) => {
      if (o.isMesh) n++;
    });
    return n;
  };
  assert(meshes(girl.root) > meshes(guy.root), 'the ponytail adds parts');
  assert(girl.animation.rig.ponytail.length === 5 && guy.animation.rig.ponytail === null);
  assert.deepEqual(Object.keys(girl.animation.actions), ['Run', 'Jump', 'Slide', 'Hit']);
});

test('all actions animate and a full jump ends upright', () => {
  const { root, animation } = createNinja();
  assert.deepEqual(Object.keys(animation.actions), ['Run', 'Jump', 'Slide', 'Hit']);
  animation.jump(game({ vy: 11 }));
  assert.equal(animation.active, 'Jump');
  settle(animation, game({ grounded: false, vy: 5 }), 0.4);
  assert(animation.flip > 1, 'mid-jump flip is under way');
  settle(animation, game({ grounded: true }), 0.3);
  assert.equal(animation.active, 'Run');
  assert.equal(animation.flip, 0);
  animation.play('Hit');
  for (let i = 0; i < 120; i++) animation.mixer.update(1 / 120);
  assert(animation.pose.hipsX < -1, 'stumbles backwards on a crash');
  root.traverse((o) => {
    if (o.isMesh) assert(Number.isFinite(o.matrixWorld.elements[13]));
  });
});

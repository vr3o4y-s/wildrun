import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PixelTrail } from '../src/graphics/pixel-trail.js';
import { seededRandom } from '../src/game/game.js';

const origin = new THREE.Vector3(0, 0, 0);
const instances = (trail) =>
  Array.from({ length: trail.mesh.count }, (_, i) => {
    const m = new THREE.Matrix4(),
      c = new THREE.Color();
    trail.mesh.getMatrixAt(i, m);
    trail.mesh.getColorAt(i, c);
    const p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3();
    m.decompose(p, q, s);
    return { p, s, c };
  });

test('pixel trail: grid-snapped voxels, stepped sizes, palette colours only', () => {
  const trail = new PixelTrail(new THREE.Scene(), { random: seededRandom(3) });
  for (let i = 0; i < 60; i++) {
    origin.x = Math.sin(i / 5) * 2.8;
    trail.update(1 / 60, 'jetpack', origin);
  }
  const list = instances(trail);
  assert(list.length > 10, `only ${list.length} voxels`);
  const palette = ['#ffd347', '#fff0ca', '#e07b3c'].map((c) => new THREE.Color(c).getHexString());
  for (const { p, s, c } of list) {
    for (const v of [p.x, p.y, p.z])
      assert(Math.abs(v / 0.08 - Math.round(v / 0.08)) < 1e-4, `off-grid ${v}`);
    assert(
      [0.16, 0.12, 0.08].some((size) => Math.abs(s.x - size) < 1e-6) &&
        Math.abs(s.x - s.y) < 1e-6 &&
        Math.abs(s.y - s.z) < 1e-6,
      `size ${s.x}`,
    );
    assert(palette.includes(c.getHexString()), `colour ${c.getHexString()}`);
  }
});

test('pixel trail animates in 15 fps steps, fades out after the power-up and stays bounded', () => {
  const trail = new PixelTrail(new THREE.Scene(), { random: seededRandom(9), capacity: 40 });
  trail.update(1 / 120, 'board', origin);
  assert.equal(trail.particles.length, 0, 'nothing until a full animation step');
  for (let i = 0; i < 600; i++) trail.update(1 / 60, 'board', origin);
  assert(trail.particles.length <= 40);
  const before = trail.particles.length;
  for (let i = 0; i < 4; i++) trail.update(1 / 60, null, origin);
  assert(
    trail.particles.length > 0 && trail.particles.length <= before,
    'existing sparks linger briefly',
  );
  for (let i = 0; i < 60; i++) trail.update(1 / 60, null, origin);
  assert.equal(trail.particles.length, 0);
  assert.equal(trail.mesh.count, 0);
  trail.update(1 / 15, 'jetpack', origin);
  trail.clear();
  assert.equal(trail.mesh.count, 0);
});

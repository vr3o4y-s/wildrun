import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  flattenScenery,
  ScrollingInstances,
  ViewPool,
  AdaptiveResolution,
  wrapZ,
} from '../src/graphics/rendering.js';

test('all supplied scenery merges without losing geometry or bounds', async () => {
  for (const name of [
    'tree_1',
    'tree_2',
    'tree_3',
    'bush_1',
    'rock_1',
    'rock_3',
    'log_1',
    'grass_1',
  ]) {
    const bytes = await fs.readFile(new URL(`../public/assets/${name}.glb`, import.meta.url));
    const gltf = await new GLTFLoader().parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
    );
    const before = new THREE.Box3().setFromObject(gltf.scene);
    let vertices = 0;
    gltf.scene.traverse((o) => {
      if (o.isMesh) vertices += o.geometry.index?.count ?? o.geometry.attributes.position.count;
    });
    const merged = flattenScenery(gltf.scene);
    const after = new THREE.Box3().setFromObject(merged);
    assert.equal(merged.geometry.attributes.position.count, vertices);
    assert(before.min.distanceTo(after.min) < 0.001);
    assert(before.max.distanceTo(after.max) < 0.001);
    assert.equal(merged.geometry.attributes.color.count, vertices);
  }
});
test('294 sleepers batch into one mesh and wrap without changing scale', () => {
  const group = new THREE.Group(),
    geometry = new THREE.BoxGeometry(),
    material = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 294; i++) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(i % 3, 0, -Math.floor(i / 3) * 2.2);
    mesh.scale.set(2.25, 0.12, 0.25);
    group.add(mesh);
  }
  const batch = new ScrollingInstances(group, 215.6, 25);
  assert.equal(group.children.length, 1);
  assert.equal(group.children[0].count, 294);
  batch.advance(400);
  const matrix = new THREE.Matrix4();
  group.children[0].getMatrixAt(0, matrix);
  assert(Math.abs(matrix.elements[14] - wrapZ(0, 400, 25, 215.6)) < 0.0001);
  assert.equal(matrix.elements[0], 2.25);
});
test('multi-part objects keep relative offsets when crossing wrap boundary', () => {
  const group = new THREE.Group(),
    root = new THREE.Group();
  root.position.z = 24;
  const geometry = new THREE.BoxGeometry(),
    material = new THREE.MeshBasicMaterial();
  for (const z of [-4, 4]) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = z;
    root.add(mesh);
  }
  group.add(root);
  const batch = new ScrollingInstances(group, 220, 30);
  batch.advance(10);
  const array = group.children[0].instanceMatrix.array;
  assert.equal(array[30] - array[14], 8);
  assert.equal(array[14], -190);
});
test('pool reuses views and geometry across repeated runs', () => {
  const pool = new ViewPool(
    () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()),
  );
  pool.warm('coin', 70);
  const created = pool.created;
  for (let run = 0; run < 100; run++) {
    const views = Array.from({ length: 60 }, () => pool.acquire('coin'));
    assert.equal(views[0].geometry, views[59].geometry);
    views.forEach((v) => pool.release(v));
  }
  assert.equal(pool.created, created);
});
test('adaptive resolution responds to sustained slow frames and recovers gradually', () => {
  const q = new AdaptiveResolution(1.25);
  for (let i = 0; i < 90; i++) q.sample(1 / 30);
  assert(q.ratio < 1.25);
  for (let i = 0; i < 2000; i++) q.sample(1 / 20);
  assert.equal(q.ratio, 0.65);
  for (let i = 0; i < 120; i++) q.sample(1 / 60);
  assert.equal(q.ratio, 0.65);
  for (let i = 0; i < 4000; i++) q.sample(1 / 60);
  assert.equal(q.ratio, 1.25);
});

test('slowAtFloor counts only slow windows that start at the lowest resolution', () => {
  const q = new AdaptiveResolution(1.25);
  for (let i = 0; i < 2000; i++) q.sample(1 / 20);
  assert.equal(q.ratio, 0.65);
  assert(q.slowAtFloor >= 2);
  for (let i = 0; i < 130; i++) q.sample(1 / 60);
  assert.equal(q.slowAtFloor, 0);
});

test('mergeByMaterial keeps geometry and bounds while making one mesh per material', async () => {
  const { mergeByMaterial } = await import('../src/graphics/rendering.js');
  const a = new THREE.MeshStandardMaterial(),
    b = new THREE.MeshStandardMaterial();
  const group = new THREE.Group();
  const parts = [
    [a, 0],
    [a, 2],
    [b, -3],
  ].map(([mat, x]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), mat);
    m.position.x = x;
    m.rotation.z = 0.4;
    m.receiveShadow = true;
    group.add(m);
    return m;
  });
  group.position.set(5, 1, -2);
  const before = new THREE.Box3().setFromObject(group);
  const merged = mergeByMaterial(group);
  merged.position.copy(group.position);
  assert.equal(merged.children.length, 2);
  assert.deepEqual(
    merged.children.map((m) => m.material),
    [a, b],
  );
  assert.equal(merged.children[0].geometry.attributes.position.count, 2 * 36);
  assert(merged.children.every((m) => m.receiveShadow));
  const after = new THREE.Box3().setFromObject(merged);
  assert(before.min.distanceTo(after.min) < 1e-4 && before.max.distanceTo(after.max) < 1e-4);
  assert.equal(parts.length, 3);
});

test('adaptive resolution aims for the display refresh rate, not a fixed 60', () => {
  const q = new AdaptiveResolution(1.25);
  for (let i = 0; i < 480; i++) q.sample(1 / 120);
  assert.equal(q.target, 120);
  assert.equal(q.ratio, 1.25);
  // 75 FPS on a 120 Hz screen is now "slow" and lowers resolution.
  for (let i = 0; i < 300; i++) q.sample(1 / 75);
  assert(q.ratio < 1.25);
});

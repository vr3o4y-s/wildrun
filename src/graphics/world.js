import * as THREE from 'three';
import { createGrassField, createGroundTexture } from './grass.js';
import { material, mats } from './materials.js';
import { box } from './objects.js';
import { mergeByMaterial, ScrollingInstances } from './rendering.js';

// Ground, railway, track portals and mountains. advance() scrolls everything that repeats.
export function createWorld(scene, renderer) {
  // Textured meadow ground (tiles every GROUND_TILE m and scrolls with the track) plus swaying tufts.
  const GROUND_TILE = 6,
    groundTexture = createGroundTexture(renderer);
  groundTexture.repeat.set(240 / GROUND_TILE, 340 / GROUND_TILE);
  mats.grass.map = groundTexture;
  mats.grass.color.set('#ffffff');
  box(scene, 240, 0.5, 340, mats.grass, 0, -0.6, -100);
  const grassField = createGrassField(scene);
  box(scene, 10.4, 0.24, 340, mats.ballast, 0, -0.22, -100);
  for (const x of [-2.8, 0, 2.8])
    for (const side of [-0.78, 0.78]) box(scene, 0.09, 0.12, 340, mats.rail, x + side, -0.05, -100);
  const ties = new THREE.Group();
  scene.add(ties);
  for (let z = -190; z < 25; z += 2.2)
    for (const x of [-2.8, 0, 2.8]) box(ties, 2.25, 0.12, 0.25, mats.tie, x, -0.1, z);
  const tieInstances = new ScrollingInstances(ties, 215.6, 25);
  // A repeated trackside structure makes speed and lane depth easy to read.
  const portals = new THREE.Group();
  scene.add(portals);
  for (let z = -180; z < 25; z += 35) {
    for (const x of [-6.1, 6.1]) box(portals, 0.22, 7, 0.22, mats.dark, x, 3.5, z);
    box(portals, 12.6, 0.22, 0.25, mats.dark, 0, 7, z);
    box(portals, 2.4, 0.6, 0.18, mats.cream, 0, 6.6, z);
  }
  const portalInstances = new ScrollingInstances(portals, 210, 30);
  // 24 cones share two materials and merge into two meshes (2 draw calls instead of 24).
  const mountainSource = new THREE.Group();
  const mountainMats = [material('#6d8771'), material('#81967a')];
  for (let i = 0; i < 24; i++) {
    const mesh = new THREE.Mesh(
      new THREE.ConeGeometry(12 + Math.random() * 14, 25 + Math.random() * 25, 5),
      mountainMats[i % 2],
    );
    mesh.position.set((i % 2 ? 1 : -1) * (30 + Math.random() * 70), 8, -50 - Math.random() * 160);
    mountainSource.add(mesh);
  }
  const mountains = mergeByMaterial(mountainSource);
  scene.add(mountains);
  mountainSource.traverse((o) => o.geometry?.dispose());
  return {
    advance(travel) {
      tieInstances.advance(travel);
      portalInstances.advance(travel);
      grassField.advance(travel);
      groundTexture.offset.y = (groundTexture.offset.y + travel / GROUND_TILE) % 1;
    },
  };
}

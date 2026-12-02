import * as THREE from 'three';
import { flattenScenery, ScrollingInstances } from './rendering.js';

export const SCENERY_MODELS = [
  'tree_1',
  'tree_2',
  'tree_3',
  'bush_1',
  'rock_1',
  'rock_3',
  'log_1',
  'grass_1',
];

// Scenery must never reach into the lanes. Some supplied models are long and flat (a slab rock is
// ~9x wider than tall, a fallen log ~8x longer), so measure the placed footprint and slide it
// outward until its inner edge clears the track. Rocks, logs and bushes stay off the ballast
// (5.2 m); tree canopies may overhang the ballast but stay clear of the outer lanes (2.8 m + 1.1 m).
const GROUND_CLEARANCE = 5.6,
  TREE_CLEARANCE = 4.4,
  clearBox = new THREE.Box3();
function keepOffTrack(model, clearance) {
  model.updateMatrixWorld(true);
  clearBox.setFromObject(model);
  const side = Math.sign(model.position.x) || 1,
    inner = side > 0 ? clearBox.min.x : -clearBox.max.x;
  if (inner < clearance) model.position.x += side * (clearance - inner);
}
// Scales a model to `height`, centres it and rests it on the ground.
function normalizeModel(model, height) {
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = height / size.y;
  model.scale.multiplyScalar(scale);
  model.updateMatrixWorld(true);
  const fitted = new THREE.Box3().setFromObject(model);
  const center = fitted.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= fitted.min.y;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  const wrapper = new THREE.Group();
  wrapper.add(model);
  return wrapper;
}
// Scatters the forest beside the track. models: Map of name -> loaded GLTF.
export function createScenery(scene, models) {
  const scenery = new Map([...models].map(([name, gltf]) => [name, flattenScenery(gltf.scene)]));
  const decor = new THREE.Group();
  scene.add(decor);
  for (let i = 0; i < 100; i++) {
    const name = i % 7 === 0 ? 'rock_3' : i % 5 === 0 ? 'bush_1' : `tree_${(i % 3) + 1}`;
    const model = normalizeModel(
      scenery.get(name).clone(),
      name.startsWith('tree') ? 4.5 + Math.random() * 6 : 1 + Math.random() * 1.8,
    );
    model.position.x = (i % 2 ? 1 : -1) * (7 + Math.random() * 25);
    model.position.z = -Math.random() * 220 + 20;
    model.rotation.y = Math.random() * Math.PI * 2;
    keepOffTrack(model, name.startsWith('tree') ? TREE_CLEARANCE : GROUND_CLEARANCE);
    decor.add(model);
  }
  // Supplied rocks, grass, and fallen logs line the shoulders of the railway.
  for (let i = 0; i < 50; i++) {
    const name = ['grass_1', 'log_1', 'rock_1'][i % 3];
    const model = normalizeModel(scenery.get(name).clone(), 0.4 + Math.random() * 0.7);
    model.position.x = (i % 2 ? 1 : -1) * (5.5 + Math.random() * 3);
    model.position.z = -Math.random() * 220 + 20;
    model.rotation.y = Math.random() * 6;
    keepOffTrack(model, GROUND_CLEARANCE);
    decor.add(model);
  }
  return new ScrollingInstances(decor, 220, 30);
}

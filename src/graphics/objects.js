import * as THREE from 'three';
import { mats } from './materials.js';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
export function box(parent, w, h, d, mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(boxGeo, mat);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function cylinder(radius, height, mat, parent, segments = 10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, segments), mat);
  mesh.castShadow = false;
  parent.add(mesh);
  return mesh;
}

// Builds one obstacle, coin or power-up by kind.
export function makeObject(kind) {
  const group = new THREE.Group();
  if (kind === 'train') {
    box(group, 2.1, 2.75, 13, mats.train, 0, 1.45, 0);
    box(group, 2.18, 0.22, 13.1, mats.cream, 0, 2.9, 0);
    box(group, 2.13, 0.22, 12.9, mats.cream, 0, 0.8, 0);
    box(group, 1.65, 0.8, 0.05, mats.window, 0, 2.1, 6.52);
    for (const x of [-0.7, 0.7]) {
      box(group, 0.3, 0.25, 0.07, mats.white, x, 0.65, 6.55);
      for (let z = -5; z < 6; z += 2.6)
        box(group, 0.05, 0.9, 1.7, mats.window, Math.sign(x) * 1.06, 2, z);
    }
    box(group, 1.7, 0.3, 13.2, mats.dark, 0, 0.2, 0);
  } else if (kind === 'hurdle') {
    box(group, 2.05, 0.75, 0.65, mats.red, 0, 0.65, 0);
    for (const x of [-0.72, 0, 0.72]) {
      const stripe = box(group, 0.22, 0.78, 0.67, mats.cream, x, 0.65, 0);
      stripe.rotation.z = -0.4;
    }
    for (const x of [-0.8, 0.8]) box(group, 0.14, 0.4, 0.9, mats.dark, x, 0.2, 0);
  } else if (kind === 'rock') {
    // A chunky low-poly boulder (about 1 m tall, lane-wide) with a mossy cap: jump it or dodge it.
    const boulder = (radius, scale, mat, y, seed) => {
      let s = seed;
      const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
      const geo = new THREE.IcosahedronGeometry(radius, 1);
      const p = geo.attributes.position;
      const seen = new Map();
      for (let i = 0; i < p.count; i++) {
        const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
        if (!seen.has(key)) seen.set(key, 0.82 + r() * 0.3);
        const k = seen.get(key);
        p.setXYZ(i, p.getX(i) * k * scale[0], p.getY(i) * k * scale[1], p.getZ(i) * k * scale[2]);
      }
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.translate(0, y - geo.boundingBox.min.y, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
      return geo.boundingBox;
    };
    boulder(1, [0.95, 0.5, 0.62], mats.rock, -0.06, 7);
    boulder(0.62, [1, 0.28, 0.8], mats.moss, 0.66, 11);
  } else if (kind === 'arch') {
    for (const x of [-1, 1]) box(group, 0.18, 3.4, 0.6, mats.dark, x, 1.7, 0);
    box(group, 2.15, 2.2, 0.7, mats.mint, 0, 2.2, 0);
    box(group, 2.15, 0.13, 0.76, mats.cream, 0, 1.1, 0);
    const arrow = box(group, 0.45, 0.12, 0.1, mats.dark, -0.16, 2.1, 0.4);
    arrow.rotation.z = -0.6;
    const arrow2 = box(group, 0.45, 0.12, 0.1, mats.dark, 0.16, 2.1, 0.4);
    arrow2.rotation.z = 0.6;
  } else if (kind === 'ramp') {
    const shape = new THREE.Shape();
    shape.moveTo(-2.5, 0);
    shape.lineTo(2.5, 0);
    shape.lineTo(-2.5, 3);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 2.05, bevelEnabled: false });
    geo.rotateY(-Math.PI / 2);
    geo.translate(1.025, 0, 0);
    const ramp = new THREE.Mesh(geo, mats.tie);
    ramp.castShadow = false;
    ramp.receiveShadow = true;
    group.add(ramp);
    // Top slopes from the player-facing low edge toward the train roof.
  } else if (kind === 'coin') {
    const coin = cylinder(0.32, 0.09, mats.gold, group, 16);
    coin.rotation.x = Math.PI / 2;
    const inset = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.018, 5, 16), mats.cream);
    inset.position.z = 0.055;
    group.add(inset);
  } else {
    const colors = {
      magnet: mats.red,
      jetpack: mats.blue,
      multiplier: mats.gold,
      sneakers: mats.purple,
    };
    const shell = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), colors[kind]);
    group.add(shell);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.035, 5, 24), mats.white);
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff8de';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 68px sans-serif';
    ctx.fillText({ magnet: 'U', jetpack: '↑', multiplier: '×2', sneakers: '↟' }[kind], 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    label.scale.set(1, 1, 1);
    label.position.y = 0.05;
    group.add(label);
  }
  return group;
}

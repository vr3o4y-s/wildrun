import * as THREE from 'three';
import { ScrollingInstances } from './rendering.js';

// Shared wind clock for swaying grass (seconds). main.js advances it every frame.
export const wind = { value: 0 };

const rand = (() => {
  let s = 20240611;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
})();

// One tuft = a fan of thin tapered blades with dark roots and sunlit tips (vertex colors).
function tuftGeometry({ blades = 10, flower = null } = {}) {
  const positions = [],
    colors = [],
    root = new THREE.Color('#5d7d3c'),
    tip = new THREE.Color();
  for (let i = 0; i < blades; i++) {
    const angle = rand() * Math.PI * 2,
      lean = 0.08 + rand() * 0.22,
      height = 0.3 + rand() * 0.35,
      width = 0.045 + rand() * 0.03;
    const dx = Math.cos(angle),
      dz = Math.sin(angle),
      px = -dz * width,
      pz = dx * width;
    const ox = (rand() - 0.5) * 0.22,
      oz = (rand() - 0.5) * 0.22;
    positions.push(
      ox - px,
      0,
      oz - pz,
      ox + px,
      0,
      oz + pz,
      ox + dx * lean,
      height,
      oz + dz * lean,
    );
    tip.setHSL(0.21 + rand() * 0.06, 0.55 + rand() * 0.15, 0.38 + rand() * 0.12);
    colors.push(root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b);
  }
  if (flower) {
    // A tiny four-petal head on a short stem, for scattered wildflowers.
    const c = new THREE.Color(flower),
      h = 0.42,
      r = 0.05;
    for (const [ax, az] of [
      [1, 0],
      [0, 1],
    ])
      positions.push(
        -ax * r,
        h,
        -az * r,
        ax * r,
        h,
        az * r,
        0,
        h + 0.05,
        0,
        -ax * r,
        h,
        -az * r,
        0,
        h - 0.03,
        0,
        ax * r,
        h,
        az * r,
      );
    for (let i = 0; i < 12; i++) colors.push(c.r, c.g, c.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Upward normals light grass like the ground beneath it (no dark back faces).
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      positions.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  return geometry;
}

function grassMaterial() {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float windPhase = instanceMatrix[3][0] * .35 + instanceMatrix[3][2] * .21;
        #else
          float windPhase = 0.;
        #endif
        transformed.x += sin(uWind * 2.3 + windPhase) * .10 * position.y;
        transformed.z += cos(uWind * 1.7 + windPhase) * .05 * position.y;`,
      );
  };
  return material;
}

// Thousands of tufts in a few instanced draw calls, scrolling with the rest of the scenery.
export function createGrassField(
  scene,
  { count = 4200, span = 220, end = 30, groundY = -0.35 } = {},
) {
  const variants = [
    { geometry: tuftGeometry(), weight: 0.84 },
    { geometry: tuftGeometry({ blades: 6, flower: '#ffd347' }), weight: 0.08 },
    { geometry: tuftGeometry({ blades: 6, flower: '#f5dfad' }), weight: 0.05 },
    { geometry: tuftGeometry({ blades: 6, flower: '#ba88d4' }), weight: 0.03 },
  ];
  const material = grassMaterial(),
    group = new THREE.Group();
  scene.add(group);
  for (let i = 0; i < count; i++) {
    let roll = rand(),
      variant = variants[0];
    for (const v of variants) {
      if (roll < v.weight) {
        variant = v;
        break;
      }
      roll -= v.weight;
    }
    const tuft = new THREE.Mesh(variant.geometry, material);
    // Denser right beside the ballast, thinning toward the forest.
    const side = rand() < 0.5 ? -1 : 1,
      distance = 5.5 + Math.pow(rand(), 1.7) * 36;
    tuft.position.set(side * distance, groundY, end - rand() * span);
    tuft.rotation.y = rand() * Math.PI * 2;
    tuft.scale.setScalar(0.9 + rand() * 1.0);
    group.add(tuft);
  }
  return new ScrollingInstances(group, span, end);
}

// A tiling grass texture for the ground: base green, soft patches and thousands of blade strokes.
export function createGroundTexture(renderer, { size = 512 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#7f9a56';
  ctx.fillRect(0, 0, size, size);
  const wrapDraw = (x, y, draw) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) draw(x + ox, y + oy);
  };
  for (let i = 0; i < 60; i++) {
    const x = rand() * size,
      y = rand() * size,
      r = 30 + rand() * 70,
      light = rand() < 0.5;
    wrapDraw(x, y, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, light ? 'rgba(170,190,100,.22)' : 'rgba(60,85,45,.22)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size,
      y = rand() * size,
      len = 3 + rand() * 7,
      a = -Math.PI / 2 + (rand() - 0.5) * 0.9;
    const l = 30 + rand() * 30;
    ctx.strokeStyle = `hsla(${78 + rand() * 22},${35 + rand() * 20}%,${l}%,.55)`;
    ctx.lineWidth = 0.8 + rand() * 1.2;
    wrapDraw(x, y, (px, py) => {
      if (px < -10 || py < -10 || px > size + 10 || py > size + 10) return;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Bake static FBX parts into one colored mesh. Animated characters stay separate.
const sceneryMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
// Surface detail without textures or UVs: two octaves of 3D value noise in the model's own
// space (so it does not swim as scenery scrolls) break up leaves and bark into dappled patches.
sceneryMaterial.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDetailPos = position;');
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vDetailPos;
      float detailHash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float detailNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
        return mix(mix(mix(detailHash(i),detailHash(i+vec3(1,0,0)),f.x),mix(detailHash(i+vec3(0,1,0)),detailHash(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(detailHash(i+vec3(0,0,1)),detailHash(i+vec3(1,0,1)),f.x),mix(detailHash(i+vec3(0,1,1)),detailHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float detail = detailNoise(vDetailPos * .022) * .6 + detailNoise(vDetailPos * .085) * .4;
      diffuseColor.rgb *= .74 + .5 * detail;`,
    );
};
// Deterministic 0..1 hash of a triangle's centre, for per-face shade variation.
const faceHash = (x, y, z) => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
export function flattenScenery(source) {
  source.updateMatrixWorld(true);
  const pieces = [];
  source.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (mesh.isSkinnedMesh || Array.isArray(mesh.material))
      throw new Error('Expected static single-material scenery parts');
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    for (const key of Object.keys(geometry.attributes))
      if (!['position', 'normal'].includes(key)) geometry.deleteAttribute(key);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    const color = mesh.material.color,
      pos = geometry.attributes.position.array;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox,
      height = Math.max(1e-6, max.y - min.y);
    // Faceted low-poly shading: each triangle gets a slightly different shade, and each part is
    // darker at its base and sunlit at the top (leaf clusters read as layered, trunks as rounded).
    for (let i = 0; i < colors.length; i += 9) {
      const cx = (pos[i] + pos[i + 3] + pos[i + 6]) / 3,
        cy = (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3,
        cz = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3;
      const shade = (0.72 + 0.4 * ((cy - min.y) / height)) * (0.86 + 0.28 * faceHash(cx, cy, cz));
      const warm = (faceHash(cz, cx, cy) - 0.5) * 0.06;
      for (let v = i; v < i + 9 && v < colors.length; v += 3) {
        colors[v] = color.r * shade + warm;
        colors[v + 1] = color.g * shade;
        colors[v + 2] = color.b * shade - warm;
      }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(geometry);
  });
  const merged = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return new THREE.Mesh(merged, sceneryMaterial);
}

// Bake a multi-part object into one mesh per material: same look, far fewer draw calls.
// Only meshes are kept (no sprites/lights); source geometries are left for the caller.
export function mergeByMaterial(source) {
  source.updateMatrixWorld(true);
  const inverse = source.matrixWorld.clone().invert();
  const buckets = new Map();
  source.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material))
      throw new Error('mergeByMaterial expects single-material meshes');
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geometry.applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
    for (const key of Object.keys(geometry.attributes))
      if (!['position', 'normal'].includes(key)) geometry.deleteAttribute(key);
    if (!buckets.has(mesh.material))
      buckets.set(mesh.material, { pieces: [], cast: false, receive: false });
    const bucket = buckets.get(mesh.material);
    bucket.pieces.push(geometry);
    bucket.cast ||= mesh.castShadow;
    bucket.receive ||= mesh.receiveShadow;
  });
  const group = new THREE.Group();
  for (const [material, { pieces, cast, receive }] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(pieces), material);
    for (const piece of pieces) piece.dispose();
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    group.add(mesh);
  }
  return group;
}

export function wrapZ(z, distance, end, span) {
  return end - ((((end - z - distance) % span) + span) % span);
}

// All repeated pieces sharing geometry/material use one GPU draw submission.
// Only translation values change; trees wrap as whole objects, including branches.
export class ScrollingInstances {
  constructor(group, span, end) {
    this.span = span;
    this.end = end;
    this.distance = 0;
    this.batches = [];
    this.sourceMeshes = 0;
    group.updateMatrixWorld(true);
    const inverse = group.matrixWorld.clone().invert();
    const buckets = new Map();
    for (const root of [...group.children]) {
      root.traverse((mesh) => {
        if (!mesh.isMesh) return;
        this.sourceMeshes++;
        const key = mesh.geometry.uuid + ':' + mesh.material.uuid;
        if (!buckets.has(key))
          buckets.set(key, { geometry: mesh.geometry, material: mesh.material, records: [] });
        const matrix = inverse.clone().multiply(mesh.matrixWorld);
        buckets
          .get(key)
          .records.push({ matrix, rootZ: root.position.z, meshZ: matrix.elements[14] });
      });
    }
    group.clear();
    for (const { geometry, material, records } of buckets.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, records.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      // Instances move through the entire strip; stale aggregate bounds cannot cull it.
      mesh.frustumCulled = false;
      records.forEach((r, i) => mesh.setMatrixAt(i, r.matrix));
      group.add(mesh);
      this.batches.push({ mesh, records });
    }
  }
  advance(distance) {
    this.distance = (this.distance + distance) % this.span;
    for (const { mesh, records } of this.batches) {
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        mesh.instanceMatrix.array[i * 16 + 14] =
          r.meshZ + wrapZ(r.rootZ, this.distance, this.end, this.span) - r.rootZ;
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

export class ViewPool {
  constructor(create) {
    this.create = create;
    this.templates = new Map();
    this.free = new Map();
    this.created = 0;
  }
  warm(kind, count) {
    const views = [];
    for (let i = 0; i < count; i++) views.push(this.acquire(kind));
    for (const view of views) this.release(view);
  }
  acquire(kind) {
    let view = this.free.get(kind)?.pop();
    if (!view) {
      if (!this.templates.has(kind)) this.templates.set(kind, this.create(kind));
      view = this.templates.get(kind).clone(true);
      view.userData.kind = kind;
      this.created++;
    }
    view.visible = true;
    view.rotation.set(0, 0, 0);
    return view;
  }
  release(view) {
    view.removeFromParent();
    view.visible = false;
    const kind = view.userData.kind;
    if (!this.free.has(kind)) this.free.set(kind, []);
    this.free.get(kind).push(view);
  }
}

// Sustained slow frames reduce resolution; recovery is deliberately slower.
// The target is the display's refresh rate (learned from the fastest window seen, since
// requestAnimationFrame can never run faster than the screen), so 120/144 Hz screens aim for 120/144.
export class AdaptiveResolution {
  constructor(maximum = 1.25) {
    this.maximum = maximum;
    this.ratio = maximum;
    this.elapsed = 0;
    this.frames = 0;
    this.fastWindows = 0;
    this.fps = 60;
    this.slowAtFloor = 0;
    this.target = 60;
  }
  sample(dt) {
    if (dt <= 0 || dt > 0.25) return false;
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < 2) return false;
    this.fps = this.frames / this.elapsed;
    this.elapsed = 0;
    this.frames = 0;
    const previous = this.ratio;
    this.target = Math.max(this.target, Math.min(240, Math.round(this.fps)));
    const slow = this.fps < this.target * 0.85,
      fast = this.fps > this.target * 0.95;
    // Counts slow windows while already at the lowest resolution.
    this.slowAtFloor = slow && previous <= 0.65 + 1e-6 ? this.slowAtFloor + 1 : 0;
    if (slow) {
      this.ratio = Math.max(0.65, this.ratio - 0.15);
      this.fastWindows = 0;
    } else if (fast) {
      if (++this.fastWindows >= 5) {
        this.ratio = Math.min(this.maximum, this.ratio + 0.1);
        this.fastWindows = 0;
      }
    } else this.fastWindows = 0;
    return Math.abs(previous - this.ratio) > 0.001;
  }
}

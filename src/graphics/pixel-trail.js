import * as THREE from 'three';

// Pixel-art sparkle trail for the jetpack and hoverboard: unlit square voxels snapped to a
// grid, stepped sizes and a low, sprite-like update rate. All particles are one instanced draw.
const STEP = 1 / 15; // animation "frame" length, like a sprite sheet
const SIZES = [0.16, 0.12, 0.08]; // big → medium → small, never in between
const PALETTES = {
  jetpack: ['#ffd347', '#fff0ca', '#e07b3c'], // coin gold, cream, scarf orange: exhaust sparks
  board: ['#ffd347', '#fff0ca', '#73d7b2'], // coin gold, cream, headband mint: board sparkles
};
const snap = (value, cell) => Math.round(value / cell) * cell;

export class PixelTrail {
  constructor(scene, { capacity = 72, cell = 0.08, random = Math.random } = {}) {
    this.cell = cell;
    this.random = random;
    this.particles = [];
    this.capacity = capacity;
    this.clock = 0;
    this.frame = 0;
    this.colors = Object.fromEntries(
      Object.entries(PALETTES).map(([k, list]) => [k, list.map((c) => new THREE.Color(c))]),
    );
    // Unlit and not tone-mapped, so each voxel is one flat, exact palette colour.
    const material = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color()); // allocate per-instance colours
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.matrix = new THREE.Matrix4();
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
  }
  clear() {
    this.particles.length = 0;
    this.mesh.count = 0;
  }
  // dt: seconds; mode: 'jetpack' | 'board' | null (null = stop emitting, let the rest fade); origin: runner position.
  update(dt, mode, origin) {
    this.clock += dt;
    let stepped = false;
    while (this.clock >= STEP) {
      this.clock -= STEP;
      this.step(mode, origin);
      stepped = true;
    }
    if (stepped) this.write();
  }
  step(mode, origin) {
    this.frame++;
    for (const p of this.particles) {
      p.z += p.vz;
      p.y += p.vy;
      p.x += p.vx;
      p.life--;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (!mode || !origin) return;
    const palette = this.colors[mode],
      jet = mode === 'jetpack';
    for (let i = 0; i < 3 && this.particles.length < this.capacity; i++) {
      const life = 6 + Math.floor(this.random() * 5);
      this.particles.push({
        x: origin.x + (this.random() - 0.5) * (jet ? 0.3 : 0.7),
        y: origin.y + (jet ? 0.75 + this.random() * 0.35 : 0.12 + this.random() * 0.1),
        z: origin.z + 0.25 + this.random() * 0.2,
        vx: (this.random() - 0.5) * 0.03,
        vy: jet ? -0.05 - this.random() * 0.04 : 0.015,
        vz: 0.22 + this.random() * 0.1,
        life,
        max: life,
        color: palette[Math.floor(this.random() * palette.length)],
        twinkle: this.random() < 0.35,
      });
    }
  }
  write() {
    let n = 0;
    for (const p of this.particles) {
      if (p.twinkle && (this.frame + p.max) % 2 === 0) continue; // blink on alternate frames
      const age = 1 - p.life / p.max,
        size = SIZES[Math.min(SIZES.length - 1, Math.floor(age * SIZES.length))];
      this.position.set(snap(p.x, this.cell), snap(p.y, this.cell), snap(p.z, this.cell));
      this.scale.setScalar(size);
      this.mesh.setMatrixAt(n, this.matrix.compose(this.position, this.rotation, this.scale));
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

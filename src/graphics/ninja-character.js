import * as THREE from 'three';

// An original low-poly "forest express" ninja, built from simple shapes so it matches the
// blocky trains, barriers and coins. Animated procedurally: no model or texture download.
// Faces +Z like the previous Mixamo model, so main.js keeps its rotation.y = PI.
const PALETTE = {
  outfit: '#2f6b4f',
  dark: '#1f3f3b',
  hood: '#244b47',
  wrap: '#f5dfad',
  belt: '#ffd347',
  headband: '#73d7b2',
  scarf: '#e07b3c',
  skin: '#e2a985',
  eye: '#1a1a1a',
  steel: '#c9d3cf',
  hair: '#2b1d17',
};
const TAU = Math.PI * 2;
// Two runners on the same rig and animations. The kunoichi ('girl') is slimmer, wears a dusty
// berry-pink top with a cream scarf, and has a long ponytail.
export const CHARACTERS = {
  guy: {
    label: 'Guy',
    colors: {},
    shoulder: 0.29,
    chest: 0.44,
    pelvis: 0.4,
    hipX: 0.12,
    thigh: 0.17,
    shin: 0.145,
    arm: 0.13,
  },
  girl: {
    label: 'Girl',
    colors: { outfit: '#c96b8a', scarf: '#f5dfad' },
    shoulder: 0.25,
    chest: 0.37,
    pelvis: 0.36,
    hipX: 0.105,
    thigh: 0.15,
    shin: 0.13,
    arm: 0.115,
    ponytail: true,
  },
};

function buildMaterials(colors = {}) {
  const mats = {};
  for (const [key, color] of Object.entries({ ...PALETTE, ...colors }))
    mats[key] = new THREE.MeshStandardMaterial({ color, roughness: 0.78, flatShading: true });
  mats.belt.metalness = 0.45;
  mats.belt.roughness = 0.4;
  mats.steel.metalness = 0.6;
  mats.steel.roughness = 0.3;
  return mats;
}

export function createNinja({ variant = 'guy' } = {}) {
  const look = CHARACTERS[variant] || CHARACTERS.guy;
  const m = buildMaterials(look.colors);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const part = (parent, mat, w, h, d, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(box, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const joint = (parent, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  const root = new THREE.Group();
  const hips = joint(root, 0, 0.86, 0);
  part(hips, m.dark, look.pelvis, 0.16, 0.26, 0, 0.02, 0); // pelvis
  const torso = joint(hips, 0, 0.06, 0);
  part(torso, m.outfit, look.chest, 0.46, 0.27, 0, 0.26, 0); // chest
  part(torso, m.dark, 0.3, 0.3, 0.02, 0, 0.3, 0.14); // chest panel
  part(torso, m.belt, look.chest + 0.03, 0.08, 0.3, 0, 0.05, 0); // belt
  part(torso, m.belt, 0.09, 0.09, 0.04, 0, 0.05, 0.16); // buckle
  part(torso, m.scarf, 0.34, 0.09, 0.32, 0, 0.5, 0); // scarf collar
  // Katana across the back (the camera sees the runner from behind).
  const sword = joint(torso, 0, 0.3, -0.16);
  sword.rotation.z = 0.65;
  part(sword, m.hood, 0.06, 0.62, 0.05, 0, -0.05, 0); // sheath
  part(sword, m.belt, 0.13, 0.03, 0.07, 0, 0.27, 0); // guard
  part(sword, m.dark, 0.045, 0.2, 0.045, 0, 0.39, 0); // grip
  part(sword, m.steel, 0.05, 0.03, 0.05, 0, 0.5, 0); // pommel

  const neck = joint(torso, 0, 0.52, 0);
  const head = joint(neck, 0, 0.02, 0);
  part(head, m.hood, 0.4, 0.4, 0.38, 0, 0.2, 0); // hood
  part(head, m.skin, 0.3, 0.11, 0.02, 0, 0.23, 0.19); // eye slit
  part(head, m.eye, 0.06, 0.035, 0.01, -0.075, 0.23, 0.203);
  part(head, m.eye, 0.06, 0.035, 0.01, 0.075, 0.23, 0.203);
  part(head, m.headband, 0.42, 0.07, 0.4, 0, 0.33, 0); // headband
  part(head, m.headband, 0.08, 0.08, 0.05, 0, 0.33, -0.21); // knot

  // Trailing cloth: chains of short segments that wave behind the runner.
  const chain = (parent, mat, x, y, z, count, width, length) => {
    const segments = [];
    let at = parent;
    for (let i = 0; i < count; i++) {
      const seg = joint(at, i === 0 ? x : 0, i === 0 ? y : 0, i === 0 ? z : -length);
      part(seg, mat, width, 0.02, length, 0, 0, -length / 2);
      segments.push(seg);
      at = seg;
    }
    return segments;
  };
  const tails = [
    chain(head, m.headband, -0.05, 0.33, -0.22, 4, 0.06, 0.14),
    chain(head, m.headband, 0.05, 0.31, -0.22, 4, 0.06, 0.12),
  ];
  // Ponytail: a thick hair chain gathered at the back of the hood, with a gold tie.
  let ponytail = null;
  if (look.ponytail) {
    part(head, m.belt, 0.1, 0.08, 0.06, 0, 0.29, -0.22);
    ponytail = [];
    let at = joint(head, 0, 0.28, -0.24);
    for (let i = 0; i < 5; i++) {
      const seg = i === 0 ? at : joint(at, 0, 0, -0.11);
      part(seg, m.hair, 0.11 - i * 0.012, 0.09 - i * 0.008, 0.12, 0, 0, -0.06);
      ponytail.push(seg);
      at = seg;
    }
  }
  const scarf = chain(torso, m.scarf, 0.06, 0.49, -0.15, 5, 0.12, 0.15);

  const arm = (side) => {
    const shoulder = joint(torso, side * look.shoulder, 0.44, 0);
    part(shoulder, m.outfit, look.arm, 0.3, look.arm, 0, -0.15, 0);
    const elbow = joint(shoulder, 0, -0.3, 0);
    part(elbow, m.wrap, 0.115, 0.26, 0.115, 0, -0.13, 0);
    part(elbow, m.dark, 0.13, 0.1, 0.13, 0, -0.3, 0); // glove
    return { shoulder, elbow };
  };
  const leg = (side) => {
    const hip = joint(hips, side * look.hipX, 0, 0);
    part(hip, m.dark, look.thigh, 0.42, look.thigh + 0.02, 0, -0.21, 0);
    const knee = joint(hip, 0, -0.42, 0);
    part(knee, m.wrap, look.shin, 0.36, look.shin + 0.015, 0, -0.18, 0);
    part(knee, m.dark, 0.17, 0.08, 0.27, 0, -0.4, 0.05); // tabi boot
    return { hip, knee };
  };
  const rig = {
    hips,
    torso,
    head,
    tails,
    scarf,
    ponytail,
    arms: [arm(-1), arm(1)],
    legs: [leg(-1), leg(1)],
  };
  return {
    root,
    animation: new NinjaAnimation(rig),
    variant: CHARACTERS[variant] ? variant : 'guy',
  };
}

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const KEYS = [
  'hipsY',
  'hipsX',
  'torsoX',
  'headX',
  'lThigh',
  'lKnee',
  'rThigh',
  'rKnee',
  'lArm',
  'lElbow',
  'rArm',
  'rElbow',
  'armOut',
];

// Same interface main.js used with RunnerAnimation: play(), jump(game), update(dt, game),
// mixer.update(dt) (used to keep the crash stumble moving) and an actions map.
export class NinjaAnimation {
  constructor(rig) {
    this.rig = rig;
    this.active = 'Run';
    this.phase = 0;
    this.time = 0;
    this.actionTime = 0;
    this.jumpDuration = 0.6;
    this.flip = 0;
    this.speed = 14;
    this.pose = Object.fromEntries(KEYS.map((k) => [k, 0]));
    this.pose.hipsY = 0.86;
    this.actions = { Run: 'Run', Jump: 'Jump', Slide: 'Slide', Hit: 'Hit' };
    this.mixer = { update: (dt) => this.tick(dt) };
    this.tick(0);
  }
  play(name, { restart = false, duration } = {}) {
    if (!this.actions[name]) name = 'Run';
    if (name === this.active && !restart) return;
    this.active = name;
    this.actionTime = 0;
    if (duration) this.jumpDuration = duration;
  }
  jump(game) {
    this.play('Jump', {
      restart: true,
      duration: Math.max(0.2, (2 * Math.max(0, game.vy)) / 27 + 0.08),
    });
  }
  update(dt, game) {
    if (game.state === 'paused' || game.state === 'over') return;
    this.speed = game.speed;
    if (game.state === 'ready' || game.jetpack > 0) this.play('Run');
    else if (game.slide > 0) this.play('Slide');
    else if (game.grounded) this.play('Run');
    else if (this.active !== 'Jump') this.jump(game);
    this.tick(dt);
  }
  target() {
    const t = {},
      p = this.phase,
      s = Math.sin(p),
      c = Math.cos(p);
    if (this.active === 'Slide') {
      Object.assign(t, {
        hipsY: 0.27,
        hipsX: 0,
        torsoX: -1.3,
        headX: 0.8,
        lThigh: -1.45,
        lKnee: 0.15,
        rThigh: -0.9,
        rKnee: 1.5,
        lArm: 0.9,
        lElbow: -0.3,
        rArm: 1.1,
        rElbow: -0.2,
        armOut: 0.35,
      });
    } else if (this.active === 'Jump') {
      const k = smooth(Math.min(1, this.actionTime / 0.18));
      Object.assign(t, {
        hipsY: 0.86,
        hipsX: 0,
        torsoX: lerp(0.2, 0.5, k),
        headX: -0.2,
        lThigh: lerp(-0.6, -1.7, k),
        lKnee: lerp(0.6, 2.2, k),
        rThigh: lerp(0.3, -1.5, k),
        rKnee: lerp(0.4, 2.1, k),
        lArm: -1.1 * k,
        lElbow: -1.2,
        rArm: -1.1 * k,
        rElbow: -1.2,
        armOut: 0.25,
      });
    } else if (this.active === 'Hit') {
      const k = smooth(Math.min(1, this.actionTime / 0.45));
      Object.assign(t, {
        hipsY: lerp(0.86, 0.34, k),
        hipsX: lerp(0, -1.25, k),
        torsoX: lerp(-0.3, 0.2, k),
        headX: 0.3,
        lThigh: -1.1,
        lKnee: 0.5,
        rThigh: -0.4,
        rKnee: 1.1,
        lArm: lerp(-2.6, -2.9, k) + Math.sin(this.time * 18) * 0.25 * (1 - k),
        lElbow: -0.4,
        rArm: -2.4,
        rElbow: -0.5,
        armOut: 0.7,
      });
    } else {
      // Run: legs and arms swing in opposition; knees fold on the back-swing; body bobs twice per stride.
      Object.assign(t, {
        hipsY: 0.86 + Math.abs(c) * 0.05 - 0.03,
        hipsX: 0,
        torsoX: 0.32,
        headX: -0.22,
        lThigh: -s * 0.95,
        lKnee: Math.max(0, c) * 1.5 + 0.25,
        rThigh: s * 0.95,
        rKnee: Math.max(0, -c) * 1.5 + 0.25,
        lArm: s * 1.0,
        lElbow: -1.35,
        rArm: -s * 1.0,
        rElbow: -1.35,
        armOut: 0.12,
      });
    }
    return t;
  }
  tick(dt) {
    this.time += dt;
    this.actionTime += dt;
    // Cadence rises with track speed (about 2.6 strides/s at the start, 3.5 at top speed).
    this.phase = (this.phase + dt * TAU * (1.7 + this.speed * 0.06)) % TAU;
    const target = this.target(),
      k = 1 - Math.exp(-dt * (this.active === 'Run' ? 22 : 16));
    for (const key of KEYS)
      this.pose[key] += ((target[key] ?? 0) - this.pose[key]) * (dt > 0 ? k : 1);
    // Front flip on longer jumps; short hops and falls just tuck.
    if (this.active === 'Jump' && this.jumpDuration > 0.45)
      this.flip =
        TAU *
        smooth(Math.min(1, Math.max(0, (this.actionTime - 0.06) / (this.jumpDuration - 0.12))));
    else this.flip = 0;
    this.apply();
  }
  apply() {
    const { rig, pose } = this;
    rig.hips.position.y = pose.hipsY;
    rig.hips.rotation.x = pose.hipsX + this.flip;
    rig.torso.rotation.x = pose.torsoX;
    rig.head.rotation.x = pose.headX;
    const [la, ra] = rig.arms,
      [ll, rl] = rig.legs;
    ll.hip.rotation.x = pose.lThigh;
    ll.knee.rotation.x = pose.lKnee;
    rl.hip.rotation.x = pose.rThigh;
    rl.knee.rotation.x = pose.rKnee;
    la.shoulder.rotation.x = pose.lArm;
    la.elbow.rotation.x = pose.lElbow;
    la.shoulder.rotation.z = -pose.armOut;
    ra.shoulder.rotation.x = pose.rArm;
    ra.elbow.rotation.x = pose.rElbow;
    ra.shoulder.rotation.z = pose.armOut;
    // Cloth streams back and ripples; it lifts more the faster the runner goes.
    // The first segment angles slightly up and back; later segments sag, so cloth trails instead of standing up.
    const lift = this.active === 'Slide' ? -0.1 : 0.05 + Math.min(1, this.speed / 30) * 0.12;
    const wave = (segments, offset, amount) =>
      segments.forEach((seg, i) => {
        seg.rotation.x =
          (i === 0 ? lift : -0.16) + Math.sin(this.time * 11 - i * 1.1 + offset) * amount;
        seg.rotation.y = Math.sin(this.time * 7 - i * 0.9 + offset) * amount * 0.6;
      });
    wave(rig.tails[0], 0, 0.16);
    wave(rig.tails[1], 1.7, 0.18);
    wave(rig.scarf, 0.8, 0.13);
    // The ponytail hangs down-and-back and swings with each stride.
    rig.ponytail?.forEach((seg, i) => {
      seg.rotation.x = (i === 0 ? -0.55 + lift : -0.22) + Math.sin(this.phase * 2 + i * 0.7) * 0.08;
      seg.rotation.y = Math.sin(this.phase + i * 0.6) * 0.18;
    });
  }
}

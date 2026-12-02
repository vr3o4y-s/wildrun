export const LANES = [-2.8, 0, 2.8];
export const STEP = 1 / 120;
// Hoisted so the 120 Hz physics step allocates nothing (no garbage-collection hitches).
const TIMERS = ['slide', 'board', 'invincible', 'magnet', 'jetpack', 'multiplier', 'sneakers'];
const HAZARDS = new Set(['train', 'arch', 'hurdle', 'rock']);
const SOLIDS = new Set(['train', 'arch', 'hurdle', 'rock', 'ramp']);
// Height of each obstacle's top (jump over) and bottom (slide under), in metres.
const TOPS = { train: 2.85, hurdle: 1.05, rock: 1.0, arch: 3.4 };
export function seededRandom(seed = 12345) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
// 0 until 1,000 m, then rises to 1 at 6,000 m. Drives density, spacing and patterns.
export function pressureAt(distance) {
  return Math.min(1, Math.max(0, (distance - 1000) / 5000));
}
export function makeRow(random, distance, pressure = 0) {
  const safeLane = Math.floor(random() * 3);
  const objects = [];
  const openChance = 0.2 - 0.14 * pressure;
  for (let lane = 0; lane < 3; lane++) {
    if (lane === safeLane || random() < openChance) continue;
    const roll = random();
    const kind = roll < 0.32 ? 'train' : roll < 0.55 ? 'hurdle' : roll < 0.78 ? 'arch' : 'rock';
    objects.push({
      kind,
      lane,
      z: -distance,
      length: kind === 'train' ? 13 : kind === 'rock' ? 1.3 : 1.2,
    });
    if (kind === 'train') objects.push({ kind: 'ramp', lane, z: -distance + 9, length: 5 });
  }
  // Later in a run, the open lane itself can ask for a jump or a slide.
  let pattern = null;
  if (pressure > 0 && random() < 0.35 * pressure) {
    const pick = random();
    pattern = pick < 0.4 ? 'hurdle' : pick < 0.8 ? 'arch' : 'rock';
    objects.push({
      kind: pattern,
      lane: safeLane,
      z: -distance,
      length: pattern === 'rock' ? 1.3 : 1.2,
    });
  }
  for (let i = 0; i < 7; i++)
    objects.push({
      kind: 'coin',
      lane: safeLane,
      z: -distance + 8 - i * 2.4,
      y: 1.05,
      length: 0.5,
    });
  return { safeLane, objects, pattern };
}

export class RunnerGame {
  constructor({ random = Math.random, onEvent = () => {}, upgrades = {} } = {}) {
    this.random = random;
    this.upgrades = upgrades;
    this.onEvent = onEvent;
    this.state = 'ready';
    this.reset();
  }
  reset() {
    this.lane = 1;
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.slide = 0;
    this.distance = 0;
    this.coins = 0;
    this.score = 0;
    this.speed = 14;
    this.board = 0;
    this.boards = 3 + (this.upgrades.boards || 0);
    this.invincible = 0;
    this.crashCause = null;
    this.magnet = 0;
    this.jetpack = 0;
    this.multiplier = 0;
    this.sneakers = 0;
    this.objects = [];
    this.nextId = 0;
    this.nextRow = 48;
    this.nextPower = 115;
    this.aliveTime = 0;
    this.grounded = true;
  }
  start() {
    this.reset();
    this.state = 'running';
    this.onEvent('start');
  }
  pause() {
    if (this.state === 'running') {
      this.state = 'paused';
      this.onEvent('pause');
    }
  }
  resume() {
    if (this.state === 'paused') {
      this.state = 'running';
      this.onEvent('resume');
    }
  }
  input(action) {
    if (this.state !== 'running') return;
    if (action === 'left') this.lane = Math.max(0, this.lane - 1);
    if (action === 'right') this.lane = Math.min(2, this.lane + 1);
    if (action === 'jump' && this.grounded && !this.jetpack) {
      this.vy = this.sneakers > 0 ? 16 : 11.5;
      this.grounded = false;
      this.slide = 0;
      this.onEvent('jump');
    }
    if (action === 'hold-slide' && !this.jetpack) this.slide = Math.max(this.slide, 0.45);
    if (action === 'slide' && !this.jetpack) {
      this.slide = 0.85;
      if (!this.grounded) this.vy = -22;
      this.onEvent('slide');
    }
    if (action === 'board' && this.boards > 0 && !this.board && !this.jetpack) {
      this.boards--;
      this.board = 25;
      this.onEvent('board');
    }
  }
  durationOf(kind) {
    return kind === 'board'
      ? 25
      : (kind === 'jetpack' ? 9 : 14) + 2 * (this.upgrades.duration || 0);
  }
  add(object) {
    const o = { ...object, id: this.nextId++, x: LANES[object.lane], taken: false };
    this.objects.push(o);
    return o;
  }
  hit(cause = null) {
    if (this.invincible > 0) return;
    if (this.board > 0) {
      this.board = 0;
      this.invincible = 2.5;
      this.onEvent('shield');
      for (const o of this.objects) if (Math.abs(o.z) < 16 && HAZARDS.has(o.kind)) o.taken = true;
    } else {
      this.crashCause = cause;
      this.state = 'over';
      this.onEvent('crash');
    }
  }
  update(dt) {
    if (this.state !== 'running') return;
    const previousY = this.y;
    this.aliveTime += dt;
    this.speed = Math.min(30, 14 + this.distance / 240);
    const travel = this.speed * dt;
    this.distance += travel;
    this.score += travel * (this.multiplier > 0 ? 2 : 1);
    for (const key of TIMERS) this[key] = Math.max(0, this[key] - dt);
    this.x +=
      Math.sign(LANES[this.lane] - this.x) * Math.min(Math.abs(LANES[this.lane] - this.x), 32 * dt);
    while (this.nextRow < this.distance + 210) {
      const pressure = pressureAt(this.nextRow);
      const row = makeRow(this.random, this.nextRow - this.distance, pressure);
      for (const obj of row.objects) this.add(obj);
      // Gaps tighten from 36-48 m to 30-36 m; at top speed that is still at least one second.
      this.nextRow += 36 - 6 * pressure + this.random() * (12 - 6 * pressure);
    }
    if (this.nextPower < this.distance + 180) {
      const kinds = ['magnet', 'jetpack', 'multiplier', 'sneakers'];
      this.add({
        kind: kinds[Math.floor(this.random() * kinds.length)],
        lane: Math.floor(this.random() * 3),
        z: -(this.nextPower - this.distance),
        y: 1.1,
        length: 1,
      });
      this.nextPower += 170;
    }
    let floor = 0;
    for (const o of this.objects) {
      o.previousZ = o.z;
      o.z += travel;
      if (o.taken || Math.abs(o.x - this.x) > 1.12) continue;
      if (o.kind === 'ramp' && Math.abs(o.z) < 2.5) floor = Math.max(floor, ((2.5 + o.z) / 5) * 3);
      if (o.kind === 'train' && Math.abs(o.z) < 6.8 && previousY >= 2.85) floor = 3;
    }
    if (this.jetpack > 0) {
      this.y += (7 - this.y) * Math.min(1, dt * 7);
      this.vy = 0;
      this.grounded = false;
    } else {
      this.vy -= 27 * dt;
      this.y += this.vy * dt;
      if (this.y <= floor) {
        this.y = floor;
        this.vy = 0;
        this.grounded = true;
      } else this.grounded = false;
    }
    for (const o of this.objects) {
      if (o.taken) continue;
      const dx = Math.abs(this.x - o.x);
      const pickup = !SOLIDS.has(o.kind);
      if (pickup) {
        const pull = o.kind === 'coin' && (this.magnet > 0 || this.jetpack > 0);
        if (pull && Math.abs(o.z) < 13) {
          o.x += (this.x - o.x) * Math.min(1, dt * 12);
          o.y += (this.y + 1 - o.y) * Math.min(1, dt * 12);
        }
        if (
          Math.abs(o.x - this.x) < 1 &&
          Math.abs(o.z) < (pull ? 3 : 1) &&
          Math.abs(o.y - this.y - 0.9) < 1.4
        ) {
          o.taken = true;
          if (o.kind === 'coin') {
            this.coins++;
            this.score += 5;
          } else {
            this[o.kind] = this.durationOf(o.kind);
          }
          this.onEvent(o.kind);
        }
      } else if (
        o.kind !== 'ramp' &&
        dx < 1.12 &&
        o.z + o.length / 2 > (o.kind === 'train' ? 0 : -0.35) &&
        o.previousZ - o.length / 2 < 0.35
      ) {
        const top = TOPS[o.kind];
        const bottom = o.kind === 'arch' ? 1 : 0;
        const playerTop = this.y + (this.slide > 0 ? 0.7 : 1.7);
        if (this.y < top && playerTop > bottom && this.jetpack <= 0)
          this.hit(o.kind === 'train' && this.y > 0 ? 'train-side' : o.kind);
      }
      if (this.state === 'over') break;
    }
    // Compact in place instead of filter(): same result, no new array every step.
    let kept = 0;
    for (const o of this.objects) if (o.z < 24 && !o.taken) this.objects[kept++] = o;
    this.objects.length = kept;
  }
}

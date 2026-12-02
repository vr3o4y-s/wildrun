import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Sfx } from './audio/sfx.js';
import { CalorieTracker, normalizeProfile, canEstimate, countsCalories } from './game/calories.js';
import { CAUSES } from './game/crash-causes.js';
import { Encouragement } from './game/encouragement.js';
import { RunnerGame, STEP } from './game/game.js';
import { wind } from './graphics/grass.js';
import { mats } from './graphics/materials.js';
import { createNinja } from './graphics/ninja-character.js';
import { box, makeObject } from './graphics/objects.js';
import { PixelTrail } from './graphics/pixel-trail.js';
import { mergeByMaterial, ViewPool, AdaptiveResolution } from './graphics/rendering.js';
import { createScenery, SCENERY_MODELS } from './graphics/scenery.js';
import { createWorld } from './graphics/world.js';
import { ZONES } from './graphics/zones.js';
import { MotionCamera } from './motion/motion-camera.js';
import { Leaderboard } from './ui/leaderboard.js';
// Order matters: later stylesheets override earlier ones.
import './styles/polish.css';
import './styles/style.css';
import './styles/motion.css';
import './styles/leaderboard.css';
import './styles/readability.css';
import './styles/theme.css';

const $ = (id) => document.getElementById(id);
const leaderboard = new Leaderboard();
const format = (n) => Math.floor(n).toLocaleString();
let best = 0;
try {
  best = Number(localStorage.getItem('wildline-best')) || 0;
} catch {}
// Coins collected in runs are banked between runs and spent on permanent upgrades.
let bank = 0;
const upgrades = { boards: 0, duration: 0 };
try {
  bank = Number(localStorage.getItem('wildline-bank')) || 0;
  Object.assign(upgrades, JSON.parse(localStorage.getItem('wildline-upgrades') || '{}'));
} catch {}
const SHOP = {
  boards: {
    max: 2,
    cost: (l) => [300, 800][l],
    label: (l) => `+1 HOVERBOARD (${3 + l} → ${4 + l})`,
  },
  duration: {
    max: 5,
    cost: (l) => 150 * (l + 1),
    label: (l) => `POWER-UPS +2s (${14 + 2 * l}s → ${16 + 2 * l}s)`,
  },
};
function saveProgress() {
  try {
    localStorage.setItem('wildline-bank', String(bank));
    localStorage.setItem('wildline-upgrades', JSON.stringify(upgrades));
  } catch {}
}
function renderShop() {
  $('bank').textContent = format(bank);
  for (const [key, item] of Object.entries(SHOP)) {
    const button = $(key === 'boards' ? 'buy-boards' : 'buy-duration'),
      level = upgrades[key] || 0;
    if (level >= item.max) {
      button.innerHTML = `${key === 'boards' ? 'HOVERBOARDS' : 'POWER-UPS'} MAXED<small>ALL UPGRADES OWNED</small>`;
      button.disabled = true;
      continue;
    }
    const cost = item.cost(level);
    button.innerHTML = `${item.label(level)}<small>✦ ${format(cost)}${bank < cost ? ` · NEED ${format(cost - bank)} MORE` : ''}</small>`;
    button.disabled = bank < cost;
  }
}
function buy(key) {
  const item = SHOP[key],
    level = upgrades[key] || 0;
  if (level >= item.max) return;
  const cost = item.cost(level);
  if (bank < cost) return;
  bank -= cost;
  upgrades[key] = level + 1;
  saveProgress();
  renderShop();
  sfx.play('buy');
  toast(
    key === 'boards'
      ? `NOW STARTING WITH ${3 + upgrades.boards} HOVERBOARDS`
      : `POWER-UPS NOW LAST ${14 + 2 * upgrades.duration}s`,
  );
}
const sfx = new Sfx();
// Runner choice and optional body stats (for calorie estimates). Stored on this device only.
let profile = normalizeProfile();
try {
  profile = normalizeProfile(JSON.parse(localStorage.getItem('wildline-profile') || '{}'));
} catch {}
function saveProfile() {
  try {
    localStorage.setItem('wildline-profile', JSON.stringify(profile));
  } catch {}
}
const calories = new CalorieTracker();
let cameraRun = false; // true only for a run started with the camera switched on
renderShop();
$('buy-boards').onclick = () => buy('boards');
$('buy-duration').onclick = () => buy('duration');
$('best').innerHTML = `${format(best)} <small>PTS</small>`;
let renderer;
let renderDirty = true;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: $('world'),
    antialias: true,
    powerPreference: 'high-performance',
  });
} catch {
  $('load-label').textContent =
    'WebGL is unavailable. Please enable hardware acceleration and reload.';
  throw new Error('WebGL unavailable');
}
// Which GPU is the browser really drawing with? Software renderers cap the game at ~10-20 FPS.
const gpuName = (() => {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  } catch {
    return 'unknown';
  }
})();
const softwareGpu = /swiftshader|basic render|llvmpipe|software|microsoft basic/i.test(gpuName);
console.info(
  `Wildline GPU: ${gpuName}${softwareGpu ? ' (SOFTWARE RENDERING — enable hardware acceleration)' : ''}`,
);
const quality = new AdaptiveResolution(Math.min(devicePixelRatio, 1.25));
renderer.setPixelRatio(quality.ratio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#bbcbb0');
scene.fog = new THREE.Fog('#bbcbb0', 45, 170);
const camera = new THREE.PerspectiveCamera(53, 1, 0.1, 240);
const hemi = new THREE.HemisphereLight('#fff0cc', '#426655', 2.4);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff1cf', 3.4);
sun.position.set(-25, 45, -20);
sun.castShadow = true;
sun.shadow.mapSize.set(512, 512);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 10, bottom: -10, far: 120 });
sun.shadow.bias = -0.0005;
scene.add(sun);
const world = createWorld(scene, renderer);
const player = new THREE.Group();
scene.add(player);
const shadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.65, 20),
  new THREE.MeshBasicMaterial({
    color: '#14362b',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  }),
);
shadow.rotation.x = -Math.PI / 2;
shadow.position.y = 0.02;
scene.add(shadow);
const board = new THREE.Group();
box(board, 0.75, 0.12, 1.9, mats.board, 0, 0.12, 0);
box(board, 0.5, 0.08, 1.1, mats.mint, 0, 0.02, 0);
player.add(board);
board.visible = false;
// Pixel-art sparkle trail for the jetpack and hoverboard.
const trail = new PixelTrail(scene);
const visibleObjects = new Map();
let ninja,
  animation,
  actions = {},
  assetReady = false;
let decorInstances;
// Obstacles are built from many boxes; bake each template to one mesh per material.
const MERGED_KINDS = ['train', 'hurdle', 'arch', 'rock', 'ramp'];
const pool = new ViewPool((kind) => {
  const view = makeObject(kind);
  return MERGED_KINDS.includes(kind) ? mergeByMaterial(view) : view;
});
// Every coin looks the same, so all live coins draw as one instanced batch per material.
const COIN_CAPACITY = 200;
const coinBatches = mergeByMaterial(makeObject('coin')).children.map((part) => {
  const mesh = new THREE.InstancedMesh(part.geometry, part.material, COIN_CAPACITY);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.receiveShadow = part.receiveShadow;
  scene.add(mesh);
  return mesh;
});
const coinMatrix = new THREE.Matrix4(),
  coinQuat = new THREE.Quaternion(),
  coinPos = new THREE.Vector3(),
  coinScale = new THREE.Vector3(1, 1, 1),
  UP = new THREE.Vector3(0, 1, 0);
const music = new Audio('/assets/music.mp3');
music.loop = true;
music.volume = 0.23;
const coinAudio = new Audio('/assets/coin.wav');
coinAudio.volume = 0.35;
let sound = false,
  lastCoinSound = 0,
  toastTimer,
  toastUntil = 0,
  shake = 0,
  crashAt = -1e9,
  crashTimer,
  zone = 0;
function flash() {
  const el = $('hit-flash');
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}
const encouragement = new Encouragement();
function toast(text) {
  toastUntil = performance.now() + 2200;
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2200);
}
function encourage(text) {
  if (text && performance.now() >= toastUntil) toast(text);
}
function clearToast() {
  clearTimeout(toastTimer);
  toastUntil = 0;
  $('toast').classList.remove('show');
}
function animate(name) {
  animation?.play(name);
}
const game = new RunnerGame({
  upgrades,
  onEvent(type) {
    if (type === 'start') {
      trail.clear();
      encouragement.reset();
      encouragement.last = 0;
      for (const view of visibleObjects.values()) {
        pool.release(view);
      }
      visibleObjects.clear();
      animate('Run');
    }
    if (type === 'coin' && sound && performance.now() - lastCoinSound > 70) {
      coinAudio.currentTime = 0;
      coinAudio.play().catch(() => {});
      lastCoinSound = performance.now();
    }
    const labels = {
      magnet: 'COIN MAGNET · 14 SECONDS',
      jetpack: 'TAKE FLIGHT · 9 SECONDS',
      multiplier: 'DOUBLE SCORE · 14 SECONDS',
      sneakers: 'SUPER JUMP · 14 SECONDS',
      board: 'HOVERBOARD ACTIVATED',
      shield: 'BOARD SAVED YOU!',
    };
    if (labels[type]) toast(labels[type]);
    if (type === 'jump') animation?.jump(game);
    if (type === 'slide') animate('Slide');
    if (['jump', 'slide', 'board', 'shield'].includes(type)) sfx.play(type);
    if (['magnet', 'jetpack', 'multiplier', 'sneakers'].includes(type)) sfx.play('powerup');
    if (type === 'shield') {
      shake = 0.25;
      flash();
    }
    encourage(encouragement.event(type, game));
    if (type === 'crash') {
      // Let the stumble, shake and flash land before the results card covers the scene.
      animate('Hit');
      music.pause();
      sfx.play('crash');
      shake = 0.6;
      flash();
      crashAt = performance.now();
      clearTimeout(crashTimer);
      crashTimer = setTimeout(finish, 900);
    }
  },
});

// Builds (or swaps) the 3D runner. It faces +Z; the track runs toward -Z.
function mountRunner(variant) {
  if (ninja) player.remove(ninja);
  const hero = createNinja({ variant });
  ninja = hero.root;
  ninja.rotation.y = Math.PI;
  player.add(ninja);
  animation = hero.animation;
  actions = animation.actions;
  renderDirty = true;
}
function renderRunner() {
  for (const kind of ['guy', 'girl'])
    $(`pick-${kind}`).setAttribute('aria-pressed', String(profile.character === kind));
  $('profile-open').classList.toggle('needs-stats', !canEstimate(profile));
  $('profile-open').textContent = canEstimate(profile)
    ? `${profile.weightKg} kg · ${profile.heightCm} cm`
    : 'Add body stats';
}
function pickRunner(kind) {
  if (profile.character === kind) return;
  profile = { ...profile, character: kind };
  saveProfile();
  renderRunner();
  if (assetReady) mountRunner(kind);
  sfx.play('buy');
}
function openProfile() {
  $('profile-weight').value = profile.weightKg ?? '';
  $('profile-height').value = profile.heightCm ?? '';
  $('profile-error').textContent = '';
  $('profile').hidden = false;
  $('profile-weight').focus();
}
function closeProfile() {
  $('profile').hidden = true;
  $('profile-open').focus();
}
const loader = new GLTFLoader();
async function loadAssets() {
  let loaded = 0;
  const models = new Map();
  await Promise.all(
    SCENERY_MODELS.map(async (name) => {
      const gltf = await loader.loadAsync(`/assets/${name}.glb`);
      models.set(name, gltf);
      $('progress').style.width = `${(++loaded / SCENERY_MODELS.length) * 90}%`;
      $('load-label').textContent = `Loading your forest · ${loaded}/${SCENERY_MODELS.length}`;
    }),
  );
  mountRunner(profile.character);
  animate('Run');
  decorInstances = createScenery(scene, models);
  for (const [kind, count] of Object.entries({
    train: 12,
    ramp: 12,
    hurdle: 12,
    arch: 12,
    rock: 10,
    magnet: 3,
    jetpack: 3,
    multiplier: 3,
    sneakers: 3,
  }))
    pool.warm(kind, count);
  // Compile every object's shaders now (off the main thread where supported) so the first
  // train, power-up or barrier of a run does not stall a frame.
  $('load-label').textContent = 'Preparing graphics…';
  const preview = [
    'train',
    'ramp',
    'hurdle',
    'arch',
    'rock',
    'magnet',
    'jetpack',
    'multiplier',
    'sneakers',
  ].map((kind) => {
    const view = pool.acquire(kind);
    view.position.set(0, -50, 0);
    scene.add(view);
    return view;
  });
  try {
    await renderer.compileAsync(scene, camera);
  } catch {
    renderer.compile(scene, camera);
  }
  for (const view of preview) pool.release(view);
  $('progress').style.width = '100%';
  $('load-label').textContent = 'Your trail is ready. Let’s run.';
  $('start').disabled = false;
  $('start').innerHTML = 'LET’S RUN <span>↗</span>';
  assetReady = true;
  $('loading').classList.add('ready');
}
loadAssets().catch((error) => {
  console.error(error);
  $('load-label').textContent = 'An asset could not load. Check the server, then reload.';
});
if (softwareGpu)
  toast('NO GRAPHICS CARD IN USE · TURN ON HARDWARE ACCELERATION IN BROWSER SETTINGS');
const motion = new MotionCamera(game, showPause, {
  onStart: () => start(),
  canStart: () => assetReady && !$('menu').hidden && $('profile').hidden,
  // Every pose result feeds the calorie estimate, but only while a camera run is actually in progress.
  onResult: (result, now) => {
    if (
      cameraRun &&
      countsCalories({
        state: game.state,
        cameraSelected: motion.selected,
        cameraActive: motion.active,
      })
    )
      calories.sample(result, now, profile);
    else calories.pause();
  },
});
$('pick-guy').onclick = () => pickRunner('guy');
$('pick-girl').onclick = () => pickRunner('girl');
$('profile-open').onclick = openProfile;
$('profile-cancel').onclick = closeProfile;
$('profile-clear').onclick = () => {
  profile = normalizeProfile({ character: profile.character });
  saveProfile();
  renderRunner();
  closeProfile();
};
$('profile-form').onsubmit = (event) => {
  event.preventDefault();
  const next = normalizeProfile({
    character: profile.character,
    weightKg: $('profile-weight').value,
    heightCm: $('profile-height').value,
  });
  if (!next.weightKg) {
    $('profile-error').textContent = 'Enter a weight between 30 and 250 kg.';
    $('profile-weight').focus();
    return;
  }
  if (!next.heightCm) {
    $('profile-error').textContent = 'Enter a height between 120 and 230 cm.';
    $('profile-height').focus();
    return;
  }
  profile = next;
  saveProfile();
  renderRunner();
  closeProfile();
  toast('STATS SAVED · CALORIES COUNT IN CAMERA MODE');
};
renderRunner();
function start() {
  if (!assetReady || !motion.canPlay()) return;
  leaderboard.start();
  clearTimeout(crashTimer);
  crashAt = -1e9;
  shake = 0;
  zone = 0;
  calories.reset();
  cameraRun = motion.selected && motion.active;
  game.start();
  $('menu').hidden = true;
  $('modal').hidden = true;
  $('hud').hidden = false;
  $('board').hidden = false;
  document.body.classList.add('playing');
  if (sound) music.play().catch(() => {});
  toast(
    cameraRun && !canEstimate(profile)
      ? 'ADD BODY STATS ON THE HOME SCREEN TO COUNT CALORIES'
      : motion.selected
        ? 'YOU’VE GOT THIS · FIND YOUR RHYTHM!'
        : 'YOU’VE GOT THIS · SWIPE OR USE ARROWS',
  );
  $('home').hidden = false;
  $('world').focus();
}
function showPause() {
  if (game.state !== 'running') return;
  clearToast();
  game.pause();
  music.pause();
  $('modal').hidden = false;
  $('results').hidden = true;
  $('modal-kicker').textContent = 'TAKE A BREATHER';
  $('modal-title').textContent = 'TRAIL PAUSED.';
  $('modal-copy').textContent = 'The forest can wait. Pick up right where you left off.';
  $('continue').innerHTML = 'KEEP RUNNING <span>→</span>';
  $('continue').focus();
  performanceLabel.textContent = 'PAUSED';
}
function resume() {
  if (!motion.canPlay()) return;
  game.resume();
  $('modal').hidden = true;
  $('world').focus();
  if (sound) music.play().catch(() => {});
}
function saveBest() {
  best = Math.max(best, Math.floor(game.score));
  try {
    localStorage.setItem('wildline-best', String(best));
  } catch {}
  $('best').innerHTML = `${format(best)} <small>PTS</small>`;
}
function goHome() {
  // Leaving during the short crash animation must still record the run (score, coins, leaderboard).
  if (game.state === 'over' && $('modal').hidden) {
    clearTimeout(crashTimer);
    finish();
  }
  clearTimeout(crashTimer);
  crashAt = -1e9;
  shake = 0;
  zone = 0;
  motion.stop();
  saveBest();
  music.pause();
  music.currentTime = 0;
  clearToast();
  encouragement.reset();
  for (const view of visibleObjects.values()) pool.release(view);
  visibleObjects.clear();
  game.reset();
  game.state = 'ready';
  accumulator = 0;
  renderDirty = true;
  $('modal').hidden = true;
  $('results').hidden = true;
  $('menu').hidden = false;
  $('hud').hidden = true;
  $('board').hidden = true;
  $('home').hidden = true;
  for (const effect of effectElements.values()) effect.row.hidden = true;
  document.body.classList.remove('playing');
  animate('Run');
  performanceLabel.textContent = '';
  renderShop();
  $('start').focus();
  leaderboard.refresh();
}
function finish() {
  if (game.state !== 'over') return;
  clearToast();
  const record = Math.floor(game.score) > best;
  saveBest();
  leaderboard.finish(
    game,
    cameraRun && canEstimate(profile) ? calories.kcal : 0,
    profile.character,
  );
  bank += game.coins;
  saveProgress();
  renderShop();
  $('modal').hidden = false;
  $('results').hidden = false;
  $('modal-kicker').textContent = record ? 'A NEW PERSONAL BEST' : 'EVERY RUN IS A NEW STORY';
  $('modal-title').textContent = 'WHAT A RIDE.';
  const [icon, title, tip] = CAUSES[game.crashCause] || CAUSES.default;
  $('modal-copy').innerHTML =
    `<span class="crash-cause"><b aria-hidden="true">${icon}</b><span><strong>${title}</strong><span>${tip}</span></span></span><span id="bank-status">+${game.coins} coin${game.coins === 1 ? '' : 's'} banked · ${format(bank)} to spend on upgrades</span>`;
  $('results').innerHTML =
    `<div><span class="eyebrow">SCORE</span><strong>${format(game.score)}</strong></div><div><span class="eyebrow">DISTANCE</span><strong>${format(game.distance)}<small>m</small></strong></div><div><span class="eyebrow">COINS</span><strong>${game.coins}</strong></div>${cameraRun ? `<div><span class="eyebrow">~KCAL</span><strong>${canEstimate(profile) ? calories.kcal.toFixed(1) : '—'}</strong></div>` : ''}`;
  // Camera runs: what the body did, and the calorie estimate (or how to enable it).
  if (cameraRun) {
    const t = calories.seconds,
      secs = (v) =>
        v >= 60 ? `${Math.floor(v / 60)}m ${Math.round(v % 60)}s` : `${Math.round(v)}s`;
    const detail = `${calories.jumps} jump${calories.jumps === 1 ? '' : 's'} · ${calories.crouches} crouch${calories.crouches === 1 ? '' : 'es'} · ${secs(t.step)} stepping · ${secs(t.still)} still`;
    $('modal-copy').insertAdjacentHTML(
      'beforeend',
      `<span class="kcal-detail">${detail}${canEstimate(profile) ? '' : ' · <b>Add body stats on the home screen to count calories.</b>'}</span>${canEstimate(profile) ? '<span class="kcal-note">Calories are an estimate based on your activity, not an exact measurement.</span>' : ''}`,
    );
  }
  $('continue').innerHTML = 'RUN IT BACK <span>↗</span>';
  $('continue').focus();
  performanceLabel.textContent = 'RUN ENDED';
}
$('start').onclick = start;
$('retry').onclick = start;
$('continue').onclick = () => (game.state === 'paused' ? resume() : start());
$('home').onclick = goHome;
$('menu-home').onclick = goHome;
document.querySelector('.wordmark').onclick = (event) => {
  event.preventDefault();
  if (assetReady) goHome();
};
$('board').onclick = () => {
  game.input('board');
  if (game.state === 'running') $('world').focus();
};
$('sound').onclick = () => {
  sound = !sound;
  sfx.enable(sound);
  if (game.state === 'running') $('world').focus();
  $('sound').querySelector('span').textContent = sound ? 'ON' : 'OFF';
  $('sound').setAttribute('aria-label', sound ? 'Turn sound off' : 'Turn sound on');
  if (sound && game.state === 'running') music.play().catch(() => {});
  else music.pause();
};
const keys = {
  ArrowLeft: 'left',
  a: 'left',
  A: 'left',
  ArrowRight: 'right',
  d: 'right',
  D: 'right',
  ArrowUp: 'jump',
  w: 'jump',
  W: 'jump',
  ArrowDown: 'slide',
  s: 'slide',
  S: 'slide',
  ' ': 'board',
};
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (!$('profile').hidden) {
    if (e.key === 'Escape') closeProfile();
    return;
  }
  // Text fields keep their keys (including P); Escape still pauses from anywhere.
  const typing = e.target.matches('select,input,textarea');
  if (e.key === 'Escape' || (!typing && (e.key === 'p' || e.key === 'P'))) {
    e.preventDefault();
    if (game.state === 'paused') resume();
    else showPause();
    return;
  }
  if (typing) return;
  if (e.target.matches('button') && game.state !== 'running') return;
  if (keys[e.key]) {
    if (game.state === 'running') {
      e.preventDefault();
      if (!motion.selected || keys[e.key] === 'board') game.input(keys[e.key]);
    }
  }
});
let pointer,
  lastTap = 0;
$('world').addEventListener('pointerdown', (e) => {
  pointer = { x: e.clientX, y: e.clientY, id: e.pointerId };
  $('world').setPointerCapture(e.pointerId);
});
$('world').addEventListener('pointerup', (e) => {
  if (!pointer) return;
  if (motion.selected) {
    pointer = null;
    return;
  }
  const dx = e.clientX - pointer.x,
    dy = e.clientY - pointer.y;
  pointer = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > 25)
    game.input(
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'slide' : 'jump',
    );
  else {
    const now = performance.now();
    if (now - lastTap < 300) game.input('board');
    lastTap = now;
  }
});
$('world').addEventListener('pointercancel', () => (pointer = null));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) showPause();
});
window.addEventListener('blur', () => showPause());
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderDirty = true;
}
window.addEventListener('resize', resize);
resize();
const effectNames = {
  board: '▰ HOVERBOARD',
  magnet: '∪ COIN MAGNET',
  jetpack: '↑ JETPACK',
  multiplier: '×2 DOUBLE SCORE',
  sneakers: '↟ SUPER SNEAKERS',
};
const cameraTarget = new THREE.Vector3();
const LANE_X = [-2.8, 0, 2.8],
  STATIC_KINDS = new Set(['train', 'hurdle', 'arch', 'rock', 'ramp']);
const liveIds = new Set();
const effectElements = new Map();
for (const [key, label] of Object.entries(effectNames)) {
  const row = document.createElement('div');
  row.className = 'effect';
  row.dataset.effect = key;
  row.hidden = true;
  const caption = document.createElement('span');
  const progress = document.createElement('progress');
  progress.max = key === 'board' ? 25 : key === 'jetpack' ? 9 : 14;
  row.append(caption, progress);
  $('effects').append(row);
  effectElements.set(key, { row, caption, progress, label });
}
const performanceLabel = document.createElement('span');
performanceLabel.className = 'performance';
performanceLabel.setAttribute('aria-label', 'Rendering performance');
$('game').append(performanceLabel);
let last = performance.now(),
  accumulator = 0,
  uiTime = 0,
  diagnosticTime = 0;
let diagnostics = {};

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - last) / 1000;
  last = now;
  if (document.hidden) {
    accumulator = 0;
    return;
  }
  const crashing = game.state === 'over' && now - crashAt < 1000;
  if (crashing) {
    // Keep drawing briefly after a crash so the stumble and shake are visible.
    const dt = Math.min(rawDt, 0.1);
    animation?.mixer.update(dt);
    shake = Math.max(0, shake - dt);
    applyShake();
    renderer.render(scene, camera);
    renderDirty = true;
    return;
  }
  if (game.state === 'paused' || game.state === 'over') {
    accumulator = 0;
    if (renderDirty) {
      renderer.render(scene, camera);
      renderDirty = false;
    }
    return;
  }
  // rAF timestamps jitter by a fraction of a millisecond. Snap to a whole number of display
  // refreshes so a 120 Hz screen gets exactly one 1/120 s physics step per frame (no 0/2-step stutter).
  let dt = Math.min(rawDt, 0.1);
  const refresh = 1 / quality.target,
    frames = Math.round(dt / refresh);
  if (frames >= 1 && Math.abs(dt - frames * refresh) < refresh * 0.2) dt = frames * refresh;
  accumulator += dt;
  if (assetReady && (game.state === 'running' || game.state === 'ready') && quality.sample(rawDt))
    renderer.setPixelRatio(quality.ratio);
  if (renderer.shadowMap.enabled && quality.slowAtFloor >= 2) disableShadows();
  while (accumulator >= STEP - 1e-7) {
    game.update(STEP);
    accumulator -= STEP;
  }
  const running = game.state === 'running';
  const menu = game.state === 'ready';
  if (running) encourage(encouragement.update(game, best));
  if (running || menu) {
    const travel = (menu ? 3 : game.speed) * dt;
    decorInstances?.advance(travel);
    world.advance(travel);
    animation?.update(dt, game);
  }
  player.position.set(game.x, game.y, 0);
  player.rotation.z = THREE.MathUtils.lerp(
    player.rotation.z,
    (game.x - LANE_X[game.lane]) * 0.07,
    1 - Math.exp(-dt * 7.7),
  );
  if (ninja) ninja.visible = game.invincible <= 0 || Math.floor(now / 90) % 2 === 0;
  board.visible = game.board > 0;
  trail.update(dt, game.jetpack > 0 ? 'jetpack' : game.board > 0 ? 'board' : null, player.position);
  shadow.position.x = game.x;
  shadow.scale.setScalar(Math.max(0.45, 1 - game.y * 0.06));
  liveIds.clear();
  for (const o of game.objects) liveIds.add(o.id);
  for (const [id, view] of visibleObjects)
    if (!liveIds.has(id)) {
      pool.release(view);
      visibleObjects.delete(id);
    }
  let coinCount = 0;
  coinQuat.setFromAxisAngle(UP, now * 0.002);
  for (const o of game.objects) {
    if (o.kind === 'coin') {
      if (coinCount < COIN_CAPACITY) {
        coinPos.set(o.x, (o.y || 0) + Math.sin(now * 0.004 + o.id) * 0.09, o.z);
        coinMatrix.compose(coinPos, coinQuat, coinScale);
        for (const batch of coinBatches) batch.setMatrixAt(coinCount, coinMatrix);
        coinCount++;
      }
      continue;
    }
    let view = visibleObjects.get(o.id);
    if (!view) {
      view = pool.acquire(o.kind);
      scene.add(view);
      visibleObjects.set(o.id, view);
    }
    view.position.set(o.x, o.y || 0, o.z);
    if (!STATIC_KINDS.has(o.kind)) {
      view.rotation.y = now * 0.002;
      view.position.y += Math.sin(now * 0.004 + o.id) * 0.09;
    }
  }
  for (const batch of coinBatches) {
    batch.count = coinCount;
    batch.instanceMatrix.needsUpdate = true;
  }
  const target = menu
    ? cameraTarget.set(8, 6.3, 12)
    : cameraTarget.set(game.x * 0.2, 5.5 + game.y * 0.42, 9);
  camera.position.lerp(target, 1 - Math.exp(-dt * 4));
  camera.lookAt(menu ? -2 : game.x * 0.12, menu ? 1 : 1.3 + game.y * 0.25, menu ? -18 : -17);
  if (shake > 0) {
    shake = Math.max(0, shake - dt);
    applyShake();
  }
  updateZone(dt, running);
  wind.value = now / 1000;
  uiTime += dt;
  if (uiTime > 0.1) {
    uiTime = 0;
    $('kcal-stat').hidden = !cameraRun;
    if (cameraRun) {
      const known = canEstimate(profile);
      $('kcal').textContent = known
        ? calories.kcal.toFixed(calories.kcal < 10 ? 2 : 1)
        : 'ADD STATS';
      $('kcal').classList.toggle('kcal-missing', !known);
    }
    $('distance').textContent = format(game.distance);
    $('coins').textContent = game.coins;
    $('score').textContent = format(game.score);
    $('boards').textContent = game.boards;
    $('board').disabled = game.boards === 0 || game.board > 0 || game.jetpack > 0;
    for (const [key, effect] of effectElements) {
      effect.row.hidden = game[key] <= 0;
      if (game[key] > 0) {
        effect.progress.max = game.durationOf(key);
        const caption = `${effect.label} · ${Math.ceil(game[key])}s`;
        if (effect.caption.textContent !== caption) effect.caption.textContent = caption;
        effect.progress.value = game[key];
      }
    }
  }
  renderer.render(scene, camera);
  renderDirty = false;
  diagnosticTime += dt;
  if (diagnosticTime >= 1) {
    diagnosticTime = 0;
    diagnostics = {
      fps: Math.round(quality.fps),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      pixelRatio: quality.ratio,
      geometries: renderer.info.memory.geometries,
      gpu: gpuName,
      software: softwareGpu,
      camera: motion.active,
      poolCreated: pool.created,
    };
    performanceLabel.textContent = `${diagnostics.fps} FPS · AUTO`;
    performanceLabel.title = `${diagnostics.drawCalls} draw calls · resolution ${quality.ratio.toFixed(2)}× · GPU: ${gpuName}`;
    if (softwareGpu) performanceLabel.textContent += ' · NO GPU';
    performanceLabel.dataset.metrics = JSON.stringify(diagnostics);
  }
}
// Last resort after resolution bottoms out: drop real-time shadows (one shader recompile).
function disableShadows() {
  renderer.shadowMap.enabled = false;
  sun.castShadow = false;
  const update = (m) => {
    if (m) for (const x of [].concat(m)) x.needsUpdate = true;
  };
  Object.values(mats).forEach(update);
  scene.traverse((o) => update(o.material));
  console.info('Wildline: shadows disabled to keep the frame rate up.');
}
function applyShake() {
  const k = shake * 0.5;
  camera.position.x += (Math.random() - 0.5) * k;
  camera.position.y += (Math.random() - 0.5) * k;
}
function updateZone(dt, running) {
  const index = running ? Math.floor(game.distance / 1000) % ZONES.length : 0;
  if (running && game.distance >= 1000 && Math.floor(game.distance / 1000) !== zone) {
    zone = Math.floor(game.distance / 1000);
    toast(`${format(zone * 1000)} m · ${ZONES[index].name}`);
    sfx.play('zone');
  }
  const z = ZONES[index],
    k = 1 - Math.exp(-dt * (running ? 1.2 : 6));
  scene.background.lerp(z.sky, k);
  scene.fog.color.lerp(z.sky, k);
  hemi.color.lerp(z.hemi, k);
  sun.color.lerp(z.sun, k);
  hemi.intensity += (z.hemiI - hemi.intensity) * k;
  sun.intensity += (z.sunI - sun.intensity) * k;
}
camera.position.set(8, 6.3, 12);
requestAnimationFrame(frame);
// Read-only snapshot for debugging and automated checks; no gameplay shortcuts.
window.wildline = {
  snapshot: () => ({
    state: game.state,
    distance: game.distance,
    coins: game.coins,
    lane: game.lane,
    y: game.y,
    objects: game.objects.length,
    assetReady,
    animations: Object.keys(actions),
    motion: motion.diagnostics ?? null,
  }),
};

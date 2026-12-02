import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionCamera } from '../src/motion/motion-camera.js';
function environment(getUserMedia) {
  const context = new Proxy({}, { get: () => () => {} }),
    nodes = new Map(),
    workers = [];
  const node = (id) => {
    if (!nodes.has(id))
      nodes.set(id, {
        value: id === 'control-mode' ? 'keyboard' : 0,
        dataset: {},
        addEventListener() {},
        getContext: () => context,
        width: 320,
        height: 240,
        readyState: 0,
        play: async () => {},
        pause() {},
      });
    return nodes.get(id);
  };
  const handlers = {};
  class Worker {
    constructor() {
      workers.push(this);
    }
    postMessage(data) {
      if (data.type === 'init') queueMicrotask(() => this.onmessage({ data: { type: 'ready' } }));
    }
    terminate() {
      this.terminated = true;
    }
  }
  globalThis.document = { getElementById: node, addEventListener() {}, removeEventListener() {} };
  globalThis.window = {
    Worker,
    OffscreenCanvas: class {},
    createImageBitmap() {},
    addEventListener: (name, fn) => (handlers[name] = fn),
    removeEventListener() {},
  };
  globalThis.Worker = Worker;
  globalThis.isSecureContext = true;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia } },
  });
  return { nodes, workers, handlers, camera: new MotionCamera({ state: 'ready' }, () => {}) };
}
function stream() {
  const track = {
    stops: 0,
    stop() {
      this.stops++;
    },
  };
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}
test('stopping releases tracks and restarting reuses the initialized detector', async () => {
  const streams = [];
  const { camera, workers } = environment(async () => {
    const s = stream();
    streams.push(s);
    return s;
  });
  try {
    await camera.start();
    assert.equal(camera.active, true);
    camera.stop();
    assert.equal(streams[0].track.stops, 1);
    assert.equal(camera.selected, false);
    await camera.start();
    assert.equal(workers.length, 1);
    camera.lastResult = { detected: true, ready: true };
    camera.calibrate();
    assert.equal(camera.canPlay(), false);
  } finally {
    camera.dispose();
  }
  assert.equal(streams[1].track.stops, 1);
  assert.equal(workers[0].terminated, true);
});
test('cancelled permission request stops a stream granted later', async () => {
  let grant;
  const { camera, workers } = environment(() => new Promise((resolve) => (grant = resolve)));
  const pending = camera.start();
  camera.stop();
  const s = stream();
  grant(s);
  await pending;
  assert.equal(s.track.stops, 1);
  assert.equal(camera.active, false);
  assert.equal(workers.length, 0);
  camera.dispose();
});
test('permission failure restores keyboard with a useful error', async () => {
  const { camera, nodes } = environment(async () => {
    throw Object.assign(new Error(), { name: 'NotAllowedError' });
  });
  await camera.start();
  assert.equal(camera.selected, false);
  assert.equal(camera.active, false);
  assert.match(nodes.get('motion-status').textContent, /Allow camera access/);
  camera.dispose();
});
test('page exit stops capture and terminates the detector', async () => {
  const s = stream();
  const { camera, handlers, workers } = environment(async () => s);
  await camera.start();
  handlers.pagehide();
  assert.equal(s.track.stops, 1);
  assert.equal(workers[0].terminated, true);
  assert.equal(camera.active, false);
});

test('brief pose loss does not pause, but sustained loss still pauses', () => {
  const { camera } = environment(async () => stream());
  let pauses = 0;
  camera.onPause = () => pauses++;
  const standing = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.99 }));
  for (const [i, y] of [
    [0, 0.28],
    [11, 0.4],
    [12, 0.4],
    [23, 0.65],
    [24, 0.65],
  ])
    standing[i].y = y;
  camera.classifier.calibrate();
  for (let now = 100; now < 2300; now += 70) camera.receive(standing, now);
  camera.receive(null, 2300);
  camera.receive(null, 2500);
  assert.equal(pauses, 0);
  camera.receive(standing, 2600);
  camera.receive(null, 2800);
  camera.receive(null, 3500);
  assert.equal(pauses, 0);
  camera.receive(null, 3750);
  assert.equal(pauses, 1);
  camera.dispose();
});

test('video-frame callbacks keep only the newest frame while busy and cancel on stop', async () => {
  const { camera, nodes, workers } = environment(async () => stream());
  const video = nodes.get('motion-video');
  const callbacks = new Map();
  let id = 0;
  video.requestVideoFrameCallback = (callback) => {
    callbacks.set(++id, callback);
    return id;
  };
  video.cancelVideoFrameCallback = (key) => callbacks.delete(key);
  video.readyState = 2;
  video.videoWidth = 640;
  video.videoHeight = 480;
  video.currentTime = 0;
  globalThis.createImageBitmap = async () => ({ close() {} });
  await camera.start();
  const frames = [];
  workers[0].postMessage = (data) => {
    if (data.type === 'frame') frames.push(data);
  };
  const fire = (time) => {
    const [key, fn] = callbacks.entries().next().value;
    callbacks.delete(key);
    fn(performance.now(), { mediaTime: time });
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  try {
    fire(1);
    await flush();
    assert.equal(frames.length, 1);
    fire(2);
    fire(3);
    await flush();
    assert.equal(frames.length, 1);
    workers[0].onmessage({
      data: {
        type: 'pose',
        session: camera.session,
        timestamp: frames[0].timestamp,
        landmarks: null,
        processingMs: 12,
      },
    });
    await flush();
    assert.equal(frames.length, 2);
    assert.equal(camera.lastFrame, 3);
    assert.equal(camera.diagnostics.scheduling, 'video-frame');
    workers[0].onmessage({
      data: {
        type: 'pose',
        session: camera.session,
        timestamp: frames[1].timestamp,
        landmarks: null,
        processingMs: 12,
      },
    });
    await flush();
    assert.equal(frames.length, 2);
    const lastCallback = callbacks.values().next().value;
    camera.stop();
    assert.equal(callbacks.size, 0);
    lastCallback(performance.now(), { mediaTime: 4 });
    await flush();
    assert.equal(frames.length, 2);
  } finally {
    camera.dispose();
  }
});

test('raise and lower starts only from the calibrated home screen', () => {
  const { camera } = environment(async () => stream());
  let starts = 0;
  camera.onStart = () => {
    starts++;
    camera.game.state = 'running';
  };
  camera.active = true;
  camera.mode.value = 'camera';
  const down = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.6, visibility: 0.99 }));
  for (let i = 0; i < 9; i++) down[i].y = 0.3;
  down[11].y = down[12].y = 0.45;
  const send = () => {
    const now = performance.now();
    Object.assign(camera.startGesture, {
      armed: true,
      armedAt: now - 500,
      arm: 0,
      progress: 1,
      last: now - 50,
      lowerSince: now - 250,
    });
    camera.receiveStart({ landmarks: down, timestamp: now });
  };
  try {
    send();
    assert.equal(starts, 0);
    camera.lastResult = { ready: true, detected: true, action: 'Standing' };
    send();
    assert.equal(starts, 1);
    for (const state of ['running', 'paused', 'over']) {
      camera.game.state = state;
      send();
      assert.equal(starts, 1);
      assert.equal(camera.startGesture.armed, false);
    }
    camera.game.state = 'ready';
    camera.lastResult.action = 'Bend Down';
    send();
    assert.equal(starts, 1);
    camera.lastResult.action = 'Standing';
    camera.canStart = () => false;
    send();
    assert.equal(starts, 1);
    camera.canStart = () => true;
    camera.receiveStart({ landmarks: down, timestamp: performance.now() - 2000 });
    assert.equal(starts, 1);
    camera.stop();
    send();
    assert.equal(starts, 1);
  } finally {
    camera.dispose();
  }
});

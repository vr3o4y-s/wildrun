import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
test('pose worker alone supplies start landmarks and closes every input bitmap', async () => {
  const messages = [],
    counts = { pose: 0, closed: 0 };
  const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.99 }));
  const context = {
    importScripts() {},
    URL,
    performance,
    OffscreenCanvas: class {
      getContext() {
        return { fillRect() {} };
      }
      transferToImageBitmap() {
        return { close() {} };
      }
    },
    Vision: {
      FilesetResolver: { forVisionTasks: async () => ({}) },
      PoseLandmarker: {
        createFromOptions: async () => ({
          detectForVideo() {
            counts.pose++;
            return { landmarks: [landmarks], close() {} };
          },
          close() {},
        }),
      },
    },
    self: {
      location: 'https://example.test/motion/pose-worker.js',
      postMessage: (data) => messages.push(data),
      close() {},
    },
  };
  vm.runInNewContext(
    readFileSync(new URL('../public/motion/pose-worker.js', import.meta.url), 'utf8'),
    context,
  );
  await context.self.onmessage({ data: { type: 'init' } });
  assert.equal(messages[0].type, 'ready');
  for (const timestamp of [100, 133, 166])
    await context.self.onmessage({
      data: {
        type: 'frame',
        session: 1,
        timestamp,
        bitmap: {
          close() {
            counts.closed++;
          },
        },
      },
    });
  assert.equal(counts.pose, 4);
  assert.equal(counts.closed, 3);
  assert.equal(messages.at(-1).landmarks, landmarks);
});

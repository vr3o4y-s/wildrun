/* Classic worker: MediaPipe's WASM loader uses importScripts. No frames leave this worker. */
importScripts('./vision_bundle.js');
let detector, initializing, backend;
async function initialize(preferred = 'GPU') {
  if (detector) return;
  if (!initializing)
    initializing = (async () => {
      const files = await Vision.FilesetResolver.forVisionTasks(
        new URL('./wasm', self.location).href,
      );
      const create = (delegate) =>
        Vision.PoseLandmarker.createFromOptions(files, {
          baseOptions: {
            modelAssetPath: new URL('./pose_landmarker_lite.task', self.location).href,
            delegate,
          },
          canvas: new OffscreenCanvas(320, 240),
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.6,
          minPosePresenceConfidence: 0.6,
          minTrackingConfidence: 0.6,
          outputSegmentationMasks: false,
        });
      // Warm up off-thread so the first player gesture does not pay initialization cost.
      const warmup = async (delegate) => {
        detector = await create(delegate);
        const canvas = new OffscreenCanvas(320, 240);
        canvas.getContext('2d').fillRect(0, 0, 320, 240);
        const bitmap = canvas.transferToImageBitmap();
        try {
          detector.detectForVideo(bitmap, 0).close();
        } finally {
          bitmap.close();
        }
        backend = delegate;
      };
      try {
        await warmup(preferred);
      } catch (error) {
        detector?.close();
        detector = null;
        if (preferred === 'CPU') throw error;
        await warmup('CPU');
      }
    })().catch((error) => {
      initializing = null;
      throw error;
    });
  return initializing;
}
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      await initialize(data.delegate || 'GPU');
      self.postMessage({ type: 'ready', backend });
    } else if (data.type === 'frame') {
      const start = performance.now();
      try {
        const result = detector.detectForVideo(data.bitmap, data.timestamp);
        self.postMessage({
          type: 'pose',
          session: data.session,
          timestamp: data.timestamp,
          landmarks: result.landmarks[0] ?? null,
          processingMs: performance.now() - start,
        });
        result.close();
      } finally {
        data.bitmap.close();
      }
    } else if (data.type === 'dispose') {
      detector?.close();
      self.close();
    }
  } catch (error) {
    self.postMessage({
      type: 'error',
      session: data.session,
      message: error.message || String(error),
    });
  }
};

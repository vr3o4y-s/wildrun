import { MotionClassifier, applyMotion } from './motion-classifier.js';
import { StartGesture } from './start-gesture.js';
const CONNECTIONS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 7],
  [0, 4],
  [4, 5],
  [5, 6],
  [6, 8],
  [9, 10],
  [11, 12],
  [11, 13],
  [13, 15],
  [15, 17],
  [15, 19],
  [15, 21],
  [17, 19],
  [12, 14],
  [14, 16],
  [16, 18],
  [16, 20],
  [16, 22],
  [18, 20],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [24, 26],
  [25, 27],
  [26, 28],
  [27, 29],
  [28, 30],
  [29, 31],
  [30, 32],
  [27, 31],
  [28, 32],
];
const $ = (id) => document.getElementById(id);
// Pose results arrive ~30x/s; only touch the DOM when a value actually changes.
const setText = (el, value) => {
  if (el && el.textContent !== value) el.textContent = value;
};
const setValue = (el, value) => {
  if (el && el.value !== value) el.value = value;
};
export function cameraError(error) {
  const messages = {
    NotAllowedError:
      'Camera access was denied. Allow camera access in your browser, then try again.',
    NotFoundError: 'No camera found. Connect a webcam and try again.',
    NotReadableError: 'Camera is busy or unavailable. Close other camera apps and try again.',
    OverconstrainedError: 'This camera cannot use the requested video settings.',
    SecurityError: 'Camera access is blocked by browser security settings.',
  };
  return (
    messages[error.name] ||
    error.message ||
    'Camera could not start. Try a current desktop Chrome or Edge browser.'
  );
}
export class MotionCamera {
  constructor(
    game,
    onPause,
    { onStart = () => {}, canStart = () => true, onResult = () => {} } = {},
  ) {
    this.onStart = onStart;
    this.canStart = canStart;
    this.onResult = onResult;
    this.startGesture = new StartGesture();
    this.game = game;
    this.onPause = onPause;
    this.classifier = new MotionClassifier();
    this.video = $('motion-video');
    this.canvas = $('motion-overlay');
    this.context = this.canvas.getContext('2d');
    this.session = 0;
    this.active = false;
    this.starting = false;
    this.inFlight = false;
    this.interval = 1000 / 30;
    this.worker = null;
    this.readyPromise = null;
    this.mode = $('control-mode');
    this.mode.addEventListener('change', () => {
      if (this.mode.value === 'keyboard') this.stop();
      else {
        $('motion-panel').open = true;
        this.status('Press Start Camera to enable motion controls.');
        this.updateStartHint();
      }
    });
    $('camera-start').onclick = () => this.start();
    $('camera-stop').onclick = () => this.stop();
    $('camera-calibrate').onclick = () => this.calibrate();
    this.onVisibility = () => {
      if (document.hidden && (this.active || this.starting))
        this.stop('Camera stopped while the game is in the background.');
    };
    this.onPageHide = () => this.dispose();
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onPageHide);
    this.draw(null, this.classifier.thresholds);
    this.buttons();
    this.updateStartHint();
  }
  get selected() {
    return this.mode.value === 'camera';
  }
  status(message, kind = 'idle') {
    if (message === this.lastStatus && kind === this.lastKind) return;
    this.lastStatus = message;
    this.lastKind = kind;
    $('motion-status').textContent = message;
    $('motion-panel').dataset.status = kind;
    $('motion-badge').textContent =
      kind === 'active'
        ? 'LIVE'
        : kind === 'error'
          ? 'ERROR'
          : kind === 'loading'
            ? 'STARTING'
            : 'OFF';
    $('game')?.classList?.toggle('camera-idle', kind === 'idle');
  }
  buttons() {
    $('camera-start').disabled = this.active || this.starting;
    $('camera-stop').disabled = !this.active && !this.starting;
    $('camera-calibrate').disabled = !this.active;
  }
  async prepareWorker() {
    if (this.readyPromise) return this.readyPromise;
    this.worker = new Worker('/motion/pose-worker.js');
    this.readyPromise = new Promise((resolve, reject) => {
      this.initReject = reject;
      this.initTimer = setTimeout(
        () => reject(new Error('Pose model loading timed out. Check your connection and retry.')),
        45000,
      );
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'ready') {
          clearTimeout(this.initTimer);
          this.initReject = null;
          this.backend = data.backend || 'CPU';
          resolve();
        } else if (data.type === 'error') {
          const error = new Error(data.message);
          if (this.initReject) {
            clearTimeout(this.initTimer);
            this.initReject(error);
            this.initReject = null;
          } else if (data.session === this.session) this.fail(error);
        } else if (data.type === 'pose' && data.session === this.session) {
          clearTimeout(this.frameTimer);
          this.inFlight = false;
          if (!this.active) return;
          this.receive(data.landmarks, data.timestamp ?? performance.now());
          this.receiveStart(data);
          this.diagnostics = {
            backend: this.backend,
            scheduling: this.useVideoFrames ? 'video-frame' : 'timer',
            processingMs: Math.round(data.processingMs || 0),
            captureToResultMs: Math.round(
              performance.now() - (data.timestamp ?? performance.now()),
            ),
          };
          // If a newer frame arrived while busy, sample it now. Never queue bitmaps.
          if (this.useVideoFrames) this.captureFrame(performance.now(), this.latestFrame);
        }
      };
      this.worker.onerror = () => {
        const error = new Error(
          'Motion detection could not run in this browser. Try current desktop Chrome or Edge.',
        );
        if (this.initReject) this.initReject(error);
        else this.fail(error);
      };
      this.worker.postMessage({ type: 'init' });
    }).catch((error) => {
      clearTimeout(this.initTimer);
      this.worker?.terminate();
      this.worker = null;
      this.readyPromise = null;
      throw error;
    });
    return this.readyPromise;
  }
  async start() {
    if (this.active || this.starting) return;
    const session = ++this.session;
    this.starting = true;
    this.buttons();
    this.mode.value = 'camera';
    this.onPause();
    this.status('Requesting camera permission…', 'loading');
    this.updateStartHint();
    try {
      if (!isSecureContext || !navigator.mediaDevices?.getUserMedia)
        throw new Error('Camera controls require HTTPS or localhost in a supported browser.');
      if (!window.Worker || !window.OffscreenCanvas || !window.createImageBitmap)
        throw new Error(
          'Motion controls need Web Workers, OffscreenCanvas, and ImageBitmap. Use current desktop Chrome or Edge.',
        );
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });
      if (session !== this.session) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      if (session !== this.session) return;
      this.status('Loading local body motion detector…', 'loading');
      await this.prepareWorker();
      if (session !== this.session) return;
      this.starting = false;
      this.active = true;
      this.inFlight = false;
      this.lastFrame = -1;
      this.lastSent = 0;
      for (const track of stream.getVideoTracks())
        track.onended = () => {
          if (this.active)
            this.fail(new Error('Camera disconnected. Reconnect it and press Start Camera.'));
        };
      this.buttons();
      this.calibrate();
      this.startFrames();
    } catch (error) {
      if (session === this.session) this.fail(error);
    }
  }
  calibrate() {
    if (!this.active) return;
    this.onPause();
    this.lastResult = null;
    this.missingSince = null;
    this.classifier.calibrate();
    this.startGesture.reset();
    this.updateStartHint();
    $('motion-position').textContent = 'Center';
    $('motion-action').textContent = 'Standing';
    this.status(
      'Stand normally in the center, with your head and hips visible. Hold still…',
      'active',
    );
  }
  startEligible() {
    return (
      this.active &&
      this.selected &&
      this.game.state === 'ready' &&
      this.canStart() &&
      this.lastResult?.ready &&
      this.lastResult?.detected &&
      this.lastResult.action === 'Standing'
    );
  }
  updateStartHint(progress = 0) {
    const hint = $('gesture-start-copy');
    if (!hint) return;
    const message = this.starting
      ? 'Getting the camera ready…'
      : !this.active
        ? 'Enable Camera / Motion to start with a raised hand.'
        : !this.lastResult?.detected
          ? 'Stand in view with your head, shoulders and wrists visible.'
          : !this.lastResult?.ready
            ? 'Stand in the center to finish calibration first.'
            : this.lastResult.action !== 'Standing'
              ? 'Stand normally, then raise either hand.'
              : !this.canStart()
                ? 'Your trail is still loading…'
                : this.startGesture.armed
                  ? 'Ready! Lower your raised hand below your shoulder to run.'
                  : progress > 0
                    ? 'Hand detected — hold above your head for 1 second…'
                    : 'Raise either hand above your head. Hold for 1 second.';
    setText(hint, message);
    setText($('gesture-camera-copy'), message);
    setValue($('gesture-start-progress'), progress);
    if (progress !== this.lastRing) {
      this.lastRing = progress;
      $('gesture-ring-fill')?.setAttribute?.('stroke-dashoffset', String(100 - progress * 100));
    }
  }
  receiveStart(data) {
    const age = performance.now() - data.timestamp;
    const enabled = !!this.startEligible() && age >= 0 && age < 500;
    const result = this.startGesture.update(data.landmarks, data.timestamp, enabled);
    this.updateStartHint(result.progress);
    if (result.start) this.onStart();
  }
  receive(landmarks, now = performance.now()) {
    const result = this.classifier.update(landmarks, now);
    this.lastResult = result;
    // The skeleton overlay is only visible while the motion panel is open.
    if ($('motion-panel').open !== false) this.draw(landmarks, result.thresholds);
    setValue($('calibration-progress'), result.progress);
    setText($('motion-position'), result.detected ? ['Left', 'Center', 'Right'][result.lane] : '—');
    setText($('motion-action'), result.detected ? result.action : '—');
    if (!result.detected) {
      this.missingSince ??= now;
      const lost = now - this.missingSince >= 900;
      this.status(
        lost
          ? 'Player Not Detected — step into the frame.'
          : 'Tracking briefly obscured — keep moving in view.',
        'active',
      );
      if (lost) this.onPause();
    } else if (!result.ready)
      this.status(
        `Calibrating · ${Math.round(result.progress * 100)}% · stand normally and hold still`,
        'active',
      );
    else {
      this.status('Motion detection active · ready to play', 'active');
      if (this.selected) applyMotion(this.game, result);
    }
    if (result.detected) this.missingSince = null;
    this.onResult(result, now);
  }
  startFrames() {
    this.useVideoFrames =
      typeof this.video.requestVideoFrameCallback === 'function' &&
      typeof this.video.cancelVideoFrameCallback === 'function';
    this.latestFrame = undefined;
    if (!this.useVideoFrames) {
      this.tick();
      return;
    }
    const session = this.session;
    const next = (now, metadata) => {
      if (!this.active || session !== this.session) return;
      this.latestFrame = metadata.mediaTime;
      this.videoCallback = this.video.requestVideoFrameCallback(next);
      this.captureFrame(now, this.latestFrame);
    };
    this.videoCallback = this.video.requestVideoFrameCallback(next);
  }
  tick() {
    if (!this.active) return;
    this.timer = setTimeout(() => this.tick(), 8);
    this.captureFrame(performance.now(), this.video.currentTime);
  }
  captureFrame(now, frame) {
    if (
      !this.active ||
      this.inFlight ||
      this.video.readyState < 2 ||
      !Number.isFinite(frame) ||
      frame === this.lastFrame ||
      (!this.useVideoFrames && now - this.lastSent < this.interval)
    )
      return;
    this.inFlight = true;
    this.lastFrame = frame;
    this.lastSent = now;
    const session = this.session;
    const capturedAt = performance.now();
    const ratio = this.video.videoHeight / this.video.videoWidth;
    const width = 320;
    createImageBitmap(this.video, { resizeWidth: width, resizeHeight: Math.round(width * ratio) })
      .then((bitmap) => {
        if (!this.active || session !== this.session) {
          bitmap.close();
          return;
        }
        this.frameTimer = setTimeout(
          () => this.fail(new Error('Motion detection stopped responding. Restart the camera.')),
          5000,
        );
        this.worker.postMessage({ type: 'frame', bitmap, timestamp: capturedAt, session }, [
          bitmap,
        ]);
      })
      .catch((error) => {
        if (session === this.session) this.fail(error);
      });
  }
  draw(points, t) {
    const ctx = this.context,
      w = this.canvas.width,
      h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    for (const [value, horizontal, color] of [
      [t.left, false, '#75c9ff'],
      [t.right, false, '#75c9ff'],
      [t.jump, true, '#9ee599'],
      [t.bend, true, '#ff9780'],
    ]) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(horizontal ? 0 : value * w, horizontal ? value * h : 0);
      ctx.lineTo(horizontal ? w : value * w, horizontal ? value * h : h);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = '#9ee599';
    ctx.fillText('JUMP', 5, Math.max(12, t.jump * h - 4));
    ctx.fillStyle = '#ff9780';
    ctx.fillText('BEND', 5, Math.min(h - 4, t.bend * h + 13));
    if (!points) return;
    const good = (p) => p && (p.visibility ?? 0) > 0.55;
    ctx.strokeStyle = '#ffdb79';
    ctx.lineWidth = 2;
    for (const [a, b] of CONNECTIONS) {
      if (!good(points[a]) || !good(points[b])) continue;
      ctx.beginPath();
      ctx.moveTo((1 - points[a].x) * w, points[a].y * h);
      ctx.lineTo((1 - points[b].x) * w, points[b].y * h);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff8dc';
    for (const p of points) {
      if (!good(p)) continue;
      ctx.beginPath();
      ctx.arc((1 - p.x) * w, p.y * h, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  canPlay() {
    if (!this.selected) return true;
    if (this.active && this.lastResult?.detected && this.lastResult?.ready) return true;
    $('motion-panel').open = true;
    this.status(
      this.active
        ? 'Stand in view and finish calibration before playing.'
        : 'Start Camera and calibrate, or choose Keyboard / Touch.',
      this.active ? 'active' : 'idle',
    );
    return false;
  }
  stop(message = 'Camera off · keyboard and touch controls available.') {
    const wasEnabled = this.active || this.starting;
    this.session++;
    this.active = false;
    this.starting = false;
    this.inFlight = false;
    clearTimeout(this.timer);
    clearTimeout(this.frameTimer);
    if (this.videoCallback !== undefined) {
      this.video.cancelVideoFrameCallback?.(this.videoCallback);
      this.videoCallback = undefined;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      this.stream = null;
    }
    this.video.pause();
    this.video.srcObject = null;
    this.mode.value = 'keyboard';
    this.lastResult = null;
    this.missingSince = null;
    this.classifier = new MotionClassifier();
    this.startGesture.reset();
    this.updateStartHint();
    $('motion-position').textContent = '—';
    $('motion-action').textContent = '—';
    $('calibration-progress').value = 0;
    this.draw(null, this.classifier.thresholds);
    this.status(message);
    this.buttons();
    if (wasEnabled) this.onPause();
  }
  fail(error) {
    this.stop();
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    this.status(cameraError(error), 'error');
  }
  dispose() {
    this.stop();
    clearTimeout(this.initTimer);
    this.worker?.postMessage({ type: 'dispose' });
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onPageHide);
  }
}

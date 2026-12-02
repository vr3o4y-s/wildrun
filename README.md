# Wildline — Forest Express

A browser-based, three-lane endless runner built with Three.js, playable with keyboard, touch or body movement through a webcam. No Unity installation or account is required to play.

## Run locally

From this folder:

```sh
npm install
npm run dev
```

Open the localhost URL printed in the terminal. Python 3 is needed for the local leaderboard and its tests. `npm run build` creates the deployable `dist/` folder. See [DEPLOY.md](DEPLOY.md) to put it online. Serve over HTTP; opening index.html directly from disk is not supported.

## Project structure

```
index.html          Page markup
src/
  main.js           Wires everything together and runs the frame loop
  game/             Rules, physics, calories, crash tips and encouragement (no rendering)
  graphics/         Materials, world, scenery, obstacles, runners and effects
  motion/           Webcam controls: camera, gesture detection, smoothing
  ui/               Online leaderboard panel
  audio/            Synthesised sound effects
  styles/           Stylesheets, loaded in the order listed in main.js
worker/             Cloudflare Worker: leaderboard API
drizzle/            Database migrations
public/             Models, audio and the self-hosted motion-tracking runtime
scripts/            Build step and local development database
tests/              Automated tests (npm test)
```

Run `npm run format` before committing to keep the code style consistent.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Switch lane | Left/right arrows or A/D | Swipe left/right |
| Jump | Up arrow or W | Swipe up |
| Slide / fast descent | Down arrow or S | Swipe down |
| Hoverboard | Space | Double-tap or board button |
| Pause | Escape or P | Switch tabs (no on-screen button) |

Run up wooden ramps onto train roofs, jump striped hurdles and mossy boulders, and slide under green hanging barriers. Coins add points. The track accelerates gradually to a capped speed. Each run starts with three hoverboards: each lasts 25 seconds and absorbs one crash. Pickups grant a coin magnet, jetpack, double score, or higher jumps. Personal best is saved in this browser. Music is opt-in. Switching tabs pauses the run.

## Assets

- Forest: supplied Tree_1/2/3, Bush_1, Rock_1/3, Log_1 and Grass_1 models, converted to GLB in `public/assets/`.
- Audio: Desert Dreams music and CoinSFX.
- Both runners, the grass field, railway, trains, obstacles, coins and power-ups are created in code.
- Motion tracking: see [public/motion/README.md](public/motion/README.md).

The supplied models and audio belong to their original creators and keep their own licences.

## Validation and scope

The renderer batches the forest and railway into instanced meshes, reuses obstacle views and geometry across runs, and limits dynamic shadows to the runner at 512px. Resolution starts at at most 1.25× and adapts to sustained frame rate. The lower-right FPS indicator shows the measured frame rate; rendering stops while hidden or paused. Scenery batching preserves model geometry, colors, and whole-object wrapping.

Local browser comparison at the same viewport recorded about 955 menu draw calls before optimization and 45 after (about 95% fewer). Both reached the test display's 120 FPS ceiling; this is evidence of reduced rendering work, not a guaranteed FPS increase on every device. During an optimized run, a sample recorded 196 draw calls with 130 allocated pooled views.

`npm test` checks generated safe lanes, jumping, sliding, ramps, train collisions, hoverboard protection, pickups, pause/restart, speed limits, and bounded world size. `npm run build` produces the static files and the leaderboard Worker.

## Camera / body motion controls

Open **Camera / Motion**, press **Start Camera**, and allow browser camera access. Stand centered with your head and hips visible (ideally your whole body), then hold still until calibration completes. Press **Let's Run** or **Continue**. Move left/right to choose an absolute lane, jump to jump, and bend down to slide. Return to standing before the next gesture. Use **Calibrate** after changing camera placement or distance.

The mirrored preview includes pose landmarks, lane boundaries, jump/bend thresholds, and live position/action readings. Brief tracking gaps do not pause or issue commands; continuous loss for 0.9 seconds pauses the game. Step back into view and press Continue. After calibration, visible shoulders can maintain tracking when hips or the head briefly leave view. Crouching keeps the runner low while detected; that hold expires automatically when tracking stops. Jump detection uses faster vertical smoothing and a corroborated body-rise shortcut for brief jumps. **Stop Camera**, choosing **Keyboard / Touch**, going Home, hiding the tab, or leaving the page stops camera capture. Collapsing the panel keeps tracking active. Keyboard/touch remains the default. The board button works with motion controls.

Requires HTTPS or localhost, camera permission, Web Workers, OffscreenCanvas, and ImageBitmap. Permission, missing/busy camera, model loading, and detector failures show actionable messages. Video is processed locally and is neither recorded nor uploaded. The initial model/runtime download adds about 21 MB; repeat starts reuse the detector during the page session.

`src/motion/motion-camera.js` owns camera/UI/cleanup, `src/motion/motion-classifier.js` smooths landmarks and calibrates relative thresholds, and `public/motion/pose-worker.js` runs MediaPipe Pose Landmarker Lite off the rendering thread. Detection targets at most 30 Hz, processes the latest frame as soon as the worker is free, and allows only one outstanding frame. GPU inference is warmed up before calibration, with CPU fallback when GPU initialization fails. Lane stabilization uses 50 ms rather than 140 ms. A 10-frame blank-input browser benchmark averaged 14 ms GPU versus 22 ms CPU; this is model processing time, not an end-to-end latency guarantee. It calls the same game inputs as keyboard/touch controls. Defaults match the supplied Python thresholds (0.3 jump, 0.7 bend, center ±0.15); calibration adjusts these to the player's standing position. Confidence checks, hysteresis, stable gestures, and neutral rearming limit false/repeated commands.

Tests cover mirrored lanes, jump/slide mapping, calibration, tracking loss, gesture cooldown, camera restart/reuse, permission cancellation/failure, and cleanup. A browser smoke test loaded the real worker/model and completed blank-frame inference. Actual webcam/body movement accuracy still needs testing with a person and allowed camera access; synthetic landmark tests do not establish real-world accuracy or device FPS.

`src/graphics/ninja-character.js` builds both runners (Guy and Girl) from simple shapes and animates them procedurally: a speed-matched run cycle, a front flip on full jumps, a low slide and a crash stumble. Tests check height, slide clearance under barriers and every animation.

## Online leaderboard

The home screen shows the top ten all-time best runs plus your own rank. Enter a runner name before playing. Completed runs submit automatically, and each name keeps its best score. A different name starts a new entry; case-only changes reuse the existing one. The list refreshes every 15 seconds and after each saved score. Scores are public.

There is no sign-in. The server gives each browser a random anonymous player ID in an HttpOnly cookie, so clearing cookies or switching browsers starts a new player. Player IDs are never included in leaderboard results.

`worker/index.js` is the Cloudflare Worker API and uses a D1 database bound as `DB`, with migrations in `drizzle/`. Server-issued runs, same-origin writes, elapsed-time plausibility checks and atomic best-score updates prevent accidental or replayed submissions; client-controlled gameplay is not cheat-proof.

`npm run dev` uses a separate SQLite database in the ignored `.local/` folder and one fixed development player. Network failures leave gameplay available and show save/retry feedback.

## Motion response tuning

Motion sampling uses `requestVideoFrameCallback` when available, with a timer fallback. While inference is busy, new frames replace the latest-frame marker; bitmap frames never build up in a queue. Stop/exit cancels pending video callbacks. The horizontal position uses a One Euro filter (minimum cutoff 4 Hz, beta 12, derivative cutoff 1 Hz, normalized coordinates). Vertical gesture filtering retains the tested fast smoother. See the [authors' algorithm and tuning guide](https://gery.casiez.net/1euro/) and [video-frame callback documentation](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback).

Lane travel is 32 world units/second (2.8 units per lane: about 88 ms, quantized by the physics step). Jump/slide blending is 45 ms and return-to-run blending 80 ms. Jump and crouch each trigger once until 120 ms of stable neutral posture rearms them; switching between distinct gestures does not incur the former shared 650 ms cooldown.

The real-worker browser smoke test processed 12 frames using native video callbacks and GPU, then successfully stopped the stream. It used a generated video rather than a person.

The read-only `window.wildline.snapshot().motion` diagnostic reports the processing backend, scheduler, model processing time, and sample-capture-to-result time. These timings exclude camera sensor/buffering, gesture confirmation across frames, rendering, and character travel. They are not total input latency.

## Raise-hand start and encouragement

Enable Camera / Motion and calibrate standing normally. On the home screen, raise either hand above your head and hold for one second until the gold ring fills. When prompted, lower that hand below your shoulder to start. Keep your head, shoulder, elbow and wrist visible, leaving space above your head in the frame. The regular start button remains available.

This uses the existing 320-pixel pose inference only; there is no extra finger model. A continuous one-second hold arms the start, followed by 200 ms of a confidently tracked lowered wrist. Low-confidence or missing landmarks, gaps over 350 ms, stale results, recalibration and leaving the home screen cancel confirmation. Lower the hand within six seconds or repeat the hold. Either arm works, but switching arms mid-hold restarts the timer. Starts remain disabled during play, pause and game over.

Short encouragement appears for moves, distance and coin milestones, and personal bests. Messages have an eight-second quiet interval, yield to power-up notifications, and clear on pause, Home, and game over.

## Runners and calorie estimate

Pick **Guy** or **Girl** on the home screen; both share the same moves. **Add body stats** (weight and height) to estimate calories burned in **Camera / Motion** mode. Keyboard and touch play is not counted. The estimate uses time spent jumping (8.0 MET), crouching (5.0), side-stepping between lanes (3.5) and standing still (1.3), from the Compendium of Physical Activities. Each MET value is multiplied by your resting energy use from the Mifflin–St Jeor equation: kcal/min = MET × resting kcal per day / 1440. The runner choice sets the male/female term, and a reference age of 25 is used. It is an estimate, not a medical measurement. Weight and height are stored only in this browser and are never sent. Each run's calorie estimate is sent with the score, and the leaderboard shows each player's running calorie total. The server rejects totals above 30 kcal per minute of play.

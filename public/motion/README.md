# MediaPipe runtime and pose model

Runtime: @mediapipe/tasks-vision 1.2.2, from the npm package (Google, Apache-2.0).
Copied files: vision_bundle.js, wasm/vision_wasm_internal.js, wasm/vision_wasm_internal.wasm.

Model: Google MediaPipe Pose Landmarker Lite (float16, version 1).
Source: https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
Documentation: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
MediaPipe source/license: https://github.com/google-ai-edge/mediapipe

Files are self-hosted so no webcam frames or landmarks need to leave the browser.
pose-worker.js is application code, not a vendor file.

Raise-hand start uses the existing pose landmarks (head, shoulders, elbows and wrists). No separate hand or finger model is loaded.

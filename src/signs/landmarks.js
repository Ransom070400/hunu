/**
 * MediaPipe hand (and optional shoulder) landmarks on a <video>, in the
 * browser. Frames never leave the device; only the models are downloaded.
 *
 * detect() returns a raw frame for features.js:
 *   { h: [slot0, slot1], s: [lx, ly, rx, ry] | null }
 * slot0 = MediaPipe "Right" hand, slot1 = "Left" (labels assume a mirrored
 * selfie image; on an unmirrored camera they are swapped, but consistently,
 * which is all the classifier needs).
 */
import { FilesetResolver, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";

const VERSION = "1.2.3"; // keep in sync with package.json
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
// Pose can "invent" shoulders from a lone forearm; only trust confident ones.
const MIN_SHOULDER_VISIBILITY = 0.5;

async function create(Task, fileset, options) {
  try {
    return await Task.createFromOptions(fileset, { ...options, baseOptions: { ...options.baseOptions, delegate: "GPU" } });
  } catch (err) {
    console.warn("[hunu] GPU landmarks failed, using CPU", err);
    return Task.createFromOptions(fileset, { ...options, baseOptions: { ...options.baseOptions, delegate: "CPU" } });
  }
}

/**
 * @param {{ pose?: boolean, onWarn?: (msg: string) => void }} opts
 */
export async function createLandmarker({ pose = true, onWarn = () => {} } = {}) {
  let fileset;
  try {
    fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  } catch (err) {
    throw new Error("Could not load hand tracking. Check the internet connection and reload.", { cause: err });
  }

  const hands = await create(HandLandmarker, fileset, {
    baseOptions: { modelAssetPath: HAND_MODEL },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  }).catch((err) => {
    throw new Error("Could not start hand tracking: " + (err?.message ?? err), { cause: err });
  });

  let body = null;
  if (pose) {
    try {
      body = await create(PoseLandmarker, fileset, {
        baseOptions: { modelAssetPath: POSE_MODEL },
        runningMode: "VIDEO",
        numPoses: 1,
      });
    } catch (err) {
      console.warn("[hunu] pose unavailable", err);
      onWarn("Shoulder tracking is off, so sign position is measured from the frame centre.");
    }
  }

  let lastTs = -1;
  let last = { hands: null, pose: null };

  return {
    hasPose: !!body,
    /** Latest MediaPipe results, for drawing. */
    get last() {
      return last;
    },
    /** @returns {{h, s}|null} null if the video has no frame yet */
    detect(video, nowMs) {
      if (!video.videoWidth || video.readyState < 2) return null;
      const ts = Math.max(lastTs + 1, Math.round(nowMs)); // must strictly increase
      lastTs = ts;
      const hr = hands.detectForVideo(video, ts);
      const pr = body ? body.detectForVideo(video, ts) : null;
      last = { hands: hr, pose: pr };
      return toFrame(hr, pr);
    },
    close() {
      hands.close();
      body?.close();
    },
  };
}

const flat = (lms) => lms.flatMap((p) => [p.x, p.y]);

/** Convert MediaPipe results into a raw frame with stable hand slots. */
export function toFrame(handResult, poseResult) {
  const slots = [null, null];
  const found = (handResult?.landmarks ?? []).map((lms, i) => ({
    label: handResult.handedness?.[i]?.[0]?.categoryName ?? "Right",
    pts: flat(lms),
  }));
  if (found.length === 2 && found[0].label === found[1].label) {
    // Both got the same label: decide by image position instead.
    found.sort((a, b) => a.pts[0] - b.pts[0]);
    slots[0] = found[0].pts;
    slots[1] = found[1].pts;
  } else {
    for (const f of found) slots[f.label === "Left" ? 1 : 0] = f.pts;
  }
  const p = poseResult?.landmarks?.[0];
  const ok = (lm) => lm && (lm.visibility === undefined || lm.visibility >= MIN_SHOULDER_VISIBILITY);
  const s = p && ok(p[LEFT_SHOULDER]) && ok(p[RIGHT_SHOULDER])
    ? [p[LEFT_SHOULDER].x, p[LEFT_SHOULDER].y, p[RIGHT_SHOULDER].x, p[RIGHT_SHOULDER].y]
    : null;
  return { h: slots, s };
}

/** Draw hands (and shoulders) on a canvas sized to the video. */
export function drawLandmarks(canvas, video, last, { recording = false } = {}) {
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const W = canvas.width, H = canvas.height;
  const color = recording ? "#ff5c5c" : "#ffcc33";
  ctx.lineWidth = Math.max(2, W / 320);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  for (const lms of last.hands?.landmarks ?? []) {
    ctx.beginPath();
    for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
      ctx.moveTo(lms[start].x * W, lms[start].y * H);
      ctx.lineTo(lms[end].x * W, lms[end].y * H);
    }
    ctx.stroke();
    for (const p of lms) {
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, ctx.lineWidth * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const p = last.pose?.landmarks?.[0];
  if (p) {
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.moveTo(p[LEFT_SHOULDER].x * W, p[LEFT_SHOULDER].y * H);
    ctx.lineTo(p[RIGHT_SHOULDER].x * W, p[RIGHT_SHOULDER].y * H);
    ctx.stroke();
  }
}

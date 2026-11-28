/**
 * Live sign loop: video frame -> landmarks -> overlay -> segmenter -> events.
 * Who handles a finished sample (teach or recognize) is up to the caller.
 */
import { createLandmarker, drawLandmarks } from "./signs/landmarks.js";
import { SignSegmenter, hasHands } from "./signs/segment.js";
import { compactSample } from "./signs/teach.js";

const MIN_FRAME_MS = 30;     // cap processing at ~33 fps
const WATCH_HOLD_MS = 800;   // hands seen this recently = "watching"

/**
 * @param {object} p
 * @param {object} p.ui
 * @param {HTMLVideoElement} p.video
 * @param {object} p.turn                       turn-taking controller
 * @param {(sample) => void} p.onSample         a finished, compacted sample
 * @param {() => void} [p.onStart]
 * @param {() => void} [p.onDiscard]
 * @param {(msg: string) => void} p.onWarn
 */
export async function createSigner({ ui, video, turn, onSample, onStart = () => {}, onDiscard = () => {}, onWarn }) {
  const usePose = new URLSearchParams(location.search).get("pose") !== "0";
  ui.signEngine.textContent = "Loading hand tracking...";
  const lm = await createLandmarker({ pose: usePose, onWarn });
  ui.signEngine.textContent = lm.hasPose ? "Hands + shoulders" : "Hands";

  const aspect = () => (video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3);
  const seg = new SignSegmenter({ aspect: aspect() });
  let recording = false;
  let lastHandsAt = -Infinity;
  let lastFrameAt = -Infinity;
  let running = true;
  let failures = 0;

  const step = (now) => {
    if (!running) return;
    if (now - lastFrameAt >= MIN_FRAME_MS) {
      lastFrameAt = now;
      try {
        const frame = lm.detect(video, now);
        failures = 0;
        if (frame) handle(frame, now);
      } catch (err) {
        if (++failures === 5) onWarn("Hand tracking stopped working: " + (err?.message ?? err));
      }
    }
    schedule();
  };

  const schedule = () => {
    if (!running) return;
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => step(performance.now()));
    else requestAnimationFrame(step);
  };

  function handle(frame, now) {
    seg.aspect = aspect();
    drawLandmarks(ui.overlay, video, lm.last, { recording });
    if (hasHands(frame)) lastHandsAt = now;
    turn.setWatching(now - lastHandsAt < WATCH_HOLD_MS);

    const ev = seg.push(frame, now);
    if (!ev) return;
    if (ev.type === "start") {
      recording = true;
      ui.signBadge.hidden = false;
      onStart();
    } else {
      recording = false;
      ui.signBadge.hidden = true;
      if (ev.type === "end") onSample(compactSample(ev.frames, aspect()));
      else onDiscard(ev.reason);
    }
  }

  schedule();

  return {
    /** Drop a sample in progress (e.g. when switching teach mode). */
    reset() {
      seg.reset();
      recording = false;
      ui.signBadge.hidden = true;
    },
    stop() {
      running = false;
      turn.setWatching(false);
      lm.close();
    },
  };
}

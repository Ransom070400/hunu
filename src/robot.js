/**
 * Device layer: Reachy Mini (through the host shell) or the local webcam.
 *
 * Both connect functions resolve to the same shape:
 *   {
 *     kind: "robot" | "webcam",
 *     reachy,            // ReachyMini SDK instance, or null for webcam
 *     audioTrack(),      // current mic MediaStreamTrack, or null
 *     doa(),             // { angle, speech_detected } from the mic array, or null
 *     addCleanup(fn),    // run fn on leave, BEFORE the robot returns to rest
 *     dispose(),
 *   }
 * and report progress / problems through `onStatus(state, label, detail?)`
 * where state is "busy" | "ok" | "error" | "warn".
 *
 * Errors thrown here carry a human readable `message` meant for the screen.
 */
import { connectToHost } from "@pollen-robotics/reachy-mini-sdk/host/embed";
import { safelyReturnToPose } from "@pollen-robotics/reachy-mini-sdk/animation";

const VIDEO_TIMEOUT_MS = 8000;

/** Connect to Reachy through the host shell and show its camera in `video`. */
export async function connectRobot({ video, onStatus }) {
  onStatus("busy", "Connecting to Reachy...");

  let handle;
  try {
    handle = await connectToHost();
  } catch (err) {
    // Tell the host so it can show its own error view too.
    window.parent?.postMessage(
      { source: "reachy-mini", type: "embed:error", version: 1, message: String(err), fatal: true },
      window.location.origin,
    );
    throw friendly(err, "Could not connect to Reachy. Go back to the robot list and try again.");
  }

  const { reachy, media } = handle;
  // Robot audio stays muted on this device: the Deaf user reads captions,
  // and playing the robot mic here would echo. The track itself stays live.
  reachy.setAudioMuted(true);

  let detachVideo = () => {};
  try {
    detachVideo = media.attachVideo(video);
  } catch (err) {
    onStatus("warn", "Connected", "Reachy connected but its camera could not be shown: " + errText(err));
  }

  const listeners = [];
  const on = (type, fn) => {
    reachy.addEventListener(type, fn);
    listeners.push(() => reachy.removeEventListener(type, fn));
  };
  on("sessionReconnecting", () => onStatus("busy", "Reconnecting..."));
  on("sessionReconnected", () => onStatus("ok", "Connected"));
  on("sessionStopped", () => onStatus("error", "Session ended", "The robot session ended. Use the top bar to reconnect."));
  on("disconnected", () => onStatus("error", "Disconnected", "Lost the connection to Reachy. Check its Wi-Fi, then reconnect from the top bar."));
  on("error", (e) =>
    onStatus("warn", "Connected", `Reachy reported a ${e.detail?.source ?? ""} problem: ${errText(e.detail?.error)}`),
  );

  // Fast state push (~30 Hz) so direction of arrival is fresh for captions and turning.
  let poseSubscribed = false;
  try {
    poseSubscribed = reachy.subscribePose();
  } catch (err) {
    console.warn("[hunu] subscribePose failed", err);
  }

  const stopWatch = watchVideo(video, () =>
    onStatus("warn", "Connected", "No video from Reachy yet. Check that its camera is not used by another app."),
  );

  const dispose = () => {
    stopWatch();
    listeners.forEach((off) => off());
    if (poseSubscribed) {
      try { reachy.unsubscribePose(); } catch { /* channel may be closed */ }
    }
    detachVideo();
  };

  // App loops (head turning...) must stop before the return-to-rest move,
  // or their next command would fight it.
  const cleanups = [];
  handle.onLeave(() => {
    for (const fn of cleanups.splice(0)) {
      try { fn(); } catch (err) { console.warn("[hunu] cleanup failed", err); }
    }
    safelyReturnToPose(reachy);
    dispose();
  });

  onStatus("ok", "Connected");
  return {
    kind: "robot",
    reachy,
    handle,
    audioTrack: () => reachy.robotAudioTrack ?? media.robotStream?.getAudioTracks()[0] ?? null,
    doa: () => reachy.robotState?.doa ?? null,
    addCleanup: (fn) => cleanups.push(fn),
    dispose,
  };
}

/** Use this device's camera and mic. Falls back to camera only if the mic fails. */
export async function connectWebcam({ video, onStatus }) {
  onStatus("busy", "Starting camera...");
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("The camera needs a secure page. Open Hụnụ over https or on localhost.");
  }

  const videoConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" };
  const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

  let stream;
  let micProblem = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: audioConstraints });
  } catch (err) {
    // Maybe only the mic is missing or blocked: retry with camera alone.
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
      micProblem = err;
    } catch (err2) {
      throw friendly(err2, mediaErrorText(err2, "camera"));
    }
  }

  video.srcObject = stream;
  try {
    await video.play();
  } catch {
    // Autoplay of a muted inline video should not fail; if it does the
    // element still shows frames once the user interacts.
  }

  if (micProblem) {
    onStatus("warn", "Camera only", mediaErrorText(micProblem, "microphone") + " Captions are off.");
  } else {
    onStatus("ok", "Camera on");
  }

  const dispose = () => {
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  window.addEventListener("pagehide", dispose, { once: true });

  return {
    kind: "webcam",
    reachy: null,
    audioTrack: () => stream.getAudioTracks()[0] ?? null,
    doa: () => null,
    addCleanup: (fn) => window.addEventListener("pagehide", fn, { once: true }),
    dispose,
  };
}

/** Call `onStall` if the video shows no frames within the timeout. */
function watchVideo(video, onStall) {
  const timer = setTimeout(() => {
    if (!video.videoWidth) onStall();
  }, VIDEO_TIMEOUT_MS);
  return () => clearTimeout(timer);
}

export function mediaErrorText(err, what) {
  switch (err?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return `Access to the ${what} was blocked. Allow it in the browser address bar, then reload.`;
    case "NotFoundError":
    case "OverconstrainedError":
      return `No ${what} was found on this device.`;
    case "NotReadableError":
    case "AbortError":
      return `The ${what} is busy. Close other apps or tabs that use it, then reload.`;
    default:
      return `Could not start the ${what}: ${errText(err)}`;
  }
}

function friendly(cause, message) {
  const e = new Error(message);
  e.cause = cause;
  return e;
}

function errText(err) {
  if (!err) return "unknown error";
  if (typeof err === "string") return err;
  return err.message || err.reason || err.name || String(err);
}

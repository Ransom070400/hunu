/**
 * Hụnụ app entry (the guide's "embed" role). Booted by dispatch.js with
 * mode "robot" (inside the host iframe) or "webcam" (no robot).
 */
import "./ui.css";
import { renderShell, setConnection, showMessage, clearMessage, setVideoNote } from "./ui.js";
import { connectRobot, connectWebcam } from "./robot.js";
import { createCaptions } from "./captions.js";

const MODE_LABEL = { robot: "Reachy Mini", webcam: "Webcam fallback" };

export async function start({ mode }) {
  const ui = renderShell(document.getElementById("root"));
  ui.source.textContent = MODE_LABEL[mode] ?? mode;
  ui.videoWrap.classList.toggle("mirror", mode === "webcam");

  ui.video.addEventListener("loadeddata", () => setVideoNote(ui, ""));
  ui.video.addEventListener("emptied", () => setVideoNote(ui, "Waiting for video..."));

  const onStatus = (state, label, detail) => {
    setConnection(ui, state === "warn" ? "ok" : state, label);
    if (detail) showMessage(ui, detail);
    else if (state === "ok") clearMessage(ui);
  };

  let device;
  try {
    device = mode === "robot"
      ? await connectRobot({ video: ui.video, onStatus })
      : await connectWebcam({ video: ui.video, onStatus });
  } catch (err) {
    console.error("[hunu] connect failed", err);
    setConnection(ui, "error", "Not connected");
    setVideoNote(ui, "No video");
    showMessage(ui, err.message, mode === "robot"
      ? { label: "Use this device's camera", run: () => window.top.location.assign("/?webcam=1") }
      : { label: "Try again", run: () => location.reload() });
    return { ui, device: null };
  }

  console.info("[hunu] ready", { mode, hasAudio: !!device.audioTrack() });

  const captions = createCaptions({ ui, device, showMessage: (t, a, tone) => showMessage(ui, t, a, tone),
    clearMessage: () => clearMessage(ui),
  });
  captions.start();
  device.handle?.onLeave(() => captions.stop());
  window.addEventListener("pagehide", () => captions.stop(), { once: true });

  return { ui, device, captions };
}

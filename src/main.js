/**
 * Hụnụ app entry (the guide's "embed" role). Booted by dispatch.js with
 * mode "robot" (inside the host iframe) or "webcam" (no robot).
 */
import "./ui.css";
import { renderShell, setConnection, showMessage, clearMessage, setVideoNote, setMode } from "./ui.js";
import { connectRobot, connectWebcam } from "./robot.js";
import { createCaptions } from "./captions.js";
import { createTurnTaking } from "./turn.js";
import { PhraseStore } from "./signs/teach.js";
import { createSigner } from "./signer.js";
import { createRecognizeView } from "./recognize-ui.js";
import { createTeachView } from "./teach-ui.js";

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

  const turn = createTurnTaking({
    reachy: device.reachy,
    doa: device.doa,
    onMode: (m) => setMode(ui, m),
    onWarn: (t) => showMessage(ui, t),
  });
  device.addCleanup(() => turn.stop());
  turn.start();
  setupFlipButton(ui, turn, device);

  const captions = createCaptions({
    ui,
    device,
    onSpeech: () => turn.noteSpeech(),
    showMessage: (t, a, tone) => showMessage(ui, t, a, tone),
    clearMessage: () => clearMessage(ui),
  });
  captions.start();
  device.handle?.onLeave(() => captions.stop());
  window.addEventListener("pagehide", () => captions.stop(), { once: true });

  const signs = await startSigns({ ui, device, turn });

  return { ui, device, captions, turn, signs };
}

/** Teach + recognize: phrase store, views and the live sign loop. */
async function startSigns({ ui, device, turn }) {
  const store = new PhraseStore();
  const loadErr = store.load();
  if (loadErr) showMessage(ui, loadErr);

  const recognize = createRecognizeView({
    ui,
    store,
    // M5 will speak the phrase here.
    onConfirm: () => turn.wiggle(),
  });

  let signer = null;
  const teach = createTeachView({
    ui,
    store,
    showMessage: (t, a, tone) => showMessage(ui, t, a, tone),
    onToggle: (open) => {
      signer?.reset();
      if (!open) recognize.clear(store.totalSamples ? undefined : "Teach some phrases first: press Teach.");
    },
  });
  if (!store.totalSamples) recognize.clear("Teach some phrases first: press Teach.");

  try {
    signer = await createSigner({
      ui,
      video: ui.video,
      turn,
      onSample: (s) => teach.handleSample(s) || recognize.handleSample(s),
      onStart: () => teach.handleStart(),
      onDiscard: () => teach.handleDiscard(),
      onWarn: (t) => showMessage(ui, t),
    });
    device.addCleanup(() => signer.stop());
  } catch (err) {
    console.error("[hunu] sign tracking failed", err);
    ui.signEngine.textContent = "Hand tracking off";
    showMessage(ui, err.message, { label: "Reload", run: () => location.reload() });
  }
  return { store, teach, recognize, signer };
}

/** Robot only: lets the user fix the turn direction if the head turns away. */
function setupFlipButton(ui, turn, device) {
  if (!device.reachy) return;
  const sync = () => ui.flip.setAttribute("aria-pressed", String(turn.flip));
  ui.flip.hidden = false;
  sync();
  ui.flip.addEventListener("click", () => {
    turn.setFlip(!turn.flip);
    sync();
    showMessage(ui, turn.flip ? "Turning direction flipped." : "Turning direction back to default.", null, "info");
  });
}

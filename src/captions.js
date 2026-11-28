/**
 * Live captions: picks a speech-to-text engine, feeds it the mic track and
 * renders interim (grey) and final (full contrast) lines, newest at the bottom.
 *
 * Engines, in "auto" order (both private):
 *   1. Chrome on-device SpeechRecognition on the track (fast)
 *   2. Whisper tiny.en in a Web Worker (works in more browsers)
 * Opt-in only: Google cloud SpeechRecognition (audio leaves the device).
 */
import { startWebSpeech, webSpeechSupportsTrack, localSpeechStatus, installLocalSpeech } from "./asr/webspeech.js";

export const LANG = "en-US";
const MAX_LINES = 60;
const PREF_KEY = "hunu.captionEngine";
const PRIVATE_TEXT = "Private by design: video and audio never leave this browser. Only the sign samples you record are stored, on this device.";
const CLOUD_TEXT = "Cloud captions are on: speech audio is sent to Google for recognition. Video never leaves this browser.";

/** Renders caption lines into the captions element. */
export class CaptionView {
  constructor(el) {
    this.el = el;
    this.interimEl = null;
  }

  _clearEmpty() {
    this.el.querySelector(".empty")?.remove();
  }

  interim(text) {
    if (!text) {
      this.interimEl?.remove();
      this.interimEl = null;
      return;
    }
    this._clearEmpty();
    if (!this.interimEl) {
      this.interimEl = document.createElement("p");
      this.interimEl.className = "interim";
      this.interimEl.setAttribute("aria-hidden", "true"); // screen readers get finals only
      this.el.appendChild(this.interimEl);
    }
    this.interimEl.textContent = text;
    this._scroll();
  }

  final(text) {
    this._clearEmpty();
    const p = document.createElement("p");
    p.textContent = text;
    if (this.interimEl) this.el.insertBefore(p, this.interimEl);
    else this.el.appendChild(p);
    while (this.el.querySelectorAll("p:not(.interim)").length > MAX_LINES) {
      this.el.querySelector("p:not(.interim)").remove();
    }
    this._scroll();
  }

  _scroll() {
    this.el.scrollTop = this.el.scrollHeight;
  }
}

function loadPref() {
  try {
    return localStorage.getItem(PREF_KEY) || "auto";
  } catch {
    return "auto";
  }
}

function savePref(v) {
  try {
    localStorage.setItem(PREF_KEY, v);
  } catch {
    // storage blocked: the choice just will not be remembered
  }
}

/**
 * @param {object} p
 * @param {object} p.ui        handles from renderShell
 * @param {object} p.device    from robot.js
 * @param {(text, action?, tone?) => void} p.showMessage
 * @param {() => void} p.clearMessage
 * @param {() => void} [p.onSpeech]  called whenever speech text arrives
 */
export function createCaptions({ ui, device, showMessage, clearMessage, onSpeech = () => {} }) {
  const view = new CaptionView(ui.captions);
  const onInterim = (t) => {
    if (t) onSpeech();
    view.interim(t);
  };
  const onFinal = (t) => {
    onSpeech();
    view.final(t);
  };
  let engine = null;
  let generation = 0; // guards against races when switching engines

  const setEngineLabel = (t) => (ui.engine.textContent = t);
  const setPrivacy = (cloud) => {
    ui.privacy.textContent = cloud ? CLOUD_TEXT : PRIVATE_TEXT;
    ui.privacy.classList.toggle("warn", cloud);
  };

  const speechHint = () => {
    const d = device.doa();
    return d ? !!d.speech_detected : null;
  };

  const stop = () => {
    generation++;
    engine?.stop();
    engine = null;
    view.interim("");
  };

  async function waitForTrack(timeoutMs = 10000) {
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs) {
      const t = device.audioTrack();
      if (t && t.readyState === "live") return t;
      await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  }

  async function runWhisper(gen, track) {
    const { startWhisper } = await import("./asr/whisper.js");
    const e = await startWhisper({
      track,
      speechHint,
      onInterim,
      onFinal,
      onState: (state, detail) => {
        if (gen !== generation) return;
        if (state === "needs-gesture") {
          setEngineLabel("Whisper paused");
          showMessage("Tap to start captions (the browser needs a tap before it can listen).", {
            label: "Start captions",
            run: () => e?.resume(),
          }, "info");
        } else {
          setEngineLabel(detail ?? "");
        }
      },
    });
    if (gen !== generation) return e.stop();
    engine = e;
  }

  function runWebSpeech(gen, track, local) {
    engine = startWebSpeech({
      track,
      lang: LANG,
      local,
      onInterim,
      onFinal,
      onError: (msg, fatal) => {
        if (gen !== generation) return;
        if (fatal && local) {
          showMessage(msg + " Switching to Whisper.");
          stop();
          const g = generation;
          setPrivacy(false);
          runWhisper(g, track).catch((err) => fail(g, err));
        } else {
          showMessage(msg);
        }
      },
    });
    setEngineLabel(local ? "On-device (Chrome)" : "Google cloud");
  }

  function fail(gen, err) {
    if (gen !== generation) return;
    console.error("[hunu] captions failed", err);
    setEngineLabel("Captions off");
    showMessage(`Captions could not start: ${err?.message ?? err}`, { label: "Retry", run: () => start(ui.engineSelect.value) });
  }

  async function start(choice) {
    stop();
    const gen = generation;
    clearMessage();
    ui.engineSelect.value = choice;
    setPrivacy(choice === "cloud");
    setEngineLabel("Starting captions...");

    const track = await waitForTrack();
    if (gen !== generation) return;
    if (!track) {
      setEngineLabel("Captions off");
      showMessage(device.kind === "robot"
        ? "No audio from Reachy's microphone. Check that the robot mic is not muted, then reconnect."
        : "No microphone, so captions are off. Allow the microphone and reload.");
      return;
    }

    try {
      if (choice === "cloud" || choice === "local") {
        if (!webSpeechSupportsTrack()) {
          throw new Error("This browser cannot run speech recognition on a robot microphone. Use Chrome 139 or newer, or pick Whisper.");
        }
        if (choice === "local") {
          const st = await localSpeechStatus(LANG);
          if (st !== "available") {
            throw new Error(st === "unavailable"
              ? "On-device captions are not available in this browser. Pick Whisper."
              : "Chrome's on-device speech model is not downloaded yet. Pick Auto to download it.");
          }
        }
        runWebSpeech(gen, track, choice === "local");
        savePref(choice);
        return;
      }

      if (choice === "auto") {
        const st = await localSpeechStatus(LANG);
        if (gen !== generation) return;
        if (st === "available") {
          runWebSpeech(gen, track, true);
          savePref(choice);
          return;
        }
        if (st === "downloadable" || st === "downloading") {
          showMessage("Captions use Whisper for now. Chrome can download a faster on-device model.", {
            label: "Download faster captions",
            run: async () => {
              setEngineLabel("Downloading on-device model...");
              const ok = await installLocalSpeech(LANG);
              if (ok) start("auto");
              else showMessage("The download did not finish. Whisper captions stay on.");
            },
          }, "info");
        }
      }
      await runWhisper(gen, track);
      if (gen === generation) savePref(choice);
    } catch (err) {
      fail(gen, err);
    }
  }

  ui.engineSelect.addEventListener("change", () => start(ui.engineSelect.value));

  return {
    view,
    start: () => start(loadPref()),
    stop,
  };
}

/**
 * Recognition view: shows "I understood: PHRASE" with ✓ / ✗, or
 * "Not sure, please sign again". Never guesses silently.
 */
import { sampleFeatures } from "./signs/features.js";
import { classify } from "./signs/knn.js";

const IDLE_TEXT = "Sign a phrase you taught.";
const DEBUG = new URLSearchParams(location.search).get("debug") === "1";

/**
 * @param {object} p
 * @param {object} p.ui
 * @param {object} p.store            PhraseStore
 * @param {(label: string) => void} p.onConfirm   ✓ pressed
 * @param {(label: string) => void} [p.onDismiss] ✗ pressed
 */
export function createRecognizeView({ ui, store, onConfirm, onDismiss = () => {} }) {
  let pending = null;

  const setText = (html) => (ui.recognized.innerHTML = html);
  const muted = (t) => `<span class="muted">${escapeHtml(t)}</span>`;
  const setPending = (label) => {
    pending = label;
    ui.yes.disabled = ui.no.disabled = !label;
  };

  function handleSample(sample) {
    if (store.totalSamples === 0) {
      setPending(null);
      setText(muted("Teach some phrases first: press Teach."));
      return;
    }
    let r;
    try {
      r = classify(store.model(), sampleFeatures(sample));
    } catch (err) {
      console.error("[hunu] classify failed", err);
      setPending(null);
      setText(muted("Something went wrong reading that sign. Please sign again."));
      return;
    }
    if (DEBUG) console.info("[hunu] sign " + JSON.stringify({ label: r.label, reason: r.reason, d: +r.distance.toFixed(3), thr: r.threshold && +r.threshold.toFixed(3), votes: r.votes }));
    if (r.label) {
      setPending(r.label);
      setText(`I understood: <strong>${escapeHtml(r.label)}</strong>`);
    } else {
      setPending(null);
      const hint = r.reason === "not-enough-data" ? " (teach at least 2 samples)" : "";
      setText(`Not sure, please sign again${hint}`);
    }
  }

  function clear(text = IDLE_TEXT) {
    setPending(null);
    setText(muted(text));
  }

  function confirm() {
    if (!pending) return;
    const label = pending;
    clear();
    onConfirm(label);
  }

  function dismiss() {
    if (!pending) return;
    const label = pending;
    clear("Discarded. Sign again.");
    onDismiss(label);
  }

  ui.yes.addEventListener("click", confirm);
  ui.no.addEventListener("click", dismiss);
  document.addEventListener("keydown", (e) => {
    if (!pending || ui.recognizeView.hidden) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === "y" || e.key === "Y" || e.key === "Enter") {
      e.preventDefault();
      confirm();
    } else if (e.key === "n" || e.key === "N" || e.key === "Escape") {
      e.preventDefault();
      dismiss();
    }
  });

  return { handleSample, clear };
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

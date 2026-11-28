/**
 * Teach view: type a phrase, press Record, sign it 5 times. Lists taught
 * phrases, runs a leave-one-out self-check, and exports / imports JSON.
 */
import { cleanLabel, SAMPLES_PER_PHRASE } from "./signs/teach.js";
import { leaveOneOut } from "./signs/knn.js";
import { escapeHtml } from "./recognize-ui.js";

/**
 * @param {object} p
 * @param {object} p.ui
 * @param {object} p.store           PhraseStore
 * @param {(t, action?, tone?) => void} p.showMessage
 * @param {(open: boolean) => void} p.onToggle   teach view opened / closed
 */
export function createTeachView({ ui, store, showMessage, onToggle }) {
  let open = false;
  let target = null; // label being recorded
  let got = 0;
  let need = SAMPLES_PER_PHRASE;
  let selfcheckTimer = null;

  const status = (t) => (ui.teachStatus.textContent = t);

  function persist() {
    const err = store.save();
    if (err) showMessage(err);
  }

  function setOpen(v) {
    open = v;
    stopRecording();
    ui.teachView.hidden = !open;
    ui.recognizeView.hidden = open;
    ui.teachToggle.setAttribute("aria-pressed", String(open));
    ui.teachToggle.textContent = open ? "Done" : "Teach";
    if (open) {
      render();
      ui.phraseInput.focus();
    }
    onToggle(open);
  }

  function startRecording(label) {
    target = label;
    got = 0;
    ui.phraseInput.disabled = true;
    ui.recordBtn.textContent = "Stop";
    ui.recordBtn.dataset.recording = "true";
    status(`Sign ${label} now (1 of ${need}).`);
  }

  function stopRecording(message) {
    if (!target) return;
    target = null;
    ui.phraseInput.disabled = false;
    ui.recordBtn.textContent = "Record 5";
    ui.recordBtn.dataset.recording = "false";
    if (message) status(message);
  }

  function render() {
    const labels = store.labels();
    ui.phraseList.innerHTML = labels.length
      ? labels
          .map((l) => `<li data-label="${escapeHtml(l)}">
              <span class="label">${escapeHtml(l)}</span>
              <span class="count">${store.count(l)} samples</span>
              <span class="weak" data-weak></span>
              <button type="button" data-act="undo" aria-label="Remove last sample of ${escapeHtml(l)}">Undo last</button>
              <button type="button" data-act="delete" aria-label="Delete ${escapeHtml(l)}">Delete</button>
            </li>`)
          .join("")
      : `<li><span class="count">No phrases yet.</span></li>`;
    scheduleSelfcheck();
  }

  // Leave-one-out can take a moment with many samples; run it off the click.
  function scheduleSelfcheck() {
    clearTimeout(selfcheckTimer);
    ui.selfcheck.textContent = "";
    if (store.labels().length < 2 || store.totalSamples < 4) {
      ui.selfcheck.textContent = store.totalSamples ? "Self-check needs 2 or more phrases." : "";
      return;
    }
    ui.selfcheck.textContent = "Checking...";
    selfcheckTimer = setTimeout(() => {
      const r = leaveOneOut(store.model());
      ui.selfcheck.textContent = `Self-check: ${r.correct} of ${r.total} recognized` + (r.wrong ? `, ${r.wrong} confused` : "");
      for (const li of ui.phraseList.querySelectorAll("li[data-label]")) {
        const p = r.perLabel[li.dataset.label];
        const weak = p && p.total >= 2 && p.correct / p.total < 0.6;
        li.querySelector("[data-weak]").textContent = weak ? `weak (${p.correct}/${p.total}), record more` : "";
      }
    }, 50);
  }

  /** Called by the sign loop with a finished sample. Returns true if used. */
  function handleSample(sample) {
    if (!open) return false;
    if (!target) {
      status("Press Record first, then sign.");
      return true;
    }
    try {
      store.add(target, sample);
    } catch (err) {
      status(err.message);
      return true;
    }
    got++;
    if (got >= need) {
      const label = target;
      persist();
      stopRecording(`${label} learned (${store.count(label)} samples). Type the next phrase.`);
      ui.phraseInput.value = "";
      render();
      ui.phraseInput.focus();
    } else {
      status(`Got it. Sign ${target} again (${got + 1} of ${need}).`);
    }
    return true;
  }

  function handleStart() {
    if (open && target) status(`Recording ${target} (${got + 1} of ${need})...`);
  }

  function handleDiscard() {
    if (open && target) status(`Too short. Sign ${target} again (${got + 1} of ${need}).`);
  }

  // ---- events ----
  ui.teachToggle.addEventListener("click", () => setOpen(!open));

  ui.teachForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (target) {
      const label = target;
      if (got) persist();
      stopRecording(got ? `Stopped. Kept ${got} sample${got > 1 ? "s" : ""} of ${label}.` : "Stopped.");
      render();
      return;
    }
    const label = cleanLabel(ui.phraseInput.value);
    if (!label) {
      status("Type a phrase first, e.g. TOILET.");
      ui.phraseInput.focus();
      return;
    }
    startRecording(label);
  });

  ui.phraseList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const label = btn.closest("li").dataset.label;
    if (btn.dataset.act === "undo") {
      store.removeLast(label);
      status(`Removed the last sample of ${label}.`);
    } else if (btn.dataset.act === "delete") {
      if (!confirm(`Delete ${label} and all its samples?`)) return;
      store.remove(label);
      status(`Deleted ${label}.`);
    }
    persist();
    render();
  });

  ui.exportBtn.addEventListener("click", () => {
    if (!store.totalSamples) {
      status("Nothing to export yet.");
      return;
    }
    const blob = new Blob([JSON.stringify(store.toJSON())], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `hunu-phrases-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    status(`Exported ${store.labels().length} phrases.`);
  });

  ui.importBtn.addEventListener("click", () => ui.importFile.click());
  ui.importFile.addEventListener("change", async () => {
    const file = ui.importFile.files?.[0];
    ui.importFile.value = "";
    if (!file) return;
    try {
      if (file.size > 20e6) throw new Error("That file is too big for a phrase file.");
      const r = store.importJSON(JSON.parse(await file.text()));
      persist();
      render();
      status(`Imported ${r.samples} samples in ${r.phrases} phrases` + (r.skipped ? ` (${r.skipped} skipped as invalid).` : "."));
    } catch (err) {
      status(err instanceof SyntaxError ? "That file is not valid JSON." : err.message);
    }
  });

  return {
    handleSample,
    handleStart,
    handleDiscard,
    get open() {
      return open;
    },
  };
}

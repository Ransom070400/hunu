/**
 * DOM layout and small UI helpers. No app logic here.
 */

/** Build the static layout and return handles to the live elements. */
export function renderShell(root) {
  root.innerHTML = `
    <main class="app">
      <header class="status">
        <div class="brand">Hụnụ<small>See the signs, hear the words.</small></div>
        <span class="pill" id="conn" data-state="idle" role="status" aria-live="polite">Not connected</span>
        <span class="pill" id="turn" data-mode="idle">Idle</span>
        <button class="pill pill-btn" id="flip" hidden title="Use if Reachy turns away from the speaker">Flip turning</button>
        <span class="pill" id="source"></span>
      </header>

      <section class="panels">
        <article class="panel" aria-labelledby="said-h">
          <div class="panel-head">
            <h2 id="said-h">They said</h2>
            <span class="engine" id="engine" aria-live="polite"></span>
            <label class="engine-pick">
              <span class="sr-only">Caption engine</span>
              <select id="engine-select">
                <option value="auto">Captions: Auto (private)</option>
                <option value="local">On-device (Chrome)</option>
                <option value="whisper">Whisper (in browser)</option>
                <option value="cloud">Google cloud (sends audio to Google)</option>
              </select>
            </label>
          </div>
          <div class="captions" id="captions" aria-live="polite">
            <p class="empty">Captions will appear here.</p>
          </div>
        </article>

        <article class="panel" aria-labelledby="signed-h">
          <h2 id="signed-h">You signed</h2>
          <div class="video-wrap" id="video-wrap">
            <video id="video" autoplay playsinline muted></video>
            <canvas id="overlay"></canvas>
            <div class="video-note" id="video-note">Waiting for video...</div>
          </div>
          <div class="recognized" id="recognized" aria-live="assertive">
            <span class="muted">Sign a phrase you taught.</span>
          </div>
          <div class="confirm">
            <button class="yes" id="yes" disabled aria-label="Correct, speak it">✓</button>
            <button class="no" id="no" disabled aria-label="Wrong, discard">✗</button>
          </div>
        </article>
      </section>

      <footer>
        <div class="message" id="message" role="alert" hidden>
          <span id="message-text"></span>
          <button id="message-action" hidden></button>
        </div>
        <p class="privacy" id="privacy">Private by design: video and audio never leave this browser. Only the sign samples you record are stored, on this device.</p>
      </footer>
    </main>`;
  const $ = (id) => root.querySelector(`#${id}`);
  return {
    conn: $("conn"), turn: $("turn"), flip: $("flip"), source: $("source"),
    captions: $("captions"), engine: $("engine"), engineSelect: $("engine-select"), privacy: $("privacy"),
    videoWrap: $("video-wrap"), video: $("video"), overlay: $("overlay"), videoNote: $("video-note"),
    recognized: $("recognized"), yes: $("yes"), no: $("no"),
    message: $("message"), messageText: $("message-text"), messageAction: $("message-action"),
  };
}

/** Connection pill. state: "idle" | "busy" | "ok" | "error". */
export function setConnection(ui, state, label) {
  ui.conn.dataset.state = state;
  ui.conn.textContent = label;
}

/**
 * Show a message in the footer banner.
 * `action` is optional: { label, run }. `tone` is "error" (default) or "info".
 */
export function showMessage(ui, text, action, tone = "error") {
  ui.messageText.textContent = text;
  ui.message.dataset.tone = tone;
  ui.message.hidden = false;
  if (action) {
    ui.messageAction.textContent = action.label;
    ui.messageAction.onclick = action.run;
    ui.messageAction.hidden = false;
  } else {
    ui.messageAction.hidden = true;
    ui.messageAction.onclick = null;
  }
}

const MODE_TEXT = { idle: "Idle", listening: "Listening", watching: "Watching signs" };

/** Turn-taking mode pill. */
export function setMode(ui, mode) {
  ui.turn.dataset.mode = mode;
  ui.turn.textContent = MODE_TEXT[mode] ?? mode;
}

export function clearMessage(ui) {
  ui.message.hidden = true;
}

/** Overlay text on the video box. Pass "" to hide it. */
export function setVideoNote(ui, text) {
  ui.videoNote.textContent = text;
  ui.videoNote.hidden = !text;
}

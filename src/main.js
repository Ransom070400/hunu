/**
 * Hụnụ app entry (the guide's "embed" role). Booted by dispatch.js with
 * mode "robot" (inside the host iframe) or "webcam" (no robot).
 */
import "./ui.css";

const MODE_LABEL = { robot: "Reachy Mini", webcam: "Webcam fallback" };

/** Build the static layout and return handles to the live elements. */
function renderShell(root) {
  root.innerHTML = `
    <main class="app">
      <header class="status" role="status" aria-live="polite">
        <div class="brand">Hụnụ<small>See the signs, hear the words.</small></div>
        <span class="pill" id="conn" data-state="idle">Not connected</span>
        <span class="pill" id="turn">Idle</span>
        <span class="pill" id="source"></span>
      </header>

      <section class="panels">
        <article class="panel" aria-labelledby="said-h">
          <h2 id="said-h">They said</h2>
          <div class="captions" id="captions" aria-live="polite">
            <p class="empty">Captions will appear here.</p>
          </div>
        </article>

        <article class="panel" aria-labelledby="signed-h">
          <h2 id="signed-h">You signed</h2>
          <div class="video-wrap">
            <video id="video" autoplay playsinline muted></video>
            <canvas id="overlay"></canvas>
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
        <div class="message" id="message" role="alert" hidden></div>
        <p class="privacy">Private by design: video and audio never leave this browser. Only the sign samples you record are stored, on this device.</p>
      </footer>
    </main>`;
  const $ = (id) => root.querySelector(`#${id}`);
  return {
    conn: $("conn"), turn: $("turn"), source: $("source"),
    captions: $("captions"), video: $("video"), overlay: $("overlay"),
    recognized: $("recognized"), yes: $("yes"), no: $("no"), message: $("message"),
  };
}

export function start({ mode }) {
  const root = document.getElementById("root");
  const ui = renderShell(root);
  ui.source.textContent = MODE_LABEL[mode] ?? mode;
  console.info("[hunu] booted", { mode });
  return ui;
}

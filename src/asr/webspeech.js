/**
 * Browser SpeechRecognition caption engine, started on a MediaStreamTrack.
 *
 * - local: true  -> `processLocally` (Chrome 139+ on-device). Private.
 * - local: false -> the browser's cloud service (Google in Chrome). Audio
 *                   leaves the device; only used when the user picks it.
 */
const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

/**
 * Can we run on a specific track? Older browsers ignore the `start(track)`
 * argument and silently use the default mic, which would caption the wrong
 * person, so we require the newer API surface.
 */
export function webSpeechSupportsTrack() {
  return !!SR && "processLocally" in SR.prototype;
}

/** "available" | "downloadable" | "downloading" | "unavailable" */
export async function localSpeechStatus(lang) {
  if (!webSpeechSupportsTrack() || typeof SR.available !== "function") return "unavailable";
  try {
    return await SR.available({ langs: [lang], processLocally: true });
  } catch {
    return "unavailable";
  }
}

/** Download the on-device model. Chrome may require a user click. */
export async function installLocalSpeech(lang) {
  if (typeof SR?.install !== "function") return false;
  try {
    return !!(await SR.install({ langs: [lang], processLocally: true }));
  } catch {
    return false;
  }
}

const FATAL = new Set(["not-allowed", "service-not-allowed", "language-not-supported", "audio-capture", "network"]);

/**
 * @returns {{ name, stop() }}
 * onError(message, fatal) is called for real problems; on a fatal error the
 * engine stops itself.
 */
export function startWebSpeech({ track, lang, local, onInterim, onFinal, onError }) {
  if (!webSpeechSupportsTrack()) throw new Error("This browser cannot caption a robot microphone.");
  let stopped = false;
  let rec = null;
  let backoff = 250;
  let restartTimer = null;

  const launch = () => {
    if (stopped) return;
    if (track.readyState !== "live") {
      stopped = true;
      onError("The microphone track ended.", true);
      return;
    }
    rec = new SR();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    if (local) rec.processLocally = true;

    rec.onresult = (e) => {
      backoff = 250;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const text = r[0].transcript.trim();
          if (text) onFinal(text);
        } else {
          interim += r[0].transcript;
        }
      }
      onInterim(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      const fatal = FATAL.has(e.error);
      if (fatal) stopped = true;
      onError(describe(e.error, local), fatal);
    };
    // Chrome ends sessions after silence or about a minute; restart quietly.
    rec.onend = () => {
      onInterim("");
      if (stopped) return;
      restartTimer = setTimeout(launch, backoff);
      backoff = Math.min(backoff * 2, 4000);
    };
    try {
      rec.start(track);
    } catch (err) {
      stopped = true;
      onError("Speech recognition would not start: " + (err?.message ?? err), true);
    }
  };

  launch();
  return {
    name: local ? "webspeech-local" : "webspeech-cloud",
    stop: () => {
      stopped = true;
      clearTimeout(restartTimer);
      try {
        rec?.abort();
      } catch {
        // already stopped
      }
    },
  };
}

function describe(code, local) {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "The browser blocked speech recognition.";
    case "language-not-supported":
      return local ? "On-device captions do not support this language yet." : "This language is not supported.";
    case "audio-capture":
      return "Speech recognition could not read the microphone.";
    case "network":
      return "Cloud captions need an internet connection.";
    default:
      return "Speech recognition problem: " + code;
  }
}

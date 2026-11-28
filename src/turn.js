/**
 * Turn-taking: point Reachy's head at whoever speaks and show whose turn it
 * is with the antennas.
 *
 * Modes:
 *   idle      : nobody active. Antennas down, head eases back to centre.
 *   listening : speech for >= 300 ms. Antennas up, head turns to the voice.
 *   watching  : hands are signing (set by sign recognition). Antennas
 *               tilted forward, speech-driven turning paused.
 * A short antenna wiggle means "translation done".
 *
 * The pure functions at the top are unit tested. The controller runs one
 * 10 Hz loop (Web Worker clock, so a background tab keeps working) and sends
 * at most one head and one antenna command per tick.
 */

// ---------- tunables ----------
export const TURN = {
  maxYawDeg: 60,        // clamp head yaw
  speechGateMs: 300,    // speech must last this long before we turn
  idleAfterMs: 4000,    // no speech for this long -> idle
  emaAlpha: 0.3,        // smoothing per tick (0..1, higher = snappier)
  minYawStepDeg: 1,     // do not send tiny head changes
  tickMs: 100,          // 10 Hz command rate
  antennaMaxStepDeg: 20, // per tick = 200 deg/s, gentle on the antenna motors
};

// Antenna poses as [right, left] degrees. 0 = straight up. Left and right are
// mirrored joints, so a symmetric pose is (-a, +a). Rest is (-10, +10) and
// sleep is (-175, +175) per the SDK. FORWARD_SIGN says which way "forward"
// is; verify on the robot and flip if the antennas lean back instead.
export const FORWARD_SIGN = 1;
const sym = (a) => [-a, a];
export const ANTENNA_POSES = {
  listening: sym(10),                      // both up (rest offset)
  watching: sym(-35 * FORWARD_SIGN),       // tilted forward
  idle: sym(90),                           // down, relaxed
};
const WIGGLE = [14, -14, 14, -14, 0];      // offsets around "up", one per tick

// ---------- pure helpers ----------
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * ReSpeaker DOA angle (rad, 0 = left, pi/2 = front/back, pi = right) to head
 * yaw in degrees. With flip=false: yaw = 90 - angle_deg, so a voice on the
 * left gives +90 (SDK yaw is positive to the left), clamped to +-maxYaw.
 */
export function doaToYawDeg(angleRad, flip = false, maxYaw = TURN.maxYawDeg) {
  const yaw = 90 - (angleRad * 180) / Math.PI;
  return clamp(flip ? -yaw : yaw, -maxYaw, maxYaw);
}

export const ema = (prev, next, alpha) => prev + alpha * (next - prev);

/** Move `current` toward `target` by at most `maxStep` per component. */
export function stepToward(current, target, maxStep) {
  return current.map((c, i) => c + clamp(target[i] - c, -maxStep, maxStep));
}

/** True once `active` has been continuously true for `holdMs`. */
export class Gate {
  constructor(holdMs) {
    this.holdMs = holdMs;
    this.since = null;
  }
  update(active, now) {
    if (!active) {
      this.since = null;
      return false;
    }
    if (this.since === null) this.since = now;
    return now - this.since >= this.holdMs;
  }
}

// ---------- controller ----------
const FLIP_KEY = "hunu.turnFlip";

function loadFlip() {
  try {
    return localStorage.getItem(FLIP_KEY) === "1";
  } catch {
    return false;
  }
}

function saveFlip(v) {
  try {
    localStorage.setItem(FLIP_KEY, v ? "1" : "0");
  } catch {
    // not remembered, still works for this session
  }
}

/** Clock off a Web Worker (not throttled in background tabs), fallback to setInterval. */
function startClock(ms, fn) {
  try {
    const src = `setInterval(() => postMessage(0), ${ms});`;
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    return () => w.terminate();
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}

/**
 * @param {object} p
 * @param {object|null} p.reachy   SDK instance, or null in webcam mode
 * @param {() => ({angle:number, speech_detected:boolean}|null)} p.doa
 * @param {(mode: string) => void} p.onMode
 * @param {(text: string) => void} p.onWarn
 */
export function createTurnTaking({ reachy, doa, onMode, onWarn }) {
  let flip = loadFlip();
  let mode = "idle";
  let watching = false;
  let lastSpeechAt = -Infinity;
  let externalSpeechAt = -Infinity; // webcam mode: activity reported by captions
  let targetYaw = 0;
  let smoothYaw = 0;
  let sentYaw = null;
  // Start from where the antennas really are (rest after wake-up), so the
  // first eased step is small instead of a jump.
  const reported = reachy?.robotState?.antennas;
  let antennas = Array.isArray(reported) && reported.length === 2
    ? reported.map((rad) => (rad * 180) / Math.PI)
    : [...ANTENNA_POSES.listening];
  let wiggle = [];
  const failures = { head: 0, antennas: 0 };
  const gate = new Gate(TURN.speechGateMs);

  const setMode = (m) => {
    if (m === mode) return;
    mode = m;
    onMode(m);
  };

  const send = (channel, fn) => {
    if (!reachy) return;
    try {
      fn();
      failures[channel] = 0;
    } catch (err) {
      // One message per failure streak, not one per tick.
      if (++failures[channel] === 3) onWarn(`Reachy is not accepting ${channel} moves: ${err?.message ?? err}`);
    }
  };

  const tick = () => {
    const now = performance.now();
    const d = doa();
    const speaking = d ? !!d.speech_detected : now - externalSpeechAt < 1500;
    const gated = gate.update(speaking, now);
    if (gated) lastSpeechAt = now;

    if (watching) {
      setMode("watching");
    } else if (gated || now - lastSpeechAt < TURN.idleAfterMs) {
      setMode("listening");
      if (gated && d) targetYaw = doaToYawDeg(d.angle, flip);
    } else {
      setMode("idle");
      targetYaw = 0;
    }

    // Head: smooth, clamp, send only meaningful changes. Hold still while watching.
    if (!watching) {
      smoothYaw = ema(smoothYaw, targetYaw, TURN.emaAlpha);
      if (sentYaw === null || Math.abs(smoothYaw - sentYaw) >= TURN.minYawStepDeg) {
        sentYaw = smoothYaw;
        send("head", () => reachy.setHeadRpyDeg(0, 0, sentYaw));
      }
    }

    // Antennas: wiggle animation wins, else ease toward the mode pose.
    const before = antennas;
    if (wiggle.length) {
      const off = wiggle.shift();
      antennas = [ANTENNA_POSES.listening[0] - off, ANTENNA_POSES.listening[1] + off];
    } else {
      antennas = stepToward(antennas, ANTENNA_POSES[mode], TURN.antennaMaxStepDeg);
    }
    if (antennas[0] !== before[0] || antennas[1] !== before[1]) {
      send("antennas", () => reachy.setAntennasDeg(antennas[0], antennas[1]));
    }
  };

  let stopClock = null;

  return {
    async start() {
      if (reachy) {
        try {
          const awake = await reachy.ensureAwake();
          if (awake === false) onWarn("Reachy did not wake up, so it will not turn.");
        } catch (err) {
          onWarn("Could not wake Reachy: " + (err?.message ?? err));
        }
      }
      onMode(mode);
      stopClock = startClock(TURN.tickMs, tick);
    },
    stop() {
      stopClock?.();
      stopClock = null;
    },
    /** Sign recognition says hands are (or are no longer) signing. */
    setWatching(on) {
      watching = !!on;
    },
    /** Webcam mode has no DOA: captions report speech activity instead. */
    noteSpeech() {
      externalSpeechAt = performance.now();
    },
    /** Quick antenna wiggle: "translation done". */
    wiggle() {
      wiggle = [...WIGGLE];
    },
    get flip() {
      return flip;
    },
    setFlip(v) {
      flip = !!v;
      saveFlip(flip);
    },
    get mode() {
      return mode;
    },
  };
}

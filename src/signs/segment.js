/**
 * Cut a continuous stream of landmark frames into sign samples. Pure: time
 * is passed in.
 *
 * Rules:
 *   start : a hand is present and moving
 *   end   : hands still for STILL_MS, or no hands for GONE_MS, or MAX_MS reached
 *           (a trailing still part is trimmed to KEEP_STILL_MS)
 *   keep  : only samples of at least MIN_MS and MIN_FRAMES
 *   rearm : after an end, wait until hands are still or gone before the next start
 *
 * Motion is measured in palm sizes per second (wrist + fingertips), so it does
 * not depend on how far the signer is from the camera.
 */
export const SEGMENT = {
  moveThreshold: 1.2,  // palms per second
  motionAlpha: 0.5,    // smoothing of the motion estimate
  stillMs: 400,
  goneMs: 200,
  maxMs: 3000,
  minMs: 300,
  minFrames: 6,
  preRollFrames: 3,
  keepStillMs: 100,    // keep this much of the final hold
};

const TRACKED = [0, 4, 8, 12, 16, 20]; // wrist and fingertips

function palmSize(hand, aspect) {
  return Math.max(1e-3, Math.hypot((hand[18] - hand[0]) * aspect, hand[19] - hand[1]));
}

/** Mean tracked-point displacement between two frames, in palm sizes. */
export function frameMotion(prev, cur, aspect = 1) {
  let sum = 0, n = 0;
  for (let s = 0; s < 2; s++) {
    const a = prev?.h[s], b = cur.h[s];
    if (!a || !b) continue;
    const palm = palmSize(b, aspect);
    for (const i of TRACKED) {
      sum += Math.hypot((b[i * 2] - a[i * 2]) * aspect, b[i * 2 + 1] - a[i * 2 + 1]) / palm;
      n++;
    }
  }
  return n ? sum / n : 0;
}

export const hasHands = (frame) => !!(frame.h[0] || frame.h[1]);

export class SignSegmenter {
  constructor({ aspect = 1, ...opts } = {}) {
    this.o = { ...SEGMENT, ...opts };
    this.aspect = aspect;
    this.prev = null;
    this.prevT = null;
    this.motion = 0;
    this.recording = false;
    this.armed = true;
    this.frames = [];
    this.times = [];
    this.recent = [];
    this.startT = 0;
    this.stillSince = null;
    this.goneSince = null;
  }

  /** Current smoothed motion in palms/second (for UI or debugging). */
  get speed() {
    return this.motion;
  }

  /**
   * @param {object} frame raw frame { h: [slot0, slot1], s }
   * @param {number} t     ms timestamp
   * @returns {null | {type:"start"} | {type:"end", frames, reason} | {type:"discard", reason}}
   */
  push(frame, t) {
    const present = hasHands(frame);
    if (this.prev && this.prevT !== null && t > this.prevT) {
      const v = (frameMotion(this.prev, frame, this.aspect) * 1000) / (t - this.prevT);
      this.motion += this.o.motionAlpha * (v - this.motion);
    }
    if (!present) this.motion = 0;
    this.prev = frame;
    this.prevT = t;
    const moving = present && this.motion > this.o.moveThreshold;

    if (!this.recording) {
      this.recent.push(frame);
      if (this.recent.length > this.o.preRollFrames) this.recent.shift();
      if (!moving) this.armed = true;
      if (moving && this.armed) {
        this.recording = true;
        this.frames = this.recent.filter(hasHands);
        this.times = this.frames.map(() => t);
        this.startT = t;
        this.stillSince = null;
        this.goneSince = null;
        return { type: "start" };
      }
      return null;
    }

    this.frames.push(frame);
    this.times.push(t);
    this.goneSince = present ? null : (this.goneSince ?? t);
    this.stillSince = moving || !present ? null : (this.stillSince ?? t);

    let reason = null;
    if (this.goneSince !== null && t - this.goneSince >= this.o.goneMs) reason = "hands-gone";
    else if (this.stillSince !== null && t - this.stillSince >= this.o.stillMs) reason = "still";
    else if (t - this.startT >= this.o.maxMs) reason = "max-length";
    if (!reason) return null;

    this.recording = false;
    this.armed = false;
    this.recent = [];
    let end = t;
    let kept = this.frames;
    if (reason === "still") {
      end = this.stillSince;
      const cut = this.stillSince + this.o.keepStillMs;
      kept = this.frames.filter((_, i) => this.times[i] <= cut);
    }
    const frames = kept.filter(hasHands);
    this.frames = [];
    this.times = [];
    const duration = end - this.startT;
    if (duration < this.o.minMs || frames.length < this.o.minFrames) return { type: "discard", reason: "too-short" };
    return { type: "end", frames, reason };
  }

  /** Abort a sample in progress (e.g. teach mode cancelled). */
  reset() {
    this.recording = false;
    this.frames = [];
    this.times = [];
    this.recent = [];
    this.armed = true;
  }
}

/**
 * Pure feature extraction for sign samples. No DOM, no MediaPipe.
 *
 * Raw frame (what landmarks.js produces and what we store):
 *   {
 *     h: [slot0, slot1],  // each a flat [x0,y0, ..., x20,y20] in image
 *                         // coords 0..1, or null when that hand is missing.
 *                         // slot0 = MediaPipe "Right" label, slot1 = "Left".
 *     s: [lx, ly, rx, ry] | null,  // shoulders (pose 11 and 12), 0..1
 *   }
 * A sample is { aspect, frames: [frame...] } where aspect = video width / height.
 *
 * Per-frame feature vector (2 hands x HAND_DIM, missing hand = zeros):
 *   - 21 points relative to the wrist, divided by palm size
 *     (wrist to middle-finger MCP)                         42 numbers
 *   - wrist position relative to the body reference
 *     (shoulder midpoint / shoulder width, else frame
 *     centre / FRAME_SCALE), times LOC_WEIGHT              2 numbers
 *     The reference is ONE per sample (median over its frames): the body
 *     barely moves during a sign, and per-frame pose jitter was found to
 *     wash out the hand's own movement.
 *   - presence flag, times PRESENCE_WEIGHT                 1 number
 */

export const RESAMPLE_FRAMES = 32;
export const HAND_POINTS = 21;
export const HAND_DIM = HAND_POINTS * 2 + 3;
export const FEATURE_DIM = HAND_DIM * 2;
export const LOC_WEIGHT = 3;
export const PRESENCE_WEIGHT = 3;
const FRAME_SCALE = 0.3; // rough shoulder width as a fraction of frame width
const WRIST = 0;
const MIDDLE_MCP = 9;

/** Body reference: origin and scale in aspect-corrected units (x * aspect, y). */
export function bodyReference(shoulders, aspect) {
  if (shoulders) {
    const [lx, ly, rx, ry] = shoulders;
    const ax = lx * aspect, bx = rx * aspect;
    const width = Math.hypot(ax - bx, ly - ry);
    if (width > 0.05) return { ox: (ax + bx) / 2, oy: (ly + ry) / 2, scale: width };
  }
  return { ox: 0.5 * aspect, oy: 0.5, scale: FRAME_SCALE * aspect };
}

/** Feature vector for one hand slot (flat [x,y]*21 or null). */
export function handFeatures(hand, aspect, ref, { locWeight = LOC_WEIGHT, presenceWeight = PRESENCE_WEIGHT } = {}) {
  const out = new Array(HAND_DIM).fill(0);
  if (!hand) return out;
  const wx = hand[WRIST * 2] * aspect;
  const wy = hand[WRIST * 2 + 1];
  const palm = Math.max(1e-3, Math.hypot(hand[MIDDLE_MCP * 2] * aspect - wx, hand[MIDDLE_MCP * 2 + 1] - wy));
  for (let i = 0; i < HAND_POINTS; i++) {
    out[i * 2] = (hand[i * 2] * aspect - wx) / palm;
    out[i * 2 + 1] = (hand[i * 2 + 1] - wy) / palm;
  }
  out[HAND_POINTS * 2] = ((wx - ref.ox) / ref.scale) * locWeight;
  out[HAND_POINTS * 2 + 1] = ((wy - ref.oy) / ref.scale) * locWeight;
  out[HAND_POINTS * 2 + 2] = presenceWeight;
  return out;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** One body reference for a whole sample: median of the frames that have shoulders. */
export function sampleReference(frames, aspect = 1) {
  const refs = frames.filter((f) => f.s).map((f) => bodyReference(f.s, aspect)).filter((r) => r.scale !== FRAME_SCALE * aspect);
  if (!refs.length) return bodyReference(null, aspect);
  return { ox: median(refs.map((r) => r.ox)), oy: median(refs.map((r) => r.oy)), scale: median(refs.map((r) => r.scale)) };
}

/** Feature vector for one raw frame (ref defaults to this frame's own shoulders). */
export function frameFeatures(frame, aspect = 1, weights, ref = bodyReference(frame.s, aspect)) {
  return [...handFeatures(frame.h[0], aspect, ref, weights), ...handFeatures(frame.h[1], aspect, ref, weights)];
}

/** Linearly resample a sequence of equal-length vectors to n frames. */
export function resample(seq, n = RESAMPLE_FRAMES) {
  if (!seq.length) throw new Error("resample: empty sequence");
  if (seq.length === 1) return Array.from({ length: n }, () => seq[0].slice());
  const out = [];
  for (let i = 0; i < n; i++) {
    const pos = (i * (seq.length - 1)) / (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(seq.length - 1, lo + 1);
    const f = pos - lo;
    const a = seq[lo], b = seq[hi];
    out.push(a.map((v, j) => v + f * (b[j] - v)));
  }
  return out;
}

/** Full pipeline: raw sample -> RESAMPLE_FRAMES x FEATURE_DIM. */
export function sampleFeatures(sample, weights) {
  const aspect = sample.aspect ?? 1;
  const ref = sampleReference(sample.frames, aspect);
  return resample(sample.frames.map((f) => frameFeatures(f, aspect, weights, ref)));
}

/** Pick at most `max` frames evenly (for compact storage), keeping first and last. */
export function thinFrames(frames, max) {
  if (frames.length <= max) return frames.slice();
  const out = [];
  for (let i = 0; i < max; i++) out.push(frames[Math.round((i * (frames.length - 1)) / (max - 1))]);
  return out;
}

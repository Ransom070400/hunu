/**
 * k-nearest-neighbours over DTW distance, with rejection. Pure functions.
 *
 * An example is { label, feat } where feat is RESAMPLE_FRAMES x FEATURE_DIM.
 *
 * Rejection (never guess silently):
 *   - no majority among the k neighbours            -> "no-majority"
 *   - nearest example of the winning class is more
 *     than rejectRatio x that class's mean
 *     intra-class distance                          -> "too-far"
 *   - not enough data to know what "close" means    -> "not-enough-data"
 */
import { dtw } from "./dtw.js";

export const KNN_DEFAULTS = { k: 3, rejectRatio: 1.5, band: 8 };

/** Mean pairwise DTW distance inside each class (null if < 2 samples). */
export function intraClassMeans(examples, band = KNN_DEFAULTS.band) {
  const byLabel = new Map();
  for (const e of examples) {
    if (!byLabel.has(e.label)) byLabel.set(e.label, []);
    byLabel.get(e.label).push(e.feat);
  }
  const means = {};
  let sum = 0, count = 0;
  for (const [label, feats] of byLabel) {
    let s = 0, c = 0;
    for (let i = 0; i < feats.length; i++) {
      for (let j = i + 1; j < feats.length; j++) {
        s += dtw(feats[i], feats[j], { band });
        c++;
      }
    }
    means[label] = c ? s / c : null;
    sum += s;
    count += c;
  }
  return { means, global: count ? sum / count : null };
}

export function buildModel(examples, opts = {}) {
  const o = { ...KNN_DEFAULTS, ...opts };
  const { means, global } = intraClassMeans(examples, o.band);
  return { examples, means, global, opts: o };
}

/**
 * @returns {{ label: string|null, reason: string, distance: number,
 *             threshold: number|null, votes: object, neighbours: Array }}
 */
export function classify(model, feat, { exclude = null } = {}) {
  const { k, rejectRatio, band } = model.opts;
  const pool = model.examples.filter((e) => e !== exclude);
  if (!pool.length) return { label: null, reason: "not-enough-data", distance: Infinity, threshold: null, votes: {}, neighbours: [] };

  const scored = pool.map((e) => ({ label: e.label, d: dtw(feat, e.feat, { band }) })).sort((a, b) => a.d - b.d);
  const neighbours = scored.slice(0, k);
  const votes = {};
  for (const n of neighbours) votes[n.label] = (votes[n.label] ?? 0) + 1;
  const top = Math.max(...Object.values(votes));
  const leaders = Object.keys(votes).filter((l) => votes[l] === top);
  // Tie between labels: take the one with the single nearest neighbour.
  const label = leaders.length === 1 ? leaders[0] : neighbours.find((n) => leaders.includes(n.label)).label;
  const distance = scored.find((s) => s.label === label).d;

  const base = model.means[label] ?? model.global;
  const threshold = base == null ? null : base * rejectRatio;
  const result = { label, distance, threshold, votes, neighbours };

  if (neighbours.length >= 2 && top < Math.ceil((neighbours.length + 1) / 2)) return { ...result, label: null, reason: "no-majority" };
  if (threshold == null) return { ...result, label: null, reason: "not-enough-data" };
  if (distance > threshold) return { ...result, label: null, reason: "too-far" };
  return { ...result, reason: "ok" };
}

/**
 * Leave-one-out self-check: classify each example against all the others.
 * @returns {{ correct, rejected, wrong, total, perLabel: {label: {correct, total}} }}
 */
export function leaveOneOut(model) {
  const perLabel = {};
  let correct = 0, rejected = 0, wrong = 0;
  for (const e of model.examples) {
    const r = classify(model, e.feat, { exclude: e });
    perLabel[e.label] ??= { correct: 0, total: 0 };
    perLabel[e.label].total++;
    if (r.label === e.label) {
      correct++;
      perLabel[e.label].correct++;
    } else if (r.label === null) rejected++;
    else wrong++;
  }
  return { correct, rejected, wrong, total: model.examples.length, perLabel };
}

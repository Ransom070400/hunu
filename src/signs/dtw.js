/**
 * Dynamic Time Warping distance between two sequences of equal-length vectors.
 * Pure function.
 */

/** Euclidean distance between two vectors. */
export function euclidean(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

/**
 * DTW with an optional Sakoe-Chiba band (in frames). The total path cost is
 * divided by (n + m) so distances are comparable across lengths.
 * @returns {number} distance (Infinity if no path fits the band)
 */
export function dtw(a, b, { band = Infinity, dist = euclidean } = {}) {
  const n = a.length, m = b.length;
  if (!n || !m) return Infinity;
  const w = Math.max(band, Math.abs(n - m));
  let prev = new Float64Array(m + 1).fill(Infinity);
  let cur = new Float64Array(m + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(Infinity);
    const lo = Math.max(1, i - w), hi = Math.min(m, i + w);
    for (let j = lo; j <= hi; j++) {
      const c = dist(a[i - 1], b[j - 1]);
      cur[j] = c + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m] / (n + m);
}

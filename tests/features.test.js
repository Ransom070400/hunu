import { describe, it, expect } from "vitest";
import {
  frameFeatures, handFeatures, bodyReference, sampleReference, resample, sampleFeatures, thinFrames,
  FEATURE_DIM, HAND_DIM, RESAMPLE_FRAMES, LOC_WEIGHT, PRESENCE_WEIGHT,
} from "../src/signs/features.js";
import { toFrame } from "../src/signs/landmarks.js";

/** A fake open hand: wrist at (cx, cy), points fanned upward, palm size `size`. */
function hand(cx, cy, size = 0.1) {
  const pts = [];
  for (let i = 0; i < 21; i++) {
    pts.push(cx + ((i % 5) - 2) * size * 0.3, cy - Math.ceil(i / 4) * size * 0.25);
  }
  // middle MCP (index 9) exactly `size` above the wrist
  pts[18] = cx;
  pts[19] = cy - size;
  pts[0] = cx;
  pts[1] = cy;
  return pts;
}

describe("handFeatures", () => {
  const ref = { ox: 0.5, oy: 0.5, scale: 0.3 };
  it("is zeros for a missing hand", () => {
    expect(handFeatures(null, 1, ref)).toEqual(new Array(HAND_DIM).fill(0));
  });
  it("puts the wrist at the origin and scales by palm size", () => {
    const f = handFeatures(hand(0.5, 0.5, 0.1), 1, ref);
    expect(f[0]).toBe(0);
    expect(f[1]).toBe(0);
    expect(f[19]).toBeCloseTo(-1); // middle MCP one palm above
    expect(f[HAND_DIM - 1]).toBe(PRESENCE_WEIGHT);
  });
  it("shape is invariant to hand size and position", () => {
    const a = handFeatures(hand(0.3, 0.6, 0.1), 1, ref).slice(0, 42);
    const b = handFeatures(hand(0.7, 0.4, 0.2), 1, ref).slice(0, 42);
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i]));
  });
  it("location is relative to the reference and weighted", () => {
    const f = handFeatures(hand(0.8, 0.5), 1, ref);
    expect(f[42]).toBeCloseTo((0.3 / 0.3) * LOC_WEIGHT);
    expect(f[43]).toBeCloseTo(0);
  });
});

describe("bodyReference", () => {
  it("uses the shoulder midpoint and width", () => {
    const r = bodyReference([0.6, 0.7, 0.4, 0.7], 1);
    expect(r.ox).toBeCloseTo(0.5);
    expect(r.oy).toBeCloseTo(0.7);
    expect(r.scale).toBeCloseTo(0.2);
  });
  it("falls back to the frame centre without shoulders", () => {
    expect(bodyReference(null, 1).ox).toBeCloseTo(0.5);
  });
});

describe("sampleReference", () => {
  it("takes the median over frames, ignoring jitter and frames without shoulders", () => {
    const frames = [
      { h: [null, null], s: [0.6, 0.7, 0.4, 0.7] },
      { h: [null, null], s: [0.62, 0.7, 0.42, 0.7] },
      { h: [null, null], s: null },
      { h: [null, null], s: [0.9, 0.2, 0.7, 0.2] }, // outlier
    ];
    const r = sampleReference(frames, 1);
    expect(r.ox).toBeCloseTo(0.52);
    expect(r.oy).toBeCloseTo(0.7);
  });
  it("falls back to the frame centre", () => {
    expect(sampleReference([{ h: [null, null], s: null }], 1)).toEqual(bodyReference(null, 1));
  });
  it("keeps hand motion visible when the body reference jitters", () => {
    // Shoulders that follow the hand would cancel motion with a per-frame reference.
    const frames = Array.from({ length: 10 }, (_, i) => ({
      h: [hand(0.3 + i * 0.04, 0.5), null],
      s: [0.6 + i * 0.04, 0.7, 0.4 + i * 0.04, 0.7],
    }));
    const f = sampleFeatures({ aspect: 1, frames });
    expect(Math.abs(f.at(-1)[42] - f[0][42])).toBeGreaterThan(1);
  });
});

describe("frameFeatures / resample", () => {
  it("has the full dimension and zero-pads the missing hand", () => {
    const f = frameFeatures({ h: [hand(0.5, 0.5), null], s: null }, 1);
    expect(f).toHaveLength(FEATURE_DIM);
    expect(f.slice(HAND_DIM).every((v) => v === 0)).toBe(true);
  });
  it("resamples to n frames, keeping the ends and interpolating", () => {
    const out = resample([[0], [10]], 5);
    expect(out.map((v) => v[0])).toEqual([0, 2.5, 5, 7.5, 10]);
  });
  it("resample handles one frame and rejects empty", () => {
    expect(resample([[3]], 4)).toEqual([[3], [3], [3], [3]]);
    expect(() => resample([])).toThrow();
  });
  it("sampleFeatures gives RESAMPLE_FRAMES x FEATURE_DIM", () => {
    const frames = Array.from({ length: 50 }, (_, i) => ({ h: [hand(0.4 + i * 0.002, 0.5), null], s: null }));
    const f = sampleFeatures({ aspect: 16 / 9, frames });
    expect(f).toHaveLength(RESAMPLE_FRAMES);
    expect(f[0]).toHaveLength(FEATURE_DIM);
  });
  it("thinFrames keeps first and last", () => {
    const t = thinFrames([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4);
    expect(t).toHaveLength(4);
    expect(t[0]).toBe(1);
    expect(t[3]).toBe(10);
  });
});

describe("toFrame (MediaPipe -> raw frame)", () => {
  const lms = (x) => Array.from({ length: 21 }, () => ({ x, y: 0.5, z: 0 }));
  it("slots hands by handedness", () => {
    const f = toFrame({ landmarks: [lms(0.2), lms(0.8)], handedness: [[{ categoryName: "Left" }], [{ categoryName: "Right" }]] }, null);
    expect(f.h[0][0]).toBe(0.8);
    expect(f.h[1][0]).toBe(0.2);
    expect(f.s).toBeNull();
  });
  it("splits two same-label hands by position", () => {
    const f = toFrame({ landmarks: [lms(0.8), lms(0.2)], handedness: [[{ categoryName: "Right" }], [{ categoryName: "Right" }]] }, null);
    expect(f.h[0][0]).toBe(0.2);
    expect(f.h[1][0]).toBe(0.8);
  });
  it("ignores low-visibility shoulders", () => {
    const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.7, visibility: 0.2 }));
    expect(toFrame({ landmarks: [], handedness: [] }, { landmarks: [pose] }).s).toBeNull();
  });
  it("reads shoulders from pose landmarks 11 and 12", () => {
    const pose = Array.from({ length: 33 }, (_, i) => ({ x: i / 100, y: 0.7 }));
    const f = toFrame({ landmarks: [], handedness: [] }, { landmarks: [pose] });
    expect(f.h).toEqual([null, null]);
    expect(f.s).toEqual([0.11, 0.7, 0.12, 0.7]);
  });
});

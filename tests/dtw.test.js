import { describe, it, expect } from "vitest";
import { dtw, euclidean } from "../src/signs/dtw.js";

const seq = (xs) => xs.map((x) => [x]);

describe("dtw", () => {
  it("is zero for identical sequences", () => {
    expect(dtw(seq([1, 2, 3]), seq([1, 2, 3]))).toBe(0);
  });
  it("is symmetric", () => {
    const a = seq([0, 1, 2, 3, 2]), b = seq([0, 0, 2, 3, 1]);
    expect(dtw(a, b)).toBeCloseTo(dtw(b, a));
  });
  it("absorbs time shifts better than lockstep comparison", () => {
    const a = seq([0, 0, 1, 2, 3, 3]);
    const b = seq([0, 1, 2, 3, 3, 3]);
    const lockstep = a.reduce((s, v, i) => s + euclidean(v, b[i]), 0) / 12;
    expect(dtw(a, b)).toBeLessThan(lockstep);
    expect(dtw(a, b)).toBeCloseTo(0);
  });
  it("orders similar below different", () => {
    const a = seq([0, 1, 2, 3]), near = seq([0, 1.1, 2.1, 3]), far = seq([3, 2, 1, 0]);
    expect(dtw(a, near)).toBeLessThan(dtw(a, far));
  });
  it("respects the band but always allows the length difference", () => {
    const a = seq([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(Number.isFinite(dtw(a, seq([0, 7]), { band: 0 }))).toBe(true);
    expect(dtw(a, a, { band: 1 })).toBe(0);
  });
  it("handles empty input", () => {
    expect(dtw([], seq([1]))).toBe(Infinity);
  });
});

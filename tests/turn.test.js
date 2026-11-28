import { describe, it, expect } from "vitest";
import { doaToYawDeg, clamp, ema, stepToward, Gate, ANTENNA_POSES, TURN } from "../src/turn.js";

describe("doaToYawDeg", () => {
  it("maps front to 0, left to +max, right to -max", () => {
    expect(doaToYawDeg(Math.PI / 2)).toBeCloseTo(0);
    expect(doaToYawDeg(0)).toBe(TURN.maxYawDeg);
    expect(doaToYawDeg(Math.PI)).toBe(-TURN.maxYawDeg);
  });
  it("is linear inside the clamp", () => {
    expect(doaToYawDeg((60 * Math.PI) / 180)).toBeCloseTo(30);
  });
  it("flip mirrors the result", () => {
    expect(doaToYawDeg(0, true)).toBe(-TURN.maxYawDeg);
    expect(doaToYawDeg((60 * Math.PI) / 180, true)).toBeCloseTo(-30);
  });
});

describe("helpers", () => {
  it("clamp and ema", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(ema(0, 10, 0.3)).toBeCloseTo(3);
  });
  it("stepToward limits each component", () => {
    expect(stepToward([0, 0], [50, -5], 20)).toEqual([20, -5]);
  });
  it("antenna poses are mirrored and within sleep range", () => {
    for (const [r, l] of Object.values(ANTENNA_POSES)) {
      expect(r).toBe(-l);
      expect(Math.abs(r)).toBeLessThan(175);
    }
  });
});

describe("Gate", () => {
  it("opens only after continuous activity", () => {
    const g = new Gate(300);
    expect(g.update(true, 0)).toBe(false);
    expect(g.update(true, 200)).toBe(false);
    expect(g.update(true, 300)).toBe(true);
  });
  it("resets on a gap", () => {
    const g = new Gate(300);
    g.update(true, 0);
    g.update(false, 100);
    expect(g.update(true, 350)).toBe(false);
    expect(g.update(true, 650)).toBe(true);
  });
});

import { describe, it, expect } from "vitest";
import { SignSegmenter, frameMotion } from "../src/signs/segment.js";

const DT = 33; // ~30 fps

/** Hand with wrist at (x, y) and palm size 0.1 (middle MCP straight above). */
function hand(x, y) {
  const pts = new Array(42).fill(0);
  for (let i = 0; i < 21; i++) {
    pts[i * 2] = x + (i % 5) * 0.01;
    pts[i * 2 + 1] = y - Math.ceil(i / 4) * 0.02;
  }
  pts[0] = x; pts[1] = y;
  pts[18] = x; pts[19] = y - 0.1;
  return pts;
}
const frame = (x, y) => ({ h: [hand(x, y), null], s: null });
const none = () => ({ h: [null, null], s: null });

/** Run a script of [count, frameFn(i)] steps; collect events. */
function run(seg, script) {
  let t = 0;
  const events = [];
  for (const [count, fn] of script) {
    for (let i = 0; i < count; i++) {
      const e = seg.push(fn(i), t);
      if (e) events.push({ ...e, t });
      t += DT;
    }
  }
  return events;
}

const still = (x = 0.5) => () => frame(x, 0.5);
const move = (from = 0.3) => (i) => frame(from + i * 0.01, 0.5); // 0.1 palm/frame = ~3 palms/s

describe("frameMotion", () => {
  it("is zero when still and positive when moving, in palm units", () => {
    expect(frameMotion(frame(0.5, 0.5), frame(0.5, 0.5))).toBe(0);
    expect(frameMotion(frame(0.5, 0.5), frame(0.51, 0.5))).toBeCloseTo(0.1);
  });
  it("ignores hands present in only one frame", () => {
    expect(frameMotion(none(), frame(0.5, 0.5))).toBe(0);
  });
});

describe("SignSegmenter", () => {
  it("records a sign from movement until the hands are still", () => {
    const ev = run(new SignSegmenter(), [[10, still()], [30, move()], [20, still(0.6)]]);
    expect(ev.map((e) => e.type)).toEqual(["start", "end"]);
    expect(ev[1].reason).toBe("still");
    expect(ev[1].frames.length).toBeGreaterThan(25);
    // trailing hold trimmed: about 30 moving frames + preroll + ~100 ms of hold
    expect(ev[1].frames.length).toBeLessThan(42);
  });

  it("ends when the hands disappear", () => {
    const ev = run(new SignSegmenter(), [[5, still()], [20, move()], [10, none]]);
    expect(ev.at(-1).type).toBe("end");
    expect(ev.at(-1).reason).toBe("hands-gone");
    expect(ev.at(-1).frames.every((f) => f.h[0])).toBe(true);
  });

  it("caps a sample at 3 seconds and waits to rearm", () => {
    const ev = run(new SignSegmenter(), [[5, still()], [150, (i) => frame(0.3 + (i % 20) * 0.01, 0.5)]]);
    const ends = ev.filter((e) => e.type === "end");
    expect(ends[0].reason).toBe("max-length");
    // Continuous movement must not immediately start another sample.
    const starts = ev.filter((e) => e.type === "start");
    expect(starts.length).toBeLessThanOrEqual(ends.length + 1);
  });

  it("discards blips that are too short", () => {
    const ev = run(new SignSegmenter(), [[5, still()], [3, move()], [20, still(0.33)]]);
    expect(ev.some((e) => e.type === "discard")).toBe(true);
    expect(ev.some((e) => e.type === "end")).toBe(false);
  });

  it("does not start on a still hand or with no hands", () => {
    expect(run(new SignSegmenter(), [[60, still()], [30, none]])).toEqual([]);
  });

  it("records two signs in a row with a pause between", () => {
    const ev = run(new SignSegmenter(), [[5, still()], [20, move()], [20, still(0.5)], [20, move(0.5)], [20, still(0.7)]]);
    expect(ev.filter((e) => e.type === "end")).toHaveLength(2);
  });
});

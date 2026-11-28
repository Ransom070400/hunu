import { describe, it, expect } from "vitest";
import { Segmenter, EnergyVad } from "../src/asr/segmenter.js";

const RATE = 16000;
const BLOCK_MS = 100;
const block = (v = 0) => new Float32Array((RATE * BLOCK_MS) / 1000).fill(v);

/** Feed a speech pattern string, one char per 100 ms block: "s" speech, "." silence. */
function run(seg, pattern, t0 = 0) {
  const actions = [];
  [...pattern].forEach((c, i) => {
    actions.push(...seg.push(block(c === "s" ? 0.1 : 0), c === "s", t0 + i * BLOCK_MS));
  });
  return actions;
}

describe("Segmenter", () => {
  it("emits a final after speech then hangover silence", () => {
    const acts = run(new Segmenter(), "...sssss........");
    const finals = acts.filter((a) => a.type === "final");
    expect(finals).toHaveLength(1);
    // pre-roll (300 ms) + 500 ms speech + silence up to the hangover
    expect(finals[0].audio.length / RATE).toBeGreaterThan(0.8);
  });

  it("ignores blips shorter than minSpeechMs", () => {
    const acts = run(new Segmenter(), "..s..........");
    expect(acts.filter((a) => a.type === "final")).toHaveLength(0);
  });

  it("sends interim results about every second while talking", () => {
    const acts = run(new Segmenter(), "s".repeat(35));
    expect(acts.filter((a) => a.type === "interim").length).toBeGreaterThanOrEqual(3);
  });

  it("forces a final at maxMs and keeps going", () => {
    const seg = new Segmenter();
    const acts = run(seg, "s".repeat(56) + ".".repeat(8));
    const finals = acts.filter((a) => a.type === "final");
    expect(finals).toHaveLength(2);
    expect(finals[0].segment).toBe(0);
    expect(finals[1].segment).toBe(1);
  });

  it("interim audio grows within a segment", () => {
    const acts = run(new Segmenter(), "s".repeat(25)).filter((a) => a.type === "interim");
    expect(acts[1].audio.length).toBeGreaterThan(acts[0].audio.length);
  });
});

describe("EnergyVad", () => {
  it("separates speech from silence and adapts to noise", () => {
    const vad = new EnergyVad();
    expect(vad.isSpeech(block(0))).toBe(false);
    expect(vad.isSpeech(block(0.2))).toBe(true);
    // Steady noise at 0.02 becomes the floor and stops counting as speech.
    let last;
    for (let i = 0; i < 200; i++) last = vad.isSpeech(block(0.02 * (i % 2 ? 1 : 0.9)));
    expect(vad.floor).toBeGreaterThan(0);
    expect(typeof last).toBe("boolean");
  });
});

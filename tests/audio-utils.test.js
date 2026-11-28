import { describe, it, expect } from "vitest";
import { downsample, rms, concat, cleanTranscript } from "../src/asr/audio-utils.js";

describe("downsample", () => {
  it("keeps length ratio 48k -> 16k", () => {
    expect(downsample(new Float32Array(4800), 48000, 16000).length).toBe(1600);
  });
  it("handles non-integer ratio 44.1k -> 16k", () => {
    expect(downsample(new Float32Array(44100), 44100, 16000).length).toBe(16000);
  });
  it("averages blocks", () => {
    const out = downsample(Float32Array.from([1, 1, 1, 0, 0, 0]), 3, 1);
    expect(Array.from(out)).toEqual([1, 0]);
  });
  it("copies when rates match and rejects upsampling", () => {
    const a = Float32Array.from([0.5]);
    expect(downsample(a, 16000, 16000)).not.toBe(a);
    expect(() => downsample(a, 8000, 16000)).toThrow();
  });
});

describe("rms / concat", () => {
  it("rms of constant and empty", () => {
    expect(rms(Float32Array.from([0.5, -0.5]))).toBeCloseTo(0.5);
    expect(rms(new Float32Array(0))).toBe(0);
  });
  it("concat joins in order", () => {
    expect(Array.from(concat([Float32Array.from([1]), Float32Array.from([2, 3])]))).toEqual([1, 2, 3]);
  });
});

describe("cleanTranscript", () => {
  it("drops non-speech markers", () => {
    expect(cleanTranscript(" [BLANK_AUDIO] ")).toBe("");
    expect(cleanTranscript("(music) ♪")).toBe("");
  });
  it("drops lone hallucinations", () => {
    expect(cleanTranscript(" Thank you.")).toBe("");
    expect(cleanTranscript("you")).toBe("");
  });
  it("keeps real speech and trims markers", () => {
    expect(cleanTranscript(" Where is the toilet? [BLANK_AUDIO]")).toBe("Where is the toilet?");
    expect(cleanTranscript("Thank you, doctor.")).toBe("Thank you, doctor.");
  });
});

import { describe, it, expect } from "vitest";
import { PhraseStore, compactSample, cleanLabel, STORAGE_KEY, MAX_STORED_FRAMES } from "../src/signs/teach.js";

const hand = (x) => Array.from({ length: 42 }, (_, i) => (i % 2 ? 0.5 - Math.floor(i / 8) * 0.02 : x + (i % 10) * 0.003));
const frames = (n, x0 = 0.3) => Array.from({ length: n }, (_, i) => ({ h: [hand(x0 + i * 0.005), null], s: [0.6, 0.7, 0.4, 0.7] }));

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m };
}

describe("cleanLabel / compactSample", () => {
  it("trims and collapses whitespace", () => {
    expect(cleanLabel("  thank   you ")).toBe("thank you");
    expect(cleanLabel("   ")).toBe("");
  });
  it("thins and rounds samples", () => {
    const s = compactSample(frames(100), 1.7777777);
    expect(s.frames).toHaveLength(MAX_STORED_FRAMES);
    expect(s.aspect).toBe(1.778);
    expect(String(s.frames[0].h[0][0]).split(".")[1]?.length ?? 0).toBeLessThanOrEqual(3);
    expect(s.frames[0].h[1]).toBeNull();
  });
});

describe("PhraseStore", () => {
  it("adds, counts, removes", () => {
    const st = new PhraseStore();
    st.add("TOILET", compactSample(frames(20), 1));
    st.add("TOILET", compactSample(frames(20), 1));
    st.add("WATER", compactSample(frames(20, 0.5), 1));
    expect(st.labels()).toEqual(["TOILET", "WATER"]);
    expect(st.count("TOILET")).toBe(2);
    st.removeLast("WATER");
    expect(st.labels()).toEqual(["TOILET"]);
    st.remove("TOILET");
    expect(st.totalSamples).toBe(0);
  });

  it("rejects empty labels and bad samples", () => {
    const st = new PhraseStore();
    expect(() => st.add(" ", compactSample(frames(10), 1))).toThrow();
    expect(() => st.add("A", { aspect: 1, frames: [{ h: [[1, 2], null] }] })).toThrow();
  });

  it("builds a cached model that resets on change", () => {
    const st = new PhraseStore();
    st.add("A", compactSample(frames(20), 1));
    const m1 = st.model();
    expect(st.model()).toBe(m1);
    expect(m1.examples[0].feat).toHaveLength(32);
    st.add("A", compactSample(frames(20), 1));
    expect(st.model()).not.toBe(m1);
  });

  it("round-trips through JSON and storage", () => {
    const st = new PhraseStore();
    st.add("HELLO", compactSample(frames(30), 1.5));
    const storage = memoryStorage();
    expect(st.save(storage)).toBeNull();
    expect(storage.m.has(STORAGE_KEY)).toBe(true);
    const back = new PhraseStore();
    expect(back.load(storage)).toBeNull();
    expect(back.count("HELLO")).toBe(1);
    expect(JSON.parse(JSON.stringify(back.toJSON()))).toEqual(JSON.parse(JSON.stringify(st.toJSON())));
  });

  it("imports by merging, skips invalid samples, rejects foreign files", () => {
    const st = new PhraseStore();
    st.add("A", compactSample(frames(10), 1));
    const file = { app: "hunu", kind: "phrases", version: 1, phrases: { A: [compactSample(frames(10), 1), { bad: true }], B: [compactSample(frames(10), 1)] } };
    expect(st.importJSON(file)).toEqual({ phrases: 2, samples: 2, skipped: 1 });
    expect(st.count("A")).toBe(2);
    expect(() => st.importJSON({ hello: 1 })).toThrow(/not a Hụnụ/);
    expect(() => st.importJSON({ ...file, version: 9 })).toThrow(/version/);
  });

  it("reports storage problems instead of throwing", () => {
    const st = new PhraseStore();
    st.add("A", compactSample(frames(10), 1));
    const full = { setItem: () => { const e = new Error("full"); e.name = "QuotaExceededError"; throw e; } };
    expect(st.save(full)).toMatch(/full/);
    const blocked = { getItem: () => { throw new Error("denied"); } };
    expect(new PhraseStore().load(blocked)).toMatch(/blocks storage/);
    expect(new PhraseStore().load({ getItem: () => "{not json" })).toMatch(/could not be read/);
  });
});

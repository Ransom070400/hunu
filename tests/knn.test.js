import { describe, it, expect } from "vitest";
import { buildModel, classify, intraClassMeans, leaveOneOut } from "../src/signs/knn.js";

// Toy "signs": 1-D trajectories. Each class has a shape; samples add noise and time jitter.
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const SHAPES = {
  HELLO: (t) => Math.sin(t * Math.PI * 2),
  TOILET: (t) => t * 2 - 1,
  WATER: (t) => (t < 0.5 ? 1 : -1),
};
function sample(fn, rand, noise = 0.08) {
  const shift = (rand() - 0.5) * 0.1;
  return Array.from({ length: 32 }, (_, i) => {
    const t = Math.min(1, Math.max(0, i / 31 + shift));
    return [fn(t) + (rand() - 0.5) * noise, fn(t) * 0.5 + (rand() - 0.5) * noise];
  });
}
function dataset(perClass = 5, seed = 7) {
  const rand = rng(seed);
  const ex = [];
  for (const [label, fn] of Object.entries(SHAPES)) for (let i = 0; i < perClass; i++) ex.push({ label, feat: sample(fn, rand) });
  return ex;
}

describe("knn", () => {
  it("computes intra-class means", () => {
    const { means, global } = intraClassMeans(dataset());
    expect(Object.keys(means).sort()).toEqual(["HELLO", "TOILET", "WATER"]);
    expect(global).toBeGreaterThan(0);
  });

  it("recognises fresh samples of taught classes", () => {
    const model = buildModel(dataset());
    const rand = rng(99);
    let ok = 0;
    for (const [label, fn] of Object.entries(SHAPES)) {
      for (let i = 0; i < 4; i++) if (classify(model, sample(fn, rand)).label === label) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(11); // of 12
  });

  it("rejects an untaught sign as too far", () => {
    const model = buildModel(dataset());
    const unknown = Array.from({ length: 32 }, () => [3, -3]);
    const r = classify(model, unknown);
    expect(r.label).toBeNull();
    expect(r.reason).toBe("too-far");
  });

  it("rejects when neighbours disagree", () => {
    const ex = [
      { label: "A", feat: [[0]] }, { label: "B", feat: [[0.01]] }, { label: "C", feat: [[0.02]] },
      { label: "A", feat: [[0.5]] }, { label: "B", feat: [[0.5]] }, { label: "C", feat: [[0.5]] },
    ];
    expect(classify(buildModel(ex), [[0.01]]).reason).toBe("no-majority");
  });

  it("needs data", () => {
    expect(classify(buildModel([]), [[0]]).reason).toBe("not-enough-data");
    expect(classify(buildModel([{ label: "A", feat: [[0]] }]), [[0]]).reason).toBe("not-enough-data");
  });

  it("leave-one-out scores a clean dataset highly", () => {
    const r = leaveOneOut(buildModel(dataset()));
    expect(r.total).toBe(15);
    expect(r.correct).toBeGreaterThanOrEqual(13);
    expect(r.perLabel.HELLO.total).toBe(5);
  });
});

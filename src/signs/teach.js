/**
 * Phrase store for teach mode: the samples the user records, kept in memory,
 * saved to localStorage (best effort) and shareable as a JSON file.
 *
 * Stored samples are raw landmarks (not features), so features can improve
 * later without re-recording. File format:
 *   { app: "hunu", kind: "phrases", version: 1,
 *     phrases: { "TOILET": [ { aspect, frames: [ { h: [slot|null, slot|null], s } ] } ] } }
 */
import { thinFrames, sampleFeatures } from "./features.js";
import { buildModel } from "./knn.js";

export const STORAGE_KEY = "hunu.phrases.v1";
export const MAX_STORED_FRAMES = 48;
export const SAMPLES_PER_PHRASE = 5;
const MAX_LABEL = 40;

const round = (v) => Math.round(v * 1000) / 1000;
const roundArr = (a) => (a ? a.map(round) : null);

/** Clean a user-typed phrase. Returns "" if unusable. */
export function cleanLabel(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL);
}

/** Compact a recorded sample for storage. */
export function compactSample(frames, aspect) {
  return {
    aspect: round(aspect),
    frames: thinFrames(frames, MAX_STORED_FRAMES).map((f) => ({ h: [roundArr(f.h[0]), roundArr(f.h[1])], s: roundArr(f.s) })),
  };
}

function validSlot(h) {
  return h === null || (Array.isArray(h) && h.length === 42 && h.every(Number.isFinite));
}

function validSample(s) {
  return (
    s && typeof s === "object" && Number.isFinite(s.aspect) && s.aspect > 0 &&
    Array.isArray(s.frames) && s.frames.length >= 2 && s.frames.length <= 400 &&
    s.frames.every((f) => f && Array.isArray(f.h) && f.h.length === 2 && f.h.every(validSlot) &&
      (f.s === null || f.s === undefined || (Array.isArray(f.s) && f.s.length === 4 && f.s.every(Number.isFinite))))
  );
}

export class PhraseStore {
  constructor() {
    this.phrases = new Map(); // label -> samples[]
    this._feat = new WeakMap(); // sample -> features (cache)
    this._model = null;
  }

  labels() {
    return [...this.phrases.keys()];
  }

  count(label) {
    return this.phrases.get(label)?.length ?? 0;
  }

  get totalSamples() {
    let n = 0;
    for (const s of this.phrases.values()) n += s.length;
    return n;
  }

  add(label, sample) {
    const l = cleanLabel(label);
    if (!l) throw new Error("Type a phrase first.");
    if (!validSample(sample)) throw new Error("That sample was not valid.");
    if (!this.phrases.has(l)) this.phrases.set(l, []);
    this.phrases.get(l).push(sample);
    this._model = null;
    return l;
  }

  removeLast(label) {
    const list = this.phrases.get(label);
    if (!list) return;
    list.pop();
    if (!list.length) this.phrases.delete(label);
    this._model = null;
  }

  remove(label) {
    this.phrases.delete(label);
    this._model = null;
  }

  clear() {
    this.phrases.clear();
    this._model = null;
  }

  /** k-NN model over all samples (cached until the store changes). */
  model() {
    if (this._model) return this._model;
    const examples = [];
    for (const [label, samples] of this.phrases) {
      for (const s of samples) {
        if (!this._feat.has(s)) this._feat.set(s, sampleFeatures(s));
        examples.push({ label, feat: this._feat.get(s) });
      }
    }
    this._model = buildModel(examples);
    return this._model;
  }

  toJSON() {
    return { app: "hunu", kind: "phrases", version: 1, phrases: Object.fromEntries(this.phrases) };
  }

  /**
   * Merge phrases from parsed JSON. Invalid samples are skipped.
   * @returns {{ phrases: number, samples: number, skipped: number }}
   */
  importJSON(obj, { replace = false } = {}) {
    if (!obj || obj.app !== "hunu" || obj.kind !== "phrases" || typeof obj.phrases !== "object") {
      throw new Error("This is not a Hụnụ phrase file.");
    }
    if (obj.version !== 1) throw new Error(`Unsupported phrase file version ${obj.version}.`);
    if (replace) this.clear();
    let phrases = 0, samples = 0, skipped = 0;
    for (const [rawLabel, list] of Object.entries(obj.phrases)) {
      const label = cleanLabel(rawLabel);
      if (!label || !Array.isArray(list)) {
        skipped += Array.isArray(list) ? list.length : 1;
        continue;
      }
      let added = 0;
      for (const s of list) {
        if (validSample(s)) {
          this.add(label, s);
          added++;
        } else skipped++;
      }
      if (added) phrases++;
      samples += added;
    }
    return { phrases, samples, skipped };
  }

  /** @returns {string|null} an error message, or null on success */
  save(storage = globalThis.localStorage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(this.toJSON()));
      return null;
    } catch (err) {
      return err?.name === "QuotaExceededError"
        ? "Browser storage is full. Export your phrases to a file to keep them."
        : "Could not save phrases in this browser. Export them to a file to keep them.";
    }
  }

  /** @returns {string|null} an error message, or null (also when nothing was saved) */
  load(storage = globalThis.localStorage) {
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      return "This browser blocks storage, so taught phrases will not be remembered. Use Export.";
    }
    if (!raw) return null;
    try {
      this.importJSON(JSON.parse(raw), { replace: true });
      return null;
    } catch {
      return "Saved phrases could not be read. Import a phrase file if you have one.";
    }
  }
}

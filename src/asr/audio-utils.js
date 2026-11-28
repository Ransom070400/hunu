/**
 * Pure audio helpers for the Whisper caption path. No DOM, no Web Audio.
 */

/**
 * Downsample mono PCM by box-averaging (a cheap low-pass), e.g. 48 kHz -> 16 kHz.
 * Works for non-integer ratios. Returns a new Float32Array.
 */
export function downsample(input, fromRate, toRate) {
  if (toRate === fromRate) return Float32Array.from(input);
  if (toRate > fromRate) throw new Error("downsample: target rate must be lower");
  const ratio = fromRate / toRate;
  const outLength = Math.floor(input.length / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

/** Root mean square level of a PCM block (0 for empty). */
export function rms(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/** Concatenate Float32Array chunks. */
export function concat(chunks) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

// Things Whisper tends to "hear" in silence or noise.
const HALLUCINATIONS = new Set([
  "you", "thank you", "thanks for watching", "thank you for watching",
  "bye", "okay", "so", "uh", "um", "hmm",
]);

/**
 * Clean a Whisper transcript. Returns "" for non-speech output such as
 * "[BLANK_AUDIO]", "(music)", "♪" or a lone known hallucination.
 */
export function cleanTranscript(text) {
  if (!text) return "";
  let t = text
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, " ") // [BLANK_AUDIO], (music), *cough*
    .replace(/[♪♫]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const bare = t.toLowerCase().replace(/[^a-z' ]/g, "").trim();
  if (!bare || HALLUCINATIONS.has(bare)) return "";
  return t;
}

/**
 * Whisper speech-to-text in a Web Worker (Transformers.js), so the UI and
 * hand tracking stay smooth. Audio never leaves the browser; only the model
 * weights are downloaded (once, then cached by the browser).
 *
 * Messages in:  { type: "load", model }
 *               { type: "transcribe", id, audio: Float32Array (16 kHz mono) }
 * Messages out: { type: "progress", file, progress }   (0..100)
 *               { type: "ready", device }
 *               { type: "result", id, text, ms }
 *               { type: "error", id?, message }
 */
import { pipeline, env } from "@huggingface/transformers";

env.allowLocalModels = false;

let asr = null;

async function pickDevice() {
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (adapter?.features.has("shader-f16")) return { device: "webgpu", dtype: "fp16" };
  } catch {
    // no WebGPU, fall through
  }
  return { device: "wasm", dtype: "q8" };
}

async function load(model) {
  let { device, dtype } = await pickDevice();
  const progress_callback = (p) => {
    if (p.status === "progress") postMessage({ type: "progress", file: p.file, progress: p.progress });
  };
  try {
    asr = await pipeline("automatic-speech-recognition", model, { device, dtype, progress_callback });
  } catch (err) {
    if (device === "wasm") throw err;
    // WebGPU can fail on some drivers; retry on CPU.
    device = "wasm";
    asr = await pipeline("automatic-speech-recognition", model, { device, dtype: "q8", progress_callback });
  }
  // Warm up so the first real caption is not slow.
  await asr(new Float32Array(16000));
  postMessage({ type: "ready", device });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      await load(data.model);
    } else if (data.type === "transcribe") {
      if (!asr) throw new Error("Whisper is not loaded yet");
      const t0 = performance.now();
      const out = await asr(data.audio);
      postMessage({ type: "result", id: data.id, text: out.text ?? "", ms: Math.round(performance.now() - t0) });
    }
  } catch (err) {
    postMessage({ type: "error", id: data.id, message: err?.message ?? String(err) });
  }
};

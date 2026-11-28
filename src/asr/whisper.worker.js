/**
 * Whisper speech-to-text in a Web Worker (Transformers.js), so the UI and
 * hand tracking stay smooth. Audio never leaves the browser; only the model
 * weights are downloaded (once, then cached by the browser).
 *
 * Messages in:  { type: "load", model, device: "auto" | "wasm" }
 *               { type: "transcribe", id, audio: Float32Array (16 kHz mono) }
 * Messages out: { type: "device", device }
 *               { type: "progress", file, loaded, total }   (bytes)
 *               { type: "ready", device }
 *               { type: "result", id, text, ms }
 *               { type: "error", id?, message }
 */
import { pipeline, env } from "@huggingface/transformers";

env.allowLocalModels = false;

let asr = null;

// Probed Nov 2026 with onnxruntime-web 1.31: the fp16 merged decoder fails to
// load ("invalid model"), fp32 on WebGPU is fast (~0.7 s per 3 s chunk) and
// q8 on CPU is small (41 MB) but slower (~1 to 3 s per chunk).
const CONFIGS = {
  webgpu: { device: "webgpu", dtype: "fp32" },
  wasm: { device: "wasm", dtype: "q8" },
};

async function hasWebGpu() {
  try {
    return !!(await navigator.gpu?.requestAdapter());
  } catch {
    return false;
  }
}

/** want: "auto" | "wasm". A failed WebGPU load is retried by the main thread in a fresh worker. */
async function load(model, want) {
  const cfg = want === "wasm" || !(await hasWebGpu()) ? CONFIGS.wasm : CONFIGS.webgpu;
  postMessage({ type: "device", device: cfg.device });
  asr = await pipeline("automatic-speech-recognition", model, {
    ...cfg,
    progress_callback: (p) => {
      if (p.status === "progress") postMessage({ type: "progress", file: p.file, loaded: p.loaded, total: p.total });
    },
  });
  // Warm up so the first real caption is not slow.
  await asr(new Float32Array(16000));
  postMessage({ type: "ready", device: cfg.device });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      await load(data.model, data.device ?? "auto");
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

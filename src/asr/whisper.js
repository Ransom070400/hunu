/**
 * Whisper caption engine: mic track -> AudioWorklet -> 16 kHz -> Segmenter
 * -> Web Worker (Transformers.js). Everything runs in this browser.
 */
import { downsample, cleanTranscript } from "./audio-utils.js";
import { Segmenter, EnergyVad } from "./segmenter.js";
import { rms } from "./audio-utils.js";

const DEBUG = new URLSearchParams(location.search).get("debug") === "1";

export const WHISPER_MODEL = "onnx-community/whisper-tiny.en";

// Tiny worklet that forwards ~2048-sample blocks of channel 0.
const WORKLET_SRC = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor("hunu-tap", Tap);`;

/**
 * Start a worker and load the model. Resolves { worker, device }.
 * On failure the worker is terminated and the error carries `.device`.
 */
function loadWorker(want, onState) {
  const worker = new Worker(new URL("./whisper.worker.js", import.meta.url), { type: "module" });
  const files = new Map(); // file -> { loaded, total }
  let device = want;
  onState("loading", "Loading Whisper...");
  return new Promise((resolve, reject) => {
    const fail = (message) => {
      worker.terminate();
      const err = new Error("Whisper could not load: " + message);
      err.device = device;
      reject(err);
    };
    worker.onerror = (e) => fail(e.message || "worker crashed");
    worker.addEventListener("message", function onMsg({ data }) {
      if (data.type === "device") device = data.device;
      if (data.type === "progress" && data.total) {
        files.set(data.file, { loaded: data.loaded, total: data.total });
        let loaded = 0, total = 0;
        for (const f of files.values()) { loaded += f.loaded; total += f.total; }
        onState("loading", `Loading Whisper ${Math.round((loaded / total) * 100)}% (${Math.round(total / 1e6)} MB, once)`);
      }
      if (data.type === "ready") {
        worker.removeEventListener("message", onMsg);
        worker.onerror = null;
        resolve({ worker, device: data.device });
      }
      if (data.type === "error" && data.id === undefined) {
        worker.removeEventListener("message", onMsg);
        fail(data.message);
      }
    });
    worker.postMessage({ type: "load", model: WHISPER_MODEL, device: want });
  });
}

/**
 * @param {object} p
 * @param {MediaStreamTrack} p.track
 * @param {() => boolean | null} p.speechHint  robot DOA speech flag, or null if unknown
 * @param {(text: string) => void} p.onInterim
 * @param {(text: string) => void} p.onFinal
 * @param {(state: string, detail?: string) => void} p.onState  "loading" | "ready" | "needs-gesture"
 */
export async function startWhisper({ track, speechHint, onInterim, onFinal, onState }) {
  let worker, device;
  try {
    ({ worker, device } = await loadWorker("auto", onState));
  } catch (err) {
    if (err.device !== "webgpu") throw err;
    console.warn("[hunu] Whisper on WebGPU failed, retrying on CPU", err);
    ({ worker, device } = await loadWorker("wasm", onState));
  }

  // Audio capture.
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = ctx.createMediaStreamSource(new MediaStream([track]));
  const tap = new AudioWorkletNode(ctx, "hunu-tap");
  const sink = ctx.createGain();
  sink.gain.value = 0; // keep the graph pulled without playing anything
  source.connect(tap).connect(sink).connect(ctx.destination);

  const seg = new Segmenter();
  const vad = new EnergyVad();

  // Worker queue: finals always run, interims only when idle.
  let busy = false;
  let nextId = 0;
  const finals = [];
  let pendingInterim = null;
  let finalizedSegment = -1;
  const inflight = new Map();

  const pump = () => {
    if (busy) return;
    const job = finals.shift() ?? pendingInterim;
    if (!job) return;
    if (job === pendingInterim) pendingInterim = null;
    busy = true;
    const id = nextId++;
    inflight.set(id, job);
    worker.postMessage({ type: "transcribe", id, audio: job.audio }, [job.audio.buffer]);
  };

  worker.addEventListener("message", ({ data }) => {
    if (data.type !== "result" && data.type !== "error") return;
    const job = inflight.get(data.id);
    inflight.delete(data.id);
    busy = false;
    if (DEBUG) console.info("[hunu] whisper", job?.type, job?.segment, `${data.ms}ms`, JSON.stringify(data.text));
    if (job && data.type === "result") {
      const text = cleanTranscript(data.text);
      if (job.type === "final") {
        finalizedSegment = Math.max(finalizedSegment, job.segment);
        onInterim("");
        if (text) onFinal(text);
      } else if (job.segment > finalizedSegment && text) {
        onInterim(text);
      }
    } else if (data.type === "error") {
      console.warn("[hunu] whisper chunk failed", data.message);
    }
    pump();
  });

  let dbgAt = 0;
  tap.port.onmessage = ({ data }) => {
    const block = downsample(data, ctx.sampleRate, 16000);
    const hint = speechHint();
    const speech = hint ?? vad.isSpeech(block);
    if (DEBUG && performance.now() - dbgAt > 1000) {
      dbgAt = performance.now();
      console.info("[hunu] audio " + JSON.stringify({ rate: ctx.sampleRate, state: ctx.state, rms: +rms(block).toFixed(4), speech, hint, floor: +vad.floor.toFixed(4) }));
    }
    for (const a of seg.push(block, speech, performance.now())) {
      if (a.type === "final") {
        pendingInterim = null;
        finals.push(a);
      } else {
        pendingInterim = a;
      }
    }
    pump();
  };

  if (ctx.state === "suspended") {
    onState("needs-gesture");
  } else {
    onState("ready", `Whisper (${device === "webgpu" ? "GPU" : "CPU"})`);
  }

  return {
    name: "whisper",
    resume: async () => {
      await ctx.resume();
      onState("ready", `Whisper (${device === "webgpu" ? "GPU" : "CPU"})`);
    },
    stop: () => {
      tap.port.onmessage = null;
      source.disconnect();
      ctx.close().catch(() => {});
      worker.terminate();
    },
  };
}

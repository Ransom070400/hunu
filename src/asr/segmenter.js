/**
 * Pure speech segmentation for chunked ASR. Time is passed in, so it is
 * fully testable.
 *
 * Feed it 16 kHz audio blocks with a speech flag. It returns actions:
 *   { type: "interim", audio, segment }  partial audio so far (greyed caption)
 *   { type: "final",   audio, segment }  a finished utterance (full caption)
 */
import { concat, rms } from "./audio-utils.js";

export const SEGMENT_DEFAULTS = {
  sampleRate: 16000,
  preRollMs: 300,      // keep audio from just before speech starts
  hangoverMs: 600,     // silence that ends an utterance
  interimEveryMs: 1000,
  maxMs: 5000,         // force a final chunk after this long
  minSpeechMs: 250,    // ignore blips shorter than this
};

export class Segmenter {
  constructor(opts = {}) {
    this.o = { ...SEGMENT_DEFAULTS, ...opts };
    this.segment = 0;
    this._reset();
    this.preRoll = [];
    this.preRollLen = 0;
  }

  _reset() {
    this.active = false;
    this.chunks = [];
    this.length = 0;
    this.speechMs = 0;
    this.lastSpeechAt = 0;
    this.lastInterimAt = 0;
  }

  _ms(samples) {
    return (samples / this.o.sampleRate) * 1000;
  }

  _keepPreRoll(block) {
    this.preRoll.push(block);
    this.preRollLen += block.length;
    const max = (this.o.preRollMs / 1000) * this.o.sampleRate;
    while (this.preRoll.length > 1 && this.preRollLen - this.preRoll[0].length >= max) {
      this.preRollLen -= this.preRoll.shift().length;
    }
  }

  _final(now) {
    const out = [];
    if (this.speechMs >= this.o.minSpeechMs) {
      out.push({ type: "final", audio: concat(this.chunks), segment: this.segment });
    }
    this.segment++;
    return out;
  }

  /** @returns {Array<{type, audio, segment}>} */
  push(block, isSpeech, now) {
    if (!this.active) {
      if (!isSpeech) {
        this._keepPreRoll(block);
        return [];
      }
      this.active = true;
      this.chunks = [...this.preRoll];
      this.length = this.preRollLen;
      this.preRoll = [];
      this.preRollLen = 0;
      this.lastInterimAt = now;
    }

    this.chunks.push(block);
    this.length += block.length;
    if (isSpeech) {
      this.speechMs += this._ms(block.length);
      this.lastSpeechAt = now;
    }

    if (now - this.lastSpeechAt > this.o.hangoverMs) {
      const out = this._final(now);
      this._reset();
      return out;
    }
    if (this._ms(this.length) >= this.o.maxMs) {
      const out = this._final(now);
      // Still talking: continue straight into a new segment.
      this.chunks = [];
      this.length = 0;
      this.speechMs = 0;
      this.lastInterimAt = now;
      return out;
    }
    if (now - this.lastInterimAt >= this.o.interimEveryMs && this.speechMs >= this.o.minSpeechMs) {
      this.lastInterimAt = now;
      return [{ type: "interim", audio: concat(this.chunks), segment: this.segment }];
    }
    return [];
  }
}

/**
 * Energy voice activity detector with an adaptive noise floor. Used when the
 * robot's mic array does not give us `doa.speech_detected` (webcam mode).
 */
export class EnergyVad {
  constructor({ minLevel = 0.012, ratio = 3, floorAlpha = 0.05 } = {}) {
    this.minLevel = minLevel;
    this.ratio = ratio;
    this.floorAlpha = floorAlpha;
    this.floor = minLevel / ratio;
  }

  isSpeech(block) {
    const level = rms(block);
    const speech = level > Math.max(this.minLevel, this.floor * this.ratio);
    // Track the noise floor only during non-speech, slowly.
    if (!speech) this.floor += this.floorAlpha * (level - this.floor);
    return speech;
  }
}

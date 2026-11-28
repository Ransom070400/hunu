import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createTurnTaking, ANTENNA_POSES, TURN } from "../src/turn.js";

function fakeReachy() {
  const log = { head: [], antennas: [] };
  return {
    log,
    ensureAwake: async () => true,
    setHeadRpyDeg: (r, p, y) => log.head.push(y),
    setAntennasDeg: (r, l) => log.antennas.push([r, l]),
  };
}

describe("turn-taking controller", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "performance"] }));
  afterEach(() => vi.useRealTimers());

  it("turns left, then right, then goes idle, at <= 10 Hz", async () => {
    const reachy = fakeReachy();
    let doa = { angle: Math.PI / 2, speech_detected: false };
    const modes = [];
    const turn = createTurnTaking({ reachy, doa: () => doa, onMode: (m) => modes.push(m), onWarn: () => {} });
    await turn.start();

    doa = { angle: 0, speech_detected: true }; // voice on the left
    vi.advanceTimersByTime(2000);
    expect(modes.at(-1)).toBe("listening");
    expect(reachy.log.head.at(-1)).toBeGreaterThan(55);
    expect(reachy.log.head.at(-1)).toBeLessThanOrEqual(TURN.maxYawDeg);
    expect(reachy.log.antennas.at(-1)).toEqual(ANTENNA_POSES.listening);

    doa = { angle: Math.PI, speech_detected: true }; // voice on the right
    vi.advanceTimersByTime(2000);
    expect(reachy.log.head.at(-1)).toBeLessThan(-55);

    const sent = reachy.log.head.length;
    doa = { angle: Math.PI, speech_detected: false };
    vi.advanceTimersByTime(TURN.idleAfterMs + 3000);
    expect(modes.at(-1)).toBe("idle");
    expect(Math.abs(reachy.log.head.at(-1))).toBeLessThan(2);
    expect(reachy.log.antennas.at(-1)).toEqual(ANTENNA_POSES.idle);
    expect(reachy.log.head.length).toBeGreaterThan(sent);

    // Rate: total commands never exceed one head + one antenna per 100 ms tick.
    const ticks = (2000 + 2000 + TURN.idleAfterMs + 3000) / TURN.tickMs;
    expect(reachy.log.head.length).toBeLessThanOrEqual(ticks);
    turn.stop();
  });

  it("ignores speech blips shorter than the gate", async () => {
    const reachy = fakeReachy();
    let doa = { angle: 0, speech_detected: false };
    const turn = createTurnTaking({ reachy, doa: () => doa, onMode: () => {}, onWarn: () => {} });
    await turn.start();
    doa = { angle: 0, speech_detected: true };
    vi.advanceTimersByTime(200);
    doa = { angle: 0, speech_detected: false };
    vi.advanceTimersByTime(1000);
    expect(turn.mode).toBe("idle");
    expect(Math.max(0, ...reachy.log.head)).toBeLessThan(1);
    turn.stop();
  });

  it("watching pauses turning and tilts antennas; flip mirrors", async () => {
    const reachy = fakeReachy();
    let doa = { angle: 0, speech_detected: true };
    const turn = createTurnTaking({ reachy, doa: () => doa, onMode: () => {}, onWarn: () => {} });
    turn.setFlip(true);
    await turn.start();
    vi.advanceTimersByTime(2000);
    expect(reachy.log.head.at(-1)).toBeLessThan(-55); // flipped: left voice -> negative yaw
    const yawBefore = reachy.log.head.at(-1);
    turn.setWatching(true);
    doa = { angle: Math.PI, speech_detected: true };
    vi.advanceTimersByTime(2000);
    expect(turn.mode).toBe("watching");
    expect(reachy.log.head.at(-1)).toBe(yawBefore);
    expect(reachy.log.antennas.at(-1)).toEqual(ANTENNA_POSES.watching);
    turn.setFlip(false);
    turn.stop();
  });

  it("wiggles then settles back", async () => {
    const reachy = fakeReachy();
    const turn = createTurnTaking({ reachy, doa: () => ({ angle: 1.5, speech_detected: true }), onMode: () => {}, onWarn: () => {} });
    await turn.start();
    vi.advanceTimersByTime(1500);
    turn.wiggle();
    vi.advanceTimersByTime(1000);
    const recent = reachy.log.antennas.slice(-12).map(([r]) => r);
    expect(new Set(recent).size).toBeGreaterThan(2);
    expect(reachy.log.antennas.at(-1)).toEqual(ANTENNA_POSES.listening);
    turn.stop();
  });

  it("starts from the reported antenna position and never jumps more than the step", async () => {
    const reachy = fakeReachy();
    reachy.robotState = { antennas: [-0.1745, 0.1745] }; // rest, about -10 / +10 deg
    const turn = createTurnTaking({ reachy, doa: () => null, onMode: () => {}, onWarn: () => {} });
    await turn.start();
    vi.advanceTimersByTime(3000); // idle: ease down
    const seq = [[-10, 10], ...reachy.log.antennas];
    for (let i = 1; i < seq.length; i++) {
      expect(Math.abs(seq[i][0] - seq[i - 1][0])).toBeLessThanOrEqual(TURN.antennaMaxStepDeg + 0.01);
    }
    expect(reachy.log.antennas.at(-1)).toEqual(ANTENNA_POSES.idle);
    turn.stop();
  });

  it("warns once when the robot rejects commands", async () => {
    const reachy = fakeReachy();
    reachy.setHeadRpyDeg = () => { throw new Error("channel closed"); };
    const warns = [];
    const turn = createTurnTaking({ reachy, doa: () => ({ angle: 0, speech_detected: true }), onMode: () => {}, onWarn: (w) => warns.push(w) });
    await turn.start();
    vi.advanceTimersByTime(3000);
    expect(warns).toHaveLength(1);
    turn.stop();
  });
});

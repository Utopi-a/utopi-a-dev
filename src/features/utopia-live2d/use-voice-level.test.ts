import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVoiceLevel } from "@/features/utopia-live2d/use-voice-level";

const SAMPLE_RATE = 48000;

/** マイクに届いている音。lowPitched は響きが 500 Hz 付近に集まった声 */
const microphone = { amplitude: 0, lowPitched: true };
const stopTrack = vi.fn();
let frames = new Map<number, FrameRequestCallback>();

class FakeAudioContext {
  sampleRate = SAMPLE_RATE;
  createAnalyser() {
    return {
      fftSize: 2048,
      get frequencyBinCount() {
        return this.fftSize / 2;
      },
      getFloatTimeDomainData: (samples: Float32Array) => samples.fill(microphone.amplitude),
      getFloatFrequencyData: (decibels: Float32Array) => {
        const center = microphone.lowPitched ? 500 : 2500;
        const binHertz = SAMPLE_RATE / 2 / decibels.length;
        decibels.forEach((_, bin) => {
          const isVoiced = Math.abs(bin * binHertz - center) < 200;
          decibels[bin] = microphone.amplitude > 0 && isVoiced ? -30 : Number.NEGATIVE_INFINITY;
        });
      },
    };
  }
  createMediaStreamSource() {
    return { connect: () => {} };
  }
  close() {
    return Promise.resolve();
  }
}

function runFrame() {
  const callbacks = [...frames.values()];
  frames.clear();
  for (const callback of callbacks) {
    callback(0);
  }
}

beforeEach(() => {
  frames = new Map();
  let nextFrame = 1;
  Object.assign(microphone, { amplitude: 0, lowPitched: true });
  stopTrack.mockClear();
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(nextFrame, callback);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => frames.delete(frame));
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] }),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("useVoiceLevel", () => {
  it("響きに合わせてすぼめ具合が変わり、無音で 0 に戻る", async () => {
    const { result } = renderHook(() => useVoiceLevel());
    await act(() => result.current.start());
    microphone.amplitude = 0.1;
    runFrame();
    expect(result.current.levelRef.current).toBeGreaterThan(0.5);
    expect(result.current.roundRef.current).toBe(1);

    microphone.lowPitched = false;
    runFrame();
    expect(result.current.roundRef.current).toBe(0);

    Object.assign(microphone, { amplitude: 0, lowPitched: true });
    runFrame();
    expect(result.current.levelRef.current).toBe(0);
    expect(result.current.roundRef.current).toBe(0);
  });

  it("話している途中で止めても 0 に戻り、以後は書き込まない", async () => {
    const { result } = renderHook(() => useVoiceLevel());
    await act(() => result.current.start());
    microphone.amplitude = 0.1;
    runFrame();
    act(() => result.current.stop());
    runFrame();
    expect(result.current.state).toBe("off");
    expect(result.current.levelRef.current).toBe(0);
    expect(result.current.roundRef.current).toBe(0);
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });
});

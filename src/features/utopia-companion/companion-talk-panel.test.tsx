import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CompanionTalkPanel } from "@/features/utopia-companion/companion-talk-panel";

/** 端末内の読み上げが鳴らしている音。null は鳴っていない状態 */
const speech = vi.hoisted(() => ({
  playing: null as { rms: number; decibels: Float32Array; sampleRate: number } | null,
}));

// 読み上げは 1.7 GB のモデルと Web Audio を使うので、鳴っている音の読み取り口だけを差し替える
vi.mock("@/features/local-llm/irodori-tts/use-irodori-voice", () => {
  const voice = {
    state: { status: "on" },
    turnOn: () => {},
    turnOff: () => {},
    stop: () => {},
    follow: () => {},
    level: () => speech.playing?.rms ?? 0,
    spectrum: () => speech.playing,
  };
  return { useIrodoriVoice: () => voice };
});

/** 24 kHz の読み上げのうち、center（Hz）付近だけが響いている音 */
function speakAround(center: number) {
  const decibels = Float32Array.from({ length: 512 }, (_, bin) =>
    Math.abs((bin * 12000) / 512 - center) < 200 ? -30 : Number.NEGATIVE_INFINITY,
  );
  return { rms: 0.08, decibels, sampleRate: 24000 };
}

let runFrame = () => {};

function renderPanel() {
  let pending: FrameRequestCallback | null = null;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    pending = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    pending = null;
  });
  runFrame = () => pending?.(0);
  const speechLevelRef = { current: 0 };
  const speechRoundRef = { current: 0 };
  const view = render(
    <CompanionTalkPanel
      onReply={() => {}}
      speechLevelRef={speechLevelRef}
      speechRoundRef={speechRoundRef}
    />,
  );
  return { ...view, speechLevelRef, speechRoundRef };
}

afterEach(() => {
  cleanup();
  speech.playing = null;
  vi.unstubAllGlobals();
});

it("読み上げの響きから口のすぼめ具合を書き込み、鳴り終わると 0 に戻す", () => {
  const { speechLevelRef, speechRoundRef } = renderPanel();
  speech.playing = speakAround(500);
  runFrame();
  expect(speechLevelRef.current).toBeGreaterThan(0.5);
  expect(speechRoundRef.current).toBe(1);
  speech.playing = speakAround(2500);
  runFrame();
  expect(speechRoundRef.current).toBe(0);
  speech.playing = speakAround(500);
  runFrame();
  speech.playing = null;
  runFrame();
  expect(speechLevelRef.current).toBe(0);
  expect(speechRoundRef.current).toBe(0);
});

it("読み上げの途中で画面から外れても、口を開けたままにしない", () => {
  const { speechLevelRef, speechRoundRef, unmount } = renderPanel();
  speech.playing = speakAround(500);
  runFrame();
  unmount();
  expect(speechLevelRef.current).toBe(0);
  expect(speechRoundRef.current).toBe(0);
});

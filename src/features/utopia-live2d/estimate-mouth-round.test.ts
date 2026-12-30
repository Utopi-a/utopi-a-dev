import { describe, expect, it } from "vitest";
import { estimateMouthRound } from "@/features/utopia-live2d/estimate-mouth-round";

const SIZE = 1024;

type Formants = [first: number, second: number, third: number];

/** 女性の声の代表的なフォルマント（Hz） */
const vowels = {
  あ: [900, 1500, 2900],
  い: [350, 2700, 3300],
  う: [400, 1300, 2700],
  え: [600, 2300, 3000],
  お: [500, 900, 2800],
} satisfies Record<string, Formants>;

/** 声帯のパルス列をフォルマントの共鳴に通した波形。立ち上がりを除いた SIZE 個を返す */
function synthesizeVowel({
  formants,
  sampleRate,
  pitch = 240,
  noise = 0,
}: {
  formants: Formants;
  sampleRate: number;
  pitch?: number;
  noise?: number;
}) {
  let phase = 0;
  let glottis = 0;
  let wave = Array.from({ length: SIZE * 3 }, () => {
    phase += pitch / sampleRate;
    const pulse = phase >= 1 ? 1 : 0;
    phase %= 1;
    glottis = pulse + glottis * Math.exp((-2 * Math.PI * 300) / sampleRate);
    return glottis;
  });
  for (const formant of formants) {
    const radius = Math.exp((-Math.PI * 100) / sampleRate);
    const feedback = 2 * radius * Math.cos((2 * Math.PI * formant) / sampleRate);
    let previous = 0;
    let beforePrevious = 0;
    wave = wave.map((sample) => {
      const output =
        (1 - feedback + radius ** 2) * sample + feedback * previous - radius ** 2 * beforePrevious;
      beforePrevious = previous;
      previous = output;
      return output;
    });
  }
  const random = createRandom();
  const settled = wave.slice(-SIZE);
  const peak = Math.max(...settled.map(Math.abs));
  return settled.map((sample) => (sample / peak) * 0.3 + (random() * 2 - 1) * noise);
}

/** 毎回同じ列になる 0〜1 の擬似乱数 */
function createRandom() {
  let seed = 1;
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

/** AnalyserNode.getFloatFrequencyData と同じく、Blackman 窓を掛けたフーリエ変換を dB で返す */
function analyse(wave: number[]) {
  const windowed = wave.map((sample, index) => {
    const angle = (2 * Math.PI * index) / SIZE;
    return sample * (0.42 - 0.5 * Math.cos(angle) + 0.08 * Math.cos(2 * angle));
  });
  return Float32Array.from({ length: SIZE / 2 }, (_, bin) => {
    let real = 0;
    let imaginary = 0;
    for (const [index, sample] of windowed.entries()) {
      const angle = (2 * Math.PI * bin * index) / SIZE;
      real += sample * Math.cos(angle);
      imaginary -= sample * Math.sin(angle);
    }
    return 20 * Math.log10(Math.hypot(real, imaginary) / SIZE);
  });
}

// 読み上げは 24 kHz、マイクは端末により 44.1 kHz か 48 kHz
describe.each([24000, 44100, 48000])("%i Hz の声", (sampleRate) => {
  const roundOf = (formants: Formants, options: { pitch?: number; noise?: number } = {}) =>
    estimateMouthRound({
      decibels: analyse(synthesizeVowel({ formants, sampleRate, ...options })),
      sampleRate,
    });

  it.each([200, 260, 320])("高さ %i Hz で、う・お は あ・い・え よりすぼめる", (pitch) => {
    const rounded = [vowels.う, vowels.お].map((formants) => roundOf(formants, { pitch }));
    const open = [vowels.あ, vowels.い, vowels.え].map((formants) => roundOf(formants, { pitch }));
    expect(Math.min(...rounded)).toBeGreaterThan(0.5);
    expect(Math.max(...open)).toBeLessThan(0.3);
  });

  it("小さな雑音が混ざっても、お はすぼめたままにする", () => {
    expect(roundOf(vowels.お, { noise: 0.005 })).toBeGreaterThan(0.5);
  });

  it("息の音（白色雑音）ではすぼめない", () => {
    const random = createRandom();
    const wave = Array.from({ length: SIZE }, () => (random() * 2 - 1) * 0.1);
    expect(estimateMouthRound({ decibels: analyse(wave), sampleRate })).toBe(0);
  });
});

it("完全な無音（-Infinity dB）では 0 を返す", () => {
  const decibels = new Float32Array(SIZE / 2).fill(Number.NEGATIVE_INFINITY);
  expect(estimateMouthRound({ decibels, sampleRate: 48000 })).toBe(0);
});

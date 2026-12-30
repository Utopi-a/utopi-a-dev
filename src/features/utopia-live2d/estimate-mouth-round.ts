/** 声の響きを比べる範囲（Hz）。下は電源のうなり、上は息や雑音の影響が大きいので外す */
const VOICE_BAND = { from: 200, to: 4000 } as const;

/**
 * 振幅の重心（Hz）。round 以下ならすぼめきり、open 以上ならすぼめない。
 * macOS の日本語音声 8 種で伸ばした母音を測ると、う・お は 440〜930、あ は 900〜1290 だった
 */
const CENTROID = { round: 650, open: 980 } as const;

/**
 * 高い帯域と中くらいの帯域（Hz）の強さの差（dB）。い・え は口を横に引いて高い帯域が強まる。
 * 響きの柔らかい声の い は重心が お と同じ高さまで下がるので、重心だけでは除けない。
 * 同じ音声で う・お は -1 以下、い・え は重心の高い 1 件を除いて 4 以上だった
 */
const SPREAD = {
  middle: { from: 900, to: 1800 },
  high: { from: 2000, to: 4000 },
  round: -2,
  open: 2,
} as const;

/** round で 1、open で 0 になる直線。外側は端の値に揃える */
function roundness({ value, round, open }: { value: number; round: number; open: number }) {
  return Math.min(1, Math.max(0, (open - value) / (open - round)));
}

/**
 * 声の周波数分布から口のすぼめ具合を 0〜1 で見積もる。響きが低く寄り、高い帯域が弱いほど大きい。
 * どの母音かは判定しない。decibels は AnalyserNode.getFloatFrequencyData の値
 */
export function estimateMouthRound({
  decibels,
  sampleRate,
}: {
  decibels: Float32Array;
  sampleRate: number;
}) {
  const binHertz = sampleRate / 2 / decibels.length;
  const last = Math.min(decibels.length - 1, Math.floor(VOICE_BAND.to / binHertz));
  let amplitudes = 0;
  let weighted = 0;
  let middlePower = 0;
  let highPower = 0;
  for (let bin = Math.ceil(VOICE_BAND.from / binHertz); bin <= last; bin++) {
    const hertz = bin * binHertz;
    const amplitude = 10 ** (decibels[bin] / 20);
    amplitudes += amplitude;
    weighted += amplitude * hertz;
    if (hertz >= SPREAD.middle.from && hertz < SPREAD.middle.to) {
      middlePower += amplitude ** 2;
    } else if (hertz >= SPREAD.high.from) {
      highPower += amplitude ** 2;
    }
  }
  // 完全な無音では全体が -Infinity dB になり、重心を決められない
  if (amplitudes === 0) {
    return 0;
  }
  const lowResonance = roundness({ value: weighted / amplitudes, ...CENTROID });
  // 高い帯域がなければ横に引いていない。中くらいの帯域もないとき（0/0）に NaN にしない
  const spread =
    highPower === 0 ? Number.NEGATIVE_INFINITY : 10 * Math.log10(highPower / middlePower);
  return lowResonance * roundness({ value: spread, round: SPREAD.round, open: SPREAD.open });
}

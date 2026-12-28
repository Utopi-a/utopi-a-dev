/** 端末は再生中に 30 秒ごとに送るので、1 回届かなくても表示が消えない長さにする。 */
export const LIVE_PLAYBACK_TTL_MS = 75 * 1000;

/** 受信してから now までに進んだ分を足す。曲の長さが分かれば、その先へは進めない。 */
export function computeCurrentPositionMs({
  positionMs,
  durationMs,
  speed,
  expiresAt,
  now,
}: {
  positionMs: number;
  durationMs: number | null;
  speed: number;
  expiresAt: Date;
  now: Date;
}) {
  const receivedAt = expiresAt.getTime() - LIVE_PLAYBACK_TTL_MS;
  // now を決めた後に届いた行を読むと負になりうる
  const elapsedMs = Math.max(now.getTime() - receivedAt, 0);
  return Math.min(Math.round(positionMs + elapsedMs * speed), durationMs ?? Infinity);
}

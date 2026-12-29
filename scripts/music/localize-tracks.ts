import { setTimeout as delay } from "node:timers/promises";
import { getDb } from "../../src/db";
import {
  backfillTrackLocalization,
  isArtworkLookupEnabled,
} from "../../src/features/music/artwork-cache";
import {
  buildListenKeys,
  cleanArtistName,
  cleanTrackTitle,
} from "../../src/features/music/track-identity";

const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function hasLatinName(name: string) {
  return /\p{Script=Latin}/u.test(name) && !JAPANESE.test(name);
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.length === 1 && args[0] === "--apply";
  if (args.length && !apply) {
    console.error("使い方: pnpm dlx tsx scripts/music/localize-tracks.ts [--apply]");
    process.exitCode = 1;
    return;
  }
  if (apply && !isArtworkLookupEnabled()) {
    console.error("日本語名の取得には音楽の公開と画像検索の有効化が必要です。");
    process.exitCode = 1;
    return;
  }

  const sql = getDb().$client;
  try {
    const rows = await sql<
      {
        trackKey: string;
        title: string;
        artist: string;
        durationMs: number;
        releaseMbid: string | null;
      }[]
    >`
      select distinct on (l.track_key)
        l.track_key as "trackKey", l.title, l.artist, l.duration_ms as "durationMs",
        l.release_mbid as "releaseMbid"
      from music_listen l
      left join music_track_localization m using (track_key)
      where m.track_key is null and l.duration_ms > 0
      order by l.track_key, l.listened_at desc
    `;
    const tracks = rows.filter((row) => {
      if (buildListenKeys(row).trackKey !== row.trackKey) {
        throw new Error("Rekey required");
      }
      return hasLatinName(cleanArtistName(row.artist)) || hasLatinName(cleanTrackTitle(row));
    });
    if (!apply) {
      console.log(`確認のみ: 照合対象 ${tracks.length} 曲。実行には --apply を付けてください。`);
      return;
    }

    const totals = { localized: 0, missed: 0, failed: 0, skipped: 0 };
    // 大量の履歴をまとめて外部 API に送らないよう、通常の検索と同じく小分けにする。
    for (let i = 0; i < tracks.length; i += 3) {
      if (i > 0) await delay(1000);
      const batch = await backfillTrackLocalization({ tracks: tracks.slice(i, i + 3) });
      totals.localized += batch.localized;
      totals.missed += batch.missed;
      totals.failed += batch.failed;
      totals.skipped += batch.skipped;
    }
    console.log(totals);
    if (totals.failed > 0) process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch(() => {
  console.error("日本語名の照合を中止しました。DB接続と保存済みの集計キーを確認してください。");
  process.exitCode = 1;
});

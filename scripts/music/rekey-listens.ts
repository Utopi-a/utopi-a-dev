import postgres from "postgres";
import { z } from "zod";
import { buildListenKeys } from "../../src/features/music/track-identity";

type ListenGroup = {
  title: string;
  artist: string;
  track_key: string;
  artist_key: string;
  listens: number;
};
type ArtworkRow = { track_key: string; url: string; itunes_url: string | null; expires_at: Date };

/** 画面にそのまま出してよい文面だけを持つ。DB の内容を含むほかの例外と区別する。 */
class OperatorError extends Error {}

function findChanges(groups: ListenGroup[]) {
  return groups.flatMap((group) => {
    const { trackKey, artistKey } = buildListenKeys(group);
    if (group.track_key === trackKey && group.artist_key === artistKey) return [];
    return [{ ...group, new_track_key: trackKey, new_artist_key: artistKey }];
  });
}

async function rekeyListens({ sql, apply }: { sql: postgres.Sql; apply: boolean }) {
  return sql.begin(apply ? "read write" : "read only", async (transaction) => {
    // 確認から更新までの間に、再生記録・原曲の対応・画像が書き換わらないよう待たせる
    if (apply) {
      await transaction`
        lock table music_listen, music_track_work, music_artwork in share row exclusive mode
      `;
    }
    const groups = await transaction<ListenGroup[]>`
      select title, artist, track_key, artist_key, count(*)::int as listens
      from music_listen
      group by title, artist, track_key, artist_key
    `;
    const changes = findChanges(groups);
    if (changes.length === 0) return { listens: 0, artworks: 0 };

    const change = transaction`
      jsonb_to_recordset(${transaction.json(changes)}) as change(
        title text, artist text, track_key text, artist_key text,
        new_track_key text, new_artist_key text
      )
    `;
    const isChangedListen = transaction`
      listen.title = change.title and listen.artist = change.artist
      and listen.track_key = change.track_key and listen.artist_key = change.artist_key
    `;

    const [works] = await transaction<{ count: number }[]>`
      select count(*)::int as count from music_track_work work
      where exists (
        select 1 from ${change}
        where change.track_key <> change.new_track_key
          and change.track_key in (work.track_key, work.work_key)
      )
    `;
    if (works.count > 0) {
      throw new OperatorError(
        `変わるキーを使う原曲の対応が music_track_work に ${works.count} 件あるため、中止しました。`,
      );
    }

    const [collisions] = await transaction<{ count: number }[]>`
      select count(*)::int as count from (
        select 1 from music_listen listen left join ${change} on ${isChangedListen}
        group by listen.listened_at, coalesce(change.new_track_key, listen.track_key)
        having count(*) > 1
      ) duplicated
    `;
    if (collisions.count > 0) {
      throw new OperatorError(
        `同じ時刻の再生記録が同じ曲になる組が ${collisions.count} 件あるため、中止しました。`,
      );
    }

    // 複数の旧キーが 1 曲にまとまるときは、期限の最も長い画像を使う
    const artworks = await transaction<ArtworkRow[]>`
      select distinct on (change.new_track_key)
        change.new_track_key as track_key, artwork.url, artwork.itunes_url, artwork.expires_at
      from ${change} join music_artwork artwork on artwork.track_key = change.track_key
      where change.track_key <> change.new_track_key
        and artwork.url is not null and artwork.expires_at > now()
        and not exists (
          select 1 from music_artwork known
          where known.track_key = change.new_track_key
            and known.url is not null and known.expires_at > now()
        )
      order by change.new_track_key, artwork.expires_at desc
    `;

    if (apply) {
      await transaction`
        update music_listen listen
        set track_key = change.new_track_key, artist_key = change.new_artist_key
        from ${change} where ${isChangedListen}
      `;
      if (artworks.length > 0) {
        await transaction`
          insert into music_artwork
            ${transaction(artworks, "track_key", "url", "itunes_url", "expires_at")}
          on conflict (track_key) do update
          set url = excluded.url, itunes_url = excluded.itunes_url, expires_at = excluded.expires_at
        `;
      }
    }
    return {
      listens: changes.reduce((total, { listens }) => total + listens, 0),
      artworks: artworks.length,
    };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.length === 1 && args[0] === "--apply";
  if (args.length > 0 && !apply) {
    throw new OperatorError("使い方: pnpm dlx tsx scripts/music/rekey-listens.ts [--apply]");
  }
  // 未設定だと postgres が既定の接続先を使ってしまう
  const url = process.env.DATABASE_URL;
  if (!url) throw new OperatorError("DATABASE_URL を設定してください。");

  const sql = postgres(url, { max: 1, connect_timeout: 10, onnotice: () => {} });
  try {
    const { listens, artworks } = await rekeyListens({ sql, apply });
    console.log(
      apply
        ? `再生記録 ${listens} 件のキーを更新し、画像 ${artworks} 件を引き継ぎました。`
        : `確認のみ: 再生記録 ${listens} 件のキーを更新し、画像 ${artworks} 件を引き継ぎます。書き込むには --apply を付けてください。`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  if (error instanceof OperatorError) {
    console.error(error.message);
  } else {
    // 例外の文面は接続先や曲名を含みうるので、SQLSTATE などの符号だけを出す
    const code = z.object({ code: z.string().regex(/^[A-Z0-9_]+$/) }).safeParse(error);
    console.error(`DB の処理に失敗しました（${code.success ? code.data.code : "原因不明"}）。`);
  }
  process.exitCode = 1;
});

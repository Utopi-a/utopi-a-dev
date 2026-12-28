import { text } from "node:stream/consumers";
import postgres from "postgres";
import { z } from "zod";
import { buildListenKeys, cleanTrackTitle } from "../../src/features/music/track-identity";

const MAX_ENTRIES = 1000;

// PostgreSQL の text には NUL を保存できない
const name = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => !value.includes("\0"));
const entriesSchema = z
  .array(
    z.strictObject({
      title: name,
      artist: name,
      originalTitle: name,
      originalArtist: name,
      isCover: z.boolean(),
    }),
  )
  .min(1)
  .max(MAX_ENTRIES);

type WorkRow = {
  track_key: string;
  work_key: string;
  original_title: string;
  original_artist: string;
  is_cover: boolean;
};
type Entry = { position: number; title: string; artist: string; row: WorkRow };

/** 画面にそのまま出してよい文面だけを持つ。DB や入力の内容を含むほかの例外と区別する。 */
class OperatorError extends Error {}

function parseEntries(input: string): Entry[] {
  let body: unknown;
  try {
    body = JSON.parse(input);
  } catch {
    throw new OperatorError("標準入力が JSON ではありません。");
  }
  const parsed = entriesSchema.safeParse(body);
  if (!parsed.success) {
    // 入力の値や未知の項目名は出さず、場所だけを示す
    const problems = parsed.error.issues.map(({ path: [index, field] }) =>
      index === undefined
        ? `1〜${MAX_ENTRIES} 件の配列を渡してください。`
        : `${Number(index) + 1} 件目: ${field === undefined ? "項目の構成" : String(field)} が不正です。`,
    );
    throw new OperatorError(problems.join("\n"));
  }
  return parsed.data.map(({ title, artist, originalTitle, originalArtist, isCover }, index) => {
    const original = { title: originalTitle, artist: originalArtist };
    return {
      position: index + 1,
      title,
      artist,
      row: {
        track_key: buildListenKeys({ title, artist }).trackKey,
        work_key: buildListenKeys(original).trackKey,
        original_title: cleanTrackTitle(original),
        original_artist: originalArtist,
        is_cover: isCover,
      },
    };
  });
}

function isSameRegistration({ left, right }: { left: WorkRow; right: WorkRow }) {
  return (
    left.work_key === right.work_key &&
    left.original_title === right.original_title &&
    left.original_artist === right.original_artist &&
    left.is_cover === right.is_cover
  );
}

/** 登録済みの行と入力を合わせて矛盾が無いことを確かめ、まだ無い登録だけを返す。 */
function findNewEntries({ entries, registered }: { entries: Entry[]; registered: WorkRow[] }) {
  const problems: string[] = [];
  const rowsByTrack = new Map(registered.map((row) => [row.track_key, row]));
  const newEntries: Entry[] = [];
  for (const entry of entries) {
    const { position, row } = entry;
    const known = rowsByTrack.get(row.track_key);
    if (!known) {
      rowsByTrack.set(row.track_key, row);
      newEntries.push(entry);
    } else if (!isSameRegistration({ left: known, right: row })) {
      problems.push(
        `${position} 件目: 同じ録音に別の内容が登録済みか、入力内で矛盾しています（track_key: ${row.track_key}）。`,
      );
    }
  }

  const workKeys = new Set([...rowsByTrack.values()].map((row) => row.work_key));
  for (const { position, row } of entries) {
    if (row.track_key === row.work_key) {
      problems.push(`${position} 件目: 録音と原曲が同じ曲です。原曲そのものの登録は要りません。`);
    } else if (rowsByTrack.has(row.work_key)) {
      problems.push(
        `${position} 件目: 原曲が別の曲の録音として登録されています（track_key: ${row.work_key}）。`,
      );
    } else if (workKeys.has(row.track_key)) {
      problems.push(
        `${position} 件目: この録音は別の録音の原曲として使われています（work_key: ${row.track_key}）。`,
      );
    }
  }
  if (problems.length > 0) throw new OperatorError(problems.join("\n"));
  return newEntries;
}

async function linkWorks({
  sql,
  entries,
  apply,
}: {
  sql: postgres.Sql;
  entries: Entry[];
  apply: boolean;
}) {
  return sql.begin(apply ? "read write" : "read only", async (transaction) => {
    // 同時に実行した登録どうしで原曲の連鎖ができないよう、確認から追加までほかの書き込みを待たせる
    if (apply) await transaction`lock table music_track_work in share row exclusive mode`;
    const trackKeys = entries.map(({ row }) => row.track_key);
    const workKeys = entries.map(({ row }) => row.work_key);
    const registered = await transaction<WorkRow[]>`
      select track_key, work_key, original_title, original_artist, is_cover
      from music_track_work
      where track_key in ${transaction([...trackKeys, ...workKeys])}
        or work_key in ${transaction(trackKeys)}
    `;
    const newEntries = findNewEntries({ entries, registered });
    if (apply && newEntries.length > 0) {
      await transaction`insert into music_track_work ${transaction(newEntries.map(({ row }) => row))}`;
    }
    return newEntries;
  });
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.length === 1 && args[0] === "--apply";
  if ((args.length > 0 && !apply) || process.stdin.isTTY) {
    throw new OperatorError(
      "使い方: pnpm dlx tsx scripts/music/link-work.ts [--apply] < 登録内容.json",
    );
  }
  // 未設定だと postgres が既定の接続先を使ってしまう
  const url = process.env.DATABASE_URL;
  if (!url) throw new OperatorError("DATABASE_URL を設定してください。");

  const entries = parseEntries(await text(process.stdin));
  const sql = postgres(url, { max: 1, connect_timeout: 10, onnotice: () => {} });
  try {
    const newEntries = await linkWorks({ sql, entries, apply });
    for (const { title, artist, row } of newEntries) {
      console.log(
        JSON.stringify({
          title,
          artist,
          originalTitle: row.original_title,
          originalArtist: row.original_artist,
          isCover: row.is_cover,
          trackKey: row.track_key,
        }),
      );
    }
    const unchanged = entries.length - newEntries.length;
    console.log(
      apply
        ? `${newEntries.length} 件を登録しました（登録済み・重複 ${unchanged} 件）。`
        : `確認のみ: ${newEntries.length} 件を登録できます（登録済み・重複 ${unchanged} 件）。書き込むには --apply を付けてください。`,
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

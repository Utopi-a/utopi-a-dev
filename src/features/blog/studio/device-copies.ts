import { z } from "zod";

/**
 * 端末に残す書きかけ。別のタブの未保存の入力を消したり上書きしたりしないよう、
 * 開いた画面ごとに別の key へ書き、読むときに prefix でまとめて集める。
 */
export type DeviceCopy<Value> = { key: string; raw: string; savedAt: number; value: Value };

export function createDeviceCopyKey({ prefix }: { prefix: string }) {
  return `${prefix}${crypto.randomUUID()}`;
}

/** 新しい順。 */
export function listDeviceCopies<Value>({
  prefix,
  schema,
}: {
  prefix: string;
  schema: z.ZodType<Value>;
}): DeviceCopy<Value>[] {
  const stored = z.object({ savedAt: z.number(), value: schema });
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .flatMap((key) => {
        const raw = localStorage.getItem(key) ?? "";
        const parsed = stored.safeParse(parseJson({ raw }));
        return parsed.success ? [{ key, raw, ...parsed.data }] : [];
      })
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function parseJson({ raw }: { raw: string }): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 容量不足やプライベートブラウズで書けないときは false。 */
export function writeDeviceCopy({ key, value }: { key: string; value: unknown }): boolean {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value }));
    return true;
  } catch {
    return false;
  }
}

export function removeDeviceCopy({ key }: { key: string }) {
  try {
    localStorage.removeItem(key);
  } catch {
    // 保存領域が使えない端末では、消すものも無い
  }
}

/** ほかの画面が書いた控えを消す。読んだ後にその画面で書き足されていれば残す。 */
export function removeReadCopy({ copy }: { copy: DeviceCopy<unknown> }) {
  try {
    if (localStorage.getItem(copy.key) === copy.raw) localStorage.removeItem(copy.key);
  } catch {
    // 同上
  }
}

/** ほかの画面が書いた控えを、この画面の控えとして引き取る。書けなければ元の控えを残す。 */
export function takeOverCopy({ copy, key }: { copy: DeviceCopy<unknown>; key: string }): boolean {
  if (!writeDeviceCopy({ key, value: copy.value })) return false;
  removeReadCopy({ copy });
  return true;
}

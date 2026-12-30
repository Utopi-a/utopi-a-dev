import type { BlogResult } from "@/features/blog/model";

/** 通信の失敗は Server Action の例外になる。画面が入力を失わないよう、ほかの失敗と同じ形にする。 */
export async function callAction<T>({
  run,
}: {
  run: () => Promise<BlogResult<T>>;
}): Promise<BlogResult<T>> {
  try {
    return await run();
  } catch {
    return {
      ok: false,
      code: "unavailable",
      error: "通信できませんでした。接続を確かめて、もう一度試してください。",
    };
  }
}

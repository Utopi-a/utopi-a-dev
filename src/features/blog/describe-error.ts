import { DrizzleQueryError } from "drizzle-orm";

/** ログに出してよい説明。Drizzle のエラーは SQL の引数（暗号化の鍵や本文）を含むので、コードだけにする。 */
export function describeError({ error }: { error: unknown }) {
  if (error instanceof DrizzleQueryError) {
    const code = (error.cause as { code?: string } | undefined)?.code;
    return `DB error ${code ?? "unknown"}`;
  }
  return error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";
}

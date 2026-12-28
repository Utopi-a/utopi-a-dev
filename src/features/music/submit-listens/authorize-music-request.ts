import { createHash, timingSafeEqual } from "node:crypto";

function sha256(value: string) {
  return createHash("sha256").update(value).digest();
}

/** トークンを確かめ、通せないときの理由を返す。通せるときは null。 */
export function findMusicAuthorizationError({ request }: { request: Request }) {
  const expected = process.env.MUSIC_TOKEN?.trim();
  if (!expected) {
    return { code: 503, error: "Music API is not configured" };
  }
  const token = /^token +(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || !timingSafeEqual(sha256(token), sha256(expected))) {
    return { code: 401, error: "Invalid token" };
  }
  return null;
}

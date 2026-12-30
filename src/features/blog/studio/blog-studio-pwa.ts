export const blogStudioPwa = {
  name: "ブログ投稿",
  // /lab/blog の下は、ログイン前の取得がログイン画面へ転送される。
  // public/ に置くと、実包帳簿の service worker が事前保存する対象に入る
  manifestPath: "/blog/studio.webmanifest",
} as const;

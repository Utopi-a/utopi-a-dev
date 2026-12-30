const allowedHost = "127.0.0.1:55442";
const databaseName = "blog_e2e";

export const appUrl = "http://127.0.0.1:4310";
export const storageUrl = "http://127.0.0.1:4311";
export const workerCount = 4;

/** テストのたびに DB を作り直すので、専用の DB 以外を指していたら何もせずに止める。 */
function readDatabaseUrl() {
  const value =
    process.env.E2E_DATABASE_URL ?? `postgresql://postgres:example@${allowedHost}/${databaseName}`;
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.host !== allowedHost ||
    url.pathname !== `/${databaseName}` ||
    url.search !== ""
  ) {
    throw new Error(`E2E_DATABASE_URL は ${allowedHost}/${databaseName} に限定します。`);
  }
  return value;
}

export const databaseUrl = readDatabaseUrl();

/** OWNER_EMAILS は起動時に決まる。並列のテストが原稿を共有しないよう、持ち主を worker ごとに分ける。 */
export function buildOwnerEmail({ parallelIndex }: { parallelIndex: number }) {
  return `blog-e2e-owner-${parallelIndex}@example.invalid`;
}

/** 同じブラウザを使う、もう 1 人の持ち主。 */
export function buildCoOwnerEmail({ parallelIndex }: { parallelIndex: number }) {
  return `blog-e2e-co-owner-${parallelIndex}@example.invalid`;
}

export const appEnv = {
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: "blog-e2e-only-secret-0123456789abcdef",
  BETTER_AUTH_URL: appUrl,
  NEXT_PUBLIC_APP_URL: appUrl,
  AUTH_ALLOW_SIGNUP: "true",
  AUTH_REQUIRE_EMAIL_VERIFICATION: "false",
  OWNER_EMAILS: Array.from({ length: workerCount }, (_, parallelIndex) => [
    buildOwnerEmail({ parallelIndex }),
    buildCoOwnerEmail({ parallelIndex }),
  ])
    .flat()
    .join(","),
  GALLERY_STORAGE_ENDPOINT: storageUrl,
  GALLERY_STORAGE_BUCKET: "blog-e2e",
  GALLERY_STORAGE_ACCESS_KEY_ID: "blog-e2e",
  GALLERY_STORAGE_SECRET_ACCESS_KEY: "blog-e2e",
  GALLERY_STORAGE_PUBLIC_URL: storageUrl,
  // 実行する端末の設定で、メールが送られたり広告リンクが出たりしないようにする
  RESEND_API_KEY: "",
  RESEND_FROM_EMAIL: "",
  BLOG_AFFILIATE_ENABLED: "",
};

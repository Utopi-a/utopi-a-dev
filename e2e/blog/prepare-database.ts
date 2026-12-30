import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { databaseUrl } from "./environment";

export default async function prepareDatabase() {
  const target = new URL(databaseUrl);
  const name = target.pathname.slice(1);
  target.pathname = "/postgres";
  const admin = postgres(target.toString(), { max: 1, onnotice: () => {} });
  try {
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin`create database ${admin(name)}`;
  } finally {
    await admin.end();
  }

  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), {
      migrationsFolder: path.resolve(__dirname, "../../drizzle"),
    });
    // 保存済みの記事が無いか、前回の確認が古いと、/blog の表示が本物の Zenn と note へ取りに行く
    await sql`
      insert into blog_external_post (url, source, title, published_at)
      values ('https://zenn.dev/utopi_a/articles/blog-e2e', 'zenn', '架空の外部記事', '2020-01-01')
    `;
    await sql`
      insert into blog_external_feed (source, checked_at, succeeded_at)
      values ('zenn', now(), now()), ('note', now(), now())
    `;
  } finally {
    await sql.end();
  }
}

import Link from "next/link";
import { connection } from "next/server";
import { SiteNav } from "@/components/layout/site-header/site-nav";
import { isMusicPublic } from "@/features/music/is-music-public";
import { publicNavItems } from "@/features/portfolio/site-config";

export async function SiteHeader() {
  // 静的化されると Music の公開設定がビルド時の値で固定されるため、リクエストごとに評価する
  await connection();
  const musicPublic = isMusicPublic();
  const items = publicNavItems.filter(({ href }) => href !== "/music" || musicPublic);

  return (
    <header className="site-header">
      <div className="site-container site-header-inner">
        <Link href="/" prefetch={false} className="site-brand">
          utopi-a.dev
        </Link>
        <SiteNav items={items} />
      </div>
    </header>
  );
}

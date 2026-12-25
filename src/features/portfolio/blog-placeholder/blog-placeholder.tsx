import Link from "next/link";

export function BlogPlaceholder() {
  return (
    <header className="pf-wide pf-page-head">
      <h1 className="site-title">ブログ</h1>
      <p className="site-lead">まだ公開記事はありません</p>
      <p>
        <Link href="/work" prefetch={false} className="pf-text-link">
          制作物を見る
        </Link>
      </p>
    </header>
  );
}

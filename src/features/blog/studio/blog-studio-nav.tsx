"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

export function BlogStudioNav() {
  const { postId } = useParams();
  return (
    <nav aria-label="戻る" className="flex flex-wrap items-center gap-x-4">
      <Link href="/lab" className="site-back-link inline-flex min-h-11 items-center">
        ← Lab に戻る
      </Link>
      {postId ? (
        <Link href="/lab/blog/manage" className="site-back-link inline-flex min-h-11 items-center">
          ブログ管理
        </Link>
      ) : null}
    </nav>
  );
}

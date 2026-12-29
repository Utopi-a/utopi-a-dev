import type { ReactNode } from "react";

/** 作業用の画面を中央に寄せ、フォームと説明文の幅を抑える */
export function PublicPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="site-container flex-1 pt-8 pb-16 sm:pt-16 sm:pb-24">
      <div className="mx-auto max-w-3xl">{children}</div>
    </div>
  );
}

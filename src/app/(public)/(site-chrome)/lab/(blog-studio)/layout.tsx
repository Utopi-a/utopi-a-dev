import type { Metadata } from "next";
import Link from "next/link";
import { Toaster } from "@/components/ui/sonner";
import { SignOutButton } from "@/features/auth/sign-out-button/sign-out-button";
import { blogStudioPwa } from "@/features/blog/studio/blog-studio-pwa";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  applicationName: blogStudioPwa.name,
  manifest: blogStudioPwa.manifestPath,
  appleWebApp: { capable: true, statusBarStyle: "default", title: blogStudioPwa.name },
};

export default function BlogStudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site-container flex flex-1 flex-col">
      <div className="flex items-center gap-4 py-2 text-sm">
        <Link href="/lab" className="site-back-link">
          ← Lab に戻る
        </Link>
        <Link href="/lab/blog/manage" className="site-back-link">
          ブログ管理
        </Link>
        <SignOutButton variant="ghost" className="ml-auto h-8 px-2.5 text-sm" />
      </div>
      {children}
      <Toaster
        // 中央に出すと、確認のダイアログのボタンに重なる
        position="bottom-left"
        mobileOffset={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }}
      />
    </div>
  );
}

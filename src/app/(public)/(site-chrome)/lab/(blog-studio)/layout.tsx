import type { Metadata } from "next";
import { Toaster } from "@/components/ui/sonner";
import { SignOutButton } from "@/features/auth/sign-out-button/sign-out-button";
import { BlogStudioNav } from "@/features/blog/studio/blog-studio-nav";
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
      <div className="flex items-center justify-between gap-2 py-1 text-sm">
        <BlogStudioNav />
        <SignOutButton variant="ghost" className="h-11 px-2 text-sm" />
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

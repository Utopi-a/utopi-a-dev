import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { isAuthEmailConfigured } from "@/features/auth/auth-email-env";
import { getSession } from "@/features/auth/get-session/get-session";
import { ResendVerificationForm } from "@/features/auth/resend-verification-form/resend-verification-form";
import { SignOutButton } from "@/features/auth/sign-out-button/sign-out-button";
import { authStudioEntry } from "@/features/portfolio/lab-content";
import { cn } from "@/lib/cn";

const studioLinks = [
  { href: "/lab/studio", label: "ダッシュボード" },
  { href: "/lab/ammo-ledger", label: "実包管理帳簿" },
  { href: "/lab/blog/manage", label: "ブログ管理" },
  { href: "/lab/gallery/manage", label: "ギャラリー管理" },
  { href: "/lab/settings", label: "アカウント" },
] as const;

export async function LabStudioPanel() {
  const session = await getSession();
  const emailConfigured = isAuthEmailConfigured();

  return (
    <section className="pf-section">
      <h2 className="site-heading">Studio</h2>
      <div className="pf-section-body">
        {session ? (
          <div className="flex flex-col items-start gap-4">
            <p className="text-sm text-muted-foreground">
              ログイン中: {session.user.email}
              {session.user.emailVerified ? "（確認済み）" : "（メール未確認）"}
            </p>
            {!session.user.emailVerified && emailConfigured ? (
              <div className="w-full rounded-lg bg-muted px-4 py-3">
                <p className="mb-2 text-sm text-muted-foreground">
                  確認メールのリンクを開くと Studio をフルに使えます。
                </p>
                <ResendVerificationForm email={session.user.email} />
              </div>
            ) : null}
            <nav className="flex flex-wrap gap-2" aria-label="Studio">
              {studioLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <SignOutButton variant="ghost" className="-ml-2.5 w-fit text-muted-foreground" />
          </div>
        ) : (
          <>
            <p className="site-lead">{authStudioEntry.description}</p>
            <Link
              href="/login?next=/lab"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "self-start justify-self-start",
              )}
            >
              ログイン
            </Link>
          </>
        )}
      </div>
    </section>
  );
}

import Link from "next/link";
import { PublicPageShell } from "@/components/layout/public-page-shell";
import { ResetPasswordForm } from "@/features/auth/reset-password-form/reset-password-form";

type ResetPasswordPageProps = {
  searchParams: Promise<{
    token?: string;
  }>;
};

export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps) {
  const { token } = await searchParams;

  return (
    <PublicPageShell>
      <div className="mx-auto w-full max-w-sm space-y-6">
        <h1 className="site-title">新しいパスワードの設定</h1>
        {token ? (
          <ResetPasswordForm token={token} />
        ) : (
          <div className="space-y-3">
            <p className="site-lead">再設定用のリンクが無効か、有効期限が切れています。</p>
            <Link
              href="/forgot-password"
              className="inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4"
            >
              再設定用のリンクをもう一度送る
            </Link>
          </div>
        )}
      </div>
    </PublicPageShell>
  );
}

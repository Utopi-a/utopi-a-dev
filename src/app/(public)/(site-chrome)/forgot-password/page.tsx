import Link from "next/link";
import { PublicPageShell } from "@/components/layout/public-page-shell";
import { isAuthEmailConfigured } from "@/features/auth/auth-email-env";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form/forgot-password-form";

export default function ForgotPasswordPage() {
  const usesResend = isAuthEmailConfigured();

  return (
    <PublicPageShell>
      <div className="mx-auto w-full max-w-sm space-y-6">
        <h1 className="site-title">パスワード再設定</h1>
        {!usesResend ? (
          <p className="site-lead">
            メール送信が未設定です。再設定リンクはサーバーログに出力します。
          </p>
        ) : null}
        <ForgotPasswordForm usesResend={usesResend} />
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-primary"
        >
          ログインに戻る
        </Link>
      </div>
    </PublicPageShell>
  );
}

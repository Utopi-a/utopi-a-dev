import Link from "next/link";
import { PublicPageShell } from "@/components/layout/public-page-shell";
import { isAuthEmailConfigured } from "@/features/auth/auth-email-env";
import { getSession } from "@/features/auth/get-session/get-session";
import { ResendVerificationForm } from "@/features/auth/resend-verification-form/resend-verification-form";
import { toVerifyEmailErrorMessage } from "@/features/auth/verify-email-error/verify-email-error";
import { VerifyEmailStatus } from "@/features/auth/verify-email-status/verify-email-status";

type VerifyEmailPageProps = {
  searchParams: Promise<{
    error?: string;
    pending?: string;
  }>;
};

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const session = await getSession();
  const { error, pending } = await searchParams;
  const errorMessage = toVerifyEmailErrorMessage({ code: error });
  const isPendingSignup = pending === "1";
  const isVerified = session?.user.emailVerified ?? false;
  const emailConfigured = isAuthEmailConfigured();
  const hasError = Boolean(error);

  return (
    <PublicPageShell>
      <VerifyEmailStatus isVerified={isVerified} hasError={hasError} />
      <div className="mx-auto w-full max-w-sm space-y-6">
        <div className="space-y-3">
          <h1 className="site-title">メール確認</h1>
          <p className="site-lead">
            {errorMessage
              ? errorMessage
              : isVerified
                ? "メールアドレスの確認が完了しました。Lab の Studio を利用できます。"
                : isPendingSignup
                  ? "確認メールを送信しました。メール内のリンクを開いてください。届かない場合は再送できます。"
                  : "メール内のリンクを開くと確認が完了します。"}
          </p>
        </div>
        {!isVerified && emailConfigured ? (
          <ResendVerificationForm email={session?.user.email} />
        ) : null}
        {!isVerified && !emailConfigured ? (
          <p className="text-sm text-muted-foreground">
            メール送信が未設定のため、開発時はサーバーログの確認リンクを使ってください。
          </p>
        ) : null}
        <Link
          href="/lab"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-primary"
        >
          Lab に戻る
        </Link>
      </div>
    </PublicPageShell>
  );
}

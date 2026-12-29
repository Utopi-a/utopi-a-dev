import Link from "next/link";
import { Separator } from "@/components/ui/separator";
import { LoginAuthTabs } from "@/features/auth/login-view/login-auth-tabs";
import { SignInForm } from "@/features/auth/sign-in-form/sign-in-form";
import type { SocialProviderId } from "@/features/auth/social-sign-in/social-provider-ui";
import { SocialSignInButtons } from "@/features/auth/social-sign-in/social-sign-in-buttons";
import type { SocialBrandIconId } from "@/features/portfolio/social-icons/social-brand-icon";

type LoginViewProps = {
  callbackURL: string;
  signUpAllowed: boolean;
  sendsVerificationEmail: boolean;
  requiresEmailVerification: boolean;
  socialProviders: Array<{
    id: SocialProviderId;
    label: string;
    icon?: SocialBrandIconId;
  }>;
};

export function LoginView({
  callbackURL,
  signUpAllowed,
  sendsVerificationEmail,
  requiresEmailVerification,
  socialProviders,
}: LoginViewProps) {
  const canSignUp = signUpAllowed;
  const hasSocial = socialProviders.length > 0;

  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <h1 className="site-title">{canSignUp ? "アカウント" : "ログイン"}</h1>
      {hasSocial ? (
        <>
          <SocialSignInButtons callbackURL={callbackURL} providers={socialProviders} />
          <div className="flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground">または</span>
            <Separator className="flex-1" />
          </div>
        </>
      ) : null}

      {canSignUp ? (
        <LoginAuthTabs
          callbackURL={callbackURL}
          sendsVerificationEmail={sendsVerificationEmail}
          requiresEmailVerification={requiresEmailVerification}
        />
      ) : (
        <SignInForm callbackURL={callbackURL} />
      )}

      <Link
        href="/lab"
        className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-primary"
      >
        Lab に戻る
      </Link>
    </div>
  );
}

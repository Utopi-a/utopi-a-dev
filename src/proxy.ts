import { headers } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { shouldBypassAmmoLedgerAuth } from "@/features/ammo-ledger/auth/dev-auth-bypass";
import { isAmmoLedgerServerActionRequest } from "@/features/ammo-ledger/auth/is-ammo-ledger-server-action-request/is-ammo-ledger-server-action-request";
import { auth } from "@/lib/auth";

function isAmmoLedgerPwaPublicPath({ pathname }: { pathname: string }) {
  return (
    pathname === "/lab/ammo-ledger/manifest.webmanifest" || pathname === "/lab/ammo-ledger/~offline"
  );
}

function isBlogStudioPath({ pathname }: { pathname: string }) {
  return pathname === "/lab/blog" || pathname.startsWith("/lab/blog/");
}

/**
 * ブログの Server Action は自前で持ち主を確かめ、断る理由を結果で返す。ここでログイン画面へ転送すると
 * 結果が画面に届かず、編集中の人に保存できなかった理由を伝えられない。
 */
function isBlogServerActionRequest({ request }: { request: NextRequest }) {
  return (
    request.method === "POST" &&
    request.headers.has("next-action") &&
    isBlogStudioPath({ pathname: request.nextUrl.pathname })
  );
}

function isProtectedPath({ pathname }: { pathname: string }) {
  return (
    pathname === "/lab/studio" ||
    pathname.startsWith("/lab/studio/") ||
    isBlogStudioPath({ pathname }) ||
    pathname === "/lab/gallery/manage" ||
    pathname.startsWith("/lab/gallery/manage/") ||
    pathname === "/lab/settings" ||
    pathname.startsWith("/lab/settings/") ||
    pathname === "/lab/ammo-ledger" ||
    pathname.startsWith("/lab/ammo-ledger/")
  );
}

function withPathnameHeader({ request }: { request: NextRequest }) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export async function proxy(request: NextRequest) {
  if (isAmmoLedgerPwaPublicPath({ pathname: request.nextUrl.pathname })) {
    return withPathnameHeader({ request });
  }

  if (shouldBypassAmmoLedgerAuth({ pathname: request.nextUrl.pathname })) {
    return withPathnameHeader({ request });
  }

  if (!isProtectedPath({ pathname: request.nextUrl.pathname })) {
    return withPathnameHeader({ request });
  }

  if (
    isAmmoLedgerServerActionRequest({
      pathname: request.nextUrl.pathname,
      method: request.method,
      headers: request.headers,
    })
  ) {
    return withPathnameHeader({ request });
  }

  if (isBlogServerActionRequest({ request })) {
    return withPathnameHeader({ request });
  }

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    const { pathname, search } = request.nextUrl;
    // エージェントを接続する URL は確認に使う値を query に持つので、ログイン後もそのまま開けるようにする
    loginUrl.searchParams.set(
      "next",
      isBlogStudioPath({ pathname }) ? `${pathname}${search}` : pathname,
    );
    return NextResponse.redirect(loginUrl);
  }

  return withPathnameHeader({ request });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
    "/lab/studio",
    "/lab/studio/:path*",
    "/lab/blog",
    "/lab/blog/:path*",
    "/lab/gallery/manage",
    "/lab/gallery/manage/:path*",
    "/lab/settings",
    "/lab/settings/:path*",
    "/lab/ammo-ledger",
    "/lab/ammo-ledger/:path*",
  ],
};

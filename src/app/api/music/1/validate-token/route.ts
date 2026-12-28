import { findMusicAuthorizationError } from "@/features/music/submit-listens/authorize-music-request";

export async function GET(request: Request) {
  const authorizationError = findMusicAuthorizationError({ request });
  return Response.json(
    authorizationError
      ? { ...authorizationError, valid: false, user_name: null }
      : { code: 200, valid: true, user_name: "utopi-a" },
    { status: authorizationError?.code ?? 200, headers: { "Cache-Control": "no-store" } },
  );
}

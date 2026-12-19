import { NextRequest, NextResponse } from "next/server";
import {
  GOOGLE_STATE,
  cookieOptions,
  origin,
  pkce,
  random,
  settings,
} from "@/lib/server/auth";
import { destination } from "@/lib/navigation";
export const runtime = "nodejs";
export function GET(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_SAMEMOVE_V1 === "1") return new Response("Legacy API disabled", {status:404});
  if (!settings().google)
    return new NextResponse("Google sign-in is not configured.", {
      status: 503,
    });
  const state = random(),
    verifier = random(),
    next = destination(req.nextUrl.searchParams.get("next"));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: origin() + "/api/auth/callback",
    response_type: "code",
    scope: "openid profile",
    state,
    code_challenge: pkce(verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set(GOOGLE_STATE, JSON.stringify({ state, verifier, next }), {
    ...cookieOptions(),
    maxAge: 600,
  });
  return res;
}

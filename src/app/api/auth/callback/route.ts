import { NextRequest, NextResponse } from "next/server";
import {
  GOOGLE_STATE,
  SESSION,
  cookieOptions,
  origin,
  settings,
} from "@/lib/server/auth";
import { googleAccount, session } from "@/lib/server/social";
import { socialTransaction } from "@/lib/server/persistence";
import { destination } from "@/lib/navigation";
export const runtime = "nodejs";
export async function GET(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_SAMEMOVE_V1 === "1") return new Response("Legacy API disabled", {status:404});
  const error = () => {
    const r = NextResponse.redirect(origin() + "/sign-in?error=google");
    r.cookies.delete(GOOGLE_STATE);
    return r;
  };
  try {
    if (!settings().google) return error();
    const state = JSON.parse(req.cookies.get(GOOGLE_STATE)?.value || "null");
    const code = req.nextUrl.searchParams.get("code");
    if (
      !state ||
      !code ||
      req.nextUrl.searchParams.get("state") !== state.state
    )
      return error();
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: origin() + "/api/auth/callback",
        grant_type: "authorization_code",
        code_verifier: state.verifier,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return error();
    const tokens = await response.json();
    if (typeof tokens.access_token !== "string") return error();
    // Retrieve Google's authenticated subject from the userinfo endpoint. Never trust client-supplied IDs.
    const user = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: "Bearer " + tokens.access_token },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!user.ok) return error();
    const info = await user.json();
    if (typeof info.sub !== "string" || !info.sub) return error();
    const result = await socialTransaction((db) => {
      const p = googleAccount(db, info.sub);
      return {
        token: session(db, p),
        named: !!db.accounts.find((a) => a.id === p)?.handle,
      };
    });
    const next = destination(state.next);
    const res = NextResponse.redirect(
      origin() +
        (result.named ? next : "/username?next=" + encodeURIComponent(next)),
    );
    res.cookies.set(SESSION, result.token, {
      ...cookieOptions(),
      maxAge: 30 * 86400,
    });
    res.cookies.delete(GOOGLE_STATE);
    return res;
  } catch {
    return error();
  }
}

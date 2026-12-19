import { NextRequest, NextResponse } from "next/server";
import { transaction } from "@/lib/server/database";
import { mutate, playerFor, hash, view } from "@/lib/server/social";
import { settings, SESSION } from "@/lib/server/auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function query(u: URL) {
  return {
    token: u.searchParams.get("token") || undefined,
    profile: u.searchParams.get("profile") || undefined,
    invite: u.searchParams.get("invite") || undefined,
  };
}
function token(req: NextRequest) {
  return settings().demo
    ? req.headers.get("authorization")?.replace(/^Bearer /, "") ||
        req.cookies.get(SESSION)?.value ||
        ""
    : req.cookies.get(SESSION)?.value || "";
}
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
export function GET(req: NextRequest) {
  try {
    return json(
      transaction(
        (db) =>
          view(
            db,
            playerFor(db, token(req)),
            query(new URL(req.url)),
            settings(),
          ),
        false,
      ),
    );
  } catch {
    return json({ error: "Couldn’t load SameMove. Try again." }, 500);
  }
}
export async function POST(req: NextRequest) {
  if (
    req.headers.get("sec-fetch-site") === "cross-site" ||
    !req.headers.get("content-type")?.includes("application/json")
  )
    return json({ error: "Invalid request." }, 403);
  try {
    const raw = await req.text();
    if (raw.length > 150000) return json({ error: "Request too large." }, 413);
    const data = JSON.parse(raw);
    if (
      !data ||
      typeof data.action !== "string" ||
      !data.input ||
      typeof data.input !== "object"
    )
      return json({ error: "Invalid request." }, 400);
    const result = transaction((db) => {
      const sessionToken = token(req),
        p = playerFor(db, sessionToken);
      const r = mutate(db, p, data.action, data.input, settings().demo);
      if (r.logout)
        db.sessions = db.sessions.filter((s) => s.id !== hash(sessionToken));
      return {
        value: r.value ?? true,
        demoToken: r.token,
        logout: r.logout,
        view: view(
          db,
          r.logout ? "" : r.player || p,
          query(new URL(req.url)),
          settings(),
        ),
      };
    });
    const res = json(result);
    if (result.logout) res.cookies.delete(SESSION);
    return res;
  } catch (e) {
    return json(
      { error: e instanceof Error ? e.message : "Request failed." },
      400,
    );
  }
}

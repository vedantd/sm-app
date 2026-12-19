import { chesscomResponse, importQuery, ImportError } from "../../../../../server/chesscom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (process.env.NEXT_PUBLIC_SAMEMOVE_V1 === "1") return new Response("Legacy API disabled", {status:404});
  const params = new URL(req.url).searchParams;
  const origin = process.env.SAMEMOVE_IMPORT_ORIGIN;
  if (!origin) return chesscomResponse(params);
  // In demo mode this is the separate localhost server. The origin is server
  // configuration, never a browser-supplied URL.
  try {
    const q = importQuery(params);
    const url = new URL("/chesscom/games", origin);
    url.searchParams.set("username", q.username);
    if (q.game) url.searchParams.set("game", q.game);
    if (q.month) url.searchParams.set("month", q.month);
    const result = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
    return new Response(await result.text(), {
      status: result.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return Response.json({
      error: error instanceof ImportError ? error.message : "The import server is unavailable. Run npm run demo or retry.",
    }, { status: error instanceof ImportError ? error.status : 503 });
  }
}

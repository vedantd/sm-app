import { NextRequest } from "next/server";
import { isIP } from "node:net";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 75;

const UUID = "[0-9a-fA-F-]{36}";
const routes: [RegExp, string[]][] = [
  [/^session$/, ["GET"]],
  [/^auth\/google\/(start|callback)$/, ["GET"]],
  [/^auth\/(logout|logout-all|guest)$/, ["POST"]],
  [/^me$/, ["GET", "PATCH", "DELETE"]],
  [/^me\/(weekly-recap|milestones)$/, ["GET"]],
  [/^me\/workspace$/, ["DELETE"]],
  [/^me\/push-subscriptions$/, ["POST", "DELETE"]],
  [/^me\/push-subscriptions\/test$/, ["POST"]],
  [new RegExp(`^me/push-subscriptions/${UUID}$`), ["DELETE"]],
  [/^bootstrap$/, ["GET"]],
  [/^me\/public-profile$/, ["GET", "PUT"]],
  [/^public\/positions$/, ["GET"]],
  [/^public\/people$/, ["GET"]],
  [/^public\/suggested-people$/, ["GET"]],
  [/^public\/puzzles(?:\/[a-zA-Z0-9]{5})?$/, ["GET"]],
  [/^public\/puzzles\/[a-zA-Z0-9]{5}\/attempt$/, ["POST"]],
  [new RegExp(`^public/positions/${UUID}/community$`), ["GET"]],
  [/^public\/profiles\/[a-zA-Z0-9_]{3,18}(?:\/(?:followers|following))?$/, ["GET"]],
  [/^public\/profiles\/[a-zA-Z0-9_]{3,18}\/follow$/, ["PUT", "DELETE"]],
  [new RegExp(`^challenges/${UUID}/listing$`), ["PUT", "DELETE"]],
  [/^compat\/actions\/[A-Za-z]+$/, ["POST"]],
  [/^me\/username$/, ["PUT"]],
  [/^games$/, ["GET"]],
  [/^moments$/, ["GET"]],
  [/^moments\/dismiss$/, ["POST"]],
  [/^games\/import$/, ["POST"]],
  [new RegExp(`^games/${UUID}$`), ["GET", "DELETE"]],
  [/^draft$/, ["GET", "PUT", "DELETE"]],
  [/^challenges$/, ["POST"]],
  [new RegExp(`^challenges/${UUID}$`), ["GET"]],
  [new RegExp(`^challenges/${UUID}/shares$`), ["POST"]],
  [new RegExp(`^challenges/${UUID}/shares/link$`), ["POST", "DELETE"]],
  [new RegExp(`^challenges/${UUID}/shares/link/${UUID}$`), ["DELETE"]],
  [new RegExp(`^challenges/${UUID}/close$`), ["POST"]],
  [new RegExp(`^shares/${UUID}$`), ["GET"]],
  [new RegExp(`^shares/${UUID}/(accept|attempts)$`), ["POST"]],
  [new RegExp(`^shares/${UUID}/line$`), ["GET", "POST"]],
  [new RegExp(`^shares/${UUID}/line/finish$`), ["POST"]],
  [new RegExp(`^shares/${UUID}/events$`), ["POST"]],
  [/^responses$/, ["GET"]],
  [/^history\/responses$/, ["GET"]],
  [new RegExp(`^responses/${UUID}$`), ["GET"]],
  [new RegExp(`^responses/${UUID}/read$`), ["POST"]],
];
const maxBody = 150_000;
const safeHeaders = ["content-type", "origin", "x-csrf-token", "idempotency-key"];

function error(status: number, code: string, requestId?: string) {
  const headers: Record<string, string> = { "Cache-Control": "no-store, private" };
  if (requestId) headers["X-Request-ID"] = requestId;
  return Response.json({ detail: { code } }, { status, headers });
}

async function readBounded(req: Request): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!req.body) return undefined;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) throw new Error("BODY_TOO_LARGE");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}

async function proxy(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  if (process.env.NEXT_PUBLIC_SAMEMOVE_V1 !== "1") return error(404, "NOT_FOUND");
  if (req.nextUrl.search.length > 2048 || (req.headers.get("cookie")?.length || 0) > 8192) return error(413, "REQUEST_TOO_LARGE");
  const { path } = await context.params;
  const route = path.join("/");
  const matched = routes.find(([pattern, methods]) => pattern.test(route) && methods.includes(req.method));
  if (!matched || path.some((segment) => !/^[a-zA-Z0-9_-]+$/.test(segment))) return error(404, "NOT_FOUND");
  const apiOrigin = process.env.SAMEMOVE_API_ORIGIN;
  const publicOrigin = process.env.SAMEMOVE_PUBLIC_ORIGIN;
  const secret = process.env.SAMEMOVE_BFF_SECRET;
  if (!apiOrigin || !publicOrigin || !secret || secret.length < 32) return error(503, "BACKEND_NOT_CONFIGURED");
  let upstreamOrigin: URL;
  try {
    upstreamOrigin = new URL(apiOrigin);
    if (upstreamOrigin.origin !== apiOrigin ||
        (upstreamOrigin.protocol !== "https:" &&
         !(process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(upstreamOrigin.hostname)))) {
      return error(503, "BACKEND_NOT_CONFIGURED");
    }
  } catch {
    return error(503, "BACKEND_NOT_CONFIGURED");
  }
  if (req.method !== "GET" && req.headers.get("origin") !== publicOrigin) return error(403, "ORIGIN_INVALID");
  let body: Uint8Array<ArrayBuffer> | undefined;
  try {
    body = await readBounded(req);
  } catch {
    return error(413, "BODY_TOO_LARGE");
  }
  if (body?.byteLength && !req.headers.get("content-type")?.startsWith("application/json")) {
    return error(415, "JSON_REQUIRED");
  }
  if (!body?.byteLength) body = undefined;
  const headers = new Headers({ "x-samemove-bff": secret });
  for (const name of safeHeaders) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Vercel supplies the client IP at its trusted ingress; never forward a user-provided custom header.
  if (process.env.VERCEL === "1") {
    const ip = req.headers.get("x-vercel-forwarded-for")?.trim();
    if (ip && isIP(ip)) headers.set("x-samemove-client-ip", ip);
  }
  const cookies = req.headers.get("cookie")?.split(";").map((s) => s.trim())
    .filter((s) => /^(?:__Host-)?samemove_(?:session|flow)=/.test(s)).join("; ");
  if (cookies) headers.set("cookie", cookies);
  const started = performance.now();
  try {
    const response = await fetch(upstreamOrigin.origin + "/api/v1/" + route + req.nextUrl.search, {
      method: req.method, headers, body, cache: "no-store", redirect: "manual",
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(70_000)]),
    });
    const out = new Headers({ "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" });
    for (const name of ["content-type", "retry-after", "x-request-id"]) {
      const value = response.headers.get(name);
      if (value) out.set(name, value);
    }
    const location = response.headers.get("location");
    if (location) {
      if (!(location.startsWith("/") && !location.startsWith("//") && !location.includes("\\")) &&
          !(route === "auth/google/start" && location.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"))) {
        return error(502, "INVALID_BACKEND_REDIRECT");
      }
      out.set("Location", location);
    }
    for (const cookie of response.headers.getSetCookie()) out.append("Set-Cookie", cookie);
    return new Response(response.body, { status: response.status, headers: out });
  } catch {
    const requestId = crypto.randomUUID();
    // Only log the allow-listed route pattern, never a share ID, cookie,
    // OAuth query, PGN or exception message. A disconnected tab is not an outage.
    if (!req.signal.aborted) console.warn("backend_proxy_failed", {
      request_id: requestId, method: req.method, route: matched[0].source,
      duration_ms: Math.round(performance.now() - started),
    });
    return error(502, "BACKEND_UNAVAILABLE", requestId);
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;

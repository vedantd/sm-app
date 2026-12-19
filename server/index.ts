import { createServer } from "node:http";
import { chesscomResponse } from "./chesscom";

// The standalone import server binds to localhost; Next proxies requests to it
// on the same origin as the existing app. No browser CORS or provider keys.
const port = Number(process.env.SAMEMOVE_IMPORT_PORT || 8787);
const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" }).end();
    return;
  }
  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}');
    return;
  }
  if (url.pathname !== "/chesscom/games") {
    res.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"Not found"}');
    return;
  }
  const response = await chesscomResponse(url.searchParams);
  res.writeHead(response.status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(await response.text());
});
server.listen(port, "127.0.0.1", () => console.log("SameMove import server: http://127.0.0.1:" + port));

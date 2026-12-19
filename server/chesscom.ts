import { gameLink, parseGame, type GameLink } from "../src/lib/imports";
import { readGame } from "../src/lib/chess-utils";
import type { Game } from "../src/lib/mock-data";

const API = "https://api.chess.com/pub/player/";
const DEFAULT_LIMIT = 20;
const MAX_MONTHS = 4;
const CACHE_MS = 60_000;

export class ImportError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "ImportError";
  }
}

export type ImportQuery = { username: string; game?: string; month?: string };
export type ImportResult = { username: string; games: Game[]; checkedMonths: string[] };

export function importQuery(params: URLSearchParams): ImportQuery {
  const username = (params.get("username") || "").trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(username))
    throw new ImportError("Enter a valid Chess.com username.");
  const rawGame = params.get("game");
  const link = rawGame ? gameLink(rawGame) : null;
  if (rawGame && link?.source !== "chesscom")
    throw new ImportError("Enter a valid Chess.com game link.");
  const month = params.get("month") || undefined;
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new ImportError("Choose a valid archive month.");
  return { username, game: link?.url, month };
}

type ArchiveRow = { rules?: string; url?: string; pgn?: string; end_time?: number };

function toGame(row: ArchiveRow, username: string, link: GameLink): Game | undefined {
  if (row.rules !== "chess" || typeof row.pgn !== "string") return;
  try {
    const { headers, moves } = readGame(row.pgn);
    const white = headers.White?.toLowerCase() === username;
    const black = headers.Black?.toLowerCase() === username;
    if ((!white && !black) || !moves.some((m) => m.color === (white ? "w" : "b"))) return;
    const game = parseGame(row.pgn, "chesscom", username, link);
    const type = link.url.includes("/daily/") ? "daily" : "live";
    return {
      ...game,
      id: "chesscom-" + type + "-" + link.id,
      playedAgo: typeof row.end_time === "number" && Number.isFinite(row.end_time)
        ? new Date(row.end_time * 1000).toISOString().slice(0, 10)
        : game.playedAgo,
      importedFor: username,
    };
  } catch {
    // Malformed, unfinished and unsupported games must not become puzzles.
    return;
  }
}

/** Public-data importer. No Chess.com credentials; no user-supplied upstream hosts.
 * All PubAPI lookups are serialized and repeated lookups use a small TTL cache. */
export function createChesscomImporter(fetcher: typeof fetch = (...args) => fetch(...args)) {
  const cache = new Map<string, { expires: number; value: ImportResult }>();
  const ongoing = new Map<string, Promise<ImportResult>>();
  let queue: Promise<unknown> = Promise.resolve();

  async function request(path: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetcher(API + path, {
        headers: {
          Accept: "application/json",
          "User-Agent": process.env.SAMEMOVE_CHESSCOM_USER_AGENT || "SameMove/0.1 (local chess game archive demo)",
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ImportError("Couldn’t reach Chess.com. Try again or paste a PGN.", 502);
    }
    if (response.status === 404 || response.status === 410)
      throw new ImportError("Chess.com player or archive not found. Check the username.", 404);
    if (response.status === 429)
      throw new ImportError("Chess.com is rate limiting requests. Wait a minute and retry.", 429);
    if (response.status === 401 || response.status === 403)
      throw new ImportError("Chess.com blocked this lookup. Retry later or paste a PGN.", 502);
    if (!response.ok)
      throw new ImportError("Chess.com is temporarily unavailable. Try again.", 502);
    try {
      return await response.json();
    } catch {
      throw new ImportError("Chess.com did not return archive data. Retry later or paste a PGN.", 502);
    }
  }

  async function load(q: ImportQuery): Promise<ImportResult> {
    const base = q.username + "/games/";
    const data = await request(base + "archives") as { archives?: unknown };
    if (!Array.isArray(data?.archives))
      throw new ImportError("Chess.com returned an invalid archive list.", 502);
    // Only use YYYY/MM from the official archive list. Never fetch its URLs directly.
    const periods = [...new Set(data.archives.flatMap((a: unknown) => {
      if (typeof a !== "string") return [];
      const period = a.match(/\/(\d{4}\/(?:0[1-9]|1[0-2]))\/?$/)?.[1];
      return period ? [period] : [];
    }))].sort().reverse();
    const selected = q.month
      ? periods.filter((p) => p === q.month!.replace("-", "/"))
      : periods.slice(0, MAX_MONTHS);
    const games: Game[] = [];
    const seen = new Set<string>();
    const checkedMonths: string[] = [];
    for (const period of selected) {
      const archive = await request(base + period) as { games?: unknown };
      if (!Array.isArray(archive?.games))
        throw new ImportError("Chess.com returned invalid game data.", 502);
      checkedMonths.push(period);
      const rows = (archive.games as ArchiveRow[])
        .filter((row) => row && typeof row === "object")
        .slice().reverse().sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
      for (const row of rows) {
        const link = typeof row.url === "string" ? gameLink(row.url) : null;
        if (!link || link.source !== "chesscom" || (q.game && link.url !== q.game) || seen.has(link.url)) continue;
        const game = toGame(row, q.username, link);
        if (!game) continue;
        seen.add(link.url);
        games.push(game);
        if (q.game || games.length >= DEFAULT_LIMIT) break;
      }
      if ((q.game && games.length) || games.length >= DEFAULT_LIMIT) break;
    }
    if (!games.length)
      throw new ImportError(q.game
        ? "Game missing from the archive. Check the player and month. New games may take time to appear."
        : "No finished standard games found in recent archives. Try another username or paste a PGN.", 404);
    return { username: q.username, games, checkedMonths };
  }

  return function lookup(query: ImportQuery): Promise<ImportResult> {
    // Normalize again when called outside the HTTP handler.
    const params = new URLSearchParams({ username: query.username });
    if (query.game) params.set("game", query.game);
    if (query.month) params.set("month", query.month);
    const q = importQuery(params);
    const key = JSON.stringify(q);
    const found = cache.get(key);
    if (found && found.expires > Date.now()) return Promise.resolve(found.value);
    const pending = ongoing.get(key);
    if (pending) return pending;
    if (ongoing.size >= 8)
      return Promise.reject(new ImportError("The importer is busy. Please retry in a moment.", 503));
    const task = queue.then(() => load(q)).then((value) => {
      cache.set(key, { expires: Date.now() + CACHE_MS, value });
      if (cache.size > 64) cache.delete(cache.keys().next().value!);
      return value;
    }).finally(() => ongoing.delete(key));
    ongoing.set(key, task);
    queue = task.catch(() => {});
    return task;
  };
}

export const lookupChesscom = createChesscomImporter();

export async function chesscomResponse(params: URLSearchParams): Promise<Response> {
  try {
    return Response.json(await lookupChesscom(importQuery(params)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof ImportError ? error.message : "Game import failed. Try again." },
      { status: error instanceof ImportError ? error.status : 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

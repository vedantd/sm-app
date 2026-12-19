import { v1Mode, importV1 } from "./api/compat";
import { readGame } from "./chess-utils";
import type { Game } from "./mock-data";

export type Provider = "chesscom" | "lichess";
export const providerName = { chesscom: "Chess.com", lichess: "Lichess" };

// Canonicalize the public game URL. Never forward analysis paths, queries or private player suffixes.
export function gameLink(value: string) {
  const text =
    value.trim().match(/https?:\/\/[^\s]+/i)?.[0] ?? "https://" + value.trim();
  try {
    const url = new URL(text);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "lichess.org") {
      const id = url.pathname.match(
        /^\/(?:game\/(?:export\/)?)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:\/(?:white|black))?\/?$/,
      )?.[1];
      if (id)
        return {
          source: "lichess" as const,
          id,
          url: "https://lichess.org/" + id,
        };
    }
    if (host === "chess.com") {
      const m = url.pathname.match(
        /^\/(?:analysis\/)?(?:game\/(live|daily)|(live|daily)\/game)\/(\d+)(?:\/(?:analysis|review|white|black))?\/?$/,
      );
      if (m)
        return {
          source: "chesscom" as const,
          id: m[3],
          url: "https://www.chess.com/game/" + (m[1] || m[2]) + "/" + m[3],
        };
    }
  } catch {
    return null;
  }
  return null;
}
export type GameLink = NonNullable<ReturnType<typeof gameLink>>;
export function asPlayer(game: Game, side: Game["side"]): Game {
  const { headers, result } = readGame(game.pgn);
  const white = side === "white";
  return {
    ...game,
    side,
    opponent: (white ? headers.Black : headers.White) || "Opponent",
    result:
      result === "1/2-1/2"
        ? "DRAW"
        : result === (white ? "1-0" : "0-1")
          ? "WON"
          : "LOST",
  };
}
export function parseGame(
  pgn: string,
  source: Game["source"],
  name = "",
  link?: GameLink,
): Game {
  const { headers } = readGame(pgn);
  const url = (
    link ||
    gameLink(headers.Link || "") ||
    gameLink(headers.Site || "")
  )?.url;
  const control = headers.TimeControl?.match(/^(\d+)(?:\+(\d+))?$/);
  const timeControl = control
    ? (Number(control[1]) % 60
        ? control[1] + " sec"
        : Number(control[1]) / 60 + " min") +
      (Number(control[2]) ? " + " + control[2] + " sec" : "")
    : "Standard";
  return asPlayer(
    {
      pgn,
      source,
      id: crypto.randomUUID(),
      url,
      timeControl,
      playedAgo: headers.Date || "Imported",
      side: "white",
      result: "DRAW",
      opponent: "",
    },
    headers.Black?.toLowerCase() === name.toLowerCase() ? "black" : "white",
  );
}
async function request(url: string, accept: string) {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: accept },
      signal: AbortSignal.timeout(15000),
      credentials: "omit",
    });
  } catch {
    throw Error(
      "Couldn’t reach the chess site. Retry or paste the PGN instead.",
    );
  }
  if (res.status === 403)
    throw Error(
      "The chess site blocked this lookup. Paste the game’s PGN instead.",
    );
  if (res.status === 429)
    throw Error("Too many requests. Give it a minute or paste the PGN.");
  if (!res.ok)
    throw Error("No public game or player found. Check the name or link.");
  return res;
}

export async function importGames(
  source: Provider,
  raw: string,
  link?: GameLink,
  month?: string,
): Promise<Game[]> {
  const name = raw.trim().replace(/^@/, "").toLowerCase();
  if(v1Mode)return importV1(source,name,{...(link?{url:link.url}:{}),...(month?{month}: {})});
  if (!(link && source === "lichess") && !/^[a-z0-9_-]{2,30}$/.test(name))
    throw Error("Enter a valid player username.");
  if (source === "chesscom") {
    const params = new URLSearchParams({ username: name });
    if (link) params.set("game", link.url);
    if (month) params.set("month", month);
    let response: Response;
    try {
      response = await fetch("/api/import/chesscom?" + params, {
        cache: "no-store",
        signal: AbortSignal.timeout(65_000),
      });
    } catch {
      throw Error("Couldn’t reach the import server. Try again or paste the PGN.");
    }
    const data = await response.json() as { games?: Game[]; error?: string };
    if (!response.ok || !Array.isArray(data.games) || !data.games.length)
      throw Error(data.error || "No public Chess.com games found.");
    return data.games;
  }
  if (source === "lichess" && link) {
    const response = await request(
      "https://lichess.org/game/export/" +
        link.id +
        "?evals=false&clocks=false",
      "application/x-chess-pgn",
    );
    return [parseGame(await response.text(), source, name, link)];
  }

  const games: Game[] = [];
  function add(pgn: string, url?: string) {
    try {
      games.push(
        parseGame(pgn, source, name, gameLink(url || "") || undefined),
      );
    } catch (e) {
      if (link) throw e;
    } // Ignore unsupported variants in a player's archive.
  }
  const response = await request(
    "https://lichess.org/api/games/user/" +
      name +
      "?max=12&finished=true&ongoing=false&evals=false&clocks=false",
    "application/x-chess-pgn",
  );
  for (const pgn of (await response.text()).trim().split(/\n(?=\[Event ")/))
    add(pgn);
  if (!games.length)
    throw Error(
      link
        ? "Game missing from the archive. Check the player and month. New games can take time to appear."
        : "No finished standard games found. Try another player or paste a PGN.",
    );
  return games;
}

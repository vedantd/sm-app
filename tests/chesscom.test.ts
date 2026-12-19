import { test } from "node:test";
import * as assert from "node:assert/strict";
import { createChesscomImporter, importQuery, ImportError } from "../server/chesscom";
import { CHESSCAT_PGN, NIGHTOWL_PGN } from "../src/lib/mock-data";
import { readGame } from "../src/lib/chess-utils";
import { challengeFromDraft } from "../src/lib/challenges";

const username = "vedant64";
const base = "https://api.chess.com/pub/player/" + username + "/games/";
const row = (id: number, pgn = CHESSCAT_PGN, rules = "chess", end_time = id) =>
  ({ rules, url: "https://www.chess.com/game/live/" + id, pgn, end_time });
const owner = { id: "alice", handle: "alice" };
function fixture() {
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push(url);
    assert.ok(new Headers(init?.headers).get("User-Agent")?.includes("SameMove"));
    assert.ok(url.startsWith(base)); // Even a forged archive host is not used.
    if (url.endsWith("archives"))
      return Response.json({ archives: [
        "https://example.invalid/games/2025/06",
        base + "2025/08", base + "2025/07", base + "2025/08",
      ] });
    if (url.endsWith("2025/08"))
      return Response.json({ games: [row(90, "1. e4 *"), row(98, CHESSCAT_PGN, "chess960")] });
    if (url.endsWith("2025/07"))
      return Response.json({ games: [
        row(102), row(104), row(104), row(103, '[Event "A different game"]\n[White "somebody"]\n[Black "else"]\n[Result "1-0"]\n\n1. e4 1-0'),
        row(105, "1. e4 *"), row(100, NIGHTOWL_PGN, "chess960"),
      ] });
    return Response.json({ games: [row(99)] });
  };
  return { requests, lookup: createChesscomImporter(fetcher) };
}
test("username and link validated before any provider request", () => {
  assert.deepEqual(importQuery(new URLSearchParams({ username: " @Vedant64 " })), { username, game: undefined, month: undefined });
  const invalid: Record<string, string>[] = [
    { username: "https://example.org" },
    { username, game: "https://lichess.org/abcdefgh" },
    { username, month: "2025-13" },
  ];
  for (const params of invalid) assert.throws(() => importQuery(new URLSearchParams(params)), ImportError);
});
test("imports valid recent finished games, falls back to older archives, sorts and deduplicates", async () => {
  const { requests, lookup } = fixture();
  const result = await lookup({ username: "Vedant64" });
  assert.deepEqual(result.games.map((g) => g.id), ["chesscom-live-104", "chesscom-live-102", "chesscom-live-99"]);
  assert.deepEqual(result.checkedMonths, ["2025/08", "2025/07", "2025/06"]);
  assert.equal(result.games[0].side, "black");
  assert.equal(result.games[0].opponent, "chesscat");
  assert.equal(result.games[0].importedFor, username);
  const game = result.games[0];
  const move = readGame(game.pgn).moves.find((m) => m.color === "b")!;
  const challenge = challengeFromDraft(owner, { game, plyIndex: move.index, question: "What would you play?", note: "", includeLink: true }, "puzzle");
  assert.equal(challenge.fen, move.before);
  assert.equal(challenge.answerUci, move.uci);
  assert.equal(challenge.sourceUrl, game.url);
  assert.equal(requests.length, 4);
  assert.equal(await lookup({ username }), result); // Repeated demo clicks do not hit PubAPI.
  assert.equal(requests.length, 4);
});
test("specific game lookup never substitutes another game and supports exact archive month", async () => {
  const { lookup } = fixture();
  const game = "https://www.chess.com/game/live/102";
  const result = await lookup({ username, game, month: "2025-07" });
  assert.equal(result.games.length, 1);
  assert.equal(result.games[0].url, game);
  await assert.rejects(lookup({ username, game, month: "2025-08" }), /Game missing/);
});
test("upstream throttling, unknown players and invalid JSON fail explicitly", async () => {
  for (const [status, message] of [[429, /rate limiting/], [404, /not found/], [403, /blocked/], [503, /unavailable/]] as const) {
    const lookup = createChesscomImporter(async () => new Response("", { status }));
    await assert.rejects(lookup({ username }), message);
  }
  const lookup = createChesscomImporter(async () => new Response("<html>not JSON</html>"));
  await assert.rejects(lookup({ username }), /did not return archive data/);
});

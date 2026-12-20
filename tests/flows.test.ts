import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readGame, tryMove, boardFromFen } from "../src/lib/chess-utils";
import {
  maya,
  mockGames,
  NIGHTOWL_PGN,
  CHESSCAT_PGN,
  type Draft,
} from "../src/lib/mock-data";
import { gameLink, parseGame, importGames } from "../src/lib/imports";
import {
  nameError,
  normalizeName,
  commitMove,
  challengeFromDraft,
  unavailable,
} from "../src/lib/challenges";
import { destination } from "../src/lib/navigation";

const owner = { id: "a", handle: "alice" },
  friend = { id: "b", handle: "bob" };
const draft: Draft = {
  game: mockGames[2],
  plyIndex: 7,
  question: "",
  note: "Low on time",
  includeLink: false,
};
test("black plays from the position before the selected move", () => {
  const c = challengeFromDraft(owner, draft, "one");
  const { moves } = readGame(CHESSCAT_PGN);
  assert.equal(c.sideToMove, "b");
  assert.equal(c.fen, moves[6].after);
  assert.equal(c.answerSan, "O-O");
  assert.equal(c.answerUci, "e8g8");
  assert.equal(boardFromFen(c.fen, "b")[0][0].square, "h1");
  assert.equal(c.replies.length, 0);
  assert.throws(() =>
    challengeFromDraft(owner, { ...draft, plyIndex: 6 }, "two"),
  );
});
test("retries do not overwrite the first legal reply or generate extra notifications", () => {
  const c = challengeFromDraft(owner, draft, "test");
  assert.throws(() => commitMove(c, owner, "e8g8"));
  assert.throws(() => commitMove(c, friend, "a7a4"));
  assert.equal(c.replies.length, 0);
  const reply = commitMove(c, friend, "e8g8");
  assert.equal(reply.san, "O-O");
  assert.equal(reply.read, false);
  assert.equal(commitMove(c, { ...friend, handle: "robert" }, "d7d5"), reply);
  assert.equal(c.replies.length, 1);
});
test("expiry and revocation block replies", () => {
  const expired = { ...maya, expiresAt: 1 };
  assert.equal(unavailable(expired), "Link expired");
  assert.throws(() => commitMove(expired, friend, "e2b2"));
  assert.throws(() => commitMove({ ...maya, revoked: true }, friend, "e2b2"));
});
test("Maya's ending matches the selected position and the alternative mate is legal", () => {
  const game = readGame(maya.gamePgn);
  assert.equal(game.moves[0].before, maya.fen);
  assert.equal(game.moves[0].number, 32);
  assert.equal(game.moves[1].san, "Rd1#");
  assert.equal(game.checkmate, true);
  assert.equal(tryMove(maya.fen, "e2", "e8")?.san, "Re8#");
});
test("en passant and all promotions are legal only in the right position", () => {
  assert.equal(
    tryMove("7k/8/8/3pP3/8/8/8/7K w - d6 0 50", "e5", "d6")?.san,
    "exd6",
  );
  const fen = "7k/P7/8/8/8/8/8/7K w - - 0 55";
  for (const promotion of ["q", "n", "b", "r"])
    assert.equal(tryMove(fen, "a7", "a8", promotion)?.uci, "a7a8" + promotion);
  assert.equal(tryMove(fen, "a7", "a8"), null);
});
test("reject missing moves, unfinished games, unsupported variants and multiple games", () => {
  for (const pgn of [
    "",
    "1-0",
    "1. e4 *",
    '[Variant "Chess960"]\n\n1. d4 1-0',
    NIGHTOWL_PGN + "\n\n" + NIGHTOWL_PGN,
    "1. e5 1-0",
  ])
    assert.throws(() => readGame(pgn));
  assert.equal(readGame("1. e4 e5 1-0").moves.length, 2);
});
test("private player suffixes, URL query and analysis paths never become shared links", () => {
  assert.equal(
    gameLink("https://lichess.org/Abc12345WXYZ/black#5")?.url,
    "https://lichess.org/Abc12345",
  );
  assert.equal(gameLink("https://lichess.org/game/Abc12345")?.id, "Abc12345");
  assert.equal(
    gameLink("Look! https://chess.com/analysis/game/live/567/review?move=2")
      ?.url,
    "https://www.chess.com/game/live/567",
  );
  assert.equal(gameLink("https://chess.com.example.org/game/live/567"), null);
  const game = parseGame(
    '[Link "https://www.chess.com/game/live/123"]\n' + CHESSCAT_PGN,
    "pgn",
    "vedant64",
  );
  assert.equal(game.side, "black");
  assert.equal(game.opponent, "chesscat");
  assert.equal(
    challengeFromDraft(owner, { ...draft, game }, "one").sourceUrl,
    undefined,
  );
  assert.equal(
    challengeFromDraft(owner, { ...draft, game, includeLink: true }, "two")
      .sourceUrl,
    game.url,
  );
});
test("Chess.com imports use the same-origin backend and retain a precise link", async (t) => {
  const link = gameLink("chess.com/game/live/123")!;
  const game = parseGame(CHESSCAT_PGN, "chesscom", "vedant64", link);
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.ok(url.startsWith("/api/import/chesscom?"));
    const params = new URL(url, "http://localhost").searchParams;
    assert.equal(params.get("username"), "vedant64");
    return params.get("game") === link.url
      ? Response.json({ games: [game] })
      : Response.json({ error: "Game missing from the archive." }, { status: 404 });
  });
  const games = await importGames("chesscom", "@Vedant64", link);
  assert.equal(games.length, 1);
  assert.equal(games[0].opponent, "chesscat");
  await assert.rejects(importGames("chesscom", "vedant64", gameLink("chess.com/game/live/124")!), /missing/);
});
test("Lichess imports by ID and handles throttling", async (t) => {
  const link = gameLink("https://lichess.org/ZZZZ1234")!;
  t.mock.method(globalThis, "fetch", async (url: string) =>
    url.includes("/game/export/ZZZZ1234?")
      ? new Response(NIGHTOWL_PGN)
      : new Response("", { status: 429 }),
  );
  assert.equal((await importGames("lichess", "", link))[0].url, link.url);
  await assert.rejects(importGames("lichess", "alice"), /Too many/);
});
test("username uniqueness and invitation return paths", () => {
  assert.ok(nameError(normalizeName("@Alice"), [owner]));
  assert.equal(nameError("alice", [owner], "a"), "");
  assert.equal(destination("/home"), "/home");
  assert.equal(destination("/play/maya32"), "/play/maya32");
  assert.equal(destination("/daily/0008Q?move=f5e5"), "/daily/0008Q?move=f5e5");
  assert.equal(destination("/chat/person-123?position=456&reply=1"), "/chat/person-123?position=456&reply=1");
  assert.equal(destination("/discover?reply=1"), "/discover");
  assert.equal(destination("//other.example"), "/inbox");
  assert.equal(destination("/profile/edit"), "/profile/edit");
  assert.equal(destination("/profile/delete"), "/profile/delete");
});

test("demo replies are legal and independent of newly published challenges", async () => {
  const { sampleReplies } = await import("../src/lib/sample-replies");
  assert.deepEqual(
    sampleReplies.replies.map((r) => r.san),
    ["Nxe5", "O-O"],
  );
  assert.equal(sampleReplies.answerSan, "Nxe5");
  assert.equal(challengeFromDraft(owner, draft, "other").replies.length, 0);
});


test("milestones choose the nearest unfinished goal without mutating the catalog", async () => {
  const { nextMilestone } = await import("../src/lib/milestones");
  const m = (id: string, current: number, target: number, earned = false) => ({id, title:id, description:"", current, target, earned});
  const goals = [m("first",1,1,true),m("ten_moves",5,10),m("circle_builder",4,5)];
  assert.equal(nextMilestone(goals)?.id,"circle_builder");
  assert.deepEqual(goals.map(g=>g.id),["first","ten_moves","circle_builder"]);
  assert.equal(nextMilestone([goals[0]]),undefined);
  assert.equal(nextMilestone([m("a",0,1),m("b",0,5)])?.id,"a");
});

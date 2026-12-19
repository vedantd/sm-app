// Live smoke test against a private npm run demo instance. Creates disposable
// demo users and real imported-game puzzles there; never run against production.
import assert from "node:assert/strict";
import { Chess } from "chess.js";

const username = process.argv[2] || "hikaru";
const origin = process.env.SAMEMOVE_SMOKE_ORIGIN || "http://127.0.0.1:3000";
const request = async (pathname, { token, action, input } = {}) => {
  const response = await fetch(origin + pathname, {
    method: action ? "POST" : "GET",
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(action ? { "Content-Type": "application/json" } : {}) },
    ...(action ? { body: JSON.stringify({ action, input }) } : {}),
    signal: AbortSignal.timeout(70_000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "HTTP " + response.status);
  return data;
};
const config = await request("/api/social");
assert.equal(config.demo, true, "Run this only on a private demo instance.");
const result = await request("/api/import/chesscom?" + new URLSearchParams({ username }));
assert.ok(result.games?.length, "Live archive returned no games.");
const game = result.games[0];
assert.equal(game.source, "chesscom");
assert.equal(game.importedFor, username.toLowerCase().replace(/^@/, ""));
assert.ok(game.url?.startsWith("https://www.chess.com/game/"));
const chess = new Chess();
chess.loadPgn(game.pgn);
const moves = chess.history({ verbose: true });
const own = moves.map((move, index) => ({ move, index })).filter(({ move }) => move.color === game.side[0]);
const { move, index } = own[Math.floor(own.length / 2)];
const board = new Chess(move.before);
const actual = move.lan;
const alternative = board.moves({ verbose: true }).find((m) => m.lan !== actual)?.lan;
assert.ok(alternative, "Select a game with at least two legal choices.");
console.log("LIVE IMPORT:", result.games.length, "games;", game.url, game.side, "vs", game.opponent);
console.log("PUZZLE:", move.before, "original", actual, "alternative", alternative);

const suffix = Date.now().toString(36).slice(-7);
async function login(role) {
  const handle = "sm_" + role + "_" + suffix;
  const r = await request("/api/social", { action: "demoLogin", input: { handle, existing: false } });
  return { handle, id: r.view.user.id, token: r.demoToken };
}
const [a, b, c] = await Promise.all(["sender", "friend", "group"].map(login));
const act = (p, action, input = {}) => request("/api/social", { token: p.token, action, input });
const view = (p, token) => request("/api/social" + (token ? "?token=" + token : ""), { token: p.token });
for (const friend of [b, c]) {
  await act(a, "friend", { target: friend.id });
  await act(friend, "friendAccept", { target: a.id });
}
const circle = (await act(a, "circleCreate", { name: "Live demo chess", targets: [b.id, c.id] })).value;
for (const friend of [b, c]) await act(friend, "circleAnswer", { circle, accept: true });
await act(a, "profile", { chesscom: result.username });
const challenge = (await act(a, "publish", { draft: {
  game, plyIndex: index, question: "What would you play here?", note: "Actual archive game", includeLink: true,
} })).value;
await act(a, "send", { challenge, targets: [b.id], circles: [circle] });
const bView = await view(b);
const direct = bView.deliveries.find((d) => d.challenge === challenge && !d.circleId).share;
const group = bView.deliveries.find((d) => d.challenge === challenge && d.circleId === circle).share;
const pre = (await view(b, direct)).current;
assert.equal(pre.fen, move.before);
assert.equal(pre.answerUci, "");
assert.equal(pre.gamePgn, "");
await act(b, "lock", { share: direct, uci: alternative });
const reveal = (await view(b, direct)).current;
assert.equal(reveal.answerUci, actual);
assert.equal(reveal.replies[0].uci, alternative);
assert.equal(reveal.sourceUrl, game.url);
const replay = new Chess();
replay.loadPgn(reveal.gamePgn);
assert.deepEqual(replay.history(), chess.history());
await assert.rejects(act(b, "lock", { share: group, uci: actual }), /already played/i);
await act(b, "attach", { share: group });
const thread = (await view(b, group)).current.threadId;
await act(b, "comment", { thread, text: "I chose " + alternative + " instead." });
const unseen = await view(c, group);
assert.equal(unseen.current.answerUci, "");
assert.ok(!unseen.threads.some((t) => t.id === thread));
await act(c, "lock", { share: group, uci: actual });
assert.ok((await view(c, group)).threads.find((t) => t.id === thread)?.messages.length);
await act(c, "chatSend", { conversation: "group-" + circle, text: "Great position!" });
const owner = await view(a);
const tracked = owner.challenges.find((x) => x.token === challenge);
assert.equal(tracked.replies.length, 2);
assert.equal(tracked.replies.find((r) => r.playerId === b.id).uci, alternative);
assert.equal(tracked.replies.find((r) => r.playerId === c.id).uci, actual);
assert.ok(owner.messages.some((m) => m.conversation === "group-" + circle));
const link = (await act(a, "makeLink", { challenge })).value;
await act(b, "accept", { share: link });
await act(b, "attach", { share: link });
assert.equal((await view(a)).challenges.find((x) => x.token === challenge).replies.length, 2);
console.log("PASS: real PGN -> direct and group share -> spoiler-free attempt -> compare/replay -> deduplicated responses -> group chat -> external link.");
console.log("Demo accounts:", a.handle, b.handle, c.handle, "Challenge:", challenge);

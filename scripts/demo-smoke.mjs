// Live smoke test against local or password-protected hosted SameMove DEMO.
// Creates disposable accounts, verifies a two-device link flow, then cleans up.
import assert from "node:assert/strict";
import { Chess } from "chess.js";

const username = process.argv[2] || "hikaru";
const origin = process.env.SAMEMOVE_SMOKE_ORIGIN || "http://127.0.0.1:3000";
const request = async (pathname, { token, cookie, action, input } = {}) => {
  const response = await fetch(origin + pathname, {
    method: action ? "POST" : "GET",
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(action ? { "Content-Type": "application/json" } : {}) },
    ...(action ? { body: JSON.stringify({ action, input }) } : {}),
    signal: AbortSignal.timeout(70_000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "HTTP " + response.status);
  const sessionCookie = response.headers.get("set-cookie")?.split(";")[0];
  return { ...data, sessionCookie };
};
const config = await request("/api/social");
assert.equal(config.demo, true, "Run this only on a demo instance.");
if (!origin.includes("localhost") && !origin.includes("127.0.0.1")) assert.equal(config.hostedDemo, true);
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
  const password = "Smoke-" + suffix + "-" + role + "-demo";
  const r = await request("/api/social", { action: "demoLogin", input: { handle, password, existing: false } });
  if (config.hostedDemo) {
    assert.ok(r.sessionCookie?.startsWith("samemove_session="));
    assert.equal(r.demoToken, undefined);
  }
  return { handle, password, id: r.view.user.id, token: r.demoToken, cookie: r.sessionCookie };
}
const [a, b, c] = await Promise.all(["sender", "friend", "group"].map(login));
const act = (p, action, input = {}) => request("/api/social", { token: p.token, cookie: p.cookie, action, input });
const view = (p, token) => request("/api/social" + (token ? "?token=" + token : ""), { token: p.token, cookie: p.cookie });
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
// A fourth player gets ONLY a share link (as on WhatsApp), no prior friendship.
const linkPage = await fetch(origin + "/c/" + link);
assert.ok(linkPage.ok, "Public invitation page must load without authentication.");
const anonymous = await view({}, link);
assert.equal(anonymous.current.fen, move.before);
assert.equal(anonymous.current.gamePgn, "");
assert.equal(anonymous.current.answerUci, "");
const external = await login("link");
assert.equal((await view(external)).friends.length, 0);
await act(external, "accept", { share: link });
await act(external, "lock", { share: link, uci: alternative });
assert.equal((await view(external, link)).current.answerUci, actual);
const freshOwner = await view(a);
assert.equal(freshOwner.challenges.find((x) => x.token === challenge).replies.length, 3);
assert.ok(freshOwner.activity.some((n) => n.kind === "move" && n.actor === external.id));
assert.equal((await view(external)).friends.length, 0);
if (config.hostedDemo) {
  await assert.rejects(request("/api/social", { action: "demoLogin", input: { handle: a.handle, password: "wrong password", existing: true } }), /incorrect/);
  const again = await request("/api/social", { action: "demoLogin", input: { handle: a.handle, password: a.password, existing: true } });
  assert.equal(again.view.user.id, a.id);
  const resumed = await view({ cookie: again.sessionCookie });
  assert.equal(resumed.challenges.find((x) => x.token === challenge).replies.length, 3);
}
console.log("PASS: anonymous external link -> independent account -> move -> sender response and notification.");
console.log("PASS: real PGN -> direct and group share -> spoiler-free attempt -> compare/replay -> deduplicated responses -> group chat -> external link.");
for (const account of [external, b, c, a]) await act(account, "delete", { confirm: account.handle });
console.log("Disposable smoke accounts removed.");

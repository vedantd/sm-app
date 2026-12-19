import {
  buildConversations,
  personChat,
  groupChat,
} from "../src/lib/conversations";
import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  initialDB,
  mutate,
  view,
  googleAccount,
  playerFor,
  session,
  type DB,
} from "../src/lib/server/social";
import { maya, mockGames, type Draft } from "../src/lib/mock-data";
import { readGame } from "../src/lib/chess-utils";
const config = { demo: true, google: false };
const draft: Draft = {
  game: mockGames[0],
  plyIndex: 2,
  question: "Find the move?",
  note: "Private note",
  includeLink: false,
};
function setup() {
  const db = initialDB();
  const login = (handle: string) =>
    mutate(db, "", "demoLogin", { handle, existing: false }, true).player!;
  return {
    db,
    a: login("alice"),
    b: login("bobby"),
    c: login("carol"),
    d: login("daniel"),
  };
}
function action(
  db: DB,
  p: string,
  action: string,
  input: Record<string, unknown> = {},
) {
  return mutate(db, p, action, input, true).value as string;
}
function connect(db: DB, a: string, b: string) {
  action(db, a, "friend", { target: b });
  action(db, b, "friendAccept", { target: a });
}
function publish(db: DB, a: string) {
  return action(db, a, "publish", { draft });
}
function answer(db: DB, c: string) {
  return db.challenges.find((x) => x.token === c)!.answerUci;
}
function share(db: DB, c: string, kind: string, target?: string) {
  return db.shares.find(
    (s) =>
      s.challenge === c && s.kind === kind && (!target || s.target === target),
  )!.id;
}

test("Google subject stays stable, demo identity is explicitly opt-in, sessions are opaque", () => {
  const db = initialDB();
  const a = googleAccount(db, "subject123");
  assert.equal(a, googleAccount(db, "subject123"));
  assert.notEqual(a, googleAccount(db, "subject456"));
  assert.throws(() => mutate(db, "", "demoLogin", { handle: "alice" }, false));
  action(db, a, "name", { handle: "alice" });
  const token = session(db, a);
  assert.equal(playerFor(db, token), a);
  assert.equal(playerFor(db, "forged"), "");
  assert.notEqual(db.sessions[0].id, token);
  const v = view(db, a, {}, config);
  assert.equal(v.user?.handle, "alice");
  assert.ok(!JSON.stringify(v).includes("subject123"));
});
test("friend requests require acceptance, crossing requests converge, block overrides", () => {
  const { db, a, b } = setup();
  const c = publish(db, a);
  assert.throws(() => action(db, a, "send", { challenge: c, targets: [b] }));
  action(db, a, "friend", { target: b });
  assert.equal(view(db, b, {}, config).friends[0].status, "pending");
  action(db, b, "friend", { target: a });
  assert.equal(db.friendships.length, 1);
  assert.equal(db.friendships[0].status, "accepted");
  action(db, b, "block", { target: a });
  assert.throws(() => action(db, a, "send", { challenge: c, targets: [b] }));
  assert.equal(view(db, a, { profile: b }, config).profile, undefined);
});
test("direct delivery appears before play and private payload excludes answer, note and game", () => {
  const { db, a, b, c } = setup();
  connect(db, a, b);
  const ch = publish(db, a);
  action(db, a, "send", { challenge: ch, targets: [b] });
  const s = share(db, ch, "direct", b);
  const v = view(db, b, { token: s }, config);
  assert.equal(v.deliveries.length, 1);
  assert.equal(v.deliveries[0].played, false);
  assert.equal(v.current?.fen, db.challenges[0].fen);
  assert.equal(v.current?.answerUci, "");
  assert.equal(v.current?.gamePgn, "");
  assert.equal(v.current?.note, undefined);
  assert.equal(v.current?.replies.length, 0);
  assert.equal(view(db, c, { token: s }, config).current, undefined);
  assert.equal(view(db, "", { token: s }, config).current, undefined);
  action(db, b, "lock", { share: s, uci: answer(db, ch) });
  assert.equal(
    view(db, b, { token: s }, config).current?.answerUci,
    answer(db, ch),
  );
  assert.equal(
    view(db, a, {}, config).activity.filter((n) => n.kind === "move").length,
    1,
  );
  action(db, b, "lock", { share: s, uci: "a1a8" });
  assert.equal(db.challenges.find((c) => c.token === ch)?.replies.length, 1);
});
test("external link acceptance is explicit and recipients cannot access each other's reply", () => {
  const { db, a, b, c } = setup();
  const ch = publish(db, a);
  const s = action(db, a, "makeLink", { challenge: ch });
  assert.notEqual(s, ch);
  assert.equal(view(db, b, { token: s }, config).deliveries.length, 0);
  assert.throws(() => action(db, b, "lock", { share: s, uci: answer(db, ch) }));
  action(db, b, "accept", { share: s });
  assert.equal(view(db, b, { token: s }, config).deliveries.length, 1);
  action(db, b, "lock", { share: s, uci: answer(db, ch) });
  action(db, c, "accept", { share: s });
  action(db, c, "lock", { share: s, uci: answer(db, ch) });
  const vb = view(db, b, { token: s }, config);
  assert.deepEqual(
    vb.current?.replies.map((r) => r.playerId),
    [b],
  );
  assert.equal(vb.threads.length, 1);
  assert.deepEqual(
    view(db, a, {}, config).challenges[0].replies.map((r) => r.playerId),
    [b, c],
  );
  action(db, a, "revoke", { challenge: ch });
  assert.equal(
    view(db, b, { token: s }, config).current?.answerUci,
    answer(db, ch),
  );
  assert.equal(view(db, "", { token: s }, config).current, undefined);
});
test("circle invitations, snapshot membership, spoiler protection and comments", () => {
  const { db, a, b, c, d } = setup();
  connect(db, a, b);
  connect(db, a, c);
  connect(db, a, d);
  const circle = action(db, a, "circleCreate", {
    name: "Friday Blitz",
    targets: [b, c],
  });
  assert.equal(view(db, b, {}, config).circles[0].members.length, 0);
  for (const p of [b, c])
    action(db, p, "circleAnswer", { circle, accept: true });
  const ch = publish(db, a);
  action(db, a, "send", { challenge: ch, circles: [circle] });
  const s = share(db, ch, "circle", circle);
  assert.equal(view(db, d, { token: s }, config).current, undefined);
  assert.throws(() => action(db, d, "accept", { share: s }));
  const thread = db.threads.find((t) => t.share === s)!.id;
  assert.throws(() => action(db, c, "comment", { thread, text: "Spoiler" }));
  action(db, b, "lock", { share: s, uci: answer(db, ch) });
  action(db, b, "comment", { thread, text: "I saw the tactic!" });
  let vc = view(db, c, { token: s }, config);
  assert.equal(vc.current?.progress, "1 of 2 played");
  assert.equal(vc.threads.length, 0);
  assert.equal(vc.current?.answerSan, "");
  action(db, c, "lock", { share: s, uci: answer(db, ch) });
  vc = view(db, c, { token: s }, config);
  assert.equal(vc.threads[0].messages[0].text, "I saw the tactic!");
  action(db, a, "circleInvite", { circle, targets: [d] });
  action(db, d, "circleAnswer", { circle, accept: true });
  assert.equal(view(db, d, { token: s }, config).current, undefined);
  action(db, a, "circleRemove", { circle, target: b });
  assert.equal(view(db, b, { token: s }, config).current, undefined);
  assert.throws(() => action(db, b, "comment", { thread, text: "No" }));
  action(db, a, "circleInvite", { circle, targets: [b] });
  action(db, b, "circleAnswer", { circle, accept: true });
  assert.equal(view(db, b, { token: s }, config).current, undefined);
});
test("one move across multiple audiences; explicit attach and revocation are scoped", () => {
  const { db, a, b, c } = setup();
  connect(db, a, b);
  connect(db, a, c);
  const circle = action(db, a, "circleCreate", {
    name: "Rapid",
    targets: [b, c],
  });
  for (const p of [b, c])
    action(db, p, "circleAnswer", { circle, accept: true });
  const ch = publish(db, a),
    link = action(db, a, "makeLink", { challenge: ch });
  action(db, a, "send", { challenge: ch, targets: [b], circles: [circle] });
  const direct = share(db, ch, "direct", b),
    group = share(db, ch, "circle", circle);
  action(db, b, "lock", { share: direct, uci: answer(db, ch) });
  let v = view(db, b, { token: group }, config);
  assert.equal(v.current?.alreadyPlayed, true);
  assert.equal(v.current?.answerUci, "");
  assert.equal(v.threads.length, 1);
  assert.throws(
    () => action(db, b, "lock", { share: group, uci: "a1a8" }),
    /already played/,
  );
  action(db, b, "attach", { share: group });
  assert.equal(db.challenges.find((c) => c.token === ch)?.replies.length, 1);
  action(db, a, "revoke", { challenge: ch });
  assert.equal(view(db, c, { token: link }, config).current, undefined);
  assert.ok(view(db, c, { token: group }, config).current);
  action(db, c, "lock", { share: group, uci: answer(db, ch) });
  assert.equal(
    view(db, c, { token: group }, config).current?.replies.length,
    2,
  );
});
test("notification mute, profile rename, report and block", () => {
  const { db, a, b } = setup();
  connect(db, a, b);
  const ch = publish(db, a);
  action(db, a, "send", { challenge: ch, targets: [b] });
  const s = share(db, ch, "direct", b);
  action(db, b, "preferences", { invites: false });
  assert.equal(view(db, b, {}, config).activity.length, 0);
  assert.equal(view(db, b, {}, config).deliveries.length, 1);
  action(db, b, "lock", { share: s, uci: answer(db, ch) });
  action(db, b, "profile", { handle: "rooksandfun" });
  assert.equal(
    view(db, a, {}, config).challenges[0].replies[0].handle,
    "rooksandfun",
  );
  const t = db.threads[0].id;
  action(db, a, "threadMute", { thread: t, mute: true });
  action(db, b, "comment", { thread: t, text: "Well played!" });
  assert.equal(
    view(db, a, {}, config).activity.filter((n) => n.kind === "comment").length,
    0,
  );
  action(db, a, "report", { subject: "thread:" + t, reason: "Test report" });
  assert.equal(db.reports.length, 1);
  assert.ok(!JSON.stringify(view(db, b, {}, config)).includes("Test report"));
  action(db, a, "block", { target: b });
  assert.equal(view(db, b, { token: s }, config).current, undefined);
  assert.equal(view(db, a, {}, config).threads.length, 0);
});
test("PGN replay privacy and link access are preserved after name edit", () => {
  const { db, a, b } = setup();
  const c = publish(db, a);
  const s = action(db, a, "makeLink", { challenge: c });
  action(db, b, "accept", { share: s });
  action(db, b, "lock", { share: s, uci: answer(db, c) });
  const v = view(db, b, { token: s }, config).current!;
  assert.equal(
    readGame(v.gamePgn).moves.length,
    readGame(draft.game.pgn).moves.length,
  );
  assert.equal(v.gamePgn.includes("nightowl"), false);
  action(db, a, "profile", { handle: "newalice" });
  assert.equal(view(db, b, { token: s }, config).current?.creator, "newalice");
});
test("group link requests require approval, reset excludes previous link", () => {
  const { db, a, b } = setup();
  const circle = action(db, a, "circleCreate", {
    name: "Chess friends",
    targets: [],
  });
  const old = db.circles[0].invite;
  action(db, b, "circleRequest", { invite: old });
  assert.equal(view(db, b, {}, config).circles[0].myStatus, "requested");
  assert.equal(view(db, b, {}, config).circles[0].members.length, 0);
  assert.throws(() =>
    action(db, b, "circleApprove", { circle, target: b, accept: true }),
  );
  action(db, a, "circleApprove", { circle, target: b, accept: true });
  assert.equal(view(db, b, {}, config).circles[0].myStatus, "active");
  action(db, a, "circleRotate", { circle });
  assert.equal(view(db, b, { invite: old }, config).circleInvite, undefined);
});
test("sample challenge is safe before a move", () => {
  const { db, a } = setup();
  assert.equal(
    view(db, a, { token: maya.token }, config).current?.answerUci,
    "",
  );
});

test("resolving a request clears its unread state, and circle mute suppresses move notifications", () => {
  const { db, a, b } = setup();
  action(db, a, "friend", { target: b });
  assert.equal(view(db, b, {}, config).unread, 1);
  action(db, b, "friendAccept", { target: a });
  assert.equal(view(db, b, {}, config).unread, 0);
  const circle = action(db, a, "circleCreate", {
    name: "Quiet blitz",
    targets: [b],
  });
  action(db, b, "circleAnswer", { circle, accept: true });
  assert.equal(view(db, b, {}, config).unread, 0);
  action(db, a, "circleMute", { circle, mute: true });
  const ch = publish(db, a);
  action(db, a, "send", { challenge: ch, circles: [circle] });
  const s = share(db, ch, "circle", circle);
  action(db, b, "lock", { share: s, uci: answer(db, ch) });
  assert.equal(
    view(db, a, {}, config).activity.some((n) => n.kind === "move"),
    false,
  );
  assert.equal(view(db, a, {}, config).challenges[0].replies.length, 1);
});

test("inbox aggregates direct challenges with the same friend and keeps group posts separate", () => {
  const { db, a, b, c } = setup();
  connect(db, a, b);
  connect(db, a, c);
  const circle = action(db, a, "circleCreate", {
    name: "Weekend chess",
    targets: [b, c],
  });
  action(db, b, "circleAnswer", { circle, accept: true });
  action(db, c, "circleAnswer", { circle, accept: true });
  const first = publish(db, a),
    second = publish(db, a);
  action(db, a, "send", { challenge: first, targets: [b], circles: [circle] });
  action(db, a, "send", { challenge: second, targets: [b] });
  const ownerChats = buildConversations(view(db, a, {}, config));
  const personal = ownerChats.find((x) => x.id === personChat(b))!;
  assert.equal(personal.positions.length, 2);
  assert.equal(
    ownerChats.find((x) => x.id === groupChat(circle))?.positions.length,
    1,
  );
  assert.equal(
    personal.positions.every((d) => d.owner),
    true,
  );
  const recipientChats = buildConversations(view(db, b, {}, config));
  assert.equal(recipientChats.find((x) => x.id === personChat(a))?.pending, 2);
  assert.equal(
    recipientChats.find((x) => x.id === groupChat(circle))?.pending,
    1,
  );
  const groupShare = share(db, first, "circle", circle);
  action(db, b, "lock", { share: groupShare, uci: answer(db, first) });
  const thread = db.threads.find((t) => t.share === groupShare)!.id;
  action(db, b, "comment", { thread, text: "Secret group move" });
  const before = buildConversations(view(db, c, {}, config)).find(
    (x) => x.id === groupChat(circle),
  );
  assert.ok(!JSON.stringify(before).includes("Secret group move"));
  action(db, c, "lock", { share: groupShare, uci: answer(db, first) });
  const after = buildConversations(view(db, c, {}, config)).find(
    (x) => x.id === groupChat(circle),
  );
  assert.ok(JSON.stringify(after).includes("Secret group move"));
  action(db, a, "circleRemove", { circle, target: c });
  assert.ok(
    !buildConversations(view(db, c, {}, config)).some(
      (x) => x.id === groupChat(circle),
    ),
  );
  const delivery = db.deliveries.find(
    (d) => d.player === b && d.share === share(db, second, "direct", b),
  )!;
  action(db, b, "dismiss", { delivery: delivery.id });
  assert.equal(
    view(db, a, {}, config).sentDeliveries.find(
      (d) => d.share === delivery.share,
    )?.dismissed,
    undefined,
  );
});

test("public-link chat histories remain per respondent and batched reads are private", () => {
  const { db, a, b, c } = setup();
  const ch = publish(db, a),
    link = action(db, a, "makeLink", { challenge: ch });
  for (const player of [b, c]) {
    action(db, player, "accept", { share: link });
    action(db, player, "lock", { share: link, uci: answer(db, ch) });
  }
  const bThread = db.threads.find((t) => t.recipient === b)!.id;
  action(db, b, "comment", { thread: bThread, text: "Bobby's private line" });
  const chats = buildConversations(view(db, a, {}, config));
  const cb = chats.find((x) => x.id === personChat(b))!;
  const cc = chats.find((x) => x.id === personChat(c))!;
  assert.ok(JSON.stringify(cb).includes("Bobby's private line"));
  assert.ok(!JSON.stringify(cc).includes("Bobby's private line"));
  assert.equal(cb.canSend, false);
  assert.ok(
    !JSON.stringify(buildConversations(view(db, c, {}, config))).includes(
      "Bobby's private line",
    ),
  );
  action(db, a, "readActivity", { ids: cb.unreadIds });
  const next = buildConversations(view(db, a, {}, config));
  assert.equal(next.find((x) => x.id === personChat(b))?.unread, 0);
  assert.ok(next.find((x) => x.id === personChat(c))!.unread > 0);
});

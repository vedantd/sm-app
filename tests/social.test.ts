import { HOME_RESPONSE_WINDOW_MS, homeActions, incomingPositions, hasRecap, recapMetrics, firstShareStep, responseReward } from "../src/lib/home";
import { positionResults, resultStatus, responseComparison } from "../src/lib/position-results";
import {
  buildConversations,
  personChat,
  groupChat,
  threadChatHref,
  inboxUpdates,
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
import {
  maya,
  mockGames,
  type Draft,
  type PositionEval,
} from "../src/lib/mock-data";
import { readGame } from "../src/lib/chess-utils";
import { Chess } from "chess.js";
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
  const v = view(db, b, { token: group }, config);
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
  const cThread = db.threads.find((t) => t.recipient === c)!.id;
  action(db, b, "comment", { thread: bThread, text: "Bobby's private line" });
  action(db, c, "comment", { thread: cThread, text: "Carol's line" });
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

test("chat messages are limited to friends and active group members", () => {
  const { db, a, b, c, d } = setup();
  connect(db, a, b);
  action(db, a, "chatSend", { conversation: personChat(b), text: "gg" });
  assert.throws(() =>
    action(db, a, "chatSend", { conversation: personChat(c), text: "hi" }),
  );
  const bView = view(db, b, {}, config);
  assert.deepEqual(
    bView.messages.map((m) => [m.conversation, m.text]),
    [[personChat(a), "gg"]],
  );
  const note = bView.activity.find((n) => n.kind === "comment")!;
  assert.equal(note.href, "/chat/" + personChat(a));
  assert.equal(view(db, c, {}, config).messages.length, 0);
  action(db, b, "block", { target: a });
  assert.equal(view(db, b, {}, config).messages.length, 0);
  assert.throws(() =>
    action(db, a, "chatSend", { conversation: personChat(b), text: "?" }),
  );

  connect(db, a, c);
  connect(db, a, d);
  const circle = action(db, a, "circleCreate", {
    name: "Club",
    targets: [c, d],
  });
  assert.throws(() =>
    action(db, c, "chatSend", { conversation: groupChat(circle), text: "x" }),
  );
  action(db, c, "circleAnswer", { circle, accept: true });
  action(db, c, "chatSend", { conversation: groupChat(circle), text: "hey" });
  assert.equal(view(db, a, {}, config).messages[0].text, "hey");
  db.chatMessages[db.chatMessages.length - 1].at -= 1000;
  action(db, d, "circleAnswer", { circle, accept: true });
  // Members only see messages sent after they joined.
  assert.equal(view(db, d, {}, config).messages.length, 0);
  action(db, c, "circleLeave", { circle });
  assert.equal(view(db, c, {}, config).messages.length, 0);
  assert.throws(() =>
    action(db, c, "chatSend", { conversation: groupChat(circle), text: "x" }),
  );
});

test("position replies stay locked until played and link to the chat", () => {
  const { db, a, b } = setup();
  connect(db, a, b);
  const ch = publish(db, a);
  action(db, a, "send", { challenge: ch, targets: [b] });
  const s = share(db, ch, "direct", b);
  const thread = db.threads.find((t) => t.share === s)!.id;
  assert.throws(() => action(db, b, "comment", { thread, text: "Spoiler" }));
  action(db, b, "lock", { share: s, uci: answer(db, ch) });
  action(db, b, "comment", { thread, text: "Nice one" });
  const note = view(db, a, {}, config).activity.find(
    (n) => n.kind === "comment",
  )!;
  assert.equal(note.href, "/chat/" + personChat(b) + "?position=" + ch);
  assert.equal(note.chat, personChat(b));
});

test("conversation timeline merges positions, messages and replies in order", () => {
  const { db, a, b } = setup();
  connect(db, a, b);
  let clock = 1_000_000;
  const realNow = Date.now;
  Date.now = () => (clock += 1000);
  try {
    action(db, a, "chatSend", { conversation: personChat(b), text: "first" });
    const ch = publish(db, a);
    action(db, a, "send", { challenge: ch, targets: [b] });
    const s = share(db, ch, "direct", b);
    action(db, b, "lock", { share: s, uci: answer(db, ch) });
    const thread = db.threads.find((t) => t.share === s)!.id;
    action(db, b, "comment", { thread, text: "reply" });
    action(db, b, "chatSend", { conversation: personChat(a), text: "last" });
  } finally {
    Date.now = realNow;
  }
  const chat = buildConversations(view(db, a, {}, config)).find(
    (x) => x.id === personChat(b),
  )!;
  assert.deepEqual(
    chat.items.map((i) => i.kind),
    ["message", "position", "reply", "message"],
  );
  const reply = chat.items[2];
  assert.ok(reply.kind === "reply" && reply.replyTo.challenge);
  assert.equal(
    threadChatHref(
      buildConversations(view(db, b, {}, config)),
      reply.replyTo.thread,
    ),
    "/chat/" + personChat(a) + "?position=" + reply.replyTo.challenge,
  );
  assert.equal(threadChatHref(buildConversations(view(db, b, {}, config)), reply.replyTo.thread, true),
    "/chat/" + personChat(a) + "?position=" + reply.replyTo.share + "&reply=1");
  assert.equal(chat.preview, "last");
  assert.ok(inboxUpdates(view(db, a, {}, config).activity, [chat]).every(n => n.kind !== "move" && n.kind !== "comment"));
  // Locked moves are tracked in Responses, so they do not count as chat unread.
  assert.equal(
    chat.unread,
    view(db, a, {}, config).activity.filter(
      (n) => !n.read && n.kind === "comment",
    ).length,
  );
});

test("friend request center is directional, handles cancellation, decline and stale actions", () => {
  const { db, a, b, c } = setup();
  const requests = (p: string) => view(db, p, {}, config).requests;
  action(db, a, "friend", { target: b });
  const id = requests(a)[0].id;
  assert.equal(requests(a)[0].direction, "outgoing");
  assert.equal(requests(b)[0].direction, "incoming");
  assert.equal(requests(c).length, 0);
  assert.equal(requests("").length, 0);
  assert.throws(() =>
    action(db, b, "friendRemove", { target: a, requestId: id }),
  );
  assert.throws(() =>
    action(db, a, "friendAccept", { target: b, requestId: id }),
  );
  action(db, a, "friendRemove", { target: b, requestId: id });
  assert.equal(requests(a)[0].status, "cancelled");
  assert.equal(requests(b)[0].status, "cancelled");
  assert.ok(view(db, b, {}, config).activity.every((n) => n.read));
  action(db, a, "friend", { target: b });
  assert.notEqual(requests(a)[0].id, id);
  assert.throws(() =>
    action(db, b, "friendAccept", { target: a, requestId: id }),
  );
  action(db, b, "friendDecline", { target: a, requestId: requests(b)[0].id });
  assert.equal(requests(a)[0].status, "declined");
  assert.equal(requests(b)[0].status, "declined");
  assert.ok(
    view(db, a, {}, config).activity.some(
      (n) => !n.read && n.href === "/requests/sent",
    ),
  );
  assert.throws(() => action(db, a, "friend", { target: b }));
  action(db, b, "friend", { target: a });
  action(db, a, "friendAccept", { target: b, requestId: requests(a)[0].id });
  assert.equal(requests(a)[0].status, "accepted");
  assert.equal(requests(b)[0].status, "accepted");
  action(db, a, "block", { target: b });
  assert.equal(requests(a).length, 0);
  assert.equal(requests(b).length, 0);
});

test("group invitations and join requests expose only their parties and track both sides", () => {
  const { db, a, b, c, d } = setup();
  connect(db, a, b);
  const circle = action(db, a, "circleCreate", { name: "Club", targets: [b] });
  const invite = db.circles[0].invite;
  const req = (p: string) =>
    view(db, p, {}, config).requests.filter((r) => r.group?.id === circle);
  assert.equal(req(b)[0].direction, "incoming");
  assert.equal(req(a)[0].direction, "outgoing");
  assert.deepEqual(req(b)[0].group, {
    id: circle,
    name: "Club",
    accessible: true,
  });
  assert.ok(!JSON.stringify(req(b)).includes(invite));
  assert.equal(req(c).length, 0);
  assert.equal(view(db, b, {}, config).circles[0].members.length, 0);
  action(db, a, "circleRemove", { circle, target: b, requestId: req(a)[0].id });
  assert.equal(req(b)[0].status, "cancelled");
  assert.equal(req(b)[0].group?.accessible, false);
  assert.equal(view(db, b, {}, config).circles.length, 0);
  assert.ok(
    view(db, b, {}, config)
      .activity.filter((n) => n.kind === "circle")
      .every((n) => n.read),
  );
  action(db, a, "circleInvite", { circle, targets: [b] });
  action(db, b, "circleAnswer", {
    circle,
    accept: false,
    requestId: req(b)[0].id,
  });
  assert.equal(req(a)[0].status, "declined");
  action(db, c, "circleRequest", { invite });
  assert.equal(req(c)[0].direction, "outgoing");
  assert.equal(req(a).find((r) => r.person.id === c)?.direction, "incoming");
  const first = req(c)[0].id;
  action(db, c, "circleLeave", { circle, requestId: first });
  assert.equal(req(c)[0].status, "cancelled");
  assert.ok(
    view(db, a, {}, config)
      .activity.filter((n) => n.actor === c && n.kind === "circle")
      .every((n) => n.read),
  );
  action(db, c, "circleRequest", { invite });
  assert.throws(() =>
    action(db, a, "circleApprove", {
      circle,
      target: c,
      requestId: first,
      accept: true,
    }),
  );
  action(db, a, "circleApprove", {
    circle,
    target: c,
    requestId: req(c)[0].id,
    accept: true,
  });
  assert.equal(req(c)[0].status, "accepted");
  assert.equal(view(db, c, {}, config).circles[0].myStatus, "active");
  assert.throws(() =>
    action(db, c, "circleLeave", {
      circle,
      requestId: req(c)[0].id,
      requestOnly: true,
    }),
  );
  action(db, d, "circleRequest", { invite });
  action(db, a, "circleApprove", {
    circle,
    target: d,
    accept: false,
    requestId: req(d)[0].id,
  });
  assert.equal(req(d)[0].status, "declined");
  assert.throws(() => action(db, d, "circleRequest", { invite }));
  assert.equal(req(d)[0].group?.accessible, false);
});

test("blocking, archiving and transfer resolve or reroute pending group requests", () => {
  const { db, a, b, c, d } = setup();
  connect(db, a, b);
  connect(db, a, c);
  const circle = action(db, a, "circleCreate", {
    name: "Club",
    targets: [b, c],
  });
  action(db, b, "circleAnswer", { circle, accept: true });
  action(db, d, "circleRequest", { invite: db.circles[0].invite });
  action(db, a, "circleTransfer", { circle, target: b });
  const req = (p: string) =>
    view(db, p, {}, config).requests.filter(
      (r) => r.group?.id === circle && r.status === "pending",
    );
  assert.equal(req(a).length, 0);
  assert.equal(req(b).length, 2);
  assert.ok(
    view(db, b, {}, config).activity.some((n) => !n.read && n.actor === d),
  );
  action(db, b, "block", { target: d });
  assert.equal(req(d).length, 0);
  assert.equal(req(b).length, 1);
  assert.equal(view(db, d, {}, config).circles.length, 0);
  action(db, b, "circleArchive", { circle });
  assert.equal(req(c).length, 0);
  assert.equal(view(db, c, {}, config).circles.length, 0);
  assert.equal(
    view(db, c, {}, config).requests.find((r) => r.group?.id === circle)
      ?.status,
    "cancelled",
  );
});

test("profile edits validate all fields atomically, remain private and keep the stable player ID", () => {
  const { db, a, b } = setup();
  const before = structuredClone(db.accounts.find((x) => x.id === a));
  assert.throws(
    () =>
      action(db, a, "profile", { handle: "bobby", chesscom: "validplayer" }),
    /taken/,
  );
  assert.throws(
    () =>
      action(db, a, "profile", { handle: "newalice", lichess: "bad name /" }),
    /Lichess/,
  );
  assert.deepEqual(
    db.accounts.find((x) => x.id === a),
    before,
  );
  action(db, a, "profile", {
    handle: "@NewAlice",
    chesscom: " @Test-Player ",
    lichess: "Some_Player",
  });
  assert.deepEqual(view(db, a, {}, config).user, {
    id: a,
    handle: "newalice",
    chesscom: "test-player",
    lichess: "some_player",
  });
  assert.deepEqual(view(db, b, { profile: a }, config).profile, {
    id: a,
    handle: "newalice",
  });
  assert.equal(view(db, b, { profile: "alice" }, config).profile, undefined);
  assert.equal(view(db, b, { profile: "newalice" }, config).profile?.id, a);
  action(db, a, "profile", { chesscom: null, lichess: "" });
  assert.equal(view(db, a, {}, config).user?.chesscom, undefined);
  assert.equal(view(db, a, {}, config).user?.lichess, undefined);
});

test("sign out everywhere revokes only the current account's sessions and logout is idempotent", () => {
  const { db, a, b } = setup();
  const a1 = session(db, a),
    a2 = session(db, a),
    b1 = session(db, b);
  assert.equal(mutate(db, "", "logout", {}).logout, true);
  assert.throws(() => mutate(db, "", "logoutAll", {}), /Sign in/);
  assert.equal(mutate(db, a, "logoutAll", {}).logout, true);
  assert.equal(playerFor(db, a1), "");
  assert.equal(playerFor(db, a2), "");
  assert.equal(playerFor(db, b1), b);
  assert.equal(view(db, a, {}, config).user?.handle, "alice");
});

test("account deletion confirms the current handle and removes private data without harming other users", () => {
  const { db, a, b, c, d } = setup();
  connect(db, a, b);
  connect(db, a, c);
  connect(db, b, c);
  const own = publish(db, a),
    other = publish(db, b);
  action(db, a, "send", { challenge: own, targets: [b] });
  action(db, b, "send", { challenge: other, targets: [a, c] });
  const removedDirect = share(db, other, "direct", a),
    survivingDirect = share(db, other, "direct", c);
  action(db, a, "lock", { share: removedDirect, uci: answer(db, other) });
  action(db, c, "lock", { share: survivingDirect, uci: answer(db, other) });
  const group = action(db, a, "circleCreate", {
    name: "Surviving Group",
    targets: [b, c],
  });
  action(db, b, "circleAnswer", { circle: group, accept: true });
  const oldInvite = db.circles.find((x) => x.id === group)!.invite;
  action(db, d, "circleRequest", { invite: oldInvite });
  const empty = action(db, a, "circleCreate", {
    name: "Empty group",
    targets: [],
  });
  action(db, b, "send", { challenge: other, circles: [group] });
  const groupShare = share(db, other, "circle", group);
  action(db, a, "accept", { share: groupShare });
  action(db, a, "attach", { share: groupShare });
  const thread = db.threads.find((t) => t.share === groupShare)!;
  action(db, a, "comment", { thread: thread.id, text: "Delete my comment" });
  action(db, a, "threadMute", { thread: thread.id, mute: true });
  action(db, a, "report", { subject: "player:" + b, reason: "My report" });
  action(db, b, "report", { subject: "player:" + a, reason: "Other report" });
  const sessionA = session(db, a),
    sessionB = session(db, b);
  const unchanged = structuredClone(db);
  assert.throws(
    () => action(db, a, "delete", { confirm: "wrong" }),
    /Confirmation/,
  );
  assert.deepEqual(db, unchanged);
  assert.equal(mutate(db, a, "delete", { confirm: "alice" }).logout, true);
  assert.equal(playerFor(db, sessionA), "");
  assert.equal(playerFor(db, sessionB), b);
  assert.equal(view(db, b, { profile: a }, config).profile, undefined);
  assert.equal(view(db, b, { token: own }, config).current, undefined);
  assert.equal(
    view(db, b, { token: removedDirect }, config).current,
    undefined,
  );
  assert.ok(view(db, c, { token: survivingDirect }, config).current);
  assert.ok(
    !db.challenges.some(
      (x) => x.owner === a || x.replies.some((r) => r.playerId === a),
    ),
  );
  assert.ok(
    !db.shares.some(
      (x) => x.target === a || x.eligible.some((e) => e.player === a),
    ),
  );
  assert.ok(!db.deliveries.some((x) => x.player === a));
  assert.ok(
    !db.threads.some(
      (x) =>
        x.recipient === a ||
        x.mutedBy.includes(a) ||
        x.messages.some((m) => m.author === a),
    ),
  );
  assert.ok(!db.friendships.some((f) => f.from === a || f.to === a));
  assert.ok(
    !db.activity.some(
      (n) => n.actor === a || n.player === a || n.share === removedDirect,
    ),
  );
  assert.ok(
    !db.circles.some(
      (x) =>
        x.id === empty ||
        x.owner === a ||
        x.members.some((m) => m.player === a || m.invitedBy === a),
    ),
  );
  assert.equal(db.circles.find((x) => x.id === group)?.owner, b);
  assert.equal(
    view(db, c, {}, config).requests.find((r) => r.group?.id === group)?.status,
    "cancelled",
  );
  assert.ok(
    view(db, b, {}, config).requests.some(
      (r) =>
        r.kind === "groupJoin" &&
        r.person.id === d &&
        r.direction === "incoming",
    ),
  );
  assert.equal(
    view(db, d, { invite: oldInvite }, config).circleInvite,
    undefined,
  );
  assert.equal(db.reports.length, 1);
  assert.equal(db.reports[0].reporter, b);
  assert.throws(
    () => action(db, a, "profile", { handle: "resurrect" }),
    /Sign in/,
  );
});

test("unfinished Google sign-up can be deleted and can start again with a fresh ID", () => {
  const db = initialDB();
  const a = googleAccount(db, "unfinished");
  const token = session(db, a);
  assert.throws(() => mutate(db, a, "delete", { confirm: "" }), /Confirmation/);
  assert.equal(mutate(db, a, "delete", { confirm: "DELETE" }).logout, true);
  assert.equal(playerFor(db, token), "");
  assert.notEqual(googleAccount(db, "unfinished"), a);
});

test("sent position tracking counts one move per friend across direct, group and link audiences", () => {
  const { db, a, b, c, d } = setup();
  for (const p of [b, c, d]) connect(db, a, p);
  const group = action(db, a, "circleCreate", {
    name: "Blitz crew",
    targets: [b, c],
  });
  for (const p of [b, c])
    action(db, p, "circleAnswer", { circle: group, accept: true });
  const ch = publish(db, a);
  const sent = () =>
    view(db, a, {}, config).challenges.find((c) => c.token === ch)!;
  assert.equal(positionResults(sent()).notShared, true);
  assert.equal(responseReward(sent()),"Waiting for responses");
  assert.equal(resultStatus(positionResults(sent())), "unshared");
  assert.equal(resultStatus({...positionResults(sent()), notShared:false, openLink:true}), "link");
  assert.equal(firstShareStep([],0,false).kind,"import");
  assert.equal(firstShareStep([],0,true).title,"Your turn to share.");
  assert.equal(firstShareStep([],1,false).kind,"pick");
  assert.equal(firstShareStep([sent()],1,false).href,"/create/share?token="+ch);
  action(db, a, "send", { challenge: ch, targets: [b, d], circles: [group] });
  const direct = share(db, ch, "direct", b),
    circle = share(db, ch, "circle", group);
  const link = action(db, a, "makeLink", { challenge: ch });
  assert.equal(positionResults(sent()).waiting.length, 3);
  assert.equal(resultStatus(positionResults(sent())), "waiting");
  assert.equal(firstShareStep([sent()],1,false).kind,"caught-up");
  assert.equal(homeActions(view(db, b, {}, config), []).waiting.length, 1);
  const received=view(db,b,{},config).deliveries;
  const incoming=incomingPositions(received).waiting[0];
  assert.ok(incoming);
  assert.equal(incomingPositions([incoming,{...incoming,id:"duplicate",at:incoming.at+1}]).waiting.length,1);
  assert.equal(incomingPositions([{...incoming,available:false}]).waiting.length,0);
  assert.equal(incomingPositions([{...incoming,audience:"Public link"}]).waiting.length,0);
  assert.equal(incomingPositions([incoming,{...incoming,id:"played",played:true}]).waiting.length,0);
  assert.equal(incomingPositions([{...incoming,owner:true}]).waiting.length,0);

  assert.equal(
    sent().tracking?.destinations.find((d) => d.id === link)?.recipients.length,
    0,
  );
  assert.equal(
    view(db, b, { token: direct }, config).current?.tracking,
    undefined,
  );
  const carolDelivery = db.deliveries.find(
    (x) => x.share === circle && x.player === c,
  )!;
  action(db, c, "readDelivery", { delivery: carolDelivery.id });
  assert.equal(
    positionResults(sent()).waiting.find((p) => p.person.id === c)?.status,
    "opened",
  );
  action(db, c, "dismiss", { delivery: carolDelivery.id });
  assert.equal(
    positionResults(sent()).waiting.find((p) => p.person.id === c)?.status,
    "opened",
  );
  action(db, b, "lock", { share: direct, uci: answer(db, ch) });
  action(db, b, "attach", { share: circle });
  action(db, b, "accept", { share: link });
  action(db, b, "attach", { share: link });
  let r = positionResults(sent());
  assert.equal(r.responses.length, 1);
  assert.equal(r.waiting.length, 2);
  assert.equal(r.matched, 1);
  assert.equal(r.unread, 1);
  assert.equal(resultStatus(r), "new");
  assert.equal(r.responses[0].destinations.length, 3);
  assert.deepEqual(responseComparison(sent()),{total:1,matched:r.matched,choices:1,headline:r.matched?"They played your move!":"They found a different idea"});
  assert.equal(responseReward(sent()),r.matched?"Same move as you!":"They found a different idea");
  assert.equal(homeActions(view(db, b, {}, config), []).waiting.length, 0);
  const digest=homeActions(view(db, a, {}, config), [sent()]);
  assert.equal(digest.replies.length,1);
  assert.equal(digest.replies[0].count,1);
  assert.equal(digest.replies[0].recent.id,b);
  assert.ok(r.responses[0].reply?.at);
  assert.ok(
    view(db, a, {}, config).activity.some(
      (n) => n.href === "/responses/" + ch + "?player=" + b,
    ),
  );
  assert.equal(
    view(db, b, { token: circle }, config).current?.tracking,
    undefined,
  );
  action(db, a, "readChallenge", { challenge: ch });
  assert.equal(positionResults(sent()).unread, 0);
  assert.equal(resultStatus(positionResults(sent())), "waiting");
  assert.equal(resultStatus({...positionResults(sent()), waiting:[]}), "played");
  assert.equal(homeActions(view(db, a, {}, config), [sent()]).replies.length,0);
  assert.equal(
    view(db, a, {}, config).activity.filter((n) => n.kind === "move" && !n.read)
      .length,
    0,
  );
  action(db, a, "revoke", { challenge: ch });
  r = positionResults(sent());
  assert.equal(r.openLink, false);
  assert.equal(r.closed, false);
  assert.equal(r.responses.length, 1);
  assert.equal(r.waiting.length, 2);
  action(db, a, "close", { challenge: ch });
  r = positionResults(sent());
  assert.equal(r.closed, true);
  assert.equal(resultStatus({...r, unread:1}), "closed");
  assert.equal(r.waiting.length, 0);
  assert.equal(r.unavailablePlayers.length, 2);
  assert.equal(r.responses.length, 1);
});

test("sent tracking respects group snapshot, removals, and blocks", () => {
  const { db, a, b, c, d } = setup();
  for (const p of [b, c, d]) connect(db, a, p);
  const group = action(db, a, "circleCreate", {
    name: "Weekend",
    targets: [b, c],
  });
  for (const p of [b, c])
    action(db, p, "circleAnswer", { circle: group, accept: true });
  const ch = publish(db, a);
  action(db, a, "send", { challenge: ch, circles: [group] });
  const sent = () =>
    view(db, a, {}, config).challenges.find((c) => c.token === ch)!;
  action(db, a, "circleInvite", { circle: group, targets: [d] });
  action(db, d, "circleAnswer", { circle: group, accept: true });
  assert.equal(
    positionResults(sent()).players.some((p) => p.person.id === d),
    false,
  );
  action(db, a, "circleRemove", { circle: group, target: c });
  assert.equal(
    positionResults(sent()).unavailablePlayers.some((p) => p.person.id === c),
    true,
  );
  action(db, b, "lock", {
    share: share(db, ch, "circle", group),
    uci: answer(db, ch),
  });
  assert.equal(positionResults(sent()).responses.length, 1);
  action(db, b, "block", { target: a });
  assert.equal(
    positionResults(sent()).players.some((p) => p.person.id === b),
    false,
  );
  assert.equal(positionResults(sent()).responses.length, 0);
});

function engineEval(fen: string): PositionEval {
  const moves = new Chess(fen)
    .moves({ verbose: true })
    .map((m, i) => ({ uci: m.lan, san: "??", cp: 100 - i * 40 }));
  return { engine: "test", depth: 10, best: moves[0].uci, moves };
}
test("engine analysis is validated against the position and dropped when it doesn't match", () => {
  const { db, a } = setup();
  const first = publish(db, a);
  const fen = db.challenges.find((x) => x.token === first)!.fen;
  const bad = engineEval(fen);
  bad.moves.pop();
  const dropped = action(db, a, "publish", {
    draft: { ...draft, positionEval: bad },
  });
  assert.equal(
    db.challenges.find((x) => x.token === dropped)!.positionEval,
    undefined,
  );
  const kept = action(db, a, "publish", {
    draft: { ...draft, positionEval: engineEval(fen) },
  });
  const e = db.challenges.find((x) => x.token === kept)!.positionEval!;
  assert.equal(e.moves.length, new Chess(fen).moves().length);
  assert.ok(e.moves.every((m) => m.san !== "??"));
  const plies = readGame(draft.game.pgn).moves.map(() => ({ cp: 5 }));
  const withGame = action(db, a, "publish", {
    draft: { ...draft, gameEval: { depth: 10, plies } },
  });
  assert.equal(
    db.challenges.find((x) => x.token === withGame)!.gameEval?.plies.length,
    plies.length,
  );
  const shortGame = action(db, a, "publish", {
    draft: { ...draft, gameEval: { depth: 10, plies: plies.slice(2) } },
  });
  assert.equal(
    db.challenges.find((x) => x.token === shortGame)!.gameEval,
    undefined,
  );
  assert.throws(() =>
    action(db, a, "attachEval", { challenge: dropped, positionEval: bad }),
  );
  assert.throws(() =>
    action(db, a, "attachEval", {
      challenge: dropped,
      positionEval: { ...engineEval(fen), best: "a1a1" },
    }),
  );
});
test("engine grades stay hidden until the recipient plays, then cover only played moves", () => {
  const { db, a, b, c } = setup();
  connect(db, a, b);
  const ch = publish(db, a);
  const target = db.challenges.find((x) => x.token === ch)!;
  assert.throws(() =>
    action(db, b, "attachEval", {
      challenge: ch,
      positionEval: engineEval(target.fen),
    }),
  );
  action(db, a, "attachEval", {
    challenge: ch,
    positionEval: engineEval(target.fen),
  });
  const plies = readGame(target.gamePgn).moves.map(() => ({ cp: 10 }));
  assert.throws(() =>
    action(db, c, "attachGameEval", { challenge: ch, gameEval: { depth: 8, plies } }),
  );
  assert.throws(() =>
    action(db, a, "attachGameEval", {
      challenge: ch,
      gameEval: { depth: 8, plies: plies.slice(1) },
    }),
  );
  action(db, a, "attachGameEval", { challenge: ch, gameEval: { depth: 8, plies } });
  action(db, a, "send", { challenge: ch, targets: [b] });
  const s = share(db, ch, "direct", b);
  const before = view(db, b, { token: s }, config).current!;
  assert.equal(before.evaluation, undefined);
  assert.equal(before.graded, true);
  assert.ok(!JSON.stringify(before).includes('"cp"'));
  const legal = new Chess(target.fen).moves({ verbose: true });
  const mine = legal.find((m) => m.lan !== target.answerUci)!.lan;
  action(db, b, "lock", { share: s, uci: mine });
  const after = view(db, b, { token: s }, config).current!.evaluation!;
  assert.deepEqual(
    Object.keys(after.grades).sort(),
    [mine, target.answerUci].sort(),
  );
  assert.equal(after.game?.plies.length, plies.length);
  const owner = view(db, a, {}, config).challenges.find(
    (x) => x.token === ch,
  )!;
  assert.ok(owner.evaluation!.grades[mine]);
});


test("recap exposes only four aggregate metrics and hides an empty week", () => {
  const zero={startAt:0,endAt:604800000,positionsShared:0,positionsPlayed:0,movesReceived:0,playersReached:0};
  assert.equal(hasRecap(zero),false);
  const active={...zero,positionsShared:1,positionsPlayed:3,movesReceived:4,playersReached:2};
  assert.equal(hasRecap(active),true);
  assert.deepEqual(recapMetrics(active).map(m=>m.value),[4,2,1,3]);
});


test("home response cue counts only recent unread moves received on the viewer's own positions", () => {
  const {db,a,b,c,d}=setup();
  const ch=publish(db,a);
  const mine=view(db,a,{},config).challenges.find(c=>c.token===ch)!;
  const now=1_800_000_000_000;
  const response=(playerId:string,at?:number,read=false)=>({playerId,handle:playerId,san:"e4",uci:"e2e4",read,at});
  const received={...mine,replies:[
    response(b,now-HOME_RESPONSE_WINDOW_MS),
    response(c,now-HOME_RESPONSE_WINDOW_MS-1),
    response(d,now-1000,true),
    response(a,now-1000),
    response("unknown-time"),
    response("future",now+1000),
  ]};
  const other={...received,token:"received",owner:b,shareId:"invited",replies:[response(a,now-1000)]};
  const otherCanonical={...other,shareId:undefined};
  const duplicateShare={...received,token:"duplicate-share",shareId:"duplicate-share"};
  const digest=homeActions(view(db,a,{},config),[received,other,otherCanonical,duplicateShare],now);
  assert.equal(digest.replies.length,1);
  assert.equal(digest.replies[0].count,4); // future/undated/old still unread outside Home
  assert.equal(digest.recentResponseCount,1);
  assert.equal(homeActions(view(db,a,{},config),[received],now+1).recentResponseCount,0);
  assert.equal(homeActions(view(db,a,{},config),[{...received,replies:received.replies.map(r=>({...r,read:true}))}],now).recentResponseCount,0);
  assert.equal(positionResults({...received,replies:received.replies.filter(r=>r.playerId!==a)}).unread,4);
});

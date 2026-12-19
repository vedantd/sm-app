import { randomUUID, randomBytes, createHash } from "node:crypto";
import { Chess } from "chess.js";
import {
  challengeFromDraft,
  commitMove,
  nameError,
  normalizeName,
  unavailable,
  type Player,
} from "../challenges";
import { gameLink } from "../imports";
import { maya, type Challenge, type Draft } from "../mock-data";
import {
  defaultPreferences,
  emptyView,
  relationship,
  type Activity,
  type Block,
  type ChallengeView,
  type Circle,
  type Delivery,
  type Friendship,
  type Person,
  type Preferences,
  type Share,
  type SentDelivery,
  type SocialView,
  type Thread,
  type ThreadView,
} from "../social-types";
export type Account = Player & {
  subject?: string;
  demo?: boolean;
  preferences?: Preferences;
};
export type Session = { id: string; player: string; expires: number };
export type Report = {
  id: string;
  reporter: string;
  subject: string;
  reason: string;
  at: number;
};
export type DB = {
  accounts: Account[];
  sessions: Session[];
  challenges: Challenge[];
  shares: Share[];
  deliveries: Delivery[];
  friendships: Friendship[];
  blocks: Block[];
  circles: Circle[];
  threads: Thread[];
  activity: Activity[];
  reports: Report[];
};
export const initialDB = (): DB => ({
  accounts: [],
  sessions: [],
  challenges: [structuredClone(maya)],
  shares: [
    {
      id: maya.token,
      challenge: maya.token,
      kind: "link",
      eligible: [],
      at: 0,
    },
  ],
  deliveries: [],
  friendships: [],
  blocks: [],
  circles: [],
  threads: [],
  activity: [],
  reports: [],
});
const id = () => randomUUID();
const now = () => Date.now();
const fail = (text: string): never => {
  throw new Error(text);
};
function requireIt<T>(item: T | undefined | null, text = "Not available."): T {
  if (item == null) throw new Error(text);
  return item;
}
const str = (v: unknown, max = 150) =>
  typeof v === "string" && v.length <= max ? v : fail("Invalid text.");
const short = (v: unknown, max: number) => {
  const s = str(v, max).trim();
  return s || fail("Enter a value.");
};
const list = (v: unknown) =>
  Array.isArray(v) && v.length <= 25
    ? [...new Set(v.map((x) => str(x)))]
    : fail("Select up to 25 people.");
export const blocked = (db: DB, a: string, b: string) =>
  db.blocks.some(
    (x) => (x.from === a && x.to === b) || (x.from === b && x.to === a),
  );
const mutual = (db: DB, a: string, b: string) =>
  !blocked(db, a, b) &&
  relationship(db.friendships, a, b)?.status === "accepted";
const person = (db: DB, p: string): Person => ({
  id: p,
  handle:
    db.accounts.find((a) => a.id === p)?.handle ??
    (p === "sample-maya"
      ? "Maya"
      : p === "sample-leo"
        ? "Leo"
        : "Former player"),
});
const member = (c: Circle | undefined, p: string) =>
  c?.members.find((m) => m.player === p && m.status === "active");
const findCircle = (db: DB, i?: string) => db.circles.find((c) => c.id === i);
const challenge = (db: DB, s: Share) =>
  requireIt(db.challenges.find((c) => c.token === s.challenge));
const delivery = (db: DB, s: Share, p: string) =>
  db.deliveries.find((d) => d.share === s.id && d.player === p);
const circleAccess = (db: DB, s: Share, p: string) => {
  const c = findCircle(db, s.target);
  const m = member(c, p);
  return !!m && s.eligible.some((e) => e.player === p && e.membership === m.id);
};
export function canAccess(db: DB, s: Share, p: string, accepted = false) {
  const c = challenge(db, s);
  if (p === c.owner) return s.kind !== "circle" || circleAccess(db, s, p);
  if (p && blocked(db, p, c.owner)) return false;
  if (s.kind === "link")
    return !!(
      delivery(db, s, p)?.posted ||
      (!s.revoked && !unavailable(c) && (!accepted || delivery(db, s, p)))
    );
  if (!p) return false;
  if (s.kind === "direct") return s.target === p && !!delivery(db, s, p);
  return circleAccess(db, s, p) && !!delivery(db, s, p);
}
const active = (db: DB, s: Share, p: string) =>
  canAccess(db, s, p) &&
  !s.revoked &&
  !unavailable(challenge(db, s)) &&
  (s.kind !== "circle" || !findCircle(db, s.target)?.archived);
const audience = (db: DB, s: Share) =>
  s.kind === "circle"
    ? findCircle(db, s.target)?.name || "Circle"
    : s.kind === "direct"
      ? "Private challenge"
      : "Private link";
function threadFor(db: DB, s: Share, p: string) {
  return db.threads.find(
    (t) => t.share === s.id && (s.kind === "circle" || t.recipient === p),
  );
}
function newThread(db: DB, s: Share, p?: string) {
  const t: Thread = {
    id: id(),
    share: s.id,
    recipient: p,
    messages: [],
    mutedBy: [],
  };
  db.threads.push(t);
  return t;
}
function deliver(db: DB, s: Share, p: string) {
  const existing = delivery(db, s, p);
  if (existing) return existing;
  const t =
    threadFor(db, s, p) ||
    newThread(db, s, s.kind === "circle" ? undefined : p);
  const d: Delivery = {
    id: id(),
    share: s.id,
    player: p,
    thread: t.id,
    read: false,
    at: now(),
  };
  db.deliveries.push(d);
  return d;
}
function notify(
  db: DB,
  player: string,
  actor: string,
  kind: Activity["kind"],
  text: string,
  href: string,
  extra: Partial<Activity> = {},
) {
  if (
    player === actor ||
    blocked(db, player, actor) ||
    !db.accounts.some((a) => a.id === player)
  )
    return;
  db.activity.push({
    id: id(),
    player,
    actor,
    kind,
    text,
    href,
    at: now(),
    read: false,
    ...extra,
  });
}
function readInvite(db: DB, p: string, s: string) {
  for (const n of db.activity)
    if (n.player === p && n.share === s && n.kind === "invite") n.read = true;
}
function threadAllowed(db: DB, t: Thread, p: string) {
  const s = db.shares.find((x) => x.id === t.share);
  if (!s) return false;
  const c = challenge(db, s);
  if (p === c.owner)
    return s.kind === "circle"
      ? circleAccess(db, s, p)
      : !t.recipient || !blocked(db, p, t.recipient);
  return (
    canAccess(db, s, p) &&
    !!delivery(db, s, p)?.posted &&
    (s.kind === "circle" || t.recipient === p)
  );
}
function threadPlayers(db: DB, t: Thread) {
  const s = requireIt(db.shares.find((x) => x.id === t.share));
  return [
    challenge(db, s).owner,
    ...db.deliveries
      .filter(
        (d) => d.thread === t.id && d.posted && canAccess(db, s, d.player),
      )
      .map((d) => d.player),
  ];
}
function replyView(db: DB, c: Challenge, p: string, share?: Share) {
  const d = share && delivery(db, share, p);
  const own = c.owner === p;
  const visible = own || !!d?.posted;
  const t = d && db.threads.find((x) => x.id === d.thread);
  const allowed = own
    ? c.replies.filter(
        (r) =>
          !blocked(db, p, r.playerId) &&
          db.deliveries.some(
            (d) =>
              d.player === r.playerId &&
              d.posted &&
              db.shares.some(
                (s) =>
                  s.id === d.share &&
                  s.challenge === c.token &&
                  canAccess(db, s, p),
              ),
          ),
      )
    : visible && t
      ? c.replies.filter(
          (r) =>
            threadPlayers(db, t).includes(r.playerId) &&
            !blocked(db, p, r.playerId),
        )
      : [];
  const out: ChallengeView = {
    token: share?.id ?? c.token,
    owner: c.owner,
    creator: person(db, c.owner).handle,
    question: c.question,
    fen: c.fen,
    sideToMove: c.sideToMove,
    moveNumber: c.moveNumber,
    plyIndex: visible ? c.plyIndex : 0,
    answerSan: visible ? c.answerSan : "",
    answerUci: visible ? c.answerUci : "",
    gamePgn: visible ? c.gamePgn : "",
    note: visible ? c.note : undefined,
    sourceUrl: visible ? c.sourceUrl : undefined,
    replies: allowed.map((r) => ({
      ...r,
      handle: person(db, r.playerId).handle,
    })),
    sourceUnverified: c.token !== "maya32",
  };
  if (share) {
    out.audience = audience(db, share);
    out.shareId = share.id;
    out.accepted = !!d || own;
    out.alreadyPlayed = c.replies.some((r) => r.playerId === p);
    out.threadId = visible ? t?.id : undefined;
    out.unavailableReason =
      active(db, share, p) || d?.posted || own
        ? undefined
        : "Challenge closed or unavailable";
    if (share.kind === "circle") {
      const ds = db.deliveries.filter(
        (x) =>
          x.share === share.id &&
          canAccess(db, share, x.player) &&
          !blocked(db, p, x.player),
      );
      out.progress =
        ds.filter((x) => x.posted).length + " of " + ds.length + " played";
    }
  }
  if (own) {
    out.canonicalId = c.token;
    out.revoked = c.revoked;
    out.linkId = db.shares.find(
      (s) => s.challenge === c.token && s.kind === "link" && !s.revoked,
    )?.id;
  }
  return out;
}
export function view(
  db: DB,
  p: string,
  query: { token?: string; profile?: string; invite?: string } = {},
  config = { demo: false, google: false },
): SocialView {
  const a = db.accounts.find((x) => x.id === p);
  p = a?.id || "";
  const signed = !!a?.handle;
  const profile =
    query.profile &&
    (db.accounts.find(
      (x) =>
        x.id === query.profile || x.handle === query.profile?.toLowerCase(),
    ) ||
      (query.profile === "sample-maya"
        ? { id: "sample-maya", handle: "Maya" }
        : undefined));
  const safeProfile =
    profile && (!p || !blocked(db, p, profile.id)) && profile.handle
      ? person(db, profile.id)
      : undefined;
  const friends = signed
    ? db.friendships.filter(
        (f) => (f.from === p || f.to === p) && !blocked(db, f.from, f.to),
      )
    : [];
  const blocks = signed ? db.blocks.filter((b) => b.from === p) : [];
  const circles = signed
    ? db.circles
        .filter((c) =>
          c.members.some((m) => m.player === p && m.status !== "left"),
        )
        .map((c) => ({
          id: c.id,
          name: c.name,
          owner: c.owner,
          archived: c.archived,
          invite: c.owner === p ? c.invite : undefined,
          myStatus: c.members.find((m) => m.player === p && m.status !== "left")
            ?.status,
          muted: member(c, p)?.muted,
          members: member(c, p)
            ? c.members
                .filter(
                  (m) =>
                    m.status !== "left" &&
                    (m.status === "active" || c.owner === p),
                )
                .filter((m) => !blocked(db, p, m.player))
            : [],
        }))
    : [];
  const ds = signed
    ? db.deliveries
        .filter((d) => d.player === p && !d.dismissed)
        .flatMap((d) => {
          const s = db.shares.find((x) => x.id === d.share);
          if (!s || !canAccess(db, s, p)) return [];
          const c = challenge(db, s);
          const v = replyView(db, c, p, s);
          return [
            {
              ...d,
              challenge: c.token,
              question: c.question,
              creator: person(db, c.owner),
              audience: audience(db, s),
              circleId: s.kind === "circle" ? s.target : undefined,
              played: !!v.alreadyPlayed,
              shared: !!d.posted,
              available: active(db, s, p),
              progress: v.progress,
            },
          ];
        })
    : [];
  const myPosts = signed
    ? db.shares
        .filter(
          (s) =>
            s.kind === "circle" &&
            challenge(db, s).owner === p &&
            circleAccess(db, s, p),
        )
        .map((s) => {
          const c = challenge(db, s);
          const v = replyView(db, c, p, s);
          return {
            id: "own-" + s.id,
            share: s.id,
            player: p,
            thread: threadFor(db, s, p)?.id || "",
            read: true,
            at: s.at,
            challenge: c.token,
            question: c.question,
            creator: person(db, p),
            audience: audience(db, s),
            circleId: s.target,
            played: true,
            shared: true,
            available: active(db, s, p),
            progress: v.progress,
            owner: true,
          };
        })
    : [];
  const sentDeliveries: SentDelivery[] = signed
    ? db.deliveries.flatMap((d) => {
        const s = db.shares.find((x) => x.id === d.share);
        if (!s || s.kind === "circle" || blocked(db, p, d.player)) return [];
        const c = challenge(db, s);
        if (c.owner !== p || !db.accounts.some((a) => a.id === d.player))
          return [];
        return [
          {
            id: "out-" + d.id,
            share: d.share,
            thread: d.thread,
            at: d.at,
            player: p,
            peer: person(db, d.player),
            challenge: c.token,
            question: c.question,
            creator: person(db, p),
            audience: audience(db, s),
            owner: true,
            read: true,
            played: true,
            shared: !!d.posted,
            available: active(db, s, d.player),
          },
        ];
      })
    : [];
  const sent = signed
    ? db.challenges.filter((c) => c.owner === p).map((c) => replyView(db, c, p))
    : [];
  const challenges = [
    ...sent,
    ...ds.map((d) =>
      replyView(
        db,
        challenge(
          db,
          db.shares.find((s) => s.id === d.share)!,
        ),
        p,
        db.shares.find((s) => s.id === d.share)!,
      ),
    ),
  ];
  const token = query.token;
  const s = db.shares.find((x) => x.id === token);
  const own = db.challenges.find((c) => c.token === token && c.owner === p);
  const current =
    s && canAccess(db, s, p)
      ? replyView(db, challenge(db, s), p, s)
      : own
        ? replyView(db, own, p)
        : undefined;
  const threads: ThreadView[] = signed
    ? db.threads
        .filter((t) => threadAllowed(db, t, p))
        .map((t) => {
          const s = requireIt(db.shares.find((x) => x.id === t.share));
          const c = challenge(db, s);
          const members = threadPlayers(db, t).filter(
            (x) => !blocked(db, p, x),
          );
          return {
            ...t,
            mutedBy: t.mutedBy.includes(p) ? [p] : [],
            title: c.question,
            audience: audience(db, s),
            challenge: c.token,
            mine: c.owner === p,
            members: members.map((x) => person(db, x)),
            messages: t.messages.filter((m) => members.includes(m.author)),
            moves: c.replies
              .filter((r) => members.includes(r.playerId))
              .map((r) => ({ ...r, handle: person(db, r.playerId).handle })),
          };
        })
    : [];
  const prefs = a?.preferences || defaultPreferences;
  const activity = signed
    ? db.activity
        .filter((n) => n.player === p && !blocked(db, p, n.actor))
        .filter(
          (n) =>
            !n.share ||
            !!db.shares.find((s) => s.id === n.share && canAccess(db, s, p)),
        )
        .filter(
          (n) =>
            !n.thread ||
            threads.some((t) => t.id === n.thread && !t.mutedBy.includes(p)),
        )
        .filter((n) => !n.circle || !member(findCircle(db, n.circle), p)?.muted)
        .filter((n) =>
          n.kind === "comment" || n.kind === "reaction"
            ? prefs.discussions
            : n.kind === "invite" || n.kind === "friend" || n.kind === "circle"
              ? prefs.invites
              : prefs.activity,
        )
        .sort((a, b) => b.at - a.at)
    : [];
  const people = new Set<string>([
    p,
    ...friends.flatMap((f) => [f.from, f.to]),
    ...blocks.map((b) => b.to),
    ...circles.flatMap((c) => [c.owner, ...c.members.map((m) => m.player)]),
    ...ds.map((d) => d.creator.id),
    ...sent.flatMap((c) => c.replies.map((r) => r.playerId)),
    ...activity.map((n) => n.actor),
  ]);
  if (safeProfile) people.add(safeProfile.id);
  const ci = db.circles.find(
    (c) => c.invite === query.invite && !c.archived && !blocked(db, p, c.owner),
  );
  return {
    ...emptyView,
    ...config,
    user:
      signed && a
        ? {
            id: a.id,
            handle: a.handle,
            chesscom: a.chesscom,
            lichess: a.lichess,
          }
        : undefined,
    needsName: !!a && !a.handle,
    players: [...people].filter(Boolean).map((x) => person(db, x)),
    challenges,
    current,
    profile: safeProfile,
    friends,
    blocks,
    circles,
    deliveries: [...ds, ...myPosts],
    sentDeliveries,
    threads,
    activity,
    preferences: prefs,
    unread: new Set(
      activity.filter((n) => !n.read).map((n) => n.thread || n.share || n.id),
    ).size,
    circleInvite: ci
      ? {
          id: ci.id,
          name: ci.name,
          owner: person(db, ci.owner),
          status: ci.members.find((m) => m.player === p && m.status !== "left")
            ?.status,
        }
      : undefined,
  };
}
export function session(db: DB, p: string) {
  const token = randomBytes(32).toString("base64url");
  db.sessions.push({
    id: hash(token),
    player: p,
    expires: now() + 30 * 86400000,
  });
  return token;
}
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function playerFor(db: DB, token: string) {
  return token
    ? db.sessions.find((s) => s.id === hash(token) && s.expires > now())
        ?.player || ""
    : "";
}
export function googleAccount(db: DB, sub: string) {
  let a = db.accounts.find((a) => a.subject === sub);
  if (!a) {
    a = { id: id(), handle: "", subject: sub };
    db.accounts.push(a);
  }
  return a.id;
}
function sanitizePGN(d: Draft) {
  const chess = new Chess();
  chess.loadPgn(d.game.pgn);
  chess.deleteComments();
  for (const k of Object.keys(chess.getHeaders()))
    if (!["FEN", "SetUp", "Result"].includes(k)) chess.removeHeader(k);
  return chess.pgn();
}
function assertLimit(db: DB, p: string, kind: Activity["kind"], limit = 40) {
  if (
    db.activity.filter(
      (n) => n.actor === p && n.kind === kind && n.at > now() - 3600000,
    ).length >= limit
  )
    fail("Too many invitations or messages. Try later.");
}
export function mutate(
  db: DB,
  p: string,
  action: string,
  input: Record<string, unknown>,
  demo = false,
): { player?: string; token?: string; value?: unknown; logout?: boolean } {
  if (action === "demoLogin") {
    if (!demo) fail("Demo sign-in is disabled.");
    const handle = normalizeName(str(input.handle, 20));
    let a = db.accounts.find((a) => a.demo && a.handle === handle);
    if (input.existing) {
      if (!a) fail("No demo profile with that name.");
    } else {
      const e = nameError(handle, db.accounts);
      if (e) fail(e);
      a = { id: id(), handle, demo: true };
      db.accounts.push(a);
    }
    const player = requireIt(a).id;
    return { player, token: session(db, player) };
  }
  const a = requireIt(
    db.accounts.find((a) => a.id === p),
    "Sign in to continue.",
  );
  if (action === "logout") return { logout: true };
  if (action === "name") {
    const handle = normalizeName(str(input.handle, 20));
    const e = nameError(handle, db.accounts, p);
    if (e) fail(e);
    a.handle = handle;
    return {};
  }
  if (!a.handle) fail("Choose a username first.");
  const target = () =>
    requireIt(
      db.accounts.find((x) => x.id === input.target && x.handle && x.id !== p),
      "Player not found.",
    ).id;
  const ownCircle = () => {
    const c = requireIt(findCircle(db, str(input.circle)));
    if (c.owner !== p || c.archived) fail("Only the circle owner can do this.");
    return c;
  };
  const ownChallenge = () =>
    requireIt(
      db.challenges.find((c) => c.token === input.challenge && c.owner === p),
      "Challenge unavailable.",
    );
  const sendTo = (c: Circle, u: string) => {
    if (blocked(db, p, u)) fail("Player unavailable.");
    if (
      !mutual(db, p, u) &&
      !db.challenges.some(
        (ch) => ch.owner === p && ch.replies.some((r) => r.playerId === u),
      )
    )
      fail("Invite a friend or someone who played your challenge.");
    if (c.members.some((m) => m.player === u && m.status !== "left")) return;
    if (c.members.filter((m) => m.status !== "left").length >= 25)
      fail("Circles can have up to 25 people.");
    assertLimit(db, p, "circle");
    c.members.push({ id: id(), player: u, status: "invited", invitedBy: p });
    notify(db, u, p, "circle", "invited you to " + c.name, "/circles/" + c.id);
  };
  const shareFromInput = () =>
    requireIt(
      db.shares.find((s) => s.id === input.share),
      "Challenge unavailable.",
    );
  switch (action) {
    case "profile": {
      if (typeof input.handle === "string") {
        const h = normalizeName(input.handle);
        const e = nameError(h, db.accounts, p);
        if (e) fail(e);
        a.handle = h;
      }
      for (const k of ["chesscom", "lichess"] as const)
        if (k in input)
          a[k] =
            input[k] === null
              ? undefined
              : str(input[k], 40).trim() || undefined;
      return {};
    }
    case "preferences": {
      const prefs = { ...(a.preferences ?? defaultPreferences) };
      for (const k of ["activity", "invites", "discussions"] as const)
        if (typeof input[k] === "boolean") prefs[k] = input[k];
      a.preferences = prefs;
      return {};
    }
    case "delete": {
      db.accounts = db.accounts.filter((x) => x.id !== p);
      db.sessions = db.sessions.filter((s) => s.player !== p);
      const ids = new Set(
        db.challenges.filter((c) => c.owner === p).map((c) => c.token),
      );
      db.challenges = db.challenges.filter((c) => !ids.has(c.token));
      for (const c of db.challenges)
        c.replies = c.replies.filter((r) => r.playerId !== p);
      const removed = new Set(
        db.shares.filter((s) => ids.has(s.challenge)).map((s) => s.id),
      );
      db.shares = db.shares.filter((s) => !removed.has(s.id));
      db.deliveries = db.deliveries.filter(
        (d) => d.player !== p && !removed.has(d.share),
      );
      db.threads = db.threads.filter(
        (t) => !removed.has(t.share) && t.recipient !== p,
      );
      for (const t of db.threads)
        t.messages = t.messages.filter((m) => m.author !== p);
      db.friendships = db.friendships.filter((f) => f.from !== p && f.to !== p);
      db.blocks = db.blocks.filter((b) => b.from !== p && b.to !== p);
      for (const c of db.circles) {
        c.members = c.members.filter((m) => m.player !== p);
        if (c.owner === p) {
          const successor = c.members.find((m) => m.status === "active");
          if (successor) c.owner = successor.player;
          else c.archived = true;
          c.invite = id();
        }
      }
      db.activity = db.activity.filter((n) => n.player !== p && n.actor !== p);
      return { logout: true };
    }
    case "friend": {
      const u = target();
      if (blocked(db, p, u)) fail("Player unavailable.");
      const f = relationship(db.friendships, p, u);
      if (f?.status === "accepted" || (f?.status === "pending" && f.from === p))
        return {};
      if (f?.status === "declined" && f.at > now() - 7 * 86400000)
        fail("This request was recently declined.");
      if (f?.status === "pending") {
        for (const n of db.activity)
          if (n.player === p && n.actor === u && n.kind === "friend")
            n.read = true;
        f.status = "accepted";
        notify(db, u, p, "friend", "accepted your friend request", "/people");
        return {};
      }
      assertLimit(db, p, "friend", 20);
      if (f) {
        f.from = p;
        f.to = u;
        f.status = "pending";
        f.at = now();
      } else
        db.friendships.push({
          id: id(),
          from: p,
          to: u,
          status: "pending",
          at: now(),
        });
      notify(db, u, p, "friend", "sent a friend request", "/people");
      return {};
    }
    case "friendAccept":
    case "friendDecline":
    case "friendRemove": {
      const u = target(),
        f = requireIt(relationship(db.friendships, p, u), "No request found.");
      if (action === "friendAccept" || action === "friendDecline") {
        if (f.to !== p || f.status !== "pending" || blocked(db, p, u))
          fail("Request unavailable.");
        for (const n of db.activity)
          if (n.player === p && n.actor === u && n.kind === "friend")
            n.read = true;
        f.status = action === "friendAccept" ? "accepted" : "declined";
        f.at = now();
        if (f.status === "accepted")
          notify(db, u, p, "friend", "accepted your friend request", "/people");
      } else db.friendships = db.friendships.filter((x) => x.id !== f.id);
      return {};
    }
    case "block":
    case "unblock": {
      const u = target();
      if (action === "block") {
        if (!db.blocks.some((b) => b.from === p && b.to === u))
          db.blocks.push({ id: id(), from: p, to: u });
        db.friendships = db.friendships.filter(
          (f) =>
            !((f.from === p && f.to === u) || (f.from === u && f.to === p)),
        );
      } else db.blocks = db.blocks.filter((b) => b.from !== p || b.to !== u);
      return {};
    }
    case "report": {
      const subject = short(input.subject, 150),
        reason = short(input.reason, 500);
      if (
        db.reports.some(
          (r) =>
            r.reporter === p &&
            r.subject === subject &&
            r.at > now() - 86400000,
        )
      )
        return {};
      if (
        db.reports.filter((r) => r.reporter === p && r.at > now() - 86400000)
          .length >= 10
      )
        fail("Too many reports.");
      db.reports.push({ id: id(), reporter: p, subject, reason, at: now() });
      return {};
    }
    case "circleCreate": {
      const name = short(input.name, 48);
      if (db.circles.filter((c) => c.owner === p && !c.archived).length >= 20)
        fail("Circle limit reached.");
      const c: Circle = {
        id: id(),
        name,
        owner: p,
        invite: id(),
        members: [
          {
            id: id(),
            player: p,
            status: "active",
            joinedAt: now(),
            invitedBy: p,
          },
        ],
      };
      db.circles.push(c);
      for (const u of list(input.targets ?? [])) if (u !== p) sendTo(c, u);
      return { value: c.id };
    }
    case "circleInvite": {
      const c = ownCircle();
      for (const u of list(input.targets)) if (u !== p) sendTo(c, u);
      return {};
    }
    case "circleRequest": {
      const c = requireIt(
        db.circles.find((c) => c.invite === input.invite && !c.archived),
      );
      if (blocked(db, p, c.owner)) fail("Circle unavailable.");
      if (c.members.some((m) => m.player === p && m.status !== "left"))
        return { value: c.id };
      if (
        c.members.some(
          (m) =>
            m.player === p &&
            m.status === "left" &&
            m.invitedBy === p &&
            m.joinedAt &&
            m.joinedAt > now() - 86400000,
        )
      )
        fail("Try requesting again tomorrow.");
      if (c.members.filter((m) => m.status !== "left").length >= 25)
        fail("Circle full.");
      assertLimit(db, p, "circle");
      c.members.push({
        id: id(),
        player: p,
        status: "requested",
        invitedBy: p,
        joinedAt: now(),
      });
      notify(
        db,
        c.owner,
        p,
        "circle",
        "asked to join " + c.name,
        "/circles/" + c.id,
      );
      return { value: c.id };
    }
    case "circleAnswer": {
      const c = requireIt(findCircle(db, str(input.circle)));
      const m = requireIt(
        c.members.find((m) => m.player === p && m.status === "invited"),
      );
      if (c.archived || blocked(db, p, c.owner)) fail("Circle unavailable.");
      for (const n of db.activity)
        if (
          n.player === p &&
          n.kind === "circle" &&
          n.href === "/circles/" + c.id
        )
          n.read = true;
      m.status = input.accept === true ? "active" : "left";
      if (m.status === "active") {
        m.joinedAt = now();
        notify(
          db,
          c.owner,
          p,
          "circle",
          "joined " + c.name,
          "/circles/" + c.id,
        );
      }
      return {};
    }
    case "circleApprove": {
      const c = ownCircle();
      const m = requireIt(
        c.members.find(
          (m) => m.player === input.target && m.status === "requested",
        ),
      );
      if (blocked(db, p, m.player)) fail("Player unavailable.");
      for (const n of db.activity)
        if (
          n.player === p &&
          n.actor === m.player &&
          n.kind === "circle" &&
          n.href === "/circles/" + c.id
        )
          n.read = true;
      m.status = input.accept === true ? "active" : "left";
      if (m.status === "active")
        notify(
          db,
          m.player,
          p,
          "circle",
          "approved your request to join " + c.name,
          "/circles/" + c.id,
        );
      if (m.status === "active") m.joinedAt = now();
      return {};
    }
    case "circleLeave": {
      const c = requireIt(findCircle(db, str(input.circle)));
      const m = requireIt(
        c.members.find((m) => m.player === p && m.status !== "left"),
      );
      if (c.owner === p && !c.archived)
        fail("Transfer ownership or archive the circle first.");
      m.status = "left";
      return {};
    }
    case "circleRemove": {
      const c = ownCircle();
      const m = requireIt(
        c.members.find(
          (m) =>
            m.player === input.target && m.player !== p && m.status !== "left",
        ),
      );
      m.status = "left";
      return {};
    }
    case "circleTransfer": {
      const c = ownCircle();
      const u = target();
      if (!member(c, u) || blocked(db, p, u)) fail("Choose an active member.");
      c.owner = u;
      c.invite = id();
      return {};
    }
    case "circleRotate":
      ownCircle().invite = id();
      return {};
    case "circleArchive":
      ownCircle().archived = true;
      return {};
    case "circleMute": {
      const c = requireIt(findCircle(db, str(input.circle)));
      const m = requireIt(member(c, p));
      m.muted = input.mute === true;
      return {};
    }
    case "publish": {
      const d = input.draft as Draft;
      if (
        !d ||
        typeof d.game?.pgn !== "string" ||
        !["white", "black"].includes(d.game.side) ||
        !Number.isInteger(d.plyIndex)
      )
        fail("Invalid game position.");
      const clean: Draft = {
        ...d,
        question: str(d.question, 80),
        note: str(d.note, 240),
        includeLink: d.includeLink === true,
        game: {
          ...d.game,
          url: d.game.url ? gameLink(d.game.url)?.url : undefined,
        },
      };
      const c = challengeFromDraft(a, clean, id());
      c.gamePgn = sanitizePGN(clean);
      db.challenges.unshift(c);
      return { value: c.token };
    }
    case "makeLink": {
      const c = ownChallenge();
      if (unavailable(c)) fail("Challenge closed.");
      let s = db.shares.find(
        (s) => s.challenge === c.token && s.kind === "link" && !s.revoked,
      );
      if (!s) {
        s = {
          id: id(),
          challenge: c.token,
          kind: "link",
          eligible: [],
          at: now(),
        };
        db.shares.push(s);
      }
      return { value: s.id };
    }
    case "send": {
      const c = ownChallenge();
      if (unavailable(c)) fail("Challenge closed.");
      const uids = list(input.targets ?? []),
        cids = list(input.circles ?? []);
      if (!uids.length && !cids.length) fail("Pick a friend or circle.");
      for (const u of uids) {
        if (!mutual(db, p, u)) fail("You can only send to accepted friends.");
        if (
          db.shares.some(
            (s) =>
              s.challenge === c.token &&
              s.kind === "direct" &&
              s.target === u &&
              !s.revoked,
          )
        )
          continue;
        const s: Share = {
          id: id(),
          challenge: c.token,
          kind: "direct",
          target: u,
          eligible: [{ player: u }],
          at: now(),
        };
        db.shares.push(s);
        deliver(db, s, u);
        assertLimit(db, p, "invite");
        notify(db, u, p, "invite", "sent you a position", "/c/" + s.id, {
          share: s.id,
        });
      }
      for (const cid of cids) {
        const circle = requireIt(findCircle(db, cid));
        if (!member(circle, p) || circle.archived) fail("Circle unavailable.");
        if (
          db.shares.some(
            (s) =>
              s.challenge === c.token &&
              s.kind === "circle" &&
              s.target === cid &&
              !s.revoked,
          )
        )
          continue;
        const s: Share = {
          id: id(),
          challenge: c.token,
          kind: "circle",
          target: cid,
          eligible: circle.members
            .filter((m) => m.status === "active" && !blocked(db, p, m.player))
            .map((m) => ({ player: m.player, membership: m.id })),
          at: now(),
        };
        db.shares.push(s);
        newThread(db, s);
        for (const e of s.eligible)
          if (e.player !== p) {
            deliver(db, s, e.player);
            assertLimit(db, p, "invite");
            notify(
              db,
              e.player,
              p,
              "invite",
              "posted a position in " + circle.name,
              "/c/" + s.id,
              { share: s.id, circle: cid },
            );
          }
      }
      return {};
    }
    case "accept": {
      const s = shareFromInput();
      if (!active(db, s, p) || challenge(db, s).owner === p)
        fail("Challenge unavailable.");
      const d = deliver(db, s, p);
      d.read = true;
      d.dismissed = false;
      readInvite(db, p, s.id);
      return {};
    }
    case "lock":
    case "attach": {
      const s = shareFromInput();
      const c = challenge(db, s);
      const d = requireIt(delivery(db, s, p), "Accept the challenge first.");
      if (!canAccess(db, s, p) || (!active(db, s, p) && !d.posted))
        fail("Challenge unavailable.");
      const prior = c.replies.find((r) => r.playerId === p);
      if (d.posted) return {};
      if (action === "attach" && !prior) fail("Play your move first.");
      if (action === "lock" && prior)
        fail("You already played. Share your existing move here.");
      if (!prior) commitMove(c, a, str(input.uci, 5));
      d.posted = true;
      d.read = true;
      d.dismissed = false;
      readInvite(db, p, s.id);
      notify(
        db,
        c.owner,
        p,
        "move",
        "played your challenge",
        "/inbox/" + c.token,
        {
          share: s.id,
          thread: d.thread,
          circle: s.kind === "circle" ? s.target : undefined,
        },
      );
      return {};
    }
    case "revoke": {
      const c = ownChallenge();
      for (const s of db.shares)
        if (s.challenge === c.token && s.kind === "link") s.revoked = true;
      return {};
    }
    case "close":
      ownChallenge().revoked = true;
      return {};
    case "readDelivery":
    case "dismiss": {
      const d = requireIt(
        db.deliveries.find((d) => d.id === input.delivery && d.player === p),
      );
      d.read = true;
      readInvite(db, p, d.share);
      if (action === "dismiss") d.dismissed = true;
      return {};
    }
    case "readActivity": {
      const ids = Array.isArray(input.ids)
        ? new Set(
            input.ids
              .filter((x): x is string => typeof x === "string")
              .slice(0, 500),
          )
        : new Set<string>();
      for (const n of db.activity)
        if (
          n.player === p &&
          (ids.has(n.id) ||
            input.id === n.id ||
            input.id === "all" ||
            (input.thread && input.thread === n.thread))
        )
          n.read = true;
      return {};
    }
    case "readChallenge": {
      const c = ownChallenge();
      for (const n of db.activity)
        if (n.player === p && n.href === "/inbox/" + c.token) n.read = true;
      for (const r of c.replies) r.read = true;
      return {};
    }
    case "comment":
    case "reaction":
    case "threadMute": {
      const t = requireIt(db.threads.find((t) => t.id === input.thread));
      if (!threadAllowed(db, t, p))
        fail("Play the position to join its discussion.");
      if (action === "threadMute") {
        t.mutedBy = t.mutedBy.filter((x) => x !== p);
        if (input.mute === true) t.mutedBy.push(p);
        return {};
      }
      const share = requireIt(db.shares.find((s) => s.id === t.share));
      if (share.kind === "circle" && findCircle(db, share.target)?.archived)
        fail("Circle is archived.");
      const text = short(input.text, action === "comment" ? 500 : 12);
      if (
        action === "reaction" &&
        !["👏", "😂", "🔥", "🤯", "❤️"].includes(text)
      )
        fail("Invalid reaction.");
      if (
        t.messages.filter((m) => m.author === p && m.at > now() - 60000)
          .length >= 12
      )
        fail("Slow down a little.");
      if (
        action === "reaction" &&
        t.messages.some(
          (m) => m.author === p && m.kind === "reaction" && m.text === text,
        )
      ) {
        t.messages = t.messages.filter(
          (m) => !(m.author === p && m.kind === "reaction" && m.text === text),
        );
        return {};
      }
      t.messages.push({ id: id(), author: p, text, kind: action, at: now() });
      const s = requireIt(db.shares.find((s) => s.id === t.share));
      for (const u of threadPlayers(db, t))
        if (threadAllowed(db, t, u))
          notify(
            db,
            u,
            p,
            action,
            action === "comment"
              ? "replied to a position"
              : "reacted to a position",
            "/talk/" + t.id,
            {
              share: s.id,
              thread: t.id,
              circle: s.kind === "circle" ? s.target : undefined,
            },
          );
      return {};
    }
    default:
      return fail("Unknown action.");
  }
}

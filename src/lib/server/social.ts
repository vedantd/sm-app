import { randomUUID, randomBytes, createHash, scryptSync, timingSafeEqual } from "node:crypto";
import { Chess } from "chess.js";
import {
  challengeFromDraft,
  commitMove,
  nameError,
  normalizeName,
  normalizeProviderName,
  providerNameError,
  unavailable,
  type Player,
} from "../challenges";
import { gameLink } from "../imports";
import { readGame } from "../chess-utils";
import { evaluationFor } from "../grading";
import {
  maya,
  type Challenge,
  type Draft,
  type GameEval,
  type PositionEval,
} from "../mock-data";
import {
  defaultPreferences,
  emptyView,
  relationship,
  type Activity,
  type Block,
  type ChallengeView,
  type ChatMessage,
  type Circle,
  type Delivery,
  type Friendship,
  type Person,
  type PositionTracking,
  type RecipientStatus,
  type Preferences,
  type Share,
  type SentDelivery,
  type SocialView,
  type SocialRequest,
  type Member,
  type Thread,
  type ThreadView,
} from "../social-types";
export type Account = Player & {
  subject?: string;
  demo?: boolean;
  demoPassword?: string;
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
  chatMessages: ChatMessage[];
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
  chatMessages: [],
  activity: [],
  reports: [],
});
// Player ids contain hyphens, so stored person keys use ":" as the separator.
const personKey = (a: string, b: string) =>
  "person:" + [a, b].sort().join(":");
const groupKey = (circle: string) => "group:" + circle;
export const resultsHref = (token: string) => "/responses/" + token;
/** Results links were previously under /inbox/; accept both forms. */
const resultsToken = (href: string) =>
  href.split("?")[0].match(/^\/(?:inbox|responses)\/([\w-]+)$/)?.[1];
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
/** The viewer's chat id for a position thread. */
export function threadChat(db: DB, t: Thread, viewer: string) {
  const s = requireIt(db.shares.find((x) => x.id === t.share));
  if (s.kind === "circle") return "group-" + s.target;
  const owner = challenge(db, s).owner;
  return "person-" + (viewer === owner ? t.recipient : owner);
}
const chatHref = (chat: string, position?: string) =>
  "/chat/" + chat + (position ? "?position=" + position : "");
function messagesFor(db: DB, p: string): ChatMessage[] {
  return db.chatMessages.flatMap((m) => {
    if (blocked(db, p, m.author)) return [];
    const [kind, ...ids] = m.conversation.split(":");
    if (kind === "group") {
      const mine = member(findCircle(db, ids[0]), p);
      if (!mine || m.at < (mine.joinedAt ?? 0)) return [];
      return [{ ...m, conversation: "group-" + ids[0] }];
    }
    if (!ids.includes(p)) return [];
    const other = ids[0] === p ? ids[1] : ids[0];
    if (!mutual(db, p, other)) return [];
    return [{ ...m, conversation: "person-" + other }];
  });
}
/** Author-only tracking, derived from deliveries/snapshot eligibility, not the
 * current friend/group graph. Unknown anonymous link visitors are not counted. */
function trackingFor(db: DB, c: Challenge, p: string): PositionTracking {
  const shares = db.shares.filter((s) => s.challenge === c.token);
  return {
    everShared: shares.length > 0,
    destinations: shares
      .flatMap((s) => {
        if (!canAccess(db, s, p)) return [];
        if (
          s.kind === "direct" &&
          (!s.target ||
            blocked(db, p, s.target) ||
            !db.accounts.some((a) => a.id === s.target && a.handle))
        )
          return [];
        const circle =
          s.kind === "circle" ? findCircle(db, s.target) : undefined;
        const participants = db.deliveries.filter(
          (d) =>
            d.share === s.id &&
            d.player !== p &&
            !blocked(db, p, d.player) &&
            db.accounts.some((a) => a.id === d.player && a.handle),
        );
        const open = !unavailable(c) && !s.revoked && !circle?.archived;
        const t =
          s.kind === "circle"
            ? threadFor(db, s, p)
            : s.kind === "direct"
              ? threadFor(db, s, s.target!)
              : undefined;
        return [
          {
            id: s.id,
            kind: s.kind,
            name:
              circle?.name ??
              (s.kind === "direct"
                ? "@" + person(db, s.target!).handle
                : "Share link"),
            target: s.target,
            at: s.at,
            open,
            threadId: t && threadAllowed(db, t, p) ? t.id : undefined,
            recipients: participants.map((d) => {
              // A response belongs to this audience only after explicit posting.
              // Do not reveal the recipient's private dismiss decision.
              const status: RecipientStatus =
                d.posted && c.replies.some((r) => r.playerId === d.player)
                  ? "responded"
                  : !active(db, s, d.player)
                    ? "unavailable"
                    : d.read
                      ? "opened"
                      : "waiting";
              return { person: person(db, d.player), status, at: d.at };
            }),
          },
        ];
      })
      .sort((a, b) => b.at - a.at),
  };
}
/**
 * Projects a Challenge for one viewer. `visible` (owner, or the viewer has
 * already posted a move) gates everything that would spoil the puzzle: the
 * answer, game PGN, note and engine grades. Engine data is never spread from
 * the stored Challenge; `evaluation` is built with evaluationFor() so it only
 * contains grades for moves actually played, and `graded` just tells the play
 * screen that engine grading will happen.
 */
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
      at:
        r.at ??
        (own
          ? db.activity.find(
              (n) =>
                n.kind === "move" &&
                n.player === p &&
                n.actor === r.playerId &&
                resultsToken(n.href) === c.token,
            )?.at
          : undefined),
    })),
    sourceUnverified: c.token !== "maya32",
    evaluation:
      visible && c.positionEval
        ? evaluationFor(
            c.positionEval,
            [c.answerUci, ...allowed.map((r) => r.uci)],
            c.gameEval,
          )
        : undefined,
    graded: !!c.positionEval,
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
    out.expiresAt = c.expiresAt;
    if (!share) {
      out.createdAt = c.createdAt;
      out.tracking = trackingFor(db, c, p);
    }
    out.linkId = db.shares.find(
      (s) => s.challenge === c.token && s.kind === "link" && !s.revoked,
    )?.id;
  }
  return out;
}
// A request is visible only to the two parties responsible for it. Group
// previews contain no invite secret, roster, or positions.
function requestView(db: DB, p: string): SocialRequest[] {
  const recent = now() - 30 * 86400000;
  const requests: SocialRequest[] = [];
  for (const f of db.friendships) {
    if (f.from !== p && f.to !== p) continue;
    const other = f.from === p ? f.to : f.from;
    if (blocked(db, p, other) || (f.status !== "pending" && f.at < recent))
      continue;
    requests.push({
      id: f.id,
      kind: "friend",
      direction: f.from === p ? "outgoing" : "incoming",
      status: f.status,
      person: person(db, other),
      at: f.at,
    });
  }
  for (const c of db.circles) {
    // Only the most recent membership record for each player is relevant.
    const latest = new Map(c.members.map((m) => [m.player, m]));
    for (const m of latest.values()) {
      if (m.player === c.owner || (p !== c.owner && m.player !== p)) continue;
      const other = p === c.owner ? m.player : c.owner;
      if (
        blocked(db, p, other) ||
        !db.accounts.some((a) => a.id === other && a.handle)
      )
        continue;
      const kind =
        m.requestKind ??
        (m.status === "invited"
          ? "groupInvite"
          : m.status === "requested"
            ? "groupJoin"
            : undefined);
      if (!kind) continue;
      const pending = m.status === "invited" || m.status === "requested";
      const status = pending ? "pending" : m.resolution;
      const at = pending
        ? (m.requestedAt ??
          m.joinedAt ??
          db.activity.find(
            (n) =>
              n.kind === "circle" &&
              n.href === "/circles/" + c.id &&
              n.player === m.player,
          )?.at ??
          0)
        : (m.resolvedAt ?? 0);
      if (!status || (pending && c.archived) || (!pending && at < recent))
        continue;
      requests.push({
        id: m.id,
        kind,
        direction:
          (kind === "groupInvite") === (p === c.owner)
            ? "outgoing"
            : "incoming",
        status,
        person: person(db, other),
        at,
        group: {
          id: c.id,
          name: c.name,
          accessible: !!member(c, p) || (pending && m.player === p),
        },
      });
    }
  }
  return requests.sort((a, b) => b.at - a.at);
}
function clearFriendNotice(db: DB, a: string, b: string) {
  for (const n of db.activity)
    if (
      n.kind === "friend" &&
      ((n.player === a && n.actor === b) || (n.player === b && n.actor === a))
    )
      n.read = true;
}
function clearCircleNotice(db: DB, c: Circle, m: Member) {
  for (const n of db.activity)
    if (
      n.kind === "circle" &&
      (n.circle === c.id || n.href === "/circles/" + c.id) &&
      (n.player === m.player || n.actor === m.player) &&
      (n.text.startsWith("invited you to ") ||
        n.text.startsWith("asked to join "))
    ) {
      n.read = true;
      // Resolved invitations must never link to an inaccessible group.
      n.href = "/requests";
    }
}
function resolveMembership(
  db: DB,
  c: Circle,
  m: Member,
  resolution: NonNullable<Member["resolution"]>,
) {
  m.requestKind ??= m.status === "invited" ? "groupInvite" : "groupJoin";
  m.resolution = resolution;
  m.resolvedAt = now();
  clearCircleNotice(db, c, m);
  m.status = resolution === "accepted" ? "active" : "left";
  if (resolution === "accepted") m.joinedAt = now();
}
export function view(
  db: DB,
  p: string,
  query: { token?: string; profile?: string; invite?: string } = {},
  config: { demo: boolean; google: boolean; hostedDemo?: boolean } = { demo: false, google: false },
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
          c.members.some(
            (m) =>
              m.player === p &&
              (m.status === "active" ||
                (!c.archived &&
                  !blocked(db, p, c.owner) &&
                  m.status !== "left")),
          ),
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
        challenge(db, db.shares.find((s) => s.id === d.share)!),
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
  const messages = signed ? messagesFor(db, p) : [];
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
    ...messages.map((m) => m.author),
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
    requests: signed ? requestView(db, p) : [],
    blocks,
    circles,
    deliveries: [...ds, ...myPosts],
    sentDeliveries,
    threads,
    messages,
    activity,
    preferences: prefs,
    unread: new Set(
      activity
        .filter((n) => !n.read)
        .map((n) => n.thread || n.share || n.chat || n.id),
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
  db.sessions = db.sessions.filter((s) => s.expires > now());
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
const MAX_SCORE = 100000;
const score = (s: Record<string, unknown>) => {
  const out: { cp?: number; mate?: number } = {};
  for (const k of ["cp", "mate"] as const) {
    const v = s[k];
    if (v === undefined) continue;
    if (!Number.isInteger(v) || Math.abs(v as number) > MAX_SCORE)
      return undefined;
    out[k] = v as number;
  }
  return out.cp === undefined && out.mate === undefined ? undefined : out;
};
/** Engine data comes from the sender's browser. Accept it only if it scores
 * exactly the legal moves of the position; otherwise drop it silently. */
export function cleanPositionEval(
  raw: unknown,
  fen: string,
): PositionEval | undefined {
  if (!raw || typeof raw !== "object") return;
  const e = raw as Record<string, unknown>;
  if (!Array.isArray(e.moves) || typeof e.best !== "string") return;
  const legal = new Map(
    new Chess(fen)
      .moves({ verbose: true })
      .map((m) => [m.from + m.to + (m.promotion ?? ""), m.san]),
  );
  if (!legal.size || e.moves.length !== legal.size) return;
  const moves: PositionEval["moves"] = [];
  for (const m of e.moves as Record<string, unknown>[]) {
    const uci = typeof m?.uci === "string" ? m.uci : "";
    const s = m && typeof m === "object" ? score(m) : undefined;
    if (!legal.has(uci) || !s || moves.some((x) => x.uci === uci)) return;
    moves.push({ uci, san: legal.get(uci)!, ...s });
  }
  if (moves[0].uci !== e.best) return;
  const depth = Number(e.depth);
  return {
    engine: typeof e.engine === "string" ? e.engine.slice(0, 40) : "Engine",
    depth: Number.isInteger(depth) && depth > 0 && depth < 100 ? depth : 0,
    best: e.best,
    moves,
  };
}
/** Same trust rule for the whole-game eval: one entry per ply or nothing. */
export function cleanGameEval(
  raw: unknown,
  pgn: string,
): GameEval | undefined {
  if (!raw || typeof raw !== "object") return;
  const e = raw as Record<string, unknown>;
  if (!Array.isArray(e.plies)) return;
  if (e.plies.length !== readGame(pgn).moves.length) return;
  const plies: GameEval["plies"] = [];
  for (const p of e.plies) {
    const s = p && typeof p === "object" ? score(p) : undefined;
    if (!s) return;
    plies.push(s);
  }
  const depth = Number(e.depth);
  return {
    depth: Number.isInteger(depth) && depth > 0 && depth < 100 ? depth : 0,
    plies,
  };
}
function assertLimit(db: DB, p: string, kind: Activity["kind"], limit = 40) {
  if (
    db.activity.filter(
      (n) => n.actor === p && n.kind === kind && n.at > now() - 3600000,
    ).length >= limit
  )
    fail("Too many invitations or messages. Try later.");
}
// Remove the account and everything it owns or authored. Other players'
// challenges and shared group history remain intact.
function deleteAccount(db: DB, p: string) {
  db.accounts = db.accounts.filter((a) => a.id !== p);
  db.sessions = db.sessions.filter((s) => s.player !== p);
  // Resolve pending group requests before removing the old owner's identity.
  const removedCircles = new Set<string>();
  for (const c of db.circles) {
    c.members = c.members.filter((m) => m.player !== p);
    if (c.owner === p) {
      const successor = c.members.find((m) => m.status === "active");
      if (!successor) {
        removedCircles.add(c.id);
        continue;
      }
      // Invitations sent by the deleted account no longer represent consent.
      // Existing join requests can be reviewed by the new owner.
      c.owner = successor.player;
      c.invite = id();
      for (const m of c.members) {
        if (
          m.status === "invited" ||
          (m.status === "requested" &&
            (c.archived || blocked(db, c.owner, m.player)))
        ) {
          resolveMembership(db, c, m, "cancelled");
        } else if (m.status === "requested") {
          clearCircleNotice(db, c, m);
          notify(
            db,
            c.owner,
            m.player,
            "circle",
            "asked to join " + c.name,
            "/circles/" + c.id,
            { circle: c.id },
          );
        }
      }
    }
    for (const m of c.members) if (m.invitedBy === p) m.invitedBy = c.owner;
  }
  db.circles = db.circles.filter((c) => !removedCircles.has(c.id));
  const owned = new Set(
    db.challenges.filter((c) => c.owner === p).map((c) => c.token),
  );
  db.challenges = db.challenges.filter((c) => !owned.has(c.token));
  for (const c of db.challenges)
    c.replies = c.replies.filter((r) => r.playerId !== p);
  const removedShares = new Set(
    db.shares
      .filter(
        (s) =>
          owned.has(s.challenge) ||
          (s.kind === "direct" && s.target === p) ||
          (s.kind === "circle" && removedCircles.has(s.target || "")),
      )
      .map((s) => s.id),
  );
  db.shares = db.shares.filter((s) => !removedShares.has(s.id));
  for (const s of db.shares)
    s.eligible = s.eligible.filter((e) => e.player !== p);
  const removedThreads = new Set(
    db.threads
      .filter((t) => removedShares.has(t.share) || t.recipient === p)
      .map((t) => t.id),
  );
  db.threads = db.threads.filter((t) => !removedThreads.has(t.id));
  for (const t of db.threads) {
    t.messages = t.messages.filter((m) => m.author !== p);
    t.mutedBy = t.mutedBy.filter((x) => x !== p);
  }
  db.chatMessages = db.chatMessages.filter((m) => {
    const [kind, ...ids] = m.conversation.split(":");
    return (
      m.author !== p &&
      !(kind === "person" && ids.includes(p)) &&
      !(kind === "group" && removedCircles.has(ids[0]))
    );
  });
  db.deliveries = db.deliveries.filter(
    (d) =>
      d.player !== p &&
      !removedShares.has(d.share) &&
      !removedThreads.has(d.thread),
  );
  db.friendships = db.friendships.filter((f) => f.from !== p && f.to !== p);
  db.blocks = db.blocks.filter((b) => b.from !== p && b.to !== p);
  db.activity = db.activity.filter(
    (n) =>
      n.player !== p &&
      n.actor !== p &&
      !removedShares.has(n.share || "") &&
      !removedThreads.has(n.thread || "") &&
      !removedCircles.has(n.circle || "") &&
      !owned.has(resultsToken(n.href) || "") &&
      !removedCircles.has(n.href.replace(/^\/circles\//, "")),
  );
  // Preserve other reporters' restricted moderation records; remove the
  // deleted account's own submissions.
  db.reports = db.reports.filter((r) => r.reporter !== p);
}
export function mutate(
  db: DB,
  p: string,
  action: string,
  input: Record<string, unknown>,
  demo = false,
  hostedDemo = false,
): { player?: string; token?: string; value?: unknown; logout?: boolean } {
  if (action === "demoLogin") {
    if (!demo) fail("Demo sign-in is disabled.");
    const handle = normalizeName(str(input.handle, 20));
    let a = db.accounts.find((a) => a.demo && a.handle === handle);
    const password = hostedDemo ? str(input.password, 128) : "";
    if (hostedDemo && password.length < 8) fail("Use a password with at least 8 characters.");
    if (input.existing) {
      if (hostedDemo) {
        const [salt, stored] = (a?.demoPassword || "").split(":");
        if (!salt || !stored || !timingSafeEqual(
          scryptSync(password, salt, 32), Buffer.from(stored, "hex"),
        )) fail("Username or password is incorrect.");
      } else if (!a) fail("No demo profile with that name.");
    } else {
      const e = nameError(handle, db.accounts);
      if (e) fail(e);
      if (hostedDemo && db.accounts.length >= 50) fail("This demo has reached its account limit.");
      a = { id: id(), handle, demo: true };
      if (hostedDemo) {
        const salt = randomBytes(16).toString("hex");
        a.demoPassword = salt + ":" + scryptSync(password, salt, 32).toString("hex");
      }
      db.accounts.push(a);
    }
    const player = requireIt(a).id;
    return { player, token: session(db, player) };
  }
  // Sign-out is idempotent even when the session has expired.
  if (action === "logout") return { logout: true };
  const a = requireIt(
    db.accounts.find((a) => a.id === p),
    "Sign in to continue.",
  );
  if (action === "logoutAll") {
    db.sessions = db.sessions.filter((s) => s.player !== p);
    return { logout: true };
  }
  if (action === "delete") {
    if (input.confirm !== (a.handle || "DELETE"))
      fail("Confirmation does not match your username.");
    deleteAccount(db, p);
    return { logout: true };
  }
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
    c.members.push({
      id: id(),
      player: u,
      status: "invited",
      invitedBy: p,
      requestKind: "groupInvite",
      requestedAt: now(),
    });
    notify(db, u, p, "circle", "invited you to " + c.name, "/circles/" + c.id, {
      circle: c.id,
    });
  };
  const shareFromInput = () =>
    requireIt(
      db.shares.find((s) => s.id === input.share),
      "Challenge unavailable.",
    );
  switch (action) {
    case "profile": {
      // Validate everything before mutating to keep a single edit atomic.
      const patch: Partial<Pick<Account, "handle" | "chesscom" | "lichess">> =
        {};
      if ("handle" in input) {
        const h = normalizeName(str(input.handle, 40));
        const e = nameError(h, db.accounts, p);
        if (e) fail(e);
        patch.handle = h;
      }
      for (const k of ["chesscom", "lichess"] as const) {
        if (!(k in input)) continue;
        const h =
          input[k] === null ? "" : normalizeProviderName(str(input[k], 40));
        const error = providerNameError(h);
        if (error)
          fail((k === "chesscom" ? "Chess.com: " : "Lichess: ") + error);
        patch[k] = h || undefined;
      }
      Object.assign(a, patch);
      return {};
    }
    case "preferences": {
      const prefs = { ...(a.preferences ?? defaultPreferences) };
      for (const k of ["activity", "invites", "discussions"] as const)
        if (typeof input[k] === "boolean") prefs[k] = input[k];
      a.preferences = prefs;
      return {};
    }
    case "friend": {
      const u = target();
      if (blocked(db, p, u)) fail("Player unavailable.");
      const f = relationship(db.friendships, p, u);
      if (f?.status === "accepted" || (f?.status === "pending" && f.from === p))
        return {};
      if (
        f?.status === "declined" &&
        f.from === p &&
        f.at > now() - 7 * 86400000
      )
        fail("This request was recently declined.");
      if (f?.status === "pending") {
        clearFriendNotice(db, p, u);
        f.status = "accepted";
        f.at = now();
        notify(
          db,
          u,
          p,
          "friend",
          "accepted your friend request",
          "/requests/sent",
        );
        return {};
      }
      assertLimit(db, p, "friend", 20);
      if (f) {
        f.id = id();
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
      notify(db, u, p, "friend", "sent a friend request", "/requests");
      return {};
    }
    case "friendAccept":
    case "friendDecline":
    case "friendRemove": {
      const u = target(),
        f = requireIt(relationship(db.friendships, p, u), "No request found.");
      if (input.requestId && input.requestId !== f.id)
        fail("This request has changed. Refresh and try again.");
      clearFriendNotice(db, p, u);
      if (action === "friendAccept" || action === "friendDecline") {
        if (f.to !== p || f.status !== "pending" || blocked(db, p, u))
          fail("Request unavailable.");
        f.status = action === "friendAccept" ? "accepted" : "declined";
        f.at = now();
        notify(
          db,
          u,
          p,
          "friend",
          f.status === "accepted"
            ? "accepted your friend request"
            : "declined your friend request",
          "/requests/sent",
        );
      } else if (f.status === "pending" && f.from === p) {
        f.status = "cancelled";
        f.at = now();
      } else if (f.status === "accepted" && !input.requestId) {
        db.friendships = db.friendships.filter((x) => x.id !== f.id);
      } else fail("Request unavailable.");
      return {};
    }
    case "block":
    case "unblock": {
      const u = target();
      if (action === "block") {
        if (!db.blocks.some((b) => b.from === p && b.to === u))
          db.blocks.push({ id: id(), from: p, to: u });
        clearFriendNotice(db, p, u);
        for (const c of db.circles) {
          const other = c.owner === p ? u : c.owner === u ? p : "";
          if (!other) continue;
          for (const m of c.members)
            if (
              m.player === other &&
              (m.status === "invited" || m.status === "requested")
            )
              resolveMembership(db, c, m, "cancelled");
        }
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
            m.resolution !== "cancelled" &&
            (m.resolvedAt ?? m.joinedAt ?? 0) > now() - 86400000,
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
        requestKind: "groupJoin",
        requestedAt: now(),
        joinedAt: now(),
      });
      notify(
        db,
        c.owner,
        p,
        "circle",
        "asked to join " + c.name,
        "/circles/" + c.id,
        { circle: c.id },
      );
      return { value: c.id };
    }
    case "circleAnswer": {
      const c = requireIt(findCircle(db, str(input.circle)));
      const m = requireIt(
        c.members.find((m) => m.player === p && m.status === "invited"),
      );
      if (c.archived || blocked(db, p, c.owner)) fail("Circle unavailable.");
      if (input.requestId && input.requestId !== m.id)
        fail("This invitation has changed.");
      resolveMembership(
        db,
        c,
        m,
        input.accept === true ? "accepted" : "declined",
      );
      notify(
        db,
        c.owner,
        p,
        "circle",
        input.accept === true
          ? "joined " + c.name
          : "declined your invitation to " + c.name,
        "/requests/sent",
      );
      return { value: true };
    }
    case "circleApprove": {
      const c = ownCircle();
      const m = requireIt(
        c.members.find(
          (m) => m.player === input.target && m.status === "requested",
        ),
      );
      if (blocked(db, p, m.player)) fail("Player unavailable.");
      if (input.requestId && input.requestId !== m.id)
        fail("This join request has changed.");
      resolveMembership(
        db,
        c,
        m,
        input.accept === true ? "accepted" : "declined",
      );
      notify(
        db,
        m.player,
        p,
        "circle",
        input.accept === true
          ? "approved your request to join " + c.name
          : "declined your request to join " + c.name,
        "/requests/sent",
      );
      return {};
    }
    case "circleLeave": {
      const c = requireIt(findCircle(db, str(input.circle)));
      const m = requireIt(
        c.members.find((m) => m.player === p && m.status !== "left"),
      );
      if (c.owner === p && !c.archived)
        fail("Transfer ownership or archive the circle first.");
      if (
        (input.requestOnly && m.status !== "requested") ||
        (input.requestId &&
          (input.requestId !== m.id || m.status !== "requested"))
      )
        fail("This request has changed.");
      if (m.status === "requested" || m.status === "invited")
        resolveMembership(
          db,
          c,
          m,
          m.status === "requested" ? "cancelled" : "declined",
        );
      else m.status = "left";
      return { value: true };
    }
    case "circleRemove": {
      const c = ownCircle();
      const m = requireIt(
        c.members.find(
          (m) =>
            m.player === input.target && m.player !== p && m.status !== "left",
        ),
      );
      if (
        input.requestId &&
        (input.requestId !== m.id || m.status !== "invited")
      )
        fail("This invitation has changed.");
      if (m.status === "invited" || m.status === "requested")
        resolveMembership(
          db,
          c,
          m,
          m.status === "invited" ? "cancelled" : "declined",
        );
      else m.status = "left";
      return {};
    }
    case "circleTransfer": {
      const c = ownCircle();
      const u = target();
      if (!member(c, u) || blocked(db, p, u)) fail("Choose an active member.");
      for (const m of c.members) {
        if (m.status === "requested") {
          clearCircleNotice(db, c, m);
          if (blocked(db, u, m.player))
            resolveMembership(db, c, m, "cancelled");
          else
            notify(
              db,
              u,
              m.player,
              "circle",
              "asked to join " + c.name,
              "/circles/" + c.id,
              { circle: c.id },
            );
        } else if (m.status === "invited" && blocked(db, u, m.player))
          resolveMembership(db, c, m, "cancelled");
      }
      c.owner = u;
      c.invite = id();
      return {};
    }
    case "circleRotate":
      ownCircle().invite = id();
      return {};
    case "circleArchive": {
      const c = ownCircle();
      c.archived = true;
      for (const m of c.members)
        if (m.status === "invited" || m.status === "requested")
          resolveMembership(db, c, m, "cancelled");
      return {};
    }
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
      c.positionEval = cleanPositionEval(d.positionEval, c.fen);
      c.gameEval = cleanGameEval(d.gameEval, c.gamePgn);
      db.challenges.unshift(c);
      return { value: c.token };
    }
    case "attachEval": {
      const c = ownChallenge();
      const e = cleanPositionEval(input.positionEval, c.fen);
      if (!e) fail("Engine analysis didn't match this position.");
      c.positionEval = e;
      return {};
    }
    case "attachGameEval": {
      const c = ownChallenge();
      const e = cleanGameEval(input.gameEval, c.gamePgn);
      if (!e) fail("Engine analysis didn't match this game.");
      c.gameEval = e;
      return {};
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
        resultsHref(c.token) + "?player=" + encodeURIComponent(p),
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
        if (n.player === p && resultsToken(n.href) === c.token)
          n.read = true;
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
        if (threadAllowed(db, t, u)) {
          const chat = threadChat(db, t, u);
          notify(
            db,
            u,
            p,
            action,
            action === "comment"
              ? "replied to a position"
              : "reacted to a position",
            chatHref(chat, challenge(db, s).token),
            {
              share: s.id,
              thread: t.id,
              chat,
              circle: s.kind === "circle" ? s.target : undefined,
            },
          );
        }
      return {};
    }
    case "chatSend": {
      const conversation = str(input.conversation, 120);
      const text = short(input.text, 500);
      if (
        db.chatMessages.filter((m) => m.author === p && m.at > now() - 60000)
          .length >= 20
      )
        fail("Slow down a little.");
      if (conversation.startsWith("person-")) {
        const u = conversation.slice(7);
        if (
          u === p ||
          !mutual(db, p, u) ||
          !db.accounts.some((x) => x.id === u && x.handle)
        )
          fail("You can only message friends.");
        db.chatMessages.push({
          id: id(),
          conversation: personKey(p, u),
          author: p,
          text,
          at: now(),
        });
        notify(db, u, p, "comment", "sent you a message", "/chat/person-" + p, {
          chat: "person-" + p,
        });
        return {};
      }
      if (conversation.startsWith("group-")) {
        const c = findCircle(db, conversation.slice(6));
        if (!c || !member(c, p) || c.archived)
          fail("Join the group to send messages.");
        db.chatMessages.push({
          id: id(),
          conversation: groupKey(c!.id),
          author: p,
          text,
          at: now(),
        });
        for (const m of c!.members)
          if (m.status === "active")
            notify(
              db,
              m.player,
              p,
              "comment",
              "sent a message in " + c!.name,
              "/chat/group-" + c!.id,
              { chat: "group-" + c!.id, circle: c!.id },
            );
        return {};
      }
      return fail("Conversation unavailable.");
    }
    default:
      return fail("Unknown action.");
  }
}

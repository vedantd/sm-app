import type {
  Activity,
  ChallengeView,
  CircleView,
  DeliveryView,
  Person,
  SocialView,
  ThreadView,
} from "./social-types";
import { positionResults } from "./position-results";

export type ChatPosition = DeliveryView & {
  conversationId: string;
  discussion?: ThreadView;
};
export type ChatItem =
  | { kind: "position"; id: string; at: number; position: ChatPosition }
  | {
      kind: "message";
      id: string;
      at: number;
      author: Person;
      text: string;
    }
  | {
      kind: "reply";
      id: string;
      at: number;
      author: Person;
      text: string;
      replyTo: ChatPosition;
    };
export type Conversation = {
  id: string;
  kind: "person" | "group";
  title: string;
  person?: Person;
  group?: CircleView;
  canSend: boolean;
  positions: ChatPosition[];
  items: ChatItem[];
  latestAt: number;
  preview: string;
  unread: number;
  unreadIds: string[];
  pending: number;
};
export const personChat = (id: string) => "person-" + id;
export const groupChat = (id: string) => "group-" + id;
export const chatUrl = (id: string) => "/chat/" + id;

/** The chat that hosts a position thread, focused on that position. */
export function threadChatHref(chats: Conversation[], thread: string, reply = false) {
  for (const c of chats) {
    const d = c.positions.find((d) => d.thread === thread);
    if (d) return chatUrl(c.id) + "?position=" + encodeURIComponent(reply ? d.share : d.challenge) + (reply && d.discussion ? "&reply=1" : "");
  }
}

/** Moves locked on your positions are tracked in Results, not chats. */
const chatActivity = (n: Activity) => n.kind !== "move";
const activityKey = (n: Activity) =>
  n.kind === "comment" ? n.id : n.thread || n.share || n.id;
/** Inbox badge: unread chat items and updates; friend requests and moves have
 * their own tabs. */
export function inboxUnread(activity: Activity[]) {
  return new Set(
    activity
      .filter(
        (n) =>
          !n.read &&
          chatActivity(n) &&
          (n.kind !== "friend" || n.text !== "sent a friend request"),
      )
      .map(activityKey),
  ).size;
}
export function responsesUnread(sent: ChallengeView[]) {
  return sent.reduce((n, c) => n + positionResults(c).unread, 0);
}

function belongs(n: Activity, chat: Conversation) {
  if (!chatActivity(n)) return false;
  if (n.chat) return n.chat === chat.id;
  if (
    chat.group &&
    (n.circle === chat.group.id || n.href === "/circles/" + chat.group.id)
  )
    return true;
  if (n.thread) return chat.positions.some((d) => d.thread === n.thread);
  return chat.positions.some(
    (d) =>
      d.share === n.share &&
      (chat.kind === "group" || n.actor === chat.person?.id),
  );
}

/** Activity not already owned by a chat, Results or the friend-request center. */
export function inboxUpdates(activity: Activity[], chats: Conversation[]) {
  return activity.filter(n => chatActivity(n) &&
    (n.kind !== "friend" || n.text !== "sent a friend request") &&
    !chats.some(c => belongs(n, c)));
}

/** A presentation projection of the server-scoped view. No raw game, answer,
 * or other recipients' discussions are ever fetched to construct a preview. */
export function buildConversations(v: SocialView): Conversation[] {
  if (!v.user) return [];
  const me = v.user.id;
  const map = new Map<string, Conversation>();
  const known = (id: string): Person =>
    v.players.find((p) => p.id === id) ??
    (id === me ? { id, handle: v.user!.handle } : { id, handle: "Player" });
  const make = (
    id: string,
    kind: Conversation["kind"],
    title: string,
  ): Conversation => ({
    id,
    kind,
    title,
    canSend: false,
    positions: [],
    items: [],
    latestAt: 0,
    preview: kind === "group" ? "No messages yet" : "Say hi",
    unread: 0,
    unreadIds: [],
    pending: 0,
  });
  const direct = (person: Person) => {
    const id = personChat(person.id);
    if (!map.has(id)) {
      const c = make(id, "person", "@" + person.handle);
      c.person = person;
      const f = v.friends.find(
        (f) =>
          f.status === "accepted" &&
          ((f.from === me && f.to === person.id) ||
            (f.from === person.id && f.to === me)),
      );
      c.canSend = !!f;
      c.latestAt = f?.at ?? 0;
      map.set(id, c);
    }
    return map.get(id)!;
  };
  for (const f of v.friends) {
    if (f.status !== "accepted") continue;
    const id = f.from === me ? f.to : f.from;
    if (v.players.some((p) => p.id === id)) direct(known(id));
  }
  for (const group of v.circles) {
    const c = make(groupChat(group.id), "group", group.name);
    c.group = group;
    c.latestAt = group.members.find((m) => m.player === me)?.joinedAt || 0;
    if (group.members.some((m) => m.status === "invited"))
      c.preview = "Invitations sent";
    c.canSend = group.myStatus === "active" && !group.archived;
    if (group.myStatus === "invited")
      c.preview = "You were invited — tap to join";
    else if (group.myStatus === "requested") c.preview = "Join request pending";
    else if (group.archived) c.preview = "Archived group";
    map.set(c.id, c);
  }
  function add(c: Conversation | undefined, d: DeliveryView) {
    if (!c) return;
    c.positions.push({
      ...d,
      conversationId: c.id,
      discussion: v.threads.find((t) => t.id === d.thread),
    });
  }
  for (const d of v.deliveries) {
    if (d.circleId) add(map.get(groupChat(d.circleId)), d);
    else if (d.creator.id !== me) add(direct(d.creator), d);
  }
  for (const d of v.sentDeliveries) add(direct(d.peer), d);
  for (const m of v.messages) {
    const c = map.get(m.conversation);
    if (!c) continue;
    c.items.push({
      kind: "message",
      id: m.id,
      at: m.at,
      author: known(m.author),
      text: m.text,
    });
  }
  for (const c of map.values()) {
    for (const d of c.positions) {
      c.items.push({ kind: "position", id: d.id, at: d.at, position: d });
      for (const m of d.discussion?.messages || [])
        if (m.kind === "comment")
          c.items.push({
            kind: "reply",
            id: m.id,
            at: m.at,
            author:
              d.discussion?.members.find((p) => p.id === m.author) ??
              known(m.author),
            text: m.text,
            replyTo: d,
          });
    }
    c.positions.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    c.items.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    const last = c.items.at(-1);
    if (last) {
      c.latestAt = Math.max(c.latestAt, last.at);
      const author = last.kind === "position" ? last.position.creator : last.author;
      const prefix =
        author.id === me
          ? "You: "
          : c.kind === "group"
            ? "@" + author.handle + ": "
            : "";
      c.preview =
        last.kind === "position" && isPending(last.position)
          ? c.kind === "group"
            ? "♟ @" + author.handle + " sent a position"
            : "♟ New position · " + last.position.question
          : prefix +
            (last.kind === "position"
              ? "♟ " + last.position.question
              : last.text);
    }
    const activity = v.activity.filter((n) => belongs(n, c));
    // Group membership notices keep a quiet group near the top.
    for (const n of activity)
      if (n.kind === "circle" && n.at > c.latestAt) {
        c.latestAt = n.at;
        c.preview = "@" + known(n.actor).handle + " " + n.text;
      } else if (n.kind === "invite" && !n.read && n.at > c.latestAt)
        c.latestAt = n.at;
    c.unreadIds = activity.filter((n) => !n.read).map((n) => n.id);
    c.unread = new Set(
      activity.filter((n) => !n.read).map(activityKey),
    ).size;
    c.pending = new Set(
      c.positions.filter(isPending).map((d) => d.challenge),
    ).size;
  }
  return [...map.values()].sort(
    (a, b) => b.latestAt - a.latestAt || a.title.localeCompare(b.title),
  );
}

const isPending = (d: DeliveryView) => !d.owner && !d.played && d.available;

/** Positions sent to you that still need your move, oldest first. */
export function waitingPositions(chats: Conversation[]) {
  const seen = new Set<string>();
  return chats
    .flatMap((c) => c.positions.filter(isPending))
    .sort((a, b) => a.at - b.at)
    .filter((d) => !seen.has(d.challenge) && !!seen.add(d.challenge));
}

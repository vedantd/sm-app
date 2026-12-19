import type {
  Activity,
  CircleView,
  DeliveryView,
  Person,
  SocialView,
  ThreadView,
} from "./social-types";

export type ChatPosition = DeliveryView & {
  conversationId: string;
  discussion?: ThreadView;
};
export type Conversation = {
  id: string;
  kind: "person" | "group";
  title: string;
  person?: Person;
  group?: CircleView;
  canSend: boolean;
  positions: ChatPosition[];
  latestAt: number;
  preview: string;
  unread: number;
  unreadIds: string[];
  pending: number;
};
export const personChat = (id: string) => "person-" + id;
export const groupChat = (id: string) => "group-" + id;
export const chatUrl = (id: string) => "/chat/" + id;

function belongs(n: Activity, chat: Conversation) {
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

/** A presentation projection of the server-scoped view. No raw game, answer,
 * or other recipients' discussions are ever fetched to construct a preview. */
export function buildConversations(v: SocialView): Conversation[] {
  if (!v.user) return [];
  const me = v.user.id;
  const map = new Map<string, Conversation>();
  const known = (id: string) => v.players.find((p) => p.id === id);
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
    latestAt: 0,
    preview:
      kind === "group" ? "No positions yet" : "Share a position to start",
    unread: 0,
    unreadIds: [],
    pending: 0,
  });
  const direct = (person: Person) => {
    const id = personChat(person.id);
    if (!map.has(id)) {
      const c = make(id, "person", "@" + person.handle);
      c.person = person;
      c.canSend = v.friends.some(
        (f) =>
          f.status === "accepted" &&
          ((f.from === me && f.to === person.id) ||
            (f.from === person.id && f.to === me)),
      );
      map.set(id, c);
    }
    return map.get(id)!;
  };
  for (const f of v.friends) {
    if (f.status !== "accepted") continue;
    const p = known(f.from === me ? f.to : f.from);
    if (p) direct(p);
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
  for (const c of map.values()) {
    c.positions.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    const chatActivity = v.activity.filter((n) => belongs(n, c));
    for (const d of c.positions) {
      if (d.at >= c.latestAt) {
        c.latestAt = d.at;
        c.preview =
          (d.owner
            ? "You: "
            : c.kind === "group"
              ? "@" + d.creator.handle + ": "
              : "") + d.question;
      }
      for (const m of d.discussion?.messages || []) {
        if (m.at >= c.latestAt) {
          c.latestAt = m.at;
          const author = d.discussion?.members.find((p) => p.id === m.author);
          c.preview =
            (m.author === me
              ? "You: "
              : c.kind === "group" && author
                ? "@" + author.handle + ": "
                : "") + (m.kind === "reaction" ? "Reacted " + m.text : m.text);
        }
      }
    }
    // Activity provides the timestamp of a locked move or invitation.
    for (const n of chatActivity) {
      if (n.at > c.latestAt) {
        c.latestAt = n.at;
        const position =
          n.kind === "invite"
            ? c.positions.find((d) => d.share === n.share)
            : undefined;
        c.preview = position
          ? (c.kind === "group" ? "@" + position.creator.handle + ": " : "") +
            position.question
          : (c.kind === "group" && known(n.actor)
              ? "@" + known(n.actor)!.handle + " "
              : "") + n.text;
      }
    }
    c.unreadIds = chatActivity.filter((n) => !n.read).map((n) => n.id);
    c.unread = new Set(
      chatActivity
        .filter((n) => !n.read)
        .map((n) => n.thread || n.share || n.id),
    ).size;
    c.pending = new Set(
      c.positions
        .filter((d) => !d.owner && !d.played && d.available)
        .map((d) => d.challenge),
    ).size;
  }
  return [...map.values()].sort(
    (a, b) => b.latestAt - a.latestAt || a.title.localeCompare(b.title),
  );
}

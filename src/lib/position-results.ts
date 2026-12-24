import type {
  ChallengeView,
  PositionDestination,
  RecipientStatus,
  Person,
} from "./social-types";
import type { Reply } from "./mock-data";
import { unavailable } from "./challenges";

const priority: Record<RecipientStatus, number> = {
  responded: 3,
  opened: 2,
  waiting: 1,
  unavailable: 0,
};
export type TrackedPlayer = {
  person: Person;
  status: RecipientStatus;
  destinations: PositionDestination[];
  reply?: Reply;
};
export type RespondedPlayer = TrackedPlayer & { reply: Reply };

export function positionResults(c: ChallengeView) {
  const destinations = c.tracking?.destinations ?? [];
  const players = new Map<string, TrackedPlayer>();
  for (const audience of destinations)
    for (const r of audience.recipients) {
      const previous = players.get(r.person.id);
      if (previous) {
        if (priority[r.status] > priority[previous.status])
          previous.status = r.status;
        previous.destinations.push(audience);
      } else
        players.set(r.person.id, {
          person: r.person,
          status: r.status,
          destinations: [audience],
        });
    }
  // The server's scoped replies are authoritative. Dedupe one move per person
  // even if they explicitly posted that move in several destinations.
  for (const r of c.replies) {
    const previous = players.get(r.playerId);
    if (previous) {
      previous.status = "responded";
      previous.reply = r;
    } else
      players.set(r.playerId, {
        person: { id: r.playerId, handle: r.handle },
        status: "responded",
        destinations: [],
        reply: r,
      });
  }
  const all = [...players.values()];
  const responses = all
    .filter((p): p is RespondedPlayer => !!p.reply)
    .sort(
      (a, b) =>
        (b.reply.at ?? 0) - (a.reply.at ?? 0) ||
        a.person.handle.localeCompare(b.person.handle),
    );
  const waiting = all
    .filter((p) => p.status === "opened" || p.status === "waiting")
    .sort(
      (a, b) =>
        priority[b.status] - priority[a.status] ||
        a.person.handle.localeCompare(b.person.handle),
    );
  const unavailablePlayers = all.filter((p) => p.status === "unavailable");
  const unread = responses.filter((r) => !r.reply.read).length;
  const matched = responses.filter((r) => r.reply.uci === c.answerUci).length;
  const openLink = destinations.some((d) => d.kind === "link" && d.open);
  const closed = !!unavailable(c);
  const notShared = !c.tracking?.everShared && !destinations.length;
  const awaiting = waiting.length > 0 || (!responses.length && openLink);
  const lastShared = Math.max(0, ...destinations.map((d) => d.at));
  const latest = Math.max(
    c.createdAt ?? 0,
    lastShared,
    ...responses.map((r) => r.reply.at ?? 0),
  );
  return {
    destinations,
    players: all,
    responses,
    waiting,
    unavailablePlayers,
    unread,
    matched,
    openLink,
    closed,
    notShared,
    awaiting,
    latest,
    lastShared,
  };
}
export function audienceLabel(d: PositionDestination) {
  return d.kind === "direct" ? "Direct" : d.kind === "circle" ? d.name : d.linkScope ? d.name : "Link";
}
/** Use a consistent lifecycle status independently of unread response count. */
export type ResultStatus = "new" | "waiting" | "seen" | "played" | "link" | "unshared" | "inactive" | "closed";
export function resultStatus(r: ReturnType<typeof positionResults>): ResultStatus {
  if (r.closed) return "closed";
  if (r.notShared) return "unshared";
  if (r.unread) return "new";
  if (r.waiting.length) return "waiting";
  if (r.responses.length) return "played";
  if (r.openLink) return "link";
  return "inactive";
}

/** The social comparison describes recorded choices, not engine correctness. */
export function responseComparison(c: ChallengeView) {
  const {responses, matched} = positionResults(c);
  const choices = new Set(responses.map(p => p.reply.uci)).size;
  const total = responses.length;
  const headline = !total ? "Waiting for the first move" :
    matched === total ? (total === 1 ? "They played your move!" : "Everyone played your move!") :
    matched === 0 ? (total === 1 ? "They found a different idea" : choices === 1 ? "Everyone chose a different move from you" : "Your friends saw different ideas") :
    matched === 1 ? "One player matched your move" : matched + " players matched your move";
  return {total, matched, choices, headline};
}

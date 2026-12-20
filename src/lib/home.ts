import { buildConversations, waitingPositions } from "./conversations";
import { positionResults } from "./position-results";
import type { ChallengeView, SocialView } from "./social-types";

/** The home digest is only a projection of existing viewer-scoped data.
 * Never derive a score or expose a solution for a pending challenge. */
export function homeActions(view: SocialView, sent: ChallengeView[]) {
  const waiting = waitingPositions(buildConversations(view));
  const replies = sent.flatMap(c => {
    const unread = positionResults(c).responses.filter(r => !r.reply.read);
    if (!unread.length) return [];
    return [{ challenge: c, count: unread.length, recent: unread[0].person,
      at: unread[0].reply.at ?? 0 }];
  }).sort((a,b) => b.at - a.at || a.challenge.token.localeCompare(b.challenge.token));
  return { waiting, replies };
}

export type WeeklyRecap = {
  startAt: number;
  endAt: number;
  positionsShared: number;
  positionsPlayed: number;
  movesReceived: number;
  playersReached: number;
};
export const recapMetrics = (r: WeeklyRecap) => [
  { label: "Moves received", value: r.movesReceived },
  { label: "Players reached", value: r.playersReached },
  { label: "Positions shared", value: r.positionsShared },
  { label: "Positions played", value: r.positionsPlayed },
];
export const hasRecap = (r: WeeklyRecap) => recapMetrics(r).some(m => m.value > 0);

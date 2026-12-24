
import { positionResults } from "./position-results";
import { unavailable } from "./challenges";
import type { ChallengeView, SocialView } from "./social-types";

/** Home is a short-lived cue, not the inbox. Older unread moves remain
 * unread in Responses; this window never marks any attempt as read. */
export const HOME_RESPONSE_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Only canonical positions owned by the viewer contribute to their response
 * digest. A response they played on somebody else's position is not incoming. */
export function homeActions(view: SocialView, sent: ChallengeView[], now = Date.now()) {
  const waiting = incomingPositions(view.deliveries).waiting;
  const replies = sent.flatMap(c => {
    if (!view.user || c.owner !== view.user.id || c.shareId) return [];
    const unread = positionResults(c).responses.filter(r => !r.reply.read && r.reply.playerId !== view.user?.id);
    if (!unread.length) return [];
    const recentCount = unread.filter(({reply}) =>
      typeof reply.at === "number" && reply.at > 0 && reply.at <= now &&
      now - reply.at <= HOME_RESPONSE_WINDOW_MS,
    ).length;
    return [{ challenge: c, count: unread.length, recentCount, recent: unread[0].person,
      at: unread[0].reply.at ?? 0 }];
  }).sort((a,b) => b.at - a.at || a.challenge.token.localeCompare(b.challenge.token));
  const recentResponseCount = replies.reduce((n,r) => n+r.recentCount,0);
  return { waiting, replies, recentResponseCount };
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

/** A prepared position is not a completed share. Resume it instead of
 * sending first-time creators through import again. */
export function firstShareStep(sent: ChallengeView[], gameCount: number, played: boolean) {
  const ready=sent[0]&&!unavailable(sent[0])&&!sent[0].publicListed&&positionResults(sent[0]).notShared?sent[0]:undefined;
  if(ready) return {kind:"resume",title:"Your position is ready.",description:ready.question,href:"/create/share?token="+encodeURIComponent(ready.token),action:"Finish sharing"} as const;
  if(sent.some(c=>!positionResults(c).notShared||c.publicListed)) return {kind:"caught-up",title:"You’re caught up.",description:"Find another moment from your games, or play one from the community.",href:"/games",action:"Send a position"} as const;
  if(gameCount>0) return {kind:"pick",title:played?"Your turn to share.":"Pick your first position.",description:"Choose an interesting moment in one of your imported games.",href:"/games",action:"Pick a game"} as const;
  return {kind:"import",title:played?"Your turn to share.":"Share your first position.",description:"Import a finished game from Chess.com or Lichess. A game link or PGN works too.",href:"/games",action:"Import a game"} as const;
}

/** Match means the recorded human move, not an assertion of engine correctness. */
export function responseReward(c: ChallengeView) {
  const {responses,matched}=positionResults(c);
  const n=responses.length;
  if(!n)return "Waiting for responses";
  if(n===1)return matched ? "Same move as you!" : "They found a different idea";
  return n+" played · "+(matched===n?"Everyone matched your move":matched===0?"No one matched your move":matched+" matched your move");
}

/** All viewer-scoped deliveries, even when no legacy conversation exists.
 * Public discovery cards are not deliveries. A played attempt wins over duplicate
 * destinations; a revoked invitation cannot inflate the action count. */
export function incomingPositions(deliveries: SocialView["deliveries"]) {
  const unique=new Map<string,SocialView["deliveries"][number]>();
  for(const d of [...deliveries].sort((a,b)=>b.at-a.at)){
    if(d.owner||d.dismissed||(!d.played&&(!d.available||d.audience==="Public link")))continue;
    const prior=unique.get(d.challenge);
    if(!prior||(!prior.played&&d.played))unique.set(d.challenge,d);
  }
  const entries=[...unique.values()];
  return {waiting:entries.filter(d=>!d.played),played:entries.filter(d=>d.played)};
}

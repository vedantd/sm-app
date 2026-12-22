import type { Reply } from "./mock-data";
import type { ChallengeView, PositionDestination } from "./social-types";
import { lineSummary } from "./line-results";

/** A shareable summary is always scoped to an existing link, not all private
 * and public attempts combined. Public counts use first-submission attribution. */
export function linkReplies(c:ChallengeView,d:PositionDestination):Reply[]{
  if(d.linkScope==="public")return c.replies.filter(r=>r.publicAttempt===true);
  const ids=new Set(d.recipients.filter(r=>r.status==="responded").map(r=>r.person.id));
  return c.replies.filter(r=>ids.has(r.playerId));
}
export function outcomeSummary(replies:Reply[],engine:boolean){
  const total=replies.length;
  const distinct=new Set(replies.map(r=>r.uci)).size;
  const metrics=[{label:"Attempts",value:total},{label:"Different first moves",value:distinct}];
  if(engine){
    const strong=replies.filter(r=>lineSummary(r).sound).length;
    const incomplete=replies.filter(r=>!r.lineComplete).length;
    metrics.push({label:"Strong continuations",value:strong},{label:"Incomplete lines",value:incomplete});
  }
  return metrics;
}

/** Counts only replies already scoped to the chosen destination. Never includes the move itself. */
export function matchingReplies(replies: Reply[], answerUci: string) {
  return replies.filter(r => r.uci === answerUci).length;
}

/** Mirror the server's optional soft clock evidence. No eligibility changes. */
import type { Chess } from "chess.js";

export const MAX_CLOCK_BONUS = 8;

export function simpleControl(value: string | undefined) {
  const match = /^(\d{1,5})(?:\+(\d{1,3}))?$/.exec(value ?? "");
  if (!match) return undefined;
  const base=Number(match[1]), increment=Number(match[2] ?? 0);
  return base >= 60 && base <= 7200 && increment <= 60 && base + 40*increment >= 180
    ? {base,increment} : undefined;
}

export function clockBonus(before: number | undefined, after: number | undefined, increment: number) {
  if (before === undefined || after === undefined || !Number.isFinite(before) || !Number.isFinite(after) ||
      before < 15 || after < 5) return 0;
  const think=before+increment-after;
  if (think < 5 || think > before+increment) return 0;
  return Math.round(Math.min(MAX_CLOCK_BONUS,Math.max(0,(think/(before+increment)-0.10)*40))*10)/10;
}

function parseClock(comment: string | undefined) {
  const match = /\[%clk\s+(\d{1,5}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\s*\]/.exec(comment ?? "");
  if (!match) return undefined;
  const h=Number(match[1]), m=Number(match[2]), s=Number(match[3]);
  if (m >= 60 || s >= 60) return undefined;
  return 3600*h+60*m+s;
}

export function clockBoosts(chess: Chess, ownerEvidence?: number[]) {
  const history=chess.history({verbose:true});
  // Hosted owner detail can provide a sanitized array aligned to the replay.
  // Never trust arbitrary client-provided scores outside the bounded range.
  if (ownerEvidence?.length === history.length && ownerEvidence.every(n=>Number.isFinite(n) && n>=0 && n<=MAX_CLOCK_BONUS))
    return ownerEvidence;
  const control=simpleControl(chess.getHeaders().TimeControl);
  if (!control) return history.map(()=>0);
  const comments=new Map(chess.getComments().map(c=>[c.fen,c.comment]));
  const previous: { w?: number; b?: number }={};
  return history.map((move,i)=>{
    let current=parseClock(comments.get(move.after));
    if (current !== undefined && current > control.base+control.increment*(Math.floor(i/2)+1)+1) current=undefined;
    const bonus=clockBonus(previous[move.color],current,control.increment);
    previous[move.color]=current;
    return bonus;
  });
}

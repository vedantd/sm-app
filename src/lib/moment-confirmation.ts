import type { Moment } from "./chess-utils";
import type { PositionEval } from "./mock-data";
import { confirmSuggestion, type Suggestion } from "./moments";

/** Never expose a quick candidate, including when verification errors. */
export async function verifyQuickMoment(quick:Suggestion | undefined, moves:Moment[], analyze:(fen:string)=>Promise<PositionEval>):Promise<{suggestions:Suggestion[];verificationFailed?:boolean}> {
  if (!quick) return {suggestions:[]};
  try {
    const move=moves[quick.index];
    const full=await analyze(move.before);
    const confirmed=confirmSuggestion(quick,move,full,moves[quick.index-1]);
    return {suggestions:confirmed?[confirmed]:[]};
  } catch {
    return {suggestions:[],verificationFailed:true};
  }
}

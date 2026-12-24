import { readGame } from "./chess-utils";
import { isPositiveHighlight } from "./moments";
import type { Game, Draft } from "./mock-data";
import type { RecommendedMoment } from "./moment-recommendation-cache";

/** Trust the owner's imported game for the answer, not a URL or engine line.
 * A stale/mismatched suggestion falls back to manual selection. */
export function highlightDraft(game: Game, moment: RecommendedMoment): Draft | null {
  if (game.id !== moment.gameId || game.result === "LOST" || !isPositiveHighlight(moment)) return null;
  try {
    const move = readGame(game.pgn).moves[moment.index];
    const side = game.side === "white" ? "w" : "b";
    if (!move || move.color !== side || moment.side !== side ||
        move.before !== moment.fen || move.san !== moment.playedSan) return null;
    // Avoid giving away the tactic in the prompt. The creator can customize.
    return {game, plyIndex: move.index, question: "What would you play?", note: "", includeLink:false,
      challengeMode:"move", intendedLine:[], suggested:{question:moment.question,note:moment.note}};
  } catch {return null;}
}

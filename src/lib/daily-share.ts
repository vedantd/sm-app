import type { PuzzleDetail } from "./community-puzzles";

/** Explicit allowlist: no move notation, solution, identity, or board state. */
export function dailyShareText(puzzle: PuzzleDetail): string {
  const title="SameMove"+(puzzle.dailyNumber?" #"+puzzle.dailyNumber:" · Community position");
  const outcome=puzzle.matches?"🟩 Found the puzzle move":"🟨 Played a different move";
  const mine=puzzle.community?.moves.find(m=>m.uci===puzzle.attempt?.uci)?.count??0;
  const total=puzzle.community?.total??0;
  const comparison=total>1&&mine>0? "Joined "+Math.round(100*mine/total)+"% of "+total+" players":"";
  const week=puzzle.habit?.week;
  const grid=week?.map(d=>d.played?"🟩":"⬜").join("");
  return [title,outcome,comparison,grid?grid+"  "+puzzle.habit!.streak+"-day streak":"", "What would you play?"].filter(Boolean).join("\n");
}

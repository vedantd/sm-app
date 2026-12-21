import type { LiveEval, LiveLine } from "./engine";
import { winChance } from "./grading";
import type { Reply } from "./mock-data";

export type ReviewTone = "good" | "warn" | "bad" | "neutral";
export type MoveReview = { label: string; tone: ReviewTone; score: number; sound: boolean };

/** Review scores are always from the original mover's perspective. A large
 * swing in winning chances matters more than a tiny change in centipawns. */
export function moverScore(score: number, side: "w" | "b") {
  return side === "w" ? score : -score;
}

export function assessMove(line: LiveLine, best: LiveLine, side: "w" | "b"): MoveReview {
  const score = moverScore(line.score, side), reference = moverScore(best.score, side);
  if (line.uci === best.uci) return { label: "Preferred", tone: "good", score, sound: true };
  // Don't use a saturated win-chance curve to equate a found mate and a
  // non-mating line, or a defendable position and a forced loss.
  const lostMate = reference >= 9000 && score < 9000;
  const allowsMate = reference > -9000 && score <= -9000;
  if (allowsMate) return { label: "Allows mate", tone: "bad", score, sound: false };
  if (lostMate) return { label: "Mate not found", tone: "warn", score, sound: false };
  const drop = Math.max(0, winChance(reference) - winChance(score));
  if (drop < 5) return { label: "Sound alternative", tone: "good", score, sound: true };
  if (drop < 10) return { label: "Playable but weaker", tone: "warn", score, sound: false };
  return { label: "Missed opportunity", tone: "bad", score, sound: false };
}

/** A focused search includes the root's preferred move and both played moves.
 * Never compare scores from different search snapshots or treat absence from
 * MultiPV as a weak move. */
export function comparisonCandidates(root: LiveEval | undefined, moves: string[]): string[] {
  if (!root?.done || !root.lines.length) return [];
  const wanted = [...new Set(moves)];
  return wanted.every(uci => root.lines.some(l => l.uci === uci)) ? [] : [...new Set([root.lines[0].uci, ...wanted])];
}

export function comparedMoves(root: LiveEval | undefined, focused: LiveEval | undefined, candidates: string[], side: "w" | "b"): Record<string, MoveReview> {
  const source = candidates.length ? focused : root;
  if (!source?.done || !source.lines.length || (candidates.length && candidates.some(uci => !source.lines.some(l => l.uci === uci)))) return {};
  const best = source.lines[0];
  return Object.fromEntries(source.lines.map(line => {
    const assessment = assessMove(line, best, side);
    return [line.uci, candidates.length && line.uci === best.uci ? { ...assessment, label: "Top compared move" } : assessment];
  }));
}

export function compareIdeas(yours: MoveReview | undefined, theirs: MoveReview | undefined, same: boolean): string | undefined {
  if (same) return "You chose the same first move.";
  if (!yours || !theirs) return;
  if (yours.sound && theirs.sound) return "Both first moves hold up in this search.";
  const a = yours.score, b = theirs.score;
  // A difference of a few centipawns is not a meaningful winner. Preserve
  // forced-mate distinctions even when centipawn-based chances saturate.
  const mateDifference = (a >= 9000) !== (b >= 9000) || (a <= -9000) !== (b <= -9000);
  if (!mateDifference && Math.abs(winChance(a) - winChance(b)) < 5) return "The first moves have similar engine estimates.";
  return a > b ? "Your first move scores higher in this search." : "Their first move scores higher in this search.";
}

/** Point to the first assessed weaker choice, not an opponent move or a
 * missing grade. The index is the position immediately BEFORE that ply. */
export function turningPoint(reply: Reply) {
  let playerMove = 0;
  for (const [index, move] of (reply.line ?? []).entries()) {
    if (move.by !== "player") continue;
    playerMove++;
    if (move.grade === "inaccuracy" || move.grade === "mistake") return { index, playerMove, move };
  }
}

export function differentContinuation(a: Reply, b: Reply) {
  return a.uci === b.uci && !!a.line && !!b.line && a.line.some((m, i) => i > 0 && b.line![i] && m.uci !== b.line![i].uci);
}

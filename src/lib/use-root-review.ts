"use client";

import { useLiveEval } from "./use-live-eval";
import { comparedMoves, comparisonCandidates } from "./position-review";

/** Keep root recommendations independent of replay cursor. If a submitted move
 * is missing from the unrestricted top 3, compare it and the preferred move in
 * a separate, bounded root search with both played moves. */
export function useRootReview(fen: string, side: "w" | "b", mine: string, other: string) {
  const root = useLiveEval(fen);
  const candidates = comparisonCandidates(root.evaluation, [mine, other]);
  const focused = useLiveEval(fen, candidates.length > 0, candidates);
  const compared = comparedMoves(root.evaluation, focused.evaluation, candidates, side);
  const pending = !root.failed && (!root.evaluation?.done || (candidates.length > 0 && !focused.evaluation?.done && !focused.failed));
  return {root, focused, candidates, compared, pending};
}

/**
 * Heuristics that pick which of a player's own moves are worth sharing, and
 * suggest a question + comment for each. Pure and engine-free: it consumes
 * evals computed by lib/engine.ts (see lib/use-moments.ts for the wiring).
 *
 * Tags follow common engine-review conventions (Lichess / chess.com style):
 * missed/found mate, missed win, blunder, mistake, sacrifice (best move that
 * leaves a piece hanging), only move (best move >=15 win-chance points ahead
 * of the 2nd best) and punish (they blundered, you had a big edge).
 * Rules are checked in priority order; results are ranked by `impact`.
 */
import { Chess, type PieceSymbol, type Square } from "chess.js";
import type { Moment } from "./chess-utils";
import { scoreOf, winChance } from "./grading";
import type { MoveEval, PositionEval } from "./mock-data";

export type MomentTag =
  | "missedMate"
  | "foundMate"
  | "missedWin"
  | "blunder"
  | "mistake"
  | "sacrifice"
  | "onlyMove"
  | "punish";
export type Suggestion = {
  index: number;
  tag: MomentTag;
  impact: number;
  question: string;
  note: string;
  /** Mover-relative scores from the quick scan: best available, after the move played. */
  best: number;
  played: number;
  bestSan?: string;
  reason?: string;
};
type Score = { cp?: number; mate?: number };

export const tagStyle: Record<
  MomentTag,
  { label: string; glyph: string; color: string }
> = {
  missedMate: { label: "Missed mate", glyph: "#", color: "#ca3431" },
  foundMate: { label: "Found mate", glyph: "#", color: "#5fb846" },
  missedWin: { label: "Missed win", glyph: "??", color: "#ca3431" },
  blunder: { label: "Blunder", glyph: "??", color: "#ca3431" },
  mistake: { label: "Mistake", glyph: "?", color: "#e58f2a" },
  sacrifice: { label: "Possible sacrifice", glyph: "!?", color: "#26c2a3" },
  onlyMove: { label: "Standout move", glyph: "!", color: "#5c8bd6" },
  punish: { label: "Punish it", glyph: "★", color: "#5fb846" },
};

const values: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};
/** A piece left where the opponent can win it, without having taken as much. */
export function isSacrifice(m: Pick<Moment, "before" | "uci">) {
  const chess = new Chess(m.before);
  const move = chess.move({
    from: m.uci.slice(0, 2),
    to: m.uci.slice(2, 4),
    promotion: m.uci[4],
  });
  const worth = values[move.promotion ?? move.piece];
  if (worth < 3 || (move.captured && values[move.captured] >= worth))
    return false;
  const to = move.to as Square;
  const them = move.color === "w" ? "b" : "w";
  const attackers = chess.attackers(to, them);
  if (!attackers.length) return false;
  const defended = chess.attackers(to, move.color).length > 0;
  const cheapest = Math.min(
    ...attackers.map((s) => values[chess.get(s)!.type] || 99),
  );
  return !defended || cheapest < worth;
}

const copy: Record<
  MomentTag,
  (san: string, found: boolean) => { question: string; note: string }
> = {
  missedMate: (san) => ({
    question: "There’s a mate here. Find it.",
    note: `I played ${san}.`,
  }),
  foundMate: (san) => ({
    question: "Mate is on the board. Find it.",
    note: `I played ${san}.`,
  }),
  missedWin: (san) => ({
    question: "I was winning here. What’s the move?",
    note: `I played ${san}.`,
  }),
  blunder: (san) => ({
    question: "I blundered here. What should I have played?",
    note: `I played ${san}.`,
  }),
  mistake: (san) => ({
    question: "What did I miss?",
    note: `I played ${san}.`,
  }),
  sacrifice: (san) => ({
    question: "I sacked here. Would you?",
    note: `${san}! The engine approves.`,
  }),
  onlyMove: (san) => ({
    question: "What move holds up here?",
    note: `I played ${san}.`,
  }),
  punish: (san, found) => ({
    question: "They just blundered. Punish it.",
    note: found ? `I played ${san}. Did you?` : `I played ${san}.`,
  }),
};

/**
 * Shareable moments among the player's own moves, strongest first.
 * `evals[i]` is the White-relative score of the position before ply i
 * (so it has one more entry than `moves`); `tops` holds the engine's two
 * best moves, mover-relative, for positions where the player moved.
 */
export function suggestMoments(
  moves: Moment[],
  side: "w" | "b",
  evals: Score[],
  tops: Map<number, MoveEval[]>,
  limit = 3,
): Suggestion[] {
  const out: Suggestion[] = [];
  for (const m of moves) {
    if (m.color !== side || evals[m.index + 1] === undefined) continue;
    const sign = side === "w" ? 1 : -1;
    const before = sign * scoreOf(evals[m.index]);
    const after = sign * scoreOf(evals[m.index + 1]);
    const prev =
      m.index > 0 ? sign * scoreOf(evals[m.index - 1]) : before;
    const top = tops.get(m.index) ?? [];
    const best = top[0] ? scoreOf(top[0]) : before;
    const drop = Math.max(0, winChance(best) - winChance(after));
    const engineMove = top[0]?.uci === m.uci;
    const playedBest = engineMove || (!!top[0] && drop < 2);
    const gap = top[1] ? winChance(best) - winChance(scoreOf(top[1])) : 0;
    let tag: MomentTag | undefined,
      impact = 0;
    if (top[0]?.mate !== undefined && top[0].mate > 0 && after < 9000) {
      tag = "missedMate";
      impact = 60 + drop;
    } else if (best >= 300 && after <= 100) {
      tag = "missedWin";
      impact = 15 + drop;
    } else if (drop >= 20) {
      tag = "blunder";
      impact = 10 + drop;
    } else if (engineMove && top[0].mate !== undefined && top[0].mate > 0) {
      tag = "foundMate";
      impact = 35 + 10 / top[0].mate;
    } else if (engineMove && isSacrifice(m)) {
      tag = "sacrifice";
      impact = 45;
    } else if (engineMove && gap >= 15) {
      tag = "onlyMove";
      impact = 30 + gap / 2;
    } else if (prev <= 50 && best >= 200) {
      tag = "punish";
      impact = 25 + (playedBest ? 5 : 0);
    } else if (drop >= 10) {
      tag = "mistake";
      impact = drop;
    }
    if (tag)
      out.push({
        index: m.index,
        tag,
        impact: Math.round(impact * 10) / 10,
        ...copy[tag](m.san, playedBest),
        best,
        played: after,
        bestSan: top[0]?.san,
      });
  }
  return out.sort((a, b) => b.impact - a.impact).slice(0, limit);
}

/** Tags judged by a material rule rather than measured by the engine. */
export const heuristicTags = new Set<MomentTag>(["sacrifice"]);

/** A neutral prompt for a moment whose tag the deeper check didn't confirm. */
export const neutralPrompt = { question: "What would you play?", note: "" };

/**
 * Re-checks a quick-scan tag against a full analysis of the position before
 * the move (every legal move scored). False when the deeper search disagrees.
 */
export function confirmMoment(
  tag: MomentTag,
  m: Pick<Moment, "before" | "uci">,
  e: PositionEval,
) {
  const played = e.moves.find((x) => x.uci === m.uci);
  if (!played || !e.moves.length) return false;
  const best = scoreOf(e.moves[0]),
    after = scoreOf(played);
  const drop = Math.max(0, winChance(best) - winChance(after));
  const second = e.moves[1] ? scoreOf(e.moves[1]) : undefined;
  const gap = second === undefined ? 0 : winChance(best) - winChance(second);
  const isBest = played.uci === e.best || drop < 2;
  switch (tag) {
    case "missedMate":
      return e.moves[0].mate !== undefined && e.moves[0].mate > 0 && after < 9000;
    case "foundMate":
      return isBest && played.mate !== undefined && played.mate > 0;
    case "missedWin":
      return best >= 300 && after <= 100;
    case "blunder":
      return drop >= 20;
    case "mistake":
      return drop >= 10;
    case "sacrifice":
      return isBest && isSacrifice(m);
    case "onlyMove":
      return isBest && gap >= 15;
    case "punish":
      return best >= 200;
  }
}

/** Explain the value of comparing moves without implying a shallow search is exact. */
export function whyShare(s: Suggestion) {
  if (s.reason) return s.reason;
  switch (s.tag) {
    case "foundMate": return "A mating opportunity you spotted. See if friends find it too.";
    case "missedMate": return "The quick search found a mating opportunity you may have missed.";
    case "missedWin": return "A possible turning point: another move may keep a winning position.";
    case "blunder": return "The evaluation shifts substantially here. Compare what your friends choose.";
    case "mistake": return "A decision where another move may keep more of your advantage.";
    case "sacrifice": return "A piece may be left en prise, but the search still likes the move.";
    case "onlyMove": return "The top choice stands out from the alternatives in this search.";
    case "punish": return "Your opponent may have left an opportunity for a strong reply.";
  }
}

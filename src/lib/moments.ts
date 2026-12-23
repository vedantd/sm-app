/**
 * Heuristics that pick which of a player's own moves are worth sharing, and
 * suggest a question + comment for each. Pure and engine-free: it consumes
 * evals computed by lib/engine.ts (see lib/use-moments.ts for the wiring).
 *
 * Tags follow common engine-review conventions (Lichess / chess.com style):
 * The active selection gates mirror the server: missed/found mate, major
 * turning points, material offers, standout moves and tempting alternatives.
 * Historical tags remain readable but weak generic mistakes and automatic
 * "punish" tags are no longer emitted. Results are ranked by decision quality.
 */
import { classifyMove, temptingCapture } from "./moment-quality";
import { motifFor, type MomentMotif } from "./moment-presentation";
import { Chess, type Square } from "chess.js";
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
  bestUci?: string;
  motif?: MomentMotif;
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

const sacrificeKinds = ["sacrifice", "exchangeSacrifice"];
const tacticalKinds = [...sacrificeKinds, "checkFork", "quietFork", "mateThreat", "removalOfDefender", "underpromotion", "skewer", "intermezzo", "provisionalIntermezzo"];
const distractorKinds = [...tacticalKinds, "quiet"];

/** A material offer backed by a bounded legal-exchange estimate. */
export function isSacrifice(m: Pick<Moment, "before" | "uci">) {
  return sacrificeKinds.includes(classifyMove(m.before, m.uci).kind);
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

/** Same precision-first gate as the server; never fill a per-game quota. */
export function shareable(
  tag: MomentTag, kind: string, mate: number | undefined, secondMate: number | undefined,
  gap: number, drop: number, distractor: boolean,
): boolean {
  const tactical = tacticalKinds.includes(kind);
  switch (tag) {
    case "foundMate":
    case "missedMate":
      return mate !== undefined && mate >= 2 && mate <= 3 &&
        !(secondMate !== undefined && secondMate > 0 && secondMate <= 3) &&
        (tag === "foundMate" || drop >= 22);
    case "sacrifice":
      return gap >= 18;
    case "onlyMove":
      return (tactical && gap >= 18) || (distractor && gap >= 24) ||
        (kind === "recaptureChoice" && gap >= 35);
    case "missedWin":
    case "blunder":
      return drop >= 35 && (tactical || (distractor && gap >= 24) ||
        (kind === "recaptureChoice" && gap >= 35));
    default:
      return false;
  }
}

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
  limit = 1,
  allowPartial = true,
): Suggestion[] {
  const out: EpisodeCandidate[] = [];
  for (const m of moves) {
    if (m.color !== side || evals[m.index + 1] === undefined) continue;
    const sign = side === "w" ? 1 : -1;
    const after = sign * scoreOf(evals[m.index + 1]);
    const top = tops.get(m.index) ?? [];
    if (!top[0]) continue;
    const best = scoreOf(top[0]);
    // Prefer same-position scores when the played move is in the MultiPV.
    const playedLine = top.find(x => x.uci === m.uci);
    const playedScore = playedLine ? scoreOf(playedLine) : after;
    // A post-move mate score is White-relative and excludes the move just
    // played. Translate it back to the root; a delivered mate is mate in one.
    const afterMate = sign * (evals[m.index + 1].mate ?? 0);
    const playedMate = playedLine ? playedLine.mate :
      m.san.endsWith("#") ? 1 : afterMate > 0 ? afterMate + 1 : undefined;
    const drop = Math.max(0, winChance(best) - winChance(playedScore));
    const engineMove = top[0]?.uci === m.uci;
    const playedBest = engineMove || (!!top[0] && drop < 2);
    const gap = top[1] ? winChance(best) - winChance(scoreOf(top[1])) : 0;
    let tag: MomentTag | undefined,
      impact = 0;
    if (top[0]?.mate !== undefined && top[0].mate > 0 && top[0].mate <= 3 && !(playedMate !== undefined && playedMate > 0)) {
      tag = "missedMate";
      impact = 90 + drop;
    } else if (top[0].mate !== undefined && top[0].mate > 0 && top[0].mate <= 3 && playedMate !== undefined && playedMate > 0 && playedMate <= 3) {
      tag = "foundMate";
      impact = 80 + top[0].mate;
    } else if (!engineMove && drop >= 25 && best >= -50 && playedScore < 250) {
      tag = best >= 250 && playedScore <= 100 ? "missedWin" : "blunder";
      impact = 45 + drop;
    } else if (engineMove && gap >= 22 && best >= -150 && best <= 400) {
      tag = "onlyMove";
      impact = 45 + gap;
    }
    // Skip the board work for positions without candidate-level evidence.
    if (!tag && !(engineMove && best >= -100 && gap >= 8)) continue;
    const quality = classifyMove(m.before, top[0].uci, moves[m.index - 1], top[0].mate, top[0].pv, allowPartial);
    if (quality.routine) continue;
    if (!tag && engineMove && top[0].mate === undefined && best > 400 && top[1] &&
        scoreOf(top[1]) <= 100 && gap >= 35 && tacticalKinds.includes(quality.kind) &&
        !sacrificeKinds.includes(quality.kind)) {
      tag = "onlyMove";
      impact = 45 + gap;
    }
    if (sacrificeKinds.includes(quality.kind) && engineMove && best >= -100 && (gap >= 8 || tag === "onlyMove") &&
        (!tag || tag === "onlyMove")) {
      tag = "sacrifice";
      impact = 68 + Math.min(gap, 25);
    }
    const distractor = distractorKinds.includes(quality.kind) && gap >= 12 &&
      temptingCapture(m.before, top[1]?.uci, moves[m.index - 1]);
    if ((!tag || tag === "onlyMove") && engineMove && best >= -100 && distractor) {
      tag = "onlyMove";
      impact = 45 + gap;
    }
    if (tag === "onlyMove" && m.number <= 2 && quality.kind === "quiet") continue;
    if (tag && shareable(tag, quality.kind, top[0].mate, top[1]?.mate, gap, drop, distractor))
      out.push({
        index: m.index,
        tag,
        impact: Math.round((impact + quality.bonus + (distractor ? 10 : 0) + (m.clockBoost ?? 0)) * 10) / 10,
        ...copy[tag](m.san, playedBest),
        best,
        played: playedScore,
        bestSan: top[0]?.san,
        bestUci: top[0].uci,
        motif: motifFor(quality.kind, new Chess(m.before).get(top[0].uci.slice(0,2) as Square)?.type),
        kind: quality.kind,
        pv: top[0].pv ?? [],
        playedBest: engineMove,
      });
  }
  return rankEpisodes(out, moves).slice(0, Math.min(1, Math.max(0, limit)));
}

type EpisodeCandidate = Suggestion & { kind: string; pv: string[]; playedBest: boolean };

/** Mirror the backend: link only evidence-backed setup and mating execution. */
export function rankEpisodes(candidates: EpisodeCandidate[], moves: Moment[]): Suggestion[] {
  const groups: EpisodeCandidate[][] = [];
  for (const candidate of [...candidates].sort((a,b)=>a.index-b.index)) {
    const target = candidate.tag === "foundMate" && candidate.playedBest
      ? groups.find(group => group.some(earlier => {
        const distance = candidate.index-earlier.index;
        const setup = ["sacrifice","onlyMove"].includes(earlier.tag) && tacticalKinds.includes(earlier.kind);
        if (![2,4].includes(distance) || !(setup || earlier.tag === "foundMate") || !earlier.playedBest) return false;
        const actual = moves.slice(earlier.index,candidate.index+1);
        const followsPV = actual.length === distance+1 && actual.every((m,i)=>earlier.pv[i]===m.uci);
        const acceptsOffer = distance === 2 && earlier.tag === "sacrifice" && sacrificeKinds.includes(earlier.kind)
          && actual.length === 3 && actual[1].to === actual[0].to;
        return followsPV || acceptsOffer;
      })) : undefined;
    if (target) target.push(candidate);
    else groups.push([candidate]);
  }
  const impact = (group: EpisodeCandidate[]) => Math.max(...group.map(c=>c.impact));
  return groups.sort((a,b)=>impact(b)-impact(a)||a[0].index-b[0].index)
    .map(group=>{
      const {index,tag,question,note,best,played,bestSan,bestUci,reason,motif}=group[0];
      return {index,tag,question,note,best,played,bestSan,bestUci,reason,motif,impact:impact(group)};
    });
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
  previous?: Pick<Moment, "before" | "uci">,
) {
  const played = e.moves.find((x) => x.uci === m.uci);
  if (!played || !e.moves.length) return false;
  const quality = classifyMove(m.before, e.moves[0].uci, previous, e.moves[0].mate, e.moves[0].pv);
  if (quality.routine) return false;
  const best = scoreOf(e.moves[0]),
    after = scoreOf(played);
  const drop = Math.max(0, winChance(best) - winChance(after));
  const second = e.moves[1] ? scoreOf(e.moves[1]) : undefined;
  const gap = second === undefined ? 0 : winChance(best) - winChance(second);
  const isBest = played.uci === e.best || drop < 2;
  const distractor = distractorKinds.includes(quality.kind) && gap >= 12 &&
    temptingCapture(m.before, e.moves[1]?.uci, previous);
  if (!shareable(tag, quality.kind, e.moves[0].mate, e.moves[1]?.mate, gap, drop, distractor)) return false;
  switch (tag) {
    case "missedMate":
      return e.moves[0].mate !== undefined && e.moves[0].mate > 0 && e.moves[0].mate <= 3 && after < 9000;
    case "foundMate":
      return played.mate !== undefined && played.mate > 0 && played.mate <= 3;
    case "missedWin":
      return best >= 250 && after <= 100 && drop >= 25;
    case "blunder":
      return drop >= 25 && best >= -50 && after < 250;
    case "mistake":
      return drop >= 10;
    case "sacrifice":
      return isBest && best >= -100 && gap >= 8 && sacrificeKinds.includes(quality.kind);
    case "onlyMove":
      return isBest && ((played.uci === e.moves[0].uci && e.moves[0].mate === undefined && best > 400 && second !== undefined && second <= 100 && gap >= 35 && tacticalKinds.includes(quality.kind) && !sacrificeKinds.includes(quality.kind)) || (gap >= 22 && best >= -150 && best <= 400) || (gap >= 12 && best >= -100 &&
        distractorKinds.includes(quality.kind) && temptingCapture(m.before,e.moves[1]?.uci,previous))) &&
        !(Number(m.before.split(" ")[5]) <= 2 && quality.kind === "quiet");
    case "punish":
      return best >= 200;
  }
}

/** Reclassify using deep evidence, requiring the same exact root solution. */
export function confirmSuggestion(s: Suggestion, m: Moment, e: PositionEval, previous?: Moment): Suggestion | undefined {
  if (!s.bestUci || e.moves[0]?.uci !== s.bestUci || !e.moves.some(x=>x.uci===m.uci)) return;
  const local = previous ? [{...previous,index:0},{...m,index:1}] : [{...m,index:0}];
  const index = local.length-1;
  const deep = suggestMoments(local,m.color,Array.from({length:local.length+1},()=>({cp:0})),
    new Map([[index,e.moves]]),1,false)[0];
  return deep ? {...deep,index:m.index} : undefined;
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

/**
 * Pure (no engine, no DOM) move grading and reveal verdicts. Safe to import on
 * both server and client.
 *
 * Grading: a move's label comes from how much *winning chance* it gives up
 * versus the engine's best move, using Lichess's win-chance curve (see
 * winChance). Mates are mapped to +/-10000 so they outrank any centipawn score.
 *
 * Spoiler rule: the server only sends grades for moves actually played, and
 * only to viewers who already posted their own move (see replyView in
 * lib/server/social.ts). evaluationFor() enforces "only the moves asked for".
 *
 * verdict() turns the graded moves into the reveal headline and snarky line.
 */
import type { EngineLine } from "./engine";
import type { GameEval, PositionEval } from "./mock-data";

export type GradeLabel =
  | "best"
  | "great"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "blunder";
export type Grade = {
  uci: string;
  san: string;
  label: GradeLabel;
  /** Mover's score in centipawns (mates mapped to ±10000). */
  score: number;
  /** Winning chance given up versus the engine's move, in percentage points. */
  drop: number;
};
export type Evaluation = {
  engine: string;
  depth: number;
  best: string;
  bestSan: string;
  bestScore: number;
  grades: Record<string, Grade>;
  game?: GameEval;
  /** Other moves within the "great" margin of the best, best first (max 2). */
  alternatives?: { uci: string; san: string; score: number }[];
  /** The runner-up gives up at least ONLY_MOVE_DROP points of winning chance. */
  onlyMove?: boolean;
  legalCount?: number;
  /** The engine's line starting with `best`, once computed. */
  line?: EngineLine;
};
const ONLY_MOVE_DROP = 10;
const FOUND_DROP = 2;

export const gradeText: Record<GradeLabel, string> = {
  best: "Best move",
  great: "Great",
  good: "Good",
  inaccuracy: "Inaccuracy",
  mistake: "Mistake",
  blunder: "Blunder",
};
/** chess.com-style glyph and colour per label. */
export const gradeStyle: Record<GradeLabel, { glyph: string; color: string }> =
  {
    best: { glyph: "★", color: "#5fb846" },
    great: { glyph: "!", color: "#5c8bd6" },
    good: { glyph: "✓", color: "#95b776" },
    inaccuracy: { glyph: "?!", color: "#f7c045" },
    mistake: { glyph: "?", color: "#e58f2a" },
    blunder: { glyph: "??", color: "#ca3431" },
  };
export const found = (g?: Grade) => g?.label === "best" || g?.label === "great";
export const bad = (g?: Grade) =>
  g?.label === "mistake" || g?.label === "blunder";

/** Centipawns with mate mapped to a large, distance-aware value. */
export function scoreOf(s: { cp?: number; mate?: number }) {
  if (s.mate !== undefined)
    return s.mate > 0 ? 10000 - s.mate * 10 : -10000 - s.mate * 10;
  return s.cp ?? 0;
}
/** Lichess's winning-chance model, 0 to 100. */
export function winChance(cp: number) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export function gradeMove(e: PositionEval, uci: string): Grade | undefined {
  const move = e.moves.find((m) => m.uci === uci);
  if (!move || !e.moves.length) return;
  const best = scoreOf(e.moves[0]),
    score = scoreOf(move);
  const drop = Math.max(0, winChance(best) - winChance(score));
  const label: GradeLabel =
    uci === e.best || score >= best
      ? "best"
      : drop < 2
        ? "great"
        : drop < 5
          ? "good"
          : drop < 10
            ? "inaccuracy"
            : drop < 20
              ? "mistake"
              : "blunder";
  return { uci, san: move.san, label, score, drop: Math.round(drop * 10) / 10 };
}
/** Grades only for the given moves, so a view never carries the full list. */
export function evaluationFor(
  e: PositionEval,
  ucis: string[],
  game?: GameEval,
): Evaluation {
  const grades: Record<string, Grade> = {};
  for (const uci of ucis) {
    const g = gradeMove(e, uci);
    if (g) grades[uci] = g;
  }
  const best = e.moves.find((m) => m.uci === e.best) ?? e.moves[0];
  const top = winChance(scoreOf(best));
  const others = e.moves.filter((m) => m.uci !== best.uci);
  const drop = (m: { cp?: number; mate?: number }) =>
    Math.max(0, top - winChance(scoreOf(m)));
  return {
    engine: e.engine,
    depth: e.depth,
    best: best.uci,
    bestSan: best.san,
    bestScore: scoreOf(best),
    grades,
    game,
    alternatives: others
      .filter((m) => drop(m) < FOUND_DROP)
      .slice(0, 2)
      .map((m) => ({ uci: m.uci, san: m.san, score: scoreOf(m) })),
    onlyMove: others.length > 0 && others.every((m) => drop(m) >= ONLY_MOVE_DROP),
    legalCount: e.moves.length,
  };
}

/** Moves to mate from a mover-relative score, if it is a mate score. */
export function mateIn(score: number) {
  if (Math.abs(score) < 9000) return;
  return Math.max(1, Math.round((10000 - Math.abs(score)) / 10));
}

type LineSummary = {
  /** "Best move", "Mate in 2", "Best defence", "Only legal move". */
  title: string;
  tag?: "Only move";
  /** Shown under the line: how it ends or what follows. */
  note?: string;
};
/** Headline and footnote for the engine's line, from the mover's point of view. */
export function describeLine(e: Evaluation, line?: EngineLine): LineSummary {
  const n = mateIn(e.bestScore);
  const moves = line?.moves ?? [];
  const mover = moves[0]?.color;
  const shownMoverMoves = moves.filter((m) => m.color === mover).length;
  const note =
    line?.end === "draw"
      ? "The line ends in a draw."
      : n && e.bestScore > 0 && line && line.end !== "mate" && n > shownMoverMoves
        ? `Mate follows in ${n - shownMoverMoves} more move${n - shownMoverMoves === 1 ? "" : "s"}.`
        : undefined;
  if (e.legalCount === 1) return { title: "Only legal move", note };
  const tag = e.onlyMove ? ("Only move" as const) : undefined;
  if (n && e.bestScore > 0) return { title: `Mate in ${n}`, tag, note };
  if (n && e.bestScore < 0) {
    const side = mover === "b" ? "Black" : mover === "w" ? "White" : "The side to move";
    return {
      title: "Best defence",
      tag,
      note: note ?? `${side} is mated in ${n} with best play.`,
    };
  }
  return { title: "Best move", tag, note };
}

/** Why a move that isn't the engine's first choice still counts as found. */
export function foundNote(e: Evaluation, g?: Grade) {
  if (!g || g.uci === e.best || !found(g)) return;
  const n = mateIn(g.score);
  if (n && g.score > 0 && mateIn(e.bestScore))
    return `Found a mate too (mate in ${n})`;
  return "Found a good alternative";
}
/** Convert a mover-relative score to the standard White-relative convention.
 * Keep stored grades and win-chance comparisons mover-relative. */
export function whiteScore(score: number, mover: "w" | "b") {
  return mover === "w" ? score : -score;
}

/** "+1.2", "-0.4", "M3" from a centipawn score in the caller's perspective. */
export function formatScore(score: number) {
  if (Math.abs(score) >= 9000) {
    const n = Math.max(1, Math.round((10000 - Math.abs(score)) / 10));
    return (score > 0 ? "M" : "-M") + n;
  }
  return (score >= 0 ? "+" : "") + (score / 100).toFixed(1);
}

export type Participant = {
  id: string;
  handle: string;
  uci: string;
  sender?: boolean;
};
export type Verdict = {
  title: string;
  line: string;
  winners: string[];
  tone: "win" | "lose" | "even";
};
function pick<T>(options: T[], seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return options[Math.abs(h) % options.length];
}
function list(names: string[]) {
  return names.length <= 1
    ? names.join("")
    : names.slice(0, -1).join(", ") + " and " + names.at(-1);
}
/**
 * One friend's move against the sender's game move, phrased for the sender:
 * "did they fall for it, or see what I missed?" Tone is from the sender's side.
 */
export function senderVerdict(
  e: Evaluation,
  sender: { uci: string },
  friend: { handle: string; uci: string },
  seed: string,
): Verdict | undefined {
  const s = e.grades[sender.uci],
    f = e.grades[friend.uci];
  if (!s || !f) return;
  const at = "@" + friend.handle;
  const best = e.bestSan;
  const fText = gradeText[f.label].toLowerCase(),
    sText = gradeText[s.label].toLowerCase();
  const article = (t: string) => (/^[aeiou]/.test(t) ? "an " + t : "a " + t);
  if (friend.uci === sender.uci) {
    if (found(f))
      return {
        title: "Great minds.",
        line: `${at} played ${f.san} too, the engine's choice.`,
        winners: [],
        tone: "even",
      };
    return {
      title: `${at} fell for it too.`,
      line: pick(
        [
          `Same move as you: ${f.san}. ${best} was the move.`,
          `${f.san}, just like you. The engine wanted ${best}.`,
        ],
        seed + friend.handle,
      ),
      winners: [],
      tone: "even",
    };
  }
  if (found(f) && !found(s))
    return {
      title: `${at} found what you missed.`,
      line:
        f.uci === e.best
          ? `${f.san} is best. Your ${s.san} was ${article(sText)}.`
          : `${f.san} works too (${fText}). Your ${s.san} was ${article(sText)}.`,
      winners: [],
      tone: "lose",
    };
  if (found(s) && !found(f))
    return {
      title: `${at} missed it.`,
      line: pick(
        [
          `${f.san} is ${article(fText)}. You found ${s.san} over the board.`,
          `You saw ${s.san} in the game. ${at} went for ${f.san}.`,
        ],
        seed + friend.handle,
      ),
      winners: [],
      tone: "win",
    };
  if (found(s) && found(f))
    return {
      title: "You both found it.",
      line: `${at} played ${f.san}, you played ${s.san}. Both work.`,
      winners: [],
      tone: "even",
    };
  if (f.score > s.score + 30)
    return {
      title: `${at} did better.`,
      line: `${f.san} (${fText}) beats your ${s.san} (${sText}). ${best} was the move.`,
      winners: [],
      tone: "lose",
    };
  if (s.score > f.score + 30)
    return {
      title: `${at} did worse.`,
      line: `${f.san} (${fText}) against your ${s.san} (${sText}). Neither found ${best}.`,
      winners: [],
      tone: "win",
    };
  return {
    title: "Nobody found it.",
    line: `${at} played ${f.san}, you played ${s.san}. ${best} was the move.`,
    winners: [],
    tone: "even",
  };
}

/** Who found the correct move, phrased for the viewer. */
export function verdict(
  e: Evaluation,
  people: Participant[],
  viewer: string,
  seed: string,
): Verdict | undefined {
  const graded = people
    .map((p) => ({ ...p, grade: e.grades[p.uci] }))
    .filter((p) => p.grade);
  if (graded.length < 2) return;
  const name = (p: Participant) => (p.id === viewer ? "You" : "@" + p.handle);
  const lower = (p: Participant) => (p.id === viewer ? "you" : "@" + p.handle);
  const sender = graded.find((p) => p.sender);
  const friends = graded.filter((p) => !p.sender);
  const winners = graded.filter((p) => found(p.grade));
  const losers = graded.filter((p) => !found(p.grade));
  const meWon = winners.some((p) => p.id === viewer);
  const tone: Verdict["tone"] = !winners.length
    ? "even"
    : meWon
      ? "win"
      : "lose";
  const ids = winners.map((p) => p.id);
  const best = e.bestSan;
  if (!winners.length) {
    if (graded.every((p) => bad(p.grade)))
      return {
        title: "Nobody found it.",
        line: pick(
          [
            `${graded.length > 2 ? "You all" : "You both"} should improve. The engine wanted ${best}.`,
            `The board won this round. ${best} was hiding in plain sight.`,
            `Nobody saw it. The move was ${best}.`,
          ],
          seed + viewer,
        ),
        winners: [],
        tone,
      };
    const closest = [...graded].sort((a, b) => b.grade.score - a.grade.score)[0];
    return {
      title: "Close, but no.",
      line: `Nobody found ${best}. ${name(closest)} came closest with ${closest.grade.san}.`,
      winners: [],
      tone,
    };
  }
  if (!losers.length) {
    const same = graded.every((p) => p.uci === graded[0].uci);
    const everyone = graded.length > 2 ? "Everyone" : "You both";
    return {
      title: same ? "Great minds." : "All good moves.",
      line: same
        ? graded.length > 2
          ? `Everyone found ${graded[0].grade.san}. Tough crowd to trick.`
          : `You both found ${graded[0].grade.san}. Nobody's getting fooled today.`
        : `${everyone} found a strong move. The engine's top choice was ${best}.`,
      winners: ids,
      tone,
    };
  }
  const winnerNames = list(winners.map(name));
  if (sender && found(sender.grade) && !friends.some((p) => found(p.grade)))
    return {
      title: sender.id === viewer ? "You called it." : `${name(sender)} called it.`,
      line: pick(
        [
          `${best} was the move. ${list(friends.map(name))} missed it.`,
          `${name(sender)} knew. ${list(friends.map(lower))} didn't.`,
          `${name(sender)} found ${best} over the board. ${list(friends.map(name))} had all the time in the world and still didn't.`,
        ],
        seed + viewer,
      ),
      winners: ids,
      tone,
    };
  if (sender && !found(sender.grade)) {
    const title =
      winners.length === 1
        ? winners[0].id === viewer
          ? "You won."
          : `${name(winners[0])} won.`
        : `${winnerNames} won.`;
    const verb = winners.length === 1 && winners[0].id !== viewer ? "finds" : "find";
    const line = bad(sender.grade)
      ? pick(
          [
            `${name(sender)} played ${sender.grade.san}. ${winnerNames} found ${best}. Maybe let ${winners.length === 1 ? lower(winners[0]) : "them"} play your next blitz game${sender.id === viewer ? "" : ", @" + sender.handle}.`,
            `${name(sender)} blundered with ${sender.grade.san}; ${winnerNames} ${verb} ${best} like it was nothing.`,
            `${sender.grade.san}? Really? ${winnerNames} ${verb} ${best}.`,
          ],
          seed + viewer,
        )
      : `${winnerNames} found ${best}, better than ${lower(sender)}'s ${sender.grade.san}.`;
    return { title, line, winners: ids, tone };
  }
  return {
    title: `${winnerNames} found it.`,
    line: `${list(losers.map(name))} missed ${best}.`,
    winners: ids,
    tone,
  };
}

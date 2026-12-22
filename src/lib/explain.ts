/**
 * Plain-language "why" for an engine line. Pure (chess.js only, no engine, no
 * DOM) so it runs in tests and on the reveal alike.
 *
 * Given a start fen and a line beginning with the move to explain, it looks
 * for the idea that decides the line, in priority order: mate, a promotion, a
 * fork, a hanging piece (for a mistake), a material swing, and finally a
 * positional summary in win-chance words. `keyPly` is the 1-based ply where
 * the idea lands, so "Show me" can pause there.
 */
import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import { formatScore, mateIn, winChance, whiteScore } from "./grading";

export type Motif =
  | "mate"
  | "fork"
  | "hanging"
  | "material"
  | "promotion"
  | "positional";
export type Explanation = {
  headline: string;
  points: string[];
  keyPly?: number;
  motif: Motif;
};

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NAME: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

type Ply = {
  san: string;
  label: string;
  color: Color;
  from: Square;
  to: Square;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
  after: string;
  /** Material from the explained side's point of view, in pawns. */
  balance: number;
  /** Pieces lost by each side since the start. */
  lost: Record<Color, Record<PieceSymbol, number>>;
};

function counts(chess: Chess) {
  const c: Record<Color, Record<PieceSymbol, number>> = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
  };
  for (const row of chess.board()) for (const sq of row) if (sq) c[sq.color][sq.type]++;
  return c;
}
function balanceOf(c: ReturnType<typeof counts>, side: Color) {
  const total = (color: Color) =>
    (Object.keys(VALUE) as PieceSymbol[]).reduce((s, t) => s + VALUE[t] * c[color][t], 0);
  return total(side) - total(side === "w" ? "b" : "w");
}

function playLine(fen: string, ucis: string[], side: Color) {
  const chess = new Chess(fen);
  const start = counts(chess);
  const plies: Ply[] = [];
  for (const uci of ucis) {
    if (chess.isGameOver()) break;
    let m;
    try {
      m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
    const now = counts(chess);
    const lost = { w: { ...start.w }, b: { ...start.b } };
    for (const color of ["w", "b"] as const)
      for (const t of Object.keys(VALUE) as PieceSymbol[])
        lost[color][t] = Math.max(0, start[color][t] - now[color][t]);
    const number = Number(m.before.split(" ")[5]);
    plies.push({
      san: m.san,
      label: number + (m.color === "w" ? ". " : "... ") + m.san,
      color: m.color,
      from: m.from,
      to: m.to,
      piece: m.promotion ?? m.piece,
      captured: m.captured,
      promotion: m.promotion,
      after: m.after,
      balance: balanceOf(now, side),
      lost,
    });
  }
  return { plies, start: balanceOf(start, side), mate: chess.isCheckmate() };
}

/** "a knight", "the exchange", "two pawns" for what `winner` nets. */
function material(p: Ply, winner: Color) {
  const loser = winner === "w" ? "b" : "w";
  const net = (t: PieceSymbol) => p.lost[loser][t] - p.lost[winner][t];
  if (net("q") > 0) return "the queen";
  if (net("r") > 0)
    return net("n") + net("b") < 0 && net("r") === 1 ? "the exchange" : "a rook";
  if (net("b") + net("n") > 0) {
    if (net("b") + net("n") > 1) return "two pieces";
    return net("n") > 0 ? "a knight" : "a bishop";
  }
  const pawns = net("p");
  if (pawns > 2) return pawns + " pawns";
  if (pawns === 2) return "two pawns";
  return "a pawn";
}

/** Squares of `victim` pieces attacked by the piece that just moved to `to`. */
function forkTargets(after: string, to: Square, attacker: PieceSymbol, by: Color) {
  const chess = new Chess(after);
  const victim: Color = by === "w" ? "b" : "w";
  const targets: { square: Square; type: PieceSymbol }[] = [];
  for (const row of chess.board())
    for (const sq of row) {
      if (!sq || sq.color !== victim || sq.type === "p") continue;
      if (!chess.attackers(sq.square, by).includes(to)) continue;
      const undefended = !chess.attackers(sq.square, victim).length;
      if (sq.type === "k" || VALUE[sq.type] > VALUE[attacker] || undefended)
        targets.push({ square: sq.square, type: sq.type });
    }
  return targets;
}

/** Win-chance words for a mover-relative score. */
export function standing(score: number) {
  const w = winChance(score);
  if (w >= 90) return "a winning position";
  if (w >= 70) return "a clear edge";
  if (w >= 57) return "a small edge";
  if (w > 43) return "the balance";
  if (w > 30) return "a slightly worse position";
  if (w > 10) return "a clearly worse position";
  return "a losing position";
}

function plan(plies: Ply[], from: number, count = 3) {
  return plies
    .slice(from, from + count)
    .map((p, i) => (i === 0 || p.color === "w" ? p.label : p.san))
    .join(" ");
}

/**
 * Explain `ucis` (the move first, then the engine's continuation) from `fen`.
 * `kind: "best"` explains why the move works; `"mistake"` explains what goes
 * wrong after it. Scores are mover-relative centipawns (mates as in scoreOf).
 */
export function explainLine({
  fen,
  ucis,
  score,
  bestScore,
  kind,
  bestSan,
}: {
  fen: string;
  ucis: string[];
  score: number;
  bestScore: number;
  kind: "best" | "mistake";
  bestSan?: string;
}): Explanation | undefined {
  const side = new Chess(fen).turn();
  const other: Color = side === "w" ? "b" : "w";
  const { plies, start, mate } = playLine(fen, ucis, side);
  if (!plies.length) return;
  const move = plies[0];
  // The side whose idea this is: the mover for "best", the opponent for a mistake.
  const actor = kind === "best" ? side : other;
  const sign = kind === "best" ? 1 : -1;
  const gain = (p: Ply) => (p.balance - start) * sign;
  const final = plies.at(-1)!;
  const net = gain(final);
  const n = mateIn(score);

  // 1. Mate.
  if (n && (kind === "best" ? score > 0 : score < 0)) {
    const finish = mate ? final.label : undefined;
    return kind === "best"
      ? {
          motif: "mate",
          headline: `${move.san} forces mate in ${n}.`,
          points: [
            finish ? `It ends with ${finish}.` : `The engine's line: ${plan(plies, 0, 5)}.`,
          ],
          keyPly: mate ? plies.length : undefined,
        }
      : {
          motif: "mate",
          headline: `${move.san} allows mate in ${n}.`,
          points: [
            ...(plies[1] ? [`It starts with ${plies[1].label}.`] : []),
            ...(finish ? [`It ends with ${finish}.`] : []),
          ],
          keyPly: mate ? plies.length : 2,
        };
  }

  // 2. Promotion.
  const promo = plies.findIndex((p) => p.promotion && p.color === actor);
  if (promo >= 0) {
    const san = plies[promo].san;
    return {
      motif: "promotion",
      headline:
        kind === "best"
          ? promo === 0
            ? `${san}: the pawn queens.`
            : `${move.san} gets the pawn through: ${san}.`
          : `After ${move.san}, the pawn queens: ${plies[promo].label}.`,
      points: [],
      keyPly: promo + 1,
    };
  }

  // 3. A fork by the side whose idea it is, if it nets material.
  if (net >= 2) {
    for (let i = 0; i < plies.length; i++) {
      const p = plies[i];
      if (p.color !== actor) continue;
      const targets = forkTargets(p.after, p.to, p.piece, actor);
      if (targets.length < 2) continue;
      const names = targets
        .sort((a, b) => (b.type === "k" ? 99 : VALUE[b.type]) - (a.type === "k" ? 99 : VALUE[a.type]))
        .slice(0, 2)
        .map((t) => NAME[t.type]);
      const won = material(final, actor);
      return {
        motif: "fork",
        headline:
          kind === "best"
            ? i === 0
              ? `${p.san} forks the ${names[0]} and the ${names[1]}.`
              : `${move.san} sets up a fork: ${p.label} hits the ${names[0]} and the ${names[1]}.`
            : `After ${move.san}, ${p.label} forks the ${names[0]} and the ${names[1]}.`,
        points: [kind === "best" ? `That wins ${won}.` : `That loses ${won}.`],
        keyPly: i + 1,
      };
    }
  }

  // 4. A mistake that leaves something to be taken straight away.
  if (kind === "mistake" && net >= 1 && plies[1]?.captured && plies[1].captured !== "p") {
    const reply = plies[1];
    return {
      motif: "hanging",
      headline: `${move.san} leaves the ${NAME[reply.captured!]} on ${reply.to} hanging.`,
      points: [
        `${reply.label} takes it: ${material(final, actor)} lost by the end of the line.`,
        ...(bestSan ? [`${bestSan} kept everything together.`] : []),
      ],
      keyPly: 2,
    };
  }

  // 5. A material swing over the line.
  if (net >= 1) {
    const at = plies.findIndex((p) => gain(p) >= net);
    const won = material(final, actor);
    return {
      motif: "material",
      headline: kind === "best" ? `${move.san} wins ${won}.` : `${move.san} loses ${won}.`,
      points: at > 0 ? [`It lands with ${plies[at].label}.`] : [],
      keyPly: at + 1,
    };
  }

  // 6. Positional summary.
  if (kind === "best")
    return {
      motif: "positional",
      headline: `${move.san} keeps ${standing(bestScore)} (${formatScore(whiteScore(bestScore, side))}).`,
      points: plies.length > 1 ? [`The engine's plan: ${plan(plies, 1)}.`] : [],
    };
  return {
    motif: "positional",
    headline:
      standing(bestScore) === standing(score)
        ? `${move.san} gives up a little: ${formatScore(whiteScore(bestScore, side))} was available, ${formatScore(whiteScore(score, side))} after it.`
        : `${move.san} lets it slip from ${standing(bestScore)} to ${standing(score)}.`,
    points: [
      ...(plies.length > 1 ? [`The engine's answer: ${plan(plies, 1)}.`] : []),
      ...(bestSan ? [`${bestSan} was the move.`] : []),
    ],
  };
}

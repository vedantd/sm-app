import { Chess, type Square } from "chess.js";

export type PieceSlide = { from: Square; to: Square; delay?: number };
export const PIECE_SLIDE_MS = 180;

function ply(fen: string) {
  const fields = fen.split(/\s+/);
  return Number(fields[5]) * 2 + (fields[1] === "b" ? 1 : 0);
}

function positionKey(fen: string) {
  // Ignore the halfmove clock, but require the same position, side and ply.
  const fields = fen.split(" ");
  return [...fields.slice(0, 4), fields[5]].join(" ");
}

/** Only animate an actual, adjacent legal move (in either replay direction).
 * Distant timeline jumps, unrelated positions, resets and flips must not
 * invent a move by pairing up similar-looking pieces. */
export function pieceSlides(previousFen: string, nextFen: string): PieceSlide[] {
  const delta = ply(nextFen) - ply(previousFen);
  if (Math.abs(delta) !== 1) return [];
  try {
    const before = new Chess(delta === 1 ? previousFen : nextFen);
    const after = new Chess(delta === 1 ? nextFen : previousFen);
    const key = positionKey(after.fen());
    // A legal move vacates at least one origin. Check only those pieces,
    // including the king and rook on a castle, not every legal move.
    for (const row of before.board()) {
      for (const piece of row) {
        if (!piece || piece.color !== before.turn() || after.get(piece.square)) continue;
        const move = before.moves({ square: piece.square, verbose: true })
          .find(candidate => positionKey(candidate.after) === key);
        if (!move) continue;
        const slides: PieceSlide[] = [{ from: move.from, to: move.to }];
        if (move.isKingsideCastle() || move.isQueensideCastle()) {
          const rank = move.color === "w" ? "1" : "8";
          slides.push({
            from: ((move.isKingsideCastle() ? "h" : "a") + rank) as Square,
            to: ((move.isKingsideCastle() ? "f" : "d") + rank) as Square,
          });
        }
        return delta === 1 ? slides : slides.map(({from, to}) => ({from: to, to: from}));
      }
    }
  } catch {
    // Rendering the authoritative position is always preferable to motion.
  }
  return [];
}

/** The picker steps through the owner's turns, often two plies apart.
 * Animate both surviving pieces from the actual PGN, never guess a line.
 * The short stagger preserves move order without blocking navigation. */
export function boardSlides(previousFen: string, nextFen: string, replayPositions?: readonly string[]): PieceSlide[] {
  const adjacent = pieceSlides(previousFen, nextFen);
  if (adjacent.length || !replayPositions) return adjacent;
  const from = replayPositions.indexOf(previousFen), to = replayPositions.indexOf(nextFen);
  if (from < 0 || to < 0 || Math.abs(to - from) !== 2) return [];
  const middle = replayPositions[(from + to) / 2];
  const first = pieceSlides(previousFen, middle);
  const second = pieceSlides(middle, nextFen);
  if (!first.length || !second.length) return [];
  // If the second ply captures the first moving piece, its destination is
  // occupied by a different piece in the final board. Never animate that
  // piece using the first move's coordinates.
  const final = new Chess(nextFen), between = new Chess(middle);
  return [
    ...first.filter(({to}) => {
      const a = between.get(to), b = final.get(to);
      return a && b && a.type === b.type && a.color === b.color;
    }),
    ...second.map(move => ({...move, delay: 85})),
  ];
}

/** Replay only the owner's recorded legal move, never an engine alternative. */
export function highlightReplay(fen: string, side: "w" | "b", playedSan: string) {
  try {
    const chess = new Chess(fen);
    if (chess.turn() !== side || !playedSan) return null;
    const move = chess.move(playedSan);
    const slides = pieceSlides(fen, move.after);
    if (!slides.length) return null;
    return {fen: move.after, from: move.from, to: move.to, slides};
  } catch {
    return null;
  }
}

import { Chess, type Square } from "chess.js";

export type BoardSquare = {
  square: Square;
  piece: { type: string; color: "w" | "b" } | null;
  file: string;
  rank: number;
};

export function boardFromFen(fen: string, orientation: "w" | "b" = "w"): BoardSquare[][] {
  const chess = new Chess(fen);
  const board = chess.board();
  const rows: BoardSquare[][] = [];

  for (let r = 0; r < 8; r++) {
    const rankRow: BoardSquare[] = [];
    for (let f = 0; f < 8; f++) {
      const piece = board[r][f];
      const file = "abcdefgh"[f];
      const rank = 8 - r;
      const square = `${file}${rank}` as Square;
      rankRow.push({
        square,
        piece: piece ? { type: piece.type, color: piece.color } : null,
        file,
        rank,
      });
    }
    rows.push(rankRow);
  }

  if (orientation === "b") {
    return rows
      .slice()
      .reverse()
      .map((row) => row.slice().reverse());
  }
  return rows;
}

export function legalDestinations(fen: string, from: Square): Square[] {
  const chess = new Chess(fen);
  return chess.moves({ square: from, verbose: true }).map((m) => m.to);
}

export function tryMove(
  fen: string,
  from: Square,
  to: Square,
): { ok: true; san: string; uci: string; fen: string } | { ok: false } {
  const chess = new Chess(fen);
  const move = chess.move({ from, to, promotion: "q" });
  if (!move) return { ok: false };
  return {
    ok: true,
    san: move.san,
    uci: `${move.from}${move.to}${move.promotion ?? ""}`,
    fen: chess.fen(),
  };
}

export function replayToPly(pgn: string, plyIndex: number): {
  fen: string;
  san: string;
  moveNumber: number;
  sideToMove: "w" | "b";
  answerSan: string;
} | null {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn, { strict: false });
  } catch {
    return null;
  }
  const history = chess.history({ verbose: true });
  if (plyIndex < 0 || plyIndex >= history.length) return null;

  const replay = new Chess();
  for (let i = 0; i < plyIndex; i++) {
    replay.move(history[i]);
  }
  const answer = history[plyIndex];
  const moveNumber = Math.floor(plyIndex / 2) + 1;
  return {
    fen: replay.fen(),
    san: answer.san,
    moveNumber,
    sideToMove: answer.color,
    answerSan: answer.san,
  };
}

export function allPlyMoments(pgn: string): {
  index: number;
  san: string;
  label: string;
  moveNumber: number;
  color: "w" | "b";
}[] {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn, { strict: false });
  } catch {
    return [];
  }
  const history = chess.history({ verbose: true });
  return history.map((m, index) => {
    const moveNumber = Math.floor(index / 2) + 1;
    return {
      index,
      san: m.san,
      label: `${moveNumber}${m.color === "w" ? "." : "..."}${m.san}`,
      moveNumber,
      color: m.color,
    };
  });
}

export const PIECE_GLYPH: Record<string, Record<"w" | "b", string>> = {
  k: { w: "♔", b: "♚" },
  q: { w: "♕", b: "♛" },
  r: { w: "♖", b: "♜" },
  b: { w: "♗", b: "♝" },
  n: { w: "♘", b: "♞" },
  p: { w: "♙", b: "♟" },
};

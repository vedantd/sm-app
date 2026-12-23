import { Chess, type Square, type PieceSymbol } from "chess.js";
import { clockBoosts } from "./moment-clock";

export type BoardSquare = {
  square: Square;
  piece: { type: PieceSymbol; color: "w" | "b" } | null;
  file: string;
  rank: number;
};

export function boardFromFen(
  fen: string,
  orientation: "w" | "b" = "w",
): BoardSquare[][] {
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

export function tryMove(
  fen: string,
  from: Square,
  to: Square,
  promotion?: string,
) {
  try {
    const chess = new Chess(fen);
    const move = chess.move({ from, to, promotion });
    return { from, to, san: move.san, uci: move.lan, fen: move.after };
  } catch {
    return null;
  }
}

/** `tryMove` for a UCI string such as "e2e4" or "e7e8q". */
export function tryUciMove(fen: string, uci: string) {
  return tryMove(fen, uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, uci[4]);
}

export function readGame(raw: string, ownerClockBoosts?: number[]) {
  const pgn = raw.trim().replace(/^\uFEFF/, "");
  if (!pgn || pgn.length > 100000)
    throw Error("Paste one game, up to 100,000 characters.");
  if ((pgn.match(/^\[Event /gm)?.length ?? 0) > 1)
    throw Error("Paste just one game at a time.");
  const chess = new Chess();
  try {
    chess.loadPgn(pgn, { strict: false });
  } catch {
    throw Error(
      "Couldn’t read those moves. Copy the whole PGN of one standard game.",
    );
  }
  const headers = chess.header();
  if (headers.Variant && !/^(standard|chess|normal)$/i.test(headers.Variant))
    throw Error("Only standard chess is supported.");
  const boosts = clockBoosts(chess, ownerClockBoosts);
  const moves = chess.history({ verbose: true }).map((m, index) => {
    const number = Number(m.before.split(" ")[5]);
    return {
      index,
      clockBoost: boosts[index] ?? 0,
      number,
      color: m.color,
      label: number + (m.color === "w" ? ". " : "... ") + m.san,
      san: m.san,
      uci: m.lan,
      before: m.before,
      after: m.after,
      from: m.from,
      to: m.to,
    };
  });
  if (!moves.length)
    throw Error("No moves found. Copy the game, including the move list.");
  const ending = pgn.match(/(1-0|0-1|1\/2-1\/2|\*)$/)?.[1];
  if (headers.Result && ending && headers.Result !== ending)
    throw Error("The recorded results disagree. Copy the game again.");
  const result = ending || headers.Result;
  if (!result || !["1-0", "0-1", "1/2-1/2"].includes(result))
    throw Error(
      "Only finished games can be shared. Choose a game with a recorded result.",
    );
  return { headers, moves, result, checkmate: chess.isCheckmate() };
}
export type Moment = Omit<ReturnType<typeof readGame>["moves"][number], "clockBoost"> & { clockBoost?: number };

/** Moments for a line of UCI moves played from `fen`. */
export function lineMoments(fen: string, ucis: string[]): Moment[] {
  const chess = new Chess(fen);
  return ucis.map((uci, index) => {
    const m = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    });
    const number = Number(m.before.split(" ")[5]);
    return {
      index,
      clockBoost: 0,
      number,
      color: m.color,
      label: number + (m.color === "w" ? ". " : "... ") + m.san,
      san: m.san,
      uci: m.lan,
      before: m.before,
      after: m.after,
      from: m.from,
      to: m.to,
    };
  });
}

"use client";

import { useId, useMemo, useState } from "react";
import { Piece, pieceNames } from "./Piece";
import type { Square, PieceSymbol } from "chess.js";
import { boardFromFen, tryMove } from "@/lib/chess-utils";
import { gradeStyle, type GradeLabel } from "@/lib/grading";
import { GradeIcon } from "./Grades";

type Props = {
  fen: string;
  interactive?: boolean;
  orientation?: "w" | "b";

  onMoveSelect?: (move: {
    from: Square;
    to: Square;
    san: string;
    uci: string;
    fen: string;
  }) => void;
  highlightLast?: { from?: string; to?: string };
  /** Grade-coloured last move, with the grade icon on its destination. */
  marker?: { square: string; grade: GradeLabel };
  /** A square to ring, e.g. the piece a hint points at. */
  hint?: string;
  className?: string;
};

export function ChessBoard({
  fen,
  interactive = false,
  orientation = "w",

  onMoveSelect,
  highlightLast,
  marker,
  hint,
  className = "",
}: Props) {
  const boardId = useId();
  const [selected, setSelected] = useState<Square | null>(null);
  const board = useMemo(
    () => boardFromFen(fen, orientation),
    [fen, orientation],
  );
  const [promotion, setPromotion] = useState<Square | null>(null);
  const [notice, setNotice] = useState("");
  const sideToMove = fen.split(" ")[1];

  function choose(to: Square, piece?: string) {
    if (!selected) return;
    const result = tryMove(fen, selected, to, piece);
    if (!result) {
      setNotice("That move isn’t legal. Choose another square.");
      return;
    }
    setPromotion(null);
    setSelected(null);
    onMoveSelect?.(result);
  }

  function onSquareClick(sq: Square, own: boolean) {
    setNotice("");
    if (own) {
      setSelected(selected === sq ? null : sq);
      return;
    }
    if (!selected) {
      setNotice("Select one of your pieces first.");
      return;
    }
    const pawn =
      board.flat().find((c) => c.square === selected)?.piece?.type === "p";
    if (pawn && /[18]$/.test(sq) && tryMove(fen, selected, sq, "q")) {
      setPromotion(sq);
    } else choose(sq);
  }

  return (
    <div className={`w-full ${className}`}>
      <div className="overflow-hidden rounded-[10px] border-[2.5px] border-ink shadow-hard-sm">
        <div className="grid grid-cols-8">
          {board.map((row, ri) =>
            row.map((cell, fi) => {
              const isLight = (ri + fi) % 2 === 0;
              const isSelected = selected === cell.square;

              const isLast =
                highlightLast?.from === cell.square ||
                highlightLast?.to === cell.square;
              const own =
                !!cell.piece && cell.piece.color === sideToMove && interactive;

              return (
                <button
                  key={cell.square}
                  type="button"
                  disabled={!interactive || !!promotion}
                  onClick={() => onSquareClick(cell.square, own)}
                  style={
                    isLast && marker && !isSelected
                      ? { background: gradeStyle[marker.grade].color + "b3" }
                      : undefined
                  }
                  className={`relative aspect-square text-[clamp(1.35rem,7.2vw,1.85rem)] leading-none transition ${
                    isSelected || isLast
                      ? "bg-lime"
                      : isLight
                        ? "bg-[var(--board-light)]"
                        : "bg-[var(--board-dark)]"
                  } ${isSelected || hint === cell.square ? "ring-2 ring-inset ring-ink" : ""} ${
                    isLast ? "ring-1 ring-inset ring-ink/30" : ""
                  } ${hint === cell.square && !isSelected ? "animate-pulse" : ""} ${interactive ? "cursor-pointer active:brightness-95" : "cursor-default"}`}
                  aria-label={cell.square}
                  aria-describedby={boardId + cell.square}
                  aria-pressed={interactive ? isSelected : undefined}
                >
                  <span className="sr-only" id={boardId + cell.square}>
                    {cell.piece
                      ? (cell.piece.color === "w" ? "White " : "Black ") +
                        pieceNames[cell.piece.type]
                      : "Empty"}
                  </span>
                  {cell.piece && (
                    <span className="absolute inset-[7%]">
                      <Piece {...cell.piece} />
                    </span>
                  )}
                  {marker?.square === cell.square && (
                    <GradeIcon
                      label={marker.grade}
                      size="sm"
                      className="board-marker"
                    />
                  )}
                  {fi === 0 && (
                    <span className="absolute left-0.5 top-1 font-mono leading-none text-[8px] font-bold text-ink/60">
                      {cell.rank}
                    </span>
                  )}
                  {ri === 7 && (
                    <span className="absolute bottom-0.5 right-1 font-mono leading-none text-[8px] font-bold text-ink/60">
                      {cell.file}
                    </span>
                  )}
                </button>
              );
            }),
          )}
        </div>
      </div>
      {notice && (
        <p className="mt-2 text-sm font-semibold" role="status">
          {notice}
        </p>
      )}
      {promotion && (
        <div className="panel mt-3" role="group" aria-label="Pawn promotion">
          <p className="mb-2 font-bold">Promote your pawn</p>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries({
              q: "Queen",
              r: "Rook",
              b: "Bishop",
              n: "Knight",
            }).map(([id, name]) => (
              <button
                type="button"
                key={id}
                className="chip"
                onClick={() => choose(promotion, id)}
              >
                <span className="size-6">
                  <Piece
                    type={id as PieceSymbol}
                    color={sideToMove === "w" ? "w" : "b"}
                  />
                </span>
                {name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="mt-3 w-full text-sm font-bold"
            onClick={() => setPromotion(null)}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

export function MoveMeta({
  sideToMove,
  moveNumber,
}: {
  sideToMove: "w" | "b";
  moveNumber: number;
}) {
  return (
    <div className="mt-3 flex items-center justify-between px-1 text-[13px] font-semibold text-ink">
      <span className="inline-flex items-center gap-2">
        <span
          className={`h-3.5 w-3.5 rounded-full border-2 border-ink ${
            sideToMove === "w" ? "bg-white" : "bg-ink"
          }`}
        />
        {sideToMove === "w" ? "White to move" : "Black to move"}
      </span>
      <span className="font-mono text-[12px] tracking-wide text-ink/70">
        MOVE {moveNumber}
      </span>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import type { Square } from "chess.js";
import {
  boardFromFen,
  legalDestinations,
  PIECE_GLYPH,
  tryMove,
} from "@/lib/chess-utils";

type Props = {
  fen: string;
  interactive?: boolean;
  orientation?: "w" | "b";
  selectedMove?: { from: Square; to: Square; san: string } | null;
  onMoveSelect?: (move: { from: Square; to: Square; san: string; uci: string }) => void;
  highlightLast?: { from?: string; to?: string };
  className?: string;
};

export function ChessBoard({
  fen,
  interactive = false,
  orientation = "w",
  selectedMove = null,
  onMoveSelect,
  highlightLast,
  className = "",
}: Props) {
  const [selected, setSelected] = useState<Square | null>(null);
  const board = useMemo(() => boardFromFen(fen, orientation), [fen, orientation]);
  const dests = useMemo(
    () => (selected && interactive ? legalDestinations(fen, selected) : []),
    [fen, selected, interactive],
  );

  const files =
    orientation === "w" ? ["a", "b", "c", "d", "e", "f", "g", "h"] : ["h", "g", "f", "e", "d", "c", "b", "a"];
  const ranks =
    orientation === "w" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];

  function onSquareClick(sq: Square, hasOwnPiece: boolean) {
    if (!interactive) return;

    if (selectedMove && selectedMove.from === sq) {
      setSelected(null);
      return;
    }

    if (selected) {
      if (dests.includes(sq)) {
        const result = tryMove(fen, selected, sq);
        if (result.ok) {
          onMoveSelect?.({
            from: selected,
            to: sq,
            san: result.san,
            uci: result.uci,
          });
          setSelected(null);
          return;
        }
      }
      if (hasOwnPiece) {
        setSelected(sq);
        return;
      }
      setSelected(null);
      return;
    }

    if (hasOwnPiece) setSelected(sq);
  }

  const sideToMove = fen.split(" ")[1] as "w" | "b";

  return (
    <div className={`w-full ${className}`}>
      <div className="overflow-hidden rounded-2xl border-[2.5px] border-ink shadow-hard-sm">
        <div className="grid grid-cols-8">
          {board.map((row, ri) =>
            row.map((cell, fi) => {
              const isLight = (ri + fi) % 2 === 0;
              const isSelected = selected === cell.square || selectedMove?.from === cell.square;
              const isDest = dests.includes(cell.square) || selectedMove?.to === cell.square;
              const isLast =
                highlightLast?.from === cell.square || highlightLast?.to === cell.square;
              const own =
                !!cell.piece &&
                cell.piece.color === sideToMove &&
                interactive;

              return (
                <button
                  key={cell.square}
                  type="button"
                  disabled={!interactive}
                  onClick={() => onSquareClick(cell.square, own)}
                  className={`relative aspect-square text-[clamp(1.35rem,7.2vw,1.85rem)] leading-none transition ${
                    isLight ? "bg-[var(--board-light)]" : "bg-[var(--board-dark)]"
                  } ${isSelected ? "ring-2 ring-inset ring-lime" : ""} ${
                    isLast ? "bg-lime/50" : ""
                  } ${interactive ? "cursor-pointer active:brightness-95" : "cursor-default"}`}
                  aria-label={cell.square}
                >
                  {cell.piece && (
                    <span
                      className={`absolute inset-0 flex items-center justify-center ${
                        cell.piece.color === "w"
                          ? "text-white drop-shadow-[0_1px_0_#0B0B0B] [text-shadow:_-1px_-1px_0_#0B0B0B,_1px_-1px_0_#0B0B0B,_-1px_1px_0_#0B0B0B,_1px_1px_0_#0B0B0B]"
                          : "text-ink"
                      }`}
                    >
                      {PIECE_GLYPH[cell.piece.type][cell.piece.color]}
                    </span>
                  )}
                  {isDest && !cell.piece && (
                    <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/35" />
                  )}
                  {isDest && cell.piece && (
                    <span className="absolute inset-1 rounded-full border-[3px] border-ink/40" />
                  )}
                  {fi === 0 && (
                    <span className="absolute left-0.5 top-0.5 text-[9px] font-bold text-ink/45">
                      {ranks[ri]}
                    </span>
                  )}
                  {ri === 7 && (
                    <span className="absolute bottom-0.5 right-1 text-[9px] font-bold text-ink/45">
                      {files[fi]}
                    </span>
                  )}
                </button>
              );
            }),
          )}
        </div>
      </div>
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

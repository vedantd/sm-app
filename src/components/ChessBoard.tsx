"use client";

import { useId, useMemo, useRef, useState, type PointerEvent, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Chess } from "chess.js";
import { Piece, pieceNames } from "./Piece";
import type { Square, PieceSymbol } from "chess.js";
import { boardFromFen, tryMove } from "@/lib/chess-utils";
import { gradeStyle, type GradeLabel } from "@/lib/grading";
import { GradeIcon } from "./Grades";

export type ArrowTone = "best" | "you" | "sender" | "threat" | "engine";
export type Arrow = { from: string; to: string; tone: ArrowTone };

type Props = {
  fen: string;
  interactive?: boolean;
  /** Freeze a submitted or selected move instead of allowing scratch-board play. */
  readOnly?: boolean;
  orientation?: "w" | "b";

  onMoveSelect?: (move: {
    from: Square;
    to: Square;
    san: string;
    uci: string;
    fen: string;
  }) => void;
  highlightLast?: { from?: string; to?: string };
  /** Animate a newly arrived committed response, not a historical/reloaded position. */
  animateLast?: boolean;
  /** Grade-coloured last move, with the grade icon on its destination. */
  marker?: { square: string; grade: GradeLabel };
  /** A square to ring, e.g. the piece a hint points at. */
  hint?: string;
  arrows?: Arrow[];
  className?: string;
};

const DRAG_PX = 6;
// SVG presentation attributes keep arrows visible even when Tailwind removes
// dynamically constructed class names during its production scan.
const ARROW_COLORS: Record<ArrowTone, string> = {
  best: "#3f9a2c", engine: "#3f9a2c", you: "#4f6fd0", sender: "#8f5bd8", threat: "#ca3431",
};

function centre(square: string, orientation: "w" | "b") {
  const file = square.charCodeAt(0) - 97,
    rank = Number(square[1]) - 1;
  return orientation === "w"
    ? { x: file + 0.5, y: 7 - rank + 0.5 }
    : { x: 7 - file + 0.5, y: rank + 0.5 };
}

function Arrows({ arrows, orientation }: { arrows: Arrow[]; orientation: "w" | "b" }) {
  const id = useId();
  return (
    <svg className="board-arrows" viewBox="0 0 8 8" aria-hidden>
      <defs>
        {(["best", "you", "sender", "threat", "engine"] as const).map((tone) => (
          <marker
            key={tone}
            id={id + tone}
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="3"
            markerHeight="3"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10 z" fill={ARROW_COLORS[tone]} stroke="none" opacity={tone === "engine" ? 0.55 : 0.8} />
          </marker>
        ))}
      </defs>
      {arrows.map((a) => {
        const s = centre(a.from, orientation),
          e = centre(a.to, orientation);
        const len = Math.hypot(e.x - s.x, e.y - s.y) || 1;
        // Stop short so the head sits inside the target square.
        const ex = e.x - ((e.x - s.x) / len) * 0.3,
          ey = e.y - ((e.y - s.y) / len) * 0.3;
        return (
          <line
            key={a.tone + a.from + a.to}
            x1={s.x}
            y1={s.y}
            x2={ex}
            y2={ey}
            className="board-arrow"
            stroke={ARROW_COLORS[a.tone]}
            strokeWidth={0.16}
            strokeLinecap="round"
            opacity={a.tone === "engine" ? 0.55 : 0.8}
            markerEnd={`url(#${id + a.tone})`}
          />
        );
      })}
    </svg>
  );
}

export function ChessBoard({
  fen,
  interactive = false,
  readOnly = false,
  orientation = "w",

  onMoveSelect,
  highlightLast,
  animateLast = false,
  marker,
  hint,
  arrows = [],
  className = "",
}: Props) {
  const boardId = useId();
  const [selected, setSelected] = useState<Square | null>(null);
  // Display-only boards are a scratch board: legal moves stay until reset or a new position.
  const [scratch, setScratch] = useState<{
    base: string;
    fen: string;
    last: { from: string; to: string };
  } | null>(null);
  const local = !readOnly && !interactive && scratch?.base === fen ? scratch : null;
  const shown = local?.fen ?? fen;
  const board = useMemo(
    () => boardFromFen(shown, orientation),
    [shown, orientation],
  );
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [notice, setNotice] = useState("");
  const [drag, setDrag] = useState<{
    from: Square;
    piece: { type: PieceSymbol; color: "w" | "b" };
    x: number;
    y: number;
    size: number;
  } | null>(null);
  const press = useRef<{ from: Square; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const sideToMove = shown.split(" ")[1];
  const targets = useMemo(() => {
    const from = drag?.from ?? selected;
    if (!from) return new Set<string>();
    try {
      return new Set(
        new Chess(shown).moves({ square: from, verbose: true }).map((m) => m.to as string),
      );
    } catch {
      return new Set<string>();
    }
  }, [shown, selected, drag?.from]);

  function choose(from: Square, to: Square, piece?: string) {
    const result = tryMove(shown, from, to, piece);
    if (!result) {
      setSelected(null);
      if (interactive) setNotice("That move isn’t legal. Choose another square.");
      return;
    }
    setPromotion(null);
    setSelected(null);
    if (interactive) onMoveSelect?.(result);
    else setScratch({ base: fen, fen: result.fen, last: { from, to } });
  }

  function attempt(from: Square, to: Square) {
    const pawn =
      board.flat().find((c) => c.square === from)?.piece?.type === "p";
    if (pawn && /[18]$/.test(to) && tryMove(shown, from, to, "q")) {
      setSelected(from);
      setPromotion({ from, to });
    } else choose(from, to);
  }

  function onSquareClick(sq: Square, own: boolean) {
    if (suppressClick.current) return;
    setNotice("");
    if (own) {
      setSelected(selected === sq ? null : sq);
      return;
    }
    if (!selected) {
      if (interactive) setNotice("Select one of your pieces first.");
      return;
    }
    attempt(selected, sq);
  }

  function reset() {
    setScratch(null);
    setSelected(null);
    setPromotion(null);
  }

  function onPointerDown(e: PointerEvent<HTMLButtonElement>, sq: Square, own: boolean) {
    if (!own || e.button !== 0) return;
    press.current = { from: sq, x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const p = press.current;
    if (!p) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_PX) return;
    p.moved = true;
    const piece = board.flat().find((c) => c.square === p.from)?.piece;
    if (!piece) return;
    setDrag({
      from: p.from,
      piece,
      x: e.clientX,
      y: e.clientY,
      size: e.currentTarget.getBoundingClientRect().width,
    });
  }
  function onPointerUp(e: PointerEvent<HTMLButtonElement>) {
    const p = press.current;
    press.current = null;
    setDrag(null);
    if (!p?.moved) return;
    // The click that follows a drag must not toggle the selection.
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    const target = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>("[data-square]")?.dataset.square as Square | undefined;
    setNotice("");
    if (target && target !== p.from) attempt(p.from, target);
  }

  return (
    <div className={`relative w-full ${className}`}>
      {local && (
        <button
          type="button"
          onClick={reset}
          aria-label="Reset position"
          title="Reset position"
          className="absolute -left-2.5 -top-2.5 z-30 grid size-8 place-items-center rounded-full border-2 border-ink bg-cream text-base font-extrabold text-ink shadow-hard-sm"
        >
          ↺
        </button>
      )}
      <div className="relative overflow-hidden rounded-[10px] border-[2.5px] border-ink shadow-hard-sm">
        <div className="grid grid-cols-8">
          {board.map((row, ri) =>
            row.map((cell, fi) => {
              const isLight = (ri + fi) % 2 === 0;
              const isSelected = selected === cell.square || drag?.from === cell.square;

              const last = local ? local.last : highlightLast;
              const isLast = last?.from === cell.square || last?.to === cell.square;
              const arriving = !!(animateLast && highlightLast?.from && highlightLast.to === cell.square && cell.piece);
              const arrival = arriving ? centre(highlightLast!.from!, orientation) : null;
              const hinted = !local && hint === cell.square;
              const own = !!cell.piece && cell.piece.color === sideToMove;
              const target = targets.has(cell.square);

              return (
                <button
                  key={cell.square}
                  type="button"
                  data-square={cell.square}
                  disabled={readOnly || !!promotion}
                  onClick={() => onSquareClick(cell.square, own)}
                  onPointerDown={(e) => onPointerDown(e, cell.square, own)}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => {
                    press.current = null;
                    setDrag(null);
                  }}
                  style={
                    isLast && marker && !local && !isSelected
                      ? { background: gradeStyle[marker.grade].color + "b3" }
                      : undefined
                  }
                  className={`relative aspect-square text-[clamp(1.35rem,7.2vw,1.85rem)] leading-none transition ${
                    isSelected || isLast
                      ? "bg-lime"
                      : isLight
                        ? "bg-[var(--board-light)]"
                        : "bg-[var(--board-dark)]"
                  } ${isSelected || hinted ? "ring-2 ring-inset ring-ink" : ""} ${
                    isLast ? "ring-1 ring-inset ring-ink/30" : ""
                  } ${arriving ? "z-10" : ""} ${hinted && !isSelected ? "animate-pulse" : ""} ${readOnly ? "cursor-default" : interactive ? "cursor-pointer active:brightness-95" : own || selected ? "cursor-pointer" : "cursor-default"} ${own ? "touch-none" : ""}`}
                  aria-label={cell.square}
                  aria-describedby={boardId + cell.square}
                  aria-pressed={isSelected}
                >
                  <span className="sr-only" id={boardId + cell.square}>
                    {cell.piece
                      ? (cell.piece.color === "w" ? "White " : "Black ") +
                        pieceNames[cell.piece.type]
                      : "Empty"}
                  </span>
                  {cell.piece && (
                    <span
                      key={arriving ? shown : cell.square}
                      className={`absolute inset-[7%] ${drag?.from === cell.square ? "opacity-30" : ""} ${arriving ? "chess-piece-arrival" : ""}`}
                      style={arrival ? {"--arrival-x": ((arrival.x - fi - .5) / .86 * 100) + "%", "--arrival-y": ((arrival.y - ri - .5) / .86 * 100) + "%"} as CSSProperties : undefined}
                    >
                      <Piece {...cell.piece} />
                    </span>
                  )}
                  {target && (
                    <span
                      aria-hidden
                      className={cell.piece ? "board-target-capture" : "board-target"}
                    />
                  )}
                  {!local && marker?.square === cell.square && (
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
        {!local && arrows.length > 0 && <Arrows arrows={arrows} orientation={orientation} />}
      </div>
      {/* Portalled so a rotated or transformed board container can't offset the dragged piece. */}
      {drag &&
        createPortal(
          <span
            aria-hidden
            className="pointer-events-none fixed z-50"
            style={{
              left: drag.x - drag.size / 2,
              top: drag.y - drag.size / 2,
              width: drag.size,
              height: drag.size,
            }}
          >
            <Piece {...drag.piece} />
          </span>,
          document.body,
        )}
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
                onClick={() => choose(promotion.from, promotion.to, id)}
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
            onClick={() => {
              setPromotion(null);
              setSelected(null);
            }}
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

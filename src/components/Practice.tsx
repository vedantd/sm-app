"use client";
/**
 * Practice mode on the reveal screen. Local only, never saved: the player's
 * recorded one-try answer is untouched. Loop: grade the position with the
 * engine -> user moves -> best/great is accepted, anything else is a "miss"
 * (hint after 3, "Show move" after 5) -> engine replies -> repeat.
 * `run` is a request counter used to ignore stale async engine results after
 * a restart or newer move.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { ENGINE_FAILED } from "@/lib/errors";
import { ChessBoard } from "@/components/ChessBoard";
import { GradeBadge, GradeIcon } from "@/components/Grades";
import { Timeline } from "@/components/Timeline";
import { lineMoments } from "@/lib/chess-utils";
import { analyzePosition, bestMove } from "@/lib/engine";
import { found, gradeMove, gradeText, type Grade } from "@/lib/grading";
import type { PositionEval } from "@/lib/mock-data";

type Phase = "thinking" | "yours" | "engine" | "done" | "failed";

/** Unlimited attempts at the engine move, then play on against the engine. */
export function Practice({
  fen: start,
  orientation,
  onClose,
}: {
  fen: string;
  orientation: "w" | "b";
  onClose: () => void;
}) {
  const [line, setLine] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>("thinking");
  const [evaluation, setEvaluation] = useState<PositionEval | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [miss, setMiss] = useState<Grade | null>(null);
  const [hit, setHit] = useState<Grade | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [shownMoves, setShownMoves] = useState(0);
  const run = useRef(0);
  const moments = useMemo(() => lineMoments(start, line), [start, line]);
  const fen = moments.at(-1)?.after ?? start;
  const solved =
    moments.filter((m) => m.color === orientation).length - shownMoves;

  useEffect(() => {
    if (phase !== "thinking") return;
    const id = ++run.current;
    analyzePosition(fen)
      .then((e) => {
        if (id !== run.current) return;
        setEvaluation(e);
        setPhase("yours");
      })
      .catch(() => id === run.current && setPhase("failed"));
  }, [phase, fen]);

  function restart() {
    run.current++;
    setLine([]);
    setAttempts(0);
    setMiss(null);
    setHit(null);
    setViewing(null);
    setShownMoves(0);
    setEvaluation(null);
    setPhase("thinking");
  }

  async function accept(uci: string, grade: Grade) {
    const id = ++run.current;
    setHit(grade);
    setMiss(null);
    setAttempts(0);
    const next = [...line, uci];
    setLine(next);
    const after = lineMoments(start, next).at(-1)!.after;
    if (new Chess(after).isGameOver()) return setPhase("done");
    setPhase("engine");
    try {
      const reply = await bestMove(after);
      if (id !== run.current) return;
      const played = [...next, reply];
      setLine(played);
      const position = lineMoments(start, played).at(-1)!.after;
      setEvaluation(null);
      setPhase(new Chess(position).isGameOver() ? "done" : "thinking");
    } catch {
      if (id === run.current) setPhase("failed");
    }
  }

  function attempt(uci: string) {
    if (phase !== "yours" || !evaluation) return;
    const grade = gradeMove(evaluation, uci);
    if (!grade) return;
    if (found(grade)) void accept(uci, grade);
    else {
      setMiss(grade);
      setHit(null);
      setAttempts((n) => n + 1);
    }
  }

  const shown = viewing === null ? null : moments[viewing];
  const last = moments.at(-1);
  const userLast = last && last.color === orientation ? last : moments.at(-2);
  const hint =
    phase === "yours" && attempts >= 3 && evaluation
      ? evaluation.best.slice(0, 2)
      : undefined;
  function status() {
    if (shown) return `Viewing ${shown.label}. The board is locked.`;
    if (phase === "thinking")
      return moments.length
        ? `The engine played ${moments.at(-1)!.san}. Grading your options…`
        : "Engine is thinking…";
    if (phase === "engine" && hit)
      return (
        <>
          <GradeIcon label={hit.label} /> {hit.san} · {gradeText[hit.label]}.
          The engine is replying…
        </>
      );
    if (phase === "yours" && miss)
      return (
        <>
          <GradeBadge grade={miss} /> {miss.san} isn’t it. Try again.
        </>
      );
    if (phase === "yours" && hit)
      return (
        <>
          <GradeIcon label={hit.label} /> Nice. Find the next one.
        </>
      );
    if (phase === "yours") return "Find the engine’s move.";
    if (phase === "done") return "Line complete. Game over on the board.";
    if (phase === "failed") return ENGINE_FAILED;
  }
  return (
    <section className="practice" aria-label="Practice">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="eyebrow">Practice · unlimited tries</p>
          <p className="sub">Practice doesn’t change your recorded answer.</p>
        </div>
        <button className="chip shrink-0 whitespace-nowrap" onClick={onClose}>
          Stop
        </button>
      </div>
      <div className="practice-status" role="status">
        {status()}
      </div>
      <ChessBoard
        key={fen + phase}
        fen={shown ? shown.after : fen}
        orientation={orientation}
        interactive={!shown && phase === "yours"}
        onMoveSelect={(m) => attempt(m.uci)}
        highlightLast={shown ?? last}
        marker={
          !shown && hit && userLast && phase !== "yours"
            ? { square: userLast.to, grade: hit.label }
            : undefined
        }
        hint={hint}
      />
      <div className="flex flex-wrap items-center gap-2">
        {phase === "yours" && attempts > 0 && (
          <span className="sub">
            {attempts} {attempts === 1 ? "miss" : "misses"}
            {hint ? " · hint: that piece" : ""}
          </span>
        )}
        {phase === "yours" && attempts >= 5 && evaluation && (
          <button
            className="chip"
            onClick={() => {
              const g = gradeMove(evaluation, evaluation.best);
              if (!g) return;
              setShownMoves((n) => n + 1);
              void accept(evaluation.best, g);
            }}
          >
            Show move
          </button>
        )}
        <span className="flex-1" />
        <button className="chip" onClick={restart}>
          Restart ↺
        </button>
      </div>
      {moments.length > 0 && (
        <>
          <p className="eyebrow">
            Your line · {solved} found
            {shown && (
              <button
                className="ml-2 underline"
                onClick={() => setViewing(null)}
              >
                Back to the live position
              </button>
            )}
          </p>
          <Timeline
            moves={moments}
            current={viewing ?? moments.length - 1}
            onChange={(i) => setViewing(i === moments.length - 1 ? null : i)}
          />
        </>
      )}
    </section>
  );
}

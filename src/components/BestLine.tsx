"use client";
/**
 * The engine's answer to a challenge position: the best move, who found it,
 * and a stepper through the next 4 moves (8 half-moves) of the engine line.
 * Alternatives that grade as found ("Also works") open their own line.
 * Lines come from cachedLine(), so the reveal and responses pages share them.
 */
import { useEffect, useMemo, useState } from "react";
import { ChessBoard } from "@/components/ChessBoard";
import type { EngineLine } from "@/lib/engine";
import {
  describeLine,
  formatScore,
  foundNote,
  type Evaluation,
} from "@/lib/grading";
import { cachedLine } from "@/lib/use-local-evaluation";

const STEP_MS = 900;
type Person = { name: string; uci: string };

function list(names: string[]) {
  return names.length <= 1
    ? names.join("")
    : names.slice(0, -1).join(", ") + " and " + names.at(-1);
}

export function BestLine({
  fen,
  orientation,
  e,
  people = [],
}: {
  fen: string;
  orientation: "w" | "b";
  e: Evaluation;
  /** Everyone who played, labelled for the viewer ("You", "@maya"). */
  people?: Person[];
}) {
  const [choice, setChoice] = useState(e.best);
  const [loaded, setLoaded] = useState<{ uci: string; line?: EngineLine; failed?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const preset = choice === e.best ? e.line : undefined;
  useEffect(() => {
    if (preset) return;
    let live = true;
    cachedLine(fen, choice)
      .then((line) => live && setLoaded({ uci: choice, line }))
      .catch(() => live && setLoaded({ uci: choice, failed: true }));
    return () => {
      live = false;
    };
  }, [fen, choice, preset, attempt]);
  const line = preset ?? (loaded?.uci === choice ? loaded.line : undefined);
  const failed = !preset && loaded?.uci === choice && loaded.failed;
  const moves = useMemo(() => line?.moves ?? [], [line]);
  const last = moves.length - 1;
  const at = Math.min(step, Math.max(0, last));

  // Play the line once when it arrives, unless the viewer prefers less motion.
  useEffect(() => {
    if (!moves.length) return;
    setStep(0);
    setPlaying(
      moves.length > 1 &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  }, [moves]);
  useEffect(() => {
    if (!playing) return;
    if (at >= last) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setStep(at + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, at, last]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        event.shiftKey ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            event.target.closest("input, select, textarea, [role=dialog]")))
      )
        return;
      const delta =
        event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (!delta || !moves.length) return;
      event.preventDefault();
      setPlaying(false);
      setStep((s) => Math.max(0, Math.min(last, Math.min(s, last) + delta)));
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [moves.length, last]);

  const summary = describeLine(e, choice === e.best ? line : e.line);
  const byBest = people.filter((p) => p.uci === e.best).map((p) => p.name);
  const byAlt = people
    .map((p) => ({ name: p.name, note: foundNote(e, e.grades[p.uci]), san: e.grades[p.uci]?.san }))
    .filter((p) => p.note);
  const alt = e.alternatives?.find((a) => a.uci === choice);
  const move = moves[at];
  const ended = at === last && line?.end;

  return (
    <section className="best-line" aria-label="Engine best line">
      <header className="best-line-head">
        <div className="min-w-0">
          <p className="eyebrow">
            {summary.title}
            {summary.tag && <span className="best-line-tag">{summary.tag}</span>}
          </p>
          <p className="best-line-move">
            <strong className="font-mono">{e.bestSan}</strong>
            <span className="font-mono">{formatScore(e.bestScore)}</span>
          </p>
        </div>
        <p className="best-line-who">
          {byBest.length
            ? "Found by " + list(byBest)
            : byAlt.length
              ? "Nobody played it, but not a miss"
              : people.length
                ? "Nobody found it"
                : ""}
        </p>
      </header>
      {byAlt.length > 0 && (
        <ul className="best-line-alts-found">
          {byAlt.map((p) => (
            <li key={p.name}>
              {p.name} · <span className="font-mono">{p.san}</span>: {p.note}
            </li>
          ))}
        </ul>
      )}
      <div className="reveal-board">
        <ChessBoard
          fen={move?.after ?? fen}
          orientation={orientation}
          highlightLast={move ? { from: move.from, to: move.to } : undefined}
          marker={
            move && at === 0
              ? { square: move.to, grade: alt ? "great" : "best" }
              : undefined
          }
        />
      </div>
      {!line && !failed && (
        <p className="sub animate-pulse" role="status">
          Finding the best line…
        </p>
      )}
      {failed && (
        <p className="sub">
          Stockfish couldn’t run in this browser.{" "}
          <button className="underline font-bold" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
      {moves.length > 0 && (
        <>
          <ol className="best-line-moves" aria-label={(alt ? "Line after " + alt.san : "Best line") + " moves"}>
            {moves.map((m, i) => (
              <li key={i}>
                {(m.color === "w" || i === 0) && (
                  <span className="best-line-number">
                    {m.number}
                    {m.color === "w" ? "." : "…"}
                  </span>
                )}
                <button
                  type="button"
                  className="best-line-ply"
                  aria-pressed={i === at}
                  aria-label={m.label}
                  onClick={() => {
                    setPlaying(false);
                    setStep(i);
                  }}
                >
                  {m.san}
                </button>
              </li>
            ))}
          </ol>
          <div className="best-line-controls">
            <button className="chip !px-2.5" aria-label="First move" disabled={at === 0} onClick={() => { setPlaying(false); setStep(0); }}>«</button>
            <button className="chip !px-2.5" aria-label="Previous move" aria-keyshortcuts="ArrowLeft" disabled={at === 0} onClick={() => { setPlaying(false); setStep(at - 1); }}>←</button>
            <button
              className="chip"
              aria-label={playing ? "Pause" : "Play line"}
              disabled={last < 1}
              onClick={() => {
                if (playing) return setPlaying(false);
                if (at >= last) setStep(0);
                setPlaying(true);
              }}
            >
              {playing ? "❚❚ Pause" : "▶ Play"}
            </button>
            <button className="chip !px-2.5" aria-label="Next move" aria-keyshortcuts="ArrowRight" disabled={at >= last} onClick={() => { setPlaying(false); setStep(at + 1); }}>→</button>
            <button className="chip !px-2.5" aria-label="Last move" disabled={at >= last} onClick={() => { setPlaying(false); setStep(last); }}>»</button>
          </div>
          {ended && (
            <p className="best-line-end" role="status">
              {line?.end === "mate" ? "Checkmate." : "Draw."}
            </p>
          )}
          {!alt && summary.note && <p className="sub">{summary.note}</p>}
        </>
      )}
      {(e.alternatives?.length ?? 0) > 0 && (
        <div className="best-line-alts" aria-label="Other good moves">
          <span className="eyebrow">Also works</span>
          {alt && (
            <button className="chip" onClick={() => setChoice(e.best)}>
              ★ {e.bestSan}
            </button>
          )}
          {e.alternatives!.map((a) => (
            <button
              key={a.uci}
              className="chip"
              aria-pressed={choice === a.uci}
              onClick={() => setChoice(a.uci)}
            >
              <span className="font-mono">{a.san}</span>{" "}
              <span className="font-mono text-xs">{formatScore(a.score)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

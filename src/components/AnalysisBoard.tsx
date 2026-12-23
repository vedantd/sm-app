"use client";

import { UiIcon } from "./UiIcon";
/**
 * The one analysis board: a start position plus a linear move list with a
 * cursor, a live eval bar and the engine's top lines. Presets ("Your move",
 * "Best line", "Game") load a line on its first move and never play on by
 * themselves; Play steps through and pauses at the preset's key move. Any
 * move played on the board (drag or tap) replaces what came after the cursor.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChessBoard, type Arrow, type ArrowTone } from "@/components/ChessBoard";
import { EvalBar } from "@/components/EvalBar";
import { lineFrom } from "@/lib/engine";
import { formatScore, type GradeLabel } from "@/lib/grading";
import { arrowDelta } from "@/lib/keys";
import { useLiveEval } from "@/lib/use-live-eval";

const STEP_MS = 900;
const MAX_PLIES = 400;

/** Move only the horizontal strip; scrollIntoView would also jump the page. */
function keepSelectedVisible(strip: HTMLElement | null, reset = false) {
  if (!strip) return;
  if (reset) { strip.scrollLeft = 0; return; }
  const selected = strip.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (!selected) return;
  const bounds = strip.getBoundingClientRect(), item = selected.getBoundingClientRect();
  if (item.left < bounds.left) strip.scrollLeft -= bounds.left - item.left + 4;
  else if (item.right > bounds.right) strip.scrollLeft += item.right - bounds.right + 4;
}

export type Preset = {
  id: string;
  label: string;
  ucis: string[];
  /** 1-based ply where playback pauses: where the idea lands. */
  keyPly?: number;
  /** Initial cursor for a guided review (0 = before the first move). */
  startPly?: number;
  tone?: ArrowTone;
  /** The line is still being computed. */
  loading?: boolean;
  disabled?: boolean;
  moveGrades?: Record<number, "strong" | "inaccuracy" | "mistake">;
  /** Rendered under the board while this preset is active, given the ply. */
  footer?: (ply: number) => ReactNode;
};

function sameStart(a: string[], b: string[]) {
  return a.every((u, i) => b[i] === u);
}

export function AnalysisBoard({
  fen,
  orientation: initialOrientation,
  presets,
  initial,
  request,
  startArrows = [],
  grades = {},
  menu,
  keys = true,
  label = "Analysis board",
  engineInitially = true,
  compact = false,
  guided = false,
  exploring = false,
  autoplay = false,
  autoStart = true,
}: {
  fen: string;
  orientation: "w" | "b";
  presets: Preset[];
  /** Preset id to open on. */
  initial?: string;
  /** Load a preset from outside (e.g. "Show me"); bump `n` to repeat. */
  request?: { id: string; n: number; ply?: number; play?: boolean };
  /** Arrows on the start position. */
  startArrows?: Arrow[];
  /** Grade per first move from the start position, for markers. */
  grades?: Record<string, GradeLabel>;
  menu?: ReactNode;
  /** Respond to Left/Right arrow keys. */
  keys?: boolean;
  label?: string;
  engineInitially?: boolean;
  /** Single-board result view with concise controls and immediately visible engine lines. */
  compact?: boolean;
  /** Review playback is read-only until the viewer explicitly explores. */
  guided?: boolean;
  exploring?: boolean;
  /** Play each line from its start as soon as it is shown: on first view, when
   * switching lines, and when an engine line is chosen. Pause/step still work. */
  autoplay?: boolean;
  /** Keep the first view paused while allowing explicit line playback. */
  autoStart?: boolean;
}) {
  const [active, setActive] = useState<string | undefined>(initial ?? presets[0]?.id);
  const [custom, setCustom] = useState<string[] | null>(null);
  // With no explicit request on first view, the opening line plays itself.
  const firstAuto = autoplay && autoStart && !request;
  const [cursor, setCursor] = useState<number | null>(
    request?.ply ?? (firstAuto ? presets.find((p) => p.id === (initial ?? presets[0]?.id))?.startPly ?? 0 : null),
  );
  const [playTo, setPlayTo] = useState<number | null>(firstAuto ? MAX_PLIES : null);
  const [pulse, setPulse] = useState(0);
  const [flip, setFlip] = useState(false);
  const [engine, setEngine] = useState(engineInitially);
  const [seen, setSeen] = useState(request?.n);
  const presetsRef = useRef<HTMLDivElement>(null), movesRef = useRef<HTMLOListElement>(null);

  function load(id?: string, ply?: number, auto = false) {
    setActive(id);
    setCustom(null);
    // Autoplay starts at the line's own start so the whole idea is shown.
    setCursor(ply ?? (auto ? presets.find((p) => p.id === id)?.startPly ?? 0 : null));
    setPlayTo(auto ? MAX_PLIES : null);
  }
  if (request && request.n !== seen) {
    setSeen(request.n);
    // An explicit ply is a jump to that move; otherwise the line plays itself.
    load(request.id, request.ply, !!request.play || (autoplay && request.ply === undefined));
    setPulse(request.n);
  }

  const preset = presets.find((p) => p.id === active);
  const moves = useMemo(() => custom ?? preset?.ucis ?? [], [custom, preset?.ucis]);
  const line = useMemo(() => lineFrom(fen, moves, MAX_PLIES), [fen, moves]);
  const last = line.moves.length;
  const at = Math.max(0, Math.min(last, cursor ?? preset?.startPly ?? Math.min(1, last)));
  const move = at ? line.moves[at - 1] : undefined;
  const current = move?.after ?? fen;
  const orientation = flip ? (initialOrientation === "w" ? "b" : "w") : initialOrientation;
  const engineActive = guided ? exploring : engine;
  const { evaluation: live, failed, retry } = useLiveEval(current, engineActive);
  const keyPly = !custom ? preset?.keyPly : undefined;
  useEffect(() => {
    if (guided) keepSelectedVisible(presetsRef.current);
  }, [guided, active, custom]);
  useEffect(() => {
    if (guided) keepSelectedVisible(movesRef.current, at === 0);
  }, [guided, at, active]);

  function go(ply: number) {
    setPlayTo(null);
    setCursor(Math.max(0, Math.min(last, ply)));
  }

  const playing = playTo !== null && at < playTo && at < last;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setCursor(at + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, at]);

  useEffect(() => {
    if (!keys) return;
    function key(event: KeyboardEvent) {
      const delta = arrowDelta(event);
      if (!delta) return;
      event.preventDefault();
      setPlayTo(null);
      setCursor(Math.max(0, Math.min(last, at + delta)));
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [keys, at, last]);

  function play(ucis: string[], explore = false) {
    const next = [...moves.slice(0, at), ...ucis];
    if (explore || !sameStart(next, moves)) setCustom(next);
    // Choosing an engine line shows how it unfolds without another click.
    setPlayTo(autoplay && ucis.length > 1 ? MAX_PLIES : null);
    setCursor(at + 1);
  }

  const engineArrow: Arrow[] =
    engineActive && live?.lines[0]
      ? [{ from: live.lines[0].uci.slice(0, 2), to: live.lines[0].uci.slice(2, 4), tone: "engine" }]
      : [];
  const guidedNext = guided && !exploring && !custom && line.moves[at];
  const arrows: Arrow[] = guidedNext ? [{from: guidedNext.from, to: guidedNext.to, tone: preset?.tone ?? "best"}] :
    at === 0 && startArrows.length && !custom && !guided ? startArrows : engineArrow;
  const firstGrade = at === 1 ? grades[moves[0]] : undefined;
  const target = keyPly && at < keyPly ? keyPly : last;
  const ended = at === last && line.end;
  const shownLines = live?.lines.map((l) => ({
    ...l,
    moves: lineFrom(current, l.pv, 6).moves,
  }));

  return (
    <section className={"analysis" + (compact ? " analysis-compact" : "")} aria-label={label}>
      {presets.length > 1 && (
        <div className="analysis-presets" aria-label="Lines" ref={presetsRef}>
          {presets.map((p) => (
            <button
              key={p.id}
              className="chip"
              aria-pressed={active === p.id && !custom}
              data-preset={p.id}
              disabled={p.disabled}
              onClick={() => load(p.id, undefined, autoplay)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div className="analysis-stage">
        {engineActive && (
          <EvalBar
            score={live?.score}
            orientation={orientation}
            pending={!live && !failed}
            done={!!live?.done}
          />
        )}
        <div className="min-w-0 flex-1">
          <ChessBoard
            fen={current}
            orientation={orientation}
            interactive={(!guided || exploring) && (!line.end || at < last)}
            readOnly={guided && !exploring}
            onMoveSelect={(m) => play([m.uci])}
            highlightLast={move ? { from: move.from, to: move.to } : undefined}
            marker={move && firstGrade ? { square: move.to, grade: firstGrade } : undefined}
            arrows={arrows}
          />
        </div>
      </div>
      {preset?.loading && !custom && last <= 1 && (
        <p className="sub animate-pulse" role="status">
          Finding the line…
        </p>
      )}
      {line.moves.length > 0 && (
        <ol className="best-line-moves" aria-label="Moves" ref={movesRef}>
          {line.moves.map((m, i) => (
            <li key={i + m.uci}>
              {(m.color === "w" || i === 0) && (
                <span className="best-line-number">
                  {m.number}
                  {m.color === "w" ? "." : "…"}
                </span>
              )}
              <button
                type="button"
                className="best-line-ply"
                data-quality={!custom ? preset?.moveGrades?.[i] : undefined}
                aria-pressed={i + 1 === at}
                aria-label={m.label + (!custom && preset?.moveGrades?.[i] ? " · " + preset.moveGrades[i] : "")}
                onClick={() => go(i + 1)}
              >
                {m.san}
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="analysis-toolbar">
        <button className="chip" aria-label="Start position" disabled={at === 0} onClick={() => go(0)}>«</button>
        <button className="chip" aria-label="Previous move" aria-keyshortcuts="ArrowLeft" disabled={at === 0} onClick={() => go(at - 1)}>←</button>
        <button
          key={pulse}
          className={"chip" + (pulse && !playing && at < target ? " analysis-play-pulse" : "")}
          aria-label={playing ? "Pause" : "Play line"}
          disabled={last < 1 || (at >= last && !playing)}
          onClick={() => {
            setPulse(0);
            if (playing) return setPlayTo(null);
            setPlayTo(target);
          }}
        >
          <UiIcon name={playing ? "pause" : "play"}/> {!compact && (playing ? "Pause" : "Play")}
        </button>
        <button className="chip" aria-label="Next move" aria-keyshortcuts="ArrowRight" disabled={at >= last} onClick={() => go(at + 1)}>→</button>
        {!compact && <button className="chip" aria-label="Last move" disabled={at >= last} onClick={() => go(last)}>»</button>}
        <button className="chip" aria-label="Flip board" onClick={() => setFlip((f) => !f)}><UiIcon name="flip"/></button>
        {!guided && <button className="chip" aria-pressed={engine} onClick={() => setEngine((e) => !e)}>{compact ? engine ? "Engine on" : "Engine off" : "Engine"}</button>}
        {menu}
      </div>
      {ended && (
        <p className="best-line-end" role="status">
          {line.end === "mate" ? "Checkmate." : "Draw."}
        </p>
      )}
      {custom && (
        <p className="analysis-status">
          <span>{compact ? "Exploring a new line" : "Your own line"}</span>
          <button className="font-bold underline" onClick={() => load(active)}>
            {compact ? "Reset line" : "Back to the puzzle"}
          </button>
        </p>
      )}
      {compact && engineActive && <div className="flex items-center justify-between gap-2 pt-1">
        <h3 className="text-sm font-extrabold">{guided ? "Engine at current position" : "Engine lines"}</h3>
        <span className="text-xs font-semibold text-ink/60">{live?.done ? "Stockfish · depth " + live.depth : "Stockfish"}</span>
      </div>}
      {engineActive && failed && <p className="sub" role="status">Engine analysis unavailable. <button className="font-bold underline" onClick={retry}>Retry analysis</button></p>}
      {compact && engineActive && !failed && !live && <p className="sub" role="status">Finding continuations…</p>}
      {compact && engineActive && live?.done && !shownLines?.length && <p className="sub">No further moves in this position.</p>}
      {engineActive && shownLines && shownLines.length > 0 && (
        <div className="analysis-lines" aria-label="Engine lines">
          {shownLines.map((l, index) => (
            <button
              key={l.uci}
              type="button"
              className="analysis-line"
              onClick={() => play(l.pv.slice(0, 10), compact)}
              aria-label={compact ? "Explore " + l.san + " engine line" : undefined}
            >
              <span className={"analysis-line-score" + (l.score < 0 ? " is-black" : "")}>
                {formatScore(l.score)}
              </span>
              <span className="analysis-line-moves">
                {compact && index === 0 && <span className="analysis-best-label">Best </span>}
                {l.moves.map((m, i) => (i === 0 || m.color === "w" ? m.label : m.san)).join(" ")}
              </span>
            </button>
          ))}
          <p className="analysis-status py-1">
            <span>Depth {live?.depth} · + White / − Black</span>
            {!live?.done && <span className="animate-pulse">thinking…</span>}
          </p>
        </div>
      )}
      {!custom && preset?.footer?.(at)}
    </section>
  );
}

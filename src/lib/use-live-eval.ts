"use client";
/**
 * Live engine evaluation for an analysis board. The search starts 150ms after
 * the fen settles, stops when the fen changes or the tab is hidden, and the
 * final result is cached per fen for the session. Positions already graded by
 * useLocalEvaluation show their score immediately while the search runs.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { Chess } from "chess.js";
import { analyzeLive, terminalEval, type EngineLine, type LiveEval } from "./engine";
import { scoreOf } from "./grading";
import { cachedLine, settledPositions } from "./use-local-evaluation";

const DEBOUNCE_MS = 150;
const finished = new Map<string, LiveEval>();

function seed(fen: string): LiveEval | undefined {
  const done = finished.get(fen) ?? terminalEval(fen);
  if (done) return done;
  const position = settledPositions.get(fen);
  if (!position) return;
  const white = new Chess(fen).turn() === "w" ? 1 : -1;
  const lines = position.moves.slice(0, 3).map((m) => ({
    uci: m.uci,
    san: m.san,
    score: scoreOf(m) * white,
    pv: [m.uci],
  }));
  return { depth: position.depth, score: lines[0]?.score ?? 0, lines, done: false };
}

function subscribe(change: () => void) {
  document.addEventListener("visibilitychange", change);
  return () => document.removeEventListener("visibilitychange", change);
}
const useVisible = () =>
  useSyncExternalStore(subscribe, () => !document.hidden, () => true);

export function useLiveEval(fen: string | undefined, enabled = true, searchMoves?: string[]) {
  // A restricted root search is never interchangeable with the full-position cache.
  const restriction = searchMoves?.length ? [...new Set(searchMoves)].sort().join(" ") : "";
  const key = fen ? fen + (restriction ? "|" + restriction : "") : undefined;
  const visible = useVisible();
  const [live, setLive] = useState<{ key: string; e: LiveEval }>();
  const [failure, setFailure] = useState<{key: string; attempt: number}>();
  const [attempt, setAttempt] = useState(0);
  const run = enabled && visible && !!key && !finished.has(key);
  useEffect(() => {
    if (!run || !fen || !key) return;
    let active = true;
    let search: ReturnType<typeof analyzeLive> | undefined;
    const timer = setTimeout(() => {
      try {
        search = analyzeLive(fen, {
          ...(restriction ? { searchMoves: restriction.split(" ") } : {}),
          onUpdate: (e) => {
            if (!active) return;
            if (e.done) finished.set(key, e);
            setLive({ key, e });
          },
        });
        void search.done.then(result => {
          if (active && !result) setFailure({key, attempt});
        });
      } catch {
        if (active) setFailure({key, attempt});
      }
    }, DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
      search?.stop();
    };
  }, [fen, key, restriction, run, attempt]);
  const evaluation = fen && key && enabled ? finished.get(key) ?? (live?.key === key ? live.e : restriction ? undefined : seed(fen)) : undefined;
  return { evaluation, failed: !!(key && enabled && failure?.key === key && failure.attempt === attempt && !evaluation?.done), retry: () => setAttempt(n => n + 1) };
}

/** The engine line after `uci` in `fen` (shared cache), or undefined while it loads. */
export function useLine(fen: string, uci: string | undefined) {
  const [state, setState] = useState<{ key: string; line?: EngineLine; failed?: boolean }>();
  const key = fen + "|" + uci;
  useEffect(() => {
    if (!uci) return;
    let live = true;
    cachedLine(fen, uci)
      .then((line) => live && setState({ key, line }))
      .catch(() => live && setState({ key, failed: true }));
    return () => {
      live = false;
    };
  }, [fen, uci, key]);
  const current = state?.key === key ? state : undefined;
  return { line: current?.line, failed: !!current?.failed };
}

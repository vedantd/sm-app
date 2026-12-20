"use client";
/**
 * Runs the engine over a whole game when the moment picker opens and returns
 * suggested moments plus the game eval. The eval is stored on the draft so
 * publish() can save it and the share page skips re-analyzing. Results are
 * cached per game for the session (module-level, survives React strict mode).
 */
import { useEffect, useState } from "react";
import type { Moment } from "./chess-utils";
import { analyzeGame, analyzeTop } from "./engine";
import type { GameEval, MoveEval } from "./mock-data";
import { suggestMoments, type Suggestion } from "./moments";

type Result = { suggestions: Suggestion[]; gameEval: GameEval };
const cache = new Map<string, Promise<Result>>();
const watchers = new Map<string, (done: number, total: number) => void>();

async function analyze(
  moves: Moment[],
  side: "w" | "b",
  onProgress: (done: number, total: number) => void,
): Promise<Result> {
  const own = moves.filter((m) => m.color === side);
  const total = moves.length + 1 + own.length;
  const evals = await analyzeGame(
    [moves[0].before, ...moves.map((m) => m.after)],
    (done) => onProgress(done, total),
  );
  const tops = new Map<number, MoveEval[]>();
  for (const m of own) {
    tops.set(m.index, await analyzeTop(m.before, 2));
    onProgress(moves.length + 1 + tops.size, total);
  }
  return {
    suggestions: suggestMoments(moves, side, evals.plies, tops),
    gameEval: { depth: evals.depth, plies: evals.plies.slice(1) },
  };
}

/** Engine-picked shareable moments for one game, analyzed once per session. */
export function useMoments(key: string, moves: Moment[], side: "w" | "b", enabled = true) {
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const watch = (d: number, t: number) => setProgress([d, t]);
    watchers.set(key, watch);
    let job = cache.get(key);
    if (!job) {
      job = analyze(moves, side, (d, t) => watchers.get(key)?.(d, t));
      cache.set(key, job);
      job.catch(() => cache.delete(key));
    }
    job
      .then((r) => live && setResult(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (watchers.get(key) === watch) watchers.delete(key);
    };
  }, [key, moves, side, enabled]);
  return { progress, result, failed };
}

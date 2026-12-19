"use client";
/**
 * V1 never stores engine grades on the server, so the reveal grades the
 * played moves in the viewer's own browser. It only runs after the viewer has
 * played (the reveal is gated on their attempt), so it cannot spoil anything,
 * and nothing is sent back. The position is graded first so the summary shows
 * quickly; the whole-game eval for the chart follows. Results are cached per
 * challenge for the session.
 */
import { useEffect, useState } from "react";
import { v1Mode } from "./api/compat";
import { readGame } from "./chess-utils";
import { analyzeGame, analyzePosition } from "./engine";
import { evaluationFor, type Evaluation } from "./grading";
import type { GameEval, PositionEval } from "./mock-data";
import type { ChallengeView } from "./social-types";

const MAX_CHART_PLIES = 160;
const positions = new Map<string, Promise<PositionEval>>();
const games = new Map<string, Promise<GameEval | undefined>>();

function cached<T>(map: Map<string, Promise<T>>, key: string, run: () => Promise<T>) {
  let job = map.get(key);
  if (!job) {
    job = run();
    map.set(key, job);
    job.catch(() => map.delete(key));
  }
  return job;
}

function gameEval(pgn: string) {
  if (!pgn) return Promise.resolve(undefined);
  const { moves } = readGame(pgn);
  if (!moves.length || moves.length > MAX_CHART_PLIES) return Promise.resolve(undefined);
  return analyzeGame([moves[0].before, ...moves.map((m) => m.after)], undefined, { depth: 8 })
    .then((e) => ({ depth: e.depth, plies: e.plies.slice(1) }));
}

export type LocalEvaluation = {
  evaluation?: Evaluation;
  grading: boolean;
  failed: boolean;
  retry: () => void;
};

/** Grades for the moves in `c`, from the server when present, else computed here. */
export function useLocalEvaluation(
  c: ChallengeView,
  extra: string[] = [],
  enabled = true,
): LocalEvaluation {
  const local = enabled && v1Mode && !c.evaluation;
  const ucis = [c.answerUci, ...c.replies.map((r) => r.uci), ...extra];
  const key = ucis.join(",");
  const [state, setState] = useState<{ key: string; position?: PositionEval; game?: GameEval; done: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!local) return;
    let live = true;
    cached(positions, c.fen, () => analyzePosition(c.fen))
      .then((position) => {
        if (!live) return;
        setState({ key, position, done: false });
        return cached(games, c.token, () => gameEval(c.gamePgn)).then(
          (game) => live && setState({ key, position, game, done: true }),
        );
      })
      .catch(() => live && setState((s) => ({ key, position: s?.position, game: s?.game, done: true })));
    return () => {
      live = false;
    };
  }, [local, c.fen, c.token, c.gamePgn, key, attempt]);
  const retry = () => {
    setState(undefined);
    setAttempt((n) => n + 1);
  };
  if (!local) return { evaluation: c.evaluation, grading: false, failed: false, retry };
  const current = state?.key === key ? state : undefined;
  return {
    evaluation: current?.position && evaluationFor(current.position, ucis, current.game),
    grading: !current?.done,
    failed: !!current?.done && !current.position,
    retry,
  };
}

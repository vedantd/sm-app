/**
 * Ordinary one-move challenges do not store server grades, so the reveal grades the
 * played moves in the viewer's own browser. It only runs after the viewer has
 * played (the reveal is gated on their attempt), so it cannot spoil anything,
 * and nothing is sent back. The position is graded first so the summary shows
 * quickly, then the engine's best line, then the whole-game eval for the
 * chart. Results are cached per challenge for the session.
 */
import { useEffect, useState } from "react";
import { v1Mode } from "./api/compat";
import { readGame } from "./chess-utils";
import { analyzeGame, analyzePosition, bestLine, type EngineLine } from "./engine";
import { evaluationFor, type Evaluation } from "./grading";
import type { GameEval, PositionEval } from "./mock-data";
import type { ChallengeView } from "./social-types";

const MAX_CHART_PLIES = 160;
const positions = new Map<string, Promise<PositionEval>>();
/** Finished position analyses by fen, so a live board can start from them. */
export const settledPositions = new Map<string, PositionEval>();
const games = new Map<string, Promise<GameEval | undefined>>();
const lines = new Map<string, Promise<EngineLine>>();

function cached<T>(map: Map<string, Promise<T>>, key: string, run: () => Promise<T>) {
  let job = map.get(key);
  if (!job) {
    job = run();
    map.set(key, job);
    job.catch(() => map.delete(key));
  }
  return job;
}

/** The engine line after `uci` in `fen`, shared by every view in the session. */
export function cachedLine(fen: string, uci: string) {
  return cached(lines, fen + "|" + uci, () => bestLine(fen, uci));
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

type State = {
  key: string;
  position?: PositionEval;
  line?: EngineLine;
  game?: GameEval;
  done: boolean;
};

/**
 * Grades for the moves in `c`, from the server when present, else computed
 * here. `focus` moves get their engine line fetched before the game chart,
 * so the "what goes wrong" explanation is ready early.
 */
export function useLocalEvaluation(
  c: ChallengeView,
  extra: string[] = [],
  enabled = true,
  focus: string[] = [],
): LocalEvaluation {
  const focusKey = focus.join(",");
  const local = enabled && v1Mode && !c.evaluation;
  const ucis = [c.answerUci, ...c.replies.map((r) => r.uci), ...extra];
  const key = c.token + "|" + c.fen;
  const [state, setState] = useState<State>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!local) return;
    let live = true;
    const update = (s: Partial<State>) =>
      live && setState((prev) => ({ ...(prev?.key === key ? prev : {}), key, done: false, ...s }));
    cached(positions, c.fen, () => analyzePosition(c.fen))
      .then(async (position) => {
        settledPositions.set(c.fen, position);
        update({ position });
        const line = await cachedLine(c.fen, position.best).catch(() => undefined);
        update({ line });
        for (const uci of focusKey ? focusKey.split(",") : []) {
          if (uci !== position.best) await cachedLine(c.fen, uci).catch(() => undefined);
        }
        if (!live) return;
        const game = await cached(games, c.token, () => gameEval(c.gamePgn));
        update({ game, done: true });
      })
      .catch(() => update({ done: true }));
    return () => {
      live = false;
    };
  }, [local, c.fen, c.token, c.gamePgn, key, focusKey, attempt]);
  const retry = () => {
    setState(undefined);
    setAttempt((n) => n + 1);
  };
  if (!local) return { evaluation: c.evaluation, grading: false, failed: false, retry };
  const current = state?.key === key ? state : undefined;
  const evaluation =
    current?.position && evaluationFor(current.position, ucis, current.game);
  return {
    evaluation: evaluation && { ...evaluation, line: current?.line },
    grading: !current?.done,
    failed: !!current?.done && !current.position,
    retry,
  };
}

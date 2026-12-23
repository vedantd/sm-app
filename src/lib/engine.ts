/**
 * Browser-side Stockfish (WASM) wrapper. CLIENT ONLY: it spawns a Web Worker.
 *
 * - Engine files live in public/engine/ and are copied from node_modules by
 *   scripts/copy-engine.mjs on `npm install` (they are gitignored).
 * - Single-threaded "lite" build, so no COOP/COEP headers are needed.
 * - We speak UCI over postMessage. All calls are serialized through `job()`
 *   because one worker can only search one position at a time.
 * - Server-side defensive challenges use their own native Stockfish. For the legacy demo, results are computed
 *   in the sender's browser at share time and validated server-side
 *   (cleanPositionEval / cleanGameEval in lib/server/social.ts) before being
 *   stored. Ordinary one-move challenges store no grades: each viewer's browser grades the reveal
 *   locally after they have played (lib/use-local-evaluation.ts).
 *
 * Entry points: analyzePosition (score every legal move), analyzeGame
 * (eval after every ply), analyzeTop (top-N moves), bestMove (engine reply
 * for practice mode), analyzeLive (streaming, stoppable analysis board).
 */
import { Chess } from "chess.js";
import type { Moment } from "./chess-utils";
import type { GameEval, MoveEval, PositionEval } from "./mock-data";
import { scoreOf } from "./grading";

const ENGINE_NAME = "Stockfish 19 lite";
const ENGINE_URL = "/engine/stockfish-19-lite-single.js";

type InfoLine = {
  depth: number;
  multipv: number;
  cp?: number;
  mate?: number;
  move: string;
  /** The whole principal variation, first move included. */
  pv: string[];
};
/** Parse one UCI `info` line that carries a score and a principal variation. */
function parseInfo(line: string): InfoLine | undefined {
  if (!line.startsWith("info ") || line.includes(" bound ")) return;
  const depth = line.match(/ depth (\d+)/),
    score = line.match(/ score (cp|mate) (-?\d+)/),
    pv = line.match(/ pv (.+)$/);
  if (!depth || !score || !pv) return;
  const multipv = Number(line.match(/ multipv (\d+)/)?.[1] ?? 1);
  const value = Number(score[2]);
  const moves = pv[1].trim().split(/\s+/);
  return {
    depth: Number(depth[1]),
    multipv,
    move: moves[0],
    pv: moves,
    ...(score[1] === "cp" ? { cp: value } : { mate: value }),
  };
}

type LineMove = Moment;
export type EngineLine = {
  moves: LineMove[];
  /** How the line finishes inside the shown moves, if it does. */
  end?: "mate" | "draw";
};
/**
 * Plays `ucis` from `fen`, stopping at the first illegal move, at `max`
 * half-moves, or when the game ends (checkmate, stalemate, repetition,
 * insufficient material). Pure: safe in tests and on the server.
 */
export function lineFrom(fen: string, ucis: string[], max = 8): EngineLine {
  const chess = new Chess(fen);
  const moves: LineMove[] = [];
  for (const uci of ucis) {
    if (moves.length >= max || chess.isGameOver()) break;
    let m;
    try {
      m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
    const number = Number(m.before.split(" ")[5]);
    moves.push({
      index: moves.length,
      number,
      color: m.color,
      label: number + (m.color === "w" ? ". " : "... ") + m.san,
      san: m.san,
      uci: m.lan,
      before: m.before,
      after: m.after,
      from: m.from,
      to: m.to,
    });
  }
  return {
    moves,
    end: chess.isCheckmate() ? "mate" : chess.isDraw() || chess.isStalemate() ? "draw" : undefined,
  };
}
/** Build a PositionEval from the engine's output for every legal move. */
function collectPosition(
  fen: string,
  lines: string[],
  includePv = false,
): PositionEval | undefined {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  const latest = new Map<string, InfoLine>();
  for (const line of lines) {
    const info = parseInfo(line);
    if (info) latest.set(info.move, info);
  }
  const moves: MoveEval[] = [];
  for (const m of legal) {
    const uci = m.from + m.to + (m.promotion ?? "");
    const info = latest.get(uci);
    if (!info) return;
    moves.push({ uci, san: m.san, cp: info.cp, mate: info.mate, ...(includePv ? {pv:info.pv.slice(0,5)} : {}) });
  }
  moves.sort((a, b) => scoreOf(b) - scoreOf(a));
  return {
    engine: ENGINE_NAME,
    depth: Math.min(...[...latest.values()].map((i) => i.depth)),
    best: moves[0].uci,
    moves,
  };
}
type Listener = (line: string) => void;
let worker: Worker | undefined;
let ready: Promise<void> | undefined;
const listeners = new Set<Listener>();
let queue: Promise<unknown> = Promise.resolve();

function reset() {
  worker?.terminate();
  worker = undefined;
  ready = undefined;
  listeners.clear();
}
function send(command: string) {
  worker!.postMessage(command);
}
function waitFor(match: (line: string) => boolean, ms: number) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      listeners.delete(listener);
      reject(new Error("Engine timed out."));
    }, ms);
    const listener = (line: string) => {
      if (!match(line)) return;
      clearTimeout(timer);
      listeners.delete(listener);
      resolve();
    };
    listeners.add(listener);
  });
}
function boot() {
  if (ready) return ready;
  if (typeof Worker === "undefined")
    return Promise.reject(new Error("Engine unavailable."));
  worker = new Worker(ENGINE_URL);
  worker.onmessage = (e) => {
    const line = String(e.data);
    for (const l of [...listeners]) l(line);
  };
  worker.onerror = () => reset();
  ready = (async () => {
    const ok = waitFor((l) => l === "uciok", 15000);
    send("uci");
    await ok;
  })().catch((e) => {
    reset();
    throw e;
  });
  return ready;
}
/** Runs jobs one at a time; a failed job tears the worker down. */
function job<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    await boot();
    try {
      return await fn();
    } catch (e) {
      reset();
      throw e;
    }
  });
  queue = run.catch(() => {});
  return run;
}
async function search(fen: string, multipv: number, go: string, ms: number) {
  const lines: string[] = [];
  const collect: Listener = (l) => {
    if (l.startsWith("info ")) lines.push(l);
  };
  listeners.add(collect);
  try {
    const isReady = waitFor((l) => l === "readyok", 5000);
    send("setoption name MultiPV value " + multipv);
    send("position fen " + fen);
    send("isready");
    await isReady;
    const done = waitFor((l) => l.startsWith("bestmove"), ms);
    send("go " + go);
    await done;
    return lines;
  } finally {
    listeners.delete(collect);
  }
}

/** Download and compile the engine ahead of time without searching. */
export function warmEngine() {
  boot().catch(() => {});
}

/** Score every legal move of a position. */
export function analyzePosition(
  fen: string,
  { depth = 12, movetime = 6000, includePv = false } = {},
): Promise<PositionEval> {
  const count = new Chess(fen).moves().length;
  if (!count) return Promise.reject(new Error("No legal moves."));
  return job(async () => {
    send("ucinewgame");
    const lines = await search(
      fen,
      count,
      `depth ${depth} movetime ${movetime}`,
      movetime + 6000,
    );
    const result = collectPosition(fen, lines, includePv);
    if (!result) throw new Error("Engine returned an incomplete analysis.");
    return result;
  });
}

/** Must run inside job(): one search for the engine's move. */
async function nextMove(fen: string, movetime: number) {
  let best = "";
  const done = waitFor((l) => {
    if (!l.startsWith("bestmove")) return false;
    best = l.split(" ")[1] ?? "";
    return true;
  }, movetime + 6000);
  const isReady = waitFor((l) => l === "readyok", 5000);
  send("setoption name MultiPV value 1");
  send("position fen " + fen);
  send("isready");
  await isReady;
  send("go movetime " + movetime);
  await done;
  if (!best || best === "(none)") throw new Error("No engine move.");
  return best;
}

/** The engine's move in a position, for playing on against it. */
export function bestMove(
  fen: string,
  { movetime = 800 } = {},
): Promise<string> {
  return job(() => nextMove(fen, movetime));
}

/**
 * The line that follows `first` (normally the graded best move, so the line
 * and the grades always agree): one deeper search for the principal
 * variation, then short single-move searches if that came back shorter than
 * `plies`. Stops early at mate or a draw. A failure after the first move
 * returns what was found rather than throwing.
 */
export function bestLine(
  fen: string,
  first: string,
  { plies = 8, depth = 16, movetime = 3500, step = 500 } = {},
): Promise<EngineLine> {
  const start = lineFrom(fen, [first], 1);
  if (!start.moves.length) return Promise.reject(new Error("Illegal move."));
  if (start.end || plies <= 1 || new Chess(fen).moves().length === 1)
    return Promise.resolve(start);
  return job(async () => {
    let ucis = [first];
    try {
      const after = start.moves[0].after;
      const lines = await search(after, 1, `depth ${depth} movetime ${movetime}`, movetime + 6000);
      const pv = lines.map(parseInfo).filter((i) => i?.multipv === 1).at(-1)?.pv ?? [];
      ucis = [first, ...pv];
      let line = lineFrom(fen, ucis, plies);
      while (line.moves.length < plies && !line.end) {
        ucis = [...line.moves.map((m) => m.uci), await nextMove(line.moves.at(-1)!.after, step)];
        const longer = lineFrom(fen, ucis, plies);
        if (longer.moves.length === line.moves.length) break;
        line = longer;
      }
      return line;
    } catch {
      // The worker may be mid-search; start a fresh one next time.
      reset();
      return lineFrom(fen, ucis, plies);
    }
  });
}

/** The top `count` moves of a position, best first. */
export function analyzeTop(
  fen: string,
  count = 2,
  { depth = 10 } = {},
): Promise<MoveEval[]> {
  return job(async () => {
    const lines = await search(fen, count, `depth ${depth}`, 15000);
    const latest = new Map<number, InfoLine>();
    for (const line of lines) {
      const info = parseInfo(line);
      if (info) latest.set(info.multipv, info);
    }
    const chess = new Chess(fen);
    return [...latest.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, i]) => {
        const m = chess.moves({ verbose: true }).find(
          (x) => x.from + x.to + (x.promotion ?? "") === i.move,
        );
        return { uci: i.move, san: m?.san ?? i.move, cp: i.cp, mate: i.mate, pv: i.pv.slice(0, 5) };
      });
  });
}

export type LiveLine = {
  uci: string;
  san: string;
  /** White-relative score, mates mapped like scoreOf. */
  score: number;
  pv: string[];
};
export type LiveEval = {
  depth: number;
  /** White-relative score of the best line. */
  score: number;
  lines: LiveLine[];
  done: boolean;
};

/** The final evaluation of a finished game, without asking the engine. */
export function terminalEval(fen: string): LiveEval | undefined {
  const chess = new Chess(fen);
  if (!chess.isGameOver()) return;
  const white = chess.turn() === "w" ? 1 : -1;
  return { depth: 0, score: chess.isCheckmate() ? -10000 * white : 0, lines: [], done: true };
}

/**
 * A streaming search for an analysis board: reports the top `multipv` lines
 * every time a depth completes, until `depth` or `movetime`. `stop()` ends
 * it early (the queue waits for `bestmove`, so the next job starts clean).
 */
export function analyzeLive(
  fen: string,
  {
    multipv = 3,
    depth = 18,
    movetime = 4000,
    searchMoves,
    onUpdate,
  }: { multipv?: number; depth?: number; movetime?: number; searchMoves?: string[]; onUpdate: (e: LiveEval) => void },
) {
  let stopped = false;
  let running = false;
  const end = terminalEval(fen);
  if (end) {
    onUpdate(end);
    return { stop() {}, done: Promise.resolve(end) };
  }
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  const allowed = searchMoves ? [...new Set(searchMoves)].filter(uci => legal.some(m => m.lan === uci)) : undefined;
  if (allowed && !allowed.length) return { stop() {}, done: Promise.resolve(undefined) };
  const count = Math.min(multipv, allowed?.length ?? legal.length);
  const white = chess.turn() === "w" ? 1 : -1;
  const sanOf = (uci: string) =>
    legal.find((m) => m.from + m.to + (m.promotion ?? "") === uci)?.san ?? uci;
  const done = job(async () => {
    if (stopped) return;
    running = true;
    const latest = new Map<number, InfoLine>();
    let result: LiveEval | undefined;
    const collect: Listener = (l) => {
      const info = parseInfo(l);
      if (!info || info.multipv > count) return;
      latest.set(info.multipv, info);
      if (info.multipv !== count || latest.size < count || [...latest.values()].some(i => i.depth !== info.depth)) return;
      const lines = [...latest.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, i]) => ({
          uci: i.move,
          san: sanOf(i.move),
          score: scoreOf(i) * white,
          pv: i.pv,
        }));
      result = { depth: info.depth, score: lines[0].score, lines, done: false };
      if (!stopped) onUpdate(result);
    };
    listeners.add(collect);
    try {
      const isReady = waitFor((l) => l === "readyok", 5000);
      send("setoption name MultiPV value " + count);
      send("position fen " + fen);
      send("isready");
      await isReady;
      if (stopped) return;
      const finished = waitFor((l) => l.startsWith("bestmove"), movetime + 6000);
      send(`go depth ${depth} movetime ${movetime}${allowed ? " searchmoves " + allowed.join(" ") : ""}`);
      await finished;
    } finally {
      listeners.delete(collect);
      running = false;
    }
    if (result) {
      result = { ...result, done: true };
      if (!stopped) onUpdate(result);
    }
    return result;
  }).catch(() => undefined);
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      if (running) send("stop");
    },
    done,
  };
}

/** Evaluate the position after each ply, from White's point of view. */
export function analyzeGame(
  fens: string[],
  onProgress?: (done: number, total: number) => void,
  { depth = 10 } = {},
): Promise<GameEval> {
  return job(async () => {
    send("ucinewgame");
    const plies: GameEval["plies"] = [];
    for (const fen of fens) {
      const chess = new Chess(fen);
      const white = chess.turn() === "w" ? 1 : -1;
      if (chess.isCheckmate()) plies.push({ cp: -10000 * white });
      else if (chess.isGameOver()) plies.push({ cp: 0 });
      else {
        const lines = await search(fen, 1, `depth ${depth}`, 15000);
        const info = lines.map(parseInfo).filter(Boolean).at(-1);
        if (!info) throw new Error("Engine returned no evaluation.");
        plies.push(
          info.mate !== undefined
            ? { mate: info.mate * white }
            : { cp: (info.cp ?? 0) * white },
        );
      }
      onProgress?.(plies.length, fens.length);
    }
    return { depth, plies };
  });
}

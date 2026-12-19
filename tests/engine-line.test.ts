import { test } from "node:test";
import * as assert from "node:assert/strict";
import { lineFrom } from "../src/lib/engine";
import {
  describeLine,
  evaluationFor,
  foundNote,
  mateIn,
  type Evaluation,
} from "../src/lib/grading";
import type { MoveEval } from "../src/lib/mock-data";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_F3 = "rnbqkbnr/pppppppp/8/8/8/5P2/PPPPP1PP/RNBQKBNR b KQkq - 0 1";

function ev(moves: MoveEval[], ucis: string[] = []) {
  return evaluationFor({ engine: "test", depth: 10, best: moves[0].uci, moves }, ucis);
}

test("numbers moves for white and black to move", () => {
  const w = lineFrom(START, ["e2e4", "e7e5", "g1f3"]);
  assert.deepEqual(w.moves.map((m) => m.label), ["1. e4", "1... e5", "2. Nf3"]);
  assert.equal(w.end, undefined);
  const b = lineFrom(AFTER_F3, ["e7e5"]);
  assert.equal(b.moves[0].label, "1... e5");
  assert.equal(b.moves[0].color, "b");
});

test("SAN for promotion and castling", () => {
  assert.equal(lineFrom("8/P7/8/8/8/8/8/k6K w - - 0 1", ["a7a8q"]).moves[0].san, "a8=Q+");
  assert.equal(lineFrom("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", ["e1g1"]).moves[0].san, "O-O");
});

test("mate lines stop at checkmate even when the PV goes on", () => {
  const one = lineFrom(
    "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
    ["h5f7", "e8e7", "f7e7"],
  );
  assert.deepEqual(one.moves.map((m) => m.san), ["Qxf7#"]);
  assert.equal(one.end, "mate");
  const two = lineFrom(AFTER_F3, ["e7e5", "g2g4", "d8h4", "a2a3"]);
  assert.deepEqual(two.moves.map((m) => m.san), ["e5", "g4", "Qh4#"]);
  assert.equal(two.end, "mate");
});

test("lines cap at 8 half-moves and cut at the first illegal move", () => {
  const long = lineFrom(START, ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6", "d2d3", "f8c5", "c2c3"]);
  assert.equal(long.moves.length, 8);
  const repeat = lineFrom(START, ["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8", "e2e4"]);
  assert.equal(repeat.end, "draw");
  assert.equal(repeat.moves.length, 8);
  const bad = lineFrom(START, ["e2e4", "e2e4", "e7e5"]);
  assert.equal(bad.moves.length, 1);
  assert.equal(lineFrom(START, ["e2e5"]).moves.length, 0);
});

test("stalemate ends the line as a draw", () => {
  const line = lineFrom("7k/8/6K1/8/8/8/8/5Q2 w - - 0 1", ["f1f7", "h8h7"]);
  assert.deepEqual(line.moves.map((m) => m.san), ["Qf7"]);
  assert.equal(line.end, "draw");
  const e: Evaluation = { ...ev([{ uci: "f1f7", san: "Qf7", cp: 0 }, { uci: "f1f2", san: "Qf2", cp: 900 }]), line };
  assert.equal(describeLine(e, line).note, "The line ends in a draw.");
});

test("mate headers: mate in 1, mate in 2, long mates and defending", () => {
  assert.equal(mateIn(9990), 1);
  assert.equal(mateIn(-9960), 4);
  assert.equal(mateIn(350), undefined);
  const mate2 = lineFrom(AFTER_F3, ["e7e5", "g2g4", "d8h4"]);
  const e2: Evaluation = { ...ev([{ uci: "e7e5", san: "e5", mate: 2 }, { uci: "a7a6", san: "a6", cp: 0 }]), line: mate2 };
  assert.deepEqual(describeLine(e2, mate2), { title: "Mate in 2", tag: "Only move", note: undefined });

  const quiet = lineFrom(START, ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6", "d2d3", "f8c5"]);
  assert.equal(quiet.moves.length, 8);
  assert.equal(quiet.end, undefined);
  const e7: Evaluation = { ...ev([{ uci: "g1f3", san: "Nf3", mate: 7 }, { uci: "b1c3", san: "Nc3", mate: 7 }]) };
  assert.equal(describeLine(e7, quiet).title, "Mate in 7");
  assert.equal(describeLine(e7, quiet).note, "Mate follows in 3 more moves.");

  const mated: Evaluation = { ...ev([{ uci: "g1f3", san: "Nf3", mate: -4 }, { uci: "b1c3", san: "Nc3", mate: -3 }]) };
  const d = describeLine(mated, quiet);
  assert.equal(d.title, "Best defence");
  assert.equal(d.note, "White is mated in 4 with best play.");
});

test("Also works lists near-equal moves (max 2); Only move needs a 10% gap", () => {
  const many = ev([
    { uci: "e2e4", san: "e4", cp: 300 },
    { uci: "d2d4", san: "d4", cp: 295 },
    { uci: "c2c4", san: "c4", cp: 290 },
    { uci: "g1f3", san: "Nf3", cp: 288 },
    { uci: "a2a3", san: "a3", cp: -200 },
  ]);
  assert.deepEqual(many.alternatives!.map((a) => a.san), ["d4", "c4"]);
  assert.equal(many.onlyMove, false);
  const sharp = ev([
    { uci: "e2e4", san: "e4", cp: 300 },
    { uci: "d2d4", san: "d4", cp: -100 },
  ]);
  assert.deepEqual(sharp.alternatives, []);
  assert.equal(sharp.onlyMove, true);
  assert.equal(describeLine(sharp).tag, "Only move");
  const single = ev([{ uci: "e2e4", san: "e4", cp: 0 }]);
  assert.equal(single.onlyMove, false);
  assert.equal(describeLine(single).title, "Only legal move");
});

test("a slower mate or a near-equal move still counts as found", () => {
  const e = ev(
    [
      { uci: "e2e4", san: "e4", mate: 2 },
      { uci: "d2d4", san: "d4", mate: 3 },
      { uci: "c2c4", san: "c4", cp: 50 },
    ],
    ["e2e4", "d2d4", "c2c4"],
  );
  assert.equal(foundNote(e, e.grades.e2e4), undefined);
  assert.equal(foundNote(e, e.grades.d2d4), "Found a mate too (mate in 3)");
  assert.equal(foundNote(e, e.grades.c2c4), undefined);
  const close = ev(
    [
      { uci: "e2e4", san: "e4", cp: 300 },
      { uci: "d2d4", san: "d4", cp: 295 },
    ],
    ["d2d4"],
  );
  assert.equal(foundNote(close, close.grades.d2d4), "Found a good alternative");
});

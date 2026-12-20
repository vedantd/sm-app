import { test } from "node:test";
import * as assert from "node:assert/strict";
import { lineMoments } from "../src/lib/chess-utils";
import { confirmMoment, isSacrifice, suggestMoments, tagStyle } from "../src/lib/moments";
import type { MoveEval } from "../src/lib/mock-data";

const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const scholar = lineMoments(start, [
  "e2e4",
  "e7e5",
  "d1h5",
  "b8c6",
  "f1c4",
  "g8f6",
  "h5h7",
]);
const flat = (n: number): { cp?: number; mate?: number }[] =>
  Array.from({ length: n + 1 }, () => ({ cp: 0 }));
function only(
  moves = scholar,
  evals: { cp?: number; mate?: number }[],
  tops: [number, MoveEval[]][],
) {
  return suggestMoments(moves, "w", evals, new Map(tops), 10);
}

test("a big drop in winning chance is a blunder", () => {
  const evals = flat(scholar.length);
  evals[2] = { cp: 30 };
  evals[3] = { cp: -300 };
  const [s] = only(scholar, evals, [
    [2, [{ uci: "g1f3", san: "Nf3", cp: 30 }, { uci: "b1c3", san: "Nc3", cp: 25 }]],
  ]);
  assert.equal(s.tag, "blunder");
  assert.equal(s.index, 2);
  assert.match(s.note, /Qh5/);
});

test("skipping a forced mate and letting a win slip are flagged", () => {
  const evals = flat(scholar.length);
  evals[6] = { mate: 1 };
  evals[7] = { cp: 100 };
  const [mate] = only(scholar, evals, [
    [6, [{ uci: "h5f7", san: "Qxf7#", mate: 1 }]],
  ]);
  assert.equal(mate.tag, "missedMate");
  assert.equal(mate.question, "There’s a mate here. Find it.");
  const mating = lineMoments(start, ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"]);
  const played = flat(mating.length);
  played[6] = { mate: 1 };
  played[7] = { cp: 10000 };
  const [foundMate] = only(mating, played, [
    [6, [{ uci: "h5f7", san: "Qxf7#", mate: 1 }]],
  ]);
  assert.equal(foundMate.tag, "foundMate");
  const win = flat(scholar.length);
  win[4] = { cp: 500 };
  win[5] = { cp: 50 };
  assert.equal(
    only(scholar, win, [[4, [{ uci: "d2d4", san: "d4", cp: 500 }]]])[0].tag,
    "missedWin",
  );
});

test("a best move that leaves a piece en prise is a sacrifice", () => {
  const line = lineMoments(start, ["e2e4", "e7e5", "g1f3", "b8c6", "f3e5"]);
  assert.equal(isSacrifice(line[4]), true);
  assert.equal(isSacrifice(line[2]), false);
  assert.equal(isSacrifice(line[0]), false);
  const [s] = only(line, flat(line.length), [
    [4, [{ uci: "f3e5", san: "Nxe5", cp: 40 }]],
  ]);
  assert.equal(s.tag, "sacrifice");
  assert.equal(s.question, "I sacked here. Would you?");
});

test("finding the only move and punishing a blunder are worth sharing", () => {
  const [onlyMove] = only(scholar, flat(scholar.length), [
    [0, [{ uci: "e2e4", san: "e4", cp: 0 }, { uci: "a2a3", san: "a3", cp: -300 }]],
  ]);
  assert.equal(onlyMove.tag, "onlyMove");
  const evals = flat(scholar.length);
  evals[2] = { cp: 250 };
  evals[3] = { cp: 240 };
  const [punish] = only(scholar, evals, [
    [2, [{ uci: "d1h5", san: "Qh5", cp: 250 }, { uci: "g1f3", san: "Nf3", cp: 240 }]],
  ]);
  assert.equal(punish.tag, "punish");
  assert.match(punish.note, /played Qh5/);
});

test("quiet games suggest nothing; ranking keeps the strongest first", () => {
  assert.deepEqual(only(scholar, flat(scholar.length), []), []);
  const evals = flat(scholar.length);
  evals[3] = { cp: -150 };
  evals[6] = { mate: 1 };
  evals[7] = { cp: 100 };
  const ranked = suggestMoments(
    scholar,
    "w",
    evals,
    new Map([
      [6, [{ uci: "h5f7", san: "Qxf7#", mate: 1 }]],
      [2, [{ uci: "g1f3", san: "Nf3", cp: 0 }]],
    ]),
    1,
  );
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].tag, "missedMate");
  assert.ok(Object.values(tagStyle).every((t) => t.label && t.color));
});

test("a quick-scan tag is re-checked against a full analysis", () => {
  const m = scholar[2]; // 2. Qh5
  const full = (cp: number[]) => ({
    engine: "test",
    depth: 12,
    best: "d1h5",
    moves: [
      { uci: "d1h5", san: "Qh5", cp: cp[0] },
      { uci: "g1f3", san: "Nf3", cp: cp[1] },
    ],
  });
  assert.equal(confirmMoment("onlyMove", m, full([300, -200])), true);
  assert.equal(confirmMoment("onlyMove", m, full([30, 20])), false);
  assert.equal(confirmMoment("blunder", m, full([30, 20])), false);
  assert.equal(tagStyle.sacrifice.label, "Possible sacrifice");
});

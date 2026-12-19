import { test } from "node:test";
import * as assert from "node:assert/strict";
import { explainLine, standing } from "../src/lib/explain";

test("a knight fork that wins the rook", () => {
  const e = explainLine({
    fen: "r3k3/8/8/3N4/8/8/8/6K1 w - - 0 1",
    ucis: ["d5c7", "e8d7", "c7a8"],
    score: 500,
    bestScore: 500,
    kind: "best",
  });
  assert.equal(e?.motif, "fork");
  assert.equal(e?.keyPly, 1);
  assert.match(e!.headline, /Nc7\+ forks the king and the rook/);
  assert.deepEqual(e?.points, ["That wins a rook."]);
});

test("a queen left hanging", () => {
  const e = explainLine({
    fen: "4k3/8/8/1p6/8/8/8/3QK3 w - - 0 1",
    ucis: ["d1a4", "b5a4"],
    score: -800,
    bestScore: 100,
    kind: "mistake",
    bestSan: "Qd4",
  });
  assert.equal(e?.motif, "hanging");
  assert.equal(e?.keyPly, 2);
  assert.equal(e?.headline, "Qa4 leaves the queen on a4 hanging.");
  assert.match(e!.points[0], /1\.\.\. bxa4 takes it: the queen lost/);
  assert.equal(e?.points[1], "Qd4 kept everything together.");
});

test("a mating move", () => {
  const e = explainLine({
    fen: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1",
    ucis: ["a1a8"],
    score: 9990,
    bestScore: 9990,
    kind: "best",
  });
  assert.equal(e?.motif, "mate");
  assert.equal(e?.headline, "Ra8# forces mate in 1.");
  assert.equal(e?.keyPly, 1);
});

test("a move that allows mate", () => {
  const e = explainLine({
    fen: "6k1/5ppp/2q5/8/8/8/8/R5K1 b - - 0 1",
    ucis: ["c6h6", "a1a8"],
    score: -9990,
    bestScore: 0,
    kind: "mistake",
  });
  assert.equal(e?.motif, "mate");
  assert.equal(e?.headline, "Qh6 allows mate in 1.");
  assert.deepEqual(e?.points, ["It starts with 2. Ra8#.", "It ends with 2. Ra8#."]);
  assert.equal(e?.keyPly, 2);
});

test("promotion", () => {
  const e = explainLine({
    fen: "8/P7/8/8/8/8/k7/7K w - - 0 1",
    ucis: ["a7a8q"],
    score: 900,
    bestScore: 900,
    kind: "best",
  });
  assert.equal(e?.motif, "promotion");
  assert.equal(e?.headline, "a8=Q+: the pawn queens.");
  assert.equal(e?.keyPly, 1);
});

test("winning a pawn", () => {
  const e = explainLine({
    fen: "4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1",
    ucis: ["c3d5", "e8d7"],
    score: 150,
    bestScore: 150,
    kind: "best",
  });
  assert.equal(e?.motif, "material");
  assert.equal(e?.headline, "Nxd5 wins a pawn.");
  assert.equal(e?.keyPly, 1);
});

test("a quiet positional move", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const best = explainLine({
    fen: start,
    ucis: ["e2e4", "e7e5", "g1f3", "b8c6"],
    score: 30,
    bestScore: 30,
    kind: "best",
  });
  assert.equal(best?.motif, "positional");
  assert.equal(best?.headline, "e4 keeps the balance (+0.3).");
  assert.equal(best?.points[0], "The engine's plan: 1... e5 2. Nf3 Nc6.");
  const slip = explainLine({
    fen: start,
    ucis: ["g2g4", "d7d5"],
    score: -150,
    bestScore: 30,
    kind: "mistake",
    bestSan: "e4",
  });
  assert.equal(slip?.headline, "g4 lets it slip from the balance to a slightly worse position.");
  assert.deepEqual(slip?.points, ["The engine's answer: 1... d5.", "e4 was the move."]);
});

test("standing words follow win chance", () => {
  assert.equal(standing(0), "the balance");
  assert.equal(standing(800), "a winning position");
  assert.equal(standing(-800), "a losing position");
});

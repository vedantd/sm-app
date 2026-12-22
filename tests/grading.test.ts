import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  evaluationFor,
  formatScore,
  whiteScore,
  gradeMove,
  gradeStyle,
  gradeText,
  scoreOf,
  senderVerdict,
  verdict,
  winChance,
  type Participant,
} from "../src/lib/grading";
import type { PositionEval } from "../src/lib/mock-data";

const position: PositionEval = {
  engine: "test",
  depth: 12,
  best: "a2a4",
  moves: [
    { uci: "a2a4", san: "a4", cp: 300 },
    { uci: "b2b4", san: "b4", cp: 280 },
    { uci: "c2c4", san: "c4", cp: 250 },
    { uci: "d2d4", san: "d4", cp: 200 },
    { uci: "e2e4", san: "e4", cp: 100 },
    { uci: "f2f4", san: "f4", cp: -300 },
  ],
};

test("winning chance is centered and symmetric", () => {
  assert.equal(winChance(0), 50);
  assert.ok(Math.abs(winChance(300) + winChance(-300) - 100) < 1e-9);
  assert.ok(winChance(1000) > 97);
});

test("moves are labeled by winning chance given up", () => {
  const label = (uci: string) => gradeMove(position, uci)!.label;
  assert.equal(label("a2a4"), "best");
  assert.equal(label("b2b4"), "great");
  assert.equal(label("c2c4"), "good");
  assert.equal(label("d2d4"), "inaccuracy");
  assert.equal(label("e2e4"), "mistake");
  assert.equal(label("f2f4"), "blunder");
  assert.equal(gradeMove(position, "h2h4"), undefined);
});

test("mates outrank any centipawn score and format as M", () => {
  assert.ok(scoreOf({ mate: 1 }) > scoreOf({ mate: 3 }));
  assert.ok(scoreOf({ mate: 3 }) > scoreOf({ cp: 2000 }));
  assert.ok(scoreOf({ mate: -1 }) < scoreOf({ mate: -5 }));
  assert.equal(formatScore(scoreOf({ mate: 3 })), "M3");
  assert.equal(formatScore(scoreOf({ mate: -2 })), "-M2");
  assert.equal(formatScore(120), "+1.2");
  assert.equal(formatScore(-40), "-0.4");
  const mating: PositionEval = {
    engine: "test",
    depth: 12,
    best: "h5f7",
    moves: [
      { uci: "h5f7", san: "Qxf7#", mate: 1 },
      { uci: "h5h7", san: "Qxh7", cp: 100 },
    ],
  };
  assert.equal(gradeMove(mating, "h5f7")!.label, "best");
  assert.equal(gradeMove(mating, "h5h7")!.label, "blunder");
});

test("evaluations only carry grades for the requested moves", () => {
  const e = evaluationFor(position, ["e2e4", "a2a4", "h2h4"]);
  assert.deepEqual(Object.keys(e.grades).sort(), ["a2a4", "e2e4"]);
  assert.equal(e.bestSan, "a4");
  assert.equal(e.bestScore, 300);
});

const sender = (uci: string): Participant => ({
  id: "s",
  handle: "sam",
  uci,
  sender: true,
});
const friend = (id: string, uci: string): Participant => ({
  id,
  handle: id,
  uci,
});
function judge(people: Participant[], viewer: string) {
  const e = evaluationFor(
    position,
    people.map((p) => p.uci),
  );
  return verdict(e, people, viewer, "seed")!;
}

test("a friend who finds the engine move beats a blundering sender", () => {
  const v = judge([sender("f2f4"), friend("ana", "a2a4")], "ana");
  assert.equal(v.title, "You won.");
  assert.deepEqual(v.winners, ["ana"]);
  assert.equal(v.tone, "win");
  assert.match(v.line, /f4|sam/);
  const seen = judge([sender("f2f4"), friend("ana", "a2a4")], "s");
  assert.equal(seen.title, "@ana won.");
  assert.equal(seen.tone, "lose");
});

test("everyone playing badly gets told to improve", () => {
  const v = judge([sender("f2f4"), friend("ana", "e2e4")], "ana");
  assert.equal(v.title, "Nobody found it.");
  assert.equal(v.tone, "even");
  assert.deepEqual(v.winners, []);
  assert.match(v.line, /a4/);
});

test("other verdicts: close calls, shared wins, and the sender calling it", () => {
  assert.equal(
    judge([sender("d2d4"), friend("ana", "c2c4")], "ana").title,
    "Close, but no.",
  );
  assert.equal(
    judge([sender("a2a4"), friend("ana", "b2b4")], "ana").title,
    "All good moves.",
  );
  assert.equal(
    judge([sender("a2a4"), friend("ana", "a2a4")], "ana").line,
    "You both found a4. Nobody's getting fooled today.",
  );
  assert.equal(
    judge([sender("a2a4"), friend("ana", "f2f4")], "ana").title,
    "@sam called it.",
  );
  assert.equal(
    judge([sender("a2a4"), friend("ana", "f2f4")], "s").title,
    "You called it.",
  );
  assert.equal(
    judge(
      [sender("a2a4"), friend("ana", "b2b4"), friend("ben", "f2f4")],
      "ben",
    ).title,
    "@sam and @ana found it.",
  );
});

test("every grade label has a glyph and colour", () => {
  for (const label of Object.keys(gradeText) as (keyof typeof gradeText)[]) {
    assert.ok(gradeStyle[label].glyph);
    assert.match(gradeStyle[label].color, /^#[0-9a-f]{6}$/);
  }
});

test("verdicts are stable and need two graded players", () => {
  const people = [sender("f2f4"), friend("ana", "a2a4")];
  assert.deepEqual(judge(people, "ana"), judge(people, "ana"));
  const e = evaluationFor(position, ["a2a4"]);
  assert.equal(verdict(e, [friend("ana", "a2a4")], "ana", "x"), undefined);
});

test("sender verdict compares one friend's move with the game move", () => {
  const e = evaluationFor(position, ["a2a4", "b2b4", "e2e4", "f2f4"]);
  const sv = (sender: string, friend: string) =>
    senderVerdict(e, { uci: sender }, { handle: "alisha", uci: friend }, "seed")!;
  const missed = sv("e2e4", "a2a4");
  assert.equal(missed.title, "@alisha found what you missed.");
  assert.equal(missed.tone, "lose");
  assert.match(missed.line, /a4 is best\. Your e4 was a mistake\./);
  assert.equal(sv("a2a4", "f2f4").title, "@alisha missed it.");
  assert.equal(sv("a2a4", "f2f4").tone, "win");
  assert.equal(sv("e2e4", "e2e4").title, "@alisha fell for it too.");
  assert.equal(sv("a2a4", "a2a4").title, "Great minds.");
  assert.equal(sv("a2a4", "b2b4").title, "You both found it.");
  assert.equal(sv("f2f4", "e2e4").title, "@alisha did better.");
  assert.equal(sv("e2e4", "f2f4").title, "@alisha did worse.");
});


test("display convention is White-relative without changing mover-relative grades", () => {
  assert.equal(formatScore(whiteScore(550, "b")), "-5.5");
  assert.equal(formatScore(whiteScore(-530, "b")), "+5.3");
  assert.equal(formatScore(whiteScore(550, "w")), "+5.5");
  assert.equal(formatScore(whiteScore(scoreOf({mate: 2}), "b")), "-M2");
  assert.equal(formatScore(whiteScore(scoreOf({mate: -2}), "b")), "M2");
  assert.equal(formatScore(whiteScore(0, "b")), "+0.0");
});

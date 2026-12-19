"use client";
/**
 * One-screen engine-graded reveal shown after a friend plays a challenge:
 * verdict, your graded move, everyone's moves, a board toggle, eval chart and
 * practice. Rendered once grades exist: from the server in the legacy demo,
 * or computed in this browser in V1 (useLocalEvaluation). Until then, or if
 * the engine fails, app/reveal/[id] shows ClassicReveal.
 */
import { useMemo, useState } from "react";
import type { Square } from "chess.js";
import { BestLine } from "@/components/BestLine";
import { ChessBoard } from "@/components/ChessBoard";
import { EvalChart, GradeBadge, GradeIcon } from "@/components/Grades";
import { Practice } from "@/components/Practice";
import { tryMove } from "@/lib/chess-utils";
import {
  formatScore,
  found,
  foundNote,
  gradeText,
  verdict,
  type Evaluation,
  type Grade,
  type Participant,
} from "@/lib/grading";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";

function moveAt(fen: string, uci: string) {
  return tryMove(
    fen,
    uci.slice(0, 2) as Square,
    uci.slice(2, 4) as Square,
    uci[4],
  );
}

type Row = { id: string; who: string; tag?: string; grade?: Grade; note?: string };
type View = "you" | "sender" | "engine";
const tones = { win: "reveal-win", lose: "reveal-lose", even: "reveal-even" };

export function RevealSummary({
  c,
  e,
  mine,
}: {
  c: ChallengeView;
  e: Evaluation;
  mine: Reply;
}) {
  const [view, setView] = useState<View>("engine");
  const [practice, setPractice] = useState(false);
  const friends = c.replies.filter((r) => r.playerId !== mine.playerId);
  const people: Participant[] = [
    { id: mine.playerId, handle: mine.handle, uci: mine.uci },
    { id: c.owner, handle: c.creator, uci: c.answerUci, sender: true },
    ...friends.map((r) => ({ id: r.playerId, handle: r.handle, uci: r.uci })),
  ];
  const v = verdict(e, people, mine.playerId, c.token);
  const myGrade = e.grades[mine.uci];
  const rows: Row[] = [
    { id: mine.playerId, who: "You", grade: myGrade },
    {
      id: c.owner,
      who: "@" + c.creator,
      tag: "Game move",
      grade: e.grades[c.answerUci],
      note: c.note,
    },
    ...friends.map((r) => ({
      id: r.playerId,
      who: "@" + r.handle,
      grade: e.grades[r.uci],
    })),
  ];
  const shown = {
    you: { uci: mine.uci, label: myGrade?.label ?? "good" },
    sender: {
      uci: c.answerUci,
      label: e.grades[c.answerUci]?.label ?? "good",
    },
    engine: { uci: e.best, label: "best" as const },
  }[view];
  const move = useMemo(() => moveAt(c.fen, shown.uci), [c.fen, shown.uci]);
  const preview = e.line?.moves.slice(0, 3).map((m) => m.san).join(" ");
  return (
    <section className="reveal-summary text-left">
      {v && (
        <header className={"reveal-verdict-panel " + tones[v.tone]}>
          <p className="eyebrow">Verdict</p>
          <h1 className="reveal-verdict">{v.title}</h1>
          <p className="reveal-line">{v.line}</p>
        </header>
      )}
      {myGrade && (
        <div className="reveal-hero">
          <GradeIcon label={myGrade.label} size="lg" />
          <div className="min-w-0">
            <p className="eyebrow">Your move</p>
            <p className="reveal-hero-move">
              {mine.san} <span>{gradeText[myGrade.label]}</span>
            </p>
            <p className="reveal-swing">
              {formatScore(e.bestScore)} available ·{" "}
              {formatScore(myGrade.score)} after {myGrade.san}
            </p>
          </div>
        </div>
      )}
      <ul className="reveal-rows" aria-label="Everyone's moves">
        {rows.map((r) => (
          <li
            key={r.id}
            className={"reveal-row" + (found(r.grade) ? " is-found" : "")}
          >
            <div className="reveal-row-main">
              <span className="reveal-row-who">
                {r.who}
                {r.tag && <span className="eyebrow ml-2">{r.tag}</span>}
              </span>
              <strong className="font-mono">{r.grade?.san}</strong>
              <GradeBadge grade={r.grade} />
            </div>
            {foundNote(e, r.grade) && (
              <p className="reveal-row-note !not-italic">{foundNote(e, r.grade)}</p>
            )}
            {r.note && <p className="reveal-row-note">“{r.note}”</p>}
          </li>
        ))}
        <li className="reveal-row is-engine">
          <div className="reveal-row-main">
            <span className="reveal-row-who">
              Engine
              {preview && (
                <span className="ml-2 font-mono text-xs font-semibold text-ink/60">
                  {preview}…
                </span>
              )}
            </span>
            <strong className="font-mono">{e.bestSan}</strong>
            <span className="font-mono text-xs font-bold">
              {formatScore(e.bestScore)}
            </span>
          </div>
        </li>
      </ul>
      {practice ? (
        <Practice
          fen={c.fen}
          orientation={c.sideToMove}
          onClose={() => setPractice(false)}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2" aria-label="Board view">
            {(
              [
                ["you", "Your move"],
                ["sender", "@" + c.creator],
                ["engine", "Best line"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className="chip"
                aria-pressed={view === id}
                onClick={() => setView(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {view === "engine" ? (
            <BestLine
              fen={c.fen}
              orientation={c.sideToMove}
              e={e}
              people={people.map((p) => ({
                name: p.id === mine.playerId ? "You" : "@" + p.handle,
                uci: p.uci,
              }))}
            />
          ) : (
            <div className="reveal-board">
              <ChessBoard
                fen={move?.fen || c.fen}
                orientation={c.sideToMove}
                highlightLast={move || undefined}
                marker={move ? { square: move.to, grade: shown.label } : undefined}
              />
            </div>
          )}
          {e.game && <EvalChart game={e.game} mark={c.plyIndex} />}
          <button className="chip self-center" onClick={() => setPractice(true)}>
            Practice this position
          </button>
        </>
      )}
      <p className="sub text-center">
        Stockfish analysis
      </p>
    </section>
  );
}

"use client";
/**
 * Engine-graded reveal shown after a friend plays a challenge. The first
 * screen is the verdict, your graded move with one line of "why", and
 * everyone's moves as compact faces; the page's sticky action bar keeps the
 * social actions in view. Below: Why cards (what the best move does, what
 * goes wrong after yours, what the sender was thinking) and an interactive
 * AnalysisBoard opened on your move. Rendered once grades exist: from the
 * server in the legacy demo, or computed in this browser in V1
 * (useLocalEvaluation). Until then, or if the engine fails, app/reveal/[id]
 * shows ClassicReveal.
 */
import { useMemo, useState, type CSSProperties } from "react";
import { AnalysisBoard, type Preset } from "@/components/AnalysisBoard";
import type { Arrow } from "@/components/ChessBoard";
import { EvalChart, GradeBadge, GradeIcon } from "@/components/Grades";
import { Practice } from "@/components/Practice";
import { WhyCard, WhySkeleton } from "@/components/WhyCard";
import { readGame } from "@/lib/chess-utils";
import { explainLine } from "@/lib/explain";
import {
  formatScore, whiteScore,
  found,
  foundNote,
  gradeStyle,
  gradeText,
  verdict,
  type Evaluation,
  type Grade,
  type GradeLabel,
  type Participant,
} from "@/lib/grading";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";
import { useLine } from "@/lib/use-live-eval";

type Row = { id: string; who: string; tag?: string; grade?: Grade };
const tones = { win: "reveal-win", lose: "reveal-lose", even: "reveal-even" };

const arrow = (uci: string, tone: Arrow["tone"]): Arrow => ({
  from: uci.slice(0, 2),
  to: uci.slice(2, 4),
  tone,
});

/** Moves of the original game from the challenge position on. */
export function gameUcis(c: ChallengeView) {
  try {
    return readGame(c.gamePgn).moves.slice(c.plyIndex).map((m) => m.uci);
  } catch {
    return [c.answerUci];
  }
}

export function RevealSummary({
  c,
  e,
  mine,
}: {
  c: ChallengeView;
  e: Evaluation;
  mine: Reply;
}) {
  const [practice, setPractice] = useState(false);
  const [request, setRequest] = useState<{ id: string; n: number }>();
  const friends = c.replies.filter((r) => r.playerId !== mine.playerId);
  const people: Participant[] = [
    { id: mine.playerId, handle: mine.handle, uci: mine.uci },
    { id: c.owner, handle: c.creator, uci: c.answerUci, sender: true },
    ...friends.map((r) => ({ id: r.playerId, handle: r.handle, uci: r.uci })),
  ];
  const v = verdict(e, people, mine.playerId, c.token);
  const myGrade = e.grades[mine.uci];
  const mineIsBest = mine.uci === e.best;
  const rows: Row[] = [
    { id: mine.playerId, who: "You", grade: myGrade },
    { id: c.owner, who: "@" + c.creator, tag: "Game move", grade: e.grades[c.answerUci] },
    ...friends.map((r) => ({ id: r.playerId, who: "@" + r.handle, grade: e.grades[r.uci] })),
  ];

  const fetchedBest = useLine(c.fen, e.line ? undefined : e.best);
  const bestLine = e.line ?? fetchedBest.line;
  const myLine = useLine(c.fen, mineIsBest ? undefined : mine.uci);
  const bestUcis = bestLine?.moves.map((m) => m.uci) ?? [e.best];
  const myUcis = mineIsBest ? bestUcis : (myLine.line?.moves.map((m) => m.uci) ?? [mine.uci]);
  const game = useMemo(() => gameUcis(c), [c]);

  const bestWhy = bestLine
    ? explainLine({ fen: c.fen, ucis: bestUcis, score: e.bestScore, bestScore: e.bestScore, kind: "best" })
    : undefined;
  const missed = !!myGrade && !found(myGrade);
  const myWhy =
    missed && myLine.line
      ? explainLine({
          fen: c.fen,
          ucis: myUcis,
          score: myGrade.score,
          bestScore: e.bestScore,
          kind: "mistake",
          bestSan: e.bestSan,
        })
      : undefined;
  const whyPending = !bestLine || (missed && !myLine.line && !myLine.failed);
  const oneLiner = missed ? myWhy?.headline : bestWhy?.headline;

  const grades: Record<string, GradeLabel> = {};
  for (const [uci, g] of Object.entries(e.grades)) grades[uci] = g.label;
  grades[e.best] = "best";
  const presets: Preset[] = [
    ...(!mineIsBest
      ? [{ id: "you", label: "Your " + mine.san, ucis: myUcis, keyPly: myWhy?.keyPly, loading: !myLine.line && !myLine.failed }]
      : []),
    {
      id: "best",
      label: (mineIsBest ? "Your " : "Best ") + e.bestSan,
      ucis: bestUcis,
      keyPly: bestWhy?.keyPly,
      loading: !bestLine && !fetchedBest.failed,
    },
    ...(e.alternatives ?? []).filter((a) => a.uci !== mine.uci && a.uci !== e.best).map((a) => ({ id: "alt-" + a.uci, label: "Also " + a.san, ucis: [a.uci] })),
    {
      id: "game",
      label: "@" + c.creator + "’s game",
      ucis: game,
      footer: e.game
        ? (ply: number) => <EvalChart game={e.game!} mark={Math.max(0, c.plyIndex + ply - 1)} />
        : undefined,
    },
  ];
  const startArrows = [
    arrow(e.best, "best"),
    ...(mineIsBest ? [] : [arrow(mine.uci, "you")]),
    ...(c.answerUci !== e.best && c.answerUci !== mine.uci ? [arrow(c.answerUci, "sender")] : []),
  ];
  const show = (id: string) => {
    setPractice(false);
    setRequest((r) => ({ id, n: (r?.n ?? 0) + 1 }));
    document.getElementById("reveal-board")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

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
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Your move</p>
            <p className="reveal-hero-move">
              {mine.san} <span>{gradeText[myGrade.label]}</span>
            </p>
            <p className="reveal-swing">
              {formatScore(whiteScore(e.bestScore, c.sideToMove))} available · {formatScore(whiteScore(myGrade.score, c.sideToMove))} after {myGrade.san}
            </p>
            <p className="reveal-why-line" aria-live="polite">
              {oneLiner ?? (whyPending ? <span className="why-skeleton inline-block" /> : null)}
            </p>
          </div>
        </div>
      )}
      <details className="reveal-more">
        <summary>
          <span className="reveal-faces" aria-label="Everyone's moves">
            {rows.map((r) => (
              <span key={r.id} className="reveal-face" title={r.who}>
                <span>{r.who}</span>
                <strong className="font-mono">{r.grade?.san}</strong>
                {r.grade && (
                  <span
                    className="grade-icon grade-icon-md !size-5 !text-[10px]"
                    style={{ "--grade": gradeStyle[r.grade.label].color } as CSSProperties}
                    aria-label={gradeText[r.grade.label]}
                  >
                    {gradeStyle[r.grade.label].glyph}
                  </span>
                )}
              </span>
            ))}
          </span>
        </summary>
        <div className="reveal-more-body">
          <ul className="reveal-rows" aria-label="Everyone's moves in detail">
            {rows.map((r) => (
              <li key={r.id} className={"reveal-row" + (found(r.grade) ? " is-found" : "")}>
                <div className="reveal-row-main">
                  <span className="reveal-row-who" title={r.who}>
                    {r.who}
                    {r.tag && <span className="eyebrow ml-2">{r.tag}</span>}
                  </span>
                  <strong className="font-mono">{r.grade?.san}</strong>
                  <GradeBadge grade={r.grade} />
                </div>
                {foundNote(e, r.grade) && (
                  <p className="reveal-row-note !not-italic">{foundNote(e, r.grade)}</p>
                )}
              </li>
            ))}
            <li className="reveal-row is-engine">
              <div className="reveal-row-main">
                <span className="reveal-row-who">Engine</span>
                <strong className="font-mono">{e.bestSan}</strong>
                <span className="font-mono text-xs font-bold">{formatScore(whiteScore(e.bestScore, c.sideToMove))}</span>
              </div>
            </li>
          </ul>
        </div>
      </details>
      <div className="why-cards">
        {missed &&
          (myWhy ? (
            <WhyCard
              tone="wrong"
              title={"What goes wrong after " + mine.san}
              why={myWhy}
              onShow={() => show("you")}
            />
          ) : (
            !myLine.failed && <WhySkeleton />
          ))}
        {bestWhy ? (
          <WhyCard
            title={(mineIsBest ? "Why your " : "Why ") + e.bestSan + " works"}
            why={bestWhy}
            onShow={() => show("best")}
          />
        ) : (
          <WhySkeleton />
        )}
        {c.note && (
          <div className="why-card is-human">
            <p className="eyebrow">What @{c.creator} was thinking</p>
            <p className="why-card-title mt-1">“{c.note}”</p>
          </div>
        )}
      </div>
      <div id="reveal-board" className="scroll-mt-4">
        {practice ? (
          <Practice fen={c.fen} orientation={c.sideToMove} onClose={() => setPractice(false)} />
        ) : (
          <AnalysisBoard
            fen={c.fen}
            orientation={c.sideToMove}
            presets={presets}
            initial={mineIsBest ? "best" : "you"}
            request={request}
            startArrows={startArrows}
            grades={grades}
            menu={
              <button className="chip" onClick={() => setPractice(true)}>
                Try to find it
              </button>
            }
          />
        )}
      </div>
      <p className="sub text-center">Stockfish analysis</p>
    </section>
  );
}

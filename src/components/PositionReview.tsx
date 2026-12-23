"use client";

import { UiIcon } from "./UiIcon";

import { useMemo, useState, type ReactNode } from "react";
import { AnalysisBoard, type Preset } from "./AnalysisBoard";
import { PracticeDefense } from "./LineResponse";
import { lineFrom, type LiveLine } from "@/lib/engine";
import { readGame } from "@/lib/chess-utils";
import { lineVerdict, lineSummary } from "@/lib/line-results";
import { compareIdeas, turningPoint, type MoveReview, type ReviewTone } from "@/lib/position-review";
import { useRootReview } from "@/lib/use-root-review";
import { ReviewContinuations, ReviewMoveCard } from "./ReviewContinuations";
import { useLiveEval } from "@/lib/use-live-eval";
import type { ChallengeView } from "@/lib/social-types";
import type { Reply } from "@/lib/mock-data";

export type ReviewRequest = { id: string; n: number; ply?: number; play?: boolean };
const exact = (r: Reply) => r.line?.length ? r.line.map(m => m.uci) : [r.uci];
const assessments = (r: Reply) => Object.fromEntries((r.line ?? []).flatMap((m, i) => m.by === "player" && m.grade ? [[i, m.grade]] : []));

function reviewHeadline(mine: Reply, evaluation?: MoveReview, pending = false): {title: string; detail: string; tone: ReviewTone} {
  if (mine.line?.length) {
    const verdict = lineVerdict(mine);
    return {title: verdict.label, detail: verdict.detail, tone: verdict.tone};
  }
  if (!evaluation) return {title: "Move locked in.", detail: pending ? "Finding the strongest ways to play this position." : "Your move is saved. You can still replay both ideas.", tone: "neutral"};
  if (evaluation.sound) return {title: evaluation.label === "Preferred" ? "You found the move." : "Your idea holds up.", detail: "Your first move preserves the position's chances in this search.", tone: "good"};
  return {title: evaluation.tone === "bad" ? "There’s a stronger idea." : "A stronger move exists.", detail: "See what the engine recommends and compare the replies.", tone: evaluation.tone};
}

/** An answer-first review. The root recommendation stays fixed below the
 * board even when a submitted line, actual game, or scratch position is open.
 * All browser engine work happens only once ChallengeAccess exposes an attempt. */
export function PositionReview({c, mine, selected, request, onRequest, social}: {
  social?: ReactNode; c: ChallengeView; mine: Reply; selected?: Reply; request?: ReviewRequest; onRequest: (id: string, ply?: number, play?: boolean) => void;
}) {
  const {root, focused, candidates, compared, pending} = useRootReview(c.fen, c.sideToMove, mine.uci, c.answerUci);
  const rootEval = root.evaluation;
  const yours = compared[mine.uci], theirs = compared[c.answerUci];
  const headline = reviewHeadline(mine, yours, pending);
  const matched = mine.uci === c.answerUci;
  const comparison = compareIdeas(yours, theirs, mine.uci === c.answerUci);
  const extraLines = focused.evaluation?.done ? focused.evaluation.lines.filter(l => (l.uci === mine.uci || l.uci === c.answerUci) && !rootEval?.lines.some(r=>r.uci===l.uci)) : [];
  const [engineChoice, setEngineChoice] = useState<LiveLine>();
  const [correction, setCorrection] = useState<LiveLine>();
  const [showTurning, setShowTurning] = useState(false);
  const [exploring, setExploring] = useState(false);
  const [practiceAt, setPracticeAt] = useState<number | null>(null);
  const practice = practiceAt !== null && practiceAt === (request?.n ?? 0);
  const game = useMemo(() => {
    try { const moves = readGame(c.gamePgn).moves.slice(c.plyIndex).map(m=>m.uci); return moves[0] === c.answerUci ? moves : [c.answerUci]; }
    catch { return [c.answerUci]; }
  }, [c.gamePgn,c.plyIndex,c.answerUci]);
  const mineMoves = exact(mine);
  const pivot = turningPoint(mine);
  const prefix = pivot ? mineMoves.slice(0,pivot.index) : [];
  const prefixLine = pivot ? lineFrom(c.fen,prefix,prefix.length) : undefined;
  const focusFen = pivot && prefixLine?.moves.length === pivot.index ? prefixLine.moves.at(-1)?.after ?? c.fen : undefined;
  const focus = useLiveEval(focusFen, showTurning && !!focusFen && focusFen !== c.fen);
  const focusResult = focusFen === c.fen ? root : focus;
  const chosen = rootEval?.done ? rootEval.lines[0] : undefined;
  const presets: Preset[] = [
    {id:"engine",label:"Best line",ucis:chosen?.pv.slice(0,8) ?? [],startPly:0,tone:"best"},
    ...(engineChoice ? [{id:"variation",label:"Engine variation",ucis:engineChoice.pv,startPly:0,tone:"best" as const}] : []),
    {id:"you",label:mine.line?.length ? "Your line" : "Your move",ucis:mineMoves,moveGrades:assessments(mine),tone:"you"},
    {id:"game",label:"Their game",ucis:game,tone:"sender"},
    ...(c.intendedLine?.length ? [{id:"intended",label:"Intended line",ucis:c.intendedLine,tone:"sender" as const}] : []),
    ...(selected ? [{id:"friend",label:"@"+selected.handle,ucis:exact(selected),moveGrades:assessments(selected),tone:"you" as const}] : []),
    ...(correction && pivot ? [{id:"correction",label:"Engine follow-up",ucis:[...prefix,...correction.pv],startPly:pivot.index,tone:"best" as const}] : []),
  ];
  const boardRequest = (id: string, ply?: number, play?: boolean) => {
    onRequest(id,ply,play);
    requestAnimationFrame(() => document.getElementById("position-review-board")?.scrollIntoView({block:"start",behavior:"instant"}));
  };
  const chooseRoot = (line:LiveLine) => {
    if(chosen?.uci === line.uci) boardRequest("engine",0,true);
    else { setEngineChoice(line); boardRequest("variation",0,true); }
  };
  const complete = lineSummary(mine).sound;
  return <>
    <header className={`review-hero ${matched ? "good" : "neutral"}`}>
      <h1>{matched ? "Same move!" : "Different moves!"}</h1>
      {mine.line?.length ? <p className="review-caption">First moves compared</p> : null}
      <div className="review-move-grid"><ReviewMoveCard side={c.sideToMove} label="You" san={mine.san} onClick={()=>boardRequest("you",1)}/><ReviewMoveCard side={c.sideToMove} label={"@"+c.creator} san={c.answerSan} onClick={()=>boardRequest("game",1)}/></div>
      {mine.line?.length ? <div><h2 className="font-bold text-base">{headline.title}</h2><p>{headline.detail}</p></div> : yours ? <p className="review-verdict">{headline.title}</p> : null}
    </header>
    <section className="result-board-panel review-board-panel" id="position-review-board" aria-label="Position review">
      {practice ? <PracticeDefense c={c} initiallyOpen onClose={()=>setPracticeAt(null)}/> : <>
        <div className="review-best-quick">
          {chosen ? <button type="button" onClick={()=>boardRequest("engine",0,true)}><span>Best move <strong className="font-mono">{chosen.san}</strong></span><UiIcon name="play"/></button>
            : root.failed ? <button type="button" onClick={root.retry}>Engine unavailable · Retry</button>
            : <p role="status">Finding the best move…</p>}
        </div>
        <AnalysisBoard fen={c.fen} orientation={c.sideToMove} presets={presets} initial={request?.id ?? "game"} request={request} compact guided autoplay autoStart={false} exploring={exploring} engineInitially={false} label="Challenge analysis"/>
        <button className="review-explore" type="button" aria-pressed={exploring} onClick={()=>{setExploring(v=>!v); if(exploring) onRequest("game",1);}}>{exploring ? "Back to guided review" : "Explore position freely"}<UiIcon name={exploring ? "up" : "external"}/></button>
      </>}
    </section>
    {social}
    {mine.line?.length ? <section className="review-calculation" aria-label="Your calculation">
      <div className="review-subheading"><h2>Your calculation</h2><span>{mine.line.filter(m=>m.by==="player").length} played</span></div>
      <div className="review-move-timeline">{mine.line.map((m,i)=> <button key={i} type="button" className={`review-ply ${m.by === "engine" ? "defense" : m.grade ?? "ungraded"}`} onClick={()=>boardRequest("you",i+1)} aria-label={`Replay ${m.san}${m.grade?", "+m.grade:m.by==="engine"?", engine defense":""}`}><strong>{m.san}</strong><small>{m.by === "engine" ? "Engine" : m.grade ? ({strong:"Strong",inaccuracy:"Weaker",mistake:"Mistake"}[m.grade]) : "Ungraded"}</small></button>)}</div>
      {pivot && focusFen ? <div className="review-turning"><div><p className="eyebrow">Turning point · Your move {pivot.playerMove}</p><h3>{pivot.move.san} {pivot.move.grade === "mistake" ? "changed the evaluation" : "had a stronger alternative"}</h3></div><button type="button" className="review-link-button" onClick={()=>{setShowTurning(true);boardRequest("you",pivot.index);}}>Review turning point <UiIcon name="external"/></button>
      {showTurning && <ReviewContinuations fen={focusFen} side={c.sideToMove} title="At the turning point" context="the position before your move" evaluation={focusResult.evaluation} failed={focusResult.failed} retry={focusResult.retry} onChoose={line=>{setCorrection(line);boardRequest("correction",pivot.index,true);}}/>}</div> : complete ? <p className="review-comparison-note">Your submitted line held up against the tested defense.</p> : !mine.lineComplete ? <p className="review-comparison-note">The full line remains untested. Review the moves you submitted.</p> : <p className="review-comparison-note">Replay your line to see the assessed moves.</p>}
      <button type="button" className="review-link-button" onClick={()=>{setPracticeAt(request?.n ?? 0);requestAnimationFrame(()=>document.getElementById("position-review-board")?.scrollIntoView({block:"start"}));}}>Play against best defense <UiIcon name="external"/></button>
    </section> : null}
    <details className="reveal-more review-engine-details">
      <summary>Engine analysis · Stockfish</summary>
      <div className="reveal-more-body">
        {!mine.line?.length && <p className="review-comparison-note">{headline.title} {headline.detail}</p>}
        <ReviewContinuations fen={c.fen} side={c.sideToMove} evaluation={rootEval} failed={root.failed} retry={root.retry} onChoose={chooseRoot}/>
    <section className="review-comparison" aria-label="First move comparison">
      <div className="review-subheading"><h2>How your ideas compare</h2><span>First move</span></div>
      <div className="review-move-grid"><ReviewMoveCard side={c.sideToMove} label="You" san={mine.san} review={yours} onClick={()=>boardRequest("you",1)}/><ReviewMoveCard side={c.sideToMove} label={"@"+c.creator} san={c.answerSan} review={theirs} onClick={()=>boardRequest("game",1)}/></div>
      <p className="review-comparison-note">{comparison ?? (pending ? "Comparing both moves against the engine…" : "Engine comparison unavailable. Both moves can still be replayed.")}</p>
      {extraLines.length > 0 && <div className="review-extra-lines">{extraLines.map(l => <button key={l.uci} type="button" className="review-link-button" onClick={()=>chooseRoot({...l,pv:l.pv.slice(0,8)})}>Engine continuation after {l.san} <UiIcon name="external"/></button>)}</div>}
      {candidates.length > 0 && focused.failed && <button type="button" className="text-sm font-bold underline self-start" onClick={focused.retry}>Retry move comparison</button>}
      {yours && theirs && <p className="review-caption">{candidates.length ? "Focused Stockfish comparison" : "Stockfish root search"} · depth {(candidates.length ? focused.evaluation : rootEval)?.depth} · White-relative scores (+ White, − Black). {mine.line?.length ? "Line grades were recorded during the challenge; browser estimates may differ." : "Scores are from the same search."}</p>}
    </section>
      </div>
    </details>
  </>;
}

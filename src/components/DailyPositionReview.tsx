"use client";

import { UiIcon } from "./UiIcon";

import { useState, type ReactNode } from "react";
import { AnalysisBoard, type Preset } from "./AnalysisBoard";
import { ReviewContinuations, ReviewMoveCard } from "./ReviewContinuations";
import type { ReviewRequest } from "./PositionReview";
import type { LiveLine } from "@/lib/engine";
import type { Move } from "@/lib/community-puzzles";
import { useRootReview } from "@/lib/use-root-review";

/** A daily puzzle has a curated solution, not a friend's game. Keep that
 * distinction while offering the same original-position engine review. */
export function DailyPositionReview({fen, side, attempt, solution, matches, community}: {fen:string; side:"w"|"b"; attempt:Move; solution:Move[]; matches:boolean; community?: ReactNode}) {
  const {root, focused, candidates, compared, pending} = useRootReview(fen,side,attempt.uci,solution[0].uci);
  const mine = compared[attempt.uci], actual = compared[solution[0].uci];
  const best = root.evaluation?.done ? root.evaluation.lines[0] : undefined;
  const extra = focused.evaluation?.done ? focused.evaluation.lines.find(l=>l.uci===attempt.uci && !root.evaluation?.lines.some(r=>r.uci===l.uci)) : undefined;
  const [variant,setVariant] = useState<LiveLine>();
  const [request,setRequest] = useState<ReviewRequest>();
  const [exploring,setExploring] = useState(false);
  const presets:Preset[] = [
    {id:"solution",label:"Puzzle line",ucis:solution.map(m=>m.uci),tone:"best"},
    {id:"engine",label:best ? "Best move " + best.san : root.failed ? "Engine unavailable" : root.evaluation?.done ? "No engine line" : "Finding best move…",ucis:best?.pv.slice(0,8) ?? [],startPly:0,tone:"best",disabled:!best},
    {id:"you",label:"Your move",ucis:[attempt.uci],tone:"you"},
    ...(variant ? [{id:"variation",label:"Engine variation",ucis:variant.pv,startPly:0,tone:"best" as const}] : []),
  ];
  function load(id:string,ply?:number,play?:boolean) {
    setRequest(r=>({id,ply,play,n:(r?.n??0)+1}));
    requestAnimationFrame(()=>document.getElementById("position-review-board")?.scrollIntoView({block:"start",behavior:"instant"}));
  }
  return <>
    <header className={`review-hero ${matches ? "good" : "neutral"}`}>
      <div className="review-hero-meta"><span>DAILY POSITION</span><span className="review-locked">✓ Locked in</span></div>
      <h1>{matches ? "You found the puzzle move." : "The puzzle follows another line."}</h1>
      <p>{matches ? "See how the community played." : "See how your move compares with the community."}</p>
      <div className="review-hero-moves"><span>You played <strong>{attempt.san}</strong></span><span>Puzzle <strong>{solution[0].san}</strong></span></div>
    </header>
    <section className="result-board-panel review-board-panel" id="position-review-board" aria-label="Position review">
      {root.failed && !best && <button type="button" className="review-link-button" onClick={root.retry}>Retry engine analysis</button>}
      <AnalysisBoard fen={fen} orientation={side} compact guided autoplay autoStart={false} exploring={exploring} engineInitially={false} initial="solution" request={request} label="Challenge analysis" presets={presets}/>

      <button type="button" className="review-explore" aria-pressed={exploring} onClick={()=>{setExploring(v=>!v);if(exploring)load("solution",1);}}>{exploring?"Back to guided review":"Explore position freely"}<UiIcon name="external"/></button>
    </section>
    {community}
    <details className="reveal-more review-engine-details">
      <summary>Engine analysis · Stockfish</summary>
      <div className="reveal-more-body">
      <ReviewContinuations fen={fen} side={side} evaluation={root.evaluation} failed={root.failed} retry={root.retry} onChoose={line=>{if(best?.uci===line.uci)load("engine",0,true);else{setVariant(line);load("variation",0,true);}}}/>
    <section className="review-comparison" aria-label="First move comparison">
      <div className="review-subheading"><h2>Move comparison</h2><span>First move</span></div>
      <div className="review-move-grid"><ReviewMoveCard side={side} label="You" san={attempt.san} review={mine} onClick={()=>load("you",1)}/><ReviewMoveCard side={side} label="Puzzle" san={solution[0].san} review={actual} onClick={()=>load("solution",1)}/></div>
      {!mine && <p className="review-comparison-note">{pending ? "Comparing both moves against the engine…" : "Engine comparison unavailable. The curated solution is still available."}</p>}
      {extra && <button type="button" className="review-link-button" onClick={()=>{setVariant({...extra,pv:extra.pv.slice(0,8)});load("variation",0,true);}}>Engine continuation after {attempt.san} <UiIcon name="external"/></button>}
      {focused.failed && <button type="button" className="text-sm font-bold underline self-start" onClick={focused.retry}>Retry move comparison</button>}
      {mine && actual && <p className="review-caption">{candidates.length ? "Focused Stockfish comparison" : "Stockfish root search"} · depth {(candidates.length ? focused.evaluation : root.evaluation)?.depth} · White-relative scores (+ White, − Black). The curated puzzle line is separate from engine estimates.</p>}
    </section>
      </div>
    </details>
  </>;
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";
import { useRecommendedMoments } from "@/lib/use-recommended-moments";
import { highlightDraft } from "@/lib/highlight-draft";
import { momentPresentation } from "@/lib/moment-presentation";
import type { Game, Draft } from "@/lib/mock-data";
import type { RecommendedMoment } from "@/lib/use-recommended-moments";
import { errorMessage } from "@/lib/errors";
import { readIntent } from "@/lib/share-intent";
import { PageLoading } from "./PhoneShell";
import { Flow, Feedback } from "./Flow";
import { Button } from "./Button";
import { ChessBoard } from "./ChessBoard";
import { EvalBar } from "./EvalBar";
import { readGame } from "@/lib/chess-utils";
import { lineFrom } from "@/lib/engine";
import { formatScore } from "@/lib/grading";
import { useLiveEval } from "@/lib/use-live-eval";
import { TacticMark } from "./TacticMark";
import { UiIcon } from "./UiIcon";

export function QuickHighlight({game,index}: {game:Game;index:number}) {
  const {user}=useApp();
  const {result,loading,unavailable}=useRecommendedMoments(user?.id,game.id);
  // Publishing consumes the recommendation before the router finishes the
  // navigation. Retain the reviewed position for this visit once sharing starts.
  const [pinned,setPinned]=useState<{owner:string;moment:RecommendedMoment;draft:Draft}>();
  const retained=pinned?.owner===user?.id?pinned:undefined;
  const moment=retained?.moment??result?.moments.find(m=>m.index===index);
  const draft=retained?.draft??(moment && highlightDraft(game,moment));
  if(loading&&!retained) return <PageLoading/>;
  if(!moment || !draft || (unavailable&&!retained)) return <Flow back="/home">
    <h1 className="title">Choose a position.</h1>
    <p className="sub">This highlight is no longer available. You can still choose a move from the game.</p>
    <Button href={"/create/moment/"+game.id+"?ply="+index}>Open game</Button>
    <Button variant="secondary" href="/home">Back to highlights</Button>
  </Flow>;
  return <ReadyHighlight key={user?.id+":"+game.id+":"+index} moment={moment} draft={draft} pin={()=>{if(user)setPinned({owner:user.id,moment,draft});}}/>;
}

function ReadyHighlight({moment,draft,pin}: {moment:RecommendedMoment;draft:Draft;pin:()=>void}) {
  const {save,publish,user}=useApp();
  const router=useRouter();
  const [question,setQuestion]=useState(draft.question);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const working=useRef(false);
  const presentation=momentPresentation(moment);
  const moves=useMemo(()=>readGame(draft.game.pgn).moves,[draft.game.pgn]);
  const [selected,setSelected]=useState(draft.plyIndex);
  const [cursor,setCursor]=useState(draft.plyIndex);
  const [engine,setEngine]=useState(false);
  // Show the actual highlight on entry, but keep the challenge anchored to
  // the original position. Any manual navigation cancels the pending replay.
  const [replaying,setReplaying]=useState(true);
  useEffect(()=>{
    if(!replaying)return;
    const timer=setTimeout(()=>{setCursor(selected+1);setReplaying(false);},280);
    return ()=>clearTimeout(timer);
  },[replaying,selected]);
  function navigate(ply:number){setReplaying(false);setCursor(ply);}
  function replay(){
    if(cursor===selected)navigate(selected+1);
    else {setCursor(selected);setReplaying(true);}
  }
  const side=draft.game.side==="white"?"w":"b";
  const fen=cursor===0?moves[0].before:moves[cursor-1].after;
  const last=moves[cursor-1], current=moves[cursor], chosen=moves[selected];
  const frames=useMemo(()=>[moves[0].before,...moves.map(m=>m.after)],[moves]);
  const {evaluation,failed,retry}=useLiveEval(fen,engine);
  const best=evaluation?.lines[0];
  const canSelect=!!current && current.color===side && cursor!==selected;
  const browsing=cursor!==selected && cursor!==selected+1;

  async function go(customize:boolean) {
    if(working.current)return;
    working.current=true;setBusy(true);setError("");
    pin();
    const next:Draft={...draft,plyIndex:selected,question:question.trim()||draft.question,
      ...(selected!==draft.plyIndex?{suggested:undefined,intendedLine:[],note:"",positionEval:undefined,gameEval:undefined}:{})};
    try {
      await save({draft:next});
      if(customize) {router.push("/create/question");return;}
      const legacy=!!(user&&readIntent(user.id)?.target);
      const token=await publish(next,!legacy);
      router.replace("/create/share?token="+encodeURIComponent(token)+(legacy?"&legacy=1":""));
    } catch(e) {setError(errorMessage(e));working.current=false;setBusy(false);}
  }
  return <Flow back="/home" wide>
    <section className="quick-highlight" aria-label="Share-ready highlight">
      <header className="quick-highlight-heading">
        <div className="highlight-review-title">{selected===draft.plyIndex&&<TacticMark motif={moment.motif??(moment.tag==="foundMate"?"matingCombination":moment.tag==="sacrifice"?"sacrifice":undefined)}/>}<h1 className="title">{selected===draft.plyIndex?presentation.label:"Your position"}<em>.</em></h1></div>
        <p className="sub">vs {moment.opponent} · Move {chosen.number} · {chosen.san}</p>
      </header>
      <div className="highlight-review" aria-label="Review game">
        <div className="highlight-review-header">
          <strong aria-live="polite">{cursor===selected?"Before "+chosen.label:cursor===0?"Start of game":"After "+last.label}</strong>
          <button className="chip" aria-pressed={engine} onClick={()=>setEngine(v=>!v)}>Engine {engine?"on":"off"}</button>
        </div>
        <div className="highlight-review-board" data-ply={cursor}>
          {engine && <EvalBar orientation={side} score={evaluation?.score} pending={!evaluation?.done&&!failed} done={evaluation?.done}/>}
          <div className="min-w-0 flex-1"><ChessBoard fen={fen} orientation={side} readOnly highlightLast={last} replayPositions={frames}
            arrows={best?[{from:best.uci.slice(0,2),to:best.uci.slice(2,4),tone:"engine"}]:[]}/></div>
        </div>
        <div className="highlight-review-controls">
          <button className="chip" aria-label="First position" disabled={cursor===0} onClick={()=>navigate(0)}>⏮</button>
          <button className="chip" aria-label="Previous move" disabled={cursor===0} onClick={()=>navigate(cursor-1)}>←</button>
          <button className="chip" onClick={()=>navigate(selected)} disabled={cursor===selected&&!replaying} aria-pressed={cursor===selected}>Before</button>
          <button className="chip" onClick={replay} disabled={replaying}>Replay {chosen.san}</button>
          <button className="chip" aria-label="Next move" disabled={cursor===moves.length} onClick={()=>navigate(cursor+1)}>→</button>
          <button className="chip" aria-label="Last position" disabled={cursor===moves.length} onClick={()=>navigate(moves.length)}>⏭</button>
        </div>
        <input type="range" aria-label="Game position" min={0} max={moves.length} value={cursor} onChange={e=>navigate(Number(e.target.value))}/>
        {engine && <section className="highlight-engine" aria-label="Engine analysis">
          <strong>Stockfish {evaluation?"· Depth "+evaluation.depth:"· Analyzing…"}</strong>
          {evaluation?.done && !evaluation.lines.length && <p>No further moves in this position.</p>}
          {evaluation?.lines.map(l=><p key={l.uci}><b>{formatScore(l.score)}</b> {lineFrom(fen,l.pv,6).moves.map(m=>m.label).join(" ")}</p>)}
          {failed && <button className="chip" onClick={retry}>Retry engine</button>}
        </section>}
      </div>
      <div className="quick-highlight-compose">
        <div className="highlight-selection">
          <div><span className="eyebrow">Selected challenge</span><strong>Before {chosen.label}</strong></div>
          {canSelect?<button className="chip" disabled={busy} onClick={()=>setSelected(cursor)}>Use this position</button>:
            browsing?<button className="chip" onClick={()=>navigate(selected)}>Back to selection</button>:null}
        </div>
        {selected!==draft.plyIndex && <button className="quick-highlight-edit" onClick={()=>{setSelected(draft.plyIndex);navigate(draft.plyIndex);}} disabled={busy}>Restore original highlight</button>}
        {browsing && !canSelect && <p className="sub">{current?"Your opponent’s turn. Choose one of your own moves.":"End of game."}</p>}
      <p className="quick-highlight-caption">Friends start before the selected move. Your answer stays hidden until they play.</p>
      <label className="block"><span className="eyebrow">Ask your friends</span>
        <input className="field" aria-label="Question" maxLength={80} value={question} onChange={e=>setQuestion(e.target.value)} disabled={busy}/>
      </label>
      <Feedback error={error}/>
      <Button disabled={busy} onClick={()=>void go(false)}>{busy?"Preparing…":<><UiIcon name="share" width="20" height="20"/> Challenge friends</>}</Button>
      <Button variant="secondary" disabled={busy} onClick={()=>void go(true)}>Customize challenge</Button>
      <Link className="quick-highlight-edit" href={"/create/moment/"+draft.game.id+"?ply="+selected}>Choose another move</Link>
      </div>
    </section>
  </Flow>;
}

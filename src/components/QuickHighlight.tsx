"use client";

import { useRef, useState } from "react";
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
import { HighlightPreview } from "./HighlightPreview";
import { UiIcon } from "./UiIcon";

export function QuickHighlight({game,index}: {game:Game;index:number}) {
  const {user}=useApp();
  const {result,loading,unavailable}=useRecommendedMoments(user?.id,game.id);
  const moment=result?.moments.find(m=>m.index===index);
  const draft=moment && highlightDraft(game,moment);
  if(loading) return <PageLoading/>;
  if(!moment || !draft || unavailable) return <Flow back="/home">
    <h1 className="title">Choose a position.</h1>
    <p className="sub">This highlight is no longer available. You can still choose a move from the game.</p>
    <Button href={"/create/moment/"+game.id+"?ply="+index}>Open game</Button>
    <Button variant="secondary" href="/home">Back to highlights</Button>
  </Flow>;
  return <ReadyHighlight key={game.id+":"+index} moment={moment} draft={draft}/>;
}

function ReadyHighlight({moment,draft}: {moment:RecommendedMoment;draft:Draft}) {
  const {save,publish,user}=useApp();
  const router=useRouter();
  const [question,setQuestion]=useState(draft.question);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const working=useRef(false);
  const presentation=momentPresentation(moment);
  async function go(customize:boolean) {
    if(working.current)return;
    working.current=true;setBusy(true);setError("");
    const next={...draft,question:question.trim()||draft.question};
    try {
      await save({draft:next});
      if(customize) {router.push("/create/question");return;}
      const token=await publish(next);
      router.replace("/create/share?token="+encodeURIComponent(token)+(user&&readIntent(user.id)?.target?"&legacy=1":""));
    } catch(e) {setError(errorMessage(e));working.current=false;setBusy(false);}
  }
  return <Flow back="/home">
    <section className="quick-highlight" aria-label="Share-ready highlight">
      <h1 className="title">{presentation.label}<em>.</em></h1>
      <p className="sub">vs {moment.opponent} · Move {moment.moveNumber} · {moment.playedSan}</p>
      <HighlightPreview fen={moment.fen} side={moment.side} playedSan={moment.playedSan}/>
      <p className="quick-highlight-caption">Friends start before your move. Your answer stays hidden until they play.</p>
      <label className="block"><span className="eyebrow">Ask your friends</span>
        <input className="field" aria-label="Question" maxLength={80} value={question} onChange={e=>setQuestion(e.target.value)} disabled={busy}/>
      </label>
      <Feedback error={error}/>
      <Button disabled={busy} onClick={()=>void go(false)}>{busy?"Preparing…":<><UiIcon name="share" width="20" height="20"/> Challenge friends</>}</Button>
      <Button variant="secondary" disabled={busy} onClick={()=>void go(true)}>Customize challenge</Button>
      <Link className="quick-highlight-edit" href={"/create/moment/"+draft.game.id+"?ply="+draft.plyIndex}>Choose another move</Link>
    </section>
  </Flow>;
}

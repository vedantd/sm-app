"use client";
import Link from "next/link";
import { useApp } from "@/lib/store";
import { PhoneShell } from "./PhoneShell";
import { TabHeader } from "./TabHeader";
import { BottomNav } from "./BottomNav";
import { IncomingPositionCard } from "./IncomingPositionCard";
import { ChatAvatar } from "./social/ChatAvatar";
import { Button } from "./Button";
import { incomingPositions, homeActions } from "@/lib/home";
import { PositionThumbnail } from "./social/PositionThumbnail";
import { PushPrompt } from "./PushPrompt";
import type { DeliveryView } from "@/lib/social-types";

export function ChallengeActivity(){
  const app=useApp();
  const {act, deliveries, challenges, threads, activity, players}=app;
  const {waiting,played}=incomingPositions(deliveries);
  const {replies}=homeActions(app,app.sent);
  const updates=activity.filter(n=>n.thread&&(n.kind==="comment"||n.kind==="reaction")).flatMap(n=>{
    const t=threads.find(t=>t.id===n.thread);
    if(!t)return [];
    const to=t.mine ? "/responses/"+t.challenge+"?player="+encodeURIComponent(n.actor) : "/reveal/"+t.share;
    return [{n,t,to}];
  });
  const card=(d:DeliveryView)=>{
    const c=challenges.find(c=>c.token===d.share);
    return <IncomingPositionCard key={d.challenge} delivery={d} challenge={c} showDate/>;
  };
  return <PhoneShell className="wide"><main className="flow dashboard">
    <TabHeader/>
    <header><Link href="/home" className="results-back">← Home</Link><h1 className="title">Activity.</h1><p className="sub">Positions to play and updates from your friends.</p></header>
    <section className="home-section social-span" aria-label="To play">
      <h2 className="section-title">To play {waiting.length>0&&<span className="pill">{waiting.length}</span>}</h2>
      {waiting.length? <div className="home-action-list">{waiting.map(card)}</div> : <p className="sub">You’re caught up.</p>}
    </section>
    {replies.length>0&&<section className="home-section social-span" aria-label="New responses">
      <h2 className="section-title">New responses</h2>
      <div className="home-action-list">{replies.map(({challenge:c,count,recent})=><Link className="home-action-card" key={c.token} href={"/responses/"+c.token}><PositionThumbnail fen={c.fen} orientation={c.sideToMove}/><span className="home-action-text"><strong>{c.question}</strong><small>@{recent.handle}{count>1?" and "+(count-1)+" more":" played"}</small></span><span className="home-action-cta">Compare</span></Link>)}</div>
    </section>}
    {(waiting.length>0||played.length>0||replies.length>0)&&<PushPrompt context="inbox"/>}
    {updates.length>0&&<section className="home-section social-span" aria-label="Discussion updates">
      <h2 className="section-title">Position replies</h2>
      <div className="home-action-list">{updates.map(({n,t,to})=><Link className="home-action-card" href={to} key={n.id}
        onClick={()=>{if(!n.read)void act("readActivity",{id:n.id}).catch(()=>{});}}>
        <ChatAvatar title={players.find(p=>p.id===n.actor)?.handle||"Player"}/>
        <span className="home-action-text"><strong>{t.title}</strong><small>@{players.find(p=>p.id===n.actor)?.handle||"Player"} {n.text}</small></span>
        {!n.read&&<span className="pill bg-lime">New</span>}<span aria-hidden>→</span>
      </Link>)}</div>
    </section>}
    <section className="home-section social-span" aria-label="Played positions"><h2 className="section-title">Played</h2>
      {played.length?<div className="home-action-list">{played.map(card)}</div>:<div className="space-y-3"><p className="sub">Positions you attempt will appear here.</p><Button href="/discover" variant="secondary" className="!w-auto">Explore positions</Button></div>}
    </section>
  </main><BottomNav/></PhoneShell>;
}

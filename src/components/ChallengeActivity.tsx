"use client";
import Link from "next/link";
import { useApp } from "@/lib/store";
import { PhoneShell } from "./PhoneShell";
import { TabHeader } from "./TabHeader";
import { BottomNav } from "./BottomNav";
import { PositionThumbnail } from "./social/PositionThumbnail";
import { ChatAvatar } from "./social/ChatAvatar";
import { Button } from "./Button";
import { resultDate } from "@/lib/when";
import type { DeliveryView } from "@/lib/social-types";

const href=(d:DeliveryView)=>d.played ? "/reveal/"+d.share : (d.audience==="Public link"?"/c/":"/inbox/position/")+d.share;

export function ChallengeActivity(){
  const app=useApp();
  const {act, deliveries, challenges, threads, activity, players}=app;
  const unique=new Map<string,DeliveryView>();
  for(const d of [...deliveries].sort((a,b)=>b.at-a.at)){
    if(d.owner||(!d.played&&!d.available))continue;
    const prior=unique.get(d.challenge);
    if(!prior||(!prior.played&&d.played))unique.set(d.challenge,d);
  }
  const waiting=[...unique.values()].filter(d=>!d.played);
  const played=[...unique.values()].filter(d=>d.played);
  const updates=activity.filter(n=>n.thread&&(n.kind==="comment"||n.kind==="reaction")).flatMap(n=>{
    const t=threads.find(t=>t.id===n.thread);
    if(!t)return [];
    const to=t.mine ? "/responses/"+t.challenge+"?player="+encodeURIComponent(n.actor) : "/reveal/"+t.share;
    return [{n,t,to}];
  });
  const card=(d:DeliveryView)=>{
    const c=challenges.find(c=>c.token===d.share);
    return <Link className="home-action-card" href={href(d)} key={d.challenge}>
      {c?<PositionThumbnail fen={c.fen} orientation={c.sideToMove}/>:<ChatAvatar title={d.creator.handle}/>}
      <span className="home-action-text"><strong>{d.question}</strong><small>@{d.creator.handle} · {resultDate(d.at)}</small></span>
      <span className="home-action-cta">{d.played?"Review":"Play"} →</span>
    </Link>;
  };
  return <PhoneShell className="wide"><main className="flow dashboard">
    <TabHeader/>
    <header><Link href="/home" className="results-back">← Home</Link><h1 className="title">Activity.</h1><p className="sub">Your received challenges and position replies.</p></header>
    <section className="home-section social-span" aria-label="To play">
      <h2 className="section-title">To play {waiting.length>0&&<span className="pill">{waiting.length}</span>}</h2>
      {waiting.length? <div className="home-action-list">{waiting.map(card)}</div> : <p className="sub">You’re caught up.</p>}
    </section>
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

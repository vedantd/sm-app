"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { PhoneShell } from "@/components/PhoneShell";
import { TabHeader } from "@/components/TabHeader";
import { GuestClaim } from "@/components/GuestPlay";
import { MomentRecommendations } from "@/components/MomentRecommendations";
import { PuzzleShelf } from "@/components/public-social/PuzzleShelf";
import { WeeklyRecap } from "@/components/WeeklyRecap";
import { PublicPositionCard } from "@/components/public-social/PositionCard";
import { PositionThumbnail } from "@/components/social/PositionThumbnail";
import { ChatAvatar } from "@/components/social/ChatAvatar";
import { Button } from "@/components/Button";
import { useApp } from "@/lib/store";
import { v1Mode } from "@/lib/api/compat";
import { homeActions, firstShareStep } from "@/lib/home";
import { discoverPositions, type PublicPosition } from "@/lib/public-social";

export default function HomePage() {
  const app=useApp();
  if(!v1Mode) return <PhoneShell><main className="flow"><Button href="/inbox">Open Inbox</Button></main></PhoneShell>;
  if(!app.user)return null; // the AppProvider owns sign-in continuation
  if(app.guest)return <PhoneShell><main className="flow"><h1 className="title">Your move.</h1><GuestClaim/><PuzzleShelf dailyOnly/><Button href="/discover" variant="secondary">Explore positions</Button><button className="text-sm font-bold underline" onClick={()=>void app.signOut()}>Sign out</button></main></PhoneShell>;
  return <Home key={app.user.id} owner={app.user.id} handle={app.user.handle}/>;
}

function Home({owner,handle}:{owner:string;handle:string}) {
  const app=useApp();
  const {waiting,replies}=useMemo(()=>homeActions(app,app.sent),[app]);
  const [expandedWaiting,setExpandedWaiting]=useState(false);
  const [expandedReplies,setExpandedReplies]=useState(false);
  const [following,setFollowing]=useState<PublicPosition[]>();
  const discussionCount=app.activity.filter(n=>!n.read&&n.thread&&(n.kind==="comment"||n.kind==="reaction")).length;
  const quiet=!waiting.length&&!replies.length&&!discussionCount;
  // A small public preview below your private actions. Same scoped public-feed
  // endpoint and cards as Discover; never fetch recipient details or solutions.
  useEffect(()=>{
    if (!quiet) return; // private actions take precedence; Discover remains available
    let active=true, controller:AbortController|undefined;
    const load=async()=>{
      if(controller||document.hidden)return;
      controller=new AbortController();
      try{
        const page=await discoverPositions("following",0,controller.signal);
        if(active)setFollowing(page.items);
      }catch{/* Discover is still available if this preview is offline. */}
      finally{controller=undefined;}
    };
    void load();
    const timer=window.setInterval(load,60_000);
    window.addEventListener("focus",load);
    return()=>{active=false;controller?.abort();clearInterval(timer);window.removeEventListener("focus",load);};
  },[owner,quiet]);
  const next=firstShareStep(app.sent,app.games.length,app.deliveries.some(d=>d.played));
  const pendingIds=new Set(waiting.map(d=>d.challenge));
  const followPositions=following?.filter(p=>!p.own&&!p.played&&!pendingIds.has(p.id)&&!app.deliveries.some(d=>d.challenge===p.id&&d.played)).slice(0,2);
  return <PhoneShell className="wide">
    <main className="personal-home">
      <TabHeader />
      <header className="home-title-row">
        <h1 className="title">Your <em>move.</em></h1>
      </header>
      <div className="personal-home-grid">
        <div className="home-primary">
          {waiting.length>0 && <section aria-label="Your turn" className="home-section">
            <div className="home-section-heading"><h2>Your turn <span>{waiting.length}</span></h2>{waiting.length>2&&<button className="text-sm font-bold underline" aria-expanded={expandedWaiting} onClick={()=>setExpandedWaiting(v=>!v)}>{expandedWaiting?"Show less":"Show all"}</button>}</div>
            <div className="home-action-list">{waiting.slice(0,expandedWaiting?waiting.length:2).map(d=>{
              const c=app.challenges.find(c=>c.token===d.share);
              return <Link href={(d.audience==="Public link"?"/c/":"/inbox/position/")+d.share} className="home-action-card pending" key={d.challenge}>
                {c?<PositionThumbnail fen={c.fen} orientation={c.sideToMove}/>:<ChatAvatar title={d.creator.handle}/>}
                <span className="home-action-text"><strong>{d.question||"What would you play?"}</strong><small>@{d.creator.handle}{d.circleId?" · "+d.audience:""}</small></span>
                <span className="home-action-cta">Play →</span>
              </Link>;
            })}</div>
          </section>}
          {replies.length>0&&<section aria-label="New responses" className="home-section">
            <div className="home-section-heading"><h2>New moves <span>{replies.reduce((n,r)=>n+r.count,0)}</span></h2>{replies.length>2&&<button className="text-sm font-bold underline" aria-expanded={expandedReplies} onClick={()=>setExpandedReplies(v=>!v)}>{expandedReplies?"Show less":"Show all"}</button>}</div>
            <div className="home-action-list">{replies.slice(0,expandedReplies?replies.length:2).map(({challenge:c,count,recent})=><Link href={"/responses/"+c.token} className="home-action-card" key={c.token}>
              <PositionThumbnail fen={c.fen} orientation={c.sideToMove}/>
              <span className="home-action-text"><strong>{c.question}</strong><small>@{recent.handle}{count>1?" and "+(count-1)+" more":" played"}</small></span>
              <span className="home-action-cta">Compare →</span>
            </Link>)}</div>
          </section>}
          {discussionCount>0&&<Link href="/inbox" className="home-action-card"><span className="home-action-text"><strong>Position replies</strong><small>{discussionCount} new {discussionCount===1?"update":"updates"}</small></span><span className="home-action-cta">View →</span></Link>}
          <Link href="/inbox" className="text-sm font-bold underline self-start">View all activity →</Link>
          <MomentRecommendations limit={5}/>
          {quiet&&<section className={"home-quiet"+(next.kind==="resume"?" home-resume":"")} aria-label="Next step">
            <h2>{next.title}</h2>
            <p>{next.description}</p>
            <Link className="home-quiet-action" href={next.href}>{next.action} →</Link>
          </section>}

          {quiet&&!app.user?.chesscom&&!app.user?.lichess&&next.kind==="caught-up"&&<Link href="/profile/edit" className="home-connect">
            <span><strong>Find moments in your games</strong><small>Add your Chess.com or Lichess username.</small></span><b aria-hidden>→</b>
          </Link>}
          {quiet && followPositions && followPositions.length>0&&<section className="home-section home-follow" aria-label="From players you follow">
            <div className="home-section-heading"><h2>From players you follow</h2><Link href="/discover">Discover →</Link></div>
            <div className="home-follow-grid">{followPositions.map(p=><PublicPositionCard key={p.id} position={p}/>)}</div>
          </section>}
          <section className="home-section home-create-tools" aria-label="Create a challenge">
            <div className="home-section-heading"><h2>Create a challenge</h2></div>
            <Link href="/games" className="home-connect"><span><strong>Pick from your games</strong><small>Find an interesting moment.</small></span><b aria-hidden>→</b></Link>
            <div className="home-import-links"><Link href="/create/import?source=chesscom">Chess.com</Link><Link href="/create/import?source=lichess">Lichess</Link><Link href="/create/import?source=pgn">Paste PGN</Link></div>
          </section>
        </div>
        <aside className="home-secondary">
          <PuzzleShelf dailyOnly/>
          <WeeklyRecap owner={owner} handle={handle} compact={!quiet}/>
        </aside>
      </div>
    </main>
    <BottomNav/>
  </PhoneShell>;
}

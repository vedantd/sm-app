"use client";
import { discoverEnabled } from "@/lib/launch-features";
import { ProviderIcon } from "@/components/ProviderIcon";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { PhoneShell } from "@/components/PhoneShell";
import { TabHeader } from "@/components/TabHeader";
import { GuestClaim } from "@/components/GuestPlay";
import { ConnectChess } from "@/components/ConnectChess";
import { TacticMark } from "@/components/TacticMark";
import { MomentRecommendations } from "@/components/MomentRecommendations";
import { PuzzleShelf } from "@/components/public-social/PuzzleShelf";
import { UiIcon } from "@/components/UiIcon";
import { PublicPositionCard } from "@/components/public-social/PositionCard";
import { ResponseShortcut } from "@/components/ResponseShortcut";
import { IncomingPositionCard } from "@/components/IncomingPositionCard";
import { Button } from "@/components/Button";
import { useApp } from "@/lib/store";
import { v1Mode } from "@/lib/api/compat";
import { homeActions, firstShareStep } from "@/lib/home";
import { storeIntent } from "@/lib/share-intent";
import { discoverPositions, type PublicPosition } from "@/lib/public-social";

export default function HomePage() {
  const app=useApp();
  if(!v1Mode) return <PhoneShell><main className="flow"><Button href="/inbox">Open Inbox</Button></main></PhoneShell>;
  if(!app.user)return null; // the AppProvider owns sign-in continuation
  if(app.guest)return <PhoneShell><main className="flow"><h1 className="title">Your move.</h1><GuestClaim/>{discoverEnabled&&<><PuzzleShelf dailyOnly/><Button href="/discover" variant="secondary">Explore positions</Button></>}<button className="text-sm font-bold underline" onClick={()=>void app.signOut()}>Sign out</button></main></PhoneShell>;
  return <Home key={app.user.id} owner={app.user.id}/>;
}

function Home({owner}:{owner:string}) {
  const app=useApp();
  useEffect(()=>{storeIntent(undefined);},[owner]);
  const {waiting,recentResponseCount}=useMemo(()=>homeActions(app,app.sent),[app]);
  const [following,setFollowing]=useState<PublicPosition[]>();
  const discussionCount=app.activity.filter(n=>!n.read&&n.thread&&(n.kind==="comment"||n.kind==="reaction")).length;
  const linked=!!(app.user?.chesscom||app.user?.lichess);
  const firstUse=!linked&&!app.games.length&&!app.sent.length;
  const firstShare=!app.sent.length;
  const quiet=discoverEnabled&&!firstUse&&!waiting.length&&!recentResponseCount&&!discussionCount;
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
  const incoming=waiting.length>0 && <section aria-label="Your turn" className="home-section">
            <div className="home-section-heading"><h2>Your turn <span>{waiting.length}</span></h2>{<Link href="/inbox">See all</Link>}</div>
            <div className="home-action-list">{waiting.slice(0,2).map(d=>{
              const c=app.challenges.find(c=>c.token===d.share);
              return <IncomingPositionCard key={d.challenge} delivery={d} challenge={c}/>;
            })}</div>
          </section>;
  return <PhoneShell className="wide">
    <main className="personal-home">
      <TabHeader />
      {firstUse ? <header className="first-use-intro">
        <p>Find great moves from your games, send positions to friends and see what they would play.</p>
        <div className="first-use-loop" aria-label="How SameMove works">
          <div><span className="first-use-icon"><TacticMark motif="knightFork"/></span><strong>Find a move</strong></div>
          <UiIcon name="arrow"/>
          <div><span className="first-use-icon"><UiIcon name="share" width="25" height="25"/></span><strong>Send it</strong></div>
          <UiIcon name="arrow"/>
          <div><span className="first-use-icon"><UiIcon name="responses" width="25" height="25"/></span><strong>Get replies</strong></div>
        </div>
      </header> : <header className="home-title-row">
        <h1 className="title">Your <em>move.</em></h1>
      </header>}
      <div className="personal-home-grid">
        <div className="home-primary">
          {linked ? <MomentRecommendations firstShare={firstShare}/> : <ConnectChess firstUse={firstUse}/>}
          {incoming}
          {recentResponseCount>0&&<ResponseShortcut count={recentResponseCount} recent/>}
          {discussionCount>0&&<Link href="/inbox" className="home-action-card"><span className="home-action-text"><strong>Position replies</strong><small>{discussionCount} unread {discussionCount===1?"update":"updates"}</small></span><span className="home-action-cta">View →</span></Link>}
          {next.kind==="resume"&&<section className="home-quiet home-resume" aria-label="Next step">
            <h2>{next.title}</h2><p>{next.description}</p>
            <Link className="home-quiet-action" href={next.href}>{next.action} →</Link>
          </section>}
          {quiet && followPositions && followPositions.length>0&&<section className="home-section home-follow" aria-label="From players you follow">
            <div className="home-section-heading"><h2>From players you follow</h2><Link href="/discover">Discover →</Link></div>
            <div className="home-follow-grid">{followPositions.map(p=><PublicPositionCard key={p.id} position={p}/>)}</div>
          </section>}
          {!firstUse&&<details className="reveal-more home-create-tools">
            <summary>Pick a different position</summary>
            <div className="reveal-more-body">
              <Link href="/games" className="home-connect"><span><strong>All your games</strong><small>Choose any moment manually.</small></span><b aria-hidden>→</b></Link>
              <div className="home-import-links"><Link href="/create/import?source=chesscom" className="provider-icon-only" aria-label="Import from Chess.com" title="Import from Chess.com"><ProviderIcon provider="chesscom"/></Link><Link href="/create/import?source=lichess" className="provider-icon-only" aria-label="Import from Lichess" title="Import from Lichess"><ProviderIcon provider="lichess"/></Link><Link href="/create/import?source=pgn">Paste PGN</Link></div>
            </div>
          </details>}
        </div>
        {!firstUse&&<aside className="home-secondary">
          {linked&&(!app.user?.chesscom||!app.user?.lichess)&&<Link href="/profile/edit" className="home-action-card" aria-label={"Add "+(app.user?.chesscom?"Lichess":"Chess.com")+" account"}><span className={"provider-mark "+(app.user?.chesscom?"lichess":"chesscom")} aria-hidden><ProviderIcon provider={app.user?.chesscom?"lichess":"chesscom"}/></span><span className="home-action-text"><strong>Add account</strong><small>Find highlights across both accounts.</small></span><UiIcon name="chevron"/></Link>}
          {discoverEnabled&&<Link href="/discover" className="home-action-card"><UiIcon name="play" width="24" height="24"/><span className="home-action-text"><strong>Discover positions</strong><small>Play the daily challenge or try a player’s position.</small></span><UiIcon name="chevron"/></Link>}
        </aside>}
        {discoverEnabled&&firstUse&&<Link className="first-use-explore" href="/discover">Explore positions instead <UiIcon name="chevron"/></Link>}
      </div>
    </main>
    <BottomNav/>
  </PhoneShell>;
}

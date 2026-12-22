"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { boardSvg } from "@/lib/board-svg";
import { puzzleShelf, type PuzzleShelf as Shelf, type Puzzle } from "@/lib/community-puzzles";
import { useApp } from "@/lib/store";
import { DailyHabit } from "./DailyHabit";

function Card({ puzzle, daily }: {puzzle: Puzzle; daily: boolean}) {
  const side=puzzle.sideToMove === "w" ? "White" : "Black";
  return <Link href={"/daily/" + puzzle.id} className={"home-action-card puzzle-shelf-card " + (daily ? "daily-feature pending" : "")}>
    <Image src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(boardSvg(puzzle.fen, puzzle.sideToMove))} width={144} height={144} unoptimized alt={side + " to move"} className="public-board-thumb"/>
    <span className="home-action-text"><small>{daily ? "Daily position" : "Past position"}{puzzle.dailyNumber? " #"+puzzle.dailyNumber:""}</small><strong>{puzzle.theme??"What would you play?"}</strong><small>{puzzle.difficulty} · {side} to move</small>{typeof puzzle.players==="number" && <small>{puzzle.players===0 ? "Be the first to play" : puzzle.players+" "+(puzzle.players===1?"player":"players")+" locked in"}</small>}<span className="home-action-cta">{puzzle.played ? "Results →" : "Play →"}</span></span>
  </Link>;
}

export function PuzzleShelf({ dailyOnly = false }: {dailyOnly?: boolean}) {
  const {user}=useApp();
  const [shelf, setShelf] = useState<Shelf>();
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(() => {
    let active=true, controller:AbortController|undefined;
    const load=()=>{
      if(controller || document.hidden)return;
      controller=new AbortController();
      puzzleShelf(controller.signal).then(s=>{if(active){setShelf(s);setError(false);}}).catch(()=>{if(active)setError(true);}).finally(()=>{controller=undefined;});
    };
    load();
    const timer=window.setInterval(load,60_000);
    window.addEventListener("focus",load);
    return ()=>{active=false;controller?.abort();window.clearInterval(timer);window.removeEventListener("focus",load);};
  }, [user?.id,retry]);
  if (!shelf?.items.length) return error?<section className="home-section"><button className="chip" onClick={()=>setRetry(n=>n+1)}>Retry daily position</button></section>:null;
  const activeDaily=shelf.activeDaily!==false;
  return <section className="home-section puzzle-shelf" aria-label="Community puzzles">
    <div className="home-section-heading"><h2>{activeDaily ? "Today's challenge" : "Position archive"}</h2>{dailyOnly && <Link href="/discover">Discover →</Link>}</div>
    <div className="home-action-list">{shelf.items.slice(0, dailyOnly ? 1 : 3).map((p,i) => <Card key={p.id} puzzle={p} daily={activeDaily&&i===0}/>)}</div>
    {activeDaily&&user&&shelf.habit&&<DailyHabit habit={shelf.habit}/>}
    {!dailyOnly && <p className="sub">From real Lichess games. One move, then compare with SameMove players.</p>}
  </section>;
}

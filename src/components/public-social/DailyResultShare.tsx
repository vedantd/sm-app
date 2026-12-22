"use client";
import { useState } from "react";
import { Button } from "@/components/Button";
import type { PuzzleDetail } from "@/lib/community-puzzles";
import { dailyShareText } from "@/lib/daily-share";

export function DailyResultShare({puzzle}:{puzzle:PuzzleDetail}) {
  const [open,setOpen]=useState(false);
  const [notice,setNotice]=useState("");
  if (!puzzle.attempt || !puzzle.community || puzzle.matches===undefined) return null;
  const text=dailyShareText(puzzle);
  const url=()=>new URL("/daily/"+puzzle.id, location.origin).href;
  async function copy() {
    try {await navigator.clipboard.writeText(text+"\n"+url());setNotice("Result copied.");}
    catch {setNotice("Copy the preview and position link manually.");}
  }
  async function share() {
    if(!navigator.share){await copy();return;}
    try{await navigator.share({title:"My SameMove result",text,url:url()});}
    catch(e){if(!(e instanceof Error&&e.name==="AbortError"))setNotice("Sharing didn’t open. Try copying the result.");}
  }
  return <section className="daily-result-share" aria-label="Share daily result">
    <div className="daily-result-head"><strong>Share your result</strong><span>No spoilers</span></div>
    <p className="sub">Challenge your friends to the same position.</p>
    {!open?<Button onClick={()=>setOpen(true)}>Preview & share →</Button>:<>
      <div className="daily-share-preview"><pre>{text}</pre></div>
      <div className="daily-share-actions"><Button onClick={()=>void share()}>Share result</Button><Button variant="secondary" onClick={()=>void copy()}>Copy result</Button></div>
      <button className="text-sm font-bold underline" onClick={()=>{setOpen(false);setNotice("");}}>Close preview</button>
      {notice&&<p className="sub" role="status">{notice}</p>}
    </>}
  </section>;
}

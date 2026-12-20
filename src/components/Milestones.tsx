"use client";

import { useEffect, useState } from "react";
import { getMilestones, nextMilestone, type Achievement, type Milestone } from "@/lib/milestones";
import { v1Mode } from "@/lib/api/compat";

const marks: Record<string, string> = {
  first_move: "♟",
  ten_moves: "♞",
  first_spark: "✦",
  position_maker: "♜",
  circle_builder: "♚",
};

function Mark({ achievement, earned = true }: { achievement: Achievement; earned?: boolean }) {
  return <span className={"milestone-mark "+(earned ? "earned " : "locked ")+"mark-"+achievement.id} aria-hidden>{marks[achievement.id] ?? "✦"}</span>;
}

export function PublicAchievements({ achievements }: { achievements?: Achievement[] }) {
  if (!achievements?.length) return null;
  return <section className="public-achievements" aria-label="Public milestones">
    <h2>Public milestones</h2>
    <div className="milestone-chips">
      {achievements.map(a => <div className="milestone-chip" key={a.id}>
        <Mark achievement={a}/>
        <span><strong>{a.title}</strong><small>{a.description}</small></span>
      </div>)}
    </div>
    <p className="sub">Based on replies to currently public positions.</p>
  </section>;
}

function Progress({ milestone: m }: {milestone: Milestone}) {
  return <div className="milestone-progress-item">
    <Mark achievement={m} earned={m.earned}/>
    <div className="milestone-progress-body">
      <div className="milestone-progress-title"><strong>{m.title}</strong><span>{m.earned ? "Earned" : m.current+" / "+m.target}</span></div>
      <small>{m.description}</small>
      <progress value={m.current} max={m.target} aria-label={m.title+" progress"}/>
    </div>
  </div>;
}

export function PersonalMilestones({ owner }: { owner: string }) {
  // The parent is keyed by user ID. Abort on unmount so an old account's
  // private progress cannot appear when the identity changes.
  const [result,setResult] = useState<{owner:string; milestones:Milestone[]}>();
  const [error,setError] = useState(false);
  const [revision,setRevision] = useState(0);
  useEffect(() => {
    if(!v1Mode) return;
    let active=true, controller:AbortController|undefined;
    const load=async()=>{
      if(controller || document.hidden) return;
      controller=new AbortController();
      try {
        const data=await getMilestones(controller.signal);
        if(active){
          if(data.ownerId!==owner){setResult(undefined);setError(true);return;}
          setResult({owner,milestones:data.milestones});setError(false);
        }
      } catch {
        if(active){setResult(undefined);setError(true);}
      } finally {controller=undefined;}
    };
    void load();
    window.addEventListener("focus",load);
    return ()=>{active=false;controller?.abort();window.removeEventListener("focus",load);};
  },[owner,revision]);
  if(!v1Mode)return null;
  const milestones=result?.owner===owner?result.milestones:undefined;
  const earned=milestones?.filter(m=>m.earned)??[];
  const next=milestones?nextMilestone(milestones):undefined;
  return <section id="milestones" className="account-section personal-milestones" aria-label="Your milestones">
    <h2>Milestones {milestones&&<span>{earned.length} of {milestones.length}</span>}</h2>
    {milestones ? <>
      <p className="sub">Your private progress. Public milestones only reflect public replies.</p>
      {earned.length>0&&<div className="milestone-chips" aria-label="Earned milestones">
        {earned.map(m=><div className="milestone-chip" key={m.id}><Mark achievement={m}/><strong>{m.title}</strong></div>)}
      </div>}
      {next&&<div className="milestone-next"><span className="eyebrow">Next milestone</span><Progress milestone={next}/></div>}
      {!next&&<p className="font-semibold text-sm">All milestones earned!</p>}
      <details className="milestone-details">
        <summary>See all milestones</summary>
        <div className="milestone-all">{milestones.map(m=><Progress key={m.id} milestone={m}/>)}</div>
        <p className="sub">Live progress can change if positions or replies are removed. Multiple shares of the same game moment count once.</p>
      </details>
    </>:error?<div className="flex flex-wrap items-center gap-2"><p className="sub">Milestones unavailable right now.</p><button onClick={()=>{setError(false);setRevision(n=>n+1);}} className="chip">Retry</button></div>:<p role="status" className="sub">Loading milestones…</p>}
  </section>;
}

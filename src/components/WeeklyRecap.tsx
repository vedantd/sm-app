"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { v1Request } from "@/lib/api/compat";
import { hasRecap, recapMetrics, type WeeklyRecap as Recap } from "@/lib/home";

function range(r: Recap) {
  const year = new Date(r.startAt).getFullYear() !== new Date(r.endAt).getFullYear() ? "numeric" as const : undefined;
  const format = (date: number) => new Date(date).toLocaleDateString(undefined, { month:"short", day:"numeric", year });
  return format(r.startAt) + " – " + format(r.endAt);
}

/** Render only the explicitly previewed aggregate totals, on-device. There is
 * no public endpoint, private position, profile link or third-party identity. */
async function recapFile(r: Recap, handle: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080; canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Unable to draw recap");
  const w=canvas.width, h=canvas.height;
  ctx.fillStyle="#FFF8E7"; ctx.fillRect(0,0,w,h);
  const text=(str:string,x:number,y:number,size:number,weight=700,color="#141414")=>{
    ctx.fillStyle=color; ctx.font=weight+" "+size+"px system-ui, sans-serif";
    ctx.fillText(str,x,y);
  };
  const tile=(x:number,y:number,width:number,height:number,fill:string)=>{
    ctx.fillStyle="#141414"; ctx.fillRect(x+8,y+8,width,height);
    ctx.fillStyle=fill; ctx.fillRect(x,y,width,height);
    ctx.strokeStyle="#141414"; ctx.lineWidth=4; ctx.strokeRect(x,y,width,height);
  };
  text("SameMove",64,94,44,800);
  text("My week in",64,227,86,800);
  text("chess.",64,324,105,800);
  text("@"+handle,64,406,38,700);
  text("Last 7 days · "+range(r),64,456,31,500);
  recapMetrics(r).forEach((m,i)=>{
    const x=64+(i%2)*490, y=510+Math.floor(i/2)*290;
    tile(x,y,460,262,i===0?"#C8FF3D":i===1?"#E7DDFF":"#FFFCF4");
    const formatted=m.value.toLocaleString();
    text(formatted,x+28,y+125,formatted.length>5?65:94,800);
    text(m.label,x+28,y+215,34,700);
  });
  text("One move. No takebacks.",64,1200,43,800);
  text("samemove.vercel.app",64,1260,32,500);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
  if(!blob) throw Error("Unable to create recap image");
  return new File([blob],"samemove-weekly-recap.png",{type:"image/png"});
}

export function WeeklyRecap({ owner, handle, compact = false }: { owner: string; handle: string; compact?: boolean }) {
  const [expanded,setExpanded]=useState(false);
  const [state,setState]=useState<{owner:string;recap:Recap}>();
  const [preview,setPreview]=useState(false);
  const [file,setFile]=useState<File>();
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    let active=true, controller:AbortController|undefined;
    const load=async()=>{
      if(controller || document.hidden) return;
      controller=new AbortController();
      try{
        const recap=await v1Request<Recap>("/me/weekly-recap","GET",undefined,undefined,controller.signal);
        if(active)setState({owner,recap});
      }catch{/* Older backend or offline: simply leave the optional recap out. */}
      finally{controller=undefined;}
    };
    void load();
    const timer=window.setInterval(load,60_000);
    window.addEventListener("focus",load);
    return ()=>{active=false;controller?.abort();clearInterval(timer);window.removeEventListener("focus",load);};
  },[owner]);
  const recap=state?.owner===owner?state.recap:undefined;
  // Freeze the displayed preview when opened so its image cannot drift from
  // the totals the user has actually reviewed.
  const [snapshot,setSnapshot]=useState<Recap>();
  useEffect(()=>{
    if(!preview||!snapshot)return;
    let active=true;
    recapFile(snapshot,handle).then(f=>{if(active)setFile(f);}).catch(()=>{if(active)setNotice("Couldn't create the image. Close and try again.");});
    return()=>{active=false;};
  },[preview,snapshot,handle]);
  if(!recap || (!hasRecap(recap) && !preview))return null;
  const displayed=preview&&snapshot?snapshot:recap;
  function download() {
    if(!file)return;
    const url=URL.createObjectURL(file);
    const a=document.createElement("a");a.href=url;a.download=file.name;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),10_000);
    setNotice("Recap image ready to save.");
  }
  async function share() {
    if(!file)return;
    setNotice("");
    if(navigator.share&&navigator.canShare?.({files:[file]})){
      try{await navigator.share({title:"My week on SameMove",files:[file]});}
      catch(e){if(!(e instanceof Error&&e.name==="AbortError"))setNotice("Sharing didn't open. You can save the image instead.");}
    }else download();
  }
  if(compact && !expanded && !preview) return <section className="home-recap-compact" aria-label="Your weekly recap">
    <button type="button" onClick={()=>setExpanded(true)}>
      <strong>My week in chess</strong><span>View recap →</span>
    </button>
  </section>;
  return <section className="home-recap" aria-label="Your weekly recap">
    {compact && !preview && <button className="text-sm font-bold underline self-end" onClick={()=>setExpanded(false)}>Hide recap</button>}
    <header className="home-recap-head"><div><h2>My week in chess</h2><p>Last 7 days · {range(displayed)}</p></div><span aria-hidden>♟</span></header>
    <div className="home-recap-stats">
      {recapMetrics(displayed).map((m,i)=><div className={"home-recap-stat stat-"+i} key={m.label}><strong>{m.value.toLocaleString()}</strong><span>{m.label}</span></div>)}
    </div>
    {!preview?<div className="home-recap-actions"><button className="home-recap-share" onClick={()=>{setSnapshot(recap);setFile(undefined);setNotice("");setPreview(true);}}>Share my recap →</button><Link href="/profile#milestones">Milestones →</Link></div>:
      <div className="home-recap-preview">
        <p className="sub">Your image shows these totals, dates and @{handle}. No friend names, games or messages.</p>
        <div className="flex flex-wrap gap-2">
          <button className="chip" disabled={!file} onClick={()=>void share()}>{file?"Share image":"Preparing image…"}</button>
          <button className="chip" disabled={!file} onClick={download}>Save image</button>
          <button className="chip" onClick={()=>{setPreview(false);setFile(undefined);setNotice("");}}>Close</button>
        </div>
        {notice&&<p className="sub" role="status">{notice}</p>}
      </div>}
  </section>;
}

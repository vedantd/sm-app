"use client";
import {useState} from "react";
import {Button} from "./Button";
import {linkReplies,outcomeSummary} from "@/lib/outcomes";
import type {ChallengeView} from "@/lib/social-types";
import {withSource} from "@/lib/share-links";

export function OutcomeShare({challenge:c}:{challenge:ChallengeView}){
  const links=(c.tracking?.destinations||[]).filter(d=>d.kind==="link"&&d.open&&linkReplies(c,d).length>0);
  const [selected,setSelected]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const d=links.find(l=>l.id===selected)??links[0];
  if(!d)return null;
  const metrics=outcomeSummary(linkReplies(c,d),c.challengeMode==="engine");
  const link=typeof window==="undefined"?"":location.origin+"/c/"+d.id;
  const text="Great minds don’t always move alike. "+metrics.map(m=>m.value+" "+m.label.toLowerCase()).join(" · ")+". What would you play? ";
  const share=async()=>{
    setNotice("");
    try{
      if(navigator.share)await navigator.share({title:"SameMove results",text,url:withSource(link,"native")});
      else {await navigator.clipboard.writeText(text+withSource(link,"copy"));setNotice("Results and challenge link copied.");}
    }catch(e){if(!(e instanceof Error&&e.name==="AbortError"))setNotice("Couldn’t share. Try WhatsApp or save the image.");}
  };
  async function save(){
    if(busy)return;setBusy(true);setNotice("");
    try{
      const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1080;
      const ctx=canvas.getContext("2d");if(!ctx)throw Error();
      ctx.fillStyle="#f9f2df";ctx.fillRect(0,0,1080,1080);ctx.fillStyle="#17130f";
      ctx.font="bold 44px sans-serif";ctx.fillText("SameMove.",64,96);
      ctx.font="bold 66px sans-serif";ctx.fillText("Great minds don't",64,230);ctx.fillText("always move alike.",64,312);
      metrics.forEach((m,i)=>{
        const x=64+(i%2)*484,y=380+Math.floor(i/2)*232;
        ctx.fillStyle=i===0?"#c8ff3d":i===1?"#e8ddff":"#fffdf7";ctx.fillRect(x,y,452,204);
        ctx.strokeStyle="#17130f";ctx.lineWidth=5;ctx.strokeRect(x,y,452,204);
        ctx.fillStyle="#17130f";ctx.font="bold 78px sans-serif";ctx.fillText(m.value.toLocaleString(),x+24,y+100);
        ctx.font="bold 27px sans-serif";ctx.fillText(m.label,x+24,y+158);
      });
      ctx.font="bold 36px sans-serif";ctx.fillText("Think you can find the move?",64,946);
      ctx.font="22px sans-serif";ctx.fillText("Share the challenge link alongside this card.",64,1000);
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
      if(!blob)throw Error();
      const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="samemove-results.png";a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
      setNotice("Image saved. Share it alongside the challenge link.");
    }catch{setNotice("Couldn’t create the image. Try sharing the text.");}
    finally{setBusy(false);}
  }
  return <details className="reveal-more outcome-share">
    <summary>Share the outcome</summary>
    <div className="reveal-more-body">
      {links.length>1&&<label><span className="eyebrow">Choose the audience</span><select className="field" aria-label="Outcome audience" value={d.id} onChange={e=>{setSelected(e.target.value);setNotice("");}}>{links.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
      <div className="card card-info space-y-3" aria-label="Spoiler-free outcome">
        <strong className="text-lg">Great minds don’t always move alike.</strong>
        <div className="outcome-metrics">{metrics.map(m=><div key={m.label}><strong>{m.value}</strong><small>{m.label}</small></div>)}</div>
        <p className="sub">No moves, names or private notes are included.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className="!w-auto" variant="secondary" onClick={()=>void share()}>Share results</Button>
        <a className="chip" href={"https://wa.me/?text="+encodeURIComponent(text+withSource(link,"wa"))} target="_blank" rel="noreferrer">WhatsApp</a>
        <button className="chip" disabled={busy} onClick={()=>void save()}>Save image</button>
      </div>
      {notice&&<p className="sub" role="status">{notice}</p>}
    </div>
  </details>;
}

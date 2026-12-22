"use client";
import {useState} from "react";
import {Button} from "./Button";
import {linkReplies,outcomeSummary,matchingReplies} from "@/lib/outcomes";
import type {ChallengeView} from "@/lib/social-types";
import {PositionThumbnail} from "./social/PositionThumbnail";
import {boardSvg} from "@/lib/board-svg";
import {withSource} from "@/lib/share-links";

export function OutcomeShare({challenge:c}:{challenge:ChallengeView}){
  const links=(c.tracking?.destinations||[]).filter(d=>d.kind==="link"&&d.open&&linkReplies(c,d).length>0);
  const [selected,setSelected]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [includePrompt,setIncludePrompt]=useState(true);
  const d=links.find(l=>l.id===selected)??links[0];
  if(!d)return null;
  const replies=linkReplies(c,d);
  const metrics=outcomeSummary(replies,c.challengeMode==="engine");
  const match=matchingReplies(replies,c.answerUci);
  const hook=`${match} of ${replies.length} matched the creator’s move.`;
  const question=includePrompt ? c.question : "What would you play?";
  const side=c.sideToMove==="w" ? "White to move" : "Black to move";
  const link=typeof window==="undefined"?"":location.origin+"/c/"+d.id;
  const text=hook+" "+metrics.map(m=>m.value+" "+m.label.toLowerCase()).join(" · ")+". "+question+" ";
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
      ctx.font="bold 26px sans-serif";ctx.textAlign="right";ctx.fillText(side,1016,96);ctx.textAlign="left";
      // The original board has no arrow, last-move marks, or answer overlays.
      const board=new Image();
      board.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(boardSvg(c.fen,c.sideToMove).replace("<svg ","<svg width='812' height='812' "));
      await board.decode();
      ctx.drawImage(board,64,142,440,440);
      ctx.fillStyle="#c8ff3d";ctx.fillRect(532,142,484,440);
      ctx.strokeStyle="#17130f";ctx.lineWidth=5;ctx.strokeRect(532,142,484,440);
      ctx.fillStyle="#17130f";ctx.font="bold 104px sans-serif";ctx.fillText(`${match}/${replies.length}`,558,266,430);
      ctx.font="bold 35px sans-serif";ctx.fillText("matched the creator",558,327,430);
      ctx.fillText("on the first move",558,371,430);
      const wrap=(value:string,x:number,y:number,max:number,lines:number)=>{
        let row="", count=0;
        for(const word of value.trim().split(/\s+/)){
          const next=row?row+" "+word:word;
          if(row&&ctx.measureText(next).width>max){
            if(count===lines-1){ctx.fillText(row+"…",x,y,max);return;}
            ctx.fillText(row,x,y,max);y+=53;count++;row=word;
          }else row=next;
        }
        if(row)ctx.fillText(row,x,y,max);
      };
      ctx.font="bold 46px sans-serif";wrap(question,558,458,430,2);
      metrics.forEach((m,i)=>{
        const x=64+(i%2)*484,y=610+Math.floor(i/2)*128;
        ctx.fillStyle=i===0?"#e8ddff":"#fffdf7";ctx.fillRect(x,y,452,108);
        ctx.strokeStyle="#17130f";ctx.lineWidth=3;ctx.strokeRect(x,y,452,108);
        ctx.fillStyle="#17130f";ctx.font="bold 44px sans-serif";ctx.fillText(m.value.toLocaleString(),x+20,y+49);
        ctx.font="bold 24px sans-serif";ctx.fillText(m.label,x+20,y+85,414);
      });
      ctx.font="bold 36px sans-serif";ctx.fillText("Think differently. Play the same position.",64,946);
      ctx.font="24px sans-serif";ctx.fillText("Share the challenge link alongside this card.",64,1000);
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
        <div className="outcome-preview"><PositionThumbnail fen={c.fen} orientation={c.sideToMove}/><div className="min-w-0"><p className="eyebrow">{side}</p><strong className="outcome-hook">{hook}</strong><p className="text-sm font-semibold break-words">{question}</p></div></div>
        <div className="outcome-metrics">{metrics.map(m=><div key={m.label}><strong>{m.value}</strong><small>{m.label}</small></div>)}</div>
        <p className="sub">No submitted moves, player names or private notes are added.</p>
      </div>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={includePrompt} onChange={e=>setIncludePrompt(e.target.checked)}/> Include my question in the card and share text</label>
      <div className="flex flex-wrap gap-2">
        <Button className="!w-auto" variant="secondary" onClick={()=>void share()}>Share results</Button>
        <a className="chip" href={"https://wa.me/?text="+encodeURIComponent(text+withSource(link,"wa"))} target="_blank" rel="noreferrer">WhatsApp</a>
        <button className="chip" disabled={busy} onClick={()=>void save()}>Save image</button>
      </div>
      {notice&&<p className="sub" role="status">{notice}</p>}
    </div>
  </details>;
}

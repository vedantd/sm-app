"use client";
import {useState,useRef} from "react";
import {useApp} from "@/lib/store";
import type {ThreadView} from "@/lib/social-types";
import {useSocialAction,Status} from "./social/Controls";
import {Button} from "./Button";
import {REACTIONS} from "./FriendMoment";

export function PositionDiscussion({thread}:{thread:ThreadView}){
  const {user,act}=useApp();
  const {run,busy,error}=useSocialAction();
  const [body,setBody]=useState("");
  const submitting=useRef(false);
  const comments=thread.messages.filter(m=>m.kind==="comment").sort((a,b)=>a.at-b.at);
  const reacted=(emoji:string)=>thread.messages.some(m=>m.kind==="reaction"&&m.author===user?.id&&m.text===emoji);
  return <details className="reveal-more text-left" aria-label="Position discussion" onToggle={e=>{if(e.currentTarget.open)void act("readActivity",{thread:thread.id}).catch(()=>{});}}>
    <summary>Discuss this position{comments.length?" · "+comments.length:""}</summary>
    <div className="reveal-more-body">
      <p className="sub">{thread.recipient?"Only you and the other player can see this discussion.":"Only group participants who have played and the sender can see this discussion."}</p>
      <div className="flex flex-wrap gap-1" aria-label="Reactions">
        {REACTIONS.map(emoji=><button key={emoji} className="chip !min-h-9 !px-2" aria-label={"React "+emoji} aria-pressed={reacted(emoji)} disabled={busy} onClick={()=>void run("reaction",{thread:thread.id,text:emoji})}>{emoji}</button>)}
      </div>
      {comments.map(m=><div key={m.id} className="card space-y-1"><strong className="text-xs">@{thread.members.find(p=>p.id===m.author)?.handle||"Player"}</strong><p className="text-sm whitespace-pre-wrap break-words">{m.text}</p></div>)}
      <form className="space-y-2" onSubmit={async e=>{
        e.preventDefault();
        if(submitting.current||!body.trim())return;
        submitting.current=true;
        try{if(await run("comment",{thread:thread.id,text:body.trim()})!==undefined)setBody("");}
        finally{submitting.current=false;}
      }}>
        <textarea aria-label="Comment on this position" placeholder="What was your idea?" className="field resize-none !text-sm" rows={2} maxLength={500} value={body} onChange={e=>setBody(e.target.value)}/>
        <Button disabled={busy||!body.trim()} type="submit">{busy?"Posting…":"Post comment"}</Button>
      </form>
      <Status error={error} notice=""/>
    </div>
  </details>;
}

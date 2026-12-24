"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { Button } from "./Button";
import { Feedback } from "./Flow";
import { applySession, v1Request, type Bootstrap } from "@/lib/api/compat";
import { errorMessage } from "@/lib/errors";
import { useApp } from "@/lib/store";

/** Establish a restricted, cookie-bound identity before the existing canonical
 * attempt endpoint runs. The caller keeps the exact selected move on failure. */
export function GuestPlay({share,puzzle,onReady,onBusyChange,label="Play as guest"}:{
  share?:string; puzzle?:string; onReady:()=>Promise<void>; onBusyChange?:(busy:boolean)=>void; label?:string;
}){
  const {refresh}=useApp();
  const [open,setOpen]=useState(false);
  const [nickname,setNickname]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const submitting=useRef(false);
  if(!open)return <Button onClick={()=>setOpen(true)}>{label}</Button>;
  return <form className="guest-play" onSubmit={async e=>{
    e.preventDefault();
    if(submitting.current)return;
    submitting.current=true;setBusy(true);onBusyChange?.(true);setError("");
    try{
      const session=await v1Request<Bootstrap>("/auth/guest","POST",{nickname,share,puzzle});
      applySession(session);
      await onReady();
      await refresh();
    }catch(e){setError(errorMessage(e));await refresh();}
    finally{submitting.current=false;setBusy(false);onBusyChange?.(false);}
  }}>
    <label className="block text-sm font-bold">Choose a nickname
      <input className="field mt-1" placeholder="e.g. knight42" value={nickname} onChange={e=>setNickname(e.target.value)} maxLength={12} minLength={2} required autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy}/>
    </label>
    <p className="sub">We add a short unique suffix. Creators and eligible players can see your play; no public profile is created.</p>
    <Feedback error={error}/>
    <Button type="submit" disabled={busy||!nickname.trim()}>{busy?"Locking in…":"Lock in as guest"}</Button>
    <button type="button" className="text-sm font-bold underline" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button>
  </form>;
}

export function GuestClaim({next="/home",highlight=false}:{next?:string;highlight?:boolean}){
  return <section className="guest-claim text-left" aria-label="Save your guest account">
    <div><strong className="text-lg">{highlight?"Send one back.":"Keep your moves."}</strong><p className="sub">{highlight?"Save your move and find highlights from your own chess games.":"Save this guest account with Google to keep your responses and send positions of your own."}</p></div>
    <Button href={"/sign-in?next="+encodeURIComponent(next)}>{highlight?"Find my highlights":"Save my account"}</Button>
    <p className="sub">Guest play stays in this browser until the session expires. <Link className="underline" href="/profile/delete">Delete guest data</Link>.</p>
  </section>;
}

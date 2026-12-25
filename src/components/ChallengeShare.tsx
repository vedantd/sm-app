"use client";
import { discoverEnabled } from "@/lib/launch-features";
import {useCallback,useEffect,useRef,useState} from "react";
import {consumeIntent} from "@/lib/share-intent";
import {useApp} from "@/lib/store";
import {v1Request} from "@/lib/api/compat";
import {errorMessage} from "@/lib/errors";
import {unavailable} from "@/lib/challenges";
import {PhoneShell,TopBar,IconButton} from "./PhoneShell";
import {Logo} from "./Logo";
import {Button} from "./Button";
import {Notice,Feedback} from "./Flow";
import {PositionThumbnail} from "./social/PositionThumbnail";
import {PublicLinkShare} from "./PublicLinkShare";
import {ListingControl} from "./public-social/ListingControl";
import {PushPrompt} from "./PushPrompt";

export function ChallengeShare({token,reshare}:{token?:string;reshare:boolean}){
  const {sent,user,refresh}=useApp();
  const c=token?sent.find(s=>s.token===token):sent[0];
  const [selected,setSelected]=useState("");
  const [label,setLabel]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const inFlight=useRef(false);
  useEffect(()=>{if(user?.id)consumeIntent(user.id);},[user?.id]);

  const links=(c?.tracking?.destinations??[]).filter(d=>d.kind==="link"&&d.open&&d.linkScope!=="public");
  const defaultId=c?.linkId??"";
  const active=links.find(d=>d.id===selected)?.id||defaultId||links[0]?.id||"";
  const canTrack=!!(links.length||c?.publicListed||c?.tracking?.everShared||c?.replies.length);
  const url=active&&typeof window!=="undefined"?location.origin+"/c/"+active:"";
  const challengeId=c?.token;
  const create=useCallback(async(name?:string)=>{
    if(inFlight.current||!challengeId)return;
    inFlight.current=true;setBusy(true);setError("");
    try{
      const r=await v1Request<{shareId:string}>(`/challenges/${challengeId}/shares/link`,"POST",name?{label:name}:{});
      await refresh();setSelected(r.shareId);setLabel("");
    }catch(e){setError(errorMessage(e));}
    finally{setBusy(false);inFlight.current=false;}
  },[challengeId,refresh]);
  const autoStarted=useRef<string | undefined>(undefined);
  // Generate only the first unlisted link. Never silently replace a link the
  // creator previously revoked or change an existing public/named audience.
  const auto=!!(c && user && !unavailable(c) && !defaultId && !c.tracking?.everShared);
  useEffect(()=>{
    if(auto&&challengeId&&autoStarted.current!==challengeId){
      autoStarted.current=challengeId;
      void create();
    }
  },[auto,challengeId,create]);
  if(!user||!c||unavailable(c))return <Notice title={c?"This position is closed":"Position unavailable"} href="/responses" action="Go to Results"/>;
  return <PhoneShell className="wide">
    <TopBar center={<Logo/>} right={<IconButton label="Close" href="/responses">✕</IconButton>}/>
    <main className="flow challenge-share-main">
      <header className="space-y-3">
        <h1 className="title">{reshare?"Share again.":"Share your position."}</h1>
        <div className="challenge-share-question card card-info">
          <PositionThumbnail fen={c.fen} orientation={c.sideToMove}/>
          <div className="min-w-0"><p className="eyebrow">Move {c.moveNumber} · {c.sideToMove==="w"?"White":"Black"} to move</p><strong className="text-xl break-words">{c.question}</strong></div>
        </div>
      </header>
      <section className="share-option" aria-label="External sharing">
        <h2 className="section-title">Send to anyone</h2>
        <p className="sub">Anyone with the link can play. Compare their moves in Responses. Your position stays off {discoverEnabled?"Discover and your profile":"your public profile"} unless you publish it.</p>
        {!defaultId&&(auto&&!error ? <p role="status" className="sub">Preparing your unlisted link…</p> : <Button disabled={busy} onClick={()=>void create()}>{busy?"Creating…":"Create unlisted link"}</Button>)}
        {links.length>1&&<label className="block"><span className="eyebrow">Sharing link</span><select className="field" value={active} onChange={e=>setSelected(e.target.value)}>{!defaultId&&<option value="">Choose a link</option>}{links.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
        {active&&url&&<PublicLinkShare key={active} linkId={active} link={url} creator={user.handle} question={c.question}/>}
        <Feedback error={error}/>
      </section>
      {canTrack&&<><Button variant="secondary" href={"/responses/"+c.token}>Track results <span aria-hidden>→</span></Button><PushPrompt context="sent"/></>}
      <details className="reveal-more">
        <summary>Advanced options{c.publicListed?" · Published publicly":""}</summary>
        <div className="reveal-more-body space-y-5">
          <section className="space-y-2" aria-label="Separate links for different circles">
            <h2 className="font-bold">Separate links for different circles</h2>
            <p className="sub">Name a link to track a WhatsApp or Discord group on its own. Only you see the label.</p>
            <form className="space-y-2" onSubmit={e=>{e.preventDefault();if(label.trim())void create(label.trim());}}>
              <input className="field" maxLength={40} placeholder="e.g. College chess friends" aria-label="Link label" value={label} onChange={e=>setLabel(e.target.value)}/>
              <Button type="submit" variant="secondary" disabled={busy||!label.trim()}>Create named link</Button>
            </form>
          </section>
          <ListingControl key={c.token} challenge={c}/>
        </div>
      </details>
    </main>
  </PhoneShell>;
}

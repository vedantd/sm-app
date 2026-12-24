"use client";

import { ProviderIcon } from "@/components/ProviderIcon";
import Link from "next/link";
import {useRef,useState} from "react";
import {useApp} from "@/lib/store";
import {normalizeName,providerNameError} from "@/lib/challenges";
import {errorMessage} from "@/lib/errors";
import {Button} from "./Button";
import {Feedback} from "./Flow";

export function ConnectChess() {
  const {editProfile}=useApp();
  const [provider,setProvider]=useState<"chesscom"|"lichess">("chesscom");
  const [name,setName]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const working=useRef(false);
  const clean=normalizeName(name);
  const invalid=providerNameError(clean);
  return <section className="home-section connect-highlights" aria-label="Find your highlights">
    <h2>Find your highlights</h2>
    <p>We find the moves worth sharing in your completed games.</p>
    <form className="space-y-3" onSubmit={async e=>{
      e.preventDefault();
      if(working.current||invalid||!clean)return;
      working.current=true;setBusy(true);setError("");
      try {await editProfile({[provider]:clean});}
      catch(e){setError(errorMessage(e));}
      finally{working.current=false;setBusy(false);}
    }}>
      <div className="question-format" aria-label="Chess provider">
        <button type="button" className="provider-icon-only" aria-label="Chess.com" title="Chess.com" aria-pressed={provider==="chesscom"} disabled={busy} onClick={()=>setProvider("chesscom")}><ProviderIcon provider="chesscom"/></button>
        <button type="button" className="provider-icon-only" aria-label="Lichess" title="Lichess" aria-pressed={provider==="lichess"} disabled={busy} onClick={()=>setProvider("lichess")}><ProviderIcon provider="lichess"/></button>
      </div>
      <label className="block"><span className="eyebrow">{provider==="chesscom"?"Chess.com":"Lichess"} username</span>
        <input className="field" value={name} onChange={e=>{setName(e.target.value);setError("");}} placeholder="Your chess username" maxLength={31} autoCapitalize="none" spellCheck={false} disabled={busy}/>
      </label>
      <Feedback error={error||(name&&invalid)}/>
      <Button type="submit" disabled={busy||!clean||!!invalid}>{busy?"Connecting…":"Find my highlights"}</Button>
    </form>
    <p className="sub">Public games only. No chess account password needed.</p>
    <Link className="text-sm font-bold underline" href="/games">Import a game instead</Link>
  </section>;
}

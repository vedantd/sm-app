"use client";

import { ProviderIcon } from "@/components/ProviderIcon";
import Link from "next/link";
import {useRef,useState} from "react";
import {useApp} from "@/lib/store";
import {normalizeName,providerNameError} from "@/lib/challenges";
import {errorMessage} from "@/lib/errors";
import {connectChessV1,v1Mode} from "@/lib/api/compat";
import {momentRecommendationCache} from "@/lib/moment-recommendation-cache";
import {Button} from "./Button";
import {Feedback} from "./Flow";
import {DiscoveryLoader} from "./DiscoveryLoader";
import {TacticMark} from "./TacticMark";
import {UiIcon} from "./UiIcon";

export function ConnectChess({firstUse=false}:{firstUse?:boolean}={}) {
  const {refresh,editProfile,user}=useApp();
  const [provider,setProvider]=useState<"chesscom"|"lichess">("chesscom");
  const [name,setName]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const working=useRef(false);
  const [imported,setImported]=useState<number>();
  const clean=normalizeName(name);
  const invalid=providerNameError(clean);
  return <section className={"home-section connect-highlights"+(firstUse?" first-use-connect":"")} aria-label="Find your highlights">
    {firstUse ? <header className="first-use-highlight-hero">
      <h1 className="title">Find your <span>highlights</span></h1>
      <p>We scan your games to uncover the standout moves you actually played.</p>
      <ul className="first-use-tactics" aria-label="Highlights we look for">
        <li><TacticMark motif="exchangeSacrifice"/><strong>Sacrifices</strong></li>
        <li><TacticMark motif="knightFork"/><strong>Forks</strong></li>
        <li><TacticMark motif="matingCombination"/><strong>Mating moves</strong></li>
      </ul>
    </header> : <>
      <h2>Find your highlights</h2>
      <p>We find the moves worth sharing in your completed games.</p>
    </>}
    <div className={firstUse?"first-use-connect-panel":"connect-form-panel"}>
      {firstUse&&<h2>Connect your chess account</h2>}
      <form className="space-y-3" onSubmit={async e=>{
        e.preventDefault();
        if(working.current||invalid||!clean)return;
        working.current=true;setBusy(true);setError("");
        try {
          if(!v1Mode){await editProfile({[provider]:clean});return;}
          if(imported===undefined){
            const result=await connectChessV1(provider,clean);
            // Older API deployments only save the shortcut when games exist.
            if(!result.games.length&&!result.linked)await editProfile({[provider]:clean});
            setImported(result.games.length);
            if(user)momentRecommendationCache.refreshOwner(user.id);
          }
          await refresh();
        }
        catch(e){setError(errorMessage(e));}
        finally{working.current=false;setBusy(false);}
      }}>
        <div className="question-format" aria-label="Chess provider">
          <button type="button" className={firstUse?"first-use-provider":"provider-icon-only"} aria-label="Chess.com" title="Chess.com" aria-pressed={provider==="chesscom"} disabled={busy||imported!==undefined} onClick={()=>setProvider("chesscom")}><ProviderIcon provider="chesscom"/>{firstUse&&<span>Chess.com</span>}</button>
          <button type="button" className={firstUse?"first-use-provider":"provider-icon-only"} aria-label="Lichess" title="Lichess" aria-pressed={provider==="lichess"} disabled={busy||imported!==undefined} onClick={()=>setProvider("lichess")}><ProviderIcon provider="lichess"/>{firstUse&&<span>Lichess</span>}</button>
        </div>
        <label className="block"><span className="eyebrow">{provider==="chesscom"?"Chess.com":"Lichess"} username</span>
          <input className="field" value={name} onChange={e=>{setName(e.target.value);setError("");}} placeholder="Your chess username" maxLength={31} autoCapitalize="none" spellCheck={false} autoComplete="off" disabled={busy||imported!==undefined}/>
        </label>
        <Feedback error={error||(name&&invalid)}/>
        <Button type="submit" disabled={busy||!clean||!!invalid}>{busy?(imported===undefined?"Importing games…":"Getting highlights ready…"):imported!==undefined?"Continue":"Find my highlights"}{firstUse&&!busy&&<UiIcon name="arrow" width="20" height="20"/>}</Button>
        {busy&&<DiscoveryLoader compact title={imported===undefined?"Getting your games":"Account connected"}>
          <div className="moment-scan-status" role="status">
            <span>{imported===undefined?"Fetching your recent completed games.":"Getting your highlights ready."}</span>
            <progress aria-label="Connecting chess account"/>
          </div>
        </DiscoveryLoader>}
        {!busy&&imported!==undefined&&<p className="sub" role="status">Account connected. Continue to your highlights.</p>}
      </form>
      <p className="sub">Public games only. No chess account password needed.</p>
      <Link className="text-sm font-bold underline" href="/games">Import a game instead</Link>
    </div>
  </section>;
}

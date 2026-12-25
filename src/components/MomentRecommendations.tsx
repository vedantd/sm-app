"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/lib/store";
import { useRecommendedMoments } from "@/lib/use-recommended-moments";
import { discoveryStatus } from "@/lib/moment-presentation";
import { MomentScanStatus } from "./MomentScanStatus";
import { HighlightCard } from "./HighlightCard";
import { DiscoveryLoader } from "./DiscoveryLoader";
import { errorMessage } from "@/lib/errors";

export function MomentRecommendations({firstShare=false}:{firstShare?:boolean}={}) {
  const { user, games } = useApp();
  const { result, dismiss, loading, unavailable, retry } = useRecommendedMoments(user?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const moments = result?.moments ?? [];
  const featured = moments[0];
  if (!featured && !user?.chesscom && !user?.lichess) return null;
  const status = discoveryStatus(result?.scanProgress, loading, unavailable);
  const count = result?.discovery?.qualified ?? moments.length;
  const imported=result?.discovery?.imported ?? result?.scanProgress?.total ?? games.length;
  const phase=result?.discovery?.phase;
  const complete=phase?["complete","paused"].includes(phase):status==="complete";
  const active=!unavailable&&!complete;
  const noGames=complete&&imported===0;
  const looking=!featured&&active&&phase!=="retrying";
  const scanStatus=<MomentScanStatus progress={result?.scanProgress} discovery={result?.discovery} loading={loading} unavailable={unavailable}/>;
  return (
    <section className="moment-discovery home-section" aria-label="Your highlights">
      <div className="home-section-heading">
        <h2>Your highlights</h2>
        {featured ? <Link href="/games?filter=highlights" aria-label="See all highlights">{count > 1 ? "See more" : "See all"}</Link> : <Link href="/games">Your games</Link>}
      </div>
      {featured && firstShare && <div className="first-highlight-reward"><strong>We found a gem in your games.</strong><p>Send it to friends and compare their moves with yours.</p></div>}
      {featured && <HighlightCard firstShare={firstShare} key={featured.gameId + ":" + featured.index} moment={featured} busy={busy} onDismiss={async () => {
        setBusy(true); setError("");
        try { await dismiss(featured); } catch(e) { setError(errorMessage(e)); } finally { setBusy(false); }
      }}/>}
      {looking ? <DiscoveryLoader title={imported>0?"Looking for your standout moves":"Getting your recent games"}>{scanStatus}</DiscoveryLoader> : scanStatus}
      {!featured&&unavailable&&<div className="moment-discovery-empty space-y-2"><button type="button" onClick={retry} className="font-bold underline">Try again</button><Link href="/games" className="block font-bold underline">Choose a move from your games →</Link></div>}
      {!featured&&active&&<div className="moment-discovery-empty space-y-2">
        <p>{phase==="retrying"?"We’ll try again automatically.": "Your highlights will appear here as we find them. You can leave this screen."}</p>
        {imported>0&&<Link href="/games" className="font-bold underline">Choose a move from your games →</Link>}
        {phase==="retrying"&&<Link href="/profile/edit" className="block font-bold underline">Check your username</Link>}
      </div>}
      {!featured&&!loading&&!unavailable&&complete&&<div className="moment-discovery-empty space-y-2">
        <p>{noGames?"No completed standard games found yet. Play a game or check your username.":phase==="paused"?"Your games are ready. Automatic highlight discovery is paused, but you can pick a position.":"No highlights waiting right now. You can still pick any position from your games."}</p>
        <Link className="font-bold underline" href={noGames?"/profile/edit":"/games"}>{noGames?"Check username":"Choose a move"} →</Link>
      </div>}
      {error && <p className="sub" role="alert">{error}</p>}
    </section>
  );
}

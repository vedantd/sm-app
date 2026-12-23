"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/lib/store";
import { useRecommendedMoments } from "@/lib/use-recommended-moments";
import { discoveryStatus } from "@/lib/moment-presentation";
import { MomentScanStatus } from "./MomentScanStatus";
import { HighlightCard } from "./HighlightCard";
import { errorMessage } from "@/lib/errors";

export function MomentRecommendations() {
  const { user } = useApp();
  const { result, dismiss, loading, unavailable } = useRecommendedMoments(user?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const moments = result?.moments ?? [];
  const featured = moments[0];
  if (!featured && !user?.chesscom && !user?.lichess) return null;
  const status = discoveryStatus(result?.scanProgress, loading, unavailable);
  const count = result?.discovery?.qualified ?? moments.length;
  return (
    <section className="moment-discovery home-section" aria-label="Your highlights">
      <div className="home-section-heading">
        <h2>Your highlights</h2>
        {featured ? <Link href="/games?filter=highlights" aria-label="See all highlights">{count > 1 ? "See more" : "See all"}</Link> : <Link href="/games">Your games</Link>}
      </div>
      {featured && <HighlightCard key={featured.gameId + ":" + featured.index} moment={featured} busy={busy} onDismiss={async () => {
        setBusy(true); setError("");
        try { await dismiss(featured); } catch(e) { setError(errorMessage(e)); } finally { setBusy(false); }
      }}/>}
      <MomentScanStatus progress={result?.scanProgress} discovery={result?.discovery} loading={loading} unavailable={unavailable}/>
      {(result?.discovery ? ["complete","paused"].includes(result.discovery.phase) : status === "complete") && !loading && !unavailable && !featured && <p className="moment-discovery-empty">No highlights waiting right now. You can still pick any position from your games.</p>}
      {error && <p className="sub" role="alert">{error}</p>}
    </section>
  );
}

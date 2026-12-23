"use client";

import Link from "next/link";
import { useState } from "react";
import Image from "next/image";
import { boardSvg } from "@/lib/board-svg";
import { useApp } from "@/lib/store";
import { useRecommendedMoments, type RecommendedMoment } from "@/lib/use-recommended-moments";
import { discoveryStatus, momentPresentation } from "@/lib/moment-presentation";
import { UiIcon } from "./UiIcon";
import { MomentScanStatus } from "./MomentScanStatus";
import { formatWhen } from "@/lib/when";
import { errorMessage } from "@/lib/errors";

const href = (m: RecommendedMoment) => "/create/moment/" + m.gameId + "?ply=" + m.index;

export function MomentRecommendations({ limit = 5 }: { limit?: number }) {
  const { user } = useApp();
  const { result, dismiss, loading, unavailable } = useRecommendedMoments(user?.id);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const moments = result?.moments ?? [];
  if (!moments.length && !user?.chesscom && !user?.lichess) return null;
  const status=discoveryStatus(result?.scanProgress,loading,unavailable);
  return (
    <section className="moment-discovery home-section" aria-label="Your highlights">
      <div className="home-section-heading">
        <h2>Your highlights</h2>
        {moments.length ? <Link href="/games?filter=highlights" aria-label="See all highlights">See all</Link> : <Link href="/games">Your games</Link>}
      </div>
      <MomentScanStatus progress={result?.scanProgress} discovery={result?.discovery} loading={loading} unavailable={unavailable}/>
      {moments.slice(0,limit).map(m => {
        const key = m.gameId + ":" + m.index;
        const presentation=momentPresentation(m);
        return (
          <div className="moment-discovery-card" key={key}>
            <Link href={href(m)} className="moment-discovery-link"
              aria-label={"Review and share: " + presentation.label + " vs " + m.opponent + ", move " + m.moveNumber}>
              <div className="moment-discovery-board" aria-hidden>
                <Image src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(boardSvg(m.fen, m.side))} width={92} height={92} unoptimized alt="" />
              </div>
              <span className="min-w-0 flex-1">
                <strong className="block">{presentation.label}</strong>
                <span className="moment-discovery-meta">vs {m.opponent} · Move {m.moveNumber}{m.historical && <> · Earlier game{m.finishedAt ? " · " + formatWhen(m.finishedAt) : ""}</>}</span>
              </span>
              <span className="moment-discovery-share" title="Review and share"><UiIcon name="share" width="20" height="20"/></span>
            </Link>
            <button className="moment-discovery-dismiss" type="button" aria-label={"Dismiss suggestion vs " + m.opponent} disabled={!!busy} onClick={async () => {
              setBusy(key); setError("");
              try { await dismiss(m); } catch(e) { setError(errorMessage(e)); } finally {setBusy("");}
            }}>×</button>
          </div>
        );
      })}
      {(result?.discovery ? ["complete","paused"].includes(result.discovery.phase) : status==="complete") && !loading && !unavailable && !moments.length && <p className="moment-discovery-empty">No highlights waiting right now. You can still pick any position from your games.</p>}
      {error && <p className="sub" role="alert">{error}</p>}
    </section>
  );
}

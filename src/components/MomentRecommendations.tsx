"use client";

import Link from "next/link";
import { useState } from "react";
import Image from "next/image";
import { boardSvg } from "@/lib/board-svg";
import { useApp } from "@/lib/store";
import { useRecommendedMoments, type RecommendedMoment } from "@/lib/use-recommended-moments";
import { tagStyle } from "@/lib/moments";
import { errorMessage } from "@/lib/errors";

const href = (m: RecommendedMoment) => "/create/moment/" + m.gameId + "?ply=" + m.index;

export function MomentRecommendations({ compact = false, limit = 3 }: { compact?: boolean; limit?: number }) {
  const { user } = useApp();
  const { result, dismiss } = useRecommendedMoments(user?.id);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const moments = result?.moments ?? [];
  if (!moments.length) return null;
  const displayed = moments.slice(0, compact ? 1 : limit);
  return (
    <section className={compact ? "moment-discovery compact" : "moment-discovery"} aria-label="Worth sharing">
      {!compact && <h2 className="font-extrabold text-lg">Worth sharing</h2>}
      {displayed.map(m => {
        const key = m.gameId + ":" + m.index;
        return (
          <div className="moment-discovery-card" key={key}>
            <Link href={href(m)} className="moment-discovery-link">
              <div className="moment-discovery-board" aria-hidden>
                <Image src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(boardSvg(m.fen, m.side))} width={92} height={92} unoptimized alt="" />
              </div>
              <span className="min-w-0 flex-1">
                <span className="moment-discovery-kicker">{compact ? "Worth sharing" : tagStyle[m.tag].label}</span>
                <strong className="block">{compact ? tagStyle[m.tag].label : m.question}</strong>
                <span className="moment-discovery-meta">vs {m.opponent} · Move {m.moveNumber}</span>
                {!compact && <span className="moment-discovery-reason">{m.reason}</span>}
                <span className="moment-discovery-action">{compact ? "Review position →" : "Review & send →"}</span>
              </span>
            </Link>
            <button className="moment-discovery-dismiss" type="button" aria-label={"Dismiss suggestion vs " + m.opponent} disabled={!!busy} onClick={async () => {
              setBusy(key); setError("");
              try { await dismiss(m); } catch(e) { setError(errorMessage(e)); } finally {setBusy("");}
            }}>×</button>
          </div>
        );
      })}
      {error && <p className="sub" role="alert">{error}</p>}
    </section>
  );
}

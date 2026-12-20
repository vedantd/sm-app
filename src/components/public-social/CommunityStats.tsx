"use client";
import { useEffect, useState } from "react";
import { communityStats, type CommunityStats } from "@/lib/community-puzzles";

export function CommunityMoveStats({ stats, mine }: { stats: CommunityStats; mine: string }) {
  const top = stats.moves.slice(0, 5);
  const shown = top.some(m => m.uci === mine) ? top : [...top, ...stats.moves.filter(m => m.uci === mine)];
  const remaining = stats.total - shown.reduce((sum, m) => sum + m.count, 0);
  return <section className="panel space-y-3 text-left" aria-label="Community moves">
    <div className="flex items-center justify-between gap-2">
      <h2 className="section-title">Community moves</h2>
      <span className="sub">{stats.total} {stats.total === 1 ? "player" : "players"}</span>
    </div>
    {stats.total <= 1 && <p className="sub">{stats.total ? "Only one public move so far. Check back as more players respond." : "No public moves yet."}</p>}
    {shown.map(m => {
      const pct = Math.round(100 * m.count / stats.total);
      return <div key={m.uci} className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-sm font-bold">
          <span className="font-mono">{m.san}{m.uci === mine && <span className="ml-2 font-sans text-xs">(your move)</span>}</span>
          <span>{pct}% · {m.count}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-violet-soft" aria-hidden><div className={"h-full rounded-full " + (m.uci === mine ? "bg-lime" : "bg-ink")} style={{width: pct+"%"}} /></div>
      </div>;
    })}
    {remaining > 0 && <p className="sub">Other moves · {remaining}</p>}
    <p className="sub">Based on public moves locked in on SameMove.</p>
  </section>;
}

export function PublicCommunityStats({ token, mine }: { token: string; mine: string }) {
  const [stats, setStats] = useState<CommunityStats>();
  useEffect(() => {
    const controller = new AbortController();
    communityStats(token, controller.signal).then(s => { if (!controller.signal.aborted) setStats(s); }).catch(() => {});
    return () => controller.abort();
  }, [token]);
  return stats ? <CommunityMoveStats stats={stats} mine={mine}/> : null;
}

"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/Button";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { TabHeader } from "@/components/TabHeader";
import { useApp } from "@/lib/store";
import { Feedback } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { v1Mode,v1Request } from "@/lib/api/compat";
import type { ChallengeView } from "@/lib/social-types";
import { positionResults, resultStatus, responseComparison } from "@/lib/position-results";
import { resultDate } from "@/lib/when";
import { ResultStatusPill } from "@/components/ResultStatus";
import { PositionThumbnail } from "@/components/social/PositionThumbnail";

type Filter = "all" | "new" | "waiting" | "unshared" | "closed";
export default function Responses() {
  const { sent,user } = useApp();
  const [history,setHistory]=useState<{owner?:string;positions:ChallengeView[];cursor:string|null}|null>(null);
  const [historyBusy,setHistoryBusy]=useState(false);
  const [historyError,setHistoryError]=useState("");
  const older=history?.owner===user?.id?history:null;
  const cursor=older?older.cursor:sent.length===100?sent.at(-1)?.token:null;
  async function loadOlder(){
    if(!cursor||historyBusy)return;
    setHistoryBusy(true);setHistoryError("");
    try{
      const page=await v1Request<{positions:ChallengeView[];nextCursor:string|null}>("/history/responses?before="+encodeURIComponent(cursor));
      setHistory({owner:user?.id,positions:[...(older?.positions||[]),...page.positions],cursor:page.nextCursor});
    }catch(e){setHistoryError(errorMessage(e));}finally{setHistoryBusy(false);}
  }
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const positions = useMemo(
    () => {
      const seen = new Set(sent.map(c => c.token));
      const additional = (older?.positions || []).filter(c => {
        if (seen.has(c.token)) return false;
        seen.add(c.token);
        return true;
      });
      return [...sent, ...additional]
        .map((c, i) => ({ c, results: positionResults(c), i }))
        .sort((a, b) => b.results.latest - a.results.latest || a.i - b.i);
    },
    [sent,older],
  );
  const unreadMoves = positions.reduce((n, { results: r }) => n + r.unread, 0);
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "new", label: unreadMoves ? "Unread · " + unreadMoves : "Unread" },
    { id: "waiting", label: "Waiting" },
    { id: "unshared", label: "Not shared" },
    { id: "closed", label: "Closed" },
  ];
  const search = query.trim().toLowerCase();
  const visible = positions.filter(
    ({ c, results: r }) =>
      (filter === "all" ||
        (filter === "new" && r.unread > 0) ||
        (filter === "waiting" && !r.closed && r.awaiting) ||
        (filter === "unshared" && !r.closed && r.notShared) ||
        (filter === "closed" && r.closed)) &&
      (!search ||
        [
          c.question,
          ...r.players.map((p) => p.person.handle),
          ...r.destinations.map((d) => d.name),
        ].some((s) => s.toLowerCase().includes(search.replace(/^@/, "")))),
  );
  const sections=filter==="all"&&!search?[
    {label:"Unread responses",items:visible.filter(({results:r})=>r.unread>0)},
    {label:"Waiting for responses",items:visible.filter(({results:r})=>!r.unread&&!r.closed&&!r.notShared&&!r.responses.length)},
    {label:"Ready to share",items:visible.filter(({results:r})=>!r.unread&&!r.closed&&r.notShared)},
    {label:"Past challenges",items:visible.filter(({results:r})=>!r.unread&&(r.closed||(!r.notShared&&r.responses.length>0)))},
  ].filter(s=>s.items.length):[{label:"",items:visible}];
  return (
    <PhoneShell className="wide">
      <main className="results-dashboard">
        <TabHeader />
        <header className="results-heading">
          <h1 className="title">
            Responses<em>.</em>
          </h1>
          <p className="sub">See what people played on your positions.</p>
        </header>
        <div className="results-toolbar">
          <div className="chat-filters !p-0" aria-label="Filter positions">
            {filters.map((f) => (
              <button
                aria-pressed={filter === f.id}
                key={f.id}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <label className="chat-search results-search">
            <span aria-hidden>⌕</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search positions or friends"
              aria-label="Search sent positions"
            />
            {query && (
              <button aria-label="Clear search" onClick={() => setQuery("")}>
                ×
              </button>
            )}
          </label>
        </div>
        {visible.length > 0 ? (
          <div className="response-inbox-sections">
          {sections.map(section=><section key={section.label} aria-label={section.label||"Positions"} className="response-inbox-section">
            {section.label && <h2 className="response-inbox-heading">{section.label} <span>{section.items.length}</span></h2>}
            <div className="results-grid">
            {section.items.map(({ c, results: r }) => {
              const destinationNames = r.destinations
                .filter((d) => d.open && (d.kind !== "link" || d.linkScope === "named"))
                .map((d) => d.name);
              const status = resultStatus(r);
              const latestUnreadAt = r.responses.find(p=>!p.reply.read)?.reply.at;
              const date = latestUnreadAt || r.lastShared || c.createdAt || 0;
              return (
                <article className="position-card" key={c.token}>
                  <Link className="position-card-details" href={"/responses/" + c.token}>
                    <div className="position-card-top">
                      <ResultStatusPill status={status} label={status === "new" ? r.unread + " unread" : status === "waiting" ? r.waiting.length + " waiting" : undefined} />
                      <time title={latestUnreadAt ? "Latest unread response" : "Shared"}>{resultDate(date)}</time>
                    </div>
                    <div className="position-card-main">
                      <PositionThumbnail fen={c.fen} orientation={c.sideToMove} />
                      <div className="min-w-0 flex-1">
                        <p className="position-meta">Move {c.moveNumber} · {c.sideToMove === "w" ? "White" : "Black"}{c.challengeMode === "engine" ? " · Line challenge" : ""}</p>
                        <h2 className="break-words">{c.question}</h2>
                        {(destinationNames.length > 0 || c.publicListed || r.openLink) && (
                          <p className="position-meta truncate">
                            {[...destinationNames, ...(c.publicListed ? ["Public profile"] : []), ...(c.linkId ? ["Unlisted link"] : !c.publicListed&&r.openLink&&!destinationNames.length?["Link"]:[])].join(" · ")}
                          </p>
                        )}
                        <p className="position-card-count">
                          <strong>{r.responses.length}</strong> {r.responses.length === 1 ? "response" : "responses"}
                          {status !== "waiting" && !r.closed && r.waiting.length > 0 && <span className="result-waiting-text"> · {r.waiting.length} waiting</span>}
                          {r.closed && r.unread > 0 && <span> · {r.unread} unread</span>}
                        </p>
                        {r.responses.length>0&&<p className="response-card-payoff">{responseComparison(c).headline}</p>}
                      </div>
                    </div>
                  </Link>
                  {!r.closed && <div className="position-card-actions">
                    <Link className="position-card-share h-10 w-10 justify-center !p-0" href={"/responses/" + c.token + "/share"} title={r.notShared ? "Share" : "Share again"} aria-label={(r.notShared ? "Share" : "Share again") + ": " + c.question}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7"/></svg>
                    </Link>
                  </div>}
                </article>
              );
            })}
            </div>
          </section>)}
          </div>
        ) : (
          <div className="results-empty">
            <h2>
              {!positions.length
                ? "No positions yet"
                : query
                  ? "No matching positions"
                  : "Nothing here yet"}
            </h2>
            <p className="sub">
              {!positions.length
                ? "Share one of your highlights. See what people play right here."
                : "Try another filter or search."}
            </p>
            {!positions.length ? (
              <Button href="/home" className="!w-auto">
                Send a position
              </Button>
            ) : (
              <button
                className="chip"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                Show all positions
              </button>
            )}
          </div>
        )}
        <Feedback error={historyError} />
        {v1Mode && cursor && <Button variant="secondary" disabled={historyBusy} onClick={()=>void loadOlder()}>{historyBusy?"Loading…":"Load older positions"}</Button>}
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

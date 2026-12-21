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
import { groupResponses } from "@/lib/line-results";
import { positionResults, resultStatus } from "@/lib/position-results";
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
    () =>
      [...sent,...(older?.positions||[]).filter(c=>!sent.some(x=>x.token===c.token))]
        .map((c, i) => ({ c, results: positionResults(c), i }))
        .sort((a, b) => b.results.latest - a.results.latest || a.i - b.i),
    [sent,older],
  );
  const newMoves = positions.reduce((n, { results: r }) => n + r.unread, 0);
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "new", label: newMoves ? "New moves · " + newMoves : "New moves" },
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
  return (
    <PhoneShell className="wide">
      <main className="results-dashboard">
        <TabHeader />
        <header className="results-heading">
          <h1 className="title">
            Results<em>.</em>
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
          <div className="results-grid">
            {visible.map(({ c, results: r }) => {
              const known = r.responses.length + r.waiting.length;
              const destinationNames = r.destinations
                .filter((d) => d.kind !== "link")
                .map((d) => d.name);
              const status = resultStatus(r);
              return (
                <article className="position-card" key={c.token}>
                  <Link className="position-card-details" href={"/responses/" + c.token}>
                  <div className="position-card-top">
                    <div className="flex flex-wrap gap-1">
                      <ResultStatusPill status={status} label={status === "new" ? r.unread + " new" : status === "waiting" ? "Waiting" : undefined} />
                      {status === "closed" && r.unread > 0 && <ResultStatusPill status="new" label={r.unread + " new"} />}
                    </div>
                    <time>{resultDate(r.lastShared || c.createdAt || 0)}</time>
                  </div>
                  <div className="position-card-main">
                    <PositionThumbnail fen={c.fen} orientation={c.sideToMove} />
                    <div className="min-w-0">
                      <p className="position-meta">
                        Move {c.moveNumber} ·{" "}
                        {c.sideToMove === "w" ? "White" : "Black"}
                      </p>
                      <h2>{c.question}</h2>
                      {c.challengeMode === "engine" && <p className="position-meta">Prove your idea · {groupResponses(c.replies,"moves").length} first moves</p>}
                      <p className="position-meta">
                        {r.closed
                          ? "Closed"
                          : destinationNames.join(", ") ||
                            (r.openLink
                              ? "Share link"
                              : r.notShared
                                ? "Ready to share"
                                : "Sent")}
                        {r.openLink && destinationNames.length ? " · Link" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="position-card-progress">
                    <div>
                      <strong>{r.responses.length}</strong>{" "}
                      {c.challengeMode === "engine" ? (r.responses.length === 1 ? "response" : "responses") : (r.responses.length === 1 ? "move" : "moves")} received{" "}
                      {r.waiting.length > 0 && (
                        <span className="result-waiting-text">· {r.waiting.length} waiting</span>
                      )}
                    </div>
                    {known > 0 && (
                      <div
                        className={"position-progress-track " + (r.closed ? "is-closed" : r.waiting.length ? "is-waiting" : "")}
                        aria-label={
                          r.responses.length +
                          " of " +
                          known +
                          " friends played"
                        }
                      >
                        <div
                          style={{
                            width: (100 * r.responses.length) / known + "%",
                          }}
                        />
                      </div>
                    )}
                    <div className="position-card-footer">
                      <span>
                        {r.responses.length
                          ? r.matched +
                            " same move · " +
                            (r.responses.length - r.matched) +
                            " different"
                          : r.notShared
                            ? "Not sent yet"
                            : r.openLink && !known
                              ? "Waiting for someone to open the link"
                              : "No moves yet"}
                      </span>
                      <strong>
                        {r.notShared ? "View position" : "See results"}
                      </strong>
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
                ? "Send a position from one of your games. Their moves appear here."
                : "Try another filter or search."}
            </p>
            {!positions.length ? (
              <Button href="/games" className="!w-auto">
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

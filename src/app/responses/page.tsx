"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/Button";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { useApp } from "@/lib/store";
import { v1Mode,v1Request } from "@/lib/api/compat";
import type { ChallengeView } from "@/lib/social-types";
import { positionResults, resultDate } from "@/lib/position-results";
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
    }catch(e){setHistoryError(e instanceof Error?e.message:"Could not load older positions.");}finally{setHistoryBusy(false);}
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
  const totalReplies = positions.reduce(
    (n, { results: r }) => n + r.responses.length,
    0,
  );
  const waiting = positions.filter(
    ({ results: r }) => !r.closed && r.awaiting,
  ).length;
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "new", label: "New replies" },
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
        <div className="mobile-only">
          <Logo size="sm" />
        </div>
        <header className="results-heading">
          <div>
            <h1 className="title">
              Responses<em>.</em>
            </h1>
            <p className="sub">Track and compare the moves on your positions.</p>
          </div>
          <Button href="/games" className="!w-auto">
            Share a position ↗
          </Button>
        </header>
        <section className="results-stats" aria-label="Position statistics">
          <button
            aria-pressed={filter === "all"}
            onClick={() => setFilter("all")}
            className="results-stat"
          >
            <strong>{positions.length}</strong>
            <span>Positions</span>
          </button>
          <button
            aria-pressed={filter === "new"}
            onClick={() => setFilter("new")}
            className="results-stat results-stat-new"
          >
            <strong>{newMoves}</strong>
            <span>New moves</span>
          </button>
          <div className="results-stat">
            <strong>{totalReplies}</strong>
            <span>Moves received</span>
          </div>
          <button
            aria-pressed={filter === "waiting"}
            onClick={() => setFilter("waiting")}
            className="results-stat"
          >
            <strong>{waiting}</strong>
            <span>Positions waiting</span>
          </button>
        </section>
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
              const status = r.closed
                ? "Closed"
                : r.notShared
                  ? "Not shared"
                  : r.unread
                    ? "New replies"
                    : r.responses.length
                      ? "Responses"
                      : r.awaiting
                        ? "Waiting"
                        : r.openLink
                          ? "Link ready"
                          : "No active recipients";
              return (
                <Link
                  className="position-card"
                  key={c.token}
                  href={"/responses/" + c.token}
                >
                  <div className="position-card-top">
                    <span
                      className={
                        "position-status " +
                        (r.unread ? "position-status-new" : "")
                      }
                    >
                      {r.unread ? r.unread + " new" : status}
                    </span>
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
                      <p className="position-meta">
                        {r.closed
                          ? "Closed to new attempts"
                          : destinationNames.join(", ") ||
                            (r.openLink
                              ? "Share link"
                              : r.notShared
                                ? "Ready to share"
                                : "Shared previously")}
                        {r.openLink && destinationNames.length ? " · Link" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="position-card-progress">
                    <div>
                      <strong>{r.responses.length}</strong>{" "}
                      {r.responses.length === 1 ? "move" : "moves"} received{" "}
                      {r.waiting.length > 0 && (
                        <span>· {r.waiting.length} waiting</span>
                      )}
                    </div>
                    {known > 0 && (
                      <div
                        className="position-progress-track"
                        aria-label={
                          r.responses.length +
                          " of " +
                          known +
                          " known players responded"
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
                            ? "Invite your friends"
                            : r.openLink && !known
                              ? "Link recipients unknown until they join"
                              : "No moves yet"}
                      </span>
                      <strong>
                        {r.notShared ? "View position" : "View results"} ↗
                      </strong>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="results-empty">
            <h2>
              {!positions.length
                ? "No sent positions yet"
                : query
                  ? "No matching positions"
                  : "Nothing here yet"}
            </h2>
            <p className="sub">
              {!positions.length
                ? "Choose a moment from a finished game and send it to a friend. Their moves will land here."
                : "Try another filter or search."}
            </p>
            {!positions.length ? (
              <Button href="/games" className="!w-auto">
                Pick a game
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
        {historyError && <p className="feedback" role="alert">{historyError}</p>}
        {v1Mode && cursor && <Button variant="secondary" disabled={historyBusy} onClick={()=>void loadOlder()}>{historyBusy?"Loading…":"Load older positions"}</Button>}
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

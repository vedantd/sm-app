"use client";
import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ListingControl } from "@/components/public-social/ListingControl";
import { Button } from "@/components/Button";
import { Feedback, Notice } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { ChallengeAnalysis } from "@/components/ChallengeAnalysis";
import { groupResponses, lineVerdict, lineSummary } from "@/lib/line-results";
import { FriendMoment } from "@/components/FriendMoment";
import { ChatAvatar } from "@/components/social/ChatAvatar";
import { PositionDiscussion } from "@/components/PositionDiscussion";
import { OutcomeShare } from "@/components/OutcomeShare";
import { sampleReplies } from "@/lib/sample-replies";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { readGame } from "@/lib/chess-utils";
import { ResultStatusPill } from "@/components/ResultStatus";
import { publicProfileHref } from "@/lib/public-social";
import { SharedWith, WaitingList } from "@/components/PositionAudience";
import {
  audienceLabel,
  positionResults,
  responseComparison,
  type TrackedPlayer,
} from "@/lib/position-results";
import { resultDate } from "@/lib/when";
import { type ChallengeView } from "@/lib/social-types";

export default function RepliesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ player?: string }>;
}) {
  const { id } = use(params),
    { player } = use(searchParams);
  const { sent } = useApp();
  const sample = !v1Mode && id === "inbox-risk";
  const c = sample ? sampleReplies : sent.find((c) => c.token === id);
  if (!c)
    return (
      <Notice
        title="Position unavailable"
        href="/responses"
        action="Go to Results"
      >
        Open one of your positions to see who played what.
      </Notice>
    );
  return (
    <Results
      key={id + "-" + (player || "")}
      c={c}
      sample={sample}
      initial={player}
    />
  );
}

function Results({
  c,
  sample,
  initial,
}: {
  c: ChallengeView;
  sample: boolean;
  initial?: string;
}) {
  const app = useApp();
  const { manage, act, threads } = app;
  const results = useMemo(() => positionResults(c), [c]);
  const [selected, setSelected] = useState(
    initial || results.responses[0]?.person.id || "",
  );
  const [tab, setTab] = useState<"people" | "moves" | "lines">("moves");
  const engineChallenge = c.challengeMode === "engine";
  const groups = groupResponses(results.responses.map(p=>p.reply), tab === "lines" ? "lines" : "moves");
  const comparison = responseComparison(c);
  const [filter, setFilter] = useState<"all" | "same" | "different">("all");
  const [request, setRequest] = useState<{ id: string; n: number; ply?:number; play?:boolean }>();
  const [newPlayers, setNewPlayers] = useState(
    () => new Set(c.replies.filter((r) => !r.read).map((r) => r.playerId)),
  );
  const [confirm, setConfirm] = useState<"close" | "revoke" | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  const boardRef = useRef<HTMLDivElement>(null);
  const player =
    results.responses.find((p) => p.person.id === selected) ||
    results.responses[0];
  const reply = player?.reply;
  const game = useMemo(() => readGame(c.gamePgn), [c.gamePgn]);
  const unread = results.unread;
  useEffect(() => {
    setOrigin(location.origin);
  }, []);
  useEffect(() => {
    if (unread && !sample) {
      setNewPlayers(
        (previous) =>
          new Set([
            ...previous,
            ...c.replies.filter((r) => !r.read).map((r) => r.playerId),
          ]),
      );
      manage(c.token, "read").catch((e) => setError(errorMessage(e)));
    }
  }, [unread, sample, c.token, manage, c.replies]);
  function choose(p: TrackedPlayer, scroll = false) {
    setSelected(p.person.id);
    setRequest(r => ({id:"friend", n:(r?.n ?? 0)+1,ply:0,play:true}));
    if (scroll && window.matchMedia("(max-width:899px)").matches)
      boardRef.current?.scrollIntoView({ block: "start" });
  }
  async function changeAvailability() {
    setBusy(true);
    setError("");
    try {
      if (confirm === "close") await act("close", { challenge: c.token });
      else await manage(c.token, "revoke");
      setConfirm(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const filtered = results.responses.filter(
    (p) =>
      filter === "all" ||
      (filter === "same"
        ? p.reply.uci === c.answerUci
        : p.reply.uci !== c.answerUci),
  );
  const cThreads = threads.filter((t) => t.challenge === c.token && t.mine);
  const playerThreads = cThreads.filter((t) =>
    t.members.some((p) => p.id === player?.person.id),
  );
  const thread = playerThreads.find(t=>t.recipient===player?.person.id)??playerThreads[0];

  return (
    <PhoneShell className="wide">
      <main className="results-dashboard results-detail">
        <Link className="results-back" href="/responses">
          ← Responses
        </Link>
        <header className="results-heading">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">
                {sample ? "Sample position" : engineChallenge ? "Prove your idea" : "Your position"} · Move{" "}
                {c.moveNumber} · {c.sideToMove === "w" ? "White" : "Black"}
              </span>
              {results.closed && (
                <ResultStatusPill status="closed" />
              )}
            </div>
            <h1 className="title">{c.question}</h1>
          </div>
          {!sample && !results.closed && (
            <Button
              href={"/responses/" + c.token + "/share"}
              className="!w-auto"
              variant="secondary"
            >
              {results.notShared ? "Share position" : "Share again"}
            </Button>
          )}
        </header>
        {comparison.total > 0 && <section className="response-payoff" aria-label="Scoreboard">
          <div><span className="eyebrow">Your move · {c.answerSan}</span><h2>{comparison.headline}</h2></div>
          <div className="response-payoff-stats">
            <div><strong>{comparison.total}</strong><span>{comparison.total===1?"Response":"Responses"}</span></div>
            <div><strong>{comparison.matched}/{comparison.total}</strong><span>Same move</span></div>
            <div><strong>{comparison.choices}</strong><span>{comparison.choices===1?"Move chosen":"Different moves"}</span></div>
          </div>
          {engineChallenge && <p className="sub">{results.responses.filter(p=>lineSummary(p.reply).sound).length} completed strong lines</p>}
        </section>}
        <Feedback error={error} />
        <div className="results-detail-grid">
          <div className="result-side response-distribution" id="response-choices">
            <section className="result-section">
              <h2>
                How they played <span>{results.responses.length}</span>
              </h2>
              {results.responses.length > 0 && <div className="chat-filters !p-0" aria-label="Response views">
                {(["people","moves",...(engineChallenge ? ["lines" as const] : [])] as const).map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase()+t.slice(1)}</button>)}
              </div>}
              {tab !== "people" && groups.map(g => {
                const same=g.replies[0]?.uci===c.answerUci;
                return <div key={g.key} className={"response-choice"+(same?" response-choice-match":"")}>
                  <button className="response-choice-heading" aria-pressed={g.replies.some(r=>r.playerId===player?.person.id)} onClick={()=>{
                    const p=results.responses.find(x=>x.person.id===g.replies[0]?.playerId);if(p)choose(p,true);
                  }}>
                    <span><strong className="font-mono break-words">{g.label}</strong>{same&&<small>Same as you</small>}</span>
                    <span>{g.replies.length} / {comparison.total} <span aria-hidden>▶</span></span>
                  </button>
                  <div className="response-choice-bar" aria-hidden><div style={{width:(g.replies.length/Math.max(1,comparison.total)*100)+"%"}}/></div>
                  <div className="response-choice-people">{g.replies.map(r=><button key={r.playerId} className="response-choice-person" aria-pressed={r.playerId===player?.person.id} onClick={()=>{
                    const p=results.responses.find(x=>x.person.id===r.playerId);if(p)choose(p,true);
                  }}><ChatAvatar title={r.handle} small/> <span>@{r.handle}{r.guest?" · guest":""}</span>{newPlayers.has(r.playerId)&&<ResultStatusPill status="new" label="Unread" ariaLabel="Unread response"/>}</button>)}</div>
                </div>;
              })}
              {tab === "people" && results.responses.length > 1 && (
                <div className="chat-filters !p-0" aria-label="Filter moves">
                  {(["all", "same", "different"] as const).map((f) => (
                    <button
                      key={f}
                      aria-pressed={filter === f}
                      onClick={() => setFilter(f)}
                    >
                      {f === "all"
                        ? "All"
                        : f === "same"
                          ? "Same move"
                          : "Different"}
                    </button>
                  ))}
                </div>
              )}
              {tab === "people" && filtered.map((p) => (
                <button
                  className="result-person-row"
                  key={p.person.id}
                  aria-pressed={player?.person.id === p.person.id}
                  onClick={() => choose(p, true)}
                >
                  <ChatAvatar title={p.person.handle} small />
                  <div className="result-person-content">
                    <div className="result-person-name">
                      <span className="result-person-handle" title={"@" + p.person.handle}>
                        @{p.person.handle}{p.reply.guest ? " · guest" : ""}
                      </span>
                      {(newPlayers.has(p.person.id) || !p.reply.read) && (
                        <ResultStatusPill status="new" label="Unread" />
                      )}
                    </div>
                    <div className="result-person-meta">
                    <p className="position-meta">
                      {p.reply.uci === c.answerUci
                        ? "Same move"
                        : "Different move"}
                      {p.reply.line ? " · " + p.reply.line.filter(m => m.by === "player").length + " " + (p.reply.line.filter(m => m.by === "player").length === 1 ? "move played" : "moves played") : ""}{p.reply.at ? " · " + resultDate(p.reply.at) : ""}
                    </p>
                    {p.destinations.length > 0 && (
                      <p className="position-meta break-words">
                        {p.destinations
                          .filter((d) =>
                            d.recipients.some(
                              (r) =>
                                r.person.id === p.person.id &&
                                r.status === "responded",
                            ),
                          )
                          .map(audienceLabel)
                          .join(" · ")}
                      </p>
                    )}
                    {p.reply.line && <span className={"challenge-quality " + lineVerdict(p.reply).tone}>{lineVerdict(p.reply).label}</span>}
                    </div>
                  </div>
                  <strong className="result-row-san">{p.reply.san}</strong>
                  <span className="result-row-chevron" aria-hidden>›</span>
                </button>
              ))}
              {!(tab === "people" ? filtered.length : groups.length) && (
                <p className="result-no-replies">
                  {results.responses.length
                    ? "No moves match this filter."
                    : sample
                      ? "No sample moves."
                      : results.closed
                        ? "No moves were submitted before this position closed."
                        : results.notShared
                          ? "Send your position to get the first move."
                          : "No moves yet. They show up here as people play."}
                </p>
              )}
            </section>
          </div>
          <div className="response-review flex min-w-0 flex-col gap-4" ref={boardRef}>
            {comparison.total>0 && <a className="results-text-link mobile-only" href="#response-choices">← All responses</a>}
            {player && (
              <FriendMoment
                key={player.person.id}
                c={c}
                player={player}
                thread={!sample&&thread?.recipient===player.person.id?thread:undefined}
              />
            )}
            <section
              className="result-board-panel"
              aria-label="Move viewer"
            >
              {!sample && player && !player.reply.guest && v1Mode && <Link className="results-text-link" href={publicProfileHref(player.person.handle)}>View @{player.person.handle}’s profile →</Link>}
              <ChallengeAnalysis c={c} selected={reply} owner request={request}/>
              <p className="sub">
                Game result: {game.result}
                {game.checkmate ? " · Checkmate" : ""}
              </p>
              {c.sourceUrl && (
                <a
                  className="results-text-link"
                  href={c.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open original game <span aria-hidden>↗</span>
                </a>
              )}
            </section>
            {!sample && thread && <PositionDiscussion key={thread.id} thread={thread}/>}
          </div>
        </div>
        {!sample && comparison.total>0 && <OutcomeShare challenge={c}/>}
        {!sample && (results.waiting.length > 0 || results.unavailablePlayers.length > 0) && (
          <WaitingList results={results} c={c}/>
        )}
        {!sample && results.responses.length>0 && <Link href="/home" className="reveal-sendback">
          <span><strong>Share another highlight</strong><small>Keep the challenge going.</small></span><span aria-hidden>→</span>
        </Link>}
        {sample ? (
          <Button href="/games" className="!w-auto self-start">
            Pick your own game
          </Button>
        ) : (
          <details className="reveal-more result-management">
            <summary>Manage position</summary>
            <div className="reveal-more-body">
              <SharedWith challenge={c.token} results={results} linkUrl={c.linkId && origin ? origin + "/c/" + c.linkId : undefined} stats={c.linkStats}/>
              {!results.closed && <>
                <ListingControl key={c.token} challenge={c} />
                {confirm ? (
                  <div className="card card-error space-y-3">
                    <h2 className="font-extrabold text-lg">
                      {confirm === "close"
                        ? "Close this position?"
                        : "Disable all invitation links?"}
                    </h2>
                    <p className="sub">
                      {confirm === "close"
                        ? "No one new can play. Moves already played stay visible."
                        : "All external links stop accepting new attempts, including the public listing. Previous responses stay visible."}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={busy}
                        className="!w-auto"
                        onClick={() => void changeAvailability()}
                      >
                        {busy ? "Updating…" : "Confirm"}
                      </Button>
                      <button
                        className="chip"
                        onClick={() => setConfirm(null)}
                        disabled={busy}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    {results.openLink && (
                      <button className="chip" onClick={() => setConfirm("revoke")}>
                        Disable all links
                      </button>
                    )}
                    <button className="chip" onClick={() => setConfirm("close")}>
                      Close position
                    </button>
                  </div>
                )}
              </>}
              {results.closed && <p className="sub">This position is closed to new attempts. Existing responses remain available.</p>}
            </div>
          </details>
        )}
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

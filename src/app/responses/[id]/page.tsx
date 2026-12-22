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
import { FriendButton } from "@/components/social/Controls";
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
  type TrackedPlayer,
} from "@/lib/position-results";
import { resultDate } from "@/lib/when";
import { relationship, type ChallengeView } from "@/lib/social-types";
import { buildConversations, threadChatHref } from "@/lib/conversations";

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
  const { manage, act, threads, friends, user } = app;
  const chats = useMemo(() => buildConversations(app), [app]);
  const results = useMemo(() => positionResults(c), [c]);
  const [selected, setSelected] = useState(
    initial || results.responses[0]?.person.id || "",
  );
  const [tab, setTab] = useState<"people" | "moves" | "lines">("people");
  const engineChallenge = c.challengeMode === "engine";
  const groups = groupResponses(c.replies, tab === "lines" ? "lines" : "moves");
  const [filter, setFilter] = useState<"all" | "same" | "different">("all");
  const [request, setRequest] = useState<{ id: string; n: number }>();
  const [newPlayers, setNewPlayers] = useState(
    () => new Set(c.replies.filter((r) => !r.read).map((r) => r.playerId)),
  );
  const [confirm, setConfirm] = useState<"close" | "revoke" | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  const boardRef = useRef<HTMLElement>(null);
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
    setRequest(r => ({id:"friend", n:(r?.n ?? 0)+1}));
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
  const thread = playerThreads[0];
  const isFriend =
    !!player &&
    !!user &&
    relationship(friends, user.id, player.person.id)?.status === "accepted";

  return (
    <PhoneShell className="wide">
      <main className="results-dashboard results-detail">
        <Link className="results-back" href="/responses">
          ← Results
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
        {(results.responses.length > 0 || results.waiting.length > 0) && (
          <div className="scoreboard" aria-label="Scoreboard">
            <p className="scoreboard-text">
              <strong>{results.responses.length}</strong> {results.responses.length === 1 ? "response" : "responses"} · <strong>{results.matched}</strong> same move
              {engineChallenge && <> · <strong>{c.replies.filter(r => lineSummary(r).sound).length}</strong> strong lines</>}
              {results.waiting.length > 0 && (
                <> · <strong>{results.waiting.length}</strong> waiting</>
              )}
            </p>
          </div>
        )}
        <Feedback error={error} />
        <div className="results-detail-grid">
          <div className="flex min-w-0 flex-col gap-4">
            {player && (
              <FriendMoment
                key={player.person.id}
                c={c}
                player={player}
                thread={sample ? undefined : thread}
                chatHref={thread ? (threadChatHref(chats, thread.id, true) ?? undefined) : undefined}
                sendAnother={!sample && isFriend ? "/games?friend=" + player.person.id : undefined}
              />
            )}
            <section
              className="result-board-panel"
              ref={boardRef}
              aria-label="Move viewer"
            >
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
              {playerThreads.length > 1 && (
                <div className="result-discussions">
                  <p className="eyebrow">Discuss this move</p>
                  {playerThreads.map((t) => (
                    <Link
                      key={t.id}
                      className="chip"
                      href={threadChatHref(chats, t.id, true) ?? "/inbox"}
                    >
                      {t.audience === "Public link" ||
                      t.audience === "Private challenge"
                        ? "Chat with @" + player?.person.handle
                        : t.audience}
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
          <div className="result-side">
            <section className="result-section">
              <h2>
                {engineChallenge ? "Responses" : "Moves"} <span>{results.responses.length}</span>
              </h2>
              {engineChallenge && <div className="chat-filters !p-0" aria-label="Response views">
                {(["people","moves","lines"] as const).map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase()+t.slice(1)}</button>)}
              </div>}
              {tab !== "people" && groups.map(g => <div key={g.key} className="card space-y-2">
                <div className="flex justify-between gap-2"><strong className="font-mono break-words">{g.label}</strong><span className="sub shrink-0">{g.replies.length} {g.replies.length === 1 ? "player" : "players"}</span></div>
                <div className="h-2 rounded-full bg-ink/10 overflow-hidden"><div className="h-full bg-violet" style={{width: (g.replies.length / Math.max(1,c.replies.length)*100)+"%"}}/></div>
                <div className="flex flex-wrap gap-1">{g.replies.map(r => <button className="chip" key={r.playerId} onClick={() => {const p = results.responses.find(x=>x.person.id===r.playerId); if(p) choose(p,true);}}>@{r.handle}</button>)}</div>
              </div>)}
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
                  <div className="min-w-0 flex-1">
                    <div className="result-person-name">
                      <span className="min-w-0 truncate" title={"@" + p.person.handle}>
                        @{p.person.handle}
                      </span>
                      {(newPlayers.has(p.person.id) || !p.reply.read) && (
                        <ResultStatusPill status="new" label="New" />
                      )}
                    </div>
                    <p className="position-meta">
                      {p.reply.uci === c.answerUci
                        ? "Same move"
                        : "Different move"}
                      {p.reply.line ? " · " + p.reply.line.filter(m => m.by === "player").length + " " + (p.reply.line.filter(m => m.by === "player").length === 1 ? "move played" : "moves played") : ""}{p.reply.at ? " · " + resultDate(p.reply.at) : ""}
                    </p>
                    {p.destinations.length > 0 && (
                      <p className="position-meta truncate">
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
                  </div>
                  {p.reply.line && <span className={"challenge-quality " + lineVerdict(p.reply).tone}>{lineVerdict(p.reply).label}</span>}
                  <strong className="result-row-san">{p.reply.san}</strong>
                  <span aria-hidden>›</span>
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
                          : "No moves yet. They show up here as friends play."}
                </p>
              )}
              {!sample && player && (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <FriendButton person={player.person} />
                  {v1Mode && <Link className="results-text-link" href={publicProfileHref(player.person.handle)}> @{player.person.handle}</Link>}
                  {results.responses.length > 1 && (
                    <Link
                      className="results-text-link"
                      href={"/circles?from=" + c.token}
                    >
                      Start a group
                    </Link>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
        {!sample && (results.waiting.length > 0 || results.unavailablePlayers.length > 0) && (
          <WaitingList results={results} c={c}/>
        )}
        {sample ? (
          <Button href="/games" className="!w-auto self-start">
            Pick your own game
          </Button>
        ) : (
          <details className="reveal-more result-management">
            <summary>Manage position</summary>
            <div className="reveal-more-body">
              <SharedWith results={results} linkUrl={c.linkId && origin ? origin + "/c/" + c.linkId : undefined} stats={c.linkStats}/>
              {!results.closed && <>
                <ListingControl key={c.token} challenge={c} />
                {confirm ? (
                  <div className="card card-error space-y-3">
                    <h2 className="font-extrabold text-lg">
                      {confirm === "close"
                        ? "Close this position?"
                        : "Disable the invitation link?"}
                    </h2>
                    <p className="sub">
                      {confirm === "close"
                        ? "No one new can play. Moves already played stay visible."
                        : "The share link stops working. Friends and groups you sent it to can still play."}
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
                        Disable link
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

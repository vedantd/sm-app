"use client";
import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ListingControl } from "@/components/public-social/ListingControl";
import { Button } from "@/components/Button";
import { Feedback, Notice } from "@/components/Flow";
import { ENGINE_FAILED, errorMessage } from "@/lib/errors";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { AnalysisBoard, type Preset } from "@/components/AnalysisBoard";
import type { Arrow } from "@/components/ChessBoard";
import { LineAssessment } from "@/components/LineResponse";
import { groupResponses, lineLabel, lineSummary } from "@/lib/line-results";
import { FriendMoment } from "@/components/FriendMoment";
import { gameUcis } from "@/components/RevealSummary";
import { ChatAvatar } from "@/components/social/ChatAvatar";
import { FriendButton } from "@/components/social/Controls";
import { sampleReplies } from "@/lib/sample-replies";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { useLocalEvaluation } from "@/lib/use-local-evaluation";
import { useLine } from "@/lib/use-live-eval";
import { readGame } from "@/lib/chess-utils";
import { analyzePosition } from "@/lib/engine";
import { explainLine } from "@/lib/explain";
import { found, gradeStyle, type GradeLabel } from "@/lib/grading";
import { EvalChart, GradeBadge } from "@/components/Grades";
import { ResultStatusPill } from "@/components/ResultStatus";
import { publicProfileHref } from "@/lib/public-social";
import { GameAnalysis } from "@/components/GameAnalysis";
import { SharedWith, WaitingList } from "@/components/PositionAudience";
import {
  audienceLabel,
  positionResults,
  type TrackedPlayer,
} from "@/lib/position-results";
import { resultDate } from "@/lib/when";
import { relationship, type ChallengeView } from "@/lib/social-types";
import { buildConversations, threadChatHref } from "@/lib/conversations";

const arrow = (uci: string, tone: Arrow["tone"]): Arrow => ({
  from: uci.slice(0, 2),
  to: uci.slice(2, 4),
  tone,
});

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
  const [analyzing, setAnalyzing] = useState(false);
  const [localEngine, setLocalEngine] = useState(false);
  const [origin, setOrigin] = useState("");
  const boardRef = useRef<HTMLElement>(null);
  const player =
    results.responses.find((p) => p.person.id === selected) ||
    results.responses[0];
  const reply = player?.reply;
  const game = useMemo(() => readGame(c.gamePgn), [c.gamePgn]);
  // Compare actual moves instantly; grade only when the owner requests it.
  const local = useLocalEvaluation(
    c,
    results.responses.map((p) => p.reply.uci),
    localEngine,
    reply ? [reply.uci] : [],
  );
  const ev = local.evaluation;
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
    if (scroll && window.matchMedia("(max-width:899px)").matches)
      boardRef.current?.scrollIntoView({ block: "start" });
  }
  function show(id: string) {
    setRequest((r) => ({ id, n: (r?.n ?? 0) + 1 }));
    boardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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
  async function analyze() {
    setAnalyzing(true);
    setError("");
    try {
      const positionEval = await analyzePosition(c.fen);
      await act("attachEval", { challenge: c.token, positionEval });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setAnalyzing(false);
    }
  }
  const analyzingNow = analyzing || (localEngine && local.grading);
  const engineFound = ev
    ? results.responses.filter((p) => found(ev.grades[p.reply.uci])).length
    : 0;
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

  const bestLine = useLine(c.fen, ev && !ev.line ? ev.best : undefined).line ?? ev?.line;
  const friendLine = useLine(c.fen, reply && ev ? reply.uci : undefined).line;
  const gameMoves = useMemo(() => gameUcis(c), [c]);
  const friendUcis = friendLine?.moves.map((m) => m.uci);
  const keyOf = (ucis: string[] | undefined, uci: string, kind: "best" | "mistake") =>
    ev && ucis
      ? explainLine({
          fen: c.fen,
          ucis,
          score: kind === "best" ? ev.bestScore : (ev.grades[uci]?.score ?? 0),
          bestScore: ev.bestScore,
          kind,
        })?.keyPly
      : undefined;
  const bestUcis = bestLine?.moves.map((m) => m.uci);
  const grades: Record<string, GradeLabel> = {};
  if (ev) {
    for (const [uci, g] of Object.entries(ev.grades)) grades[uci] = g.label;
    grades[ev.best] = "best";
  }
  const presets: Preset[] = [
    ...(reply
      ? [{
          id: "friend",
          label: "@" + player!.person.handle + (reply.line ? " · submitted" : " " + reply.san),
          ucis: reply.line?.map(m => m.uci) ?? friendUcis ?? [reply.uci],
          keyPly: reply.line ? undefined : keyOf(friendUcis, reply.uci, found(ev?.grades[reply.uci]) ? "best" : "mistake"),
        }]
      : []),
    {
      id: "mine",
      label: "Your game · " + c.answerSan,
      ucis: gameMoves,
      footer: ev?.game
        ? (ply: number) => <EvalChart game={ev.game!} mark={Math.max(0, c.plyIndex + ply - 1)} />
        : undefined,
    },
    ...(reply?.line && ev && friendUcis?.length ? [{ id: "friendEngine", label: "Engine after " + reply.san, ucis: friendUcis }] : []),
    ...(c.intendedLine?.length ? [{ id: "intended", label: "Your intended line", ucis: c.intendedLine }] : []),
    ...(ev
      ? [{
          id: "best",
          label: "Best " + ev.bestSan,
          ucis: bestUcis ?? [ev.best],
          keyPly: keyOf(bestUcis, ev.best, "best"),
          loading: !bestLine,
        }]
      : []),
  ];
  const startArrows = [
    ...(ev ? [arrow(ev.best, "best")] : []),
    ...(c.answerUci !== ev?.best ? [arrow(c.answerUci, "sender")] : []),
    ...(reply && reply.uci !== c.answerUci && reply.uci !== ev?.best ? [arrow(reply.uci, "you")] : []),
  ];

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
              {engineChallenge ? <> <strong>{results.responses.length}</strong> responses · <strong>{c.replies.filter(r => lineSummary(r).first === "strong").length}</strong> strong first moves · <strong>{c.replies.filter(r => lineSummary(r).sound).length}</strong> sound completed lines</> : ev && results.responses.length > 0 ? (
                <>
                  <strong>{engineFound} of {results.responses.length}</strong> found it
                </>
              ) : (
                <>
                  <strong>{results.responses.length}</strong>{" "}
                  {results.responses.length === 1 ? "move" : "moves"} ·{" "}
                  <strong>{results.matched}</strong> same as you
                </>
              )}
              {results.waiting.length > 0 && (
                <> · <strong>{results.waiting.length}</strong> waiting</>
              )}
            </p>
            {results.responses.length > 1 && (
              <div className="scoreboard-faces" aria-label="Choose a friend">
                {results.responses.map((p) => {
                  const g = ev?.grades[p.reply.uci];
                  return (
                    <button
                      key={p.person.id}
                      className="scoreboard-face"
                      aria-pressed={player?.person.id === p.person.id}
                      title={"@" + p.person.handle}
                      style={g ? { borderColor: gradeStyle[g.label].color } : undefined}
                      onClick={() => choose(p)}
                    >
                      <span className="truncate">@{p.person.handle}</span>
                      <strong className="font-mono whitespace-nowrap">{p.reply.san}</strong>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {!sample && !ev && localEngine && local.grading && !local.failed && (
          <p className="sub animate-pulse" role="status">
            Finding the best move with Stockfish…
          </p>
        )}
        {!sample && !ev && (!localEngine || local.failed) && (
          <div className="panel flex flex-wrap items-center gap-3">
            <p className="sub flex-1" role={local.failed ? "alert" : undefined}>
              {local.failed
                ? ENGINE_FAILED
                : "Optional: explore the engine’s preferred moves."}
            </p>
            <button
              className="chip"
              disabled={analyzingNow}
              onClick={() =>
                !v1Mode ? void analyze() : localEngine ? local.retry() : setLocalEngine(true)
              }
            >
              {analyzingNow ? "Analyzing…" : local.failed ? "Try again" : "Analyze with Stockfish"}
            </button>
          </div>
        )}
        {!sample && <GameAnalysis c={c} />}
        <Feedback error={error} />
        <div className="results-detail-grid">
          <div className="flex min-w-0 flex-col gap-4">
            {player && (
              <FriendMoment
                key={player.person.id}
                c={c}
                ev={ev}
                player={player}
                thread={sample ? undefined : thread}
                chatHref={thread ? (threadChatHref(chats, thread.id, true) ?? undefined) : undefined}
                sendAnother={!sample && isFriend ? "/games?friend=" + player.person.id : undefined}
                onShow={id => show(id === "friend" && reply?.line && friendUcis?.length ? "friendEngine" : id)}
              />
            )}
            {reply?.line && <LineAssessment reply={reply}/>}
            <section
              className="result-board-panel"
              ref={boardRef}
              aria-label="Move viewer"
            >
              <AnalysisBoard
                key={player?.person.id ?? "none"}
                fen={c.fen}
                orientation={c.sideToMove}
                presets={presets}
                initial={reply ? "friend" : "mine"}
                request={request}
                startArrows={startArrows}
                grades={grades}
                engineInitially={false}
              />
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
                      {p.reply.line ? " · " + lineLabel(p.reply) : ""}{p.reply.at ? " · " + resultDate(p.reply.at) : ""}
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
                  <GradeBadge grade={ev?.grades[p.reply.uci]} />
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
            {!sample && (
              <>
                <WaitingList results={results} c={c} />
                <SharedWith
                  results={results}
                  linkUrl={c.linkId && origin ? origin + "/c/" + c.linkId : undefined}
                  stats={c.linkStats}
                />
              </>
            )}
          </div>
        </div>
        {sample ? (
          <Button href="/games" className="!w-auto self-start">
            Pick your own game
          </Button>
        ) : !results.closed ? (
          <section className="result-management space-y-4">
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
          </section>
        ) : (
          <p className="sub">
            This position is closed to new attempts. Existing responses remain
            available.
          </p>
        )}
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

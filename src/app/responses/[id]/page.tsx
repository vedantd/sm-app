"use client";
import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Square } from "chess.js";
import { Button } from "@/components/Button";
import { Feedback, message, Notice } from "@/components/Flow";
import { ENGINE_FAILED } from "@/lib/errors";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { ChessBoard } from "@/components/ChessBoard";
import { Timeline } from "@/components/Timeline";
import { ChatAvatar } from "@/components/social/ChatInbox";
import { CopyField, FriendButton } from "@/components/social/Controls";
import { sampleReplies } from "@/lib/sample-replies";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { useLocalEvaluation } from "@/lib/use-local-evaluation";
import { readGame, tryMove } from "@/lib/chess-utils";
import { analyzePosition } from "@/lib/engine";
import { formatScore, found, verdict, type Participant } from "@/lib/grading";
import { BestLine } from "@/components/BestLine";
import { EvalChart, GradeBadge } from "@/components/Grades";
import { GameAnalysis } from "@/components/GameAnalysis";
import {
  audienceLabel,
  positionResults,
  resultDate,
  type TrackedPlayer,
} from "@/lib/position-results";
import type { ChallengeView } from "@/lib/social-types";
import {
  buildConversations,
  chatUrl,
  groupChat,
  personChat,
  threadChatHref,
} from "@/lib/conversations";

type Mode = "position" | "best" | "your" | "friend" | "compare" | "game";
function moveAt(fen: string, uci: string) {
  return tryMove(
    fen,
    uci.slice(0, 2) as Square,
    uci.slice(2, 4) as Square,
    uci[4],
  );
}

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
  const chats = useMemo(() => buildConversations(app), [app]);
  const results = useMemo(() => positionResults(c), [c]);
  const [selected, setSelected] = useState(
    initial || results.responses[0]?.person.id || "",
  );
  const [mode, setMode] = useState<Mode>(
    results.responses.length ? "friend" : "position",
  );
  const [filter, setFilter] = useState<"all" | "same" | "different">("all");
  const [flip, setFlip] = useState(false);
  const [index, setIndex] = useState(c.plyIndex);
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
  const yourMove = useMemo(
    () => moveAt(c.fen, c.answerUci),
    [c.fen, c.answerUci],
  );
  const friendMove = useMemo(
    () => (reply ? moveAt(c.fen, reply.uci) : null),
    [c.fen, reply],
  );
  const game = useMemo(() => readGame(c.gamePgn), [c.gamePgn]);
  const line = useMemo(() => game.moves.slice(c.plyIndex), [game, c.plyIndex]);
  const current = game.moves[index] || line[0];
  const orientation = flip ? (c.sideToMove === "w" ? "b" : "w") : c.sideToMove;
  const autoEngine = v1Mode && !sample && results.responses.length > 0;
  const local = useLocalEvaluation(
    c,
    results.responses.map((p) => p.reply!.uci),
    localEngine || autoEngine,
  );
  const ev = local.evaluation;
  const actualMode =
    ((mode === "friend" || mode === "compare") && !reply) ||
    (mode === "best" && !ev)
      ? "position"
      : mode;
  const activeMove =
    actualMode === "your"
      ? yourMove
      : actualMode === "friend"
        ? friendMove
        : null;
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
      manage(c.token, "read").catch((e) => setError(message(e)));
    }
  }, [unread, sample, c.token, manage, c.replies]);
  function choose(p: TrackedPlayer, scroll = false) {
    setSelected(p.person.id);
    setMode("friend");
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
      setError(message(e));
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
      setError(message(e));
    } finally {
      setAnalyzing(false);
    }
  }
  const analyzingNow = analyzing || ((localEngine || autoEngine) && local.grading);
  const everyone: Participant[] = [
    { id: c.owner, handle: c.creator, uci: c.answerUci, sender: true },
    ...results.responses.map((p) => ({
      id: p.person.id,
      handle: p.person.handle,
      uci: p.reply!.uci,
    })),
  ];
  const outcome = ev && verdict(ev, everyone, c.owner, c.token);
  const engineFound = ev
    ? results.responses.filter((p) => found(ev.grades[p.reply!.uci])).length
    : 0;
  const matches = reply?.uci === c.answerUci;
  const filtered = results.responses.filter(
    (p) =>
      filter === "all" ||
      (filter === "same"
        ? p.reply!.uci === c.answerUci
        : p.reply!.uci !== c.answerUci),
  );
  const tabs: { id: Mode; label: string }[] = [
    { id: "position", label: "Position" },
    ...(ev ? [{ id: "best" as const, label: "Best line" }] : []),
    { id: "your", label: "Your move" },
    { id: "friend", label: "Friend’s move" },
    { id: "compare", label: "Side by side" },
    { id: "game", label: "Game replay" },
  ];
  const cThreads = threads.filter((t) => t.challenge === c.token && t.mine);
  const playerThreads = cThreads.filter((t) =>
    t.members.some((p) => p.id === player?.person.id),
  );
  return (
    <PhoneShell className="wide">
      <main className="results-dashboard results-detail">
        <Link className="results-back" href="/responses">
          ← Results
        </Link>
        <header className="results-heading">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">
                {sample ? "Sample position" : "Your position"} · Move{" "}
                {c.moveNumber} · {c.sideToMove === "w" ? "White" : "Black"}
              </span>
              {results.closed && (
                <span className="pill">Closed</span>
              )}
            </div>
            <h1 className="title">{c.question}</h1>
          </div>
          {!sample && !results.closed && (
            <Button
              href={"/create/share?token=" + c.token}
              className="!w-auto"
              variant="secondary"
            >
              Send to more friends
            </Button>
          )}
        </header>
        <p className="detail-stats" aria-label="Summary">
          <span><strong>{results.responses.length}</strong> {results.responses.length === 1 ? "move" : "moves"}</span>
          <span><strong>{results.matched}</strong> same as you</span>
          {results.waiting.length > 0 && <span><strong>{results.waiting.length}</strong> waiting</span>}
          {ev && results.responses.length > 0 && (
            <span><strong>{engineFound} of {results.responses.length}</strong> found the best move</span>
          )}
        </p>
        {outcome && (
          <header
            className={
              "reveal-verdict-panel " +
              { win: "reveal-win", lose: "reveal-lose", even: "reveal-even" }[outcome.tone]
            }
          >
            <p className="eyebrow">Verdict</p>
            <h2 className="reveal-verdict">{outcome.title}</h2>
            <p className="reveal-line">{outcome.line}</p>
          </header>
        )}
        {!sample && !ev && autoEngine && !local.failed && (
          <p className="sub animate-pulse" role="status">
            Finding the best move with Stockfish…
          </p>
        )}
        {!sample && !ev && (!autoEngine || local.failed) && (
          <div className="panel flex flex-wrap items-center gap-3">
            <p className="sub flex-1" role={local.failed ? "alert" : undefined}>
              {local.failed
                ? ENGINE_FAILED
                : "Grade every move with Stockfish. It runs in your browser."}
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
          <section
            className="result-board-panel"
            ref={boardRef}
            aria-label="Move viewer"
          >
            <div className="result-comparison-header">
              <div>
                <span className="eyebrow">You played</span>
                <strong className="result-move">{c.answerSan}</strong>
                <GradeBadge grade={ev?.grades[c.answerUci]} />
              </div>
              {player && reply && (
                <>
                  <span className="result-versus">vs</span>
                  <div>
                    <span className="eyebrow">
                      @{player.person.handle} played
                    </span>
                    <strong className="result-move">{reply.san}</strong>
                    <GradeBadge grade={ev?.grades[reply.uci]} />
                  </div>
                  <span
                    className={"result-match " + (matches ? "is-same" : "")}
                  >
                    {matches ? "Same move" : "Different move"}
                  </span>
                </>
              )}
            </div>
            {results.responses.length > 1 && (
              <label className="result-select">
                <span>Compare with</span>
                <select
                  aria-label="Select a friend's move"
                  value={player?.person.id || ""}
                  onChange={(e) => {
                    const p = results.responses.find(
                      (p) => p.person.id === e.target.value,
                    );
                    if (p) {
                      setSelected(p.person.id);
                      if (actualMode !== "compare") setMode("friend");
                    }
                  }}
                >
                  {results.responses.map((p) => (
                    <option key={p.person.id} value={p.person.id}>
                      @{p.person.handle} · {p.reply!.san}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="result-tabs" aria-label="Board view">
              {tabs.map((t) => (
                <button
                  className="chip"
                  key={t.id}
                  aria-pressed={actualMode === t.id}
                  disabled={(t.id === "friend" || t.id === "compare") && !reply}
                  onClick={() => {
                    setMode(t.id);
                    if (t.id === "game") setIndex(c.plyIndex);
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="result-board-title">
              <span>
                {actualMode === "position"
                  ? (c.sideToMove === "w" ? "White" : "Black") + " to move"
                  : actualMode === "best"
                    ? "Engine line · " + ev?.bestSan
                    : actualMode === "your"
                    ? "Your actual move · " + c.answerSan
                    : actualMode === "friend"
                      ? "@" + player?.person.handle + " · " + reply?.san
                      : actualMode === "game"
                        ? "Original game · " + current?.label
                        : "Two moves, same starting position"}
              </span>
              <button className="chip" onClick={() => setFlip((f) => !f)}>
                Flip ↕
              </button>
            </div>
            {actualMode === "best" && ev ? (
              <BestLine
                fen={c.fen}
                orientation={orientation}
                e={ev}
                people={everyone.map((p) => ({
                  name: p.sender ? "You" : "@" + p.handle,
                  uci: p.uci,
                }))}
              />
            ) : actualMode === "compare" && reply ? (
              <div className="result-board-pair">
                <div>
                  <p>
                    You · <strong>{c.answerSan}</strong>
                  </p>
                  <ChessBoard
                    fen={yourMove?.fen || c.fen}
                    orientation={orientation}
                    highlightLast={yourMove || undefined}
                  />
                </div>
                <div>
                  <p>
                    @{player?.person.handle} · <strong>{reply.san}</strong>
                  </p>
                  <ChessBoard
                    fen={friendMove?.fen || c.fen}
                    orientation={orientation}
                    highlightLast={friendMove || undefined}
                  />
                </div>
              </div>
            ) : (
              <div className="result-board">
                <ChessBoard
                  fen={
                    actualMode === "game"
                      ? current?.after || c.fen
                      : activeMove?.fen || c.fen
                  }
                  orientation={orientation}
                  highlightLast={
                    actualMode === "game" ? current : activeMove || undefined
                  }
                />
              </div>
            )}
            {ev && actualMode !== "best" && (
              <button
                className="results-text-link text-left"
                onClick={() => setMode("best")}
              >
                Best move: <strong>{ev.bestSan}</strong>{" "}
                {formatScore(ev.bestScore)}
                {ev.line && ev.line.moves.length > 1 &&
                  " · " + ev.line.moves.slice(1, 4).map((m) => m.san).join(" ") + "…"}{" "}
                · See the line
              </button>
            )}
            {actualMode === "game" ? (
              <div className="space-y-3">
                {ev?.game && <EvalChart game={ev.game} mark={index} />}
                <Timeline moves={line} current={index} onChange={setIndex} />
                <p className="sub">
                  Game result: {game.result}
                  {current?.index === game.moves.length - 1 && game.checkmate
                    ? " · Checkmate"
                    : ""}
                </p>
              </div>
            ) : actualMode === "best" ? (
              <p className="sub">
                Stockfish analysis
              </p>
            ) : (
              <p className="sub">
                {actualMode === "position"
                  ? "This is the exact position your friends received."
                  : actualMode === "your"
                    ? "The move you played in the finished game."
                    : "Highlighted squares show the submitted move."}
              </p>
            )}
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
            {playerThreads.length > 0 && (
              <div className="result-discussions">
                <p className="eyebrow">Discuss this move</p>
                {playerThreads.map((t) => (
                  <Link
                    key={t.id}
                    className="chip"
                    href={threadChatHref(chats, t.id) ?? "/inbox"}
                  >
                    {t.audience === "Private link" ||
                    t.audience === "Private challenge"
                      ? "Chat with @" + player?.person.handle
                      : t.audience}
                  </Link>
                ))}
              </div>
            )}
          </section>
          <div className="result-side">
            <section className="result-section">
              <h2>
                Moves <span>{results.responses.length}</span>
              </h2>
              {results.responses.length > 1 && (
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
              {filtered.map((p) => (
                <button
                  className="result-person-row"
                  key={p.person.id}
                  aria-pressed={player?.person.id === p.person.id}
                  onClick={() => choose(p, true)}
                >
                  <ChatAvatar title={p.person.handle} small />
                  <div className="min-w-0 flex-1">
                    <div className="result-person-name">
                      @{p.person.handle}{" "}
                      {(newPlayers.has(p.person.id) || !p.reply!.read) && (
                        <span className="pill pill-new">
                          New
                        </span>
                      )}
                    </div>
                    <p className="position-meta">
                      {p.reply!.uci === c.answerUci
                        ? "Same move"
                        : "Different move"}
                      {p.reply!.at ? " · " + resultDate(p.reply!.at) : ""}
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
                  <GradeBadge grade={ev?.grades[p.reply!.uci]} />
                  <strong className="result-row-san">{p.reply!.san}</strong>
                  <span aria-hidden>›</span>
                </button>
              ))}
              {!filtered.length && (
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
                <section className="result-section">
                  <h2>
                    Waiting <span>{results.waiting.length}</span>
                  </h2>
                  {results.waiting.map((p) => (
                    <div className="result-waiting-row" key={p.person.id}>
                      <ChatAvatar title={p.person.handle} small />
                      <div className="min-w-0 flex-1">
                        <strong>@{p.person.handle}</strong>
                        <p className="position-meta truncate">
                          {p.destinations.map(audienceLabel).join(" · ")}
                        </p>
                      </div>
                      <span className="pill">
                        {p.status === "opened" ? "Seen" : "Awaiting move"}
                      </span>
                    </div>
                  ))}
                  {!results.waiting.length && (
                    <p className="sub">
                      {results.openLink
                        ? "No one waiting."
                        : "No one waiting."}
                    </p>
                  )}
                  {results.unavailablePlayers.length > 0 && (
                    <details>
                      <summary className="text-sm font-bold">
                        {results.unavailablePlayers.length} no longer able to
                        play
                      </summary>
                      {results.unavailablePlayers.map((p) => (
                        <p key={p.person.id} className="sub mt-2">
                          @{p.person.handle}
                        </p>
                      ))}
                    </details>
                  )}
                </section>
                <section className="result-section">
                  <h2>Shared with</h2>
                  {results.destinations.map((d) => (
                    <div key={d.id} className="result-destination">
                      <ChatAvatar
                        group={d.kind === "circle"}
                        title={d.kind === "link" ? "Link" : d.name}
                        small
                      />
                      <div className="flex-1 min-w-0">
                        <strong>{d.name}</strong>
                        <p className="position-meta">
                          {d.kind === "link"
                            ? "Invitation link"
                            : d.kind === "circle"
                              ? "Group"
                              : "Personal"}{" "}
                          ·{" "}
                          {
                            d.recipients.filter((r) => r.status === "responded")
                              .length
                          }
                          /{d.recipients.length}{" "}
                          {d.kind === "link" ? "known " : ""}played
                          {!d.open ? " · Closed" : ""}
                        </p>
                      </div>
                      {d.target && d.open && d.kind !== "link" ? (
                        <Link
                          className="results-text-link"
                          href={chatUrl(
                            d.kind === "circle"
                              ? groupChat(d.target)
                              : personChat(d.target),
                          )}
                        >
                          Chat
                        </Link>
                      ) : null}
                    </div>
                  ))}
                  {!results.destinations.length && (
                    <p className="sub">
                      {results.notShared
                        ? "You haven't shared this position yet."
                        : "No currently visible sharing destinations."}
                    </p>
                  )}
                  {results.openLink && (
                    <>
                      <p className="sub">
                        Link tracking only includes players who accept the
                        invitation. Anonymous opens are not counted.
                      </p>
                      {c.linkId && origin && (
                        <CopyField
                          value={origin + "/c/" + c.linkId}
                          label="Invitation link"
                        />
                      )}
                    </>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
        {sample ? (
          <Button href="/games" className="!w-auto self-start">
            Pick your own game
          </Button>
        ) : !results.closed ? (
          <section className="result-management">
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

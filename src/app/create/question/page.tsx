"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Feedback, Flow, Notice } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { LiveEvalBar } from "@/components/LiveEvalBar";
import { PositionThumbnail } from "@/components/social/PositionThumbnail";
import { lineFrom } from "@/lib/engine";
import type { ChallengeMode } from "@/lib/mock-data";
import { readGame } from "@/lib/chess-utils";
import { readIntent } from "@/lib/share-intent";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { analyzePosition } from "@/lib/engine";

export default function QuestionPage() {
  const { draft: workspaceDraft, save, publish, act, features, user } = useApp(),
    router = useRouter();
  // Keep the selected position mounted while publish clears the server draft.
  const [draft] = useState(workspaceDraft);
  const engineReady = features?.engineChallenges !== false;
  const [question, setQuestion] = useState(draft?.question || "");
  const [note, setNote] = useState(draft?.note || "");
  const [includeLink, setInclude] = useState(draft?.includeLink ?? false);
  const [chosenMode, setMode] = useState<ChallengeMode>(draft?.challengeMode || "move");
  const mode: ChallengeMode = engineReady ? chosenMode : "move";
  const [intended, setIntended] = useState<string[]>(draft?.intendedLine || []);
  const [editingLine, setEditingLine] = useState(false);
  // Anything beyond the question starts collapsed; the toggle summarises what is set.
  const [contextOpen, setContextOpen] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (editingLine && window.matchMedia("(max-width:819px)").matches)
      boardRef.current?.scrollIntoView({block:"start", behavior:"smooth"});
  }, [editingLine]);
  const m = useMemo(() => draft ? readGame(draft.game.pgn).moves[draft.plyIndex] : undefined, [draft]);
  if (!draft || !m)
    return (
      <Notice
        title="Pick a position first"
        href="/games"
        action="Find a game"
      />
    );
  const next = { ...draft, question, note, includeLink, challengeMode: mode, intendedLine: intended };
  const before = m.before;
  const line = lineFrom(before, intended, 12);
  const contextSummary = [note.trim() ? "Note" : "", intended.length ? "Intended line" : "", includeLink && draft.game.url ? "Original game" : ""].filter(Boolean).join(" · ");
  async function edit() {
    if(busy)return;
    setBusy(true);setError("");
    try {
      await save({ draft: next });
      router.push("/create/moment/" + next.game.id);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  async function create() {
    if (busy) return;
    setBusy(true);setError("");
    try {
      await save({ draft: next });
      // Real games may take time to analyze. Do not block the social loop.
      const legacy = !!(user && readIntent(user.id)?.target);
      const token = await publish(next, !legacy);
      router.replace("/create/share?token=" + token + (legacy ? "&legacy=1" : ""));
      if (!v1Mode) void analyzePosition(before)
        .then((positionEval) => act("attachEval", { challenge: token, positionEval }))
        .catch(() => {}); // Classic reveal still works if the engine is unavailable.
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <Flow
      board={
        <div ref={boardRef} className={editingLine ? undefined : "desktop-position"}>
          <div className="flex w-full items-stretch gap-1.5">
            <LiveEvalBar fen={editingLine ? line.moves.at(-1)?.after || m.before : m.before} orientation={m.color} />
            <div className="min-w-0 flex-1">
              <ChessBoard fen={editingLine ? line.moves.at(-1)?.after || m.before : m.before} orientation={m.color}
                interactive={editingLine && intended.length < 12 && !line.end}
                readOnly={!editingLine || intended.length >= 12 || !!line.end}
                onMoveSelect={move => setIntended(old => [...old, move.uci])} />
            </div>
          </div>
          {editingLine ? <div className="card card-info mt-2 space-y-2">
            <strong>Record your intended line</strong>
            <p className="sub">Play both sides. This stays hidden until friends submit.</p>
            <p className="font-mono text-sm break-words">{line.moves.map(x => x.san).join(" ") || "No moves yet"}</p>
            <div className="flex flex-wrap gap-2">
              <button className="chip" disabled={!intended.length} onClick={() => setIntended(old => old.slice(0, -1))}>Undo</button>
              {intended.length > 0 && <button className="chip" onClick={() => setIntended([])}>Clear</button>}
              <button className="chip" onClick={() => setEditingLine(false)}>Done</button>
            </div>
          </div> : <MoveMeta sideToMove={m.color} moveNumber={m.number} />}
        </div>
      }
      heading={
        <h1 className="title">
          Ask <em>something.</em>
        </h1>
      }
    >
      <div className="question-position-row">
        <div className="flex min-w-0 items-center gap-2">
          {!editingLine && <div className="mobile-only question-mini"><PositionThumbnail fen={m.before} orientation={m.color}/></div>}
          <span className="sub">Before <strong>{m.label}</strong>{!editingLine && <small className="mobile-only block">{m.color === "w" ? "White to move" : "Black to move"}</small>}</span>
        </div>
        <button className="chip" disabled={busy} onClick={edit}>Edit position</button>
      </div>
      <label>
        <span className="eyebrow">Question · {question.length}/80</span>
        <textarea
          className="field h-20 resize-none"
          maxLength={80}
          placeholder="What would you play?"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
      </label>
      <details className="question-ideas">
        <summary>Question ideas</summary>
        <div className="prompts flex flex-wrap gap-2">
          {[
            ...new Set([
              ...(draft.suggested ? [draft.suggested.question] : []),
              "What did I miss?",
              "Would you risk it?",
              "Can you defend this?",
              "What’s your plan?",
            ]),
          ].map((t) => (
            <button
              className="chip"
              aria-pressed={question === t}
              key={t}
              onClick={() => setQuestion(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </details>
      {v1Mode && <section className="space-y-2" aria-label="Challenge format">
        <p className="eyebrow">How should friends respond?</p>
        <div className="question-format">
          <button type="button" aria-pressed={mode === "move"} onClick={() => setMode("move")}>Find the move</button>
          {engineReady && <button type="button" aria-pressed={mode === "engine"} onClick={() => setMode("engine")}>Prove your idea</button>}
        </div>
        <p className="sub">{mode === "engine" ? "Up to three moves against Stockfish’s defense. No hints or takebacks; friends can stop early." : "One move, then compare."}</p>
        {!engineReady && chosenMode === "engine" && <p className="sub">Prove your idea is unavailable right now, so this will be a one-move challenge.</p>}
      </section>}
      <section className="reveal-more question-context" aria-label="Advanced options">
        <button type="button" className="question-context-toggle" aria-expanded={contextOpen} aria-controls="question-context-fields" onClick={() => setContextOpen(v => !v)}>
          <span className="min-w-0">
            <strong>Advanced options</strong>
            <small>{contextSummary || "Your thinking, intended line, original game"}</small>
          </span>
          <span aria-hidden="true">{contextOpen ? "−" : "+"}</span>
        </button>
        <div id="question-context-fields" hidden={!contextOpen} className="question-context-fields">
          <label>
            <span className="eyebrow">What were you thinking? Shown after they play · optional</span>
            <textarea
              className="field h-20 resize-none !text-sm"
              placeholder="I wanted to trade queens, but missed the knight jump…"
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {draft.suggested?.note && note !== draft.suggested.note && (
            <button
              className="chip self-start !text-left"
              onClick={() => setNote(draft.suggested!.note)}
            >
              Suggested: “{draft.suggested.note}”
            </button>
          )}
          {v1Mode && !editingLine && <div className="card space-y-2">
            <strong>Your intended continuation <span className="sub">· optional</span></strong>
            {intended.length > 0 && <p className="font-mono text-sm">{line.moves.map(x => x.san).join(" ")}</p>}
            <div className="flex gap-2 flex-wrap">
              <button className="chip" onClick={() => setEditingLine(true)}>{intended.length ? "Edit line" : "+ Record line"}</button>
              {intended.length > 0 && <button className="chip" onClick={() => setIntended([])}>Clear</button>}
            </div>
          </div>}
          {draft.game.url && (
            <label className="flex items-start gap-2 text-sm font-bold">
              <input
                className="mt-1 size-4 accent-ink"
                type="checkbox"
                checked={includeLink}
                onChange={(e) => setInclude(e.target.checked)}
              />
              Show the original game and player names after they play
            </label>
          )}
        </div>
      </section>
      <Feedback error={error} />
      <div className={"question-actions" + (editingLine ? " is-recording" : "")}>
        <Button disabled={busy} onClick={create}>
          {busy ? "Saving…" : <>Continue to sharing <span aria-hidden>→</span></>}
        </Button>
      </div>
    </Flow>
  );
}

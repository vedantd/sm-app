"use client";
import { TAGLINE } from "@/lib/copy";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Feedback, Flow, Notice } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { lineFrom } from "@/lib/engine";
import type { ChallengeMode } from "@/lib/mock-data";
import { readGame } from "@/lib/chess-utils";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { analyzePosition } from "@/lib/engine";

export default function QuestionPage() {
  const { draft, save, publish, act, features } = useApp(),
    router = useRouter();
  const engineReady = features?.engineChallenges !== false;
  const [question, setQuestion] = useState(draft?.question || "");
  const [note, setNote] = useState(draft?.note || "");
  const [includeLink, setInclude] = useState(draft?.includeLink ?? false);
  const [chosenMode, setMode] = useState<ChallengeMode>(draft?.challengeMode || "move");
  const mode: ChallengeMode = engineReady ? chosenMode : "move";
  const [intended, setIntended] = useState<string[]>(draft?.intendedLine || []);
  const [editingLine, setEditingLine] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (!draft)
    return (
      <Notice
        title="Pick a position first"
        href="/games"
        action="Find a game"
      />
    );
  const m = readGame(draft.game.pgn).moves[draft.plyIndex];
  const next = { ...draft, question, note, includeLink, challengeMode: mode, intendedLine: intended };
  const line = lineFrom(m.before, intended, 12);
  function edit() {
    try {
      save({ draft: next });
      router.push("/create/moment/" + next.game.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function create() {
    if (busy) return;
    setBusy(true);
    try {
      save({ draft: next });
      // Real games may take time to analyze. Do not block the social loop.
      const token = await publish(next);
      router.replace("/create/share?token=" + token);
      if (!v1Mode) void analyzePosition(m.before)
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
        <div ref={boardRef} className={preview ? "" : "desktop-position"}>
          <ChessBoard fen={editingLine && !preview ? line.moves.at(-1)?.after || m.before : m.before} orientation={m.color}
            interactive={editingLine && !preview && intended.length < 12 && !line.end}
            readOnly={!editingLine || preview || intended.length >= 12 || !!line.end}
            onMoveSelect={move => setIntended(old => [...old, move.uci])} />
          {editingLine && !preview ? <div className="card card-info mt-2 space-y-2">
            <strong>Record your intended line</strong>
            <p className="sub">Play both sides. This stays hidden until friends submit.</p>
            <p className="font-mono text-sm break-words">{line.moves.map(x => x.san).join(" ") || "No moves yet"}</p>
            <div className="flex gap-2"><button className="chip" disabled={!intended.length} onClick={() => setIntended(old => old.slice(0, -1))}>Undo</button><button className="chip" onClick={() => setEditingLine(false)}>Done</button></div>
          </div> : <MoveMeta sideToMove={m.color} moveNumber={m.number} />}
        </div>
      }
      heading={
        preview ? (
          <>
            <p className="eyebrow">Friend’s view · Preview</p>
            <h1 className="text-3xl font-extrabold leading-tight">
              {question.trim() || "What would you play?"}
            </h1>
          </>
        ) : (
          <h1 className="title">
            Ask <em>something.</em>
          </h1>
        )
      }
    >
      {preview ? (
        <p className="sub">{mode === "engine" ? "Find a move and continue against strong defense." : TAGLINE}</p>
      ) : (
        <>
          <div className="card card-info flex items-center justify-between">
            <div>
              <p className="eyebrow">{draft.game.side} to move</p>
              <strong>Before {m.label}</strong>
            </div>
            <button className="chip" onClick={edit}>
              Edit position
            </button>
          </div>
          {v1Mode && <section className="space-y-2" aria-label="Challenge format">
            <p className="eyebrow">How should friends respond?</p>
            <button type="button" className={"card w-full text-left " + (mode === "move" ? "!bg-lime" : "")} aria-pressed={mode === "move"} onClick={() => setMode("move")}>
              <strong>Find the move</strong><p className="sub">One move, then compare.</p>
            </button>
            {engineReady && <button type="button" className={"card w-full text-left " + (mode === "engine" ? "!bg-lime" : "")} aria-pressed={mode === "engine"} onClick={() => setMode("engine")}>
              <strong>Prove your idea</strong><p className="sub">Up to three moves against Stockfish’s defense. Stop early if you like.</p>
            </button>}
            {mode === "engine" && <p className="sub">No hints, engine scores or takebacks during the challenge.</p>}
            {!engineReady && chosenMode === "engine" && <p className="sub">Prove your idea is unavailable right now, so this will be a one-move challenge.</p>}
          </section>}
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
          {v1Mode && <div className="card space-y-2">
            <strong>Your intended continuation <span className="sub">· optional</span></strong>
            {intended.length > 0 && <p className="font-mono text-sm">{line.moves.map(x => x.san).join(" ")}</p>}
            <div className="flex gap-2 flex-wrap"><button className="chip" onClick={() => {setEditingLine(v => !v); if (!editingLine && window.matchMedia("(max-width:899px)").matches) boardRef.current?.scrollIntoView({block:"start",behavior:"smooth"});}}>{editingLine ? "Done editing" : intended.length ? "Edit line" : "+ Record line"}</button>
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
        </>
      )}
      <Feedback error={error} />
      <div className="question-actions flex flex-col gap-4">
        <Button variant="secondary" onClick={() => setPreview(!preview)}>
          {preview ? "Edit question" : "Preview"}
        </Button>
        <Button disabled={busy} onClick={create}>
          {busy ? "Saving…" : <>Continue <span aria-hidden>→</span></>}
        </Button>
      </div>
      <p className="sub text-center">Next, choose friends or a group, or share a link.</p>
    </Flow>
  );
}

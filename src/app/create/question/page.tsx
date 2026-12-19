"use client";
import { TAGLINE } from "@/lib/copy";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Feedback, Flow, Notice } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { readGame } from "@/lib/chess-utils";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { analyzePosition } from "@/lib/engine";

export default function QuestionPage() {
  const { draft, save, publish, act } = useApp(),
    router = useRouter();
  const [question, setQuestion] = useState(draft?.question || "");
  const [note, setNote] = useState(draft?.note || "");
  const [includeLink, setInclude] = useState(draft?.includeLink ?? false);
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
  const next = { ...draft, question, note, includeLink };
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
        <div className={preview ? "" : "desktop-position"}>
          <ChessBoard fen={m.before} orientation={m.color} />
          <MoveMeta sideToMove={m.color} moveNumber={m.number} />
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
        <p className="sub">{TAGLINE}</p>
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

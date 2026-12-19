"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Square } from "chess.js";
import { Button } from "@/components/Button";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { BoardLayout, Feedback } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import type { ChallengeView } from "@/lib/social-types";
import { v1Mode } from "@/lib/api/compat";
import { warmEngine } from "@/lib/engine";

export default function PlayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <ChallengeAccess id={id} play>
      {(challenge) => <Play key={id} challenge={challenge} />}
    </ChallengeAccess>
  );
}
function Play({ challenge }: { challenge: ChallengeView }) {
  const { lockMove } = useApp(),
    router = useRouter();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [move, setMove] = useState<{
    from: Square;
    to: Square;
    san: string;
    uci: string;
    fen: string;
  } | null>(null);
  // V1 grades on the reveal in this browser; load the engine while they think.
  useEffect(() => {
    if (v1Mode) warmEngine();
  }, []);
  async function onLock() {
    if (busy || !move) return;
    setBusy(true);
    try {
      await lockMove(challenge.token, move.uci);
      router.replace("/reveal/" + challenge.token);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  const hint = move
    ? "Once you lock it in, your move is shared with " +
      (challenge.audience || "the sender") +
      "."
    : "Select a piece, then its destination.";
  return (
    <PhoneShell className="wide">
      <TopBar
        left={
          <IconButton label="Back" href={`/c/${challenge.token}`}>
            ←
          </IconButton>
        }
        center={<Logo />}
        right={
          <IconButton label="Close" href="/inbox">
            ✕
          </IconButton>
        }
      />
      <BoardLayout
        heading={
          <>
            <div className="flex items-center gap-2 px-1">
              <Rook color="violet" size={28} />
              <p className="font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/70">
                @{challenge.creator} · ONE MOVE · {challenge.audience}
              </p>
            </div>
            <h1 className="px-1 text-[28px] font-extrabold leading-tight text-ink">
              {challenge.question}
            </h1>
          </>
        }
        board={
          <ChessBoard
            fen={move?.fen || challenge.fen}
            orientation={challenge.sideToMove}
            interactive={!move}
            highlightLast={move ?? undefined}
            onMoveSelect={setMove}
          />
        }
      >
        {challenge.sourceUnverified && (
          <p className="sub">Shared from a user-provided game record.</p>
        )}
        <MoveMeta
          sideToMove={challenge.sideToMove}
          moveNumber={challenge.moveNumber}
        />

        {move && (
          <div className="flex items-center justify-between rounded-2xl border-[2.5px] border-ink bg-white px-4 py-3 animate-pop">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[0.14em] text-ink/55">
                YOUR MOVE
              </p>
              <p className="text-lg font-extrabold">
                {move.san.replace(/[+#]$/, "")}
              </p>
            </div>
            <button
              type="button"
              className="text-sm font-bold underline"
              disabled={busy}
              onClick={() => {
                setMove(null);
                setError("");
              }}
            >
              Change
            </button>
          </div>
        )}

        <div className="foot">
          <Feedback error={error} />
          <Button onClick={onLock} disabled={!move || busy}>
            {busy ? "Locking…" : error ? "Retry submission" : "Lock in move"}
            <LockIcon />
          </Button>
          <p className="text-center text-[13px] font-semibold text-ink/55">
            {hint}
            {(challenge.graded || v1Mode) && " Engine-graded after you play."}
          </p>
        </div>
      </BoardLayout>
    </PhoneShell>
  );
}

function LockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect
        x="3"
        y="7"
        width="10"
        height="7"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M5 7V5a3 3 0 0 1 6 0v2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

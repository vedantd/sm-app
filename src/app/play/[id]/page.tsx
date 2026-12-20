"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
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
import { clearPending, readPending, restoreMove, savePending, type PickedMove } from "@/lib/pending-move";
import { trackShare } from "@/lib/share-events";
import { InAppNotice } from "@/components/InAppNotice";

export default function PlayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <ChallengeAccess key={id} id={id} play>
      {(challenge) => <Play key={id} challenge={challenge} />}
    </ChallengeAccess>
  );
}
function Play({ challenge }: { challenge: ChallengeView }) {
  const { lockMove, user, needsName } = useApp(),
    router = useRouter();
  const token = challenge.token;
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  // A move picked before sign-in comes back through ?move= (survives OAuth and a hop to another browser) or this device.
  const [restored] = useState(() =>
    restoreMove(challenge.fen, new URLSearchParams(location.search).get("move") ?? readPending(token)),
  );
  const [move, setMove] = useState<PickedMove | null>(restored ?? null);
  const [pickReported, setPickReported] = useState(false);
  function onPick(picked: PickedMove) {
    setMove(picked);
    if (!pickReported && challenge.audience === "Public link") {
      setPickReported(true);
      trackShare(token, "pick");
    }
  }
  // V1 grades on the reveal in this browser; load the engine while they think.
  useEffect(() => {
    if (v1Mode) warmEngine();
  }, []);
  function change() {
    setMove(null);
    setError("");
    clearPending(token);
  }
  async function onLock() {
    if (busy || !move) return;
    if (!user) {
      savePending(token, move.uci);
      if (challenge.audience === "Public link") trackShare(token, "signin");
      const next = "/play/" + token + "?move=" + move.uci;
      router.push((needsName ? "/username?next=" : "/sign-in?next=") + encodeURIComponent(next));
      return;
    }
    setBusy(true);
    try {
      await lockMove(token, move.uci);
      clearPending(token);
      router.replace("/reveal/" + token);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  const san = move?.san.replace(/[+#]$/, "");
  const hint = !move
    ? "Select a piece, then its destination."
    : !user
      ? "Sign in to lock it in. Your move stays hidden until then."
      : restored && move === restored
        ? "You picked this before signing in. Lock it in, or change it."
        : "Once you lock it in, your move is shared with " + (challenge.audience || "the sender") + ".";
  return (
    <PhoneShell className="wide">
      <TopBar
        left={
          <IconButton label="Back" href={(challenge.audience === "Public link" ? "/c/" : "/inbox/position/") + challenge.token}>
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
            onMoveSelect={onPick}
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
              onClick={change}
            >
              Change
            </button>
          </div>
        )}

        <div className="foot">
          {!user && move && (
            <InAppNotice url={location.origin + "/play/" + token + "?move=" + move.uci} />
          )}
          <Feedback error={error} />
          <Button onClick={onLock} disabled={!move || busy}>
            {busy
              ? "Locking…"
              : error
                ? "Retry submission"
                : !move
                  ? "Lock in move"
                  : user
                    ? "Lock in " + san
                    : "Sign in to lock in " + san}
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

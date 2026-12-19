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
import { useChallenge } from "@/lib/use-challenge";

export default function PlayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const challenge = useChallenge(id);
  const { user, getAttempt, lockMove } = useApp();
  const router = useRouter();
  const [move, setMove] = useState<{
    from: Square;
    to: Square;
    san: string;
    uci: string;
  } | null>(null);

  useEffect(() => {
    if (!challenge) return;
    if (!user?.signedIn) {
      router.replace(`/sign-in?next=/play/${challenge.token}`);
      return;
    }
    const existing = getAttempt(challenge.id);
    if (existing) {
      router.replace(`/reveal/${challenge.token}`);
    }
  }, [challenge, user, getAttempt, router]);

  if (!challenge) {
    return (
      <PhoneShell>
        <div className="flex flex-1 items-center justify-center px-6">
          Challenge not found.
        </div>
      </PhoneShell>
    );
  }

  const hint = !move
    ? "Tap a piece, then its destination."
    : move.from
      ? `Once you lock it in, that’s your move.`
      : "";

  function onLock() {
    if (!move || !challenge) return;
    lockMove(challenge.id, move.san, move.uci, challenge.answerSan);
    router.push(`/reveal/${challenge.token}`);
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href={`/c/${challenge.token}`}>
            ←
          </IconButton>
        }
        center={<Logo />}
        right={
          <IconButton label="Close" href="/">
            ✕
          </IconButton>
        }
      />
      <div className="flex flex-1 flex-col px-4 pb-6">
        <div className="mb-3 flex items-center gap-2 px-1">
          <Rook color="violet" size={28} />
          <p className="font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/70">
            {challenge.label}
          </p>
        </div>
        <h1 className="mb-4 px-1 text-[28px] font-extrabold leading-tight text-ink">
          {challenge.question}
        </h1>

        <ChessBoard
          fen={challenge.fen}
          interactive
          selectedMove={move}
          onMoveSelect={setMove}
        />
        <MoveMeta sideToMove={challenge.sideToMove} moveNumber={challenge.moveNumber} />

        {move && (
          <div className="mt-4 flex items-center justify-between rounded-2xl border-[2.5px] border-ink bg-white px-4 py-3 animate-pop">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[0.14em] text-ink/55">
                YOUR MOVE
              </p>
              <p className="text-lg font-extrabold">{move.san}</p>
            </div>
            <button
              type="button"
              className="text-sm font-bold underline"
              onClick={() => setMove(null)}
            >
              Change
            </button>
          </div>
        )}

        <div className="mt-auto space-y-2 pt-5">
          <Button onClick={onLock} disabled={!move}>
            Lock in move
            <LockIcon />
          </Button>
          <p className="text-center text-[13px] font-semibold text-ink/55">{hint}</p>
        </div>
      </div>
    </PhoneShell>
  );
}

function LockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M5 7V5a3 3 0 0 1 6 0v2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

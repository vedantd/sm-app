"use client";

import { use } from "react";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { Sparkle } from "@/components/Sparkles";
import { Unavailable } from "@/components/ChallengeAccess";
import { useChallenge } from "@/lib/use-challenge";

export default function InvitationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { challenge, owner, attempt, problem, user } = useChallenge(id);
  if (!challenge || (problem && !owner))
    return <Unavailable problem={problem} />;
  const action = owner
    ? "See results"
    : attempt
      ? "See your move"
      : "Play your move";
  const path = owner
    ? "/responses/" + (challenge.canonicalId || id)
    : attempt
      ? "/reveal/" + id
      : user
        ? "/play/" + id
        : "/sign-in?next=" + encodeURIComponent("/play/" + id);
  const kicker =
    owner || attempt
      ? null
      : challenge.audience === "Personal chat"
        ? "@" + challenge.creator + " sent you a position"
        : challenge.audience && challenge.audience !== "Private link"
          ? "@" + challenge.creator + " sent this to " + challenge.audience
          : null;
  return (
    <PhoneShell bg="lime">
      <TopBar center={<Logo />} />
      <div className="flex flex-1 flex-col items-center px-5 pb-8 pt-4">
        {kicker && (
          <p className="mt-1 max-w-full truncate rounded-full border-2 border-ink bg-cream px-3 py-1 text-[13px] font-extrabold text-ink shadow-hard-sm animate-pop">
            {kicker}
          </p>
        )}
        <div className="relative mb-1 mt-2 flex items-center justify-center">
          <Sparkle className="absolute -left-7 -top-1" size={14} />
          <h1 className="rotate-[-3deg] text-center font-display text-[40px] font-extrabold leading-[0.95] tracking-tight text-ink">
            Your move.
          </h1>
          <Sparkle className="absolute -right-6 top-3" size={11} />
        </div>

        <div className="mt-3 w-full max-w-[380px] animate-pop">
          <ChessBoard fen={challenge.fen} orientation={challenge.sideToMove} />
          <MoveMeta sideToMove={challenge.sideToMove} moveNumber={challenge.moveNumber} />
        </div>

        <div className="mt-3 w-full max-w-[380px] rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-3 shadow-hard-sm">
          <p className="truncate font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/70">
            @{challenge.creator}
            {challenge.audience && challenge.audience !== "Personal chat" ? " · " + challenge.audience : ""}
          </p>
          <p className="text-[18px] font-extrabold text-ink">{challenge.question}</p>
        </div>

        <div className="mt-auto w-full max-w-[380px] space-y-3 pt-5">
          <Button href={path}>
            {action} <span aria-hidden>→</span>
          </Button>
          <p className="text-center text-[13px] font-bold text-ink">
            One move. No takebacks.
          </p>
        </div>
      </div>
    </PhoneShell>
  );
}

"use client";

import { use } from "react";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { CrownMark, Sparkle } from "@/components/Sparkles";
import { useApp } from "@/lib/store";
import { Unavailable } from "@/components/ChallengeAccess";
import { useChallenge } from "@/lib/use-challenge";

export default function InvitationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { signOut, demo } = useApp();
  const { challenge, owner, attempt, problem, user } = useChallenge(id);
  if (!challenge || (problem && !owner))
    return <Unavailable problem={problem} />;
  const action = owner
    ? "View replies"
    : attempt
      ? "View your move"
      : "Accept challenge";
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
        ? "@" + challenge.creator + " challenges you"
        : challenge.audience && challenge.audience !== "Private link"
          ? "@" + challenge.creator + " challenged " + challenge.audience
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
        <div className="relative mb-2 mt-2 flex items-center justify-center">
          <Sparkle className="absolute -left-8 -top-2" size={16} />
          <Sparkle className="absolute -right-6 top-4" size={12} />
          <h1 className="rotate-[-3deg] text-center font-display text-[52px] font-extrabold leading-[0.95] tracking-tight text-ink">
            {id === "maya32" ? "Free queen?" : "Your move."}
          </h1>
          <Sparkle className="absolute -bottom-1 left-1/2" size={10} />
        </div>

        <div className="relative my-8 flex w-full items-center justify-center">
          <div className="checker-band absolute inset-x-[-1.25rem] top-1/2 h-10 -translate-y-1/2 border-y-[3px] border-ink" />
          <div className="relative z-10 grid h-44 w-44 place-items-center rounded-full border-[3px] border-ink bg-violet shadow-hard animate-float">
            <CrownMark size={96} />
            <Sparkle className="absolute right-6 top-8 text-white" size={12} />
            <Sparkle className="absolute bottom-10 left-8" size={10} />
          </div>
        </div>

        <div className="mb-8 flex w-full items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-3 shadow-hard-sm animate-pop">
          <Rook color="violet" size={44} />
          <div>
            <p className="font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/70">
              {challenge.creator} · MOVE {challenge.moveNumber} ·{" "}
              {challenge.audience}
            </p>
            <p className="text-[18px] font-extrabold text-ink">
              {challenge.question}
            </p>
          </div>
        </div>

        <div className="mt-auto pt-6 w-full space-y-3">
          <Button href={path}>
            {action}
            <span aria-hidden className="text-lime">
              ↗
            </span>
          </Button>
          <p className="text-center text-[13px] font-bold text-ink">
            One move. No engine. No retries.
          </p>
          {owner && demo && (
            <button
              className="w-full py-2 text-sm font-bold underline"
              onClick={() => {
                void signOut();
              }}
            >
              Switch player in this tab
            </button>
          )}
        </div>
      </div>
    </PhoneShell>
  );
}

"use client";

import { use } from "react";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { Sparkle } from "@/components/Sparkles";
import { useApp } from "@/lib/store";
import { useChallenge } from "@/lib/use-challenge";

export default function RevealPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const challenge = useChallenge(id);
  const { user, getAttempt } = useApp();

  if (!challenge) {
    return (
      <PhoneShell bg="sunburst">
        <div className="flex flex-1 items-center justify-center">Not found</div>
      </PhoneShell>
    );
  }

  const attempt = getAttempt(challenge.id);
  const yourMove = attempt?.san ?? challenge.answerSan;
  const same =
    attempt?.same ??
    yourMove.replace(/[+#]/g, "") === challenge.answerSan.replace(/[+#]/g, "");

  return (
    <PhoneShell bg="sunburst">
      <TopBar
        center={<Logo />}
        right={
          <IconButton label="Close" href="/">
            ✕
          </IconButton>
        }
      />
      <div className="flex flex-1 flex-col items-center px-5 pb-8 pt-4">
        <p className="mb-6 font-mono text-[12px] font-semibold tracking-[0.14em] text-ink/70">
          YOU &amp; {challenge.creator.toUpperCase()}
        </p>

        <div className="relative mb-6 flex items-end justify-center gap-2">
          <Sparkle className="absolute -left-4 top-2" size={14} />
          <Sparkle className="absolute -right-2 top-6" size={10} />
          <div className="flex flex-col items-center animate-pop">
            <Rook color="lime" size={96} eyes="happy" className="animate-float" />
            <span className="mt-2 rounded-full bg-ink px-3 py-1 text-[11px] font-bold text-white">
              YOU
            </span>
          </div>
          <div className="flex flex-col items-center animate-pop" style={{ animationDelay: "60ms" }}>
            <Rook color="violet" size={96} eyes="happy" className="animate-float" />
            <span className="mt-2 rounded-full bg-ink px-3 py-1 text-[11px] font-bold text-white">
              {challenge.creator.toUpperCase()}
            </span>
          </div>
        </div>

        <h1 className="text-center font-display text-[44px] font-extrabold italic leading-none text-ink">
          {same ? "Same move." : "Different."}
        </h1>
        <p className="mt-3 max-w-[280px] text-center text-[16px] font-semibold text-ink">
          {same ? challenge.revealCopySame : challenge.revealCopyDiff}
        </p>

        <div className="mt-6 inline-flex items-center gap-2 rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-2.5 shadow-hard-sm">
          <Rook color="violet" size={28} />
          <span className="font-mono text-lg font-bold">{yourMove}</span>
          {!same && (
            <>
              <span className="text-ink/30">·</span>
              <span className="font-mono text-lg font-bold text-ink/55">
                {challenge.answerSan}
              </span>
            </>
          )}
        </div>

        <div className="mt-auto w-full space-y-3 pt-10">
          <Button href={`/ending/${challenge.token}`}>
            See how it ended
            <span aria-hidden>→</span>
          </Button>
          <Button href="/create/find" variant="ghost" className="!py-2">
            ↩ Send one back
          </Button>
        </div>
        {!user?.signedIn && (
          <p className="mt-2 text-center text-xs text-ink/50">Demo reveal (mock attempt)</p>
        )}
      </div>
    </PhoneShell>
  );
}

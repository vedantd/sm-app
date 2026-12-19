"use client";

import { use } from "react";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";

export default function InboxRepliesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { inbox, created, draft } = useApp();
  const item = inbox.find((i) => i.id === id);
  const challenge =
    created.find((c) => c.id === item?.challengeId) ||
    created[0] ||
    null;

  const question = item?.question || challenge?.question || "Would you risk it?";
  const answer = challenge?.answerSan || draft?.answerSan || "Nxe5";
  const moveLabel = item?.meta || `YOUR MOVE / ${answer.toUpperCase()}`;

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href="/inbox">
            ←
          </IconButton>
        }
        center={<Logo size="sm" />}
      />
      <div className="flex flex-1 flex-col px-5 pb-8 pt-2">
        <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/55">
          REPLIES
        </p>
        <h1 className="mt-1 text-[32px] font-extrabold leading-tight">{question}</h1>
        <p className="mt-2 font-mono text-[11px] font-semibold tracking-[0.1em] text-ink/55">
          {moveLabel}
        </p>

        <div className="mt-5 inline-flex w-fit items-center gap-2 rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-2 shadow-hard-sm">
          <Rook color="lime" size={28} />
          <span className="font-mono text-lg font-bold">{answer}</span>
        </div>

        <div className="mt-6 space-y-3">
          <div className="rounded-2xl border-[2.5px] border-ink bg-lime px-4 py-4 shadow-hard-sm">
            <div className="flex items-center gap-2">
              <Rook color="violet" size={32} />
              <div>
                <p className="text-[15px] font-extrabold">You &amp; Maya</p>
                <p className="font-mono text-[11px] font-semibold tracking-[0.12em]">
                  SAME MOVE
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border-[2.5px] border-ink bg-white px-4 py-4 shadow-hard-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Rook color="coral" size={32} />
                <p className="text-[15px] font-extrabold">Leo</p>
              </div>
              <span className="font-mono text-base font-bold">O-O</span>
            </div>
            <p className="mt-2 text-[13px] font-medium text-ink/65">
              Leo castled. Maya took the pawn, too.
            </p>
          </div>
        </div>

        <div className="mt-auto space-y-3 pt-8">
          <Button href="/create/share">Share with more friends</Button>
          <Button href="/games" variant="ghost" className="!py-2">
            Pick another game
          </Button>
        </div>
      </div>
    </PhoneShell>
  );
}

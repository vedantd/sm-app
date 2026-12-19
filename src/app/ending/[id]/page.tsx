"use client";

import { Suspense, use } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/Button";
import { ChessBoard } from "@/components/ChessBoard";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { useChallenge } from "@/lib/use-challenge";

function EndingInner({ id }: { id: string }) {
  const challenge = useChallenge(id);
  const params = useSearchParams();
  const line = params.get("line");

  if (!challenge) {
    return (
      <PhoneShell>
        <div className="flex flex-1 items-center justify-center">Not found</div>
      </PhoneShell>
    );
  }

  const showLeo = line === "leo";
  const title = showLeo ? "Leo’s move." : `${challenge.creator}’s game.`;
  const body = showLeo
    ? "The rook goes straight to e8. Checkmate."
    : "She took the queen. Black had mate in one.";
  const badge = showLeo ? "CHECKMATE 32.Re8#" : `${challenge.endingLabel} ${challenge.endingMoves}`;
  const fen = showLeo
    ? "4R1k1/5ppp/8/3r4/8/8/1q3PPP/6K1 b - - 1 32"
    : challenge.endingFen;

  return (
    <PhoneShell>
      <TopBar
        center={<Logo />}
        right={
          <IconButton label="Close" href="/">
            ✕
          </IconButton>
        }
      />
      <div className="flex flex-1 flex-col px-4 pb-6">
        <h1 className="px-1 font-display text-[36px] font-extrabold italic leading-tight text-ink">
          {title}
        </h1>
        <p className="mb-4 mt-2 px-1 text-[15px] font-medium text-ink/70">{body}</p>

        <ChessBoard
          fen={fen}
          highlightLast={
            showLeo ? { from: "e2", to: "e8" } : { from: "e2", to: "b2" }
          }
        />

        <div className="mt-4 rounded-2xl border-[2.5px] border-ink bg-violet-soft px-4 py-3 text-center font-mono text-[13px] font-bold shadow-hard-sm">
          {badge}
        </div>

        <div className="mt-4 flex gap-2">
          <a
            href={`/ending/${challenge.token}`}
            className={`flex-1 rounded-full border-2 border-ink px-3 py-2 text-center text-[13px] font-bold ${
              !showLeo ? "bg-lime" : "bg-white"
            }`}
          >
            {challenge.creator} {challenge.answerSan}
          </a>
          <a
            href={`/ending/${challenge.token}?line=leo`}
            className={`flex-1 rounded-full border-2 border-ink px-3 py-2 text-center text-[13px] font-bold ${
              showLeo ? "bg-lime" : "bg-white"
            }`}
          >
            Leo’s line
          </a>
        </div>

        <div className="mt-auto pt-6">
          <Button href="/create/find">
            Send one back
            <span aria-hidden>↗</span>
          </Button>
        </div>
      </div>
    </PhoneShell>
  );
}

export default function EndingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <Suspense
      fallback={
        <PhoneShell>
          <div className="flex flex-1 items-center justify-center">Loading…</div>
        </PhoneShell>
      }
    >
      <EndingInner id={id} />
    </Suspense>
  );
}

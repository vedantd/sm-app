"use client";

import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { allPlyMoments, replayToPly } from "@/lib/chess-utils";
import { mockGames, samplePgn } from "@/lib/mock-data";
import { useApp } from "@/lib/store";

export default function PickMomentPage({
  params,
}: {
  params: Promise<{ gameId: string }>;
}) {
  const { gameId } = use(params);
  const router = useRouter();
  const { draft, setDraft, user, signIn } = useApp();

  const game = mockGames.find((g) => g.id === gameId);
  const pgn =
    gameId === "pgn-paste" ? draft?.pgn || samplePgn : game?.pgn || samplePgn;
  const opponent =
    gameId === "pgn-paste" ? draft?.opponent || "nightowl" : game?.opponent || "nightowl";
  const timeControl = game?.timeControl || "5 min";

  const moments = useMemo(() => allPlyMoments(pgn), [pgn]);
  const whiteMoments = moments.filter((m) => m.color === "w");
  const defaultIndex = whiteMoments[1]?.index ?? moments[0]?.index ?? 0;
  const [plyIndex, setPlyIndex] = useState(defaultIndex);

  const snapshot = useMemo(() => replayToPly(pgn, plyIndex), [pgn, plyIndex]);

  function usePosition() {
    if (!snapshot) return;
    if (!user?.signedIn) signIn("vedant");
    const token = Math.random().toString(36).slice(2, 6);
    setDraft({
      gameId,
      opponent,
      plyIndex,
      fen: snapshot.fen,
      answerSan: snapshot.answerSan,
      moveNumber: snapshot.moveNumber,
      sideToMove: snapshot.sideToMove,
      question: draft?.question || "",
      token,
      pgn,
    });
    router.push("/create/question");
  }

  if (!snapshot) {
    return (
      <PhoneShell>
        <div className="flex flex-1 items-center justify-center px-6">
          Couldn’t load this game.
        </div>
      </PhoneShell>
    );
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href="/games">
            ←
          </IconButton>
        }
        center={<Logo size="sm" />}
      />
      <div className="flex flex-1 flex-col px-4 pb-6">
        <p className="px-1 font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/60">
          YOU VS {opponent.toUpperCase()} · {timeControl.replace(" ", "")}
        </p>
        <h1 className="mb-3 px-1 font-display text-[34px] font-extrabold italic leading-tight">
          Pick a moment
        </h1>

        <ChessBoard fen={snapshot.fen} />
        <MoveMeta sideToMove={snapshot.sideToMove} moveNumber={snapshot.moveNumber} />

        <div className="mt-4">
          <p className="mb-2 font-mono text-[10px] font-semibold tracking-[0.14em] text-ink/55">
            YOUR MOVES · {snapshot.sideToMove === "w" ? "White" : "Black"}
          </p>
          <div className="flex flex-wrap gap-2">
            {whiteMoments.map((m) => (
              <button
                key={m.index}
                type="button"
                onClick={() => setPlyIndex(m.index)}
                className={`rounded-full border-2 border-ink px-3 py-1.5 text-[13px] font-bold transition ${
                  plyIndex === m.index ? "bg-lime shadow-hard-sm" : "bg-white"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-4 px-1 text-[14px] font-medium leading-snug text-ink/65">
          Friends see the board just before you played{" "}
          <span className="font-extrabold text-ink">{snapshot.answerSan}</span>.
        </p>

        <div className="mt-auto pt-5">
          <Button onClick={usePosition}>Use this position</Button>
        </div>
      </div>
    </PhoneShell>
  );
}

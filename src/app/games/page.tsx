"use client";

import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { mockGames } from "@/lib/mock-data";
import { useApp } from "@/lib/store";

const resultTone = {
  WON: "bg-lime",
  LOST: "bg-coral",
  DRAW: "bg-violet-soft",
} as const;

export default function GamesPage() {
  const { user } = useApp();
  const handle = user?.chesscom || "vedant64";
  const lichess = user?.lichess;

  return (
    <PhoneShell>
      <div className="flex items-center justify-between px-4 py-2">
        <Logo size="sm" />
        <Link href="/profile" aria-label="Profile">
          <Rook color="lime" size={32} />
        </Link>
      </div>

      <div className="flex flex-1 flex-col px-5 pb-4">
        <h1 className="text-[42px] font-extrabold leading-none tracking-tight text-ink">
          Your{" "}
          <span className="font-display italic font-bold">games.</span>
        </h1>
        <p className="mt-2 text-[14px] font-medium text-ink/60">
          Pick a finished game to share a moment.
        </p>

        <div className="mt-5 flex items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-violet px-4 py-3 shadow-hard-sm">
          <Rook color="lime" size={48} />
          <div className="flex-1">
            <p className="font-mono text-[10px] font-semibold tracking-[0.14em] text-ink/70">
              CHESS.COM
            </p>
            <p className="text-xl font-extrabold">{handle}</p>
          </div>
          <Link
            href="/create/find"
            className="grid h-10 w-10 place-items-center rounded-full border-2 border-ink bg-cream"
            aria-label="Refresh games"
          >
            ↻
          </Link>
        </div>

        {lichess && (
          <div className="mt-3 flex items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-3">
            <Rook color="violet" size={36} />
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[0.14em] text-ink/70">
                LICHESS
              </p>
              <p className="text-lg font-extrabold">{lichess}</p>
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between">
          <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/55">
            RECENT GAMES
          </p>
          <Link href="/create/pgn" className="text-[14px] font-extrabold">
            + Add PGN
          </Link>
        </div>

        <ul className="mt-2 divide-y divide-ink/10">
          {mockGames.map((game) => (
            <li key={game.id}>
              <Link
                href={`/create/moment/${game.id}`}
                className="flex items-center gap-3 py-3.5 active:opacity-80"
              >
                <span
                  className={`grid h-11 w-11 place-items-center rounded-xl border-2 border-ink text-lg ${
                    game.side === "white" ? "bg-white" : "bg-ink text-cream"
                  }`}
                >
                  ♘
                </span>
                <div className="flex-1">
                  <p className="text-[16px] font-extrabold">{game.opponent}</p>
                  <p className="text-[13px] font-medium text-ink/55">
                    {game.timeControl} · {game.playedAgo}
                  </p>
                </div>
                <span
                  className={`rounded-full border border-ink/20 px-2.5 py-1 text-[11px] font-extrabold ${resultTone[game.result]}`}
                >
                  {game.result}
                </span>
                <span className="text-ink/40">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <BottomNav />
    </PhoneShell>
  );
}

"use client";

import { useEffect } from "react";
import { Button } from "@/components/Button";
import { Piece } from "@/components/Piece";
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
  const { games, user, sent } = useApp();
  const newMoves = sent.reduce(
    (n, c) => n + c.replies.filter((r) => !r.read).length,
    0,
  );
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const circle = params.get("circle"),
      friend = params.get("friend");
    if (circle || friend)
      sessionStorage.setItem(
        "samemove-share-target",
        circle ? "circle:" + circle : "friend:" + friend,
      );
  }, [user?.id]);
  return (
    <PhoneShell className="wide">
      <div className="mobile-only flex items-center justify-between px-4 py-2">
        <Logo size="sm" />
        <Link href="/profile" aria-label="Profile">
          <Rook color="lime" size={32} />
        </Link>
      </div>

      <main className="dashboard games-layout px-5 pb-4">
        <section>
          <h1 className="text-[42px] font-extrabold leading-none tracking-tight text-ink">
            Your <span className="font-display italic font-bold">games.</span>
          </h1>
          <p className="mt-2 text-[14px] font-medium text-ink/60">
            Pick a finished game to share a moment.
          </p>

          <div className="mt-5 space-y-3">
            <Button href="/create/link" variant="lime">
              Paste game link ↗
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Link href="/create/find" className="chip">
                Find by player
              </Link>
              <Link href="/create/pgn" className="chip">
                Paste PGN
              </Link>
            </div>
          </div>
          <Link href="/inbox/moments" className="results-inbox-shortcut">
            <span className="result-shortcut-icon" aria-hidden>
              ♟
            </span>{" "}
            Sent positions{" "}
            <span className="result-shortcut-count">
              {newMoves
                ? newMoves + (newMoves === 1 ? " new move" : " new moves")
                : "Track replies"}
            </span>
            <span aria-hidden>›</span>
          </Link>
        </section>
        <section className="game-list">
          <div className="flex items-center justify-between">
            <p className="eyebrow">
              {games.length ? "Recent imports" : "Try a sample game"}
            </p>
            {games.length > 0 && (
              <Link href="/create/find" className="text-sm font-bold">
                Refresh ↻
              </Link>
            )}
          </div>

          <ul className="mt-2 divide-y divide-ink/10">
            {(games.length ? games : mockGames).map((game) => (
              <li key={game.id}>
                <Link
                  href={`/create/moment/${game.id}`}
                  className="flex items-center gap-3 py-3.5 transition hover:bg-violet-soft/40 active:opacity-80"
                >
                  <span
                    className={`grid h-11 w-11 place-items-center rounded-xl border-2 border-ink text-lg ${
                      game.side === "white" ? "bg-white" : "bg-ink text-cream"
                    }`}
                  >
                    <span className="size-8">
                      <Piece
                        type="n"
                        color={game.side === "white" ? "b" : "w"}
                      />
                    </span>
                  </span>
                  <div className="flex-1">
                    <p className="text-[16px] font-extrabold">
                      {game.opponent}
                    </p>
                    <p className="text-[13px] font-medium text-ink/55">
                      {game.timeControl} · {game.playedAgo} · {game.side}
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
        </section>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

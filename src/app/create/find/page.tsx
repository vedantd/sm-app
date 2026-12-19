"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { useApp } from "@/lib/store";

export default function FindGamesPage() {
  const router = useRouter();
  const { user, connectChesscom, signIn } = useApp();
  const [username, setUsername] = useState(user?.chesscom || "vedant64");

  function findGames() {
    if (!user?.signedIn) signIn(user?.handle || "vedant");
    connectChesscom(username.trim() || "vedant64");
    router.push("/games");
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href="/">
            ←
          </IconButton>
        }
        center={<Logo />}
      />
      <div className="flex flex-1 flex-col px-5 pb-8 pt-4">
        <h1 className="text-[44px] font-extrabold leading-[0.95] tracking-tight text-ink">
          Your turn{" "}
          <span className="font-display italic font-bold">to ask.</span>
        </h1>

        <label className="mt-10 block">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/60">
            CHESS.COM USERNAME
          </span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="mt-2 w-full rounded-2xl border-[2.5px] border-ink bg-white px-4 py-3.5 text-xl font-extrabold shadow-hard-sm outline-none focus:bg-cream"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <p className="mt-3 text-[14px] font-medium text-ink/60">
          We&apos;ll look up your public, finished games.
        </p>

        <div className="mt-auto space-y-3">
          <Button onClick={findGames}>Find my games</Button>
          <Button href="/create/pgn" variant="ghost" className="!py-2">
            Paste a PGN instead
          </Button>
        </div>
      </div>
    </PhoneShell>
  );
}

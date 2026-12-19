"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Chess } from "chess.js";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { samplePgn } from "@/lib/mock-data";
import { useApp } from "@/lib/store";

export default function PastePgnPage() {
  const router = useRouter();
  const { setDraft, user, signIn } = useApp();
  const [pgn, setPgn] = useState(samplePgn);

  const parsed = useMemo(() => {
    try {
      const chess = new Chess();
      chess.loadPgn(pgn, { strict: false });
      const history = chess.history();
      return { ok: true as const, moves: history.length };
    } catch {
      return { ok: false as const, moves: 0 };
    }
  }, [pgn]);

  function continuePick() {
    if (!parsed.ok) return;
    if (!user?.signedIn) signIn("vedant");
    setDraft({
      gameId: "pgn-paste",
      opponent: "nightowl",
      plyIndex: 0,
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      answerSan: "e4",
      moveNumber: 1,
      sideToMove: "w",
      question: "",
      token: Math.random().toString(36).slice(2, 6),
      pgn,
    });
    router.push("/create/moment/pgn-paste");
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href="/create/find">
            ←
          </IconButton>
        }
        center={<Logo />}
      />
      <div className="flex flex-1 flex-col px-5 pb-8 pt-4">
        <h1 className="text-[44px] font-extrabold leading-[0.95] tracking-tight text-ink">
          Paste a{" "}
          <span className="font-display italic font-bold">game.</span>
        </h1>
        <p className="mt-3 text-[15px] font-medium text-ink/70">
          Copy the PGN from a finished game.
        </p>

        <label className="mt-8 block flex-1">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/60">
            GAME NOTATION / PGN
          </span>
          <textarea
            value={pgn}
            onChange={(e) => setPgn(e.target.value)}
            className="mt-2 h-56 w-full resize-none rounded-2xl border-[2.5px] border-ink bg-white px-4 py-3 font-mono text-[12px] leading-relaxed shadow-hard-sm outline-none focus:bg-cream"
            spellCheck={false}
          />
        </label>

        <p
          className={`mt-3 text-[14px] font-semibold ${
            parsed.ok ? "text-violet-ink" : "text-coral"
          }`}
        >
          {parsed.ok
            ? `Game found · ${parsed.moves} moves`
            : "Couldn’t parse that PGN."}
        </p>

        <div className="mt-4">
          <Button onClick={continuePick} disabled={!parsed.ok}>
            Pick a moment
          </Button>
        </div>
      </div>
    </PhoneShell>
  );
}

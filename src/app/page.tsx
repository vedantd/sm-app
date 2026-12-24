"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageLoading, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { Sparkle } from "@/components/Sparkles";
import type { PickedMove } from "@/lib/pending-move";
import { ChessBoard } from "@/components/ChessBoard";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";

// Levitsky–Marshall, Breslau 1912, after 23.Rc5, before the famous queen sacrifice.
const GOLD_COINS_FEN = "5rk1/pp4pp/4p3/2R3Q1/3n4/2q4r/P1P2PPP/5RK1 b - - 1 23";
const GOLD_COINS_MOVE = "c3g3";

const steps = [
  [
    "Import your games",
    "Enter your Chess.com or Lichess username, paste a game link or a PGN.",
  ],
  [
    "Find your highlights",
    "SameMove finds the most interesting moves in your games.",
  ],
  [
    "Share it anywhere",
    "Send an unlisted link to friends or publish the position for everyone.",
  ],
  [
    "See who found it",
    "Compare everyone’s moves and continuations with the engine in Results.",
  ],
];

export default function Home() {
  const { user } = useApp();
  const router = useRouter();
  const [picked,setPicked]=useState<PickedMove>();
  const [revealed,setRevealed]=useState(false);
  useEffect(() => {
    if (user) router.replace(v1Mode ? "/home" : "/inbox");
  }, [user, router]);
  if (user) return <PageLoading />;
  return (
    <PhoneShell className="home">
      <div className="mobile-only"><TopBar center={<Logo />} right={<Link href="/sign-in?next=/home" className="text-xs font-bold whitespace-nowrap">Sign in</Link>} /></div>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <h1>
              What would
              <br />
              <em>you play?</em>
            </h1>
            <p>
              Find the moves worth sharing from your chess games. Challenge friends and see what they would play.
            </p>
            <div className="hero-actions">
              <Button href="/sign-in?next=/home">Find my highlights <span aria-hidden>→</span></Button>
              <Button variant="secondary" href="#try-position">Try a position ↓</Button>

            </div>
          </div>
          <div className="hero-art" id="try-position" role="group" aria-label="Try a sample position">
            <Sparkle size={48} className="absolute -left-[12%] top-[8%]" />
            <Sparkle size={24} className="absolute -left-[14%] top-[19%]" />
            <ChessBoard
              className="hero-board"
              fen={picked?.fen ?? GOLD_COINS_FEN}
              orientation="b"
              interactive={!picked} readOnly={!!picked} onMoveSelect={setPicked}
              highlightLast={picked ?? { from: "e5", to: "c5" }}
            />
            <Rook size={132} className="hero-rook" eyes="wow" />
            <span className="hero-tag" aria-hidden>Black to move</span>
            <Sparkle size={42} className="absolute -right-[7%] bottom-[9%]" />
            <div className="hero-play-controls">
              {!picked ? <p className="text-sm font-bold">Pick a legal move to try SameMove.</p> : revealed ? <>
                <h2 className="text-xl font-extrabold">{picked.uci===GOLD_COINS_MOVE?"Same move!":"Different moves!"}</h2>
                <p className="text-sm">You played {picked.san}. Frank Marshall played 23…Qg3 in the Gold Coins Game (1912).</p>
                <Button href="/discover">Play a real challenge →</Button>
                <button className="text-sm underline font-bold" onClick={()=>{setPicked(undefined);setRevealed(false);}}>Try again</button>
              </> : <div className="flex flex-wrap gap-2"><Button className="!w-auto" onClick={()=>setRevealed(true)}>Lock in {picked.san}</Button><button className="chip" onClick={()=>setPicked(undefined)}>Change</button></div>}
            </div>
          </div>
        </section>
        <section id="how-it-works" aria-label="How it works">
          <ol>
            {steps.map(([title, detail], index) => (
              <li key={title}>
                <span aria-hidden>{index + 1}</span>
                <div>
                  <h2>{title}</h2>
                  <p>{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <footer className="home-footer">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </footer>
      </main>
    </PhoneShell>
  );
}

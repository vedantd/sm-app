"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PageLoading, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { Sparkle } from "@/components/Sparkles";
import { ChessBoard } from "@/components/ChessBoard";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";

const steps = [
  [
    "Import your games",
    "Enter your Chess.com or Lichess username, paste a game link or a PGN.",
  ],
  [
    "Pick a position",
    "Choose the move that made you think, or take a suggested one.",
  ],
  [
    "Send it to friends",
    "Send it to friends or a group, or share a link. Everyone gets one move.",
  ],
  [
    "See who found it",
    "See who found the best move and the line that follows, all in Results.",
  ],
];

export default function Home() {
  const { user } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (user) router.replace(v1Mode ? "/home" : "/inbox");
  }, [user, router]);
  if (user) return <PageLoading />;
  return (
    <PhoneShell className="home">
      <TopBar center={<Logo />} />
      <main>
        <section className="hero">
          <div className="hero-copy">
            <h1>
              What would
              <br />
              <em>you play?</em>
            </h1>
            <p>
              Share a position from your chess game. Give each friend one move.
              See who thinks like you.
            </p>
            <div className="hero-actions">
              <Button href="/sign-in?next=/games">
                Send a position <span aria-hidden>→</span>
              </Button>
              <Button variant="secondary" href="#how-it-works">How it works</Button>
            </div>
          </div>
          <div className="hero-art" role="group" aria-label="Example position">
            <Sparkle size={48} className="absolute -left-[12%] top-[8%]" />
            <Sparkle size={24} className="absolute -left-[14%] top-[19%]" />
            <ChessBoard
              className="hero-board"
              fen="r3r1k1/pp3ppp/2p2n2/3q4/3P4/2N1Q3/PP3PPP/R3R1K1 w - - 0 19"
              highlightLast={{ from: "d8", to: "d5" }}
            />
            <Rook size={132} className="hero-rook" eyes="wow" />
            <span className="hero-tag" aria-hidden>White to move</span>
            <Sparkle size={42} className="absolute -right-[7%] bottom-[9%]" />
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

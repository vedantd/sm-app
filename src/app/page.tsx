"use client";
import Link from "next/link";
import { v1Mode } from "@/lib/api/compat";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { Sparkle } from "@/components/Sparkles";
import { ChessBoard } from "@/components/ChessBoard";
import { useApp } from "@/lib/store";

const steps = [
  [
    "Import your games",
    "Enter your Chess.com or Lichess username, paste a game link or a PGN.",
  ],
  [
    "Pick a moment",
    "Choose the position that made you think, or take one of the suggested moments.",
  ],
  [
    "Send it to friends",
    "Share with friends, a group or a WhatsApp link. Each person gets one move, no engine.",
  ],
  [
    "See the reveal",
    "Compare moves with engine grades, practice the line and track every reply in Responses.",
  ],
];

export default function Home() {
  const { user, unread } = useApp();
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
              <Button
                variant="lime"
                href={user ? "/games" : "/sign-in?next=/games"}
              >
                {user ? "Your games" : "Create a challenge"}{" "}
                <span aria-hidden>↗</span>
              </Button>
              {user ? (
                <Button variant="secondary" href="/inbox">
                  Inbox{unread ? " · " + unread + " new" : ""}
                </Button>
              ) : v1Mode ? (
                <Button variant="secondary" href="#how-it-works">How it works</Button>
              ) : (
                <Button variant="secondary" href="/c/maya32">
                  Try Maya’s challenge
                </Button>
              )}
            </div>
          </div>
          <div className="hero-art" aria-hidden>
            <Sparkle size={48} className="absolute -left-[12%] top-[8%]" />
            <Sparkle size={24} className="absolute -left-[14%] top-[19%]" />
            <ChessBoard
              className="hero-board"
              fen="r3r1k1/pp3ppp/2p2n2/3q4/3P4/2N1Q3/PP3PPP/R3R1K1 w - - 0 19"
              highlightLast={{ from: "d8", to: "d5" }}
            />
            <Rook size={132} className="hero-rook" eyes="wow" />
            <span className="hero-tag">White to move</span>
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
          {!v1Mode && <Link
            className="mobile-only block pb-8 text-center font-bold underline"
            href="/map"
          >
            Explore demo screens
          </Link>}
        </section>
        <footer className="home-footer">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </footer>
      </main>
    </PhoneShell>
  );
}

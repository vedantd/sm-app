"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageLoading, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { UiIcon } from "@/components/UiIcon";
import { Sparkle } from "@/components/Sparkles";
import { restoreMove, type PickedMove } from "@/lib/pending-move";
import { ChessBoard } from "@/components/ChessBoard";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";

// Levitsky–Marshall, Breslau 1912, after 23.Rc5, before the famous queen sacrifice.
const GOLD_COINS_FEN = "5rk1/pp4pp/4p3/2R3Q1/3n4/2q4r/P1P2PPP/5RK1 b - - 1 23";
const GOLD_COINS_MOVE = "c3g3";
const GOLD_COINS_QUEEN = restoreMove(GOLD_COINS_FEN, GOLD_COINS_MOVE)!;
const HERO_GLIDE_MS = 440;
type DemoPhase = "preview" | "moving" | "selected" | "locking" | "shown" | "try";

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const steps = [
  [
    "Connect your games",
    "Enter your Chess.com or Lichess username. No chess account password needed.",
  ],
  [
    "Discover your highlights",
    "We uncover standout moves you actually played — sacrifices, forks and mating combinations.",
  ],
  [
    "Share a great move",
    "Send a position to friends and see if they find the same move.",
  ],
];

export default function Home() {
  const { user } = useApp();
  const router = useRouter();
  const [picked, setPicked] = useState<PickedMove>();
  const [revealed, setRevealed] = useState(false);
  const [phase, setPhase] = useState<DemoPhase>("preview");
  const [boardCycle, setBoardCycle] = useState(0);
  const demoRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const isTry = phase === "try";
  const autoPlayed = phase !== "preview" && phase !== "try";
  const landed = phase === "shown";
  const committed = landed || (isTry && revealed);
  const brilliant = landed || (isTry && revealed && picked?.uci === GOLD_COINS_MOVE);
  const selected = isTry ? picked : autoPlayed ? GOLD_COINS_QUEEN : undefined;

  // Wait until the board can actually be seen. One replay, then hold the payoff;
  // no endless motion or automatic changes while somebody is making a move.
  useEffect(() => {
    if (phase !== "preview" || !boardRef.current || user) return;
    let visible = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!visible || document.hidden) return;
      const reduced = reducedMotion();
      timer = setTimeout(() => setPhase(current => current === "preview" ? (reduced ? "shown" : "moving") : current),
        reduced ? 0 : boardCycle === 0 ? 1200 : 650);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .3;
      schedule();
    }, { threshold: .3 });
    observer.observe(boardRef.current);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [phase, boardCycle, user]);
  // Use the same pick → lock-in → reveal rhythm as the actual app, without
  // submitting anything. The annotation only arrives after the simulated lock.
  useEffect(() => {
    const next = phase === "moving" ? "selected" : phase === "selected" ? "locking" : phase === "locking" ? "shown" : null;
    if (!next) return;
    const delay = phase === "moving" ? HERO_GLIDE_MS + 80 : phase === "selected" ? 750 : 260;
    const timer = setTimeout(() => setPhase(current => current === phase ? next : current),
      reducedMotion() ? 0 : delay);
    return () => clearTimeout(timer);
  }, [phase]);

  function startTry(scroll = false) {
    setPicked(undefined);
    setRevealed(false);
    setBoardCycle(cycle => cycle + 1);
    setPhase("try");
    demoRef.current?.focus({ preventScroll: true });
    if (scroll) demoRef.current?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  }

  function replay() {
    setPicked(undefined);
    setRevealed(false);
    // A fresh board shows the starting position rather than sliding the queen backwards.
    setBoardCycle(cycle => cycle + 1);
    setPhase("preview");
  }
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
              Find your
              <br />
              <em>best moves.</em>
            </h1>
            <p>
              Discover standout moves in your Chess.com and Lichess games. Find the moments you’re proud of and share them with friends.
            </p>
            <div className="hero-actions">
              <Button href="/sign-in?next=/home">Find my highlights <span aria-hidden>→</span></Button>
              <Button variant="ghost" className="hero-try-action" onClick={() => startTry(true)}>Try a position <span aria-hidden>↓</span></Button>

            </div>
          </div>
          <div className="hero-art" id="try-position" ref={demoRef}
            role="group" aria-label="Try a sample position" tabIndex={-1} data-demo-phase={phase}>
            <Sparkle size={48} className="absolute -left-[12%] top-[8%]" />
            <Sparkle size={24} className="absolute -left-[14%] top-[19%]" />
            <div className="hero-board-wrap" ref={boardRef} data-payoff={brilliant}>
              <ChessBoard
                key={boardCycle}
                className="hero-board"
                fen={selected?.fen ?? GOLD_COINS_FEN}
                orientation="b"
                slideDurationMs={HERO_GLIDE_MS}
                interactive={isTry && !picked}
                readOnly={!isTry || !!picked}
                onMoveSelect={setPicked}
                highlightLast={selected ?? { from: "e5", to: "c5" }}
              />
            </div>
            <Rook size={132} className="hero-rook" eyes="wow" />
            <span className="hero-tag" data-brilliant={brilliant}>
              {committed ? brilliant ? "Qg3!!" : "Marshall: Qg3" : "Black to move"}
            </span>
            <Sparkle size={42} className="absolute -right-[7%] bottom-[9%]" />
            <div className="hero-play-controls" aria-live="polite">
              {committed ? <>
                <Link href="/sign-in?next=/home" className={"hero-lock-result" + (brilliant ? "" : " is-different")}
                  aria-label={isTry ? "Send your move — sign in" : "Find your own highlights — sign in"}>
                  <UiIcon name={brilliant ? "check" : "flip"} width={20} height={20}/>
                  <div className="hero-result-copy">
                    <h2>{landed ? "Queen sacrifice!" : brilliant ? "Same move!" : "Different moves!"}</h2>
                    <span>{landed ? "Find yours" : "Send your move"} <span aria-hidden>→</span></span>
                  </div>
                  <span className="sr-only">Frank Marshall played 23…Qg3 in the Gold Coins Game.</span>
                </Link>
                <button type="button" className="hero-replay" aria-label={isTry ? "Try again" : "Replay move"}
                  title={isTry ? "Try again" : "Replay move"} onClick={isTry ? () => startTry() : replay}>
                  <UiIcon name="replay" width={20} height={20}/>
                </button>
              </> : <>
                <Button className="hero-lock-button"
                  disabled={isTry ? !picked : phase !== "selected"}
                  onClick={() => isTry ? setRevealed(true) : setPhase("locking")}>
                  {phase === "locking" ? "Locking…" : selected ? "Lock in " + selected.san : "Lock in move"}
                </Button>
                {isTry && picked && <button type="button" className="chip" onClick={() => startTry()}>Change</button>}
              </>}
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

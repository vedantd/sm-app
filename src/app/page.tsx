"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageLoading, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { UiIcon } from "@/components/UiIcon";
import { restoreMove, type PickedMove } from "@/lib/pending-move";
import { ChessBoard } from "@/components/ChessBoard";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";

// Levitsky–Marshall, Breslau 1912, after 23.Rc5, before the famous queen sacrifice.
const GOLD_COINS_FEN = "5rk1/pp4pp/4p3/2R3Q1/3n4/2q4r/P1P2PPP/5RK1 b - - 1 23";
const GOLD_COINS_MOVE = "c3g3";
const GOLD_COINS_QUEEN = restoreMove(GOLD_COINS_FEN, GOLD_COINS_MOVE)!;
const HERO_GLIDE_MS = 440;
type DemoPhase = "preview" | "moving" | "shown" | "try";

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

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
  const [picked, setPicked] = useState<PickedMove>();
  const [revealed, setRevealed] = useState(false);
  const [phase, setPhase] = useState<DemoPhase>("preview");
  const [boardCycle, setBoardCycle] = useState(0);
  const demoRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const isTry = phase === "try";
  const autoPlayed = phase === "moving" || phase === "shown";
  const landed = phase === "shown";
  const brilliant = landed || (isTry && revealed && picked?.uci === GOLD_COINS_MOVE);

  // Wait until the board can actually be seen. One replay, then hold the payoff;
  // no endless motion or automatic changes while somebody is making a move.
  useEffect(() => {
    if (phase !== "preview" || !boardRef.current || user) return;
    let visible = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!visible || document.hidden) return;
      timer = setTimeout(() => setPhase(current => current === "preview" ? "moving" : current),
        reducedMotion() ? 0 : boardCycle === 0 ? 1200 : 650);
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
  // The brilliant-move annotation appears only after the piece has landed.
  useEffect(() => {
    if (phase !== "moving") return;
    const timer = setTimeout(() => setPhase(current => current === "moving" ? "shown" : current),
      reducedMotion() ? 0 : HERO_GLIDE_MS + 90);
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
    if (phase === "preview") {
      setPhase("moving");
      return;
    }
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
              What would
              <br />
              <em>you play?</em>
            </h1>
            <p>
              Find the moves worth sharing from your chess games. Challenge friends and see what they would play.
            </p>
            <div className="hero-actions">
              <Button href="/sign-in?next=/home">Find my highlights <span aria-hidden>→</span></Button>
              <Button variant="secondary" onClick={() => startTry(true)}>Try a position <UiIcon name="arrow" /></Button>

            </div>
          </div>
          <div className="hero-art hero-game-card" id="try-position" ref={demoRef}
            role="group" aria-label="Try a sample position" tabIndex={-1} data-demo-phase={phase}>
            <header className="hero-game-head">
              <Rook size={44} className="hero-game-mascot" eyes={brilliant ? "wow" : "happy"} />
              <div className="hero-game-name">
                <h2>The Gold Coins Game</h2>
                <p>Levitsky–Marshall · Breslau, 1912</p>
              </div>
              <button type="button" className="hero-replay" onClick={replay}
                aria-label={phase === "preview" ? "Play move" : isTry ? "Watch move" : "Replay move"}
                title={phase === "preview" ? "Play move" : isTry ? "Watch move" : "Replay move"}>
                <UiIcon name={phase === "preview" || isTry ? "play" : "replay"} width={20} height={20}/>
              </button>
            </header>
            <div className="hero-board-wrap" ref={boardRef} data-payoff={brilliant}>
              <ChessBoard
                key={boardCycle}
                className="hero-board"
                fen={picked?.fen ?? (autoPlayed ? GOLD_COINS_QUEEN.fen : GOLD_COINS_FEN)}
                orientation="b"
                slideDurationMs={HERO_GLIDE_MS}
                interactive={isTry && !picked}
                readOnly={!isTry || !!picked}
                onMoveSelect={setPicked}
                highlightLast={picked ?? (autoPlayed ? GOLD_COINS_QUEEN : { from: "e5", to: "c5" })}
              />
            </div>
            <div className="hero-play-controls">
              <div className="hero-demo-status" aria-live="polite" aria-atomic="true">
                {landed ? <div className="hero-payoff">
                  <h3>23…Qg3<span className="hero-brilliant">!!</span></h3>
                  <p>Queen sacrifice. Three ways to take it. All lose.</p>
                </div> : isTry && picked && revealed ? <>
                  <h3>{picked.uci === GOLD_COINS_MOVE ? "Same move!" : "Different moves!"}</h3>
                  <p>You played {picked.san}. Frank Marshall played 23…Qg3.</p>
                </> : isTry && picked ? <>
                  <h3>You chose {picked.san}</h3><p>Lock it in to compare.</p>
                </> : <>
                  <h3>Black to move</h3>
                  <p>{isTry ? "What would you play?" : "Watch Marshall’s queen sacrifice."}</p>
                </>}
              </div>
              <div className="hero-demo-actions">
                {!isTry ? <button type="button" className="hero-demo-action" onClick={() => startTry()}>
                  Try it yourself <UiIcon name="arrow"/>
                </button> : picked && revealed ? <>
                  <Link className="hero-demo-action" href="/discover">Play a challenge <UiIcon name="arrow"/></Link>
                  <button type="button" className="hero-demo-link" onClick={() => startTry()}>Try again</button>
                </> : picked ? <>
                  <button type="button" className="hero-demo-action" onClick={() => setRevealed(true)}>Lock in {picked.san}</button>
                  <button type="button" className="hero-demo-link" onClick={() => startTry()}>Change</button>
                </> : null}
              </div>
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

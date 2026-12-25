"use client";
import { discoverEnabled } from "@/lib/launch-features";
import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PhoneShell, TopBar, IconButton } from "@/components/PhoneShell";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { Feedback } from "@/components/Flow";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { DailyPositionReview } from "@/components/DailyPositionReview";
import { DailyResultShare } from "@/components/public-social/DailyResultShare";
import { CommunityMoveStats } from "@/components/public-social/CommunityStats";
import { GuestPlay, GuestClaim } from "@/components/GuestPlay";
import { InAppNotice } from "@/components/InAppNotice";
import { puzzleDetail, submitPuzzle, type PuzzleDetail } from "@/lib/community-puzzles";
import { restoreMove, readPending, savePending, clearPending, type PickedMove } from "@/lib/pending-move";
import { errorMessage } from "@/lib/errors";
import { useApp } from "@/lib/store";

export default function Page({ params }: { params: Promise<{id: string}> }) {
  const {id} = use(params);
  const {user} = useApp();
  return <PuzzlePage key={id + ":" + (user?.id ?? "guest")} id={id}/>;
}

function PuzzlePage({id}: {id: string}) {
  const [puzzle, setPuzzle] = useState<PuzzleDetail>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    puzzleDetail(id, controller.signal).then(p => { if (!controller.signal.aborted) setPuzzle(p); }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
    return () => controller.abort();
  }, [id,retry]);
  if (!puzzle) return <PhoneShell><TopBar center={<Logo/>} left={<IconButton href={discoverEnabled?"/discover":"/home"} label={discoverEnabled?"Discover":"Home"}>←</IconButton>}/><main className="flow">{error ? <><Feedback error={error}/><Button onClick={() => { setError(""); setRetry(n=>n+1); }}>Retry</Button></> : <p role="status">Opening position…</p>}</main></PhoneShell>;
  return <PuzzleBoard puzzle={puzzle} onResult={setPuzzle}/>;
}

function PuzzleBoard({puzzle, onResult}: {puzzle: PuzzleDetail; onResult: (p: PuzzleDetail)=>void}) {
  const {user, needsName, guest} = useApp();
  const router = useRouter();
  const pending = "puzzle-" + puzzle.id;
  const [move, setMove] = useState<PickedMove|null>(() => typeof window === "undefined" ? null :
    restoreMove(puzzle.fen, new URLSearchParams(location.search).get("move") ?? readPending(pending)) ?? null);
  const [busy,setBusy] = useState(false);
  const [guestBusy,setGuestBusy]=useState(false);
  const [error,setError] = useState("");
  const submitting = useRef(false);
  const path = "/daily/" + puzzle.id;
  async function lock() {
    if (!move || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    if (!user || needsName) {
      savePending(pending, move.uci);
      router.push((needsName ? "/username?next=" : "/sign-in?next=") + encodeURIComponent(path + "?move=" + move.uci));
      return;
    }
    try {
      const result = await submitPuzzle(puzzle.id,move.uci);
      clearPending(pending);
      router.replace(path);
      onResult(result);
    } catch(e) {
      // A different move may have won a racing tab. Re-read canonical state.
      try { const result = await puzzleDetail(puzzle.id); if (result.played) { clearPending(pending); onResult(result); return; } } catch {}
      setError(errorMessage(e));
    } finally { submitting.current = false; setBusy(false); }
  }
  if (puzzle.attempt && puzzle.solution?.length && puzzle.community) return <PhoneShell bg="cream" className="reveal-social-shell">
    <TopBar center={<Logo/>} right={<IconButton href={discoverEnabled?"/discover":"/home"} label={discoverEnabled?"Discover":"Home"}>✕</IconButton>}/>
    <main className="flow reveal-social text-center">
      <DailyPositionReview key={puzzle.id} fen={puzzle.fen} side={puzzle.sideToMove} attempt={puzzle.attempt} solution={puzzle.solution} matches={!!puzzle.matches} community={<><CommunityMoveStats stats={puzzle.community} mine={puzzle.attempt.uci}/><DailyResultShare puzzle={puzzle}/></>}/>
      <a className="text-sm font-bold underline" href={"https://lichess.org/training/"+puzzle.id} target="_blank" rel="noreferrer">Explore on Lichess ↗</a>
      {guest && <GuestClaim next={path}/>}
      {discoverEnabled&&<Button href="/discover">More positions →</Button>}
      <Button href="/games" variant="secondary">Share a moment from your games</Button>
    </main>
  </PhoneShell>;
  return <PhoneShell bg="lime" className="position-invitation">
    <TopBar center={<Logo/>} left={<IconButton href={discoverEnabled?"/discover":"/home"} label={discoverEnabled?"Discover":"Home"}>←</IconButton>}/>
    <main className="flex flex-1 flex-col items-center px-5 pb-8 pt-4">
      <p className="eyebrow">{puzzle.dailyNumber ? "Position #"+puzzle.dailyNumber : "Community puzzle"} · {puzzle.difficulty}</p>
      <h1 className="rotate-[-3deg] text-center font-display text-[40px] font-extrabold leading-tight">Your move.</h1>
      <div className="mt-3 w-full max-w-[380px] rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-3 shadow-hard-sm">
        <p className="font-bold text-lg">{puzzle.theme??"What would you play?"}</p><p className="sub">From a real Lichess game. Find the strongest move.</p>
      </div>
      <div className="mt-3 w-full max-w-[380px]">
        <ChessBoard fen={move?.fen ?? puzzle.fen} orientation={puzzle.sideToMove} interactive={!move && !busy} readOnly={!!move || busy} highlightLast={move ?? undefined} onMoveSelect={m=>{setMove(m);setError("");if(!user)savePending(pending,m.uci);}}/>
        {move ? <div className="flex justify-between items-center pt-2"><strong>Your move: {move.san}</strong><button className="font-bold underline" disabled={busy||guestBusy} onClick={()=>{setMove(null);clearPending(pending);router.replace(path);}}>Change</button></div> : <MoveMeta sideToMove={puzzle.sideToMove} moveNumber={puzzle.moveNumber}/>}
      </div>
      <div className="mt-auto w-full max-w-[380px] space-y-3 pt-5">
        {!user && !needsName && move && <GuestPlay onBusyChange={setGuestBusy} puzzle={puzzle.id} onReady={async()=>{
          const result=await submitPuzzle(puzzle.id,move.uci);
          clearPending(pending);
          router.replace(path);
          onResult(result);
        }}/>}
        {!user && <InAppNotice compact={!move}/>}
        <Feedback error={error}/>
        <Button variant={!user && !needsName && move ? "secondary" : undefined} disabled={!move || busy || guestBusy} onClick={lock}>{busy ? "Locking…" : move ? (user && !needsName ? "Lock in " : "Sign in to lock in ") + move.san : "Lock in move"}</Button>
        <p className="text-center text-sm font-bold">One move. See the solution and community moves after you lock in.</p>
      </div>
    </main>
  </PhoneShell>;
}

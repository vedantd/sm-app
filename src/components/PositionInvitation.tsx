"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { publicProfileHref } from "@/lib/public-social";
import { useApp } from "@/lib/store";
import { GuestPlay } from "@/components/GuestPlay";
import { InAppNotice } from "@/components/InAppNotice";
import { trackShare } from "@/lib/share-events";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar, IconButton } from "@/components/PhoneShell";
import { ChessBoard, MoveMeta } from "@/components/ChessBoard";
import { Sparkle } from "@/components/Sparkles";
import { Unavailable } from "@/components/ChallengeAccess";
import { useChallenge } from "@/lib/use-challenge";
import { Feedback } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { warmEngine } from "@/lib/engine";
import { ApiError, v1Request, v1Mode } from "@/lib/api/compat";
import { clearPending, readPending, restoreMove, savePending, type PickedMove } from "@/lib/pending-move";
import type { ChallengeLineMove } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";

export function PositionInvitation({ id, privatePreview = false }: { id: string; privatePreview?: boolean }) {
  const { challenge, owner, attempt, problem, user, sender } = useChallenge(id);
  const app = useApp();
  const { act } = app;
  const isPrivate = privatePreview || !!(challenge?.audience && challenge.audience !== "Public link");
  const publicVisitor = !!challenge && !owner && !attempt && challenge.audience === "Public link" && !privatePreview;
  const back = "/inbox";
  const read = useRef<string | undefined>(undefined);
  const delivery = isPrivate ? app.deliveries.find(d => d.share === id && !d.read && !d.owner)?.id : undefined;
  useEffect(() => {
    if (delivery && read.current !== delivery) {
      read.current = delivery;
      void act("readDelivery", { delivery }).catch(() => { read.current = undefined; });
    }
  }, [delivery, act]);
  // Count the open once, then drop ?s= so it isn't reshared.
  useEffect(() => {
    if (!publicVisitor) return;
    const params = new URLSearchParams(location.search);
    trackShare(id, "open", params.get("s"));
    if (params.has("s")) {
      params.delete("s");
      const q = params.toString();
      history.replaceState(history.state, "", location.pathname + (q ? "?" + q : ""));
    }
  }, [publicVisitor, id]);
  if (!challenge || (problem && !owner))
    return <Unavailable problem={problem} sender={sender} id={id} />;
  return <InvitationBoard key={id + ":" + (user?.id || "guest")} challenge={challenge} owner={owner} played={!!attempt} publicVisitor={publicVisitor} back={isPrivate ? back : undefined} />;
}

type LineState = { finished: true } | { finished: false; fen: string; moves: ChallengeLineMove[]; target: number; ready: boolean };

function InvitationBoard({ challenge, owner, played, publicVisitor, back }: {
  challenge: ChallengeView; owner: boolean; played: boolean; publicVisitor: boolean; back?: string;
}) {
  const { act, lockMove, user, needsName } = useApp();
  const router = useRouter();
  const path = usePathname();
  const token = challenge.token;
  const engineMode = v1Mode && challenge.challengeMode === "engine";
  const [restored] = useState(() => typeof window === "undefined" ? undefined :
    restoreMove(challenge.fen, new URLSearchParams(location.search).get("move") ?? readPending(token)));
  const [move, setMove] = useState<PickedMove | null>(restored ?? null);
  const [error, setError] = useState("");
  const [line, setLine] = useState<LineState>();
  const [animatedFen, setAnimatedFen] = useState<string>();
  const [lineLoadError, setLineLoadError] = useState("");
  const [lineRetry, setLineRetry] = useState(0);
  const [lineRefreshing, setLineRefreshing] = useState(false);
  const [reasoning, setReasoning] = useState("");
  const [addReasoning, setAddReasoning] = useState(false);
  const progress = line && !line.finished ? line : undefined;
  const step = progress?.moves.filter(m => m.by === "player").length || 0;
  const ready = !!progress?.ready;
  const [acceptError, setAcceptError] = useState("");
  const [busy, setBusy] = useState(false);
  const [guestBusy,setGuestBusy]=useState(false);
  const accepting = useRef(false);
  const submitting = useRef(false);
  const pickReported = useRef(false);
  const needsAccept = !!user && !owner && !played && !challenge.accepted;
  const shareExisting = !owner && !played && !!challenge.alreadyPlayed;
  const playable = !owner && !played && !shareExisting;

  // A committed line is canonical server state, not a browser draft.
  useEffect(() => {
    if (!engineMode || !user || !challenge.accepted || !playable) return;
    const controller = new AbortController();
    void v1Request<LineState>(`/shares/${token}/line`, "GET", undefined, undefined, controller.signal)
      .then(async state => {
        if (controller.signal.aborted) return;
        setLine(state);
        setLineRefreshing(false);
        setLineLoadError("");
        if (state.finished) {
          await act("accept", { share: token });
          router.replace("/reveal/" + token);
        } else if (state.moves.length) {
          setMove(null);
          clearPending(token);
        }
      }).catch(e => { if (!controller.signal.aborted) setLineLoadError(errorMessage(e)); });
    return () => controller.abort();
  }, [engineMode, user?.id, challenge.accepted, playable, token, lineRetry, act, router]); // eslint-disable-line react-hooks/exhaustive-deps

  // Resolve the delivery on this same screen. In particular, accepting a second
  // audience may reveal a previous canonical attempt rather than allow another.
  useEffect(() => {
    if (!needsAccept || accepting.current) return;
    accepting.current = true;
    void act("accept", { share: token }).catch(e => setAcceptError(errorMessage(e)));
  }, [needsAccept, act, token]);
  useEffect(() => {
    if (v1Mode && playable && !engineMode) warmEngine();
  }, [playable, engineMode]);
  useEffect(() => {
    if (played) clearPending(token);
  }, [played, token]);

  async function retryAccept() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setAcceptError("");
    try {
      await act("accept", { share: token });
    } catch (e) {
      setAcceptError(errorMessage(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function onPick(picked: PickedMove) {
    if (submitting.current || needsAccept || loadingLine || ready) return;
    setMove(picked);
    setError("");
    if (!user) savePending(token, picked.uci);
    if (publicVisitor && !pickReported.current) {
      pickReported.current = true;
      trackShare(token, "pick");
    }

  }
  function change() {
    setMove(null);
    setError("");
    clearPending(token);
    const params = new URLSearchParams(location.search);
    if (params.has("move")) {
      params.delete("move");
      history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : ""));
    }
  }
  function returnPath(picked: PickedMove) {
    return path + "?move=" + picked.uci;
  }
  async function onLock(picked: PickedMove | null = move) {
    if (submitting.current || needsAccept || (!picked && !shareExisting) || (engineMode && user && !shareExisting && (!progress || lineRefreshing || ready))) return;
    if (!user) {
      if (!picked) return;
      submitting.current = true;
      setBusy(true);
      savePending(token, picked.uci);
      if (publicVisitor) trackShare(token, "signin");
      router.push((needsName ? "/username?next=" : "/sign-in?next=") + encodeURIComponent(returnPath(picked)));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (shareExisting) await act("attach", { share: token });
      else if (picked && engineMode) {
        const state = await v1Request<LineState>(`/shares/${token}/line`, "POST", { step, uci: picked.uci });
        setLine(state);
        if (!state.finished && state.moves.at(-1)?.by === "engine") setAnimatedFen(state.fen);
        clearPending(token);
        setMove(null);
        if (!state.finished) {
          submitting.current = false;
          setBusy(false);
          return;
        }
        await act("accept", { share: token });
      }
      else if (picked) await lockMove(token, picked.uci);
      clearPending(token);
      router.replace("/reveal/" + token);
    } catch (e) {
      setError(errorMessage(e));
      if (engineMode && e instanceof ApiError && e.code === "LINE_CHANGED") {
        setMove(null);
        setLineRefreshing(true); setLineRetry(n => n + 1);
      }
      submitting.current = false;
      setBusy(false);
    }
  }

  async function finish() {
    if (submitting.current || !step || move || loadingLine) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await act("finishLine", { share: token, step, reasoning });
      clearPending(token);
      router.replace("/reveal/" + token);
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && e.code === "LINE_CHANGED") { setLineRefreshing(true); setLineRetry(n => n + 1); }
      submitting.current = false;
      setBusy(false);
    }
  }
  const loadingLine = engineMode && !!user && playable && (!progress || lineRefreshing);
  const boardFen = progress?.fen || challenge.fen;
  const last = progress?.moves.at(-1);
  const san = move?.san;
  const selected = playable ? move : null;
  const kicker = owner || played ? null : challenge.audience === "Personal chat"
    ? "@" + challenge.creator + " sent you a position"
    : challenge.audience && challenge.audience !== "Public link"
      ? "@" + challenge.creator + " sent this to " + challenge.audience
      : null;

  return (
    <PhoneShell bg="lime" className="position-invitation">
      <TopBar center={<Logo />} left={back ? <IconButton href={back} label="Back to activity">←</IconButton> : undefined} />
      <div className="flex flex-1 flex-col items-center px-5 pb-8 pt-4">
        {kicker && (
          <p className="mt-1 max-w-full truncate rounded-full border-2 border-ink bg-cream px-3 py-1 text-[13px] font-extrabold text-ink shadow-hard-sm" title={kicker}>
            {kicker}
          </p>
        )}
        <div className="relative mb-1 mt-2 flex items-center justify-center">
          <Sparkle className="absolute -left-7 -top-1" size={14} />
          <h1 className="rotate-[-3deg] text-center font-display text-[40px] font-extrabold leading-[0.95] tracking-tight text-ink">
            {engineMode ? "Prove your idea." : "Your move."}
          </h1>
          <Sparkle className="absolute -right-6 top-3" size={11} />
        </div>

        <div className="mt-3 w-full max-w-[380px] rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-3 shadow-hard-sm">
          <p className="truncate font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/70">
            {v1Mode && !challenge.owner.startsWith("sample-") ? <Link href={publicProfileHref(challenge.creator)} className="underline underline-offset-2">@{challenge.creator}</Link> : "@"+challenge.creator}
            {challenge.audience && challenge.audience !== "Personal chat" && challenge.audience !== "Public link" ? " · " + challenge.audience : ""}
          </p>
          <p className="text-[18px] font-extrabold text-ink">{challenge.question}</p>
          {challenge.sourceUnverified && playable && <p className="sub">Shared from a user-provided game record.</p>}
        </div>

        <div className="mt-3 w-full max-w-[380px]">
          {engineMode && playable && <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-sm font-extrabold" role="status">
              {loadingLine ? "Opening position…" : ready ? "Line complete" : busy ? step + 1 >= (progress?.target ?? 3) ? "Locking final move…" : "Stockfish is defending…" : error && selected ? "Move pending — retry below" : step ? last?.by === "engine" ? `Engine replied ${last.san} — your turn (${step+1}/${progress?.target ?? 3})` : "Your turn" : "Find your first move"}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <div className="flex gap-1" aria-hidden="true">{Array.from({length: progress?.target ?? 3}, (_, i) => <span key={i} className={"h-1.5 w-4 rounded-full " + (i < step ? "bg-ink" : "bg-ink/20")}/>)}</div>
              <span className="text-xs font-bold tabular-nums">{step}/{progress?.target ?? 3} moves</span>
            </div>
          </div>}
          {engineMode && playable && !step && !selected && !busy && user && <p className="mb-2 text-xs font-semibold">Preview your move, then press Play. No takebacks after confirmation.</p>}
          <ChessBoard fen={selected?.fen || boardFen} orientation={challenge.sideToMove} animateLast={!!animatedFen && !selected && animatedFen === boardFen && last?.by === "engine"}
            interactive={playable && !selected && !busy && !loadingLine && !ready && !needsAccept}
            readOnly={!playable || !!selected || busy || loadingLine || ready || needsAccept}
            highlightLast={selected ?? (last ? {from: last.uci.slice(0, 2), to: last.uci.slice(2, 4)} : undefined)} onMoveSelect={onPick} />
          {selected ? (
            <div className="flex items-center justify-between gap-2 pt-2">
              <p className="text-sm font-extrabold" role="status">Your move: {san}</p>
              <button type="button" className="text-sm font-bold underline" onClick={change} disabled={busy || guestBusy || (engineMode && !!error)}>Change</button>
            </div>
          ) : !engineMode && <MoveMeta sideToMove={challenge.sideToMove} moveNumber={challenge.moveNumber} />}
          {engineMode && progress && step > 0 && <div className="mt-2 flex flex-wrap items-center gap-1" aria-label="Your committed line">
            {progress.moves.map((m, i) => <span key={i} className={"rounded-md px-2 py-1 font-mono text-xs font-bold " + (m.by === "player" ? "bg-cream border border-ink" : "bg-ink/10")} title={m.by === "player" ? "Your move" : "Stockfish defense"}>{m.san}</span>)}
          </div>}
        </div>

        <div className="mt-auto w-full max-w-[380px] space-y-3 pt-5">
          {v1Mode && publicVisitor && playable && !user && !needsName && selected && challenge.linkScope !== "legacy" && <GuestPlay onBusyChange={setGuestBusy} share={token} label={engineMode ? "Continue as guest" : "Play as guest"} onReady={async()=>{
            if(engineMode){
              await v1Request<LineState>(`/shares/${token}/line`,"POST",{step:0,uci:selected.uci});
            }else{
              await v1Request(`/shares/${token}/attempts`,"POST",{uci:selected.uci});
              clearPending(token);
              router.replace("/reveal/"+token);
            }
          }}/>}
          {playable && !user && <InAppNotice compact={!selected} url={selected && typeof window !== "undefined" ? location.origin + returnPath(selected) : undefined} />}
          <Feedback error={acceptError || lineLoadError || error} />
          {engineMode && playable && step > 0 && !selected && !loadingLine && <div>
            <button type="button" className="text-sm font-bold underline underline-offset-2" aria-expanded={addReasoning} onClick={() => setAddReasoning(v => !v)} disabled={busy}>{addReasoning ? "Hide reasoning" : reasoning ? "Edit reasoning" : "+ Add your reasoning (optional)"}</button>
            {addReasoning && <textarea aria-label="Your reasoning" className="field mt-2 h-16 resize-none !text-sm" maxLength={240} value={reasoning} onChange={e => setReasoning(e.target.value)} placeholder="What was your idea?" disabled={busy}/>}
          </div>}
          {owner ? <Button href={"/responses/" + (challenge.canonicalId || token)}>See results →</Button>
            : played ? <Button href={"/reveal/" + token}>See your move →</Button>
            : needsAccept && acceptError ? <Button onClick={retryAccept} disabled={busy}>Try again</Button>
            : engineMode && lineLoadError ? <Button onClick={() => {setLineLoadError(""); setLineRefreshing(true); setLineRetry(n => n + 1);}}>Reload challenge</Button>
            : engineMode && ready ? <Button onClick={finish} disabled={busy || loadingLine}>{busy ? "Submitting…" : "Submit my line"}</Button>
            : !engineMode || !user || shareExisting || (selected && !busy) ? <Button variant={!user && selected && publicVisitor && v1Mode && !needsName && challenge.linkScope !== "legacy" ? "secondary" : undefined} onClick={() => void onLock()} disabled={busy || guestBusy || needsAccept || loadingLine || (!selected && !shareExisting)}>
                {busy ? "Locking…" : needsAccept || loadingLine ? "Opening position…" : shareExisting ? "Share my move"
                  : error ? "Retry submission" : !selected ? "Lock in move"
                    : user ? (engineMode ? "Play " : "Lock in ") + san : "Sign in to lock in " + san}
              </Button> : null}
          {publicVisitor && playable && <p className="sub text-center">{challenge.linkScope==="default"||challenge.linkScope==="named"?(engineMode ? "Your moves and optional reasoning are" : "Your move is") + " visible to the creator and others who play this link after they submit.":challenge.publicListed?"Your move is sent to the creator and contributes to public community totals.":"Your move is sent to the creator."}</p>}
          {engineMode && playable && step > 0 && !ready && !selected && !busy && !loadingLine && <button type="button" className="block w-full py-2 text-center text-sm font-extrabold underline underline-offset-4" onClick={() => void finish()}>{step === 1 ? "Submit first move only" : "Submit partial line"}</button>}
          <p className="text-center text-[13px] font-bold text-ink">
            {engineMode ? user ? "No hints or takebacks." : "Play as a guest or sign in to lock in your first move." : <>
            {owner || played ? "One move. No takebacks."
              : shareExisting ? "You already played. Share that move here instead of playing again."
              : !selected ? "Tap a piece and its destination. One move. No takebacks."
                : !user ? "Your move stays hidden until you lock it in."
                  : restored && selected === restored ? "You picked this before signing in. Lock it in, or change it."
                    : "One move. No takebacks after locking it in."}</>}
          </p>
        </div>
      </div>
    </PhoneShell>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { publicProfileHref } from "@/lib/public-social";
import { useApp } from "@/lib/store";
import { buildConversations, chatUrl } from "@/lib/conversations";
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
  const chat = isPrivate ? buildConversations(app).find(c => c.positions.some(d => d.share === id)) : undefined;
  const back = chat ? chatUrl(chat.id) + "?position=" + encodeURIComponent(id) : "/inbox";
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
  const [lineLoadError, setLineLoadError] = useState("");
  const [lineRetry, setLineRetry] = useState(0);
  const [lineRefreshing, setLineRefreshing] = useState(false);
  const [reasoning, setReasoning] = useState("");
  const progress = line && !line.finished ? line : undefined;
  const step = progress?.moves.filter(m => m.by === "player").length || 0;
  const ready = !!progress?.ready;
  const [acceptError, setAcceptError] = useState("");
  const [busy, setBusy] = useState(false);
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
  async function onLock() {
    if (submitting.current || needsAccept || (!move && !shareExisting)) return;
    if (!user) {
      if (!move) return;
      submitting.current = true;
      setBusy(true);
      savePending(token, move.uci);
      if (publicVisitor) trackShare(token, "signin");
      router.push((needsName ? "/username?next=" : "/sign-in?next=") + encodeURIComponent(returnPath(move)));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (shareExisting) await act("attach", { share: token });
      else if (move && engineMode) {
        const state = await v1Request<LineState>(`/shares/${token}/line`, "POST", { step, uci: move.uci });
        setLine(state);
        clearPending(token);
        setMove(null);
        if (!state.finished) {
          submitting.current = false;
          setBusy(false);
          return;
        }
        await act("accept", { share: token });
      }
      else if (move) await lockMove(token, move.uci);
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
    if (submitting.current || !step) return;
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
  const san = move?.san.replace(/[+#]$/, "");
  const selected = playable ? move : null;
  const kicker = owner || played ? null : challenge.audience === "Personal chat"
    ? "@" + challenge.creator + " sent you a position"
    : challenge.audience && challenge.audience !== "Public link"
      ? "@" + challenge.creator + " sent this to " + challenge.audience
      : null;

  return (
    <PhoneShell bg="lime" className="position-invitation">
      <TopBar center={<Logo />} left={back ? <IconButton href={back} label="Back to chat">←</IconButton> : undefined} />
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

        <div className="mt-3 w-full max-w-[380px]">
          <ChessBoard fen={selected?.fen || boardFen} orientation={challenge.sideToMove}
            interactive={playable && !selected && !busy && !loadingLine && !ready}
            readOnly={!playable || !!selected || busy || loadingLine || ready}
            highlightLast={selected ?? (last ? {from: last.uci.slice(0, 2), to: last.uci.slice(2, 4)} : undefined)} onMoveSelect={onPick} />
          {selected ? (
            <div className="flex items-center justify-between gap-2 pt-2">
              <p className="text-sm font-extrabold" role="status">Your move: {san}</p>
              <button type="button" className="text-sm font-bold underline" onClick={change} disabled={busy}>Change</button>
            </div>
          ) : engineMode && playable ? <p className="pt-2 text-sm font-bold" role="status">
            {loadingLine ? "Opening your challenge…" : ready ? "Your line is ready." : busy ? "Stockfish is defending…" : step ? "Find your follow-up." : "Find your first move."}
          </p> : <MoveMeta sideToMove={challenge.sideToMove} moveNumber={challenge.moveNumber} />}
          {engineMode && progress && step > 0 && <div className="mt-2 rounded-xl border-2 border-ink bg-cream p-3 space-y-2">
            <div className="flex justify-between text-sm font-bold"><span>Your line</span><span>{step}/{progress.target} moves</span></div>
            <div className="flex flex-wrap gap-1">{progress.moves.map((m, i) => <span key={i} className={"rounded-md px-2 py-1 font-mono text-xs font-bold " + (m.by === "player" ? "bg-violet-soft" : "bg-ink/10")} title={m.by === "player" ? "Your move" : "Engine defense"}>{m.san}</span>)}</div>
            <p className="text-xs font-semibold">{ready ? "Complete — submit to see the results." : "Stockfish played the defense. No takebacks."}</p>
          </div>}
        </div>

        <div className="mt-3 w-full max-w-[380px] rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-3 shadow-hard-sm">
          <p className="truncate font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/70">
            {v1Mode && !challenge.owner.startsWith("sample-") ? <Link href={publicProfileHref(challenge.creator)} className="underline underline-offset-2">@{challenge.creator}</Link> : "@"+challenge.creator}
            {challenge.audience && challenge.audience !== "Personal chat" ? " · " + challenge.audience : ""}
          </p>
          <p className="text-[18px] font-extrabold text-ink">{challenge.question}</p>
          {challenge.sourceUnverified && playable && <p className="sub">Shared from a user-provided game record.</p>}
        </div>

        <div className="mt-auto w-full max-w-[380px] space-y-3 pt-5">
          {playable && !user && <InAppNotice compact={!selected} url={selected && typeof window !== "undefined" ? location.origin + returnPath(selected) : undefined} />}
          <Feedback error={acceptError || lineLoadError || error} />
          {engineMode && playable && step > 0 && <label className="block text-sm font-bold">
            Your reasoning · optional
            <textarea className="field mt-1 h-16 resize-none !text-sm" maxLength={240} value={reasoning} onChange={e => setReasoning(e.target.value)} placeholder="What was your idea?" disabled={busy}/>
          </label>}
          {owner ? <Button href={"/responses/" + (challenge.canonicalId || token)}>See results →</Button>
            : played ? <Button href={"/reveal/" + token}>See your move →</Button>
            : needsAccept && acceptError ? <Button onClick={retryAccept} disabled={busy}>Try again</Button>
            : engineMode && ready && !lineLoadError ? <Button onClick={finish} disabled={busy || loadingLine}>{busy ? "Submitting…" : "Submit my line"}</Button>
            : engineMode && lineLoadError ? <Button onClick={() => {setLineLoadError(""); setLineRefreshing(true); setLineRetry(n => n + 1);}}>Reload challenge</Button>
            : <Button onClick={onLock} disabled={busy || needsAccept || loadingLine || (!selected && !shareExisting)}>
                {busy ? engineMode ? "Stockfish is defending…" : "Locking…" : needsAccept || loadingLine ? "Opening position…" : shareExisting ? "Share my move"
                  : error ? "Retry submission" : !selected ? "Lock in move"
                    : user ? (engineMode ? "Play " : "Lock in ") + san : "Sign in to lock in " + san}
              </Button>}
          {engineMode && playable && step > 0 && !ready && <Button variant="secondary" disabled={busy || loadingLine} onClick={finish}>{step === 1 ? "Submit first move only" : "Submit partial line"}</Button>}
          <p className="text-center text-[13px] font-bold text-ink">
            {engineMode ? "Up to three moves against engine defense. No hints or takebacks." : <>
            {owner || played ? "One move. No takebacks."
              : shareExisting ? "You already played. Share that move here instead of playing again."
              : !selected ? "Tap a piece and its destination. One move. No takebacks."
                : !user ? "Your move stays hidden until you sign in and lock it in."
                  : restored && selected === restored ? "You picked this before signing in. Lock it in, or change it."
                    : "One move. No takebacks after locking it in."}</>}
          </p>
        </div>
      </div>
    </PhoneShell>
  );
}

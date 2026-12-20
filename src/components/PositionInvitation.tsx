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
import { v1Mode } from "@/lib/api/compat";
import { clearPending, readPending, restoreMove, savePending, type PickedMove } from "@/lib/pending-move";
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

function InvitationBoard({ challenge, owner, played, publicVisitor, back }: {
  challenge: ChallengeView; owner: boolean; played: boolean; publicVisitor: boolean; back?: string;
}) {
  const { act, lockMove, user, needsName } = useApp();
  const router = useRouter();
  const path = usePathname();
  const token = challenge.token;
  const [restored] = useState(() => typeof window === "undefined" ? undefined :
    restoreMove(challenge.fen, new URLSearchParams(location.search).get("move") ?? readPending(token)));
  const [move, setMove] = useState<PickedMove | null>(restored ?? null);
  const [error, setError] = useState("");
  const [acceptError, setAcceptError] = useState("");
  const [busy, setBusy] = useState(false);
  const accepting = useRef(false);
  const submitting = useRef(false);
  const pickReported = useRef(false);
  const needsAccept = !!user && !owner && !played && !challenge.accepted;
  const shareExisting = !owner && !played && !!challenge.alreadyPlayed;
  const playable = !owner && !played && !shareExisting;

  // Resolve the delivery on this same screen. In particular, accepting a second
  // audience may reveal a previous canonical attempt rather than allow another.
  useEffect(() => {
    if (!needsAccept || accepting.current) return;
    accepting.current = true;
    void act("accept", { share: token }).catch(e => setAcceptError(errorMessage(e)));
  }, [needsAccept, act, token]);
  useEffect(() => {
    if (v1Mode && playable) warmEngine();
  }, [playable]);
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
      else if (move) await lockMove(token, move.uci);
      clearPending(token);
      router.replace("/reveal/" + token);
    } catch (e) {
      setError(errorMessage(e));
      submitting.current = false;
      setBusy(false);
    }
  }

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
            Your move.
          </h1>
          <Sparkle className="absolute -right-6 top-3" size={11} />
        </div>

        <div className="mt-3 w-full max-w-[380px]">
          <ChessBoard fen={selected?.fen || challenge.fen} orientation={challenge.sideToMove}
            interactive={playable && !selected && !busy}
            readOnly={!playable || !!selected || busy}
            highlightLast={selected ?? undefined} onMoveSelect={onPick} />
          {selected ? (
            <div className="flex items-center justify-between gap-2 pt-2">
              <p className="text-sm font-extrabold" role="status">Your move: {san}</p>
              <button type="button" className="text-sm font-bold underline" onClick={change} disabled={busy}>Change</button>
            </div>
          ) : <MoveMeta sideToMove={challenge.sideToMove} moveNumber={challenge.moveNumber} />}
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
          <Feedback error={acceptError || error} />
          {owner ? <Button href={"/responses/" + (challenge.canonicalId || token)}>See results →</Button>
            : played ? <Button href={"/reveal/" + token}>See your move →</Button>
            : needsAccept && acceptError ? <Button onClick={retryAccept} disabled={busy}>Try again</Button>
            : <Button onClick={onLock} disabled={busy || needsAccept || (!selected && !shareExisting)}>
                {busy ? "Locking…" : needsAccept ? "Opening position…" : shareExisting ? "Share my move"
                  : error ? "Retry submission" : !selected ? "Lock in move"
                    : user ? "Lock in " + san : "Sign in to lock in " + san}
              </Button>}
          <p className="text-center text-[13px] font-bold text-ink">
            {owner || played ? "One move. No takebacks."
              : shareExisting ? "You already played. Share that move here instead of playing again."
              : !selected ? "Tap a piece and its destination. One move. No takebacks."
                : !user ? "Your move stays hidden until you sign in and lock it in."
                  : restored && selected === restored ? "You picked this before signing in. Lock it in, or change it."
                    : "One move. No takebacks after locking it in."}
          </p>
        </div>
      </div>
    </PhoneShell>
  );
}

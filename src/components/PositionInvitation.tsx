"use client";

import { useEffect, useRef } from "react";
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

export function PositionInvitation({ id, privatePreview = false }: { id: string; privatePreview?: boolean }) {
  const { challenge, owner, attempt, problem, user, sender } = useChallenge(id);
  const app = useApp();
  const {act} = app;
  const visitor = !!challenge && !owner && !attempt;
  const publicVisitor = visitor && challenge.audience === "Public link" && !privatePreview;
  const chat = privatePreview ? buildConversations(app).find(c => c.positions.some(d => d.share === id)) : undefined;
  const back = chat ? chatUrl(chat.id) + "?position=" + encodeURIComponent(id) : "/inbox";
  const read = useRef<string | undefined>(undefined);
  const delivery = privatePreview ? app.deliveries.find(d => d.share === id && !d.read && !d.owner)?.id : undefined;
  useEffect(() => {
    if (delivery && read.current !== delivery) {
      read.current = delivery;
      void act("readDelivery", { delivery }).catch(() => { read.current = undefined; });
    }
  }, [delivery, act]);
  // Count the open once the link resolves to a playable position, then drop ?s= so it isn't reshared.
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
  const action = owner
    ? "See results"
    : attempt
      ? "See your move"
      : challenge.alreadyPlayed ? "Share your move" : "Play your move";
  const path = owner
    ? "/responses/" + (challenge.canonicalId || id)
    : attempt
      ? "/reveal/" + id
      : "/play/" + id;
  const kicker =
    owner || attempt
      ? null
      : challenge.audience === "Personal chat"
        ? "@" + challenge.creator + " sent you a position"
        : challenge.audience && challenge.audience !== "Public link"
          ? "@" + challenge.creator + " sent this to " + challenge.audience
          : null;
  return (
    <PhoneShell bg="lime" className="position-invitation">
      <TopBar center={<Logo />} left={privatePreview ? <IconButton href={back} label="Back to chat">←</IconButton> : undefined} />
      <div className="flex flex-1 flex-col items-center px-5 pb-8 pt-4">
        {kicker && (
          <p className="mt-1 max-w-full truncate rounded-full border-2 border-ink bg-cream px-3 py-1 text-[13px] font-extrabold text-ink shadow-hard-sm animate-pop">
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

        <div className="mt-3 w-full max-w-[380px] animate-pop">
          <ChessBoard fen={challenge.fen} orientation={challenge.sideToMove} />
          <MoveMeta sideToMove={challenge.sideToMove} moveNumber={challenge.moveNumber} />
        </div>

        <div className="mt-3 w-full max-w-[380px] rounded-2xl border-[2.5px] border-ink bg-cream px-4 py-3 shadow-hard-sm">
          <p className="truncate font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/70">
            @{challenge.creator}
            {challenge.audience && challenge.audience !== "Personal chat" ? " · " + challenge.audience : ""}
          </p>
          <p className="text-[18px] font-extrabold text-ink">{challenge.question}</p>
        </div>

        <div className="mt-auto w-full max-w-[380px] space-y-3 pt-5">
          {visitor && !user && <InAppNotice compact />}
          <Button href={path}>
            {action} <span aria-hidden>→</span>
          </Button>
          <p className="text-center text-[13px] font-bold text-ink">
            {visitor && !user
              ? "Pick your move first. Sign in to lock it in."
              : "One move. No takebacks."}
          </p>
        </div>
      </div>
    </PhoneShell>
  );
}

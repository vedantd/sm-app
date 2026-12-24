"use client";
import { use, useState } from "react";
import Link from "next/link";
import { ChatAvatar } from "@/components/social/ChatAvatar";
import { UiIcon } from "@/components/UiIcon";
import { PushPrompt } from "@/components/PushPrompt";
import { GuestClaim } from "@/components/GuestPlay";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";
import { PositionDiscussion } from "@/components/PositionDiscussion";
import { PublicCommunityStats } from "@/components/public-social/CommunityStats";
import { PositionReview, type ReviewRequest } from "@/components/PositionReview";
import { differentContinuation } from "@/lib/position-review";
import { lineVerdict, groupResponses } from "@/lib/line-results";
import { useApp } from "@/lib/store";
import { useSendBack } from "@/lib/use-send-back";
import { v1Mode } from "@/lib/api/compat";
import { publicProfileHref } from "@/lib/public-social";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ChallengeAccess key={id} id={id}>
      {(c, attempt) => attempt && <Reveal key={c.token} c={c} mine={attempt} />}
    </ChallengeAccess>
  );
}

function Reveal({ c, mine }: { c: ChallengeView; mine: Reply }) {
  const app = useApp();
  const [selected, setSelected] = useState<string>();
  const [request, setRequest] = useState<ReviewRequest>();
  function loadReview(id: string, ply?: number, play?: boolean) { setRequest(prev => ({id, ply, play, n:(prev?.n ?? 0)+1})); }
  const sendBack = useSendBack();
  const thread=app.threads.find(t=>t.id===c.threadId);
  const others = c.replies.filter(r => r.playerId !== mine.playerId && r.playerId !== c.owner);
  const friend = others.find(r => r.playerId === selected);
  return (
    <PhoneShell bg="cream" className="reveal-social-shell">
      <TopBar center={<Logo />} right={<IconButton label="Close" href="/home">✕</IconButton>} />
      <main className="flow reveal-social text-center">
        <PositionReview c={c} mine={mine} selected={friend} request={request} onRequest={loadReview} social={<>
        {mine.reasoning && <blockquote className="reveal-note text-left"><p className="eyebrow">Your reasoning</p><p className="mt-1 font-semibold">“{mine.reasoning}”</p></blockquote>}
        {c.note && (
          <blockquote className="reveal-note text-left">
            <p className="eyebrow">@{c.creator}’s note</p>
            <p className="mt-1 font-semibold">{c.note}</p>
          </blockquote>
        )}
        {others.length > 0 && <section className="reveal-group-moves text-left" aria-label="Other players’ responses">
          <div className="review-subheading"><h2>Other players’ responses</h2><span>{others.length} {others.length === 1 ? "player" : "players"}</span></div>
          {others.some(r => differentContinuation(mine,r)) && <p className="review-comparison-note">Someone found your first move, but calculated a different continuation.</p>}
          {groupResponses(others,"moves").map(group => <details key={group.key} className="social-move-group" open={others.length <= 4}>
            <summary><strong className="font-mono">{group.label}</strong><span>{group.replies.length} {group.replies.length === 1 ? "player" : "players"}{group.key === mine.uci ? " · Same as you" : ""}</span></summary>
          <ul>
            {group.replies.map(r => {
              const verdict = r.line && lineVerdict(r);
              return <li key={r.playerId}><button className="flex w-full items-center gap-2 text-left" aria-pressed={selected === r.playerId} onClick={() => {
                setSelected(r.playerId);
                loadReview("friend",0,true);
                requestAnimationFrame(() => document.getElementById("position-review-board")?.scrollIntoView({block:"start", behavior:"instant"}));
              }}><ChatAvatar title={r.handle} small/><span className="flex-1 min-w-0 truncate font-bold">@{r.handle}{r.guest ? " · guest" : ""}</span><strong className="font-mono">{r.san}</strong>{verdict ? <span className={"challenge-quality " + verdict.tone}>{verdict.label}</span> : r.uci === mine.uci ? <span className="reveal-match">Same as you</span> : null}<UiIcon name="play"/></button></li>;
            })}
          </ul>
          </details>)}
          {friend?.reasoning && <p className="sub mt-2">@{friend.handle}: “{friend.reasoning}”</p>}
        </section>}
        {!app.guest && <Link href={sendBack} className="reveal-sendback">
          <span className="min-w-0"><strong>Send one back</strong><small>{app.user?.chesscom || app.user?.lichess ? "Share one of your own highlights." : "Find the moves worth sharing from your games."}</small></span><span aria-hidden>→</span>
        </Link>}
        {app.guest && <GuestClaim next={sendBack} highlight/>}
        <Link className="reveal-replay" href={"/ending/" + c.token}>
          <span className="replay-symbol" aria-hidden>▶</span>
          <span className="text-left flex-1"><strong>See how the game ended</strong><small>Replay the actual game</small></span>
          <span aria-hidden>→</span>
        </Link>
        {v1Mode && c.publicListed && <PublicCommunityStats token={c.token} mine={mine.uci}/>}
        </>}/>
        {v1Mode && !app.guest && <PushPrompt context="inbox"/>}
        {thread && !app.guest && <PositionDiscussion key={thread.id} thread={thread}/>}
        {v1Mode && !c.owner.startsWith("sample-") && <Link className="text-sm font-bold underline" href={publicProfileHref(c.creator)}>@{c.creator}’s profile</Link>}
      </main>
    </PhoneShell>
  );
}

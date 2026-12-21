"use client";
import { use, useMemo, useState } from "react";
import Link from "next/link";
import { buildConversations, threadChatHref } from "@/lib/conversations";
import { Button } from "@/components/Button";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";
import { FriendButton } from "@/components/social/Controls";
import { PublicCommunityStats } from "@/components/public-social/CommunityStats";
import { ChallengeAnalysis } from "@/components/ChallengeAnalysis";
import { lineVerdict } from "@/lib/line-results";
import { useApp } from "@/lib/store";
import { useSendBack } from "@/lib/use-send-back";
import { relationship } from "@/lib/social-types";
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
  const chats = useMemo(() => buildConversations(app), [app]);
  const [selected, setSelected] = useState<string>();
  const [request, setRequest] = useState<{id: string; n: number}>();
  const sendBack = useSendBack(c);
  const replyHref = c.threadId ? threadChatHref(chats, c.threadId, true) : undefined;
  const friendsWithOwner =
    relationship(app.friends, app.user?.id ?? "", c.owner)?.status === "accepted";
  const creator = v1Mode && !c.owner.startsWith("sample-") ? <Link className="underline underline-offset-2" href={publicProfileHref(c.creator)}>@{c.creator}</Link> : "@"+c.creator;
  const same = c.answerUci === mine.uci;
  const others = c.replies.filter(r => r.playerId !== mine.playerId && r.playerId !== c.owner);
  const quality = mine.line ? lineVerdict(mine) : undefined;
  const friend = others.find(r => r.playerId === selected);
  const title = quality?.label ?? (same ? "Same move." : "Different ideas.");
  return (
    <PhoneShell bg="cream" className="reveal-social-shell">
      <TopBar center={<Logo />} right={<IconButton label="Close" href="/inbox">✕</IconButton>} />
      <main className="flow reveal-social text-center">
        <header className={"challenge-verdict " + (quality?.tone ?? (same ? "good" : "neutral"))}>
          <p className="eyebrow">Response locked in</p>
          <h1 className="text-xl font-extrabold leading-tight">{title}</h1>
          {quality && <p className="text-sm font-semibold">{quality.detail}</p>}
          <p className="text-sm">You played <strong>{mine.san}</strong>. {creator} played <strong>{c.answerSan}</strong>.</p>
        </header>
        <section className="result-board-panel !gap-3">
          <ChallengeAnalysis c={c} mine={mine} selected={friend} request={request}/>
        </section>
        {mine.reasoning && <blockquote className="reveal-note text-left"><p className="eyebrow">Your reasoning</p><p className="mt-1 font-semibold">“{mine.reasoning}”</p></blockquote>}
        {others.length > 0 && <section className="reveal-group-moves text-left" aria-label="Friends' responses">
          <div className="flex justify-between gap-2 items-center"><strong>Friends’ responses</strong><span className="sub">{others.length}</span></div>
          <ul>
            {others.map(r => {
              const verdict = r.line && lineVerdict(r);
              return <li key={r.playerId}><button className="flex w-full items-center gap-2 text-left" aria-pressed={selected === r.playerId} onClick={() => {
                setSelected(r.playerId);
                setRequest(prev => ({id:"friend",n:(prev?.n ?? 0)+1}));
                requestAnimationFrame(() => document.querySelector('[aria-label="Challenge analysis"]')?.scrollIntoView({block:"nearest", behavior:"smooth"}));
              }}><span className="flex-1 min-w-0 truncate font-bold">@{r.handle}</span><strong className="font-mono">{r.san}</strong>{verdict ? <span className={"challenge-quality " + verdict.tone}>{verdict.label}</span> : r.uci === mine.uci ? <span className="reveal-match">Same as you</span> : null}<span aria-hidden>›</span></button></li>;
            })}
          </ul>
          {friend?.reasoning && <p className="sub mt-2">@{friend.handle}: “{friend.reasoning}”</p>}
        </section>}
        {v1Mode && c.publicListed && <PublicCommunityStats token={c.token} mine={mine.uci}/>}
        {c.note && (
          <blockquote className="reveal-note text-left">
            <p className="eyebrow">@{c.creator}’s note</p>
            <p className="mt-1 font-semibold">{c.note}</p>
          </blockquote>
        )}
        <Link className="reveal-replay" href={"/ending/" + c.token}>
          <span className="replay-symbol" aria-hidden>▶</span>
          <span className="text-left flex-1"><strong>See how the game ended</strong><small>Replay the actual game</small></span>
          <span aria-hidden>→</span>
        </Link>
        {replyHref && <Button href={replyHref}>Reply in chat</Button>}
        <Link href={sendBack} className="reveal-sendback">
          <span className="min-w-0"><strong>Send one back</strong><small>{app.games.length ? "Pick a moment from your own games." : "Import your own game and challenge a friend."}</small></span><span aria-hidden>→</span>
        </Link>
        {!c.owner.startsWith("sample-") && !friendsWithOwner && (
          <div className="flex items-center justify-center gap-2 text-sm font-bold flex-wrap">
            <span>Play @{c.creator} again?</span>
            <FriendButton person={{ id: c.owner, handle: c.creator }} />
          </div>
        )}
      </main>
    </PhoneShell>
  );
}

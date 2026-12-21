"use client";
import { use, useMemo, useState } from "react";
import Link from "next/link";
import { buildConversations, threadChatHref } from "@/lib/conversations";
import { Button } from "@/components/Button";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { MoveComparison } from "@/components/MoveComparison";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";
import { FriendButton } from "@/components/social/Controls";
import { PublicCommunityStats } from "@/components/public-social/CommunityStats";
import { LineAssessment, SubmittedLines, PracticeDefense } from "@/components/LineResponse";
import { RevealSummary } from "@/components/RevealSummary";
import { useApp } from "@/lib/store";
import { useLocalEvaluation } from "@/lib/use-local-evaluation";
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
  const [analysis, setAnalysis] = useState(false);
  const { evaluation, grading, failed, retry } = useLocalEvaluation(c, [mine.uci], analysis, [mine.uci]);
  const sendBack = useSendBack(c);
  const replyHref = c.threadId ? threadChatHref(chats, c.threadId, true) : undefined;
  const friendsWithOwner =
    relationship(app.friends, app.user?.id ?? "", c.owner)?.status === "accepted";
  const creator = v1Mode && !c.owner.startsWith("sample-") ? <Link className="underline underline-offset-2" href={publicProfileHref(c.creator)}>@{c.creator}</Link> : "@"+c.creator;
  const same = c.answerUci === mine.uci;
  const others = c.replies.filter(r => r.playerId !== mine.playerId && r.playerId !== c.owner);
  const matched = others.filter(r => r.uci === mine.uci);
  const title = same ? "Same move." : "Different ideas.";
  return (
    <PhoneShell bg="cream" className="reveal-social-shell">
      <TopBar center={<Logo />} right={<IconButton label="Close" href="/inbox">✕</IconButton>} />
      <main className="flow reveal-social text-center">
        <p className="eyebrow">{mine.line ? "Response locked in" : "Move locked in"}</p>
        <header className={"reveal-social-heading " + (same ? "match" : "")}>
          <h1 className="title"><em>{title}</em></h1>
          <p className="font-semibold">
            {same ? <>You and {creator} played {mine.san}.</> : <>You played {mine.san}. {creator} played {c.answerSan}.</>}
          </p>
        </header>
        <MoveComparison fen={c.fen} side={c.sideToMove}
          left={{label:"You", san:mine.san, uci:mine.uci}}
          right={{label:"@" + c.creator, san:c.answerSan, uci:c.answerUci}} />
        {mine.line && <LineAssessment reply={mine}/>}
        <section className="reveal-analysis text-left">
          <button type="button" className="reveal-analysis-toggle" aria-expanded={analysis} onClick={() => setAnalysis(v => !v)}>
            <span>{analysis ? "Hide chess analysis" : "Explore the chess analysis"}</span><span aria-hidden>{analysis ? "−" : "+"}</span>
          </button>
          {analysis && <div className="reveal-analysis-body">
            {evaluation?.grades[mine.uci] ? <RevealSummary c={c} e={evaluation} mine={mine} /> :
              failed ? <p className="sub">Analysis unavailable. <button className="underline font-bold" onClick={retry}>Try again</button></p> :
              <p className="sub" role="status">{grading ? "Analyzing moves on your device…" : "Chess analysis is unavailable for this position."}</p>}
          </div>}
        </section>
        {(mine.line || c.intendedLine?.length) ? <SubmittedLines c={c} replies={[mine, ...others]} assessed={mine.playerId}/> : null}
        {mine.line && <PracticeDefense c={c}/>}
        {v1Mode && c.publicListed && <PublicCommunityStats token={c.token} mine={mine.uci}/>}
        {others.length > 0 && !mine.line && (
          <section className="reveal-group-moves text-left" aria-label="Other players' moves">
            <div className="flex flex-wrap justify-between gap-1 items-center">
              <strong>Also played</strong>
              {matched.length > 0 && <span className="text-xs font-bold">{matched.length} matched your move</span>}
            </div>
            <ul>
              {others.map(r => <li key={r.playerId}><span>@{r.handle}</span><strong className="font-mono">{r.san}</strong>{r.uci === mine.uci && <span className="reveal-match">Same as you</span>}</li>)}
            </ul>
          </section>
        )}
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

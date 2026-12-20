"use client";
import { use, useMemo } from "react";
import Link from "next/link";
import { buildConversations, threadChatHref } from "@/lib/conversations";
import { Button } from "@/components/Button";
import { ChallengeAccess } from "@/components/ChallengeAccess";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { Sparkle } from "@/components/Sparkles";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";
import { FriendButton } from "@/components/social/Controls";
import { RevealSummary } from "@/components/RevealSummary";
import { useApp } from "@/lib/store";
import { useLocalEvaluation } from "@/lib/use-local-evaluation";
import { useSendBack } from "@/lib/use-send-back";
import { relationship } from "@/lib/social-types";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ChallengeAccess id={id}>
      {(c, attempt) => attempt && <Reveal c={c} mine={attempt} />}
    </ChallengeAccess>
  );
}
function Reveal({ c, mine }: { c: ChallengeView; mine: Reply }) {
  const app = useApp();
  const chats = useMemo(() => buildConversations(app), [app]);
  const { evaluation, grading } = useLocalEvaluation(c, [mine.uci], true, [mine.uci]);
  const graded = !!evaluation?.grades[mine.uci];
  const sendBack = useSendBack(c);
  const replyHref = c.threadId ? threadChatHref(chats, c.threadId, true) : undefined;
  const friendsWithOwner =
    relationship(app.friends, app.user?.id ?? "", c.owner)?.status === "accepted";
  return (
    <PhoneShell bg="sunburst">
      <TopBar
        center={<Logo />}
        right={
          <IconButton label="Close" href="/inbox">
            ✕
          </IconButton>
        }
      />
      <main className="flow text-center">
        <p className="eyebrow">{c.question}</p>
        {graded && evaluation ? (
          <RevealSummary c={c} e={evaluation} mine={mine} />
        ) : (
          <>
            <ClassicReveal c={c} mine={mine} />
            {grading && (
              <p className="sub animate-pulse" role="status">
                Grading moves…
              </p>
            )}
          </>
        )}
        {!c.owner.startsWith("sample-") && !friendsWithOwner && (
          <div className="flex items-center justify-center gap-2 text-sm font-bold">
            <span>Play @{c.creator} again?</span>
            <FriendButton person={{ id: c.owner, handle: c.creator }} />
          </div>
        )}
        {c.publicListed && <Link className="text-sm font-bold underline" href={"/u/" + c.creator}>Follow @{c.creator} · View public profile</Link>}
        <Link className="text-sm font-bold underline" href={"/ending/" + c.token}>
          See how the game ended
        </Link>
        <div className="reveal-actions">
          <Button href={sendBack}>Send one back</Button>
          {replyHref && (
            <Button variant="secondary" href={replyHref}>
              Reply in chat
            </Button>
          )}
        </div>
      </main>
    </PhoneShell>
  );
}

/** Same-or-different reveal for challenges shared without engine analysis. */
function ClassicReveal({ c, mine }: { c: ChallengeView; mine: Reply }) {
  const same = c.answerUci === mine.uci;
  const friends = c.replies.filter((r) => r.playerId !== mine.playerId);
  const match = friends.find((r) => r.uci === mine.uci);
  const group = new Set([c.answerUci, ...c.replies.map((r) => r.uci)]);
  const title =
    same || match
      ? "Same move."
      : friends.length && group.size === c.replies.length + 1
        ? "All different."
        : "Different ideas.";
  const copy = same
    ? "You and @" + c.creator + " chose the same move."
    : match
      ? "You and " + match.handle + " both played " + mine.san + "."
      : "@" + c.creator + " played " + c.answerSan + ". You played " + mine.san + ".";
  return (
    <>
      <div className="relative mx-auto flex items-center gap-1">
        <Rook size={100} className="rotate-6 animate-float" />
        <Sparkle size={21} />
        <Rook
          size={100}
          color={match && !same ? "coral" : "violet"}
          className="-rotate-6"
        />
      </div>
      <h1 className="title">
        <em>{title}</em>
      </h1>
      <p className="font-semibold">{copy}</p>
      <div className="card divide-y divide-ink/15 !py-1 text-left">
        {[
          ["You", mine.san],
          [c.creator, c.answerSan],
          ...friends.map((r) => [r.handle, r.san]),
        ].map(([name, move], i) => (
          <div key={i + ":" + name} className="flex items-center gap-3 py-2">
            <Rook
              size={32}
              color={i === 0 ? "lime" : i === 1 ? "violet" : "coral"}
            />
            <strong className="flex-1">
              {name}
              {i === 1 && <span className="eyebrow ml-2">Original</span>}
            </strong>
            <span className="font-mono font-bold">{move}</span>
          </div>
        ))}
      </div>
      {!friends.length && <p className="sub">This is your shared result.</p>}
      {c.note && (
        <blockquote className="card card-info text-left">
          <p className="eyebrow">@{c.creator}’s note</p>
          <p className="mt-2 font-semibold">{c.note}</p>
        </blockquote>
      )}
    </>
  );
}

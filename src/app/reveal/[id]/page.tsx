"use client";
import { use, useMemo } from "react";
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
  const { deliveries, friends: relationships, user } = app;
  const chats = useMemo(() => buildConversations(app), [app]);
  const circle = deliveries.find((d) => d.share === c.token)?.circleId;
  const isFriend =
    relationship(relationships, user!.id, c.owner)?.status === "accepted";
  const sendBack = circle
    ? "/games?circle=" + circle
    : isFriend
      ? "/games?friend=" + c.owner
      : "/games";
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
        {c.evaluation?.grades[mine.uci] ? (
          <RevealSummary c={c} e={c.evaluation} mine={mine} />
        ) : (
          <ClassicReveal c={c} mine={mine} />
        )}
        {c.threadId && (
          <Button
            variant="secondary"
            href={threadChatHref(chats, c.threadId) ?? "/inbox"}
          >
            Reply in chat ↗
          </Button>
        )}
        {!c.owner.startsWith("sample-") && (
          <div className="panel text-left space-y-2">
            <p className="eyebrow">Play with them again</p>
            <FriendButton person={{ id: c.owner, handle: c.creator }} />
          </div>
        )}
        <div className="foot">
          <Button href={"/ending/" + c.token}>See how it ended →</Button>
          <Button href={sendBack} variant="ghost">
            ↩ Send one back
          </Button>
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
    ? c.token === "maya32"
      ? "You both took the queen."
      : "You and " + c.creator + " chose the same move."
    : match
      ? "You and " + match.handle + " both played " + mine.san + "."
      : c.creator + " played " + c.answerSan + ". You played " + mine.san + ".";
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
      <div className="panel divide-y divide-ink/15 !bg-cream !py-1 text-left">
        {[
          ["You", mine.san],
          [c.creator, c.answerSan],
          ...friends.map((r) => [r.handle, r.san]),
        ].map(([name, move], i) => (
          <div key={i} className="flex items-center gap-3 py-2">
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
        <blockquote className="panel !bg-violet-soft text-left">
          <p className="eyebrow">{c.creator}’s note</p>
          <p className="mt-2 font-semibold">{c.note}</p>
        </blockquote>
      )}
    </>
  );
}

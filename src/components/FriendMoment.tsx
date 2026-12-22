"use client";

import Link from "next/link";
import { useSocialAction } from "@/components/social/Controls";
import { lineVerdict } from "@/lib/line-results";
import type { RespondedPlayer } from "@/lib/position-results";
import type { ChallengeView, ThreadView } from "@/lib/social-types";
import { useApp } from "@/lib/store";

export const REACTIONS = ["👏", "😂", "🔥", "🤯", "❤️"];

/** Compact context/actions for the selected response; all chess is on the shared board. */
export function FriendMoment({ c, player, thread, chatHref, sendAnother }: {
  c: ChallengeView; player: RespondedPlayer; thread?: ThreadView;
  chatHref?: string; sendAnother?: string;
}) {
  const { user } = useApp();
  const react = useSocialAction();
  const reply = player.reply;
  const handle = player.person.handle;
  const verdict = reply.line ? lineVerdict(reply) : undefined;
  const reacted = (emoji: string) =>
    !!thread?.messages.some(m => m.kind === "reaction" && m.author === user?.id && m.text === emoji);
  return <section className="friend-moment" aria-label={"@" + handle + "'s move"}>
    <header className={"challenge-verdict " + (verdict?.tone ?? (reply.uci === c.answerUci ? "good" : "neutral"))}>
      <div className="flex w-full items-center justify-between gap-2">
        <strong className="truncate">@{handle}{reply.guest ? " · guest" : ""}</strong>
        <span className="font-mono font-bold">{reply.san}</span>
      </div>
      <p className="text-sm font-semibold">{verdict?.label ?? (reply.uci === c.answerUci ? "Same move as you" : "Different move")} · Your move: <strong>{c.answerSan}</strong></p>
      {reply.reasoning && <p className="sub">“{reply.reasoning}”</p>}
    </header>
    {(thread || sendAnother) && <div className="friend-moment-actions">
      {thread && <div className="flex gap-1" aria-label={"React to @" + handle + "'s move"}>
        {REACTIONS.map(emoji => <button key={emoji} className="chip !min-h-9 !px-2" aria-label={"React " + emoji} aria-pressed={reacted(emoji)} disabled={react.busy} onClick={() => void react.run("reaction", {thread:thread.id,text:emoji})}>{emoji}</button>)}
      </div>}
      {chatHref && <Link className="chip" href={chatHref}>Reply to @{handle}</Link>}
      {sendAnother && <Link className="chip" href={sendAnother}>Send @{handle} another</Link>}
    </div>}
    {react.error && <p className="sub" role="alert">{react.error}</p>}
  </section>;
}

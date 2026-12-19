"use client";
/**
 * The sender's moment when a friend answers: one friend, one move, one verdict
 * phrased for the sender, the same Why cards as the reveal, and quick ways to
 * respond (reaction, reply, send another).
 */
import Link from "next/link";
import { GradeBadge } from "@/components/Grades";
import { WhyCard, WhySkeleton } from "@/components/WhyCard";
import { useSocialAction } from "@/components/social/Controls";
import { explainLine } from "@/lib/explain";
import { found, senderVerdict, type Evaluation } from "@/lib/grading";
import type { RespondedPlayer } from "@/lib/position-results";
import type { ChallengeView, ThreadView } from "@/lib/social-types";
import { useApp } from "@/lib/store";
import { useLine } from "@/lib/use-live-eval";

export const REACTIONS = ["👏", "😂", "🔥", "🤯", "❤️"];
const tones = { win: "reveal-win", lose: "reveal-lose", even: "reveal-even" };

export function FriendMoment({
  c,
  ev,
  player,
  thread,
  chatHref,
  sendAnother,
  onShow,
}: {
  c: ChallengeView;
  ev?: Evaluation;
  player: RespondedPlayer;
  thread?: ThreadView;
  chatHref?: string;
  sendAnother?: string;
  onShow: (preset: string) => void;
}) {
  const { user } = useApp();
  const react = useSocialAction();
  const reply = player.reply;
  const handle = player.person.handle;
  const mine = ev?.grades[c.answerUci];
  const theirs = ev?.grades[reply.uci];
  const v = ev && senderVerdict(ev, { uci: c.answerUci }, { handle, uci: reply.uci }, c.token);
  const bestLine = useLine(c.fen, ev && !ev.line ? ev.best : undefined).line ?? ev?.line;
  const theirMiss = !!theirs && !found(theirs);
  const theirLine = useLine(c.fen, theirMiss ? reply.uci : undefined);
  const explain = (uci: string, kind: "best" | "mistake", ucis?: string[]) => {
    if (!ev || !ucis) return;
    const score = kind === "best" ? ev.bestScore : (ev.grades[uci]?.score ?? 0);
    return explainLine({ fen: c.fen, ucis, score, bestScore: ev.bestScore, kind, bestSan: ev.bestSan });
  };
  const theirWhy = theirMiss
    ? explain(reply.uci, "mistake", theirLine.line?.moves.map((m) => m.uci))
    : undefined;
  const bestWhy = explain(ev?.best ?? "", "best", bestLine?.moves.map((m) => m.uci));
  const reacted = (emoji: string) =>
    !!thread?.messages.some((m) => m.kind === "reaction" && m.author === user?.id && m.text === emoji);

  return (
    <section className="friend-moment" aria-label={"@" + handle + "'s move"}>
      <header className={"reveal-verdict-panel " + (v ? tones[v.tone] : "bg-white")}>
        <div className="friend-moment-moves">
          <div className="min-w-0">
            <p className="eyebrow truncate" title={"@" + handle}>
              @{handle} played
            </p>
            <strong className="result-move">{reply.san}</strong>
            <GradeBadge grade={theirs} />
          </div>
          <span className="result-versus">vs</span>
          <div className="min-w-0">
            <p className="eyebrow">Your game move</p>
            <strong className="result-move">{c.answerSan}</strong>
            <GradeBadge grade={mine} />
          </div>
        </div>
        {v ? (
          <>
            <h2 className="reveal-verdict mt-3">{v.title}</h2>
            <p className="reveal-line">{v.line}</p>
          </>
        ) : (
          <p className="reveal-line">
            {reply.uci === c.answerUci ? "Same move as you." : "A different move from yours."}
          </p>
        )}
      </header>
      {(thread || sendAnother) && (
        <div className="friend-moment-actions">
          {thread && (
            <div className="flex gap-1" aria-label={"React to @" + handle + "'s move"}>
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  className="chip !min-h-9 !px-2"
                  aria-pressed={reacted(emoji)}
                  disabled={react.busy}
                  onClick={() => void react.run("reaction", { thread: thread.id, text: emoji })}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          {chatHref && (
            <Link className="chip" href={chatHref}>
              Reply to @{handle}
            </Link>
          )}
          {sendAnother && (
            <Link className="chip" href={sendAnother}>
              Send @{handle} another
            </Link>
          )}
        </div>
      )}
      {react.error && <p className="sub" role="alert">{react.error}</p>}
      {ev && (
        <div className="why-cards">
          {theirMiss &&
            (theirWhy ? (
              <WhyCard
                tone="wrong"
                title={"What goes wrong after @" + handle + "'s " + reply.san}
                why={theirWhy}
                onShow={() => onShow("friend")}
              />
            ) : (
              !theirLine.failed && <WhySkeleton />
            ))}
          {bestWhy ? (
            <WhyCard title={"Why " + ev.bestSan + " works"} why={bestWhy} onShow={() => onShow("best")} />
          ) : (
            <WhySkeleton />
          )}
        </div>
      )}
    </section>
  );
}

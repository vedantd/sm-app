"use client";

import Link from "next/link";
import { useApp } from "@/lib/store";
import type { ChatItem, ChatPosition } from "@/lib/conversations";
import { GradeBadge } from "@/components/Grades";
import { useSocialAction } from "./Controls";
import { PositionThumbnail } from "./PositionThumbnail";
import { chatStamp } from "@/lib/when";

function positionHref(d: ChatPosition) {
  if (d.owner)
    return (
      "/responses/" +
      d.challenge +
      (d.shared && d.conversationId.startsWith("person-")
        ? "?player=" + encodeURIComponent(d.conversationId.slice(7))
        : "")
    );
  return (d.shared ? "/reveal/" : "/play/") + d.share;
}
export const cardId = (d: ChatPosition) => "chat-position-" + d.id;

export function PositionCard({
  d,
  group,
  highlighted,
  reply,
}: {
  d: ChatPosition;
  group: boolean;
  highlighted: boolean;
  reply?: (d: ChatPosition) => void;
}) {
  const { sent, challenges, user } = useApp();
  const challenge =
    challenges.find((c) => c.token === d.share) ??
    challenges.find((c) => c.token === d.challenge);
  const own = sent.find((c) => c.token === d.challenge);
  const played =
    d.owner && !group && d.shared
      ? own?.replies.find((r) => r.playerId === d.conversationId.slice(7))
      : undefined;
  const graded = d.owner ? own : challenge;
  const gradedUci = d.owner
    ? played?.uci
    : challenge?.replies.find((r) => r.playerId === user?.id)?.uci;
  const grade = gradedUci ? graded?.evaluation?.grades[gradedUci] : undefined;
  const { run, busy, error } = useSocialAction();
  const label = d.owner
    ? group
      ? d.progress || "Shared to group"
      : d.shared
        ? played
          ? "Played " + played.san
          : "Move received"
        : d.available
          ? "Awaiting move"
          : "Closed"
    : d.shared
      ? "Played"
      : d.played
        ? "Share existing move"
        : d.available
          ? "Your turn"
          : "Closed";
  const action = d.owner
    ? played
      ? "View their move"
      : "View results"
    : d.shared
      ? "Compare moves"
      : d.played
        ? "Share your move"
        : d.available
          ? "Play position"
          : "View position";
  return (
    <div
      id={cardId(d)}
      className={
        "chat-bubble-wrap " +
        (d.owner ? "chat-mine " : "") +
        (highlighted ? "chat-highlight" : "")
      }
    >
      {group && !d.owner && (
        <span className="chat-author">@{d.creator.handle}</span>
      )}
      <article className="chat-position">
        <div className="chat-card-kicker">
          <span>♟ Position</span>
          <span
            className={
              "chat-status " +
              (!d.owner && !d.played && d.available ? "pill pill-new" : "")
            }
          >
            {label}
          </span>
        </div>
        <div className="chat-position-body">
          {challenge && (
            <PositionThumbnail
              fen={challenge.fen}
              orientation={challenge.sideToMove}
            />
          )}
          <h3>{d.question}</h3>
          <GradeBadge grade={grade} />
        </div>
        <Link href={positionHref(d)} className="chat-card-action">
          {action}
        </Link>
        <div className="chat-card-foot">
          {d.discussion && reply ? (
            <button onClick={() => reply(d)}>Reply</button>
          ) : (
            !d.owner &&
            d.available &&
            !d.shared && <span>Play to reply</span>
          )}
          {!d.owner && !d.played && (
            <button
              disabled={busy}
              onClick={() => void run("dismiss", { delivery: d.id })}
            >
              Dismiss
            </button>
          )}
          <time>{chatStamp(d.at)}</time>
        </div>
        {error && <p className="feedback">{error}</p>}
      </article>
    </div>
  );
}

export function TextBubble({
  item,
  group,
  mine,
  focus,
}: {
  item: Exclude<ChatItem, { kind: "position" }>;
  group: boolean;
  mine: boolean;
  focus: (d: ChatPosition) => void;
}) {
  return (
    <div className={"chat-bubble-wrap " + (mine ? "chat-mine" : "")}>
      {group && !mine && (
        <span className="chat-author">@{item.author.handle}</span>
      )}
      <div className="chat-message-bubble">
        {item.kind === "reply" && (
          <button
            className="chat-quote"
            onClick={() => focus(item.replyTo)}
            aria-label={"Go to position: " + item.replyTo.question}
          >
            <span aria-hidden>♟</span>
            <span>{item.replyTo.question}</span>
          </button>
        )}
        <p>{item.text}</p>
        <div>
          <time>{chatStamp(item.at)}</time>
        </div>
      </div>
    </div>
  );
}

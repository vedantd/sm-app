"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";
import {
  buildConversations,
  chatUrl,
  waitingPositions,
  type ChatItem,
  type Conversation,
  type ChatPosition,
} from "@/lib/conversations";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { GradeBadge } from "@/components/Grades";
import { message as errorText } from "@/components/Flow";
import { Status, useSocialAction } from "./Controls";
import { PositionThumbnail } from "./PositionThumbnail";
import { TabHeader } from "@/components/TabHeader";
import { PushPrompt } from "@/components/PushPrompt";
import { formatWhen } from "@/lib/when";

export function ChatAvatar({
  group,
  title,
  small = false,
}: {
  group?: boolean;
  title: string;
  small?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={
        "chat-avatar " +
        (group ? "chat-avatar-group " : "") +
        (small ? "chat-avatar-small" : "")
      }
    >
      {group ? (
        <>
          <Rook
            color="violet"
            size={small ? 21 : 28}
            className="chat-rook-one"
          />
          <Rook color="lime" size={small ? 22 : 30} className="chat-rook-two" />
        </>
      ) : (
        <span>{title.replace(/^@/, "").slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  );
}

function stamp(at: number) {
  if (!at) return "";
  const d = new Date(at),
    today = new Date();
  if (d.toDateString() === today.toDateString())
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  return d.toDateString() === yesterday.toDateString()
    ? "Yesterday"
    : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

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
const cardId = (d: ChatPosition) => "chat-position-" + d.id;

function PositionCard({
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
          <time>{stamp(d.at)}</time>
        </div>
        {error && <p className="feedback">{error}</p>}
      </article>
    </div>
  );
}

function TextBubble({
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
          <time>{stamp(item.at)}</time>
        </div>
      </div>
    </div>
  );
}

function ConversationPane({ c }: { c: Conversation }) {
  const { act, requests, user } = useApp();
  const router = useRouter();
  const { run, busy, error, notice } = useSocialAction();
  const feed = useRef<HTMLDivElement>(null);
  const previous = useRef("");
  const [replyTo, setReplyTo] = useState<ChatPosition>(),
    [text, setText] = useState(""),
    [sending, setSending] = useState(false),
    [sendError, setSendError] = useState(""),
    [highlight, setHighlight] = useState("");
  const composer = useRef<HTMLInputElement>(null);
  const focusPosition = (d: ChatPosition) => {
    document
      .getElementById(cardId(d))
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlight(d.id);
  };
  const beginReply = (d: ChatPosition) => {
    setReplyTo(d);
    composer.current?.focus();
  };
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => setHighlight(""), 2200);
    return () => clearTimeout(timer);
  }, [highlight]);
  const positionParam = useRef(
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("position"),
  );
  useEffect(() => {
    const target = positionParam.current;
    if (!target) return;
    const d = c.positions.find(
      (d) => d.challenge === target || d.share === target,
    );
    if (!d) return;
    positionParam.current = null;
    previous.current = c.id;
    requestAnimationFrame(() => focusPosition(d));
  }, [c.id, c.positions]);
  const unreadKey = c.unreadIds.join(",");
  useEffect(() => {
    if (!unreadKey) return;
    void act("readActivity", { ids: unreadKey.split(",").slice(0, 500) }).catch(
      () => {},
    );
  }, [act, unreadKey]);
  useEffect(() => {
    const node = feed.current;
    if (!node) return;
    if (
      (previous.current !== c.id && !positionParam.current) ||
      node.scrollHeight - node.scrollTop - node.clientHeight < 220
    )
      node.scrollTop = node.scrollHeight;
    previous.current = c.id;
  }, [c.id, c.items.length]);
  const group = c.group;
  const myRequest = requests.find(
    (r) =>
      r.group?.id === group?.id &&
      r.status === "pending" &&
      ((r.kind === "groupInvite" && r.direction === "incoming") ||
        (r.kind === "groupJoin" && r.direction === "outgoing")),
  );
  const isInvited = group?.myStatus === "invited";
  const pending = group?.myStatus === "requested";
  const memberCount =
    group?.members.filter((m) => m.status === "active").length || 0;
  const inviteCount =
    group?.members.filter((m) => m.status === "invited").length || 0;
  const memberLabel =
    memberCount +
    (memberCount === 1 ? " member" : " members") +
    (inviteCount ? " · " + inviteCount + " invited" : "");
  const canReply = !group?.archived;
  const activeReply =
    replyTo && c.positions.find((d) => d.id === replyTo.id)?.discussion;
  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError("");
    try {
      if (activeReply)
        await act("comment", { thread: activeReply.id, text: body });
      else await act("chatSend", { conversation: c.id, text: body });
      setText("");
      setReplyTo(undefined);
    } catch (e) {
      setSendError(errorText(e));
    } finally {
      setSending(false);
    }
  }
  const shareHref =
    "/games?" + (group ? "circle=" + group.id : "friend=" + c.person!.id);
  return (
    <section className="chat-pane" aria-label={"Conversation with " + c.title}>
      <header className="chat-pane-header">
        <Link className="chat-back" href="/inbox" aria-label="Back to inbox">
          ←
        </Link>
        <ChatAvatar title={c.title} group={c.kind === "group"} small />
        <Link
          className="chat-header-name"
          href={group ? "/circles/" + group.id : "/people/" + c.person!.id}
        >
          <strong>{c.title}</strong>
          <small>
            {group
              ? group.archived
                ? "Archived group"
                : isInvited
                  ? "Group invitation"
                  : pending
                    ? "Request pending"
                    : memberLabel
              : c.canSend
                ? "Friend"
                : "Shared position"}
          </small>
        </Link>
        {group?.myStatus === "active" && (
          <button
            className="chat-info"
            disabled={busy}
            aria-label={group.muted ? "Unmute group" : "Mute group"}
            title={group.muted ? "Unmute group" : "Mute group"}
            onClick={() =>
              void run("circleMute", { circle: group.id, mute: !group.muted })
            }
          >
            {group.muted ? "🔕" : "🔔"}
          </button>
        )}
        <Link
          href={group ? "/circles/" + group.id : "/people/" + c.person!.id}
          className="chat-info"
          aria-label={group ? "Group info" : "Player profile"}
        >
          ⓘ
        </Link>
      </header>
      <div className="chat-feed" ref={feed}>
        {isInvited || pending ? (
          <div className="chat-empty">
            <ChatAvatar title={c.title} group />
            <h2>{c.title}</h2>
            <p>
              {isInvited
                ? "You've been invited to this private group."
                : "Waiting for the group owner to approve your request."}
            </p>
            {pending && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={async () => {
                  if (
                    await run<boolean>("circleLeave", {
                      circle: group!.id,
                      requestId: myRequest?.id,
                      requestOnly: true,
                    })
                  )
                    router.replace("/requests/sent");
                }}
              >
                Cancel request
              </Button>
            )}
            {isInvited && (
              <>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run("circleAnswer", {
                      circle: group!.id,
                      requestId: myRequest?.id,
                      accept: true,
                    })
                  }
                >
                  Join group
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await run("circleAnswer", {
                        circle: group!.id,
                        requestId: myRequest?.id,
                        accept: false,
                      })
                    )
                      router.replace("/inbox");
                  }}
                >
                  Decline
                </Button>
              </>
            )}
            <Status error={error} notice={notice} />
          </div>
        ) : !c.items.length ? (
          <div className="chat-empty">
            <ChatAvatar title={c.title} group={!!group} />
            <h2>{c.title}</h2>
            <p>
              {group
                ? memberCount < 2 && inviteCount > 0
                  ? "Your friends have been invited. Say hello while you wait for them to join."
                  : "Say hello or share a position with the group."
                : c.canSend
                  ? "Say hi or send your first chess position."
                  : "Add them as a friend to start chatting."}
            </p>
          </div>
        ) : (
          <div className="chat-timeline">
            {c.items.map((item, i) => (
              <div key={item.kind + item.id} className="chat-timeline-item">
                {(i === 0 ||
                  new Date(c.items[i - 1].at).toDateString() !==
                    new Date(item.at).toDateString()) && (
                  <div className="chat-date">
                    {new Date(item.at).toLocaleDateString([], {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </div>
                )}
                {item.kind === "position" ? (
                  <PositionCard
                    d={item.position}
                    group={!!group}
                    highlighted={highlight === item.position.id}
                    reply={canReply ? beginReply : undefined}
                  />
                ) : (
                  <TextBubble
                    item={item}
                    group={!!group}
                    mine={item.author.id === user?.id}
                    focus={focusPosition}
                  />
                )}
              </div>
            ))}
          </div>
        )}
        {!isInvited && !pending && <Status error={error} notice={notice} />}
      </div>
      {(c.canSend || activeReply) && !isInvited && !pending ? (
        <footer className="chat-composer">
          {activeReply && replyTo && (
            <div className="chat-reply-context">
              <span>
                Replying to <strong>{replyTo.question}</strong>
              </span>
              <button
                onClick={() => setReplyTo(undefined)}
                aria-label="Cancel reply"
              >
                ×
              </button>
            </div>
          )}
          <form
            className="chat-reply-form"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            {c.canSend && (
              <Link
                href={shareHref}
                className="chat-share-button"
                aria-label="Share a position"
                title="Share a position"
              >
                ♟
              </Link>
            )}
            <input
              ref={composer}
              aria-label={activeReply ? "Reply to position" : "Message"}
              placeholder={activeReply ? "Write a reply" : "Message"}
              value={text}
              maxLength={500}
              onChange={(e) => setText(e.target.value)}
            />
            <button
              aria-label="Send"
              disabled={sending || !text.trim()}
              type="submit"
            >
              ↑
            </button>
          </form>
          {sendError && <p className="feedback">{sendError}</p>}
        </footer>
      ) : (
        !isInvited &&
        !pending &&
        !group && (
          <footer className="chat-composer">
            <Link href={"/people/" + c.person!.id} className="btn btn-primary w-full">
              Add friend to chat
            </Link>
          </footer>
        )
      )}
    </section>
  );
}

type Filter = "all" | "unread" | "people" | "groups" | "turn";
export function ChatInbox({ selectedId }: { selectedId?: string }) {
  const app = useApp();
  const chats = useMemo(() => buildConversations(app), [app]);
  const waiting = useMemo(() => waitingPositions(chats), [chats]);
  const selected = chats.find((c) => c.id === selectedId);
  const [filter, setFilter] = useState<Filter>("all"),
    [query, setQuery] = useState(""),
    [newOpen, setNewOpen] = useState(false);
  const filtered = chats.filter(
    (c) =>
      (c.kind === "group" || c.items.length || c.id === selectedId) &&
      c.title.toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === "all" ||
        (filter === "unread" && !!c.unread) ||
        (filter === "people" && c.kind === "person") ||
        (filter === "groups" && c.kind === "group") ||
        (filter === "turn" && !!c.pending)),
  );
  const filters: [Filter, string][] = [
    ["all", "All"],
    ["unread", "Unread"],
    ["people", "Personal"],
    ["groups", "Groups"],
    ["turn", "Your turn"],
  ];
  const groupRequests = app.requests.filter(
    (r) =>
      r.direction === "incoming" &&
      r.status === "pending" &&
      r.kind !== "friend",
  ).length;
  const updates = app.activity.filter(
    (n) =>
      !n.read &&
      n.kind !== "move" &&
      !chats.some((c) => c.unreadIds.includes(n.id)) &&
      (n.kind !== "friend" || n.text !== "sent a friend request"),
  ).length;
  return (
    <PhoneShell
      className={"wide chat-shell " + (selectedId ? "chat-open" : "")}
    >
      <main className="chat-layout">
        <section className="chat-list-pane" aria-label="Inbox conversations">
          <div className="chat-list-head">
            <TabHeader />
            <div className="chat-title-row">
              <h1>
                Inbox<span>.</span>
              </h1>
              <div className="chat-head-actions">
                <Link
                  className="chat-round-button"
                  href="/inbox/updates"
                  aria-label="Activity"
                  title="Activity"
                >
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden><path d="M5 8a5 5 0 0 1 10 0c0 4 2 5 2 5H3s2-1 2-5ZM8 16a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>{updates > 0 && <span className="chat-dot" />}
                </Link>
                <button
                  aria-label="New conversation"
                  aria-expanded={newOpen}
                  className="chat-new-button"
                  onClick={() => setNewOpen(!newOpen)}
                >
                  +
                </button>
              </div>
            </div>
            {newOpen && (
              <div className="chat-new-menu">
                <Link href="/people" onClick={() => setNewOpen(false)}>
                  <ChatAvatar title="Friend" small />
                  <div>
                    New chat<small>Choose a friend</small>
                  </div>
                </Link>
                <Link href="/circles" onClick={() => setNewOpen(false)}>
                  <ChatAvatar group title="Group" small />
                  <div>
                    New group<small>Pick friends and name it</small>
                  </div>
                </Link>
              </div>
            )}
            {waiting.length > 0 ? (
              <Link className="turn-banner" href={"/play/" + waiting[0].share}>
                <span className="turn-banner-icon" aria-hidden>
                  ♟
                </span>
                <span className="turn-banner-text">
                  <strong>
                    {waiting.length === 1
                      ? "@" + waiting[0].creator.handle + " is waiting on your move"
                      : waiting.length + " positions waiting on your move"}
                  </strong>
                  <small>{waiting[0].question}</small>
                </span>
                <span className="btn btn-primary btn-sm">Play</span>
              </Link>
            ) : groupRequests > 0 ? (
              <Link className="request-inbox-shortcut" href="/requests">
                {groupRequests} group{" "}
                {groupRequests === 1 ? "request" : "requests"} to review
              </Link>
            ) : (
              !selectedId && <PushPrompt context="inbox" />
            )}
            <label className="chat-search">
              <span aria-hidden>⌕</span>
              <input
                aria-label="Search conversations"
                placeholder="Search chats"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button onClick={() => setQuery("")} aria-label="Clear search">
                  ×
                </button>
              )}
            </label>
            <div className="chat-filters" aria-label="Conversation filters">
              {filters.map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={id === filter}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="chat-list">
            {filtered.map((c) => (
              <Link
                key={c.id}
                className={
                  "chat-row " +
                  (c.id === selectedId ? "chat-row-active " : "") +
                  (c.unread > 0 || c.pending > 0 ? "chat-row-unread" : "")
                }
                href={chatUrl(c.id)}
                aria-current={c.id === selectedId ? "page" : undefined}
              >
                <ChatAvatar title={c.title} group={c.kind === "group"} />
                <div className="chat-row-body">
                  <div className="chat-row-name">
                    <strong>{c.title}</strong>
                    {c.kind === "group" && (
                      <span className="chat-group-label">Group</span>
                    )}
                    {c.group?.muted && (
                      <span title="Muted" aria-label="Muted">
                        ⊘
                      </span>
                    )}
                  </div>
                  <p>{c.preview}</p>
                  {c.pending > 0 && (
                    <span className="chat-pending">{c.pending} to play</span>
                  )}
                </div>
                <div className="chat-row-side">
                  <time>{formatWhen(c.latestAt)}</time>
                  {c.unread > 0 && (
                    <span
                      className="pill pill-new"
                      aria-label={c.unread + " unread"}
                    >
                      {c.unread}
                    </span>
                  )}
                </div>
              </Link>
            ))}
            {!filtered.length && (
              <div className="chat-empty chat-list-empty">
                <Rook size={64} color="violet" />
                <h2>
                  {query || filter !== "all"
                    ? "No matching chats"
                    : "No conversations yet"}
                </h2>
                <p>
                  {query || filter !== "all"
                    ? "Try another search or filter."
                    : "Find a friend or start a group."}
                </p>
                {!query && filter === "all" && (
                  <Link className="chip" href="/people">
                    Find friends
                  </Link>
                )}
              </div>
            )}
          </div>
        </section>
        {selected && <ConversationPane key={selected.id} c={selected} />}
        {!selected && (
          <section
            className={
              "chat-pane chat-placeholder " + (selectedId ? "chat-missing" : "")
            }
          >
            <div className="chat-empty">
              <Rook size={105} color="violet" />
              <h2>{selectedId ? "Chat unavailable" : "Your move."}</h2>
              <p>
                {selectedId
                  ? "This conversation is no longer available."
                  : "Choose a conversation or start one with a friend."}
              </p>
              {selectedId && (
                <Link href="/inbox" className="chip">
                  Back to inbox
                </Link>
              )}
            </div>
          </section>
        )}
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

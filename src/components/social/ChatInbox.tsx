"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";
import {
  buildConversations,
  chatUrl,
  type Conversation,
  type ChatPosition,
} from "@/lib/conversations";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { Status, useSocialAction } from "./Controls";
import { Logo } from "@/components/Logo";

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
      "/inbox/" +
      d.challenge +
      (d.shared && d.conversationId.startsWith("person-")
        ? "?player=" + encodeURIComponent(d.conversationId.slice(7))
        : "")
    );
  return (d.shared ? "/reveal/" : d.played ? "/play/" : "/c/") + d.share;
}

function PositionBubble({
  d,
  group,
  reply,
}: {
  d: ChatPosition;
  group: boolean;
  reply?: (id: string) => void;
}) {
  const { user, sent } = useApp();
  const played =
    d.owner && !group && d.shared
      ? sent
          .find((c) => c.token === d.challenge)
          ?.replies.find((r) => r.playerId === d.conversationId.slice(7))
      : undefined;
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
  const t = d.discussion;
  return (
    <div className="chat-position-set">
      <div className={"chat-bubble-wrap " + (d.owner ? "chat-mine" : "")}>
        {group && !d.owner && (
          <span className="chat-author">@{d.creator.handle}</span>
        )}
        <article className="chat-position">
          <div className="chat-card-kicker">
            <span>♟ Position</span>
            <span
              className={
                "chat-status " +
                (!d.owner && !d.played && d.available ? "chat-turn" : "")
              }
            >
              {label}
            </span>
          </div>
          <h3>{d.question}</h3>
          <Link href={positionHref(d)} className="chat-card-action">
            {action}
            <span aria-hidden>↗</span>
          </Link>
          <div className="chat-card-foot">
            {t ? (
              <>
                <button onClick={() => reply?.(t.id)} disabled={!reply}>
                  Reply
                </button>
                <Link href={"/talk/" + t.id}>
                  Discussion{" "}
                  {t.messages.length ? "· " + t.messages.length : "↗"}
                </Link>
              </>
            ) : (
              <span>
                {d.available && !d.played ? "Replies unlock after playing" : ""}
              </span>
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
      {t?.messages
        .filter((m) => m.kind === "comment")
        .map((m) => {
          const mine = m.author === user?.id;
          return (
            <div
              key={m.id}
              className={"chat-bubble-wrap " + (mine ? "chat-mine" : "")}
            >
              {group && !mine && (
                <span className="chat-author">
                  @
                  {t.members.find((p) => p.id === m.author)?.handle || "Player"}
                </span>
              )}
              <div className="chat-message-bubble">
                <p>{m.text}</p>
                <div>
                  {reply && (
                    <button onClick={() => reply(t.id)}>Reply ↗</button>
                  )}
                  <time>{stamp(m.at)}</time>
                </div>
              </div>
            </div>
          );
        })}
    </div>
  );
}

function ConversationPane({ c }: { c: Conversation }) {
  const { act, requests } = useApp();
  const router = useRouter();
  const { run, busy, error, notice } = useSocialAction();
  const feed = useRef<HTMLDivElement>(null);
  const previous = useRef("");
  const [replyId, setReplyId] = useState(""),
    [text, setText] = useState("");
  const composer = useRef<HTMLInputElement>(null);
  const thread = c.positions.find(
    (d) => d.discussion?.id === replyId,
  )?.discussion;
  const beginReply = (id: string) => {
    setReplyId(id);
    setText("");
  };
  useEffect(() => {
    if (replyId) composer.current?.focus();
  }, [replyId]);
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
      previous.current !== c.id ||
      node.scrollHeight - node.scrollTop - node.clientHeight < 220
    )
      node.scrollTop = node.scrollHeight;
    previous.current = c.id;
  }, [c.id, c.positions.length, c.latestAt]);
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
        ) : !c.positions.length ? (
          <div className="chat-empty">
            <ChatAvatar title={c.title} group={!!group} />
            <h2>{c.title}</h2>
            <p>
              {group
                ? memberCount < 2 && inviteCount > 0
                  ? "Your friends have been invited. Wait for them to join before sharing a position."
                  : "Share a game with the group when you're ready."
                : "Send your first chess position."}
            </p>
          </div>
        ) : (
          c.positions.map((d, i) => (
            <div key={d.id}>
              {(i === 0 ||
                new Date(c.positions[i - 1].at).toDateString() !==
                  new Date(d.at).toDateString()) && (
                <div className="chat-date">
                  {new Date(d.at).toLocaleDateString([], {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </div>
              )}
              <PositionBubble
                d={d}
                group={!!group}
                reply={group?.archived ? undefined : beginReply}
              />
            </div>
          ))
        )}
      </div>
      {thread && !group?.archived ? (
        <footer className="chat-composer">
          <div className="chat-reply-context">
            <span>
              Replying to <strong>{thread.title}</strong>
            </span>
            <button
              onClick={() => {
                setReplyId("");
                setText("");
              }}
              aria-label="Cancel reply"
            >
              ×
            </button>
          </div>
          <form
            className="chat-reply-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!text.trim() || busy) return;
              if (await run("comment", { thread: thread.id, text })) {
                setText("");
                setReplyId("");
              }
            }}
          >
            <input
              ref={composer}
              aria-label="Reply to position"
              placeholder="Write a reply"
              value={text}
              maxLength={500}
              onChange={(e) => setText(e.target.value)}
            />
            <button
              aria-label="Send reply"
              disabled={busy || !text.trim()}
              type="submit"
            >
              ↑
            </button>
          </form>
          <Status error={error} notice={notice} />
        </footer>
      ) : c.canSend ? (
        <footer className="chat-composer">
          <Link
            href={
              "/games?" +
              (group ? "circle=" + group.id : "friend=" + c.person!.id)
            }
            className="chat-send"
          >
            <span aria-hidden>＋</span> Share a position{" "}
            <span aria-hidden>↗</span>
          </Link>
        </footer>
      ) : (
        !isInvited &&
        !pending &&
        !group && (
          <footer className="chat-composer">
            <Link href={"/people/" + c.person!.id} className="chat-send">
              Add friend to send positions ↗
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
  const selected = chats.find((c) => c.id === selectedId);
  const [filter, setFilter] = useState<Filter>("all"),
    [query, setQuery] = useState(""),
    [newOpen, setNewOpen] = useState(false);
  const filtered = chats.filter(
    (c) =>
      (c.kind === "group" || c.positions.length || c.id === selectedId) &&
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
  const newMoves = app.sent.reduce(
    (n, c) => n + c.replies.filter((r) => !r.read).length,
    0,
  );
  const groupRequests = app.requests.filter(
    (r) =>
      r.direction === "incoming" &&
      r.status === "pending" &&
      r.kind !== "friend",
  ).length;
  const updates = app.activity.filter(
    (n) =>
      !n.read &&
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
            <div className="mobile-only chat-mobile-logo">
              <Logo size="sm" />
            </div>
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
                  ↗{updates > 0 && <span className="chat-dot" />}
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
                  <span>↗</span>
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
            <Link href="/inbox/moments" className="results-inbox-shortcut">
              <span className="result-shortcut-icon" aria-hidden>
                ♟
              </span>{" "}
              Sent positions{" "}
              <span className="result-shortcut-count">
                {newMoves
                  ? newMoves + (newMoves === 1 ? " new move" : " new moves")
                  : "Track replies"}
              </span>
              <span aria-hidden>›</span>
            </Link>
            {groupRequests > 0 && (
              <Link className="request-inbox-shortcut" href="/requests">
                {groupRequests} group{" "}
                {groupRequests === 1 ? "request" : "requests"} to review{" "}
                <span>↗</span>
              </Link>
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
                  "chat-row " + (c.id === selectedId ? "chat-row-active" : "")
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
                  <time>{stamp(c.latestAt)}</time>
                  {c.unread > 0 && (
                    <span
                      className="chat-unread"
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
                    Find friends ↗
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

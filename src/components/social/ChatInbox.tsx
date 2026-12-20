"use client";

import Link from "next/link";
import { MomentRecommendations } from "@/components/MomentRecommendations";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp, useMarkActivityRead } from "@/lib/store";
import {
  buildConversations,
  chatUrl,
  waitingPositions,
  inboxUpdates,
  type Conversation,
  type ChatPosition,
} from "@/lib/conversations";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { errorMessage } from "@/lib/errors";
import { Status, useSocialAction } from "./Controls";
import { ChatAvatar } from "./ChatAvatar";
import { cardId, PositionCard, TextBubble } from "./ChatBubbles";
import { TabHeader } from "@/components/TabHeader";
import { formatWhen } from "@/lib/when";

function ConversationPane({ c, initialPosition, openReply }: { c: Conversation; initialPosition?: string; openReply?: boolean }) {
  const { act, requests, user } = useApp();
  const router = useRouter();
  const { run, busy, error, notice } = useSocialAction();
  const feed = useRef<HTMLDivElement>(null);
  const previous = useRef("");
  const [replyTo, setReplyTo] = useState<ChatPosition>(),
    [drafts, setDrafts] = useState<Record<string, string>>({}),
    [sending, setSending] = useState(false),
    [sendError, setSendError] = useState(""),
    [highlight, setHighlight] = useState("");
  const [positionsOpen, setPositionsOpen] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const handledTarget = useRef("");
  const activeReply = !c.group?.archived && replyTo && c.positions.find(d => d.id === replyTo.id)?.discussion;
  const draftKey = replyTo ? "position:" + replyTo.id : "chat";
  const text = drafts[draftKey] ?? "";
  const setText = (value: string) => setDrafts(d => ({ ...d, [draftKey]: value }));
  const focusPosition = (d: ChatPosition) => {
    document
      .getElementById(cardId(d))
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlight(d.id);
  };
  const beginReply = (d: ChatPosition) => {
    if (!d.discussion || sending) return;
    setReplyTo(d);
    setSendError("");
    requestAnimationFrame(() => composer.current?.focus());
  };
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => setHighlight(""), 2200);
    return () => clearTimeout(timer);
  }, [highlight]);
  // Reveal and Results deep-links identify the exact position. Comments on
  // positions are only available when the server projected an authorized thread.
  useEffect(() => {
    if (!initialPosition) return;
    const key = initialPosition + ":" + !!openReply;
    if (handledTarget.current === key) return;
    const d = c.positions.find(d => d.challenge === initialPosition || d.share === initialPosition);
    if (!d) return;
    handledTarget.current = key;
    previous.current = c.id;
    requestAnimationFrame(() => {
      focusPosition(d);
      if (openReply && d.discussion && !c.group?.archived) setReplyTo(d);
    });
  }, [c.id, c.positions, c.group?.archived, initialPosition, openReply]);
  useMarkActivityRead(c.unreadIds);
  useEffect(() => {
    const node = feed.current;
    if (!node) return;
    if (
      (previous.current !== c.id && !initialPosition) ||
      node.scrollHeight - node.scrollTop - node.clientHeight < 220
    )
      node.scrollTop = node.scrollHeight;
    previous.current = c.id;
  }, [c.id, c.items.length, initialPosition]);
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
  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    // Never silently turn a reply into a general message if its thread was revoked.
    if (replyTo && !activeReply) {
      setSendError("This position is no longer available for replies.");
      return;
    }
    if (!replyTo && !c.canSend) return;
    setSending(true);
    setSendError("");
    try {
      if (activeReply)
        await act("comment", { thread: activeReply.id, text: body });
      else await act("chatSend", { conversation: c.id, text: body });
      setDrafts(d => ({ ...d, [draftKey]: "" }));
      setReplyTo(undefined);
      requestAnimationFrame(() => { if (feed.current) feed.current.scrollTop = feed.current.scrollHeight; });
    } catch (e) {
      setSendError(errorMessage(e));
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
                : "Position replies only"}
          </small>
        </Link>
        {c.positions.length > 0 && !isInvited && !pending && (
          <button className="chat-positions-toggle" aria-label="Shared positions" aria-expanded={positionsOpen} onClick={() => setPositionsOpen(v => !v)}>
            <span aria-hidden>♟</span> Positions
          </button>
        )}
      </header>
      {positionsOpen && <section className="chat-position-index" aria-label="Shared positions">
        <div className="chat-position-index-head"><strong>Shared positions · {c.positions.length}</strong><button onClick={() => setPositionsOpen(false)} aria-label="Close positions">×</button></div>
        {[...c.positions].reverse().map(d => <button key={d.id} className="chat-position-index-row" onClick={() => { setPositionsOpen(false); requestAnimationFrame(() => focusPosition(d)); }}>
          <span aria-hidden>♟</span><span><strong>{d.question}</strong><small>{d.owner ? "You" : "@" + d.creator.handle} · {formatWhen(d.at)}</small></span><span aria-hidden>›</span>
        </button>)}
      </section>}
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
                    reply={canReply && !sending ? beginReply : undefined}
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
      {(c.canSend || replyTo) && !isInvited && !pending ? (
        <footer className="chat-composer">
          {replyTo && (
            <div className="chat-reply-context">
              <span>
                <small>Replying to position</small><strong>{replyTo.question}</strong>
              </span>
              <button
                onClick={() => { setReplyTo(undefined); setSendError(""); }}
                disabled={sending}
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
            {c.canSend && !replyTo && (
              <Link
                href={shareHref}
                className="chat-share-button"
                aria-label="Share a position"
                title="Share a position"
              >
                <span aria-hidden>♟</span>
              </Link>
            )}
            <textarea
              ref={composer}
              aria-label={replyTo ? "Reply to position" : "Message"}
              placeholder={replyTo ? "Write a reply…" : "Message…"}
              value={text}
              rows={1}
              disabled={sending || (!!replyTo && !activeReply)}
              maxLength={500}
              enterKeyHint="send"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
            />
            <button
              aria-label="Send"
              disabled={sending || !text.trim() || (!!replyTo && !activeReply)}
              type="submit"
            >
              ↑
            </button>
          </form>
          {replyTo && !activeReply && <p className="feedback" role="status">This position is no longer available for replies.</p>}
          {sendError && <p className="feedback" role="alert">{sendError}</p>}
        </footer>
      ) : (
        !isInvited &&
        !pending &&
        !group && (
          <footer className="chat-composer chat-friend-gate">
            <p>{c.positions.some(d => d.discussion) ? "You can reply to shared positions here." : "Play a shared position to reply."}</p>
            <Link href={"/people/" + c.person!.id} className="chip">Add friend to chat</Link>
          </footer>
        )
      )}
    </section>
  );
}

type Filter = "all" | "unread" | "people" | "groups" | "turn";
export function ChatInbox({ selectedId, initialPosition, openReply }: { selectedId?: string; initialPosition?: string; openReply?: boolean }) {
  const app = useApp();
  const chats = useMemo(() => buildConversations(app), [app]);
  const waiting = useMemo(() => waitingPositions(chats), [chats]);
  const selected = chats.find((c) => c.id === selectedId);
  const [filter, setFilter] = useState<Filter>("all"),
    [query, setQuery] = useState(""),
    [newOpen, setNewOpen] = useState(false),
    [choosingFriend, setChoosingFriend] = useState(false);
  const friendChats = chats.filter(c => c.kind === "person" && c.canSend).sort((a,b) => a.title.localeCompare(b.title));
  const newMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!newOpen) return;
    const close = (e: PointerEvent) => { if (!newMenu.current?.contains(e.target as Node)) { setNewOpen(false); setChoosingFriend(false); } };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { setNewOpen(false); setChoosingFriend(false); } };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [newOpen]);
  const activeFilter = filter === "turn" && waiting.length === 0 ? "all" : filter;
  const filtered = chats.filter(
    (c) =>
      (c.kind === "group" || c.items.length || c.id === selectedId) &&
      c.title.toLowerCase().includes(query.trim().toLowerCase()) &&
      (activeFilter === "all" ||
        (activeFilter === "unread" && !!c.unread) ||
        (activeFilter === "people" && c.kind === "person") ||
        (activeFilter === "groups" && c.kind === "group") ||
        (activeFilter === "turn" && (!waiting.length || !!c.pending))),
  );
  const filters: [Filter, string][] = [
    ["all", "All"],
    ["unread", "Unread"],
    ["people", "Direct"],
    ["groups", "Groups"],
  ];
  const groupRequests = app.requests.filter(
    (r) =>
      r.direction === "incoming" &&
      r.status === "pending" &&
      r.kind !== "friend",
  ).length;
  const updates = inboxUpdates(app.activity, chats).filter(n => !n.read).length;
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
              <div className="chat-head-actions" ref={newMenu}>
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
                  onClick={() => { setNewOpen(!newOpen); setChoosingFriend(false); }}
                >
                  +
                </button>
                {newOpen && <div className="chat-new-menu" aria-label="New conversation options">
                  {choosingFriend ? <>
                    <button className="chat-menu-back" onClick={() => setChoosingFriend(false)}>← New chat</button>
                    <div className="chat-new-contacts">
                      {friendChats.map(c => <Link href={chatUrl(c.id)} key={c.id} onClick={() => setNewOpen(false)}><ChatAvatar title={c.title} small/><strong>{c.title}</strong></Link>)}
                      {!friendChats.length && <Link href="/people" onClick={() => setNewOpen(false)}>Find friends</Link>}
                    </div>
                  </> : <>
                    <button onClick={() => setChoosingFriend(true)}><ChatAvatar title="Friend" small/><strong>New chat</strong></button>
                    <Link href="/circles" onClick={() => setNewOpen(false)}><ChatAvatar group title="Group" small/><strong>New group</strong></Link>
                  </>}
                </div>}
              </div>
            </div>
            {waiting.length > 0 && (
              <div className="turn-queue">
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
                <span className="turn-play-label">Play →</span>
              </Link>
              {(waiting.length > 1 || activeFilter === "turn") && <button className="turn-view-all" aria-pressed={activeFilter === "turn"} onClick={() => setFilter(v => v === "turn" ? "all" : "turn")}>{activeFilter === "turn" ? "Show all chats" : "View chats with positions to play"}</button>}
              </div>
            )}
            {!selectedId && !waiting.length && <MomentRecommendations compact />}
            {groupRequests > 0 && (
              <Link className="request-inbox-shortcut" href="/requests">
                {groupRequests} group{" "}
                {groupRequests === 1 ? "request" : "requests"} to review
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
                  aria-pressed={id === activeFilter}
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
                  {query || activeFilter !== "all"
                    ? "No matching chats"
                    : "No conversations yet"}
                </h2>
                <p>
                  {query || activeFilter !== "all"
                    ? "Try another search or filter."
                    : "Find a friend or start a group."}
                </p>
                {!query && activeFilter === "all" && (
                  <Link className="chip" href="/people">
                    Find friends
                  </Link>
                )}
              </div>
            )}
          </div>
        </section>
        {selected && <ConversationPane key={selected.id} c={selected} initialPosition={initialPosition} openReply={openReply} />}
        {!selected && (
          <section
            className={
              "chat-pane chat-placeholder " + (selectedId ? "chat-missing" : "")
            }
          >
            <div className="chat-empty">
              <Rook size={72} color="violet" />
              <h2>{selectedId ? "Chat unavailable" : "Open a conversation"}</h2>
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
      {!selectedId && <BottomNav />}
    </PhoneShell>
  );
}

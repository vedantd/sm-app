"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useApp } from "@/lib/store";
import { chatUrl, groupChat, personChat } from "@/lib/conversations";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { ChatAvatar } from "./ChatInbox";
import { Status, useSocialAction } from "./Controls";
import { pendingRequests, type SocialRequest } from "@/lib/social-types";

const sections = {
  incoming: [
    ["friend", "Friend requests"],
    ["groupInvite", "Group invitations"],
    ["groupJoin", "Requests to join your groups"],
  ],
  outgoing: [
    ["friend", "Sent friend requests"],
    ["groupInvite", "Sent group invitations"],
    ["groupJoin", "Your group join requests"],
  ],
} as const;

function RequestRow({ request: r }: { request: SocialRequest }) {
  const { run, busy, error, notice } = useSocialAction();
  const incoming = r.direction === "incoming";
  const group = r.group;
  const pending = r.status === "pending";
  const groupFirst =
    (r.kind === "groupInvite" && incoming) ||
    (r.kind === "groupJoin" && !incoming);
  const title = groupFirst ? group!.name : "@" + r.person.handle;
  const link = !groupFirst
    ? "/people/" + r.person.id
    : group?.accessible
      ? "/circles/" + group.id
      : undefined;
  const subtitle =
    r.kind === "friend"
      ? incoming && pending
        ? "Wants to add you"
        : "Friend request"
      : r.kind === "groupInvite"
        ? incoming
          ? "Invited by @" + r.person.handle
          : "Invited to " + group!.name
        : incoming
          ? (pending ? "Wants to join " : "Join request for ") + group!.name
          : (pending ? "Waiting for @" : "Join request to @") + r.person.handle;
  const args = {
    target: r.person.id,
    requestId: r.id,
    ...(group ? { circle: group.id } : {}),
  };
  function answer(accept: boolean) {
    const action =
      r.kind === "friend"
        ? accept
          ? "friendAccept"
          : "friendDecline"
        : r.kind === "groupInvite"
          ? "circleAnswer"
          : "circleApprove";
    void run(action, { ...args, accept });
  }
  function cancel() {
    void run(
      r.kind === "friend"
        ? "friendRemove"
        : r.kind === "groupInvite"
          ? "circleRemove"
          : "circleLeave",
      args,
    );
  }
  const identity = (
    <>
      <ChatAvatar title={title} group={groupFirst} />
      <div className="request-identity">
        <strong>{title}</strong>
        <small>{subtitle}</small>
        {r.at > 0 && (
          <small className="request-date">
            {new Date(r.at).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            })}
          </small>
        )}
      </div>
    </>
  );
  return (
    <article className="request-row">
      <div className="request-row-top">
        {link ? (
          <Link href={link} className="request-person">
            {identity}
          </Link>
        ) : (
          <div className="request-person">{identity}</div>
        )}
        {pending && !incoming ? (
          <span className="request-status pending">Pending</span>
        ) : (
          !pending && (
            <span className={"request-status " + r.status}>
              {r.status === "accepted"
                ? "Accepted"
                : r.status === "declined"
                  ? "Declined"
                  : "Canceled"}
            </span>
          )
        )}
      </div>
      {pending && (
        <div className="request-actions">
          {incoming ? (
            <>
              <button
                className="request-primary"
                disabled={busy}
                onClick={() => answer(true)}
              >
                {r.kind === "friend"
                  ? "Accept"
                  : r.kind === "groupInvite"
                    ? "Join group"
                    : "Approve"}
              </button>
              <button
                className="request-secondary"
                disabled={busy}
                onClick={() => answer(false)}
              >
                Decline
              </button>
            </>
          ) : (
            <button
              className="request-secondary"
              disabled={busy}
              onClick={cancel}
            >
              {r.kind === "groupInvite" ? "Cancel invite" : "Cancel request"}
            </button>
          )}
        </div>
      )}
      {!pending && r.status === "accepted" && r.kind === "friend" && (
        <Link
          className="request-result-link"
          href={chatUrl(personChat(r.person.id))}
        >
          Open chat ↗
        </Link>
      )}
      {!pending && r.status === "accepted" && group?.accessible && (
        <Link className="request-result-link" href={chatUrl(groupChat(group.id))}>
          Open group ↗
        </Link>
      )}
      <Status error={error} notice={notice} />
    </article>
  );
}

export function RequestLinks() {
  const { requests } = useApp();
  return (
    <div className="request-links">
      <Link href="/requests">
        <span className="request-shortcut-icon incoming" aria-hidden>
          ↙
        </span>
        <span>
          <strong>Incoming requests</strong>
          <small>Friends & group invites</small>
        </span>
        <span className="request-shortcut-count">
          {pendingRequests(requests, "incoming").length}{" "}
          <span aria-hidden>›</span>
        </span>
      </Link>
      <Link href="/requests/sent">
        <span className="request-shortcut-icon outgoing" aria-hidden>
          ↗
        </span>
        <span>
          <strong>Sent requests</strong>
          <small>Awaiting a response</small>
        </span>
        <span className="request-shortcut-count">
          {pendingRequests(requests, "outgoing").length}{" "}
          <span aria-hidden>›</span>
        </span>
      </Link>
    </div>
  );
}

export function RequestCenter({
  direction,
}: {
  direction: SocialRequest["direction"];
}) {
  const { requests, activity, act } = useApp();
  const responseIds = activity
    .filter(
      (n) =>
        !n.read &&
        n.href === (direction === "incoming" ? "/requests" : "/requests/sent"),
    )
    .map((n) => n.id)
    .slice(0, 500)
    .join(",");
  useEffect(() => {
    if (responseIds)
      void act("readActivity", { ids: responseIds.split(",") }).catch(() => {});
  }, [act, responseIds]);
  const pending = pendingRequests(requests, direction);
  const resolved = requests.filter(
    (r) => r.direction === direction && r.status !== "pending",
  );
  return (
    <PhoneShell className="wide friends-shell">
      <main className="friends-main request-main">
        <header className="friends-heading">
          <div className="mobile-only mb-3">
            <Logo size="sm" />
          </div>
          <Link className="request-back" href="/people">
            ← Friends
          </Link>
          <h1 className="title">
            Requests<span className="text-violet-deep">.</span>
          </h1>
          <nav className="request-tabs" aria-label="Request direction">
            <Link
              href="/requests"
              aria-current={direction === "incoming" ? "page" : undefined}
            >
              Incoming{" "}
              <span>{pendingRequests(requests, "incoming").length}</span>
            </Link>
            <Link
              href="/requests/sent"
              aria-current={direction === "outgoing" ? "page" : undefined}
            >
              Sent <span>{pendingRequests(requests, "outgoing").length}</span>
            </Link>
          </nav>
        </header>
        {sections[direction].map(([kind, label]) => {
          const rows = pending.filter((r) => r.kind === kind);
          return (
            <section key={kind} className="request-section">
              <h2>
                {label} <span>{rows.length}</span>
              </h2>
              {rows.length ? (
                <div className="request-card">
                  {rows.map((r) => (
                    <RequestRow key={r.id} request={r} />
                  ))}
                </div>
              ) : (
                <p className="request-empty">
                  No pending{" "}
                  {kind === "friend"
                    ? "friend requests"
                    : kind === "groupInvite"
                      ? "invitations"
                      : "join requests"}
                  .
                </p>
              )}
            </section>
          );
        })}
        {resolved.length > 0 && (
          <section className="request-section request-history">
            <h2>
              Recently resolved <span>Last 30 days</span>
            </h2>
            <div className="request-card">
              {resolved.map((r) => (
                <RequestRow key={r.id} request={r} />
              ))}
            </div>
          </section>
        )}
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

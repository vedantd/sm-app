"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";
import { PhoneShell } from "@/components/PhoneShell";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { FriendButton, CopyField } from "@/components/social/Controls";
import { ChatAvatar } from "@/components/social/ChatInbox";
import { normalizeName } from "@/lib/challenges";
import { personChat, chatUrl } from "@/lib/conversations";
export default function People() {
  const { user, players, friends } = useApp(),
    router = useRouter();
  const [query, setQuery] = useState(""),
    [find, setFind] = useState(""),
    [adding, setAdding] = useState(false);
  const me = user!.id,
    get = (id: string) =>
      players.find((p) => p.id === id) || { id, handle: "Former player" };
  const peers = friends
    .filter((f) => f.status === "accepted")
    .map((f) => get(f.from === me ? f.to : f.from))
    .sort((a, b) => a.handle.localeCompare(b.handle));
  const requests = friends.filter((f) => f.status === "pending");
  const matched = peers.filter((p) =>
    p.handle.toLowerCase().includes(normalizeName(query)),
  );
  return (
    <PhoneShell className="wide friends-shell">
      <main className="friends-main">
        <header className="friends-heading">
          <div className="mobile-only mb-3">
            <Logo size="sm" />
          </div>
          <div className="flex items-center justify-between gap-3">
            <h1 className="title">
              Friends<span className="text-violet-deep">.</span>
            </h1>
            <button
              className="chat-new-button"
              aria-label="Add friend"
              aria-expanded={adding}
              onClick={() => setAdding(!adding)}
            >
              +
            </button>
          </div>
          <label className="chat-search">
            <span aria-hidden>⌕</span>
            <input
              aria-label="Search friends"
              placeholder="Search friends"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </header>
        {(adding || !peers.length) && (
          <form
            className="friends-add panel space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (normalizeName(find))
                router.push(
                  "/people/" + encodeURIComponent(normalizeName(find)),
                );
            }}
          >
            <h2 className="font-extrabold text-lg">Add a friend</h2>
            <label className="text-sm font-semibold">
              SameMove username
              <input
                className="field"
                placeholder="@username"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                maxLength={19}
              />
            </label>
            <Button
              disabled={!/^[a-z0-9_]{3,18}$/.test(normalizeName(find))}
              type="submit"
            >
              Find player ↗
            </Button>
            <CopyField
              label="Your profile link"
              value={location.origin + "/people/" + me}
            />
          </form>
        )}
        {requests.length > 0 && (
          <section className="friends-section">
            <h2>
              Friend requests <span>{requests.length}</span>
            </h2>
            {requests.map((f) => {
              const p = get(f.from === me ? f.to : f.from);
              return (
                <div key={f.id} className="friends-row">
                  <Link className="friends-person" href={"/people/" + p.id}>
                    <ChatAvatar title={p.handle} />
                    <strong>@{p.handle}</strong>
                  </Link>
                  <FriendButton person={p} />
                </div>
              );
            })}
          </section>
        )}
        <section className="friends-section">
          <h2>
            Your friends <span>{peers.length}</span>
          </h2>
          {matched.map((p) => (
            <div key={p.id} className="friends-row">
              <Link className="friends-person" href={"/people/" + p.id}>
                <ChatAvatar title={p.handle} />
                <strong>@{p.handle}</strong>
              </Link>
              <Link className="chip" href={chatUrl(personChat(p.id))}>
                Chat ↗
              </Link>
            </div>
          ))}
          {!matched.length && (
            <p className="sub px-2 py-5">
              {query
                ? "No matching friends."
                : "Add chess people to share positions with them directly."}
            </p>
          )}
        </section>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

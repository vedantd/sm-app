"use client";
import Link from "next/link";
import { useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Rook } from "@/components/Rook";
import { Button } from "@/components/Button";
import {
  DeliveryCard,
  FriendButton,
  PersonRow,
  Status,
  useSocialAction,
} from "@/components/social/Controls";
import { useApp } from "@/lib/store";
export default function Inbox() {
  const {
    user,
    players,
    deliveries,
    activity,
    sent,
    friends,
    circles,
    unread,
  } = useApp();
  const { run, busy, error, notice } = useSocialAction();
  const [tab, setTab] = useState<"turn" | "activity" | "requests" | "history">(
    "turn",
  );
  const pending = deliveries.filter(
      (d) => !d.owner && !d.played && d.available,
    ),
    groups = Object.values(
      pending.reduce<Record<string, typeof pending>>((a, d) => {
        (a[d.challenge] ??= []).push(d);
        return a;
      }, {}),
    );
  const requests = friends.filter(
      (f) => f.status === "pending" && f.to === user!.id,
    ),
    invites = circles.filter(
      (c) => c.myStatus === "invited" || c.myStatus === "requested",
    );
  const get = (id: string) =>
    players.find((p) => p.id === id) || { id, handle: "Former player" };
  const history = deliveries.filter(
    (d) => !d.owner && (d.played || !d.available),
  );
  const tabs = [
    ["turn", "Your turn", groups.length],
    ["activity", "Activity", unread],
    [
      "requests",
      "Requests",
      requests.length + invites.filter((c) => c.myStatus === "invited").length,
    ],
    ["history", "History", 0],
  ] as const;
  const latest = Object.values(
    activity.reduce<Record<string, (typeof activity)[number]>>((a, n) => {
      const k = n.thread || n.share || n.id;
      if (!a[k]) a[k] = n;
      else if (!n.read) a[k] = { ...a[k], read: false };
      return a;
    }, {}),
  ).sort((a, b) => b.at - a.at);
  return (
    <PhoneShell className="wide">
      <TopBar center={<Logo />} />
      <main className="flow dashboard social-dashboard">
        <div className="social-span flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Your chess conversations</p>
            <h1 className="title">
              Your <em>inbox.</em>
            </h1>
          </div>
          <Link href="/people" className="chip !bg-lime">
            People & circles ↗
          </Link>
        </div>
        <section className="space-y-4">
          <div className="flex flex-wrap gap-2" aria-label="Inbox sections">
            {tabs.map(([key, label, n]) => (
              <button
                key={key}
                className="chip"
                aria-pressed={tab === key}
                onClick={() => setTab(key)}
              >
                {label}
                {n > 0 ? " · " + n : ""}
              </button>
            ))}
          </div>
          {tab === "turn" && (
            <>
              {groups.length ? (
                groups.map((ds) => (
                  <div className="space-y-2" key={ds[0].challenge}>
                    <DeliveryCard d={ds[0]} />
                    {ds.length > 1 && (
                      <div className="panel space-y-2">
                        <p className="sub">Also received in</p>
                        {ds.slice(1).map((d) => (
                          <Link
                            key={d.id}
                            href={"/c/" + d.share}
                            className="chip"
                          >
                            {d.audience} →
                          </Link>
                        ))}
                        <p className="sub">You only need to play once.</p>
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="panel space-y-3 !bg-violet-soft">
                  <Rook size={65} />
                  <h2 className="text-xl font-bold">You’re all caught up.</h2>
                  <p className="sub">
                    Send a position to a friend or try a sample.
                  </p>
                  <Button href="/games">Create a challenge ↗</Button>
                  <Button href="/c/maya32" variant="secondary">
                    Try Maya’s challenge
                  </Button>
                </div>
              )}
            </>
          )}
          {tab === "activity" && (
            <>
              <div className="flex items-center justify-between">
                <h2 className="eyebrow">Recent activity</h2>
                <button
                  className="chip"
                  disabled={busy}
                  onClick={() => void run("readActivity", { id: "all" })}
                >
                  Mark all read
                </button>
              </div>
              {latest.length ? (
                latest.map((n) => (
                  <Link
                    key={n.id}
                    href={n.href}
                    onClick={() =>
                      void run(
                        "readActivity",
                        n.thread ? { thread: n.thread } : { id: n.id },
                      )
                    }
                    className={
                      "panel flex items-center gap-3 " +
                      (!n.read ? "!bg-lime" : "")
                    }
                  >
                    <Rook color="violet" size={36} />
                    <div className="min-w-0 flex-1">
                      <strong>
                        @{get(n.actor).handle} {n.text}
                      </strong>
                      <p className="sub">{new Date(n.at).toLocaleString()}</p>
                    </div>
                    →
                  </Link>
                ))
              ) : (
                <p className="sub">
                  Replies, discussion activity, and invitations will appear
                  here.
                </p>
              )}
            </>
          )}
          {tab === "requests" && (
            <>
              {requests.map((f) => (
                <div className="panel" key={f.id}>
                  <PersonRow person={get(f.from)}>
                    <FriendButton person={get(f.from)} />
                  </PersonRow>
                </div>
              ))}
              {invites.map((c) => (
                <Link
                  key={c.id}
                  href={"/circles/" + c.id}
                  className="panel block"
                >
                  <strong>{c.name}</strong>
                  <p className="sub">
                    {c.myStatus === "invited"
                      ? "Invitation from @" + get(c.owner).handle
                      : "Join request pending"}{" "}
                    →
                  </p>
                </Link>
              ))}
              {!requests.length && !invites.length && (
                <p className="sub">No pending requests.</p>
              )}
            </>
          )}
          {tab === "history" && (
            <>
              {history.map((d) => (
                <DeliveryCard key={d.id} d={d} />
              ))}
              {!history.length && (
                <p className="sub">
                  Your completed positions will appear here.
                </p>
              )}
            </>
          )}
          <Status error={error} notice={notice} />
        </section>
        <aside className="space-y-4">
          <h2 className="eyebrow">My challenges · {sent.length}</h2>
          {sent.length ? (
            sent.map((c) => (
              <Link
                key={c.token}
                href={"/inbox/" + c.token}
                className="panel block space-y-2"
              >
                <div className="flex gap-2 items-center justify-between">
                  <p className="eyebrow">Move {c.moveNumber}</p>
                  {c.replies.some((r) => !r.read) && (
                    <span className="rounded-full px-2 py-1 bg-lime text-xs font-bold">
                      New
                    </span>
                  )}
                </div>
                <strong className="text-lg">{c.question}</strong>
                <p className="sub">
                  {c.revoked
                    ? "Closed"
                    : c.replies.length
                      ? c.replies.length + " replies"
                      : "Waiting for replies"}{" "}
                  →
                </p>
              </Link>
            ))
          ) : (
            <div className="panel space-y-3">
              <p className="sub">Share a moment from your own game.</p>
              <Button href="/games" variant="lime">
                Pick a game
              </Button>
            </div>
          )}
          <Link href="/people" className="panel flex gap-3 items-center">
            <Rook size={45} color="violet" />
            <div>
              <strong>Find your chess people</strong>
              <p className="sub">Friends and private circles →</p>
            </div>
          </Link>
        </aside>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

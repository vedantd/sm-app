"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import {
  FriendButton,
  PersonRow,
  CopyField,
} from "@/components/social/Controls";
import { Rook } from "@/components/Rook";
import { normalizeName } from "@/lib/challenges";
export default function People() {
  const { user, players, friends, circles } = useApp(),
    router = useRouter();
  const [name, setName] = useState("");
  const find = (id: string) =>
    players.find((p) => p.id === id) || { id, handle: "Former player" };
  const me = user!.id;
  const accepted = friends.filter((f) => f.status === "accepted"),
    requests = friends.filter((f) => f.status === "pending");
  return (
    <PhoneShell className="wide">
      <TopBar center={<Logo />} />
      <main className="flow dashboard social-dashboard">
        <div className="social-span flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Your chess people</p>
            <h1 className="title">
              Better <em>together.</em>
            </h1>
          </div>
          <Link href="/inbox" className="chip">
            ← Inbox
          </Link>
        </div>
        <section className="space-y-4">
          <form
            className="panel space-y-3 !bg-violet-soft"
            onSubmit={(e) => {
              e.preventDefault();
              if (normalizeName(name))
                router.push(
                  "/people/" + encodeURIComponent(normalizeName(name)),
                );
            }}
          >
            <h2 className="text-xl font-extrabold">Find a friend</h2>
            <label className="text-sm font-bold">
              SameMove username
              <input
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="@username"
                maxLength={19}
              />
            </label>
            <Button
              disabled={!/^[a-z0-9_]{3,18}$/.test(normalizeName(name))}
              type="submit"
            >
              Find player ↗
            </Button>
            <p className="sub">
              Share your profile so chess friends can find you.
            </p>
            <CopyField
              label="Your profile link"
              value={location.origin + "/people/" + user!.id}
            />
          </form>
          <h2 className="eyebrow">Friends · {accepted.length}</h2>
          {accepted.length ? (
            <div className="panel divide-y divide-ink/15">
              {accepted.map((f) => (
                <PersonRow
                  key={f.id}
                  person={find(f.from === me ? f.to : f.from)}
                >
                  <Link
                    href={"/games?friend=" + (f.from === me ? f.to : f.from)}
                    className="chip"
                  >
                    Send ↗
                  </Link>
                </PersonRow>
              ))}
            </div>
          ) : (
            <p className="sub">
              Add a friend after playing a challenge or find their SameMove
              name.
            </p>
          )}
          {requests.length > 0 && (
            <>
              <h2 className="eyebrow">Friend requests · {requests.length}</h2>
              <div className="panel divide-y divide-ink/15">
                {requests.map((f) => (
                  <PersonRow
                    key={f.id}
                    person={find(f.from === me ? f.to : f.from)}
                  >
                    <FriendButton
                      person={find(f.from === me ? f.to : f.from)}
                    />
                  </PersonRow>
                ))}
              </div>
            </>
          )}
        </section>
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold">Your circles</h2>
            <Link className="chip !bg-lime" href="/circles">
              New circle +
            </Link>
          </div>
          {circles.length ? (
            circles.map((c) => (
              <Link
                href={"/circles/" + c.id}
                className="panel flex items-center gap-3"
                key={c.id}
              >
                <Rook size={52} color="lime" />
                <div className="min-w-0 flex-1">
                  <strong>{c.name}</strong>
                  <p className="sub">
                    {c.myStatus === "active"
                      ? c.members.filter((m) => m.status === "active").length +
                        " members"
                      : c.myStatus === "invited"
                        ? "Invitation waiting"
                        : "Join request pending"}
                    {c.archived ? " · Archived" : ""}
                  </p>
                </div>
                →
              </Link>
            ))
          ) : (
            <div className="panel space-y-3">
              <Rook size={64} />
              <h2 className="text-xl font-bold">Your own chess group.</h2>
              <p className="sub">
                Keep sharing with the people you play with. Every position gets
                its own conversation.
              </p>
              <Button variant="secondary" href="/circles">
                Start a circle
              </Button>
            </div>
          )}
        </section>
      </main>
    </PhoneShell>
  );
}

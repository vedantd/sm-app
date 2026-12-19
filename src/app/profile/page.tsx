"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { providerName } from "@/lib/imports";
import {
  CopyField,
  Status,
  useSocialAction,
} from "@/components/social/Controls";

export default function Profile() {
  const { user, games, draft } = useApp();
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { run, busy, error, notice } = useSocialAction();
  return (
    <PhoneShell>
      <TopBar center={<Logo />} />
      <main className="flow account-main">
        <div className="relative my-2 grid place-items-center">
          <div className="checker-band absolute -inset-x-12 h-9 -rotate-6 border-y-2 border-ink" />
          <Rook
            size={116}
            className="relative rotate-6 rounded-full border-[3px] border-ink bg-violet-soft p-4 shadow-hard"
          />
        </div>
        <h1 className="title text-center !text-4xl">@{user?.handle}</h1>
        <Button href="/profile/edit" variant="secondary">
          Edit profile
        </Button>
        <section className="account-section">
          <h2>Your profile link</h2>
          <CopyField
            label="Your profile link"
            value={location.origin + "/people/" + user!.id}
          />
        </section>
        <section className="account-section">
          <div className="flex items-center justify-between gap-2">
            <h2>Saved chess profiles</h2>
            <Link href="/profile/edit" className="text-sm font-bold underline">
              Manage
            </Link>
          </div>
          <div className="account-list">
            {(["chesscom", "lichess"] as const).map((p) => (
              <div key={p} className="account-row">
                <div className="min-w-0 flex-1">
                  <strong>{providerName[p]}</strong>
                  <small>{user?.[p] || "Not added"}</small>
                </div>
                <Link
                  className="chip"
                  href={
                    user?.[p]
                      ? p === "chesscom"
                        ? "/create/find"
                        : "/profile/lichess"
                      : "/profile/edit"
                  }
                >
                  {user?.[p] ? "Find games ↗" : "Add +"}
                </Link>
              </div>
            ))}
          </div>
          <p className="sub">Public usernames only. No chess account access.</p>
        </section>
        <section className="account-section">
          <h2>Account</h2>
          <div className="account-list">
            <Link href="/people" className="account-row">
              <strong>Friends</strong>
              <span aria-hidden>›</span>
            </Link>
            <Link href="/profile/settings" className="account-row">
              <strong>Settings</strong>
              <span aria-hidden>›</span>
            </Link>
            <button
              className="account-row"
              disabled={busy}
              onClick={async () => {
                if (games.length || draft) {
                  setConfirm(true);
                  return;
                }
                if (await run("logout")) router.replace("/");
              }}
            >
              <strong>{busy ? "Signing out…" : "Sign out"}</strong>
              <span aria-hidden>›</span>
            </button>
            {confirm && (
              <div className="account-confirm">
                <p className="sub">
                  Signing out clears imported games and any unfinished draft in
                  this tab. Published challenges stay on SameMove.
                </p>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    if (await run("logout")) router.replace("/");
                  }}
                >
                  {busy ? "Signing out…" : "Sign out"}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirm(false)}
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
          <Status error={error} notice={notice} />
        </section>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

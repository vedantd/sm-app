"use client";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { providerName } from "@/lib/imports";
import { ProfileVisibility } from "@/components/public-social/ProfileVisibility";
import { CopyField } from "@/components/social/Controls";

export default function Profile() {
  const { user } = useApp();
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
        <section className="account-section">
          <h2>Your profile link</h2>
          <CopyField label="Your profile link" value={location.origin + "/people/" + user!.id} />
        </section>
        {user && <ProfileVisibility key={user.id} handle={user.handle} />}
        <section className="account-section">
          <div className="flex items-center justify-between gap-2">
            <h2>Chess usernames</h2>
            <Link href="/profile/edit" className="text-sm font-bold underline">
              Edit
            </Link>
          </div>
          <div className="account-list">
            {(["chesscom", "lichess"] as const).map((p) => (
              <div key={p} className="account-row">
                <div className="min-w-0 flex-1">
                  <strong>{providerName[p]}</strong>
                  <small>{user?.[p] ? "@" + user[p] : "Not added"}</small>
                </div>
                <Link
                  className="chip"
                  href={user?.[p] ? (p === "chesscom" ? "/games" : "/create/import?source=lichess") : "/profile/edit"}
                >
                  {user?.[p] ? "Import games" : "Add"}
                </Link>
              </div>
            ))}
          </div>
          <p className="sub">Public usernames only. No password needed.</p>
        </section>
        <section className="account-section">
          <div className="account-list">
            <Link href="/profile/settings" className="account-row">
              <strong>Settings</strong>
              <span aria-hidden>›</span>
            </Link>
          </div>
        </section>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

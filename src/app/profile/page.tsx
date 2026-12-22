"use client";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { providerName } from "@/lib/imports";
import { ProfileVisibility } from "@/components/public-social/ProfileVisibility";
import { PersonalMilestones } from "@/components/Milestones";

export default function Profile() {
  const { user } = useApp();
  return (
    <PhoneShell>
      <TopBar center={<Logo />} />
      <main className="flow account-main">
        <div className="account-identity">
          <Rook size={64} color="violet" className="shrink-0 rounded-full border-2 border-ink bg-violet-soft p-2" />
          <div className="min-w-0"><h1 className="title ui-identity !text-2xl [overflow-wrap:anywhere]">@{user?.handle}</h1><p className="sub">Your account</p></div>
        </div>
        {user && <PersonalMilestones key={"milestones-"+user.id} owner={user.id} />}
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
          <details className="profile-copy-link"><summary>Older conversations</summary><p className="sub mt-2">Challenges and discussions from the earlier beta.</p><Link className="chip mt-2" href="/inbox?legacy=1">View previous chats</Link></details>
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

"use client";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { providerName } from "@/lib/imports";
import { PublicProfile } from "@/components/public-social/PublicProfile";
import { v1Mode } from "@/lib/api/compat";
import { PersonalMilestones } from "@/components/Milestones";

export default function Profile() {
  const { user } = useApp();
  if(v1Mode && user) return <PublicProfile handle={user.handle} accountPage privateContent={<AccountDetails/>}/>;
  return (
    <PhoneShell>
      <TopBar center={<Logo />} />
      <main className="flow account-main">
        <div className="account-identity">
          <Rook size={64} color="violet" className="shrink-0 rounded-full border-2 border-ink bg-violet-soft p-2" />
          <div className="min-w-0"><h1 className="title ui-identity !text-2xl [overflow-wrap:anywhere]">@{user?.handle}</h1></div>
        </div>
        <AccountDetails/>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}

function AccountDetails(){
  const {user}=useApp();
  return <section className="unified-account-details" aria-label="Private account details">
    <div className="flex items-center justify-between">
      <h2 className="section-title">Your account</h2>
      {!v1Mode&&<Link href="/profile/settings" className="chip">Settings</Link>}
    </div>
    <p className="sub">Only you can see this section. Your imported games, private shares and chats stay private.</p>
    {user && <PersonalMilestones key={"milestones-"+user.id} owner={user.id} />}
    <section className="account-section">
      <div className="flex items-center justify-between gap-2">
        <h2>Chess usernames</h2>
        <Link href="/profile/edit" className="text-sm font-bold underline">Edit</Link>
      </div>
      <div className="account-list">
        {(["chesscom", "lichess"] as const).map(p=><div key={p} className="account-row">
          <div className="min-w-0 flex-1"><strong>{providerName[p]}</strong><small>{user?.[p] ? "@"+user[p] : "Not added"}</small></div>
          <Link className="chip" href={user?.[p] ? (p==="chesscom"?"/games":"/create/import?source=lichess") : "/profile/edit"}>{user?.[p]?"Import games":"Add"}</Link>
        </div>)}
      </div>
      <p className="sub">Public usernames only. No password needed.</p>
    </section>
    <details className="profile-copy-link"><summary>Older conversations</summary><p className="sub mt-2">Challenges and discussions from the earlier beta.</p><Link className="chip mt-2" href="/inbox?legacy=1">View previous chats</Link></details>
  </section>;
}

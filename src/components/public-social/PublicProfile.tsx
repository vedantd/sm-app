"use client";
import { discoverEnabled } from "@/lib/launch-features";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Feedback, Notice } from "@/components/Flow";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar, IconButton } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { CopyField, ReportButton, Status, useSocialAction } from "@/components/social/Controls";
import { PublicPositionCard } from "./PositionCard";
import { PublicAchievements } from "@/components/Milestones";
import { ApiError, v1Mode } from "@/lib/api/compat";
import { errorMessage } from "@/lib/errors";
import { changeFollow, networkPeople, publicProfile, publicProfileHref, type PublicProfile as Profile, type Page, type PublicPerson, type NetworkOrder } from "@/lib/public-social";
import { signInHref } from "@/lib/navigation";
import { useApp } from "@/lib/store";

export function PublicProfile({ handle, backHref, accountPage=false, privateContent }: { handle: string; backHref?: string; accountPage?:boolean; privateContent?:ReactNode }) {
  const app = useApp();
  // Remount on identity change so account-specific permissions cannot survive sign-in/out.
  return <PublicProfileBody key={handle + ":" + (app.user?.id ?? "guest")} handle={handle} backHref={backHref??(discoverEnabled?"/discover":app.user?"/home":"/")} accountPage={accountPage} privateContent={privateContent}/>;
}

function PublicProfileBody({ handle, backHref, accountPage, privateContent }: { handle: string; backHref: string; accountPage:boolean; privateContent?:ReactNode }) {
  const { user, needsName, guest } = useApp();
  const [profile, setProfile] = useState<Profile>();
  const [order, setOrder] = useState<"recent" | "popular">("recent");
  const [loadedOrder, setLoadedOrder] = useState<"recent" | "popular">();
  const [collection,setCollection]=useState("");
  const [loadedCollection,setLoadedCollection]=useState<string>();
  const [network, setNetwork] = useState<NetworkOrder>();
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!v1Mode) return;
    const controller = new AbortController();
    publicProfile(handle, order, 0, controller.signal,collection).then(p => {
      if (controller.signal.aborted) return;
      setProfile(p); setLoadedOrder(order); setLoadedCollection(collection); setError(""); setMissing(false);
    }).catch(e => {
      if (controller.signal.aborted) return;
      const notFound=e instanceof ApiError && e.status === 404;
      setMissing(notFound); setError(errorMessage(e)); if(notFound)setProfile(undefined);
    });
    return () => controller.abort();
  }, [handle, order, revision,collection]);
  async function follow() {
    if (!profile || busy) return;
    setBusy(true); setError("");
    try {
      await changeFollow(profile.handle, !profile.isFollowing);
      setRevision(n => n + 1);
      // Update immediately only after the authenticated request succeeds.
      setProfile(p => p ? { ...p, isFollowing: !p.isFollowing, stats: { ...p.stats, followers: Math.max(0, p.stats.followers + (p.isFollowing ? -1 : 1)) } } : p);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function more() {
    if (!profile || loadedOrder !== order || loadedCollection !== collection || profile.nextOffset === null || busy) return;
    setBusy(true); setError("");
    try {
      const page = await publicProfile(handle, order, profile.nextOffset,undefined,collection);
      setProfile(p => p ? { ...page, items: [...p.items, ...page.items.filter(i => !p.items.some(old => old.id === i.id))] } : p);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  if (!v1Mode || missing) return <Notice title="Profile unavailable" href={backHref} action={discoverEnabled?"Discover positions":"Back home"}>This player may have changed their username or their account is unavailable.</Notice>;
  const signin = signInHref(needsName ? "/username" : "/sign-in", publicProfileHref(handle));
  return (
    <PhoneShell className="wide">
      <TopBar left={accountPage?undefined:<IconButton label={profile?.own ? "Back to account" : backHref === "/people" ? "Back to Friends" : discoverEnabled?"Discover":"Back home"} href={profile?.own ? "/profile" : backHref}>←</IconButton>} center={<Logo />} right={accountPage?<IconButton href="/profile/settings" label="Settings"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="12" cy="12" r="3"/><path d="m10 2-.7 3-2 .9-2.8-1.5-2 3.5 2.4 2.1v2l-2.4 2.1 2 3.5 2.8-1.5 2 .9.7 3h4l.7-3 2-.9 2.8 1.5 2-3.5-2.4-2.1v-2l2.4-2.1-2-3.5-2.8 1.5-2-.9L14 2Z"/></svg></IconButton>:undefined}/>
      <main className={"flow public-profile-main" + (profile ? " public-profile-loaded" : "")}>
        {!profile ? <section className="panel space-y-3" role="status">
          {error ? <><Feedback error={error} /><Button onClick={() => setRevision(n => n + 1)}>Retry</Button></> : "Loading profile…"}
        </section> : <>
          <section className="public-profile-hero">
            <div className="flex items-center gap-4">
              <Rook color="violet" size={60} className="shrink-0 -rotate-6" />
              <div className="min-w-0">
                <h1 className={"title ui-identity [overflow-wrap:anywhere] " + (profile.handle.length > 13 ? "!text-xl" : profile.handle.length > 9 ? "!text-2xl" : "!text-3xl")}>@{profile.handle}</h1>
              </div>
            </div>
            <div className="public-stats" aria-label="Public profile statistics">
              {profile.stats.movesReceived>0?<div className="public-primary-stat"><strong>{profile.stats.movesReceived.toLocaleString()}</strong><span>Attempts received</span></div>:<div className="public-empty-stat"><strong>{profile.own?"Your next move starts here.":"A new creator"}</strong><span>{profile.own?"Publish and share a position to get your first response.":"No public attempts yet."}</span></div>}
              <div className="public-secondary-stats">
                <div><strong>{profile.stats.positions.toLocaleString()}</strong><span>Positions</span></div>
                <button type="button" onClick={() => setNetwork(v => v === "followers" ? undefined : "followers")} aria-pressed={network === "followers"}><strong>{profile.stats.followers.toLocaleString()}</strong><span>Followers</span></button>
                <button type="button" onClick={() => setNetwork(v => v === "following" ? undefined : "following")} aria-pressed={network === "following"}><strong>{profile.stats.following.toLocaleString()}</strong><span>Following</span></button>
              </div>
              <p className="sub text-center px-3">{profile.stats.playersReached.toLocaleString()} distinct {profile.stats.playersReached === 1 ? "player" : "players"} on currently public positions</p>
            </div>
            {profile.own ? <div className="public-profile-actions"><ShareProfile handle={profile.handle} /><Link className="chip" href="/profile/edit">Edit profile</Link><Link className="chip" href="/profile/settings">Settings</Link></div> : (!user || guest) ? <Button variant="lime" href={signin}>{guest ? "Save account to follow" : "Sign in to follow"}</Button> : profile.canFollow ?
              <Button variant={profile.isFollowing ? "secondary" : "lime"} disabled={busy} onClick={() => void follow()}>{busy ? "Updating…" : profile.isFollowing ? "Following · Unfollow" : "Follow"}</Button> :
              null}
            {!profile.own && user && !guest && <RelationshipActions person={profile} />}
            {!profile.own && <details className="profile-copy-link"><summary>Share profile link</summary><CopyField label="Public profile link" value={location.origin + publicProfileHref(profile.handle)} /></details>}
            <PublicAchievements achievements={profile.achievements}/>
            <Feedback error={error} />
          </section>
          {network ? <NetworkList key={handle + network + revision} handle={handle} direction={network} onClose={() => setNetwork(undefined)} /> : <section className="public-profile-positions space-y-3" aria-label="Public positions">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-title">Positions</h2>
              <div className="flex gap-1" aria-label="Sort positions">
                {(["recent", "popular"] as const).map(o => <button key={o} className="chip" disabled={busy} aria-pressed={order === o} onClick={() => { setOrder(o); }}>{o === "recent" ? "Recent" : "Popular"}</button>)}
              </div>
            </div>
            {!!profile.collections?.length && <label className="block"><span className="eyebrow">Collections</span><select className="field" aria-label="Filter public positions by collection" value={collection} onChange={e=>setCollection(e.target.value)}><option value="">All positions</option>{profile.collections.map(c=><option key={c.name} value={c.name}>{c.name} ({c.positions})</option>)}</select></label>}
            {loadedOrder !== order || loadedCollection!==collection ? <div className="feed-loading" role="status"><div className="route-loading-skeleton" aria-hidden="true"><span/><span/><span/></div><span className="sub">{error ? "Could not load this order. Try again." : "Finding positions…"}</span>{error && <button className="chip" onClick={()=>setRevision(n=>n+1)}>Retry</button>}</div> : !profile.items.length ? <div className="panel space-y-3"><p className="font-bold">No public positions yet.</p><p className="sub">{profile.own ? "Publish a position from a finished game to start your public collection." : "Follow to find their next public position."}</p>{profile.own && <Button href="/games">Find a position</Button>}</div> : <div className="public-position-grid creator-portfolio-grid">{profile.items.map(p => <PublicPositionCard key={p.id} position={p} showCreator={false} />)}</div>}
            {loadedOrder === order && profile.nextOffset !== null && <Button variant="secondary" disabled={busy} onClick={() => void more()}>Load more</Button>}
          </section>}
        </>}
        {accountPage && user?.handle===handle && privateContent}
      </main>
      {user && <BottomNav />}
    </PhoneShell>
  );
}

/** Relationship actions remain private to the signed-in viewer. Following never grants chat access. */
function RelationshipActions({ person }: { person: PublicPerson }) {
  const {user} = useApp();
  const router = useRouter();
  const {run,busy,error,notice}=useSocialAction();
  const [confirm,setConfirm]=useState(false);
  if (!user || user.id===person.id) return null;
  return <details className="profile-more">
    <summary>More</summary>
    <div className="space-y-2">
      <button className="text-sm font-bold underline" onClick={()=>setConfirm(true)}>Block player</button>
      <ReportButton subject={"player:"+person.id}/>
      {confirm && <div className="panel space-y-2">
        <p className="sub">Block @{person.handle}? You will no longer see each other in discovery or be able to share positions.</p>
        <Button disabled={busy} onClick={async()=>{if(await run("block",{target:person.id},"Player blocked.")!==undefined)router.replace(discoverEnabled?"/discover":"/home");}}>Confirm block</Button>
        <Button variant="ghost" disabled={busy} onClick={()=>setConfirm(false)}>Cancel</Button>
      </div>}
      <Status error={error} notice={notice}/>
    </div>
  </details>;
}

function ShareProfile({ handle }: { handle: string }) {
  const [status, setStatus] = useState("");
  const [copyFallback, setCopyFallback] = useState(false);
  async function share() {
    const url = location.origin + publicProfileHref(handle);
    setStatus("");
    if (navigator.share) {
      try { await navigator.share({ title: "@" + handle + " on SameMove", text: "Play my chess positions on SameMove. One move. No takebacks.", url }); return; }
      catch (e) { if (e instanceof Error && e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); setStatus("Profile link copied."); }
    catch { setCopyFallback(true); setStatus("Copy this link to share your profile."); }
  }
  return <div className="profile-share-action space-y-1">
    <Button variant="lime" onClick={() => void share()}>Share profile</Button>
    {status && <p className="sub text-center" role="status">{status}</p>}
    {copyFallback && <CopyField label="Public profile link" value={location.origin + publicProfileHref(handle)} />}
  </div>;
}

function NetworkList({ handle, direction, onClose }: { handle: string; direction: NetworkOrder; onClose: () => void }) {
  const [page, setPage] = useState<Page<PublicPerson>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    networkPeople(handle, direction, 0, controller.signal).then(p => { if (!controller.signal.aborted) { setPage(p); setError(""); } }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
    return () => controller.abort();
  }, [handle, direction, revision]);
  async function more() {
    if (!page || page.nextOffset === null || busy) return;
    setBusy(true);
    try {
      const next = await networkPeople(handle, direction, page.nextOffset);
      setPage(p => p ? { ...next, items: [...p.items, ...next.items.filter(i => !p.items.some(old => old.id === i.id))] } : next);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <section className="panel space-y-3">
    <div className="flex justify-between items-center"><h2 className="section-title capitalize">{direction}</h2><button className="chip" onClick={onClose}>Close</button></div>
    {error ? <><Feedback error={error} /><Button variant="secondary" onClick={() => setRevision(n => n + 1)}>Retry</Button></> : !page ? <p role="status">Loading…</p> : !page.items.length ? <p className="sub">No people here yet.</p> : page.items.map(p => <Link href={publicProfileHref(p.handle)} className="account-row" key={p.id}><Rook size={32} color="violet" /><strong>@{p.handle}</strong><span className="ml-auto">›</span></Link>)}
    {page?.nextOffset != null && <Button variant="secondary" disabled={busy} onClick={() => void more()}>Load more</Button>}
  </section>;
}

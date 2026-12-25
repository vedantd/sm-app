"use client";
import { discoverEnabled } from "@/lib/launch-features";
import { useEffect, useState } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Feedback, Notice } from "@/components/Flow";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { TabHeader } from "@/components/TabHeader";
import { Rook } from "@/components/Rook";
import { PuzzleShelf } from "@/components/public-social/PuzzleShelf";
import { PublicPositionCard } from "@/components/public-social/PositionCard";
import { v1Mode } from "@/lib/api/compat";
import { discoverPositions, searchPublicPeople, suggestedPeople, publicProfileHref, type Page, type DiscoverOrder, type PublicPerson, type PublicPosition } from "@/lib/public-social";
import { errorMessage } from "@/lib/errors";
import { useApp } from "@/lib/store";
import { signInHref } from "@/lib/navigation";

export default function Discover() {
  const { user } = useApp();
  if (!discoverEnabled) redirect("/home");
  if (!v1Mode) return <Notice title="Discover is unavailable in demo mode" action="Back home" />;
  return <DiscoverBody key={user?.id ?? "guest"} />;
}

function DiscoverBody() {
  const { user: viewer, needsName, guest } = useApp();
  const user=guest ? undefined : viewer;
  const [order, setOrder] = useState<DiscoverOrder>("for-you");
  const [suggested, setSuggested] = useState<(PublicPerson & {positions:number})[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    suggestedPeople(controller.signal).then(r => { if (!controller.signal.aborted) setSuggested(r.items); }).catch(() => {});
    return () => controller.abort();
  }, []);
  const [search, setSearch] = useState("");
  const [pages, setPages] = useState<Partial<Record<DiscoverOrder, Page<PublicPosition>>>>({});
  const page = pages[order];
  const [searchResult, setSearchResult] = useState<{query:string; items:PublicPerson[]}>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const query = search.trim().replace(/^@/, "");
  const searching = query.length > 0;
  const people=searchResult?.query===query?searchResult.items:undefined;
  useEffect(() => {
    const controller = new AbortController();
    if (searching) {
      if (query.length < 2) return;
      const timeout = setTimeout(() => {
        searchPublicPeople(query, controller.signal).then(r => { if (!controller.signal.aborted) { setSearchResult({query,items:r.items}); setError(""); } }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
      }, 250);
      return () => { clearTimeout(timeout); controller.abort(); };
    }
    discoverPositions(order, 0, controller.signal).then(r => { if (!controller.signal.aborted) { setPages(p=>({...p,[order]:r})); setError(""); } }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
    return () => controller.abort();
  }, [order, query, searching, revision]);
  async function more() {
    if (!page || page.nextOffset === null || busy) return;
    setBusy(true);
    try {
      const next = await discoverPositions(order, page.nextOffset);
      setPages(p => {const previous=p[order];return {...p,[order]:previous ? { ...next, items: [...previous.items, ...next.items.filter(i => !previous.items.some(old => old.id === i.id))] } : next};});
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  const options: DiscoverOrder[] = user ? ["for-you", "following", "popular", "recent"] : ["for-you", "popular", "recent"];
  const labels: Record<DiscoverOrder, string> = { "for-you": "For you", following: "Following", popular: "Popular", recent: "Recent" };
  return <PhoneShell className="wide">
    {user ? <TabHeader /> : <TopBar center={<Logo />} />}
    <main className="flow public-discover-main">
      <div className="home-title-row"><h1 className="title">Discover.</h1></div>
      <input className="field" type="search" maxLength={19} placeholder="Find a player by username" aria-label="Search public profiles" value={search} onChange={e => { setSearch(e.target.value); setError(""); }} />
      {!searching && <div className="flex flex-wrap gap-2" aria-label="Position feed">
        {options.map(o => <button key={o} className="chip" disabled={busy} aria-pressed={order === o} onClick={() => { if (order !== o) { setOrder(o); setError(""); } }}>{labels[o]}</button>)}
      </div>}
      {!searching && order === "for-you" && <PuzzleShelf dailyOnly={!page || page.items.length >= 3} />}
      {error && <><Feedback error={error} /><button className="chip" onClick={() => { setError(""); setRevision(n => n + 1); }}>Retry</button></>}
      {searching ? <section className="panel space-y-3 player-search-results" aria-label="Player search results">
        {query.length < 2 ? <p className="sub">Type at least two characters.</p> : !people && !error ? <p role="status">Searching…</p> : people?.length ? people.map(p => <Link key={p.id} className="account-row" href={publicProfileHref(p.handle)}><Rook color="violet" size={36} /><strong>@{p.handle}</strong><span className="ml-auto">›</span></Link>) : !error && <p className="sub">No public profiles match.</p>}
      </section> : !page && !error ? <div className="feed-loading" role="status"><div className="route-loading-skeleton" aria-hidden="true"><span/><span/><span/></div><span className="sub">Finding positions…</span></div> : page?.items.length ? <>
        <div className="public-position-grid">{page.items.map(p => <PublicPositionCard key={p.id} position={p} />)}</div>
        {page.nextOffset !== null && <Button variant="secondary" disabled={busy} onClick={() => void more()}>Load more</Button>}
      </> : !error && <section className="panel space-y-3"><h2 className="section-title text-center">{order === "following" ? "Find people to follow" : "No player posts yet"}</h2><p className="sub text-center">{order === "following" ? "Follow players to see their positions here." : "Share a position from one of your games."}</p><Button href={order !== "following" ? (user ? "/games" : signInHref(needsName ? "/username" : "/sign-in", "/discover")) : undefined} onClick={order === "following" ? () => { setOrder("for-you"); } : undefined}>{order === "following" ? "Explore positions" : user ? "Share a position" : "Join SameMove"}</Button></section>}
      {!searching && (order === "for-you" || order === "following") && suggested.length > 0 && <section className="panel space-y-3" aria-label="Suggested players">
        <h2 className="section-title">Players to discover</h2>
        {suggested.map(p => <Link key={p.id} className="account-row" href={publicProfileHref(p.handle)}><Rook color="violet" size={36}/><span className="min-w-0"><strong>@{p.handle}</strong><small className="block sub">{p.positions} public {p.positions === 1 ? "position" : "positions"}</small></span><span className="ml-auto">View →</span></Link>)}
      </section>}
    </main>
    {user && <BottomNav />}
  </PhoneShell>;
}

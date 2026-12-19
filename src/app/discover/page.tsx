"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Feedback, Notice } from "@/components/Flow";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { TabHeader } from "@/components/TabHeader";
import { Rook } from "@/components/Rook";
import { PublicPositionCard } from "@/components/public-social/PositionCard";
import { v1Mode } from "@/lib/api/compat";
import { discoverPositions, searchPublicPeople, publicProfileHref, type Page, type DiscoverOrder, type PublicPerson, type PublicPosition } from "@/lib/public-social";
import { errorMessage } from "@/lib/errors";
import { useApp } from "@/lib/store";
import { signInHref } from "@/lib/navigation";

export default function Discover() {
  const { user } = useApp();
  if (!v1Mode) return <Notice title="Discover is unavailable in demo mode" action="Back home" />;
  return <DiscoverBody key={user?.id ?? "guest"} />;
}

function DiscoverBody() {
  const { user, needsName } = useApp();
  const [order, setOrder] = useState<DiscoverOrder>(user ? "following" : "recent");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState<Page<PublicPosition>>();
  const [people, setPeople] = useState<PublicPerson[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const query = search.trim().replace(/^@/, "");
  const searching = query.length > 0;
  useEffect(() => {
    const controller = new AbortController();
    if (searching) {
      if (query.length < 2) return;
      const timeout = setTimeout(() => {
        searchPublicPeople(query, controller.signal).then(r => { if (!controller.signal.aborted) { setPeople(r.items); setError(""); } }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
      }, 250);
      return () => { clearTimeout(timeout); controller.abort(); };
    }
    discoverPositions(order, 0, controller.signal).then(r => { if (!controller.signal.aborted) { setPage(r); setError(""); } }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
    return () => controller.abort();
  }, [order, query, searching, revision]);
  async function more() {
    if (!page || page.nextOffset === null || busy) return;
    setBusy(true);
    try {
      const next = await discoverPositions(order, page.nextOffset);
      setPage(p => p ? { ...next, items: [...p.items, ...next.items.filter(i => !p.items.some(old => old.id === i.id))] } : next);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  const options: DiscoverOrder[] = user ? ["following", "popular", "recent"] : ["popular", "recent"];
  const labels: Record<DiscoverOrder, string> = { following: "Following", popular: "Popular", recent: "Recent" };
  return <PhoneShell className="wide">
    {user ? <TabHeader /> : <TopBar center={<Logo />} />}
    <main className="flow public-discover-main">
      <div><h1 className="title">Discover.</h1><p className="sub">Interesting positions from real games, shared by their players.</p></div>
      <input className="field" type="search" maxLength={19} placeholder="Find a player by username" aria-label="Search public profiles" value={search} onChange={e => { setSearch(e.target.value); setPeople(undefined); setError(""); }} />
      {!searching && <div className="flex flex-wrap gap-2" aria-label="Position feed">
        {options.map(o => <button key={o} className="chip" disabled={busy} aria-pressed={order === o} onClick={() => { if (order !== o) { setOrder(o); setPage(undefined); setError(""); } }}>{labels[o]}</button>)}
      </div>}
      {error && <><Feedback error={error} /><button className="chip" onClick={() => { setError(""); setRevision(n => n + 1); }}>Retry</button></>}
      {searching ? <section className="panel space-y-3" aria-label="Player search results">
        {query.length < 2 ? <p className="sub">Type at least two characters.</p> : !people && !error ? <p role="status">Searching…</p> : people?.length ? people.map(p => <Link key={p.id} className="account-row" href={publicProfileHref(p.handle)}><Rook color="violet" size={36} /><strong>@{p.handle}</strong><span className="ml-auto">›</span></Link>) : !error && <p className="sub">No public profiles match.</p>}
      </section> : !page && !error ? <p role="status" className="sub">Finding positions…</p> : page?.items.length ? <>
        <div className="public-position-grid">{page.items.map(p => <PublicPositionCard key={p.id} position={p} />)}</div>
        {page.nextOffset !== null && <Button variant="secondary" disabled={busy} onClick={() => void more()}>Load more</Button>}
      </> : !error && <section className="panel space-y-3"><Rook size={64} color="violet" className="mx-auto" /><h2 className="section-title text-center">{order === "following" ? "Find people to follow" : "No positions yet"}</h2><p className="sub text-center">{order === "following" ? "Discover players and follow them to see their next moves here." : "Be one of the first to share a moment with everyone."}</p><Button href={order !== "following" ? (user ? "/games" : signInHref(needsName ? "/username" : "/sign-in", "/discover")) : undefined} onClick={order === "following" ? () => { setOrder("recent"); setPage(undefined); } : undefined}>{order === "following" ? "Browse recent positions" : user ? "Share a position" : "Join SameMove"}</Button></section>}
    </main>
    {user && <BottomNav />}
  </PhoneShell>;
}

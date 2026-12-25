"use client";
import { discoverEnabled } from "@/lib/launch-features";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Flow";
import { Rook } from "@/components/Rook";
import { Status, useSocialAction } from "@/components/social/Controls";
import { useApp } from "@/lib/store";
import { v1Mode } from "@/lib/api/compat";
import { consumeIntent, readIntent } from "@/lib/share-intent";
import { unavailable } from "@/lib/challenges";
import { GameAnalysis } from "@/components/GameAnalysis";
import { PushPrompt } from "@/components/PushPrompt";
import { ListingControl } from "@/components/public-social/ListingControl";
import { PublicLinkShare } from "@/components/PublicLinkShare";
import { ChallengeShare } from "./ChallengeShare";

type Destination = { id: string; name: string; kind: "friend" | "group" };
type Receipt = { destinations: Destination[]; alreadyPlayed: string[] };
const destinationKey = (d: Pick<Destination, "kind" | "id">) => d.kind + ":" + d.id;
const lastKey = (user: string) => "samemove-last-destination:" + user;

function recentKeys(uid?: string): string[] {
  if (!uid) return [];
  try {
    const last = JSON.parse(localStorage.getItem(lastKey(uid)) || "null");
    const ids = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
    return [...ids(last?.people).map(id => "friend:" + id), ...ids(last?.groups).map(id => "group:" + id)];
  } catch {
    return [];
  }
}

export function PositionShare({token,reshare=false,legacy=false}:{token?:string;reshare?:boolean;legacy?:boolean}) {
  const {user}=useApp();
  const key=(user?.id??"guest")+":"+(token??"latest")+":"+reshare;
  // Old explicit chat sends still work during beta; the default creation
  // flow never asks anyone to move their contacts into SameMove.
  return !v1Mode||legacy ? <ShareBody key={key} token={token} reshare={reshare}/> : <ChallengeShare key={key} token={token} reshare={reshare}/>;
}

function ShareBody({ token, reshare }: { token?: string; reshare: boolean }) {
  const { sent, user, players, friends, circles } = useApp();
  const c = token ? sent.find(s => s.token === token) : sent[0];
  const { run, busy, error, setError } = useSocialAction();
  const linkAction = useSocialAction();
  const [intent] = useState(() => user && !reshare ? readIntent(user.id) : undefined);
  const preset = intent?.target ? (intent.target.kind === "circle" ? "group:" : "friend:") + intent.target.id : undefined;
  // A destination opened deliberately from a chat is the only preselection.
  // Last-used destinations are suggestions, never implicit recipients.
  const [selected, setSelected] = useState<string[]>(() => preset ? [preset] : []);
  const [recent, setRecent] = useState(() => recentKeys(user?.id));
  const [query, setQuery] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const inFlight = useRef(false);
  const initialized = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const uid = user?.id;

  useEffect(() => {
    if (!uid || initialized.current) return;
    initialized.current = true;
    consumeIntent(uid);
  }, [uid]);

  useEffect(() => {
    if (receipt) heading.current?.focus();
  }, [receipt]);

  if (!c || unavailable(c) || !user)
    return (
      <Notice
        title={c ? "This position is closed" : "Position unavailable"}
        href="/responses"
        action="Go to Results"
      />
    );

  const friendIds = new Set(friends.filter(f => f.status === "accepted" && (f.from === uid || f.to === uid))
    .map(f => f.from === uid ? f.to : f.from));
  const destinations: Destination[] = [
    ...players.filter(p => friendIds.has(p.id)).map(p => ({ id: p.id, name: "@" + p.handle, kind: "friend" as const })),
    ...circles.filter(g => g.myStatus === "active" && !g.archived).map(g => ({ id: g.id, name: g.name, kind: "group" as const })),
  ];
  const chosen = destinations.filter(d => selected.includes(destinationKey(d)));
  const sentKeys = new Set(c.tracking?.destinations.filter(d => d.open && d.target && d.kind !== "link")
    .map(d => (d.kind === "direct" ? "friend:" : "group:") + d.target) ?? []);
  // Use the last successful send on this device, with server-backed history
  // as a fallback on a new device. Never show a destination twice.
  const availableRecent = recent.filter(key => destinations.some(d => destinationKey(d) === key));
  const recentSet = new Set(availableRecent.length ? availableRecent : sent
    .flatMap(s => s.tracking?.destinations ?? [])
    .filter(d => d.target && d.kind !== "link")
    .sort((a, b) => b.at - a.at)
    .map(d => (d.kind === "direct" ? "friend:" : "group:") + d.target)
    .filter((key, i, keys) => keys.indexOf(key) === i).slice(0, 3));
  const rank = (d: Destination) => destinationKey(d) === preset ? 0 : recentSet.has(destinationKey(d)) ? 1 : 2;
  const shown = destinations
    .filter(d => d.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const showSelectionSummary = chosen.length > 0 && (shown.length > 5 || chosen.some(d => !shown.includes(d)));
  const hasPrivate = destinations.length > 0;
  const externalFirst = !hasPrivate || (!!intent && !destinations.some(d => destinationKey(d) === preset));
  const link = c.linkId ? location.origin + "/c/" + c.linkId : "";
  const resultsHref = "/responses/" + c.token;
  const canTrack = !!(c.linkId || c.publicListed || c.tracking?.everShared || c.tracking?.destinations.length || c.replies.length);

  async function send() {
    if (inFlight.current || busy || !chosen.length || chosen.length > 25) return;
    inFlight.current = true;
    const targets = chosen.filter(d => d.kind === "friend").map(d => d.id);
    const circleIds = chosen.filter(d => d.kind === "group").map(d => d.id);
    try {
      const r = await run<{ alreadyPlayed?: { handle: string }[] } | null>(
        "send", { challenge: c!.token, targets, circles: circleIds },
      );
      if (r === undefined) return;
      try {
        localStorage.setItem(lastKey(user!.id), JSON.stringify({ people: targets, groups: circleIds }));
      } catch {}
      setRecent(chosen.map(destinationKey));
      setReceipt({ destinations: chosen, alreadyPlayed: (r?.alreadyPlayed ?? []).map(p => "@" + p.handle) });
      setSelected([]);
      setQuery("");
    } finally {
      inFlight.current = false;
    }
  }

  const privateOptions = (
    <section key="private" className="space-y-4" aria-label="Private sharing">
      <div className="share-option">
        <div>
          <h2 className="section-title">Send to friends or groups</h2>
          <p className="sub">Choose who gets this position in their inbox.</p>
        </div>
        {!hasPrivate ? (
          <div className="flex flex-wrap gap-2">
            <Link className="chip" href="/people">Add a friend</Link>
            <Link className="chip" href="/circles">Create a group</Link>
          </div>
        ) : <>
          <input
            type="search"
            className="field"
            aria-label="Search friends and groups"
            placeholder="Search friends or groups"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <div className="share-recipient-list" aria-label="Recipients">
            {shown.map(d => {
              const key = destinationKey(d), checked = selected.includes(key);
              return (
                <label key={key} className={"share-recipient" + (checked ? " is-selected" : "")}>
                  <Rook size={38} color={d.kind === "friend" ? "violet" : undefined} />
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate">{d.name}</strong>
                    <span className="sub block text-xs">
                      {d.kind === "friend" ? "Friend" : "Group"}
                      {sentKeys.has(key) ? " · Already shared" : recentSet.has(key) ? " · Recent" : ""}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    aria-label={d.name + (d.kind === "group" ? " (group)" : "")}
                    className="size-5 shrink-0 accent-ink"
                    checked={checked}
                    disabled={busy}
                    onChange={e => setSelected(v => e.target.checked ? [...v, key] : v.filter(x => x !== key))}
                  />
                </label>
              );
            })}
            {!shown.length && <p className="sub py-4 text-center">No matching friends or groups.</p>}
          </div>
          {showSelectionSummary && (
            <div className="share-chosen" aria-label="Selected recipients">
              <span className="text-xs font-bold">{chosen.length} selected</span>
              {chosen.map(d => (
                <span key={destinationKey(d)} className="share-chosen-chip">
                  <span className="truncate">{d.name}</span>
                  <button type="button" disabled={busy} aria-label={"Remove " + d.name}
                    onClick={() => setSelected(v => v.filter(x => x !== destinationKey(d)))}>✕</button>
                </span>
              ))}
            </div>
          )}
          {chosen.length > 25 && <p className="sub" role="status">Choose up to 25 friends or groups at a time.</p>}
          <Button disabled={busy || !chosen.length || chosen.length > 25} onClick={() => void send()}>
            {busy ? "Sending…" : chosen.length === 1 ? "Send to " + chosen[0].name : chosen.length ? "Send to " + chosen.length + " chats" : "Send position"}
          </Button>
          <Status error={error} notice="" />
        </>}
      </div>
    </section>
  );
  const externalOptions = (
    <section key="external" className="space-y-4" aria-label="External sharing">
      <div className="share-option is-public">
        <div>
          <h2 className="section-title">Share a link</h2>
          <p className="sub">Anyone with the link can play, including friends outside SameMove.</p>
        </div>
        {link && c.linkId ? (
          <PublicLinkShare linkId={c.linkId} link={link} creator={user.handle} question={c.question} />
        ) : <>
          <Status error={linkAction.error} notice="" />
          <Button variant={externalFirst ? "primary" : "secondary"} disabled={linkAction.busy}
            onClick={() => void linkAction.run("makeLink", { challenge: c.token })}>
            {linkAction.busy ? "Creating link…" : linkAction.error ? "Try again" : "Create a public link"}
          </Button>
        </>}
      </div>
      {v1Mode && <details className="reveal-more">
        <summary>{c.publicListed ? "Published publicly" : discoverEnabled?"Publish to Discover":"Publish to profile"}</summary>
        <div className="reveal-more-body">
          <ListingControl key={c.token} challenge={c} />
        </div>
      </details>}
      {canTrack && <Button variant="secondary" href={resultsHref}>Track results</Button>}
    </section>
  );

  return (
    <PhoneShell className="wide">
      <TopBar center={<Logo />} right={
        <IconButton label="Close" href={reshare || receipt ? resultsHref : "/responses"}>✕</IconButton>
      } />
      <main className="flow dashboard social-dashboard">
        <div className="social-span">
          <p className="eyebrow">{receipt ? "Shared" : "Position ready"} · Move {c.moveNumber}</p>
          <h1 ref={heading} tabIndex={receipt ? -1 : undefined} className="title">
            {receipt ? <>Position <em>shared.</em></> : reshare ? <>Share this <em>position.</em></> : <>Send your <em>position.</em></>}
          </h1>
          <div className="card card-info space-y-3">
            <div className="flex items-center gap-3">
              <Rook size={54} />
              <div className="min-w-0">
                <p className="eyebrow">Your question</p>
                <strong className="text-xl break-words">{c.question}</strong>
              </div>
            </div>
            {!receipt && <p className="sub">{c.challengeMode === "engine" ? "Friends play up to three moves against engine defense. Your move and intended line stay hidden until they submit." : "Everyone gets one move. Your move stays hidden until they play."}</p>}
            <GameAnalysis c={c} />
          </div>
        </div>
        {receipt ? (
          <section className="share-option share-receipt social-span" aria-label="Send confirmation">
            <div className="flex items-center gap-3">
              <span className="share-receipt-check" aria-hidden="true">✓</span>
              <div className="min-w-0" role="status">
                <h2 className="section-title break-words">Sent to{receipt.destinations.length > 1 ? " " + receipt.destinations.length + " chats" : ""}</h2>
              </div>
            </div>
            <ul className="flex min-w-0 flex-wrap gap-2" aria-label="Sent to">
              {receipt.destinations.map(d => (
                <li key={destinationKey(d)} className="chip max-w-full">
                  <span className="min-w-0 break-all">{d.name}</span>
                </li>
              ))}
            </ul>
            <p className="sub">See their moves as they come in.</p>
            {receipt.alreadyPlayed.length > 0 && <p className="sub">{receipt.alreadyPlayed.join(", ")} already played this position.</p>}
            <Button href={resultsHref}>Track results</Button>
            <Button variant="secondary" onClick={() => { setReceipt(null); setError(""); }}>Share again</Button>
            <PushPrompt context="sent" />
          </section>
        ) : externalFirst ? [externalOptions, privateOptions] : [privateOptions, externalOptions]}
      </main>
    </PhoneShell>
  );
}

"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Flow";
import { Rook } from "@/components/Rook";
import {
  Status,
  useSocialAction,
} from "@/components/social/Controls";
import { useApp } from "@/lib/store";
import { consumeIntent, readIntent } from "@/lib/share-intent";
import { unavailable } from "@/lib/challenges";
import { GameAnalysis } from "@/components/GameAnalysis";
import { PushPrompt } from "@/components/PushPrompt";
import { ListingControl } from "@/components/public-social/ListingControl";
import { PublicLinkShare } from "@/components/PublicLinkShare";

/** The last private destination, per user, offered as the default next time. */
const lastKey = (user: string) => "samemove-last-destination:" + user;

type Selection = { people: string[]; groups: string[]; picking: boolean; from: "back" | "last" | "reply-link" | null };
function initialSelection(uid: string | undefined, reshare: boolean): Selection {
  const empty:Selection={people:[],groups:[],picking:true,from:null};
  if(!uid || reshare) return empty;
  const intent=readIntent(uid);
  if(intent) {
    const target=intent.target;
    return {people:target?.kind==="friend"?[target.id]:[],groups:target?.kind==="circle"?[target.id]:[],
      picking:!target,from:target?"back":intent.reply?"reply-link":null};
  }
  try {
    const last=JSON.parse(localStorage.getItem(lastKey(uid)) || "null");
    const ids=(value:unknown):string[]=>Array.isArray(value)?value.filter((id:unknown)=>typeof id==="string"):[];
    const people=ids(last?.people),groups=ids(last?.groups);
    if(people.length||groups.length)return {people,groups,picking:false,from:"last"};
  } catch {}
  return empty;
}

export function PositionShare({ token, reshare = false }: { token?: string; reshare?: boolean }) {
  const {user}=useApp();
  return <ShareBody key={(user?.id??"guest")+":"+(token??"latest")} token={token} reshare={reshare}/>;
}

function ShareBody({token, reshare}:{token?:string; reshare:boolean}) {
  const { sent, user, players, friends, circles } = useApp();
  const c = token ? sent.find((s) => s.token === token) : sent[0];
  const { run, busy, error, notice } = useSocialAction();
  const linkAction = useSocialAction();
  const [initial] = useState(()=>initialSelection(user?.id,reshare));
  const [people, setPeople] = useState<string[]>(initial.people),
    [groups, setGroups] = useState<string[]>(initial.groups),
    [query, setQuery] = useState(""),
    [played, setPlayed] = useState<string[]>([]),
    [sentOnce, setSentOnce] = useState(false),
    [picking, setPicking] = useState(initial.picking),
    [from, setFrom] = useState<Selection["from"]>(initial.from);
  const initialized=useRef(false);
  const uid = user?.id;
  const friendIds = friends
    .filter((f) => f.status === "accepted")
    .map((f) => (f.from === user!.id ? f.to : f.from));
  const availableFriends = players.filter((p) => friendIds.includes(p.id));
  const availableCircles = circles.filter(
    (g) => g.myStatus === "active" && !g.archived,
  );
  useEffect(() => {
    if (!uid || initialized.current) return;
    initialized.current=true;
    consumeIntent(uid); // remove only after the mounted picker reads it
  }, [uid]);
  if (!c || unavailable(c))
    return (
      <Notice
        title={c ? "This position is closed" : "Position unavailable"}
        href="/responses"
        action="Go to Results"
      />
    );
  const link = c.linkId ? location.origin + "/c/" + c.linkId : "";
  const chosenFriends = availableFriends.filter((p) => people.includes(p.id));
  const chosenGroups = availableCircles.filter((g) => groups.includes(g.id));
  const chosen = [
    ...chosenFriends.map((p) => "@" + p.handle),
    ...chosenGroups.map((g) => g.name),
  ];
  const filter = (s: string) => s.toLowerCase().includes(query.toLowerCase());
  async function send() {
    if (busy || !chosen.length) return;
    setPlayed([]);
    const targets = people.filter((p) => friendIds.includes(p)),
      circleIds = groups.filter((id) => availableCircles.some((g) => g.id === id));
    const r = await run<{ alreadyPlayed?: { handle: string }[] } | null>(
      "send",
      { challenge: c!.token, targets, circles: circleIds },
      "Sent to " + chosen.join(", ") + ".",
    );
    if (r !== undefined) {
      try {
        localStorage.setItem(lastKey(user!.id), JSON.stringify({ people: targets, groups: circleIds }));
      } catch {}
      setPlayed((r?.alreadyPlayed ?? []).map((p) => "@" + p.handle));
      setPeople([]);
      setGroups([]);
      setSentOnce(true);
      setPicking(true);
      setFrom(null);
    }
  }
  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...list, id] : list.filter((x) => x !== id);
  const hasPrivate=availableFriends.length>0||availableCircles.length>0;
  const externalFirst=!hasPrivate||from==="reply-link"||(from==="back"&&!chosen.length)||(reshare&&!!c.linkId);
  const privateOptions=(
        <section key="private" className="space-y-4" aria-label="Private sharing">
          <div className="share-option">
            <div>
              <p className="share-option-kicker">🔒 Private</p>
              <h2 className="section-title">Friends and groups</h2>
              <p className="sub">Send it directly into selected chats and track who played.</p>
            </div>
            {!hasPrivate ? (
              <div className="flex flex-wrap gap-2"><Link className="chip" href="/people">Add a friend</Link><Link className="chip" href="/circles">Create a group</Link></div>
            ) : <>
            {chosen.length > 0 && !picking ? (
              <div className="share-chosen" aria-label="Sending to">
                <span className="text-sm font-bold">
                  {from === "back" ? "Sending back to" : from === "last" ? "Same as last time:" : "Sending to"}
                </span>
                {[
                  ...chosenFriends.map((p) => ({ id: p.id, name: "@" + p.handle, kind: "friend" as const })),
                  ...chosenGroups.map((g) => ({ id: g.id, name: g.name, kind: "group" as const })),
                ].map((t) => (
                  <span key={t.id} className="share-chosen-chip" title={t.name}>
                    <span className="truncate">{t.name}</span>
                    <button
                      type="button"
                      aria-label={"Remove " + t.name}
                      onClick={() =>
                        t.kind === "friend"
                          ? setPeople((v) => v.filter((x) => x !== t.id))
                          : setGroups((v) => v.filter((x) => x !== t.id))
                      }
                    >
                      ✕
                    </button>
                  </span>
                ))}
                <button type="button" className="text-sm font-bold underline" onClick={() => setPicking(true)}>
                  Change
                </button>
              </div>
            ) : (
              <>
                <input
                  className="field"
                  aria-label="Search friends and groups"
                  placeholder="Search friends or groups"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="space-y-3">
                  <h3 className="eyebrow">Friends</h3>
                  {availableFriends
                    .filter((p) => filter(p.handle))
                    .map((p) => (
                      <label
                        key={p.id}
                        className="flex min-w-0 items-center gap-3 border-b border-ink/15 pb-2"
                      >
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-ink"
                          checked={people.includes(p.id)}
                          onChange={(e) => setPeople((v) => toggle(v, p.id, e.target.checked))}
                        />
                        <Rook size={34} color="violet" />
                        <strong className="min-w-0 truncate">@{p.handle}</strong>
                      </label>
                    ))}
                  {!availableFriends.length && (
                    <p className="sub">
                      No friends yet. <Link className="font-bold underline" href="/people">Add a friend</Link>
                    </p>
                  )}
                  <h3 className="eyebrow pt-2">Groups</h3>
                  {availableCircles
                    .filter((g) => filter(g.name))
                    .map((g) => (
                      <label
                        key={g.id}
                        className="flex min-w-0 items-center gap-3 border-b border-ink/15 pb-2"
                      >
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-ink"
                          checked={groups.includes(g.id)}
                          onChange={(e) => setGroups((v) => toggle(v, g.id, e.target.checked))}
                        />
                        <Rook size={34} />
                        <strong className="min-w-0 truncate">{g.name}</strong>
                      </label>
                    ))}
                  {!availableCircles.length && (
                    <p className="sub">
                      No groups yet. <Link className="font-bold underline" href="/circles">Create a group</Link>
                    </p>
                  )}
                </div>
              </>
            )}
            <Button disabled={busy || !chosen.length} onClick={send}>
              {busy ? "Sending…" : chosen.length ? "Send to " + (chosen.length === 1 ? chosen[0] : chosen.length + " friends and groups") : "Choose who to send to"}
            </Button>
            <Status error={error} notice={notice} />
            {played.length > 0 && (
              <p className="sub" role="status">
                {played.join(", ")} already played this one.{" "}
                <Link className="font-bold underline" href={"/responses/" + c.token}>
                  See their move
                </Link>
              </p>
            )}
            </>}
          </div>
          {sentOnce && <PushPrompt context="sent" />}
        </section>
  );
  const externalOptions=(
        <section key="external" className="space-y-4" aria-label="External sharing">
          <div className="share-option is-public">
            <div>
              <p className="share-option-kicker">🔗 Public link</p>
              <h2 className="section-title">Anyone with the link</h2>
              <p className="sub">
                Send it over WhatsApp, Messages or any chat. They can choose a move before signing in.
              </p>
            </div>
            {link && c.linkId ? (
              <PublicLinkShare linkId={c.linkId} link={link} creator={user?.handle} question={c.question} />
            ) : (
              <>
                <Status error={linkAction.error} notice="" />
                <Button
                  variant={externalFirst?"primary":"secondary"}
                  disabled={linkAction.busy}
                  onClick={() => void linkAction.run("makeLink", { challenge: c.token })}
                >
                  {linkAction.busy ? "Creating link…" : linkAction.error ? "Try again" : "Create a public link"}
                </Button>
              </>
            )}
          </div>
          <ListingControl key={c.token} challenge={c} />
          <Button variant="secondary" href={"/responses/" + c.token}>
            Track results
          </Button>
        </section>
  );
  return (
    <PhoneShell className="wide">
      <TopBar
        center={<Logo />}
        right={
          <IconButton label="Close" href={reshare && token ? "/responses/" + token : "/responses"}>
            ✕
          </IconButton>
        }
      />
      <main className="flow dashboard social-dashboard">
        <div className="social-span">
          <p className="eyebrow">Position ready · Move {c.moveNumber}</p>
          <h1 className="title">
            {reshare ? <>Share this <em>position.</em></> : <>Send your <em>position.</em></>}
          </h1>
          <div className="card card-info space-y-3">
            <div className="flex items-center gap-3">
              <Rook size={54} />
              <div className="min-w-0">
                <p className="eyebrow">Your question</p>
                <strong className="text-xl">{c.question}</strong>
              </div>
            </div>
            <p className="sub">{c.challengeMode === "engine" ? "Friends play up to three moves against engine defense. Your move and intended line stay hidden until they submit." : "Everyone gets one move. Your move stays hidden until they play."}</p>
            <GameAnalysis c={c} />
          </div>
        </div>
        {externalFirst ? [externalOptions, privateOptions] : [privateOptions, externalOptions]}
      </main>
    </PhoneShell>
  );
}

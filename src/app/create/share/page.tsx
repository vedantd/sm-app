"use client";
import { use, useState, useEffect } from "react";
import Link from "next/link";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Flow";
import { Rook } from "@/components/Rook";
import {
  CopyField,
  Status,
  useSocialAction,
} from "@/components/social/Controls";
import { SHARE_TARGET_KEY, useApp } from "@/lib/store";
import { unavailable } from "@/lib/challenges";
import { GameAnalysis } from "@/components/GameAnalysis";
import { PushPrompt } from "@/components/PushPrompt";
import { TAGLINE } from "@/lib/copy";

/** The last private destination, per user, offered as the default next time. */
const lastKey = (user: string) => "samemove-last-destination:" + user;

export default function SharePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { sent, user, players, friends, circles } = useApp(),
    { token } = use(searchParams),
    c = token ? sent.find((s) => s.token === token) : sent[0];
  const { run, busy, error, notice } = useSocialAction();
  const linkAction = useSocialAction();
  const [people, setPeople] = useState<string[]>([]),
    [groups, setGroups] = useState<string[]>([]),
    [query, setQuery] = useState(""),
    [done, setDone] = useState(false),
    [played, setPlayed] = useState<string[]>([]),
    [sentOnce, setSentOnce] = useState(false),
    [picking, setPicking] = useState(true),
    [from, setFrom] = useState<"back" | "last" | null>(null);
  const uid = user?.id;
  const friendIds = friends
    .filter((f) => f.status === "accepted")
    .map((f) => (f.from === user!.id ? f.to : f.from));
  const availableFriends = players.filter((p) => friendIds.includes(p.id));
  const availableCircles = circles.filter(
    (g) => g.myStatus === "active" && !g.archived,
  );
  useEffect(() => {
    const target = sessionStorage.getItem(SHARE_TARGET_KEY);
    if (target) {
      const [kind, id] = target.split(":");
      if (kind === "circle") setGroups([id]);
      else if (kind === "friend") setPeople([id]);
      sessionStorage.removeItem(SHARE_TARGET_KEY);
      setPicking(false);
      setFrom("back");
      return;
    }
    if (!uid) return;
    try {
      const last = JSON.parse(localStorage.getItem(lastKey(uid)) || "null");
      if (last && (last.people?.length || last.groups?.length)) {
        setPeople(last.people ?? []);
        setGroups(last.groups ?? []);
        setPicking(false);
        setFrom("last");
      }
    } catch {}
  }, [uid]);
  if (!c || unavailable(c))
    return (
      <Notice
        title="This position is closed"
        href="/responses"
        action="Go to Results"
      />
    );
  const link = c.linkId ? location.origin + "/c/" + c.linkId : "";
  const text = "What would you play? " + TAGLINE;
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
  return (
    <PhoneShell className="wide">
      <TopBar
        center={<Logo />}
        right={
          <IconButton label="Close" href="/responses">
            ✕
          </IconButton>
        }
      />
      <main className="flow dashboard social-dashboard">
        <div className="social-span">
          <p className="eyebrow">Position ready · Move {c.moveNumber}</p>
          <h1 className="title">
            Send your <em>position.</em>
          </h1>
        </div>
        <section className="space-y-4">
          <div className="card card-info space-y-3">
            <div className="flex items-center gap-3">
              <Rook size={54} />
              <div className="min-w-0">
                <p className="eyebrow">Your question</p>
                <strong className="text-xl">{c.question}</strong>
              </div>
            </div>
            <p className="sub">Everyone gets one move. Your move stays hidden until they play.</p>
            <GameAnalysis c={c} />
          </div>
          <div className="share-option">
            <div>
              <p className="share-option-kicker">🔒 Private</p>
              <h2 className="section-title">Friends and groups</h2>
              <p className="sub">Only they can play. It shows up in their chats, and you see who played.</p>
            </div>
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
          </div>
          {sentOnce && <PushPrompt context="sent" />}
        </section>
        <section className="space-y-4">
          <div className="share-option is-public">
            <div>
              <p className="share-option-kicker">🔗 Public link</p>
              <h2 className="section-title">Anyone with the link</h2>
              <p className="sub">
                Anyone with the link can sign in and play. Post it anywhere; you only see moves from people who sign in.
              </p>
            </div>
            {link ? (
              <>
                <CopyField label="Share link" value={link} />
                <Button
                  variant="secondary"
                  onClick={async () => {
                    if (navigator.share) {
                      try {
                        await navigator.share({ title: "SameMove", text, url: link });
                      } catch {
                        setDone(true);
                      }
                    } else setDone(true);
                  }}
                >
                  Share link
                </Button>
                <div className="flex flex-wrap gap-2">
                  {done && (
                    <a className="chip" href={"sms:?body=" + encodeURIComponent(text + " " + link)}>
                      Messages
                    </a>
                  )}
                  <a
                    className="chip"
                    rel="noreferrer"
                    target="_blank"
                    href={"https://wa.me/?text=" + encodeURIComponent(text + " " + link)}
                  >
                    WhatsApp <span aria-hidden>↗</span>
                  </a>
                </div>
              </>
            ) : (
              <>
                <Status error={linkAction.error} notice="" />
                <Button
                  variant="secondary"
                  disabled={linkAction.busy}
                  onClick={() => void linkAction.run("makeLink", { challenge: c.token })}
                >
                  {linkAction.busy ? "Creating link…" : linkAction.error ? "Try again" : "Create a public link"}
                </Button>
              </>
            )}
          </div>
          <Button variant="secondary" href={"/responses/" + c.token}>
            Track results
          </Button>
        </section>
      </main>
    </PhoneShell>
  );
}

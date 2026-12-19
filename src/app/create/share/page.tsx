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
import { useApp } from "@/lib/store";
import { unavailable } from "@/lib/challenges";
import { GameAnalysis } from "@/components/GameAnalysis";
import { PushPrompt } from "@/components/PushPrompt";
export default function SharePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { sent, user, players, friends, circles } = useApp(),
    { token } = use(searchParams),
    c = token ? sent.find((s) => s.token === token) : sent[0];
  const { run, busy, error, notice } = useSocialAction();
  const [people, setPeople] = useState<string[]>([]),
    [groups, setGroups] = useState<string[]>([]),
    [query, setQuery] = useState(""),
    [confirmation, setConfirmation] = useState(false),
    [done, setDone] = useState(false),
    [played, setPlayed] = useState<string[]>([]),
    [sentOnce, setSentOnce] = useState(false);
  const friendIds = friends
    .filter((f) => f.status === "accepted")
    .map((f) => (f.from === user!.id ? f.to : f.from));
  const availableFriends = players.filter((p) => friendIds.includes(p.id));
  const availableCircles = circles.filter(
    (g) => g.myStatus === "active" && !g.archived,
  );
  useEffect(() => {
    const target = sessionStorage.getItem("samemove-share-target");
    if (target) {
      const [kind, id] = target.split(":");
      if (kind === "circle") setGroups([id]);
      else if (kind === "friend") setPeople([id]);
      sessionStorage.removeItem("samemove-share-target");
    }
  }, []);
  if (!c || unavailable(c))
    return (
      <Notice
        title="Challenge unavailable"
        href="/responses"
        action="Responses"
      />
    );
  const link = c.linkId ? location.origin + "/c/" + c.linkId : "";
  const text = "What would you play? One move. No engine. No retries.";
  const chosen = [
    ...availableFriends
      .filter((p) => people.includes(p.id))
      .map((p) => "@" + p.handle),
    ...availableCircles.filter((g) => groups.includes(g.id)).map((g) => g.name),
  ];
  const filter = (s: string) => s.toLowerCase().includes(query.toLowerCase());
  async function send() {
    if (busy || !chosen.length) return;
    setPlayed([]);
    const r = await run<{ alreadyPlayed?: { handle: string }[] } | null>(
      "send",
      {
        challenge: c!.token,
        targets: people.filter((p) => friendIds.includes(p)),
        circles: groups.filter((id) =>
          availableCircles.some((g) => g.id === id),
        ),
      },
      "Sent. It’s waiting at the top of their inbox.",
    );
    if (r !== undefined) {
      setPlayed((r?.alreadyPlayed ?? []).map((p) => "@" + p.handle));
      setConfirmation(false);
      setPeople([]);
      setGroups([]);
      setSentOnce(true);
    }
  }
  return (
    <PhoneShell className="wide">
      <TopBar
        center={<Logo />}
        right={
          <IconButton label="Close" href="/games">
            ✕
          </IconButton>
        }
      />
      <main className="flow dashboard social-dashboard">
        <div className="social-span flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Position ready · Move {c.moveNumber}</p>
            <h1 className="title">
              Send a <em>challenge.</em>
            </h1>
          </div>
          <Link href={"/responses/" + c.token} className="chip">
            Track position ↗
          </Link>
        </div>
        <section className="space-y-4">
          <div className="panel !bg-violet-soft space-y-3">
            <div className="flex items-center gap-3">
              <Rook size={54} />
              <div>
                <p className="eyebrow">Your challenge</p>
                <strong className="text-xl">{c.question}</strong>
              </div>
            </div>
            <p className="sub">
              Each person gets one move. Your answer and notes stay hidden until
              they play.
            </p>
            <GameAnalysis c={c} />
          </div>
          <h2 className="text-xl font-bold">Send inside SameMove</h2>
          <input
            className="field"
            aria-label="Search recipients"
            placeholder="Search friends or groups"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="panel space-y-3">
            <h3 className="eyebrow">Friends</h3>
            {availableFriends
              .filter((p) => filter(p.handle))
              .map((p) => (
                <label
                  key={p.id}
                  className="flex items-center gap-3 border-b border-ink/15 pb-2"
                >
                  <input
                    type="checkbox"
                    className="size-5 accent-ink"
                    checked={people.includes(p.id)}
                    onChange={(e) => {
                      setConfirmation(false);
                      setPeople((v) =>
                        e.target.checked
                          ? [...v, p.id]
                          : v.filter((x) => x !== p.id),
                      );
                    }}
                  />
                  <Rook size={34} color="violet" />
                  <strong>@{p.handle}</strong>
                </label>
              ))}
            {!availableFriends.length && (
              <p className="sub">
                Add a friend and they can receive challenges here.
              </p>
            )}
            <h3 className="eyebrow pt-2">Groups</h3>
            {availableCircles
              .filter((g) => filter(g.name))
              .map((g) => (
                <label
                  key={g.id}
                  className="flex items-center gap-3 border-b border-ink/15 pb-2"
                >
                  <input
                    type="checkbox"
                    className="size-5 accent-ink"
                    checked={groups.includes(g.id)}
                    onChange={(e) => {
                      setConfirmation(false);
                      setGroups((v) =>
                        e.target.checked
                          ? [...v, g.id]
                          : v.filter((x) => x !== g.id),
                      );
                    }}
                  />
                  <Rook size={34} />
                  <strong>{g.name}</strong>
                </label>
              ))}
            {!availableCircles.length && (
              <p className="sub">
                Create a private group to send to everyone at once.
              </p>
            )}
            <Link className="text-sm font-bold underline" href="/people">
              Find friends →
            </Link>
            <Link className="text-sm font-bold underline" href="/circles">
              Create group →
            </Link>
          </div>
          {confirmation ? (
            <div className="panel space-y-3 !bg-lime">
              <h2 className="font-extrabold">Send to {chosen.join(", ")}?</h2>
              <p className="sub">
                Friends receive separate private challenges. Group members can
                compare moves together after playing.
              </p>
              <Button disabled={busy} onClick={send}>
                Confirm send
              </Button>
              <button className="chip" onClick={() => setConfirmation(false)}>
                Back
              </button>
            </div>
          ) : (
            <Button
              disabled={busy || !chosen.length}
              onClick={() => setConfirmation(true)}
            >
              Review send{chosen.length ? " · " + chosen.length : ""} ↗
            </Button>
          )}
          <Status error={error} notice={notice} />
          {played.length > 0 && (
            <p className="sub" role="status">
              {played.join(", ")} already played this one —{" "}
              <Link className="font-bold underline" href={"/responses/" + c.token}>
                see their move
              </Link>
              .
            </p>
          )}
          {sentOnce && <PushPrompt context="sent" />}
        </section>
        <section className="space-y-4">
          <div className="panel space-y-4 !bg-lime">
            <h2 className="text-xl font-extrabold">Share anywhere</h2>
            <p className="sub">
              Anyone with the link can sign in and play. Their reply is private
              between you and them.
            </p>
            {link ? (
              <>
                <CopyField label="Challenge link" value={link} />
                <Button
                  onClick={async () => {
                    if (navigator.share) {
                      try {
                        await navigator.share({
                          title: "SameMove",
                          text,
                          url: link,
                        });
                      } catch {
                        setDone(true);
                      }
                    } else setDone(true);
                  }}
                >
                  Share link ↗
                </Button>
                <div className="flex flex-wrap gap-2">
                    {done && <a
                      className="chip"
                      href={
                        "sms:?body=" + encodeURIComponent(text + " " + link)
                      }
                    >
                      Messages
                    </a>}
                    <a
                      className="chip"
                      rel="noreferrer"
                      target="_blank"
                      href={
                        "https://wa.me/?text=" +
                        encodeURIComponent(text + " " + link)
                      }
                    >
                      Send on WhatsApp
                    </a>
                  </div>
              </>
            ) : (
              <Button
                disabled={busy}
                onClick={() =>
                  void run(
                    "makeLink",
                    { challenge: c.token },
                    "Share link ready.",
                  )
                }
              >
                Create share link
              </Button>
            )}
          </div>
          <Button variant="secondary" href={"/responses/" + c.token}>
            Track position
          </Button>
        </section>
      </main>
    </PhoneShell>
  );
}

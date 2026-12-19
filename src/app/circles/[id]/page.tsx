"use client";
import { use, useState } from "react";
import Link from "next/link";
import { useApp } from "@/lib/store";
import { Button } from "@/components/Button";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Flow, Notice } from "@/components/Flow";
import {
  CopyField,
  DeliveryCard,
  PersonRow,
  Status,
  useSocialAction,
} from "@/components/social/Controls";
import { Rook } from "@/components/Rook";
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params),
    { user, circles, players, deliveries, friends } = useApp();
  const { run, busy, error, notice } = useSocialAction();
  const [pick, setPick] = useState<string[]>([]),
    [archive, setArchive] = useState(false),
    [transfer, setTransfer] = useState("");
  const c = circles.find((c) => c.id === id);
  if (!c)
    return (
      <Notice title="Circle unavailable" href="/people" action="Your people" />
    );
  const owner = c.owner === user!.id,
    active = c.myStatus === "active",
    posts = deliveries
      .filter((d) => d.circleId === c.id)
      .sort((a, b) => b.at - a.at);
  const get = (p: string) =>
    players.find((x) => x.id === p) || { id: p, handle: "Former player" };
  const potential = players.filter(
    (p) =>
      friends.some(
        (f) => f.status === "accepted" && (f.from === p.id || f.to === p.id),
      ) &&
      !c.members.some((m) => m.player === p.id) &&
      p.id !== user!.id,
  );
  if (!active)
    return (
      <Flow back="/people">
        <Rook size={90} />
        <h1 className="title">{c.name}</h1>
        <p className="sub">
          {c.myStatus === "invited"
            ? "@" +
              get(c.owner).handle +
              " invited you. Join to receive future positions."
            : "Your join request is pending."}
        </p>
        <Status error={error} notice={notice} />
        {c.myStatus === "invited" ? (
          <>
            <Button
              disabled={busy}
              onClick={() =>
                void run("circleAnswer", { circle: id, accept: true })
              }
            >
              Join circle
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run("circleAnswer", { circle: id, accept: false })
              }
            >
              Decline
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void run("circleLeave", { circle: id })}
          >
            Cancel request
          </Button>
        )}
      </Flow>
    );
  return (
    <PhoneShell className="wide">
      <TopBar center={<Logo />} />
      <main className="flow dashboard social-dashboard">
        <div className="social-span flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link className="eyebrow underline" href="/people">
              ← Your people
            </Link>
            <h1 className="title">{c.name}</h1>
            <p className="sub">
              {c.members.filter((m) => m.status === "active").length} members ·{" "}
              {c.archived ? "Archived" : "Private circle"}
            </p>
          </div>
          {!c.archived && (
            <Button className="!w-auto" href={"/games?circle=" + id}>
              Send a position ↗
            </Button>
          )}
        </div>
        <section className="space-y-4">
          <h2 className="eyebrow">Circle positions</h2>
          {posts.length ? (
            posts.map((d) => <DeliveryCard key={d.id} d={d} compact />)
          ) : (
            <div className="panel space-y-3 !bg-violet-soft">
              <Rook size={60} />
              <strong>The next move is yours.</strong>
              <p className="sub">
                Share a game with this circle. Members can talk after they’ve
                played.
              </p>
              {!c.archived && (
                <Button href={"/games?circle=" + id}>Pick a game</Button>
              )}
            </div>
          )}
        </section>
        <section className="space-y-4">
          <div className="panel divide-y divide-ink/15">
            <h2 className="eyebrow pb-2">Members</h2>
            {c.members.map((m) => (
              <PersonRow key={m.id} person={get(m.player)}>
                {m.status === "requested" && owner ? (
                  <div className="flex flex-wrap gap-1">
                    <button
                      className="chip !bg-lime"
                      disabled={busy}
                      onClick={() =>
                        void run("circleApprove", {
                          circle: id,
                          target: m.player,
                          accept: true,
                        })
                      }
                    >
                      Approve
                    </button>
                    <button
                      className="chip"
                      disabled={busy}
                      onClick={() =>
                        void run("circleApprove", {
                          circle: id,
                          target: m.player,
                          accept: false,
                        })
                      }
                    >
                      Decline
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="eyebrow">
                      {m.player === c.owner
                        ? "Owner"
                        : m.status === "active"
                          ? "Member"
                          : m.status}
                    </span>
                    {owner && m.player !== user!.id && !c.archived && (
                      <button
                        className="text-xs font-bold underline"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            "circleRemove",
                            { circle: id, target: m.player },
                            "Member removed.",
                          )
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </PersonRow>
            ))}
          </div>
          {owner && !c.archived && (
            <>
              <div className="panel space-y-3">
                <h2 className="text-lg font-bold">Invite friends</h2>
                {potential.map((p) => (
                  <label className="flex items-center gap-2" key={p.id}>
                    <input
                      type="checkbox"
                      checked={pick.includes(p.id)}
                      onChange={(e) =>
                        setPick((v) =>
                          e.target.checked
                            ? [...v, p.id]
                            : v.filter((x) => x !== p.id),
                        )
                      }
                    />{" "}
                    @{p.handle}
                  </label>
                ))}
                {potential.length > 0 && (
                  <Button
                    disabled={!pick.length || busy}
                    onClick={async () => {
                      await run(
                        "circleInvite",
                        { circle: id, targets: pick },
                        "Invitations sent.",
                      );
                      setPick([]);
                    }}
                  >
                    Invite selected
                  </Button>
                )}
                <p className="sub">
                  People with this link can request to join. You approve each
                  request.
                </p>
                {c.invite && (
                  <CopyField value={location.origin + "/join/" + c.invite} />
                )}
                <button
                  className="chip"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      "circleRotate",
                      { circle: id },
                      "Invitation link replaced.",
                    )
                  }
                >
                  Reset invite link
                </button>
              </div>
              <div className="panel space-y-3">
                <h2 className="eyebrow">Manage circle</h2>
                <label className="text-sm font-bold">
                  Transfer ownership
                  <select
                    className="field"
                    value={transfer}
                    onChange={(e) => setTransfer(e.target.value)}
                  >
                    <option value="">Select member</option>
                    {c.members
                      .filter(
                        (m) => m.status === "active" && m.player !== user!.id,
                      )
                      .map((m) => (
                        <option key={m.id} value={m.player}>
                          @{get(m.player).handle}
                        </option>
                      ))}
                  </select>
                </label>
                <Button
                  variant="secondary"
                  disabled={!transfer || busy}
                  onClick={() =>
                    void run(
                      "circleTransfer",
                      { circle: id, target: transfer },
                      "Ownership transferred.",
                    )
                  }
                >
                  Transfer ownership
                </Button>
                {archive ? (
                  <>
                    <p className="sub">
                      Archive this circle? Members can review history, but new
                      posts and replies are disabled.
                    </p>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(
                          "circleArchive",
                          { circle: id },
                          "Circle archived.",
                        )
                      }
                    >
                      Confirm archive
                    </Button>
                    <button className="chip" onClick={() => setArchive(false)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button className="chip" onClick={() => setArchive(true)}>
                    Archive circle
                  </button>
                )}
              </div>
            </>
          )}
          <Status error={error} notice={notice} />
          <button
            className="chip"
            disabled={busy}
            onClick={() =>
              void run("circleMute", { circle: id, mute: !c.muted })
            }
          >
            {c.muted ? "Unmute circle" : "Mute circle"}
          </button>
          {(!owner || c.archived) && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void run("circleLeave", { circle: id })}
            >
              Leave circle
            </Button>
          )}
        </section>
      </main>
    </PhoneShell>
  );
}

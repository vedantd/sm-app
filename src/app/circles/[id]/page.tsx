"use client";
import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { chatUrl, groupChat } from "@/lib/conversations";
import { Button } from "@/components/Button";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Flow, Notice } from "@/components/Flow";
import {
  CopyField,
  PersonRow,
  Status,
  useSocialAction,
} from "@/components/social/Controls";
import { Rook } from "@/components/Rook";
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params),
    { user, circles, players, friends, requests } = useApp();
  const { run, busy, error, notice } = useSocialAction();
  const router = useRouter();
  const [pick, setPick] = useState<string[]>([]),
    [archive, setArchive] = useState(false),
    [transfer, setTransfer] = useState("");
  const c = circles.find((c) => c.id === id);
  if (!c)
    return <Notice title="Group unavailable" href="/inbox" action="Inbox" />;
  const myRequest = requests.find(
    (r) =>
      r.group?.id === id &&
      r.status === "pending" &&
      ((r.kind === "groupInvite" && r.direction === "incoming") ||
        (r.kind === "groupJoin" && r.direction === "outgoing")),
  );
  const owner = c.owner === user!.id,
    active = c.myStatus === "active";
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
      <Flow back="/inbox">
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
                void run("circleAnswer", {
                  circle: id,
                  accept: true,
                  requestId: myRequest?.id,
                })
              }
            >
              Join group
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                if (
                  await run<boolean>("circleAnswer", {
                    circle: id,
                    accept: false,
                    requestId: myRequest?.id,
                  })
                )
                  router.replace("/requests");
              }}
            >
              Decline
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              if (
                await run<boolean>("circleLeave", {
                  circle: id,
                  requestId: myRequest?.id,
                  requestOnly: true,
                })
              )
                router.replace("/requests/sent");
            }}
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
            <Link className="eyebrow underline" href={chatUrl(groupChat(id))}>
              ← Back to chat
            </Link>
            <h1 className="title">{c.name}</h1>
            <p className="sub">
              {c.members.filter((m) => m.status === "active").length} members ·{" "}
              {c.archived ? "Archived" : "Private group"}
            </p>
          </div>
          <Button className="!w-auto" href={chatUrl(groupChat(id))}>
            Open chat ↗
          </Button>
        </div>
        <section className="space-y-4">
          <div className="panel !bg-violet-soft space-y-3">
            <Rook size={65} color="lime" />
            <h2 className="text-xl font-extrabold">Group info</h2>
            <p className="sub">
              Only members can see the group’s positions. New members receive
              future posts.
            </p>
          </div>
        </section>
        <section className="space-y-4">
          <div className="panel divide-y divide-ink/15">
            <h2 className="eyebrow pb-2">Members & invitations</h2>
            {owner && !c.archived && (
              <Link href="/requests" className="text-sm font-bold block py-3">
                Manage incoming requests ↗
              </Link>
            )}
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
                          requestId: m.id,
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
                          requestId: m.id,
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
                          : m.status === "invited"
                            ? "Invite pending"
                            : m.status}
                    </span>
                    {owner && m.player !== user!.id && !c.archived && (
                      <button
                        className="text-xs font-bold underline"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            "circleRemove",
                            {
                              circle: id,
                              target: m.player,
                              ...(m.status === "invited"
                                ? { requestId: m.id }
                                : {}),
                            },
                            m.status === "invited"
                              ? "Invitation canceled."
                              : "Member removed.",
                          )
                        }
                      >
                        {m.status === "invited" ? "Cancel invite" : "Remove"}
                      </button>
                    )}
                  </div>
                )}
              </PersonRow>
            ))}
          </div>
          {(owner || v1Mode) && !c.archived && (
            <>
              <div className="panel space-y-3">
                <h2 className="text-lg font-bold">Invite friends</h2>
                {!potential.length && (
                  <p className="sub">All your friends are already in this group.</p>
                )}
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
                  People with this link can request to join. The group owner approves membership.
                </p>
                {c.invite && (
                  <CopyField value={location.origin + "/join/" + c.invite} />
                )}
                {owner && <button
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
                </button>}
              </div>
              {owner && <div className="panel space-y-3">
                <h2 className="eyebrow">Manage group</h2>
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
                    Archive group
                  </button>
                )}
              </div>}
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
            {c.muted ? "Unmute group" : "Mute group"}
          </button>
          {(!owner || c.archived) && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void run("circleLeave", { circle: id })}
            >
              Leave group
            </Button>
          )}
        </section>
      </main>
    </PhoneShell>
  );
}

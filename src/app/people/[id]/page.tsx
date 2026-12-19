"use client";
import { use, useState } from "react";
import { useApp } from "@/lib/store";
import { Button } from "@/components/Button";
import { Flow } from "@/components/Flow";
import { Rook } from "@/components/Rook";
import {
  CopyField,
  FriendButton,
  ReportButton,
  Status,
  useSocialAction,
} from "@/components/social/Controls";
import { relationship } from "@/lib/social-types";
export default function Profile({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params),
    { profile, user, friends, blocks, threads } = useApp();
  const { run, busy, error, notice } = useSocialAction();
  const [confirm, setConfirm] = useState(false);
  const person =
    profile &&
    (profile.id === id || profile.handle.toLowerCase() === id.toLowerCase())
      ? profile
      : undefined;
  if (!person)
    return (
      <Flow back="/people">
        <h1 className="title">
          Player <em>search.</em>
        </h1>
        <p className="sub">
          Looking for @{id}… If this player does not appear, check their name or
          ask for their profile link.
        </p>
        <Button href="/people">Find another player</Button>
      </Flow>
    );
  const f = relationship(friends, user!.id, person.id),
    own = person.id === user!.id,
    block = blocks.some((b) => b.to === person.id);
  const shared = threads.filter(
    (t) =>
      t.members.some((m) => m.id === person.id) &&
      t.members.some((m) => m.id === user!.id),
  );
  return (
    <Flow back="/people">
      <Rook color="violet" size={110} className="mx-auto -rotate-6" />
      <h1 className="title text-center !text-3xl">@{person.handle}</h1>
      <CopyField
        label="Player profile link"
        value={location.origin + "/people/" + person.id}
      />
      {!own && (
        <>
          <div className="panel space-y-3">
            <FriendButton person={person} />
            {f?.status === "accepted" && !block && (
              <Button href={"/games?friend=" + person.id}>
                Pick a game to send ↗
              </Button>
            )}
          </div>
          {shared.length > 0 && (
            <div className="panel space-y-3">
              <h2 className="eyebrow">Shared positions</h2>
              {shared.map((t) => (
                <Button key={t.id} variant="secondary" href={"/talk/" + t.id}>
                  {t.title}
                </Button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            {f?.status === "accepted" && (
              <button
                className="chip"
                disabled={busy}
                onClick={() =>
                  void run(
                    "friendRemove",
                    { target: person.id },
                    "Friend removed.",
                  )
                }
              >
                Remove friend
              </button>
            )}
            {!block &&
              !person.id.startsWith("sample-") &&
              (confirm ? (
                <div className="panel !bg-coral-soft space-y-2">
                  <p className="sub">
                    Blocking prevents direct challenges and hides this person’s
                    content in shared circles.
                  </p>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(
                        "block",
                        { target: person.id },
                        "Player blocked.",
                      )
                    }
                  >
                    Confirm block
                  </Button>
                  <button className="chip" onClick={() => setConfirm(false)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button className="chip" onClick={() => setConfirm(true)}>
                  Block player
                </button>
              ))}
          </div>
          <ReportButton subject={"player:" + person.id} />
        </>
      )}
      <Status error={error} notice={notice} />
    </Flow>
  );
}

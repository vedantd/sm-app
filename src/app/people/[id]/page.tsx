"use client";
import { use, useMemo, useState } from "react";
import { useApp } from "@/lib/store";
import {
  buildConversations,
  chatUrl,
  personChat,
  threadChatHref,
} from "@/lib/conversations";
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
import { PublicProfile } from "@/components/public-social/PublicProfile";
import { v1Mode } from "@/lib/api/compat";
import { relationship } from "@/lib/social-types";
export default function Profile({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params),
    app = useApp(),
    { profile, user, friends, blocks, threads } = app;
  const chats = useMemo(() => buildConversations(app), [app]);
  const { run, busy, error, notice } = useSocialAction();
  const [confirm, setConfirm] = useState<"block" | "remove" | null>(null);
  const person =
    profile &&
    (profile.id === id || profile.handle.toLowerCase() === id.toLowerCase())
      ? profile
      : undefined;
  if (!person)
    return (
      <Flow back="/people">
        <h1 className="title">
          Player not <em>found.</em>
        </h1>
        <p className="sub">Check their username or ask for their profile link.</p>
        <Button href="/people">Back to Friends</Button>
      </Flow>
    );
  if (v1Mode && !person.id.startsWith("sample-"))
    return <PublicProfile handle={person.handle} backHref="/people" />;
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
      <h1 className="title ui-identity text-center !text-3xl">@{person.handle}</h1>
      <CopyField
        label="Profile link"
        value={location.origin + "/people/" + person.id}
      />
      {own && (
        <Button href="/profile/edit" variant="secondary">
          Edit profile
        </Button>
      )}
      {!own && (
        <>
          <div className="panel space-y-3">
            <FriendButton person={person} />
            {f?.status === "accepted" && !block && (
              <>
                <Button href={"/games?friend=" + person.id}>Send a position</Button>
                <Button variant="secondary" href={chatUrl(personChat(person.id))}>Open chat</Button>
              </>
            )}
          </div>
          {shared.length > 0 && (
            <div className="panel space-y-3">
              <h2 className="eyebrow">Shared positions</h2>
              {shared.map((t) => (
                <Button
                  key={t.id}
                  variant="secondary"
                  href={threadChatHref(chats, t.id) ?? "/inbox"}
                >
                  {t.title}
                </Button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            {f?.status === "accepted" &&
              (confirm === "remove" ? (
                <div className="panel space-y-2">
                  <p className="sub">
                    Remove @{person.handle} from your friends? Positions you already shared stay available.
                  </p>
                  <Button
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await run(
                          "friendRemove",
                          { target: person.id },
                          "Friend removed.",
                        )
                      )
                        setConfirm(null);
                    }}
                  >
                    Remove friend
                  </Button>
                  <button
                    className="chip"
                    disabled={busy}
                    onClick={() => setConfirm(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  className="chip"
                  disabled={busy}
                  onClick={() => setConfirm("remove")}
                >
                  Remove friend
                </button>
              ))}
            {!block &&
              !person.id.startsWith("sample-") &&
              (confirm === "block" ? (
                <div className="card card-error space-y-2">
                  <p className="sub">
                    @{person.handle} won’t be able to send you positions, and you won’t see their moves in groups.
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
                  <button className="chip" onClick={() => setConfirm(null)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button className="chip" onClick={() => setConfirm("block")}>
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

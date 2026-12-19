"use client";
import { use } from "react";
import { useApp } from "@/lib/store";
import { chatUrl, groupChat } from "@/lib/conversations";
import { Flow } from "@/components/Flow";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { Status, useSocialAction } from "@/components/social/Controls";
import { useRouter } from "next/navigation";
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params),
    { circleInvite: c, user } = useApp(),
    router = useRouter();
  const { run, busy, error, notice } = useSocialAction();
  return (
    <Flow>
      <Rook color="lime" size={100} className="mx-auto" />
      <h1 className="title">{c?.name || "Group invitation"}</h1>
      {c ? (
        <>
          <p className="sub">
            @{c.owner.handle} invited you to a private chess group. Request to
            join and wait for the owner’s approval.
          </p>
          <Status error={error} notice={notice} />
          {!user ? (
            <Button href={"/sign-in?next=" + encodeURIComponent("/join/" + id)}>
              Sign in to join
            </Button>
          ) : c.status ? (
            <Button href={chatUrl(groupChat(c.id))}>Open group</Button>
          ) : (
            <Button
              disabled={busy}
              onClick={async () => {
                const result = await run<string>("circleRequest", {
                  invite: id,
                });
                if (result) router.push(chatUrl(groupChat(result)));
              }}
            >
              Request to join
            </Button>
          )}
        </>
      ) : (
        <p className="sub">
          Invite unavailable or expired. Ask for a new link.
        </p>
      )}
    </Flow>
  );
}

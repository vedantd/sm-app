"use client";
import { use, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Feedback, message, Notice } from "@/components/Flow";
import { Replay } from "@/components/Replay";
import { sampleReplies } from "@/lib/sample-replies";
import { useApp } from "@/lib/store";
import { unavailable } from "@/lib/challenges";

export default function RepliesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { sent, manage } = useApp();
  const sample = id === "inbox-risk";
  const c = sample
    ? sampleReplies
    : sent.find((challenge) => challenge.token === id);
  const [confirm, setConfirm] = useState(false),
    [error, setError] = useState("");
  const unread = c?.replies.some((r) => !r.read);
  useEffect(() => {
    if (unread) manage(id, "read").catch((e) => setError(message(e)));
  }, [id, manage, unread]);
  if (!c)
    return (
      <Notice title="Challenge unavailable" href="/inbox" action="Go to inbox">
        Open a challenge from your own inbox to manage its link.
      </Notice>
    );
  const matched = c.replies.filter((r) => r.uci === c.answerUci);
  const closed = unavailable(c);
  return (
    <Replay
      challenge={c}
      viewer={c.owner}
      back="/inbox"
      heading={
        <>
          <p className="eyebrow">
            {sample ? "Sample replies" : "Your challenge"} · Move {c.moveNumber}
          </p>
          <h1 className="title !text-3xl">{c.question}</h1>
          <div className="panel !bg-violet-soft">
            <p className="text-lg font-extrabold">
              {c.replies.length
                ? c.replies.length +
                  (c.replies.length === 1 ? " reply" : " replies")
                : closed
                  ? "No replies"
                  : "Waiting for replies"}
            </p>
            <p className="sub">
              You played {c.answerSan}.{" "}
              {matched.length
                ? "Same move as " +
                  matched.map((r) => r.handle).join(", ") +
                  "."
                : c.replies.length
                  ? "Everyone else chose another move."
                  : closed
                    ? "This challenge is closed."
                    : "Share the link to invite a friend."}
            </p>
          </div>
        </>
      }
    >
      <Feedback error={error} />
      {sample ? (
        <Button href="/games">Pick your own game</Button>
      ) : closed ? (
        <p className="feedback">
          {closed}. Friends can no longer open this challenge.
        </p>
      ) : confirm ? (
        <div className="panel space-y-3 !bg-coral-soft">
          <h2 className="text-xl font-bold">Disable this link?</h2>
          <p className="sub">
            Friends will lose access. Your replies stay here. This can’t be
            undone.
          </p>
          <Button
            onClick={async () => {
              try {
                await manage(id, "revoke");
              } catch (e) {
                setError(message(e));
              }
            }}
          >
            Yes, disable link
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Keep active
          </Button>
        </div>
      ) : (
        <div className="foot">
          <Button href={"/create/share?token=" + c.token}>
            Share with more friends
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(true)}>
            Disable link
          </Button>
        </div>
      )}
    </Replay>
  );
}

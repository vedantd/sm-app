"use client";
import { use, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Feedback, message, Notice } from "@/components/Flow";
import { Replay } from "@/components/Replay";
import { sampleReplies } from "@/lib/sample-replies";
import { useApp } from "@/lib/store";
import { unavailable } from "@/lib/challenges";
import { FriendButton, PersonRow } from "@/components/social/Controls";

export default function RepliesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { sent, manage, threads, act } = useApp();
  const sample = id === "inbox-risk";
  const c = sample
    ? sampleReplies
    : sent.find((challenge) => challenge.token === id);
  const [confirm, setConfirm] = useState(false),
    [close, setClose] = useState(false),
    [error, setError] = useState("");
  const unread = c?.replies.some((r) => !r.read);
  useEffect(() => {
    if (unread && !sample)
      manage(id, "read").catch((e) => setError(message(e)));
  }, [id, manage, unread, sample]);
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
      {!sample && (
        <div className="space-y-2">
          <p className="eyebrow">Conversations</p>
          {threads
            .filter((t) => t.challenge === id)
            .map((t) => (
              <Button key={t.id} variant="secondary" href={"/talk/" + t.id}>
                {t.audience === "Private link" ||
                t.audience === "Private challenge"
                  ? t.members
                      .filter((m) => m.id !== c.owner)
                      .map((m) => "@" + m.handle)
                      .join(", ") || "Awaiting reply"
                  : t.audience}{" "}
                · {t.messages.length} replies
              </Button>
            ))}
          {!!c.replies.length && (
            <>
              <div className="panel divide-y divide-ink/15">
                {c.replies.map((r) => (
                  <PersonRow
                    key={r.playerId}
                    person={{ id: r.playerId, handle: r.handle }}
                  >
                    <FriendButton
                      person={{ id: r.playerId, handle: r.handle }}
                    />
                  </PersonRow>
                ))}
              </div>
              <Button variant="secondary" href={"/circles?from=" + id}>
                Start a circle with these players
              </Button>
            </>
          )}
        </div>
      )}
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
            This disables the public invitation link. Direct and circle posts
            stay active. Completed replies remain visible.
          </p>
          <Button
            onClick={async () => {
              try {
                await manage(id, "revoke");
                setConfirm(false);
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
          {"linkId" in c && !!c.linkId && (
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              Disable public link
            </Button>
          )}
          {close ? (
            <div className="panel space-y-2 !bg-coral-soft">
              <p>
                Close this position to all new attempts? Existing moves remain
                available.
              </p>
              <Button
                onClick={async () => {
                  try {
                    await act("close", { challenge: id });
                    setClose(false);
                  } catch (e) {
                    setError(message(e));
                  }
                }}
              >
                Confirm close
              </Button>
              <button className="chip" onClick={() => setClose(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button className="chip" onClick={() => setClose(true)}>
              Close challenge
            </button>
          )}
        </div>
      )}
    </Replay>
  );
}

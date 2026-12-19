"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useChallenge } from "@/lib/use-challenge";
import { useApp } from "@/lib/store";
import { Button } from "./Button";
import { PhoneShell } from "./PhoneShell";
import { Notice, Flow, Feedback, message } from "./Flow";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";

export function Unavailable({ problem }: { problem: string }) {
  return (
    <Notice title={problem} action="Back to SameMove">
      {problem === "Challenge not found"
        ? "Check the link or ask the sender to share it again."
        : "Ask the sender for a new challenge."}
    </Notice>
  );
}

export function ChallengeAccess({
  id,
  play = false,
  children,
}: {
  id: string;
  play?: boolean;
  children: (c: ChallengeView, attempt?: Reply) => ReactNode;
}) {
  const { challenge, attempt, owner, problem, user } = useChallenge(id);
  const router = useRouter();
  const { act, deliveries, needsName } = useApp();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = !!challenge && !owner && !!user && !challenge.accepted;
  const shareExisting =
    !!challenge &&
    !owner &&
    !!user &&
    challenge.accepted &&
    challenge.alreadyPlayed &&
    !attempt;
  async function apply(action: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await act(action, { share: id });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const redirect = !challenge
    ? null
    : owner
      ? "/responses/" + (challenge.canonicalId || id)
      : problem
        ? null
        : !user
          ? (needsName ? "/username?next=" : "/sign-in?next=") + encodeURIComponent("/play/" + challenge.token)
          : pending || shareExisting
            ? null
            : play && attempt
              ? "/reveal/" + challenge.token
              : !play && !attempt
                ? "/play/" + challenge.token
                : null;
  const delivery = deliveries.find(
    (d) => d.share === id && !d.read && !d.owner,
  )?.id;
  useEffect(() => {
    if (delivery) void act("readDelivery", { delivery }).catch(() => {});
  }, [delivery, act]);
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);
  if (redirect)
    return (
      <PhoneShell>
        <p className="m-auto p-8 text-center font-semibold text-ink/70" role="status">
          Opening challenge…
        </p>
      </PhoneShell>
    );
  if (!challenge || problem) return <Unavailable problem={problem} />;
  if (pending || shareExisting)
    return (
      <Flow back={"/c/" + id}>
        <p className="eyebrow">
          {challenge.creator} · {challenge.audience}
        </p>
        <h1 className="title">{challenge.question}</h1>
        <p className="sub">
          {shareExisting
            ? "You already locked in a move for this position. You can share it here without taking another turn."
            : "Accept to save this position in Your turn. Your move stays hidden until you lock it in."}
        </p>
        <Feedback error={error} />
        <Button
          disabled={busy}
          onClick={() => void apply(shareExisting ? "attach" : "accept")}
        >
          {shareExisting ? "Share my existing move here" : "Accept and play"}
        </Button>
      </Flow>
    );
  return children(challenge, attempt);
}

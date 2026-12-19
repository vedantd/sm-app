"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useChallenge } from "@/lib/use-challenge";
import { useApp } from "@/lib/store";
import { Button } from "./Button";
import { PhoneShell } from "./PhoneShell";
import { Notice, Flow, Feedback } from "./Flow";
import { errorMessage } from "@/lib/errors";
import type { Reply } from "@/lib/mock-data";
import type { ChallengeView } from "@/lib/social-types";

export function Unavailable({ problem }: { problem: string }) {
  const missing = !problem || problem === "Challenge not found";
  return (
    <Notice title={missing ? "Position not found" : "This position is closed"} action="Back to SameMove">
      {missing
        ? "Check the link or ask your friend to send it again."
        : "Ask your friend to send you a new one."}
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
  const autoAccepted = useRef(false);
  useEffect(() => {
    if (!pending || autoAccepted.current) return;
    autoAccepted.current = true;
    void apply("accept");
  });
  async function apply(action: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await act(action, { share: id });
    } catch (e) {
      setError(errorMessage(e));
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
          Opening position…
        </p>
      </PhoneShell>
    );
  if (!challenge || problem) return <Unavailable problem={problem} />;
  if (pending && !error)
    return (
      <PhoneShell>
        <p className="m-auto p-8 text-center font-semibold text-ink/70" role="status">
          Opening position…
        </p>
      </PhoneShell>
    );
  if (pending || shareExisting)
    return (
      <Flow back={"/c/" + id}>
        <p className="eyebrow">
          @{challenge.creator} · {challenge.audience}
        </p>
        <h1 className="title">{challenge.question}</h1>
        <p className="sub">
          {shareExisting
            ? "You already played this position. Share that move here instead of playing again."
            : "We couldn’t open this position."}
        </p>
        <Feedback error={error} />
        <Button
          disabled={busy}
          onClick={() => void apply(shareExisting ? "attach" : "accept")}
        >
          {shareExisting ? "Share my move" : "Try again"}
        </Button>
      </Flow>
    );
  return children(challenge, attempt);
}

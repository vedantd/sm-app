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

export function Unavailable({
  problem,
  sender,
  id,
}: {
  problem: string;
  sender?: string;
  id?: string;
}) {
  const { user } = useApp();
  const missing = !problem || problem === "Challenge not found";
  // Friend and group sends are private: signed out, they look missing until the recipient signs in.
  if (missing && !user && id)
    return (
      <Notice
        title="Sign in to open this position"
        href={"/sign-in?next=" + encodeURIComponent("/c/" + id)}
        action="Sign in"
      >
        If it was sent to you, it opens right after you sign in.
      </Notice>
    );
  if (missing)
    return (
      <Notice title="Position not found" action="Back to SameMove">
        Check the link or ask your friend to send it again.
      </Notice>
    );
  return (
    <Notice title="This position is closed" href={user ? "/games" : "/"} action="Make your own">
      {sender ? `Ask @${sender} for a new one, or ` : "Ask your friend for a new one, or "}
      send your friends a position from one of your own games.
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
  const { challenge, attempt, owner, problem, user, sender } = useChallenge(id);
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
          ? play
            ? null
            : (needsName ? "/username?next=" : "/sign-in?next=") + encodeURIComponent("/play/" + challenge.token)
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
  if (!challenge || problem) return <Unavailable problem={problem} sender={sender} id={id} />;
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
      <Flow back={(challenge.audience === "Public link" ? "/c/" : "/inbox/position/") + id}>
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

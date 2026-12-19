"use client";
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useChallenge } from "@/lib/use-challenge";
import { Notice } from "./Flow";
import type { Challenge, Reply } from "@/lib/mock-data";

export function Unavailable({ problem }: { problem: string }) {
  return (
    <Notice title={problem} action="Back to SameMove">
      {problem === "Challenge not found"
        ? "Check the link. Local challenges only open in the same browser profile that created them."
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
  children: (c: Challenge, attempt?: Reply) => ReactNode;
}) {
  const { challenge, attempt, owner, problem, user } = useChallenge(id);
  const router = useRouter();
  const redirect = !challenge
    ? null
    : owner
      ? "/inbox/" + challenge.token
      : problem
        ? null
        : !user
          ? "/sign-in?next=" + encodeURIComponent("/play/" + challenge.token)
          : play && attempt
            ? "/reveal/" + challenge.token
            : !play && !attempt
              ? "/play/" + challenge.token
              : null;
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);
  if (redirect)
    return (
      <p className="m-auto p-8 text-center text-white" role="status">
        Opening challenge…
      </p>
    );
  if (!challenge || problem) return <Unavailable problem={problem} />;
  return children(challenge, attempt);
}

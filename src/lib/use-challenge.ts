"use client";
import { useApp } from "./store";
import { unavailable } from "./challenges";

export function useChallenge(token: string) {
  const { user, challenges } = useApp();
  const challenge = challenges.find((c) => c.token === token);
  const owner = !!challenge && user?.id === challenge.owner;
  const attempt = challenge?.replies.find((r) => r.playerId === user?.id);
  const problem = challenge
    ? unavailable(challenge)
    : token === "expired"
      ? "Link expired"
      : "Challenge not found";
  return { challenge, owner, attempt, problem, user };
}

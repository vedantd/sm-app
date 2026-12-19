"use client";
import { useApp } from "./store";
export function useChallenge(token: string) {
  const { user, challenges, current } = useApp();
  const challenge =
    current?.token === token
      ? current
      : challenges.find((c) => c.token === token);
  const owner = !!challenge && user?.id === challenge.owner;
  const attempt = challenge?.replies.find((r) => r.playerId === user?.id);
  const problem =
    challenge?.unavailableReason || (!challenge ? "Challenge not found" : "");
  return { challenge, owner, attempt, problem, user };
}

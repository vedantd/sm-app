"use client";
import { useApp } from "./store";
export function useChallenge(token: string) {
  const { user, challenges, current, closedShare } = useApp();
  const challenge =
    current?.token === token
      ? current
      : challenges.find((c) => c.token === token);
  const owner = !!challenge && user?.id === challenge.owner;
  const attempt = challenge?.replies.find((r) => r.playerId === user?.id);
  const closed = !challenge && closedShare?.token === token ? closedShare : undefined;
  const problem =
    challenge?.unavailableReason ||
    (closed ? "This position is closed" : !challenge ? "Challenge not found" : "");
  return { challenge, owner, attempt, problem, user, sender: closed?.creator };
}

"use client";
import type { ChallengeView } from "./social-types";
import { relationship } from "./social-types";
import { useApp } from "./store";

/** "Send one back" target: pre-selects the group or friend the challenge came from. */
export function useSendBack(c: ChallengeView) {
  const { deliveries, friends, user } = useApp();
  const circle = deliveries.find((d) => d.share === c.token)?.circleId;
  if (circle) return "/games?circle=" + circle;
  const isFriend =
    !!user && relationship(friends, user.id, c.owner)?.status === "accepted";
  return isFriend ? "/games?friend=" + c.owner : "/games";
}

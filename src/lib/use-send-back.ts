"use client";
import type { ChallengeView } from "./social-types";
import { relationship } from "./social-types";
import { useApp } from "./store";

/** "Send one back" target: pre-selects the group or friend the challenge came from. */
export function useSendBack(c: ChallengeView) {
  const { deliveries, friends, circles, user } = useApp();
  const circle = deliveries.find((d) => d.share === c.token)?.circleId;
  if (circle && circles.some(g=>g.id===circle&&g.myStatus==="active"&&!g.archived)) return "/games?from=reply&circle=" + encodeURIComponent(circle);
  const isFriend =
    !!user && relationship(friends, user.id, c.owner)?.status === "accepted";
  return isFriend ? "/games?from=reply&friend=" + encodeURIComponent(c.owner) : "/games?from=reply";
}

import Link from "next/link";
import { PositionThumbnail } from "./social/PositionThumbnail";
import { ChatAvatar } from "./social/ChatAvatar";
import { UiIcon } from "./UiIcon";
import { resultDate } from "@/lib/when";
import type { ChallengeView, DeliveryView } from "@/lib/social-types";

export function IncomingPositionCard({delivery, challenge, showDate = false}: {delivery: DeliveryView; challenge?: ChallengeView; showDate?: boolean}) {
  const d = delivery;
  const href = d.played ? "/reveal/" + d.share : (d.audience === "Public link" ? "/c/" : "/inbox/position/") + d.share;
  return <Link className={"home-action-card incoming-position-card" + (!d.played ? " pending" : "")} href={href}>
    {challenge ? <PositionThumbnail fen={challenge.fen} orientation={challenge.sideToMove}/> : <ChatAvatar title={d.creator.handle}/>}
    <span className="home-action-text">
      <small className="incoming-card-sender">@{d.creator.handle}{d.circleId ? " · " + d.audience : ""}</small>
      <strong>{d.question || "What would you play?"}</strong>
      {(challenge || showDate) && <small>{challenge && <>{challenge.sideToMove === "w" ? "White" : "Black"} to move · {challenge.challengeMode === "engine" ? "Up to 3 moves" : "1 move"}{showDate ? " · " : ""}</>}{showDate && resultDate(d.at)}</small>}
    </span>
    <span className="home-action-cta incoming-action">{d.played ? "Review" : "Play"} <UiIcon name={d.played?"chevron":"play"}/></span>
  </Link>;
}

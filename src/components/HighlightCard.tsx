import Link from "next/link";
import Image from "next/image";
import { boardSvg } from "@/lib/board-svg";
import type { RecommendedMoment } from "@/lib/use-recommended-moments";
import { momentPresentation } from "@/lib/moment-presentation";
import { formatWhen } from "@/lib/when";
import { UiIcon } from "./UiIcon";

/** The same shareable position, orientation and destination on both surfaces. */
export function HighlightCard({moment: m, onDismiss, busy = false}: {
  moment: RecommendedMoment; onDismiss?: () => void; busy?: boolean;
}) {
  const presentation = momentPresentation(m);
  return <article className="highlight-card">
    <Link href={"/create/moment/" + m.gameId + "?ply=" + m.index}
      prefetch={false} className="highlight-card-link"
      aria-label={"Review and share: " + presentation.label + " vs " + m.opponent + ", move " + m.moveNumber}>
      <Image className="highlight-card-board" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(boardSvg(m.fen, m.side))}
        width={240} height={240} unoptimized alt="" />
      <span className="highlight-card-info">
        <strong>{presentation.label}</strong>
        <span className="highlight-card-opponent">vs {m.opponent}</span>
        <span className="highlight-card-meta">Move {m.moveNumber}{m.outcome && " · " + (m.outcome === "win" ? "Won" : "Draw")}</span>
        {m.historical && <span className="highlight-card-meta">Earlier game{m.finishedAt ? " · " + formatWhen(m.finishedAt) : ""}</span>}
        <span className="moment-discovery-share" title="Review and share"><UiIcon name="share" width="20" height="20"/></span>
      </span>
    </Link>
    {onDismiss && <button className="highlight-card-dismiss" type="button" aria-label={"Dismiss suggestion vs " + m.opponent} disabled={busy} onClick={onDismiss}>×</button>}
  </article>;
}

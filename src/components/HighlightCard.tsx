import { ProviderIcon } from "@/components/ProviderIcon";
import Link from "next/link";
import { HighlightPreview } from "./HighlightPreview";
import type { RecommendedMoment } from "@/lib/use-recommended-moments";
import { momentPresentation } from "@/lib/moment-presentation";
import { formatWhen, resultDate, spokenWhen } from "@/lib/when";
import { TacticMark } from "./TacticMark";
import { UiIcon } from "./UiIcon";

/** The same shareable position, orientation and destination on both surfaces. */
export function HighlightCard({moment: m, onDismiss, busy = false, inCollection = false, firstShare = false}: {
  moment: RecommendedMoment; onDismiss?: () => void; busy?: boolean; inCollection?:boolean; firstShare?:boolean;
}) {
  const presentation = momentPresentation(m);
  return <article className={"highlight-card"+(firstShare?" first-highlight-card":"")}>
    <Link href={"/create/moment/" + m.gameId + "?ply=" + m.index + "&highlight=1"}
      prefetch={false} className="highlight-card-link"
      aria-label={"Review and share: " + presentation.label + " vs " + m.opponent + ", move " + m.moveNumber + ", played " + m.playedSan + ", " + (m.provider==="chesscom"?"Chess.com":"Lichess") + (m.finishedAt ? ", " + spokenWhen(m.finishedAt) : "")}>
      <HighlightPreview key={m.fen + m.side + m.playedSan} fen={m.fen} side={m.side} playedSan={m.playedSan}/>
      <span className="highlight-card-info">
        <span className="highlight-motif-heading"><TacticMark motif={m.motif??(m.tag==="foundMate"?"matingCombination":m.tag==="sacrifice"?"sacrifice":undefined)}/><strong>{presentation.label}</strong></span>
        <span className="highlight-card-opponent"><ProviderIcon provider={m.provider}/>vs {m.opponent}</span>
        <span className="highlight-card-meta">Move {m.moveNumber} · {m.playedSan}{m.outcome && " · " + (m.outcome === "win" ? "Won" : "Draw")}</span>
        {(m.finishedAt || (!inCollection && m.historical)) && <span className="highlight-card-meta">
          {!inCollection && m.historical && "Earlier game"}
          {!inCollection && m.historical && m.finishedAt && " · "}
          {m.finishedAt ? inCollection ? resultDate(m.finishedAt) : formatWhen(m.finishedAt) : ""}
        </span>}
        <span className="moment-discovery-share" title="Send position">{firstShare?<span className="first-send-label">Send position</span>:null}<UiIcon name="share" width="20" height="20"/></span>
      </span>
    </Link>
    {onDismiss && <button className="highlight-card-dismiss" type="button" aria-label={"Dismiss suggestion vs " + m.opponent} disabled={busy} onClick={onDismiss}><UiIcon name="close"/></button>}
  </article>;
}

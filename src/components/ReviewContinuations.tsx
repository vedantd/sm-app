"use client";

import { lineFrom, type LiveEval, type LiveLine } from "@/lib/engine";
import { formatScore } from "@/lib/grading";
import { assessMove, moverScore, type MoveReview } from "@/lib/position-review";

export function ReviewContinuations({fen, side, evaluation, failed, retry, onChoose, title = "Recommended continuations", context = "the original position"}: {
  fen: string; side: "w"|"b"; evaluation?: LiveEval; failed: boolean; retry: () => void; onChoose: (line: LiveLine) => void; title?: string; context?: string;
}) {
  const lines = evaluation?.lines ?? [];
  return <section className="review-continuations" aria-label={title}>
    <div className="review-subheading"><h2>{title === "Recommended continuations" ? "How to proceed" : title}</h2><span>{evaluation?.done ? `Depth ${evaluation.depth}` : "Stockfish"}</span></div>
    {!lines.length && !failed && <p className="review-loading" role="status">{evaluation?.done ? "No further moves." : "Finding continuations…"}</p>}
    {lines.map((line, index) => {
      const moves = lineFrom(fen, line.pv, 8).moves;
      const assessed = evaluation?.done ? assessMove(line, lines[0], side) : undefined;
      return <button type="button" key={line.uci} className={`review-continuation ${index === 0 ? "preferred" : ""}`} disabled={!moves.length} onClick={() => onChoose({...line, pv:moves.map(m=>m.uci)})} aria-label={`Review ${line.san} continuation`}>
        <div className="review-line-top"><strong className="review-san">{line.san}</strong><span className={`challenge-quality ${assessed?.tone ?? "neutral"}`}>{index === 0 ? evaluation?.done ? "Engine choice" : "Leading line" : assessed?.label ?? "Analyzing"}</span><b className="review-score">{formatScore(moverScore(line.score,side))}</b><span aria-hidden>›</span></div>
        <span className="review-pv">{moves.map((m,i)=>i===0||m.color==="w"?m.label:m.san).join(" ")}</span>
      </button>;
    })}
    {failed ? <p className="review-loading" role="status">{lines.length ? "Search interrupted; these lines are provisional." : "Engine analysis unavailable."} <button type="button" className="underline font-bold" onClick={retry}>Retry</button></p> : !evaluation?.done && lines.length > 0 ? <p className="review-loading" role="status">Analyzing · depth {evaluation?.depth} · provisional lines</p> : null}
    {!!lines.length && <p className="review-caption">Stockfish estimates for {side === "w" ? "White" : "Black"} from {context}.</p>}
  </section>;
}

export function ReviewMoveCard({label, san, review, onClick}: {label: string; san: string; review?: MoveReview; onClick: () => void}) {
  return <button type="button" className="review-move-card" onClick={onClick} aria-label={label === "You" ? "Replay your move" : `Replay ${label} move`}>
    <span className="review-move-label">{label}</span>
    <span className="review-move-value"><strong>{san}</strong>{review && <span className="review-score">{formatScore(review.score)}</span>}<span aria-hidden>›</span></span>
    {review && <span className={`challenge-quality ${review.tone}`}>{review.label}</span>}
  </button>;
}


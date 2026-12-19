"use client";
/**
 * Vertical evaluation bar beside a board. The fill is White's winning chance
 * (winChance), so +1 visibly matters and +8 doesn't look ten times bigger.
 * `score` is White-relative; White's side follows the board orientation.
 */
import { formatScore, winChance } from "@/lib/grading";

export function EvalBar({
  score,
  orientation,
  pending = false,
  done = false,
}: {
  score?: number;
  orientation: "w" | "b";
  pending?: boolean;
  done?: boolean;
}) {
  const white = score === undefined ? 50 : Math.max(2, Math.min(98, winChance(score)));
  const label = score === undefined ? "" : formatScore(Math.abs(score)).replace("+", "");
  const whiteAhead = (score ?? 0) >= 0;
  const bottom = orientation === "w";
  const spoken =
    score === undefined
      ? "Evaluating"
      : Math.abs(score) < 30
        ? "Roughly equal"
        : (whiteAhead ? "White" : "Black") + " is better, " + formatScore(Math.abs(score));
  return (
    <>
      <div
        className={"eval-bar" + (pending ? " animate-pulse" : "")}
        role="img"
        aria-label={"Engine evaluation: " + spoken}
      >
        <div
          className="eval-bar-white"
          style={{ height: white + "%", [bottom ? "bottom" : "top"]: 0 }}
        />
        {label && (
          <span
            className={"eval-bar-label " + (whiteAhead ? "text-ink" : "text-white")}
            style={{ [whiteAhead === bottom ? "bottom" : "top"]: 2 }}
            aria-hidden
          >
            {label}
          </span>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {done ? spoken : ""}
      </span>
    </>
  );
}

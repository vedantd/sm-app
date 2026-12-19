"use client";
/** One "why" explanation with a Show me button that loads its line on the board. */
import type { Explanation } from "@/lib/explain";

export function WhyCard({
  title,
  why,
  tone = "best",
  onShow,
}: {
  title: string;
  why: Explanation;
  tone?: "best" | "wrong";
  onShow?: () => void;
}) {
  return (
    <article className={"why-card" + (tone === "wrong" ? " is-wrong" : "")}>
      <p className="eyebrow">{title}</p>
      <p className="why-card-title mt-1">{why.headline}</p>
      {why.points.length > 0 && (
        <ul className="why-card-points">
          {why.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {onShow && (
        <div className="why-card-actions">
          <button className="chip" onClick={onShow}>
            ▶ Show me
          </button>
        </div>
      )}
    </article>
  );
}

/** Fixed-height placeholder so the page doesn't jump when the line arrives. */
export function WhySkeleton() {
  return (
    <div className="why-card" aria-hidden>
      <div className="why-skeleton !w-1/3" />
      <div className="why-skeleton mt-2" />
      <div className="why-skeleton mt-2 !w-1/2" />
    </div>
  );
}

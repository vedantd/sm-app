"use client";
/**
 * Shared grade visuals: GradeIcon (round glyph), GradeBadge (pill) and
 * EvalChart. Colours come from gradeStyle in lib/grading.ts and are passed via
 * the --grade CSS variable; styles are the .grade-* rules in globals.css.
 * Class names are written out in full (not built from fragments) so Tailwind
 * can see them.
 */
import type { CSSProperties } from "react";
import {
  gradeStyle,
  gradeText,
  scoreOf,
  type Grade,
  type GradeLabel,
} from "@/lib/grading";
import type { GameEval } from "@/lib/mock-data";

const tone = (label: GradeLabel) =>
  ({ "--grade": gradeStyle[label].color }) as CSSProperties;
const sizes = {
  sm: "grade-icon-sm",
  md: "grade-icon-md",
  lg: "grade-icon-lg",
};

export function GradeIcon({
  label,
  size = "md",
  className = "",
}: {
  label: GradeLabel;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={`grade-icon ${sizes[size]} ${className}`}
      style={tone(label)}
      role="img"
      aria-label={gradeText[label]}
    >
      {gradeStyle[label].glyph}
    </span>
  );
}

export function GradeBadge({ grade }: { grade?: Grade }) {
  if (!grade) return null;
  return (
    <span className="grade-badge" style={tone(grade.label)}>
      <span aria-hidden>{gradeStyle[grade.label].glyph}</span>
      {gradeText[grade.label]}
    </span>
  );
}

/** White-relative evaluation over the game, with one ply marked. */
export function EvalChart({ game, mark }: { game: GameEval; mark: number }) {
  const w = 300,
    h = 64;
  const ys = game.plies.map((p) => {
    const cp = Math.max(-800, Math.min(800, scoreOf(p)));
    return h / 2 - (cp / 800) * (h / 2 - 3);
  });
  const x = (i: number) => (ys.length > 1 ? (i / (ys.length - 1)) * w : w / 2);
  const line = ys.map((y, i) => `${x(i).toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg
      className="eval-chart"
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Engine evaluation across the game"
    >
      <rect width={w} height={h / 2} className="eval-chart-white" />
      <rect y={h / 2} width={w} height={h / 2} className="eval-chart-black" />
      <polyline points={line} className="eval-chart-line" />
      {mark >= 0 && mark < ys.length && (
        <line
          x1={x(mark)}
          x2={x(mark)}
          y1={0}
          y2={h}
          className="eval-chart-mark"
        />
      )}
    </svg>
  );
}

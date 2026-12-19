"use client";
import { useEffect, useMemo, useRef } from "react";
import type { Moment } from "@/lib/chess-utils";

export function Timeline({
  moves,
  shown,
  marks,
  current,
  onChange,
}: {
  moves: Moment[];
  /** Moves listed in the table; ones missing from `moves` appear disabled. */
  shown?: Moment[];
  /** Dot colour per move index, e.g. for suggested moments. */
  marks?: Record<number, string>;
  current: number;
  onChange: (index: number) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const at = moves.findIndex((m) => m.index === current);
  const active = moves[at];
  const rows = useMemo(() => {
    const out: { number: number; w?: Moment; b?: Moment }[] = [];
    for (const m of shown ?? moves) {
      const last = out[out.length - 1];
      if (last?.number === m.number && m.color === "b" && !last.b) last.b = m;
      else out.push({ number: m.number, [m.color]: m });
    }
    return out;
  }, [shown, moves]);
  const enabled = useMemo(() => new Set(moves.map((m) => m.index)), [moves]);
  useEffect(() => {
    const container = rail.current;
    const el = container?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (container && el) {
      if (
        el.offsetTop < container.scrollTop ||
        el.offsetTop + el.offsetHeight >
          container.scrollTop + container.clientHeight
      ) {
        container.scrollTop =
          el.offsetTop - (container.clientHeight - el.offsetHeight) / 2;
      }
    }
  }, [current, moves]);

  useEffect(() => {
    function step(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        event.shiftKey ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            event.target.closest("input, select, textarea, [role=dialog]")))
      )
        return;
      const delta =
        event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (!delta || at < 0) return;
      const next = moves[at + delta];
      if (next) {
        event.preventDefault();
        onChange(next.index);
      }
    }
    window.addEventListener("keydown", step);
    return () => window.removeEventListener("keydown", step);
  }, [at, moves, onChange]);
  if (!active) return null;
  return (
    <div className="space-y-2">
      <div ref={rail} className="move-table" role="list" aria-label="Moves">
        {rows.map((r) => (
          <div key={r.number + (r.w ? "w" : "b")} className="move-row" role="listitem">
            <span className="move-number">{r.number}.</span>
            {(["w", "b"] as const).map((color) => {
              const m = r[color];
              return m ? (
                <button
                  key={color}
                  type="button"
                  className="move-cell"
                  aria-pressed={current === m.index}
                  aria-label={m.label}
                  disabled={!enabled.has(m.index)}
                  onClick={() => onChange(m.index)}
                >
                  {m.san}
                  {marks?.[m.index] && (
                    <span
                      className="move-mark"
                      style={{ background: marks[m.index] }}
                      aria-hidden
                    />
                  )}
                </button>
              ) : (
                <span key={color} className="move-cell is-empty">
                  {color === "w" ? "…" : ""}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-1">
        <button
          className="chip !px-2.5"
          aria-label="First move"
          disabled={at === 0}
          onClick={() => onChange(moves[0].index)}
        >
          «
        </button>
        <button
          className="chip !px-2.5"
          aria-label="Previous move"
          aria-keyshortcuts="ArrowLeft"
          title="Previous move (←)"
          disabled={at === 0}
          onClick={() => onChange(moves[at - 1].index)}
        >
          ←
        </button>
        <select
          className="h-10 min-w-0 rounded-xl border-2 border-ink bg-white px-1 text-sm font-bold"
          aria-label="Jump to move"
          value={active.number}
          onChange={(e) =>
            onChange(
              moves.find((m) => m.number === Number(e.target.value))!.index,
            )
          }
        >
          {[...new Set(moves.map((m) => m.number))].map((n) => (
            <option key={n} value={n}>
              Move {n}
            </option>
          ))}
        </select>
        <button
          className="chip !px-2.5"
          aria-label="Next move"
          aria-keyshortcuts="ArrowRight"
          title="Next move (→)"
          disabled={at === moves.length - 1}
          onClick={() => onChange(moves[at + 1].index)}
        >
          →
        </button>
        <button
          className="chip !px-2.5"
          aria-label="Last move"
          disabled={at === moves.length - 1}
          onClick={() => onChange(moves[moves.length - 1].index)}
        >
          »
        </button>
      </div>
    </div>
  );
}

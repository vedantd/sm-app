"use client";
import { useEffect, useRef } from "react";
import type { Moment } from "@/lib/chess-utils";

export function Timeline({
  moves,
  current,
  onChange,
}: {
  moves: Moment[];
  current: number;
  onChange: (index: number) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const at = moves.findIndex((m) => m.index === current);
  const active = moves[at];
  useEffect(() => {
    const container = rail.current;
    const el = container?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (container && el) {
      container.scrollLeft =
        el.offsetLeft - (container.clientWidth - el.clientWidth) / 2;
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
      <div
        ref={rail}
        className="move-rail relative flex gap-2 overflow-x-auto py-1 pr-1"
      >
        {moves.map((m) => (
          <button
            key={m.index}
            type="button"
            className="chip shrink-0 whitespace-nowrap !font-mono"
            aria-pressed={current === m.index}
            onClick={() => onChange(m.index)}
          >
            {m.label}
          </button>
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

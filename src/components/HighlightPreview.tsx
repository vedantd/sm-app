"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { boardFromFen } from "@/lib/chess-utils";
import { highlightReplay } from "@/lib/board-motion";
import { Piece } from "./Piece";

/** A noninteractive preview: the surrounding card is the only share link. */
export function HighlightPreview({ fen, side, playedSan }: {
  fen: string; side: "w" | "b"; playedSan: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(false);
  const replay = useMemo(() => highlightReplay(fen, side, playedSan), [fen, side, playedSan]);
  const rows = useMemo(() => boardFromFen(settled && replay ? replay.fen : fen, side), [fen, side, settled, replay]);

  useEffect(() => {
    const board = root.current;
    if (!board || !replay) return;
    let timer: number | undefined;
    let started = false;
    let active = true;
    const animations: Animation[] = [];
    const finish = () => { if (active) setSettled(true); };
    const play = () => {
      if (started) return;
      started = true;
      observer?.disconnect();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        finish();
        return;
      }
      const position = (square: string) => {
        const x = square.charCodeAt(0) - 97, y = 8 - Number(square[1]);
        return side === "w" ? [x, y] : [7 - x, 7 - y];
      };
      for (const {from, to} of replay.slides) {
        const square = board.querySelector<HTMLElement>(`[data-square="${from}"]`);
        const piece = square?.querySelector<HTMLElement>("[data-board-piece]");
        if (!square || !piece || typeof piece.animate !== "function") continue;
        const [x1, y1] = position(from), [x2, y2] = position(to);
        square.style.zIndex = "1";
        // The moving piece is inset 7% on each side of its square.
        const dx = (x2 - x1) / .86 * 100, dy = (y2 - y1) / .86 * 100;
        animations.push(piece.animate(
          [{transform: "translate(0, 0)"}, {transform: `translate(${dx}%, ${dy}%)`}],
          {duration: 280, fill: "forwards", easing: "cubic-bezier(.2,.65,.35,1)"}
        ));
      }
      if (!animations.length) finish();
      else void Promise.all(animations.map(animation => animation.finished)).then(finish, finish);
    };
    const schedule = () => {
      if (started || timer !== undefined) return;
      timer = window.setTimeout(play, 350);
    };
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= .5)) schedule();
      else if (!started) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    }, {threshold: .5});
    if (observer) observer.observe(board);
    else schedule();
    return () => {
      active = false;
      observer?.disconnect();
      window.clearTimeout(timer);
      animations.forEach(animation => animation.cancel());
    };
  }, [replay, side]);

  return <div ref={root} className="highlight-card-board highlight-preview" aria-hidden="true"
    data-preview-state={settled ? "played" : "before"}>
    {rows.flatMap((row, y) => row.map((cell, x) => {
      // Switch both the capture and the last-move glow on landing.
      const last = settled && replay && (cell.square === replay.from || cell.square === replay.to);
      return <div key={cell.square} data-square={cell.square}
        className={`highlight-preview-square ${last ? "highlight-preview-last" : (x+y)%2 ? "mini-dark" : "mini-light"}`}
        style={settled ? {zIndex: 0} : undefined}>
        {cell.piece && <span data-board-piece key={settled ? "after" : "before"} className="highlight-preview-piece">
          <Piece {...cell.piece}/>
        </span>}
      </div>;
    }))}
  </div>;
}

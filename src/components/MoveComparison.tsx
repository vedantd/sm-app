import Image from "next/image";
import { tryUciMove } from "@/lib/chess-utils";
import { boardSvg } from "@/lib/board-svg";

type Move = { label: string; san: string; uci: string };

/** The actual two resulting positions, independent of any engine or grade. */
export function MoveComparison({ fen, side, left, right }: {
  fen: string; side: "w" | "b"; left: Move; right: Move;
}) {
  return (
    <div className="move-comparison" aria-label="Move comparison">
      {[left, right].map((move, i) => {
        const played = tryUciMove(fen, move.uci);
        const svg = boardSvg(played?.fen ?? fen, side, played ?? undefined);
        return (
          <figure className={"move-comparison-side " + (i ? "original" : "ours")} key={i}>
            <figcaption className="move-comparison-label">{move.label}</figcaption>
            <Image width={320} height={320} unoptimized
              src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)}
              alt={played ? "Position after " + move.san : "Starting position"} />
            <strong className="font-mono text-xl leading-none">{move.san}</strong>
          </figure>
        );
      })}
    </div>
  );
}

import { boardFromFen } from "@/lib/chess-utils";
import { Piece } from "@/components/Piece";
export function PositionThumbnail({
  fen,
  orientation,
}: {
  fen: string;
  orientation: "w" | "b";
}) {
  return (
    <div className="position-thumbnail" aria-hidden>
      {boardFromFen(fen, orientation)
        .flat()
        .map((square, i) => (
          <div
            key={square.square}
            className={
              (Math.floor(i / 8) + (i % 8)) % 2 ? "mini-dark" : "mini-light"
            }
          >
            {square.piece && <Piece {...square.piece} />}
          </div>
        ))}
    </div>
  );
}

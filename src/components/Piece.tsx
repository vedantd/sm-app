import type { PieceSymbol, Color } from "chess.js";

// Use the same silhouettes on every platform, including phones that render ♟ as emoji.
export const shapes = {
  p: [
    "M-26 32V24Q-24 19-13 14Q-10 9-9 3C-31-9-19-32 0-32C19-32 31-9 9 3Q10 9 13 14Q24 19 26 24V32Z",
    "M-17 17H17",
  ],
  r: [
    "M-35-36H-18V-22H-8V-36H8V-22H18V-36H35V-11L24-4V18L34 24L36 35H-36L-34 24L-24 18V-4L-35-11Z",
    "M-23-5H23M-27 21H27",
  ],
  k: [
    "M-5-41H5V-34H14V-25H5V-14C11-17 23-27 34-14C46 1 29 11 25 19L28 33Q0 39-28 33L-25 19C-29 11-46 1-34-14C-23-27-11-17-5-14V-25H-14V-34H-5Z",
    "M-25 18Q0 13 25 18M0 8V-13",
  ],
  q: [
    "M-38-20L-18-5L-19-31L-5-9L0-36L7-9L19-31L18-5L38-20L26 15L30 33Q0 38-30 33L-26 15Z",
    "M-26 15Q0 10 26 15M-27 24Q0 19 27 24",
  ],
  n: [
    "M-29 33C-28 20-13 10-9 7Q-5 0-6-8L-16-2Q-25 6-31 6L-38-2L-25-22L-19-26V-39L-7-32C22-32 31-7 31 33Z",
    "M-25 22H30M-2-24C15-17 18 3 18 15",
  ],
  b: [
    "M-33 33L-31 21L-15 15L-16 9C-31-2-15-17 0-32C16-17 31-2 16 9L15 15L31 21L33 33Z",
    "M-16 9H16M0-10V2M-6-5H6M-23 21H23",
  ],
};
export const pieceNames = {
  r: "rook",
  n: "knight",
  b: "bishop",
  p: "pawn",
  k: "king",
  q: "queen",
};
export function Piece({ type, color }: { type: PieceSymbol; color: Color }) {
  const [shape, lines] = shapes[type];
  const white = color === "w",
    stroke = white ? "#151320" : "#fffdf3";
  return (
    <svg
      viewBox="-50 -50 100 100"
      className="size-full"
      fill={white ? "#fffef9" : "#151320"}
      stroke={stroke}
      strokeWidth={white ? 4.5 : 2.5}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d={shape} />
      <path d={lines} fill="none" strokeWidth={3.5} />
      {type === "n" && (
        <circle cx="-16" cy="-15" r="3.5" stroke="none" fill={stroke} />
      )}
      {type === "b" && <circle cy="-34" r="6" />}
      {type === "q" &&
        [
          [-38, -20],
          [-19, -31],
          [0, -36],
          [19, -31],
          [38, -20],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="5.5" strokeWidth={white ? 3 : 1.6} />
        ))}
    </svg>
  );
}

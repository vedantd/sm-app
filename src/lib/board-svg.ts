/**
 * A whole board as one SVG string, for places that can't render the React
 * board (link preview images). Same colours and piece silhouettes as
 * ChessBoard and Piece.
 */
import { boardFromFen } from "./chess-utils";
import { shapes } from "../components/Piece";

const LIGHT = "#fff8e7",
  DARK = "#c9b8ff",
  INK = "#0b0b0b";

function piece(type: keyof typeof shapes, color: "w" | "b", x: number, y: number) {
  const [shape, lines] = shapes[type];
  const white = color === "w",
    stroke = white ? "#151320" : "#fffdf3";
  const extras =
    type === "n"
      ? `<circle cx="-16" cy="-15" r="3.5" stroke="none" fill="${stroke}"/>`
      : type === "b"
        ? `<circle cy="-34" r="6"/>`
        : type === "q"
          ? [-38, -19, 0, 19, 38]
              .map((cx, i) => `<circle cx="${cx}" cy="${[-20, -31, -36, -31, -20][i]}" r="5.5" stroke-width="${white ? 3 : 1.6}"/>`)
              .join("")
          : "";
  return (
    `<g transform="translate(${x * 100 + 50} ${y * 100 + 50}) scale(.86)" fill="${white ? "#fffef9" : "#151320"}" stroke="${stroke}" stroke-width="${white ? 4.5 : 2.5}" stroke-linejoin="round" stroke-linecap="round">` +
    `<path d="${shape}"/><path d="${lines}" fill="none" stroke-width="3.5"/>${extras}</g>`
  );
}

export function boardSvg(fen: string, orientation: "w" | "b" = "w", highlight?: { from: string; to: string }) {
  const rows = boardFromFen(fen, orientation);
  let body = "";
  rows.forEach((row, y) =>
    row.forEach((cell, x) => {
      body += `<rect x="${x * 100}" y="${y * 100}" width="100" height="100" fill="${highlight && (cell.square === highlight.from || cell.square === highlight.to) ? "#d4ff45" : (x + y) % 2 ? DARK : LIGHT}"/>`;
      if (cell.piece) body += piece(cell.piece.type, cell.piece.color, x, y);
    }),
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 812 812">` +
    `<rect x="-6" y="-6" width="812" height="812" rx="18" fill="${INK}"/>${body}</svg>`
  );
}

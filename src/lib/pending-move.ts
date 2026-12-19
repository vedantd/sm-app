import { Chess, type Square } from "chess.js";

export type PickedMove = { from: Square; to: Square; san: string; uci: string; fen: string };

/** Rebuild a move picked before sign-in; undefined unless it is legal in this position. */
export function restoreMove(fen: string, uci: string | null | undefined): PickedMove | undefined {
  if (!uci || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return;
  try {
    const game = new Chess(fen);
    const m = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { from: m.from, to: m.to, san: m.san, uci: m.from + m.to + (m.promotion ?? ""), fen: game.fen() };
  } catch {
    return;
  }
}

const key = (share: string) => "samemove-pending:" + share;
const WEEK = 7 * 24 * 3600 * 1000;

export function savePending(share: string, uci: string) {
  try {
    localStorage.setItem(key(share), JSON.stringify({ uci, at: Date.now() }));
  } catch {}
}

export function readPending(share: string): string | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(key(share)) || "null");
    return v && typeof v.uci === "string" && Date.now() - v.at < WEEK ? v.uci : undefined;
  } catch {
    return;
  }
}

export function clearPending(share: string) {
  try {
    localStorage.removeItem(key(share));
  } catch {}
}

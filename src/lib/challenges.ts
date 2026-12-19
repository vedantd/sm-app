import { readGame, tryMove } from "./chess-utils";
import type { Challenge, Draft } from "./mock-data";
import type { Square } from "chess.js";

export type Player = {
  id: string;
  handle: string;
  chesscom?: string;
  lichess?: string;
};
export type LocalData = { players: Player[]; challenges: Challenge[] };

export function normalizeName(value: string) {
  return value.trim().replace(/^@/, "").toLowerCase();
}
export function nameError(
  handle: string,
  players: Player[],
  exceptId?: string,
) {
  if (!/^[a-z0-9_]{3,18}$/.test(handle))
    return "Use 3–18 letters, numbers or underscores.";
  if (
    ["maya", "leo", "admin", "samemove"].includes(handle) ||
    players.some((p) => p.id !== exceptId && p.handle === handle)
  )
    return "That name is taken. Try another.";
  return "";
}

/** Public provider names are lookup shortcuts, not linked identities. */
export function normalizeProviderName(value: string) {
  return normalizeName(value);
}
export function providerNameError(value: string) {
  return value && !/^[a-z0-9_-]{2,30}$/.test(value)
    ? "Use 2–30 letters, numbers, underscores or hyphens."
    : "";
}

export function challengeFromDraft(
  player: Player,
  draft: Draft,
  token: string,
): Challenge {
  const { game, plyIndex } = draft;
  const m = readGame(game.pgn).moves[plyIndex];
  if (!m || m.color !== game.side[0])
    throw Error("Pick one of your own moves.");
  return {
    token,
    owner: player.id,
    creator: player.handle,
    question: draft.question.trim() || "What would you play?",
    note: draft.note.trim(),
    gamePgn: game.pgn,
    sourceUrl: draft.includeLink ? game.url : undefined,
    plyIndex,
    fen: m.before,
    sideToMove: m.color,
    moveNumber: m.number,
    answerSan: m.san,
    answerUci: m.uci,
    replies: [],
    createdAt: Date.now(),
  };
}

export function unavailable(c: Challenge) {
  if (c.revoked) return "Link disabled";
  if (c.expiresAt && c.expiresAt <= Date.now()) return "Link expired";
  return "";
}

// Recheck the submitted move against the initial position, even on retries.
export function commitMove(c: Challenge, player: Player, uci: string) {
  if (unavailable(c)) throw Error("This challenge is no longer available.");
  if (player.id === c.owner) throw Error("You created this challenge.");
  const previous = c.replies.find((r) => r.playerId === player.id);
  if (previous) return previous;
  const move = tryMove(
    c.fen,
    uci.slice(0, 2) as Square,
    uci.slice(2, 4) as Square,
    uci[4],
  );
  if (!move || move.uci !== uci)
    throw Error("That move isn’t legal. Choose another.");
  const reply = {
    playerId: player.id,
    handle: player.handle,
    san: move.san,
    uci,
    read: false,
    at: Date.now(),
  };
  c.replies.push(reply);
  return reply;
}

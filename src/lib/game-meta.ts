import type { Game } from "./mock-data";

export function pgnTag(pgn: string, name: string) {
  const m = pgn.match(new RegExp('^\\[' + name + ' "([^"]*)"\\]', "m"));
  return m?.[1]?.trim() || undefined;
}

const endings: [RegExp, string][] = [
  [/checkmate/i, "checkmate"],
  [/resign/i, "resignation"],
  [/abandon/i, "abandonment"],
  [/time|flag/i, "time"],
  [/stalemate/i, "stalemate"],
  [/repetition/i, "repetition"],
  [/agree/i, "agreement"],
  [/insufficient/i, "insufficient material"],
  [/50|fifty/i, "50-move rule"],
];

/** Opponent rating and how the game ended, from the API or the PGN headers. */
export function gameDetails(
  game: Pick<Game, "pgn" | "side" | "opponentElo" | "termination">,
) {
  const elo =
    game.opponentElo?.toString() ??
    pgnTag(game.pgn, game.side === "white" ? "BlackElo" : "WhiteElo");
  const termination = game.termination ?? pgnTag(game.pgn, "Termination") ?? "";
  return {
    opponentElo: elo && /^\d{3,4}$/.test(elo) ? Number(elo) : undefined,
    ending: endings.find(([pattern]) => pattern.test(termination))?.[1],
  };
}

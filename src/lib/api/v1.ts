/** Response shapes of the V1 API. Requests go through `v1Request` in compat.ts. */
export type SessionView = {
  state: "anonymous" | "needsUsername" | "authenticated";
  needsName: boolean;
  user?: { id: string; handle: string } | null;
  csrfToken?: string;
  auth: { google: true };
};
type Board = { owner: string; question: string; fen: string; sideToMove: "w" | "b"; moveNumber: number };
export type Preview = Board & { state: "preview"; token: string; shareId: string; creator: string; audience: string; accepted: boolean; alreadyPlayed: false; available: boolean };
type Original = Board & { id: string; answerUci: string; answerSan: string; gamePgn: string; plyIndex: number; note: string; closed: boolean; sourceUrl?: string };
export type MoveResponse = { id: string; playerId: string; player: string; uci: string; san: string; sameMove: boolean; at: number; read: boolean };
export type Reveal = Original & Omit<Preview, "state" | "alreadyPlayed"> & { state: "reveal"; alreadyPlayed: true; attemptId: string; replies: MoveResponse[] };
export type Owner = Original & { state: "owner" };
export type ShareView = Preview | Reveal | Owner;
export type Game = { id: string; provider: "chesscom" | "lichess" | "pgn"; white: string; black: string; side: "w" | "b"; result: string; timeControl: string | null; finishedAt: number | null; sourceVerified: boolean; username: string; url: string | null; pgn?: string; whiteElo?: number; blackElo?: number; termination?: string };
export type Publish = { gameId: string; plyIndex: number; question: string; note: string; includeLink: boolean; draftRevision?: number };

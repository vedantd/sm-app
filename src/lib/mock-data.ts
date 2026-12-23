import type { TimeCategory } from "./time-control";

type GameResult = "WON" | "LOST" | "DRAW";

export type Game = {
  id: string;
  opponent: string;
  /** Short display label, e.g. "3+2", "10 min", "1 day". */
  timeControl: string;
  timeCategory?: TimeCategory;
  opponentElo?: number;
  /** PGN Termination header, e.g. "hikaru won by checkmate". */
  termination?: string;
  playedAgo: string;
  result: GameResult;
  side: "white" | "black";
  source: "chesscom" | "lichess" | "pgn";
  pgn: string;
  /** Owner-only, bounded per-ply ranking metadata. */
  momentClockBoosts?: number[];
  url?: string;
  /** Public archive username, not a verified account claim. */
  importedFor?: string;
  /** Epoch ms the game finished (Lichess: started), when the provider says. */
  finishedAt?: number;
};

export type ChallengeMode = "move" | "engine";
export type ChallengeLineMove = {
  uci: string;
  san: string;
  by: "player" | "engine";
  grade?: "strong" | "inaccuracy" | "mistake";
  bestCp?: number;
  playedCp?: number;
  preferred?: boolean;
};
export type Reply = {
  guest?: boolean;
  publicAttempt?: boolean;
  line?: ChallengeLineMove[];
  lineComplete?: boolean;
  reasoning?: string;
  id?: string;
  playerId: string;
  handle: string;
  san: string;
  uci: string;
  read: boolean;
  at?: number;
};
/** Engine score of one legal move, from the mover's point of view. */
export type MoveEval = {
  uci: string;
  san: string;
  /** Optional quick principal variation for local episode ranking. */
  pv?: string[];
  cp?: number;
  mate?: number;
};
/** Every legal move of the shared position, scored at share time. */
export type PositionEval = {
  engine: string;
  depth: number;
  best: string;
  moves: MoveEval[];
};
/** Evaluation after each ply of the game, from White's point of view. */
export type GameEval = {
  depth: number;
  plies: { cp?: number; mate?: number }[];
};
export type Challenge = {
  challengeMode?: ChallengeMode;
  intendedLine?: string[];
  token: string;
  owner: string;
  creator: string;
  question: string;
  note?: string;
  gamePgn: string;
  sourceUrl?: string;
  plyIndex: number;
  fen: string;
  sideToMove: "w" | "b";
  moveNumber: number;
  answerSan: string;
  answerUci: string;
  replies: Reply[];
  revoked?: boolean;
  expiresAt?: number;
  createdAt?: number;
  positionEval?: PositionEval;
  gameEval?: GameEval;
};
export type Draft = {
  challengeMode?: ChallengeMode;
  intendedLine?: string[];
  game: Game;
  plyIndex: number;
  question: string;
  note: string;
  includeLink: boolean;
  positionEval?: PositionEval;
  gameEval?: GameEval;
  /** Question and comment suggested for the picked moment. */
  suggested?: { question: string; note: string };
};

export const MAYA_TOKEN = "maya32";
const mayaFen = "6k1/5ppp/8/3r4/8/8/1q2RPPP/6K1 w - - 0 32";
export const maya: Challenge = {
  token: MAYA_TOKEN,
  owner: "sample-maya",
  creator: "Maya",
  question: "Would you take it?",
  fen: mayaFen,
  sideToMove: "w",
  moveNumber: 32,
  answerSan: "Rxb2",
  answerUci: "e2b2",
  plyIndex: 0,
  gamePgn: `[Event "Maya’s blitz"]
[SetUp "1"]
[FEN "${mayaFen}"]
[Result "0-1"]

32. Rxb2 Rd1# 0-1`,
  replies: [
    {
      playerId: "sample-leo",
      handle: "Leo",
      san: "Re8#",
      uci: "e2e8",
      read: true,
    },
  ],
};

export const NIGHTOWL_PGN = `[Event "SameMove mock"]
[Site "Chess.com"]
[White "vedant64"]
[Black "nightowl"]
[Result "1-0"]
[TimeControl "300"]

1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0`;

const ROOKIE_PGN = `[Event "SameMove mock"]
[White "vedant64"]
[Black "rookie88"]
[Result "0-1"]
[TimeControl "180"]

1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 7. Nb3 Be6 8. f3 Be7 9. Qd2 O-O 10. O-O-O b5 0-1`;

export const CHESSCAT_PGN = `[Event "SameMove mock"]
[White "chesscat"]
[Black "vedant64"]
[Result "1/2-1/2"]
[TimeControl "600"]

1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. e3 O-O 5. Bd3 d5 6. Nf3 c5 7. O-O cxd4 8. exd4 dxc4 9. Bxc4 b6 1/2-1/2`;

export const mockGames: Game[] = [
  {
    id: "nightowl",
    opponent: "nightowl",
    timeControl: "5 min",
    timeCategory: "blitz",
    playedAgo: "12 min ago",
    result: "WON",
    side: "white",
    source: "chesscom",
    pgn: NIGHTOWL_PGN,
  },
  {
    id: "rookie88",
    opponent: "rookie88",
    timeControl: "3 min",
    timeCategory: "blitz",
    playedAgo: "1 hr ago",
    result: "LOST",
    side: "white",
    source: "chesscom",
    pgn: ROOKIE_PGN,
  },
  {
    id: "chesscat",
    opponent: "chesscat",
    timeControl: "10 min",
    timeCategory: "rapid",
    playedAgo: "Yesterday",
    result: "DRAW",
    side: "black",
    source: "chesscom",
    pgn: CHESSCAT_PGN,
  },
];

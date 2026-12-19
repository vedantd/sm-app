export type GameResult = "WON" | "LOST" | "DRAW";

export type MockGame = {
  id: string;
  opponent: string;
  timeControl: string;
  playedAgo: string;
  result: GameResult;
  side: "white" | "black";
  source: "chesscom" | "lichess" | "pgn";
  pgn: string;
};

export type FriendReply = {
  handle: string;
  move: string;
  same: boolean;
  note: string;
};

export type Challenge = {
  id: string;
  token: string;
  creator: string;
  label: string;
  question: string;
  teaser: string;
  fen: string;
  sideToMove: "w" | "b";
  moveNumber: number;
  answerSan: string;
  answerUci: string;
  endingFen: string;
  endingLabel: string;
  endingMoves: string;
  gamePgn: string;
  friends: FriendReply[];
  revealCopySame: string;
  revealCopyDiff: string;
};

export type InboxItem = {
  id: string;
  kind: "new" | "played";
  question: string;
  meta: string;
  people: string;
  subtitle: string;
  challengeId?: string;
};

export const MAYA_CHALLENGE_ID = "maya-blitz";
export const MAYA_TOKEN = "maya32";

/** Position after 31…Qxb2 — White to move (Move 32). Answer: Rxb2 */
export const MAYA_FEN =
  "6k1/5ppp/8/3r4/8/8/1q2RPPP/6K1 w - - 0 32";

export const MAYA_ENDING_FEN =
  "6k1/5ppp/8/3r4/8/8/1R3PPP/3r2K1 b - - 1 32";

export const NIGHTOWL_PGN = `[Event "SameMove mock"]
[Site "Chess.com"]
[White "vedant64"]
[Black "nightowl"]
[Result "1-0"]
[TimeControl "300"]

1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0`;

export const ROOKIE_PGN = `[Event "SameMove mock"]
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

export const challenges: Record<string, Challenge> = {
  [MAYA_CHALLENGE_ID]: {
    id: MAYA_CHALLENGE_ID,
    token: MAYA_TOKEN,
    creator: "Maya",
    label: "MAYA / 5 MIN BLITZ",
    question: "Would you take it?",
    teaser: "Free queen?",
    fen: MAYA_FEN,
    sideToMove: "w",
    moveNumber: 32,
    answerSan: "Rxb2",
    answerUci: "e2b2",
    endingFen: MAYA_ENDING_FEN,
    endingLabel: "CHECKMATE",
    endingMoves: "32.Rxb2 Rd1#",
    gamePgn: `[Event "Maya 5 min blitz"]
[White "Maya"]
[Black "Opponent"]
[Result "0-1"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. c4 c6 12. cxb5 axb5 13. Nc3 Bb7 14. Bg5 b4 15. Nb1 h6 16. Bh4 c5 17. dxe5 Nxe4 18. Bxe7 Qxe7 19. exd6 Qf6 20. Nbd2 Nxd6 21. Nc4 Nxc4 22. Bxc4 Nb6 23. Ne5 Rae8 24. Bxf7+ Rxf7 25. Nxf7 Rxe1+ 26. Qxe1 Kxf7 27. Qe3 Qg5 28. Qxg5 hxg5 29. b3 Ke6 30. a3 Kd6 31. axb4 cxb4 32. Ra5 Nd7 33. Ra7 Bc8 34. Ne5 Nxe5 35. f4 gxf4 36. Rxf4 Kd5 37. Rf5+ Ke6 38. Rxe5+ Kxe5 39. Rxc8 Kd4 40. Rc4+ Kd3 41. Rxb4 Kc2 42. Rb5 Kxb3 43. Rb6 Ka2 44. Rb5 Ka3 45. Rb6 Ka4 46. Rb5 Ka3`,
    friends: [
      {
        handle: "Leo",
        move: "Re8#",
        same: false,
        note: "Leo’s line found mate instead of taking the queen.",
      },
    ],
    revealCopySame: "You both took the queen.",
    revealCopyDiff: "Maya took the queen. You played something else.",
  },
};

/** Resolve challenge by id or public token */
export function getChallenge(idOrToken: string): Challenge | undefined {
  if (challenges[idOrToken]) return challenges[idOrToken];
  return Object.values(challenges).find(
    (c) => c.token === idOrToken || c.id === idOrToken,
  );
}

export const mockGames: MockGame[] = [
  {
    id: "nightowl",
    opponent: "nightowl",
    timeControl: "5 min",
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
    playedAgo: "Yesterday",
    result: "DRAW",
    side: "black",
    source: "chesscom",
    pgn: CHESSCAT_PGN,
  },
];

export const originalPositions: Challenge[] = [
  {
    id: "original-1",
    token: "orig1",
    creator: "SameMove",
    label: "ORIGINAL / BLITZ MOMENT",
    question: "Would you risk it?",
    teaser: "Risky capture?",
    fen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
    sideToMove: "w",
    moveNumber: 4,
    answerSan: "Ng5",
    answerUci: "f3g5",
    endingFen: "r1bqkb1r/pppp1ppp/2n2n2/4p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq - 5 4",
    endingLabel: "CONTINUES",
    endingMoves: "4.Ng5 …",
    gamePgn: "",
    friends: [],
    revealCopySame: "Same instinct.",
    revealCopyDiff: "Different lines.",
  },
];

export const defaultInbox: InboxItem[] = [
  {
    id: "inbox-risk",
    kind: "new",
    question: "Would you risk it?",
    meta: "MOVE 5 / VS NIGHTOWL",
    people: "Maya & Leo",
    subtitle: "2 replies · just now",
    challengeId: "created-nightowl-5",
  },
  {
    id: "inbox-maya",
    kind: "played",
    question: "Would you take it?",
    meta: "",
    people: "Maya",
    subtitle: "Maya · Yesterday",
    challengeId: MAYA_CHALLENGE_ID,
  },
];

export const samplePgn = NIGHTOWL_PGN;

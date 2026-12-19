export const importSources = ["chesscom", "lichess", "link", "pgn"] as const;
export type ImportSource = (typeof importSources)[number];

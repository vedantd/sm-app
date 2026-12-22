import { v1Request } from "./api/compat";

export type Move = { uci: string; san: string };
export type CommunityStats = { total: number; moves: (Move & {count: number})[] };
export type DailyHabit = { streak: number; playedToday: boolean; week: {date: string; played: boolean}[] };
export type Puzzle = {
  id: string; fen: string; sideToMove: "w" | "b"; moveNumber: number;
  dailyNumber?: number; dailyDate?: string; theme?: string; players?: number;
  difficulty: "Easy" | "Medium" | "Hard"; played: boolean;
};
export type PuzzleDetail = Puzzle & { habit?: DailyHabit; attempt?: Move; solution?: Move[]; matches?: boolean; community?: CommunityStats };
export type PuzzleShelf = { day: string; activeDaily?: boolean; habit?: DailyHabit; items: Puzzle[] };
export const puzzleShelf = (signal?: AbortSignal) => v1Request<PuzzleShelf>("/public/puzzles", "GET", undefined, undefined, signal);
export const puzzleDetail = (id: string, signal?: AbortSignal) => v1Request<PuzzleDetail>("/public/puzzles/" + encodeURIComponent(id), "GET", undefined, undefined, signal);
export const submitPuzzle = (id: string, uci: string) => v1Request<PuzzleDetail>("/public/puzzles/" + encodeURIComponent(id) + "/attempt", "POST", { uci });
export const communityStats = (token: string, signal?: AbortSignal) => v1Request<CommunityStats>("/public/positions/" + encodeURIComponent(token) + "/community", "GET", undefined, undefined, signal);

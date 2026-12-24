/** Client for the V1 API, mapped onto the shapes the screens use. Selected at build time by NEXT_PUBLIC_SAMEMOVE_V1. */
import type { Game, Draft, Reply } from "../mock-data";
import type { SocialView } from "../social-types";
import type { Game as ApiGame } from "./v1";
import { parseTimeControl } from "../time-control";
import { errorText, NO_GAMES } from "../errors";

export const v1Mode = process.env.NEXT_PUBLIC_SAMEMOVE_V1 === "1";
type Workspace = {
  games: ApiGame[];
  draft: {
    gameId: string;
    plyIndex: number;
    question: string;
    note: string;
    includeLink: boolean;
    challengeMode?: Draft["challengeMode"];
    intendedLine?: string[];
  } | null;
  revision: number;
};
export type Bootstrap = SocialView & {
  csrfToken?: string;
  workspace?: Workspace;
  version?: string;
};
type PollResult = Bootstrap | { unchanged: true; version: string };
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter: number,
    readonly code?: string,
  ) {
    super(message);
  }
}
let csrf: string | undefined;
let identity: string | undefined;
export async function v1Request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  key?: string,
  signal?: AbortSignal,
  retried = false,
): Promise<T> {
  const requestIdentity = identity;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (csrf && method !== "GET") headers["X-CSRF-Token"] = csrf;
  if (key) headers["Idempotency-Key"] = key;
  const response = await fetch("/api/v1" + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(75_000)])
      : AbortSignal.timeout(75_000),
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) {
      csrf = undefined;
      identity = undefined;
    }
    const code: string | undefined = result?.detail?.code;
    if (code === "CSRF_INVALID" && !retried && method !== "GET") {
      // Retry a CSRF failure only if the same known account is still active.
      // Another tab may have switched identities: never replay its predecessor's write.
      const fresh = await v1Request<Bootstrap>(
        "/bootstrap", "GET", undefined, undefined, signal, true,
      );
      const sameIdentity = !!requestIdentity && identity === requestIdentity && fresh.user?.id === requestIdentity;
      applySession(fresh);
      if (sameIdentity)
        return v1Request<T>(path, method, body, key, signal, true);
    }
    throw new ApiError(
      errorText(code, result?.detail?.message),
      response.status,
      Math.min(
        600,
        Math.max(0, Number(response.headers.get("Retry-After")) || 0),
      ),
      code,
    );
  }
  if (result === null) throw new ApiError(errorText(), 502, 5);
  return result as T;
}
export async function bootstrap(
  query: string,
  known?: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams(query);
  if (known) params.set("known", known);
  return v1Request<PollResult>(
    "/bootstrap?" + params,
    "GET",
    undefined,
    undefined,
    signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
  );
}
export function applySession(v: Bootstrap) {
  const id = v.user?.id;
  if (identity !== id) csrf = undefined;
  identity = id;
  csrf = v.csrfToken;
}
export function gameDto(g: ApiGame): Game {
  const side = g.side === "w" ? "white" : "black";
  const tc = parseTimeControl(g.timeControl);
  return {
    id: g.id,
    opponent: side === "white" ? g.black : g.white,
    side,
    source: g.provider,
    pgn: g.pgn || "",
    momentClockBoosts: g.momentClockBoosts,
    url: g.url || undefined,
    importedFor: g.username,
    result:
      g.result === "1/2-1/2"
        ? "DRAW"
        : g.result === (side === "white" ? "1-0" : "0-1")
          ? "WON"
          : "LOST",
    timeControl: tc.label,
    timeCategory: tc.category,
    opponentElo: side === "white" ? g.blackElo : g.whiteElo,
    termination: g.termination,
    playedAgo: g.finishedAt
      ? new Date(g.finishedAt).toLocaleDateString()
      : "Imported",
    finishedAt: g.finishedAt ?? undefined,
  };
}
export function convertWorkspace(w: Workspace) {
  const games = w.games.map(gameDto);
  const game = games.find((g) => g.id === w.draft?.gameId);
  return {
    games,
    draft:
      w.draft && game
        ? {
            game,
            plyIndex: w.draft.plyIndex,
            question: w.draft.question,
            note: w.draft.note,
            includeLink: w.draft.includeLink,
            challengeMode: w.draft.challengeMode,
            intendedLine: w.draft.intendedLine,
          }
        : undefined,
  };
}
export function positionBody(d: Draft) {
  return {
    gameId: d.game.id,
    plyIndex: d.plyIndex,
    question: d.question,
    note: d.note,
    includeLink: d.includeLink,
    challengeMode: d.challengeMode || "move",
    intendedLine: d.intendedLine || [],
  };
}
/** First connection validates the public account and imports its recent games
 * in one request; engine analysis runs independently on the server. */
export async function connectChessV1(source: "chesscom" | "lichess", username: string) {
  return v1Request<{ games: ApiGame[]; nextBefore: number | null; linked?: boolean }>("/games/import", "POST", {
    mode: "player", provider: source, username, saveShortcut: true,
  });
}
export async function importV1(
  source: Game["source"],
  username: string,
  options: { url?: string; month?: string; pgn?: string } = {},
) {
  const data = await v1Request<{ games: ApiGame[] }>("/games/import", "POST", {
    mode: options.pgn ? "pgn" : options.url ? "link" : "player",
    provider: source,
    username,
    ...options,
    saveShortcut: source !== "pgn",
  });
  if (!data.games.length) throw Error(NO_GAMES);
  return data.games.map(gameDto);
}
/** The next page of a player's archive before `before` (epoch ms); nextBefore is null once nothing older is left. */
export async function importOlderV1(
  source: "chesscom" | "lichess",
  username: string,
  before: number,
) {
  const data = await v1Request<{ games: ApiGame[]; nextBefore: number | null }>(
    "/games/import",
    "POST",
    { mode: "player", provider: source, username, before },
  );
  return { games: data.games.map(gameDto), nextBefore: data.nextBefore };
}
export async function actionV1(
  action: string,
  input: Record<string, unknown>,
  replies: Reply[] = [],
  publishKey?: string,
): Promise<unknown> {
  const id = (key: string) => encodeURIComponent(String(input[key]));
  switch (action) {
    case "name":
      return v1Request("/me/username", "PUT", { handle: input.handle });
    case "logout":
    case "logoutAll":
      return v1Request(
        "/auth/" + (action === "logout" ? "logout" : "logout-all"),
        "POST",
      );
    case "profile":
      return v1Request("/me", "PATCH", input);
    case "delete":
      return v1Request("/me", "DELETE", { confirm: input.confirm });
    case "publish":
      return (
        await v1Request<{ id: string }>(
          "/challenges",
          "POST",
          {
            ...positionBody(input.draft as Draft),
            draftRevision: input.draftRevision,
            ...(input.prepareLink === true ? { prepareLink: true } : {}),
          },
          publishKey,
        )
      ).id;
    case "makeLink":
      return (
        await v1Request<{ shareId: string }>(
          `/challenges/${id("challenge")}/shares/link`,
          "POST",
        )
      ).shareId;
    case "send":
      return v1Request(`/challenges/${id("challenge")}/shares`, "POST", {
        targetUserIds: input.targets || [],
        groupIds: input.circles || [],
      });
    case "accept":
    case "attach":
      return v1Request(`/shares/${id("share")}/accept`, "POST");
    case "lock":
      return v1Request(`/shares/${id("share")}/attempts`, "POST", {
        uci: input.uci,
      });
    case "finishLine":
      return v1Request(`/shares/${id("share")}/line/finish`, "POST", {step: input.step, reasoning: input.reasoning});
    case "revoke":
      return v1Request(`/challenges/${id("challenge")}/shares/link`, "DELETE");
    case "close":
      return v1Request(`/challenges/${id("challenge")}/close`, "POST");
    case "readChallenge": {
      const ids = replies.filter((r) => !r.read && r.id).map((r) => r.id);
      for (let i = 0; i < ids.length; i += 100)
        await v1Request(`/responses/${id("challenge")}/read`, "POST", {
          attemptIds: ids.slice(i, i + 100),
        });
      return true;
    }
    case "attachEval":
    case "attachGameEval":
      return undefined; // optional server engine feature disabled; never store browser grades
    case "demoLogin":
      throw Error("Sign in with Google.");
    default:
      return (
        (
          await v1Request<{ value: unknown }>(
            "/compat/actions/" + encodeURIComponent(action),
            "POST",
            { input },
          )
        ).value ?? true
      );
  }
}

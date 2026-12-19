/** First-tranche typed browser client. Existing demo routes still use their existing adapter. */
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

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export class SameMoveApi {
  private csrf?: string;
  clear() { this.csrf = undefined; }

  private async request<T>(path: string, method = "GET", body?: unknown, key?: string): Promise<T> {
    const headers = new Headers();
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (this.csrf && method !== "GET") headers.set("X-CSRF-Token", this.csrf);
    if (key) headers.set("Idempotency-Key", key);
    const response = await fetch("/api/v1" + path, { method, credentials: "same-origin", cache: "no-store", headers,
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(75_000) });
    if (!response.ok) {
      const json = await response.json().catch(() => ({}));
      if (response.status === 401) this.clear();
      throw new ApiError(response.status, json.detail?.code ?? "REQUEST_FAILED", json.detail?.message);
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  async session() {
    const session = await this.request<SessionView>("/session");
    this.csrf = session.csrfToken;
    return session;
  }
  loginUrl(next: string) { return "/api/v1/auth/google/start?" + new URLSearchParams({ next }); }
  username(handle: string) { return this.request<{ id: string; handle: string }>("/me/username", "PUT", { handle }); }
  async logout() { await this.request<void>("/auth/logout", "POST"); this.clear(); }
  games() { return this.request<{ games: Game[]; nextOffset: number | null }>("/games"); }
  game(id: string) { return this.request<Game>("/games/" + encodeURIComponent(id)); }
  importGames(body: {mode: "player" | "link" | "pgn"; provider: "chesscom" | "lichess" | "pgn"; username: string; url?: string; month?: string; before?: number; pgn?: string; limit?: number; saveShortcut?: boolean}) {
    return this.request<{ games: Game[]; checkedMonths: string[]; nextBefore: number | null }>("/games/import", "POST", body);
  }
  publish(body: Publish, key: string) { return this.request<{id: string; challenge: Owner}>("/challenges", "POST", body, key); }
  link(id: string) { return this.request<{shareId: string; url: string}>(`/challenges/${encodeURIComponent(id)}/shares/link`, "POST"); }
  share(id: string) { return this.request<ShareView>("/shares/" + encodeURIComponent(id)); }
  accept(id: string) { return this.request<{deliveryId: string; share: Preview | Reveal}>(`/shares/${encodeURIComponent(id)}/accept`, "POST"); }
  submit(id: string, uci: string) { return this.request<{attemptId: string; share: Reveal}>(`/shares/${encodeURIComponent(id)}/attempts`, "POST", { uci }); }
  response(id: string) { return this.request<Owner & {replies: MoveResponse[]}>(`/responses/${encodeURIComponent(id)}`); }
}

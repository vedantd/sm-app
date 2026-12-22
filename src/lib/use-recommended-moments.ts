"use client";
import { useEffect, useState } from "react";
import { v1Mode, v1Request } from "./api/compat";
import type { Suggestion } from "./moments";

export type RecommendedMoment = Suggestion & {
  gameId: string;
  fen: string;
  opponent: string;
  side: "w" | "b";
  moveNumber: number;
  playedSan: string;
  provider: "chesscom" | "lichess";
  finishedAt: number | null;
  reason: string;
};
type Result = { ready: boolean; moments: RecommendedMoment[]; scanProgress?: { scanned: number; total: number } };

export function useRecommendedMoments(owner?: string, gameId?: string) {
  const key = owner ? owner + ":" + (gameId ?? "all") : "";
  const [state, setState] = useState<{ key: string; result: Result }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!v1Mode || !key) return;
    let active = true;
    let controller: AbortController | undefined;
    const load = async () => {
      if (controller || document.visibilityState === "hidden") return;
      controller = new AbortController();
      try {
        const result = await v1Request<Result>("/moments" + (gameId ? "?gameId=" + encodeURIComponent(gameId) : ""), "GET", undefined, undefined, controller.signal);
        if (active) setState({ key, result });
      } catch {
        // Rolling deploy, disabled service, or network failure: manual picker
        // and ordinary Inbox must work even without recommendation data.
        if (active) setState(old => old?.key === key ? old : { key, result: { ready: false, moments: [] } });
      } finally {
        controller = undefined;
      }
    };
    void load();
    const timer = gameId ? undefined : window.setInterval(load, 30_000);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [key, gameId, revision]);
  const result = state?.key === key ? state.result : undefined;
  async function dismiss(moment: RecommendedMoment) {
    await v1Request("/moments/dismiss", "POST", { gameId: moment.gameId, index: moment.index });
    setState(old => old?.key === key ? {...old, result: {...old.result, moments: old.result.moments.filter(m => m.gameId !== moment.gameId || m.index !== moment.index)}} : old);
    setRevision(n => n + 1);
  }
  return { result, loading: v1Mode && !!key && !result, dismiss };
}

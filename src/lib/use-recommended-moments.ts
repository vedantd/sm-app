"use client";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { v1Mode, v1Request } from "./api/compat";
import { momentRecommendationCache as cache, type RecommendationResult, type RecommendedMoment } from "./moment-recommendation-cache";
export type { RecommendedMoment } from "./moment-recommendation-cache";

const serverSnapshot=()=>undefined;

export function useRecommendedMoments(owner?: string, gameId?: string, scope: "home" | "history" = "home") {
  const key=gameId ?? (scope === "history" ? "history" : undefined);
  const subscribe=useCallback((listener:()=>void)=>owner ? cache.subscribe(owner,listener) : ()=>{},[owner]);
  const snapshot=useSyncExternalStore(subscribe,useCallback(()=>owner ? cache.get(owner,key) : undefined,[owner,key]),serverSnapshot);
  useEffect(() => {
    if (!v1Mode || !owner) return;
    let active = true, pending=false;
    let controller: AbortController | undefined;
    const load = async () => {
      if (!active || document.visibilityState === "hidden") return;
      if (controller) {pending=true;return;}
      controller = new AbortController();
      const request=cache.begin(owner,key);
      try {
        const result = await v1Request<RecommendationResult>("/moments" + (gameId ? "?gameId=" + encodeURIComponent(gameId) : scope === "history" ? "?scope=history" : ""), "GET", undefined, undefined, controller.signal);
        if (active) cache.commit(owner,key,request,result);
      } catch {
        // Preserve manual picking and distinguish an outage from an empty scan.
        if (active) cache.fail(owner,key,request);
      } finally {
        controller = undefined;
        if (active && pending) {pending=false;void load();}
      }
    };
    void load();
    const invalidate=cache.onInvalidate(owner,load);
    const timer = window.setInterval(load,30_000);
    window.addEventListener("focus",load);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus",load);
      invalidate();
    };
  }, [owner,key,gameId,scope]);
  async function dismiss(moment: RecommendedMoment) {
    if (!owner) return;
    await v1Request("/moments/dismiss", "POST", { gameId: moment.gameId, index: moment.index });
    cache.consume(owner,moment.gameId,moment.index);
  }
  return { result:snapshot?.result, unavailable:snapshot?.unavailable ?? false,
    loading:v1Mode && !!owner && !snapshot, dismiss };
}

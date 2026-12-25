"use client";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { ApiError, v1Mode, v1Request } from "./api/compat";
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
    const started=Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let retryAt=0;
    const schedule=(delay:number)=>{
      clearTimeout(timer);
      if(active)timer=setTimeout(()=>void load(),delay);
    };
    const load = async () => {
      if (!active) return;
      if (document.hidden) { schedule(30_000); return; }
      if (controller) {pending=true;return;}
      if(Date.now()<retryAt){schedule(retryAt-Date.now());return;}
      clearTimeout(timer);
      controller = new AbortController();
      const request=cache.begin(owner,key);
      let delay=30_000;
      try {
        const result = await v1Request<RecommendationResult>("/moments" + (gameId ? "?gameId=" + encodeURIComponent(gameId) : scope === "history" ? "?scope=history" : ""), "GET", undefined, undefined, controller.signal);
        if (active) cache.commit(owner,key,request,result);
        // A new user's first highlight should appear while they're still on
        // Home, not on the next 30-second tick or only after changing tabs.
        const phase=result.discovery?.phase;
        const firstPending=!result.moments.length&&(phase
          ? ["waiting","recent","adaptive"].includes(phase)
          : !result.scanProgress?.total || result.scanProgress.scanned<result.scanProgress.total);
        if(!gameId && scope==="home" && firstPending)
          delay=Date.now()-started<120_000?4_000:15_000;
        else if(!gameId && phase==="recent")
          delay=10_000; // Fresh scans should appear even with older highlights already visible.
      } catch(e) {
        if (active) cache.fail(owner,key,request);
        if(e instanceof ApiError && e.retryAfter){
          delay=Math.max(delay,e.retryAfter*1000);
          retryAt=Date.now()+delay;
        }
      } finally {
        controller = undefined;
        if (active && pending) {pending=false;void load();}
        else if(active)schedule(delay);
      }
    };
    void load();
    const invalidate=cache.onInvalidate(owner,load);
    const visible=()=>{if(!document.hidden)void load();};
    window.addEventListener("focus",visible);
    document.addEventListener("visibilitychange",visible);
    return () => {
      active = false;
      controller?.abort();
      clearTimeout(timer);
      window.removeEventListener("focus",visible);
      document.removeEventListener("visibilitychange",visible);
      invalidate();
    };
  }, [owner,key,gameId,scope]);
  async function dismiss(moment: RecommendedMoment) {
    if (!owner) return;
    await v1Request("/moments/dismiss", "POST", { gameId: moment.gameId, index: moment.index });
    cache.consume(owner,moment.gameId,moment.index);
  }
  return { result:snapshot?.result, unavailable:snapshot?.unavailable ?? false,
    loading:v1Mode && !!owner && !snapshot, dismiss, retry:()=>{if(owner)cache.refreshOwner(owner);} };
}

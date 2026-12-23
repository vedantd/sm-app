"use client";
/** Browser fallback: quick analysis followed by one deep verification.
 * Only confirmed moments leave this hook. The owner can always pick manually. */
import { useEffect, useState } from "react";
import type { Moment } from "./chess-utils";
import { analyzeGame, analyzeTop, analyzePosition } from "./engine";
import type { GameEval, MoveEval } from "./mock-data";
import { suggestMoments, type Suggestion } from "./moments";
import { verifyQuickMoment } from "./moment-confirmation";

type Result = { suggestions: Suggestion[]; gameEval: GameEval; verificationFailed?:boolean };
type Progress = {done:number;total:number;stage:"scanning"|"confirming"};
const cache = new Map<string, Promise<Result>>();
const watchers = new Map<string, Set<(progress:Progress) => void>>();
const latest = new Map<string,Progress>();

async function analyze(
  moves: Moment[],
  side: "w" | "b",
  onProgress: (progress:Progress) => void,
): Promise<Result> {
  const own = moves.filter((m) => m.color === side);
  const total = moves.length + 1 + own.length + 1; // one optional confirmation
  const report=(done:number,stage:Progress["stage"]="scanning")=>onProgress({done,total,stage});
  const evals = await analyzeGame(
    [moves[0].before, ...moves.map((m) => m.after)],
    (done) => report(done),
  );
  const tops = new Map<number, MoveEval[]>();
  for (const m of own) {
    tops.set(m.index, await analyzeTop(m.before, 2));
    report(moves.length + 1 + tops.size);
  }
  const [quick] = suggestMoments(moves,side,evals.plies,tops);
  const gameEval={depth:evals.depth,plies:evals.plies.slice(1)};
  if (!quick) {report(total);return {suggestions:[],gameEval};}
  report(total-1,"confirming");
  try {
    return {...await verifyQuickMoment(quick,moves,fen=>analyzePosition(fen,{includePv:true})),gameEval};
  } finally {report(total);}
}

/** Engine-picked shareable moments for one game, analyzed once per session. */
export function useMoments(key: string, moves: Moment[], side: "w" | "b", enabled = true) {
  const [progress,setProgress]=useState<{key:string;value:Progress}>();
  const [result,setResult]=useState<{key:string;value:Result}>();
  const [failure,setFailure]=useState<string>();
  useEffect(() => {
    if (!enabled || !moves.length) return;
    let live=true;
    const watch=(value:Progress)=>setProgress({key,value});
    const group=watchers.get(key) ?? new Set();
    group.add(watch);watchers.set(key,group);
    let job=cache.get(key);
    if (!job) {
      job=analyze(moves,side,value=>{
        latest.set(key,value);
        watchers.get(key)?.forEach(fn=>fn(value));
      });
      cache.set(key,job);
      job.catch(()=>{cache.delete(key);latest.delete(key);});
    } else {
      const value=latest.get(key);
      if (value) queueMicrotask(()=>{if(live)watch(value);});
    }
    job.then(value=>{if(live){setFailure(undefined);setResult({key,value});}})
      .catch(()=>{if(live)setFailure(key);});
    return ()=>{
      live=false;group.delete(watch);
      if(!group.size)watchers.delete(key);
    };
  },[key,moves,side,enabled]);
  return {progress:progress?.key===key?progress.value:undefined,
    result:result?.key===key?result.value:undefined,failed:failure===key};
}

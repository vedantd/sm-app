import { isPositiveHighlight, type Suggestion } from "./moments";
import type { Game } from "./api/v1";
import type { ScanProgress, DiscoveryProgress } from "./moment-presentation";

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
  historical?: boolean;
  outcome?: "win" | "draw";
};
export type ProviderProgress = {provider:"chesscom"|"lichess";imported:number;checked:number;recentTotal:number;recentChecked:number;status:"waiting"|"checking"|"ready"|"retrying"};
export type RecommendationResult = { ready: boolean; moments: RecommendedMoment[]; scanProgress?: ScanProgress; discovery?: DiscoveryProgress; games?: Game[]; providers?: ProviderProgress[] };
type Snapshot = { result?: RecommendationResult; unavailable:boolean; revision:number };
type Listener = () => void;

/** Owner-scoped tab-memory cache. Server stays authoritative. A consumed ply
 * is masked even if an earlier request returns after publishing/dismissing. */
export class MomentRecommendationCache {
  private owners = new Map<string, {
    scopes:Map<string,Snapshot>; requests:Map<string,number>; consumed:Set<string>;
  }>();
  private listeners = new Map<string,Set<Listener>>();
  private invalidations = new Map<string,Set<Listener>>();
  private sequence = 0;
  private entry(owner:string) {
    let entry = this.owners.get(owner);
    if (!entry) {
      entry={scopes:new Map(),requests:new Map(),consumed:new Set()};
      this.owners.set(owner,entry);
    }
    return entry;
  }
  private listen(map:Map<string,Set<Listener>>,owner:string,callback:Listener) {
    const group = map.get(owner) ?? new Set<Listener>();
    group.add(callback);map.set(owner,group);
    return ()=>{group.delete(callback);if (!group.size) map.delete(owner);};
  }
  subscribe(owner:string,callback:Listener) {return this.listen(this.listeners,owner,callback);}
  onInvalidate(owner:string,callback:Listener) {return this.listen(this.invalidations,owner,callback);}
  private notify(owner:string) { this.listeners.get(owner)?.forEach(fn=>fn()); }
  get(owner:string,gameId?:string) {return this.owners.get(owner)?.scopes.get(gameId ?? "all");}
  begin(owner:string, gameId?:string) {
    const id=++this.sequence;
    this.entry(owner).requests.set(gameId ?? "all",id);
    return id;
  }
  isConsumed(owner:string,gameId:string,index:number) {
    return this.owners.get(owner)?.consumed.has(gameId+":"+index) ?? false;
  }
  commit(owner:string, gameId:string|undefined, id:number, result:RecommendationResult) {
    const entry=this.owners.get(owner),scope=gameId ?? "all";
    if (!entry || entry.requests.get(scope)!==id) return;
    const moments=result.moments.filter(m=>isPositiveHighlight(m) && !this.isConsumed(owner,m.gameId,m.index));
    entry.scopes.set(scope,{result:{...result,moments},unavailable:false,revision:++this.sequence});
    this.notify(owner);
  }
  fail(owner:string, gameId:string|undefined, id:number) {
    const entry=this.owners.get(owner),scope=gameId ?? "all";
    if (!entry || entry.requests.get(scope)!==id) return;
    entry.scopes.set(scope,{result:entry.scopes.get(scope)?.result,unavailable:true,revision:++this.sequence});
    this.notify(owner);
  }
  consume(owner:string,gameId:string,index:number) {
    if (!owner) return;
    const entry=this.entry(owner);
    entry.consumed.add(gameId+":"+index);
    for (const [scope,snapshot] of entry.scopes) {
      const result=snapshot.result;
      entry.scopes.set(scope,{...snapshot,revision:++this.sequence,result:result && {
        ...result,moments:result.moments.filter(m=>isPositiveHighlight(m) && !this.isConsumed(owner,m.gameId,m.index)),
      }});
    }
    this.notify(owner);
    this.invalidations.get(owner)?.forEach(fn=>fn());
  }
  /** Clear private data on account changes. Reject outstanding commits. */
  clear(owner:string) {
    this.owners.delete(owner);
    this.notify(owner);
  }
  /** Refresh after importing a game without hiding already confirmed highlights. */
  revalidateOwner(owner:string) {
    this.invalidations.get(owner)?.forEach(fn=>fn());
  }
  /** A linked-handle change must not show a stale account's games. */
  refreshOwner(owner:string) {
    const entry=this.owners.get(owner);
    if (entry) {entry.scopes.clear();entry.requests.clear();}
    this.notify(owner);
    this.invalidations.get(owner)?.forEach(fn=>fn());
  }
}

export const momentRecommendationCache = new MomentRecommendationCache();

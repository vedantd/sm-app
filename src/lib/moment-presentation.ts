import type { PieceSymbol } from "chess.js";
import type { MomentTag, Suggestion } from "./moments";

/** Only stable, evidence-backed motifs are exposed to the owner's UI. */
export type MomentMotif =
  | "exchangeSacrifice" | "sacrifice" | "knightFork" | "bishopFork" | "rookFork" | "queenFork" | "fork"
  | "skewer" | "intermezzo" | "removalOfDefender" | "mateThreat" | "underpromotion" | "matingCombination" | "recaptureChoice";

const motifs: Record<MomentMotif, {label:string; description:string}> = {
  exchangeSacrifice: {label:"Exchange sacrifice",description:"A rook-for-minor trade can unlock a stronger idea."},
  sacrifice: {label:"Piece sacrifice",description:"Giving up material creates a tactical opportunity."},
  knightFork: {label:"Knight fork",description:"A knight threatens two targets at once."},
  bishopFork: {label:"Bishop fork",description:"A bishop threatens two targets at once."},
  rookFork: {label:"Rook fork",description:"A rook threatens two targets at once."},
  queenFork: {label:"Queen fork",description:"A queen threatens two targets at once."},
  fork: {label:"Fork",description:"One move creates two threats."},
  skewer: {label:"Skewer",description:"A forcing check exposes another valuable piece."},
  intermezzo: {label:"In-between move",description:"A tactical move comes before the expected capture."},
  removalOfDefender: {label:"Defender removal",description:"An exchange takes away a piece protecting another target."},
  mateThreat: {label:"Mating threat",description:"A move creates a new threat of checkmate."},
  underpromotion: {label:"Underpromotion",description:"Promoting to a piece other than a queen makes the difference."},
  matingCombination: {label:"Mating combination",description:"A short forcing sequence leads to checkmate."},
  recaptureChoice: {label:"Critical recapture",description:"The choice of recapturing piece matters."},
};

export function motifFor(kind:string, piece?:PieceSymbol): MomentMotif | undefined {
  if (kind === "quietFork" || kind === "checkFork") {
    switch (piece) {
      case "n": return "knightFork";
      case "b": return "bishopFork";
      case "r": return "rookFork";
      case "q": return "queenFork";
      default: return "fork";
    }
  }
  if (kind === "mate") return "matingCombination";
  if (["exchangeSacrifice","sacrifice","skewer","intermezzo","removalOfDefender","mateThreat","underpromotion","recaptureChoice"].includes(kind))
    return kind as MomentMotif;
  // In particular, never expose provisionalIntermezzo as a verified motif.
  return undefined;
}

const fallback: Record<MomentTag, {label:string;description:string}> = {
  foundMate: motifs.matingCombination,
  missedMate: {label:"Missed mating combination",description:"A short mate was available."},
  sacrifice: {label:"Material sacrifice",description:"A material offer holds up in the engine's search."},
  onlyMove: {label:"Standout move",description:"One move stands out from the alternatives."},
  missedWin: {label:"Missed opportunity",description:"A stronger move could have kept the advantage."},
  blunder: {label:"Turning point",description:"A different move could have changed the game."},
  mistake: {label:"Turning point",description:"A different move may have kept more of the advantage."},
  punish: {label:"Tactical opportunity",description:"There was a chance to take advantage of the opponent's move."},
};

export function momentPresentation(moment: Pick<Suggestion,"tag"|"motif">) {
  const known = moment.motif && Object.hasOwn(motifs,moment.motif) ? motifs[moment.motif] : undefined;
  if (!known) return fallback[moment.tag] ?? fallback.onlyMove;
  const missed = ["missedMate","missedWin","blunder","mistake"].includes(moment.tag);
  return missed ? {...known,label:"Missed " + known.label[0].toLowerCase()+known.label.slice(1)} : known;
}

export type ScanProgress = {scanned:number;total:number};
export type DiscoveryProgress = {
  phase: "waiting" | "recent" | "adaptive" | "history" | "complete" | "paused" | "retrying";
  scanned:number; imported:number; target:number; qualified:number; empty:number; stale:number;
  excludedResult?:number;
  suppressedDismissed:number; suppressedPublished:number; failures:number;
};
export type DiscoveryStatus = "loading" | "waiting" | "scanning" | "complete" | "unavailable";

export function discoveryStatus(progress:ScanProgress | undefined, loading:boolean, unavailable:boolean): DiscoveryStatus {
  if (unavailable) return "unavailable";
  if (loading) return "loading";
  if (!progress || progress.total <= 0) return "waiting";
  return progress.scanned < progress.total ? "scanning" : "complete";
}

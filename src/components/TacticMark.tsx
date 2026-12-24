import { shapes } from "./Piece";
import type { PieceSymbol } from "chess.js";
import type { MomentMotif } from "@/lib/moment-presentation";

/** Compact, original tactical illustrations using SameMove's own piece silhouettes.
 * Owner/reveal UI only — never render on an unsolved recipient invitation. */
export function TacticMark({motif, className=""}:{motif?:MomentMotif;className?:string}){
  const fork=motif?.toLowerCase().includes("fork");
  const sacrifice=motif==="exchangeSacrifice"||motif==="sacrifice";
  const mate=motif==="mateThreat"||motif==="matingCombination";
  const promotion=motif==="underpromotion";
  const piece:PieceSymbol=motif==="bishopFork"?"b":motif==="rookFork"||motif==="exchangeSacrifice"?"r":motif==="queenFork"?"q":mate?"k":promotion?"p":fork?"n":motif==="skewer"?"b":"r";
  const [body,detail]=shapes[piece];
  return <svg className={"tactic-mark "+className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <rect x="1" y="1" width="46" height="46" rx="12" fill={sacrifice?"#f9e1a8":mate?"#dbefaa":promotion?"#f4d6e9":fork?"#e5dafa":"#dce9fa"} stroke="#17130f" strokeWidth="1.5"/>
    <g transform="translate(23 26) scale(.31)" fill="#fffdf7" stroke="#17130f" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round"><path d={body}/><path d={detail} fill="none"/></g>
    {fork?<g stroke="#68499b" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M15 16 8 7m0 0h6M8 7v6M30 13l9-6m0 0v6m0-6h-6"/></g>:
     sacrifice?<path d="M34 14h8l-4-4m4 4-4 4M13 36H5l4-4m-4 4 4 4" fill="none" stroke="#915719" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>:
     mate?<path d="m35 11 2-5 2 5 5 2-5 2-2 5-2-5-5-2Z" fill="#657a26"/>:
     promotion?<path d="M38 27V8m-5 5 5-5 5 5" stroke="#96316f" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>:
     <path d="m32 11 7-6m-1 0h3v4" stroke="#4e639a" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>}
  </svg>;
}

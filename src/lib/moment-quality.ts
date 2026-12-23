/** Precision-first human-choice proxy, not a probability model.
 * Mirror backend/app/moment_quality.py; shared fixtures enforce the policy.
 */
import { Chess, type Move, type Square, type PieceSymbol } from "chess.js";

const values: Record<PieceSymbol, number> = { p:100, n:320, b:330, r:500, q:900, k:20000 };
const value = (piece?: PieceSymbol) => piece ? values[piece] : 0;
const material = (m: Move) => value(m.captured) + (m.promotion ? value(m.promotion)-100 : 0);
const capturesOn = (board: Chess, square: Square) =>
  board.attackers(square,board.turn()).flatMap(from =>
    board.moves({verbose:true,square:from}).filter(m => m.to === square && !!m.captured));

function replyGain(board: Chess, square: Square, depth=6): number {
  if (depth <= 0) return 0;
  const captures = capturesOn(board,square).sort((a,b) =>
    value(a.piece)-value(b.piece) || value(b.promotion)-value(a.promotion) || a.lan.localeCompare(b.lan));
  const move = captures[0];
  if (!move) return 0;
  board.move(move);
  try { return Math.max(0,material(move)-replyGain(board,square,depth-1)); }
  finally { board.undo(); }
}

/** Local, bounded static exchange estimate in centipawns, not a full search. */
export function exchangeGain(board: Chess, move: Move): number {
  board.move(move);
  try { return material(move)-replyGain(board,move.to); }
  finally { board.undo(); }
}

/** A legal rook-for-minor offer whose local net cost survives recapture. */
function exchangeOffer(board: Chess, move: Move, see: number): boolean {
  if (move.piece !== "r" || !["n","b"].includes(move.captured ?? "") || see > -50) return false;
  board.move(move);
  try { return capturesOn(board,move.to).length > 0; }
  finally { board.undo(); }
}

/** Mirror the safe non-capturing fork detector, including a checked king. */
function hasQuietFork(board: Chess, move: Move): boolean {
  const other = move.color === "w" ? "b" : "w";
  const pieces = board.board().flat().filter(p => p && p.color === other && p.type !== "p");
  const old = new Set(pieces.filter(p=>p && board.attackers(p.square,move.color).includes(move.from)).map(p=>p!.square));
  board.move(move);
  try {
    const targets = pieces.filter(p=>p && board.attackers(p.square,move.color).includes(move.to) &&
      (value(p.type)>=value(move.piece) || !board.attackers(p.square,other).length));
    return targets.length >= 2 && targets.some(p=>p && !old.has(p.square));
  } finally { board.undo(); }
}

/** New mate-in-one threat after a hypothetical pass, not a forced mate. */
function createsMateThreat(board: Chess, move: Move): boolean {
  if (board.isCheck() || /[+#]$/.test(move.san)) return false;
  const mateInOne = (position: Chess) => position.moves({verbose:true}).some(m=>m.san.endsWith("#"));
  board.move(move);
  let after: boolean;
  try {
    const parts = board.fen().split(" ");
    parts[1] = move.color;
    parts[3] = "-";
    after = mateInOne(new Chess(parts.join(" ")));
  } finally { board.undo(); }
  return after && !mateInOne(board);
}

/** Retain a material-neutral exchange that removes a defender of a target. */
function removalOfDefender(board: Chess, move: Move): boolean {
  const their=move.color==="w"?"b":"w";
  const targets=board.board().flat().filter(p=>p && p.color===their && ["n","b","r","q"].includes(p.type)
    && p.square!==move.to && board.attackers(p.square,their).includes(move.to)
    && !capturesOn(board,p.square).some(c=>exchangeGain(board,c)>=200))
    .map(p=>p!.square);
  if (!targets.length) return false;
  board.move(move);
  try {
    const replies=capturesOn(board,move.to).filter(r=>exchangeGain(board,r)>=-50);
    if (replies.length<1 || replies.length>2) return false;
    return replies.every(reply=>{
      board.move(reply);
      try { return targets.some(square=>capturesOn(board,square).some(c=>exchangeGain(board,c)>=200)); }
      finally { board.undo(); }
    });
  } finally { board.undo(); }
}

/** Checking capture that attacks a new rook/queen: retain as a tactical idea. */
function hasCheckFork(board: Chess, move: Move): boolean {
  const their = move.color==="w"?"b":"w";
  const squares = board.board().flat().filter(p=>p?.color===their && ["r","q"].includes(p.type));
  const oldTargets = new Set(squares.filter(p=>p && board.attackers(p.square,move.color).includes(move.from)).map(p=>p!.square));
  board.move(move);
  try {
    return squares.some(p=>p && p.square!==move.to && !oldTargets.has(p.square) &&
      value(p.type)>=value(move.promotion??move.piece) && board.attackers(p.square,move.color).includes(move.to));
  } finally { board.undo(); }
}

/** A bounded legal PV demonstrates a specific tactical payoff. */
function continuationMotif(board: Chess, best: Move, pv: string[], allowPartial=false): string | undefined {
  if (pv.length < 2 || pv[0] !== best.lan) return;
  if (pv.length === 2) {
    if (!allowPartial || !best.captured || exchangeGain(board,best)<100 ||
        !board.moves({verbose:true}).some(m=>m.captured && m.to!==best.to && exchangeGain(board,m)>=200)) return;
    const child=new Chess(board.fen());
    child.move(best);
    const reply=child.moves({verbose:true}).find(m=>m.lan===pv[1]);
    if (reply?.piece==="q" && child.attackers(reply.from,best.color).includes(best.to)) return "provisionalIntermezzo";
    return;
  }
  const replyFrom = pv[1].slice(0,2) as Square;
  const payoffFrom = pv[2].slice(0,2) as Square;
  const payoffTo = pv[2].slice(2,4) as Square;
  const their = best.color === "w" ? "b" : "w";
  const victim = board.get(payoffTo);
  const child = new Chess(board.fen());
  child.move(best);
  const reply = child.moves({verbose:true}).find(m=>m.lan===pv[1]);
  if (!reply) return;
  if (!victim || victim.color !== their || value(victim.type)<320) {
    if (pv.length>=5 && /[+#]$/.test(best.san) && reply.piece==="k") {
      child.move(reply);
      const next = child.moves({verbose:true}).find(m=>m.lan===pv[2]);
      if (next && continuationMotif(child,next,pv.slice(2,5))==="skewer") return "skewer";
    }
    return;
  }
  const direct = capturesOn(board,payoffTo).some(m=>exchangeGain(board,m)>=100);
  const first = best.captured ? exchangeGain(board,best) : 0;
  const king = board.board().flat().find(p=>p?.type==="k" && p.color===their)?.square;
  const between = (a: Square, b: Square, c: Square) => {
    const x=(s:Square)=>s.charCodeAt(0)-97, y=(s:Square)=>Number(s[1])-1;
    const dx=x(c)-x(a), dy=y(c)-y(a), bx=x(b)-x(a), by=y(b)-y(a);
    return bx*dy===by*dx && bx*dx+by*dy>0 && bx*dx+by*dy<dx*dx+dy*dy;
  };
  const skewer = ["b","r","q"].includes(best.piece) && king && !direct &&
    child.isCheck() && child.attackers(king,best.color).includes(best.to) &&
    between(best.to,king,payoffTo) && payoffFrom===best.to && replyFrom===king;
  const intermezzo = first>=100 && direct && reply.piece==="q" &&
    child.attackers(replyFrom,best.color).includes(best.to) &&
    payoffTo!==best.to && payoffFrom!==best.to;
  if (!skewer && !intermezzo) return;
  child.move(reply);
  const payoff=child.moves({verbose:true}).find(m=>m.lan===pv[2]);
  if (!payoff?.captured) return;
  const gain=exchangeGain(child,payoff);
  if (skewer && gain>=0 && value(victim.type)>=500) return "skewer";
  if (intermezzo && gain>=100 && first+gain>=400) return "intermezzo";
}

export type MoveInterest = { kind: string; routine: boolean; bonus: number };
type Previous = { before: string; uci: string };
const interest = (kind: string,routine=false,bonus=0): MoveInterest => ({kind,routine,bonus});

export function classifyMove(fen: string, bestUci: string, previous?: Previous, mate?: number, pv: string[] = [], allowPartial=false): MoveInterest {
  const board = new Chess(fen);
  const legal = board.moves({verbose:true});
  const best = legal.find(m => m.lan === bestUci);
  if (!best || legal.length <= 1) return interest("forced",true);
  if (mate !== undefined && mate > 0 && mate <= 3) {
    const ordinary = classifyMove(fen,bestUci,previous,undefined,pv);
    if (ordinary.routine && (ordinary.kind==="routinePromotion" ||
        (["recapture","materialGrab"].includes(ordinary.kind) && best.captured && exchangeGain(board,best)>=500)))
      return interest("matingCleanup",true);
    return interest("mate",false,mate === 1 ? -18 : 8+mate);
  }
  const check = /[+#]$/.test(best.san);
  const last = previous ? new Chess(previous.before).moves({verbose:true}).find(m=>m.lan===previous.uci) : undefined;
  const previousCapture = !!last?.captured && last.to === best.to;
  if (best.promotion && best.promotion !== "q") return interest("underpromotion",false,18);
  if (best.captured) {
    const see=exchangeGain(board,best);
    if (previousCapture) {
      const comparable=legal.filter(m=>m.captured && m.to===best.to && m.lan!==best.lan && value(m.piece)<=value(best.piece)+100).some(m=>{
        const gain=exchangeGain(board,m);
        return gain>=-50 && Math.abs(gain-see)<=100;
      });
      if (comparable && see>=-50) return interest("recaptureChoice",false,4);
    }
    if (see<=-150) return interest("sacrifice",false,18);
    if (exchangeOffer(board,best,see)) return interest("exchangeSacrifice",false,18);
    if (check && see>=-50 && hasCheckFork(board,best)) return interest("checkFork",false,14);
    if (see>=-50 && see<=100 && removalOfDefender(board,best)) return interest("removalOfDefender",false,15);
    const motif = continuationMotif(board,best,pv,allowPartial);
    if (motif) return interest(motif,false,16);
    if (previousCapture && see>=-50) return interest("recapture",true);
    board.move(best);
    const recaptures=capturesOn(board,best.to);
    board.undo();
    if (see>=100 && (!recaptures.length || see>=200)) return interest("materialGrab",true);
    if (recaptures.length && see>=-50 && see<=100) return interest("exchange",true);
    return interest("capture",false,check?3:0);
  }
  if (best.promotion) {
    board.move(best);
    const safe = !capturesOn(board,best.to).length;
    board.undo();
    if (safe) return interest("routinePromotion",true);
  }
  if (board.isCheck() && best.piece==="k" && legal.length<=2 && !check) return interest("kingEscape",true);
  if (["n","b","r","q"].includes(best.piece)) {
    const loss=-exchangeGain(board,best);
    if (loss>=150) return interest("sacrifice",false,18);
    if (loss<=50 && hasQuietFork(board,best)) return interest("quietFork",false,14);
    const motif = continuationMotif(board,best,pv,allowPartial);
    if (motif) return interest(motif,false,16);
    const other = best.color==="w" ? "b" : "w";
    if (last && !check && ["r","q"].includes(best.piece)
        && board.attackers(best.from,other).includes(last.to)
        && value(last.promotion??last.piece)+150<=value(best.piece) && loss<=0)
      return interest("pieceEscape",true);
  }
  if (["n","b","r","q"].includes(best.piece) && !check && createsMateThreat(board,best)) return interest("mateThreat",false,15);
  return interest(check?"check":"quiet",false,check?4:10);
}

export function temptingCapture(fen: string, alternative: string | undefined, previous?: Previous): boolean {
  if (!alternative) return false;
  const move = new Chess(fen).moves({verbose:true}).find(m=>m.lan===alternative);
  return !!move?.captured && ["materialGrab","exchange","recapture"].includes(classifyMove(fen,alternative,previous).kind);
}

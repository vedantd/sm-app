"use client";

import { useRef, useState } from "react";
import { Chess } from "chess.js";
import { ChessBoard } from "./ChessBoard";
import { AnalysisBoard } from "./AnalysisBoard";
import { Button } from "./Button";
import { lineLabel, lineSummary } from "@/lib/line-results";
import type { Reply } from "@/lib/mock-data";
import { bestMove } from "@/lib/engine";
import { restoreMove, type PickedMove } from "@/lib/pending-move";
import type { ChallengeView } from "@/lib/social-types";

const gradeText = {strong: "Strong", inaccuracy: "Inaccuracy", mistake: "Mistake"};
const gradeStyle = {strong: "bg-emerald-100 text-emerald-900", inaccuracy: "bg-amber-100 text-amber-900", mistake: "bg-red-100 text-red-900"};
function Grade({grade, label}: {grade?: keyof typeof gradeText; label?: string}) {
  return grade ? <span className={"rounded-md px-2 py-1 text-xs font-bold " + gradeStyle[grade]}>{label || gradeText[grade]}</span> : <span className="sub">Not assessed</span>;
}

export function LineAssessment({reply}: {reply: Reply}) {
  if (!reply.line?.length) return null;
  const s = lineSummary(reply);
  return <section className="card space-y-3 text-left">
    <div className="flex justify-between gap-2 items-center"><strong>{lineLabel(reply)}</strong><span className="sub">Stockfish</span></div>
    <div className="flex justify-between items-center gap-2"><span>First move</span><Grade grade={s.first} label={s.first === "strong" && reply.line[0].preferred !== undefined ? reply.line[0].preferred ? "Engine preferred" : "Strong alternative" : undefined}/></div>
    <div className="flex justify-between items-center gap-2"><span>Follow-up</span>{s.followup ? <Grade grade={s.followup}/> : <span className="sub">No follow-up played</span>}</div>
    <div className="flex flex-wrap gap-1">{reply.line.map((m,i) => <span key={i} className={"rounded-md px-2 py-1 font-mono text-xs font-bold " + (m.by === "engine" ? "bg-ink/10" : gradeStyle[m.grade || "strong"])} title={m.by === "engine" ? "Engine defense" : gradeText[m.grade || "strong"]}>{m.san}</span>)}</div>
    <p className="sub">Colored moves are the player’s; gray moves are Stockfish’s defense.</p>
    <p className="sub">{s.sound ? "Maintained the available advantage against the tested defense." : !reply.lineComplete ? "Stopped early; the full continuation was not tested." : "Each move is assessed in the position it was played. A strong first move can still have a weaker follow-up."}</p>
    {reply.reasoning && <blockquote className="border-l-2 border-ink pl-3 text-sm font-semibold">“{reply.reasoning}”</blockquote>}
  </section>;
}

/** Replay exact submitted moves, never an engine-generated substitute. */
export function SubmittedLines({c, replies, assessed}: {c: ChallengeView; replies: Reply[]; assessed?: string}) {
  const [selected, setSelected] = useState(replies[0]?.playerId || "");
  const player = replies.find(r => r.playerId === selected) ?? replies[0];
  const presets = [
    ...(player ? [{id:"submitted", label:"@" + player.handle + " · submitted", ucis:player.line?.map(m => m.uci) || [player.uci]}] : []),
    ...(c.intendedLine?.length ? [{id:"intended", label:"Sender's intended line", ucis:c.intendedLine}] : []),
  ];
  if (!presets.length) return null;
  return <section className="card text-left space-y-3">
    <strong>Replay the calculations</strong>
    {replies.length > 1 && <div className="flex flex-wrap gap-2">{replies.map(r => <button key={r.playerId} className="chip" aria-pressed={player?.playerId === r.playerId} onClick={() => setSelected(r.playerId)}> @{r.handle} · {r.san}</button>)}</div>}
    <AnalysisBoard key={player?.playerId || "intended"} fen={c.fen} orientation={c.sideToMove} presets={presets} engineInitially={false} keys={false} />
    {player && player.playerId !== assessed && <LineAssessment reply={player}/>}
  </section>;
}

/** Post-reveal sandbox only. It never sends any response or updates Track. */
export function PracticeDefense({c, initiallyOpen = false, onClose}: {c: ChallengeView; initiallyOpen?: boolean; onClose?: () => void}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [fen, setFen] = useState(c.fen);
  const [moves, setMoves] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);
  async function defend(after: string) {
    if (pending.current) return;
    const gen = generation.current;
    pending.current = true;
    setBusy(true); setFailed(false);
    try {
      const uci = await bestMove(after);
      const move = restoreMove(after, uci);
      if (!move) throw Error("Illegal engine reply");
      if (generation.current === gen) { setFen(move.fen); setMoves(old => [...old, move.san]); }
    } catch { if (generation.current === gen) setFailed(true); }
    finally { if (generation.current === gen) { pending.current = false; setBusy(false); } }
  }
  function reset() {
    generation.current++; pending.current = false;
    setFen(c.fen); setMoves([]); setBusy(false); setFailed(false);
  }
  function play(move: PickedMove) {
    if (pending.current) return;
    setFen(move.fen); setMoves(old => [...old, move.san]);
    if (!new Chess(move.fen).isGameOver()) void defend(move.fen);
  }
  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Play against best defense</Button>;
  const board = new Chess(fen);
  return <section className="card text-left space-y-3">
    <div className="flex justify-between items-center"><strong>Practice against Stockfish</strong><button className="chip" onClick={() => {reset(); setOpen(false); onClose?.();}}>Close</button></div>
    <p className="sub">Private practice. Your submitted response stays unchanged.</p>
    <ChessBoard fen={fen} orientation={c.sideToMove} interactive={!busy && !failed && !board.isGameOver() && board.turn() === c.sideToMove} readOnly={busy || failed || board.isGameOver()} onMoveSelect={play}/>
    <p className="font-mono text-sm break-words">{moves.join(" ")}</p>
    <p className="sub" role="status">{busy ? "Stockfish is thinking…" : board.isGameOver() ? "Game over" : failed ? "Engine unavailable. Retry the defense." : "Your turn"}</p>
    <div className="flex gap-2"><button className="chip" onClick={reset}>Restart</button>{failed && <button className="chip" onClick={() => void defend(fen)}>Retry</button>}</div>
  </section>;
}

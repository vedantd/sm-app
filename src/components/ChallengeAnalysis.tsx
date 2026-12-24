"use client";

import { useMemo, useState } from "react";
import { AnalysisBoard, type Preset } from "./AnalysisBoard";
import { PracticeDefense } from "./LineResponse";
import { readGame } from "@/lib/chess-utils";
import { useLiveEval } from "@/lib/use-live-eval";
import type { ChallengeView } from "@/lib/social-types";
import type { Reply } from "@/lib/mock-data";

/** The same single board is used for recipients and senders. An exact submitted
 * line is never replaced with an engine continuation; exploration is a scratch
 * variation on this board and never a write to the original response. */
export function ChallengeAnalysis({
  c, mine, selected, owner = false, request,
}: {
  c: ChallengeView; mine?: Reply; selected?: Reply; owner?: boolean;
  request?: {id: string; n: number; ply?: number; play?: boolean};
}) {
  const [practiceAt, setPracticeAt] = useState<number | null>(null);
  const practice = practiceAt !== null && practiceAt === (request?.n ?? 0);
  const game = useMemo(() => {
    try { return readGame(c.gamePgn).moves.slice(c.plyIndex).map(m => m.uci); }
    catch { return [c.answerUci]; }
  }, [c.gamePgn, c.plyIndex, c.answerUci]);
  // Recipients see the engine's best line as a real line that plays itself.
  // Creators keep the engine off until they ask for it, as before.
  const root = useLiveEval(c.fen, !owner).evaluation;
  const best = root?.done ? root.lines[0] : undefined;
  const exact = (r: Reply) => r.line?.length ? r.line.map(m => m.uci) : [r.uci];
  const assessments = (r: Reply) => Object.fromEntries((r.line ?? []).flatMap((m, i) => m.by === "player" && m.grade ? [[i, m.grade]] : []));
  const presets: Preset[] = [
    {id: "engine", label: owner ? "Engine" : "Engine line", ucis: best?.pv.slice(0, 8) ?? [], loading: !owner && !best},
    ...(mine ? [{id: "you", label: mine.line ? "Your line" : "Your move", ucis: exact(mine), moveGrades: assessments(mine)}] : []),
    ...(selected ? [{id: "friend", label: "@" + selected.handle, ucis: exact(selected), moveGrades: assessments(selected)}] : []),
    {id: "game", label: owner ? "Your game" : "Their game", ucis: game.length ? game : [c.answerUci]},
    ...(c.intendedLine?.length ? [{id: "intended", label: "Intended line", ucis: c.intendedLine}] : []),
  ];
  if (practice) return <PracticeDefense c={c} initiallyOpen onClose={() => setPracticeAt(null)}/>;
  return <><AnalysisBoard fen={c.fen} orientation={c.sideToMove} presets={presets}
    initial={request?.id ?? (owner && selected ? "friend" : "engine")} request={request}
    engineInitially={!owner} compact autoplay autoStart={!owner} label="Challenge analysis" />
    {!owner && mine?.line && <button className="text-sm font-bold text-ink/70 underline underline-offset-2 self-start" onClick={() => setPracticeAt(request?.n ?? 0)}>Play against best defense</button>}
  </>;
}

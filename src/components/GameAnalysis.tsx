"use client";
import { useEffect, useRef, useState } from "react";
import { analyzeGame } from "@/lib/engine";
import { readGame } from "@/lib/chess-utils";
import { useApp } from "@/lib/store";
import type { ChallengeView } from "@/lib/social-types";

/** Owner-only background job: evaluates every ply of the game once and stores
 * it on the challenge. Leaving the page simply skips it. */
export function GameAnalysis({ c }: { c: ChallengeView }) {
  const { act } = useApp();
  const started = useRef("");
  const [progress, setProgress] = useState<[number, number]>();
  const [state, setState] = useState<"idle" | "running" | "failed">("idle");
  const needed = !!c.evaluation && !c.evaluation.game;
  useEffect(() => {
    if (!needed || started.current === c.token) return;
    started.current = c.token;
    let fens: string[];
    try {
      fens = readGame(c.gamePgn).moves.map((m) => m.after);
    } catch {
      return;
    }
    setState("running");
    analyzeGame(fens, (done, total) => setProgress([done, total]))
      .then((gameEval) =>
        act("attachGameEval", { challenge: c.token, gameEval }),
      )
      .catch(() => setState("failed"));
  }, [needed, c.token, c.gamePgn, act]);
  if (!needed || state !== "running") return null;
  return (
    <p className="sub" role="status">
      Analyzing the whole game
      {progress ? ` · ${progress[0]}/${progress[1]}` : "…"}
    </p>
  );
}

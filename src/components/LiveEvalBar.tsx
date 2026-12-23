"use client";
import { EvalBar } from "@/components/EvalBar";
import { useLiveEval } from "@/lib/use-live-eval";

/** Sender-only evaluation of the position on the board. */
export function LiveEvalBar({ fen, orientation }: { fen: string; orientation: "w" | "b" }) {
  const { evaluation, failed } = useLiveEval(fen);
  if (failed) return null;
  return (
    <EvalBar
      score={evaluation?.score}
      orientation={orientation}
      pending={!evaluation}
      done={!!evaluation?.done}
    />
  );
}

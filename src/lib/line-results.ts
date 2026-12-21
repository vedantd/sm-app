import type { Reply } from "./mock-data";

export function lineLabel(reply: Reply) {
  if (!reply.line?.length) return "Move only";
  const player = reply.line.filter(m => m.by === "player");
  if (!reply.lineComplete) return player.length === 1 ? "Move only" : "Partial line";
  return "Completed line";
}

export function lineSummary(reply: Reply) {
  const player = reply.line?.filter(m => m.by === "player") || [];
  return {
    first: player[0]?.grade,
    followup: player.length < 2 ? undefined : player.slice(1).some(m => m.grade === "mistake") ? "mistake" as const :
      player.slice(1).some(m => m.grade === "inaccuracy") ? "inaccuracy" as const :
      player.slice(1).every(m => m.grade === "strong") ? "strong" as const : undefined,
    sound: !!reply.lineComplete && player.length > 0 && player.every(m => m.grade === "strong"),
  };
}

export function groupResponses(replies: Reply[], kind: "moves" | "lines") {
  const groups = new Map<string, {key: string; label: string; replies: Reply[]}>();
  for (const reply of replies) {
    const moves = reply.line?.filter(m => m.by === "player");
    const isMoveOnly = !moves || (!reply.lineComplete && moves.length === 1);
    const key = kind === "moves" ? reply.uci : isMoveOnly ? "move:" + reply.uci :
      (reply.lineComplete ? "complete:" : "partial:") + reply.line!.map(m => m.uci).join(" ");
    const label = kind === "moves" ? reply.san : isMoveOnly ? reply.san + " · Move only" :
      reply.line!.map(m => m.san).join(" ") + (reply.lineComplete ? "" : " · Partial");
    const group = groups.get(key) || {key, label, replies: []};
    group.replies.push(reply);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.replies.length - a.replies.length || a.key.localeCompare(b.key));
}

/** A single verdict for persisted line results, not a second browser-engine grade. */
export function lineVerdict(reply: Reply): { label: string; tone: "good" | "warn" | "bad" | "neutral"; detail: string } {
  const { first, followup, sound } = lineSummary(reply);
  const moves = reply.line?.filter(m => m.by === "player") ?? [];
  if (!moves.length) return { label: "Move only", tone: "neutral", detail: "One move submitted." };
  const firstNote = first === "strong" ? "Strong first move." : first === "mistake" ? "The first move loses an opportunity." : first === "inaccuracy" ? "A stronger first move was available." : "First move not assessed.";
  if (!reply.lineComplete) return { label: moves.length === 1 ? "First move only" : "Partial line", tone: "neutral", detail: firstNote + (followup === "mistake" || followup === "inaccuracy" ? " A stronger follow-up was available." : "") + " The full continuation was not tested." };
  if (sound) return { label: moves[0].preferred === false ? "Strong alternative" : "Strong calculation", tone: "good", detail: "The line held up against the tested defense." };
  if (first === "strong" && (followup === "mistake" || followup === "inaccuracy")) return { label: "Good idea, missed follow-up", tone: "warn", detail: "You found a strong first move but could improve the continuation." };
  if (first === "mistake" || followup === "mistake") return { label: "Missed opportunity", tone: "bad", detail: "A stronger continuation was available." };
  if (first === "inaccuracy" || followup === "inaccuracy") return { label: "Room to improve", tone: "warn", detail: "The engine found a stronger continuation." };
  return { label: "Completed line", tone: "neutral", detail: "Replay the submitted moves and explore alternatives." };
}

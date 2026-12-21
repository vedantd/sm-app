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
      player.slice(1).some(m => m.grade === "inaccuracy") ? "inaccuracy" as const : "strong" as const,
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

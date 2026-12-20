import type { ResultStatus } from "@/lib/position-results";
const labels: Record<ResultStatus, string> = {
  new: "New moves", waiting: "Awaiting move", seen: "Seen", played: "Played",
  link: "Link ready", unshared: "Not shared", inactive: "No active shares", closed: "Closed",
};
export function ResultStatusPill({ status, label }: { status: ResultStatus; label?: string }) {
  return <span className={"pill result-status result-status-" + status}><span className="result-status-dot" aria-hidden="true" />{label ?? labels[status]}</span>;
}

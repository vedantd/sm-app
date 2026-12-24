import type { ResultStatus } from "@/lib/position-results";
const labels: Record<ResultStatus, string> = {
  new: "Unread moves", waiting: "Awaiting move", seen: "Seen", played: "Played",
  link: "Link ready", unshared: "Not shared", inactive: "No active shares", closed: "Closed",
};
export function ResultStatusPill({ status, label, ariaLabel }: { status: ResultStatus; label?: string; ariaLabel?:string }) {
  return <span aria-label={ariaLabel} className={"pill result-status result-status-" + status}><span className="result-status-dot" aria-hidden="true" />{label ?? labels[status]}</span>;
}

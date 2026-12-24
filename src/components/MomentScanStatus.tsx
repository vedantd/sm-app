import { discoveryStatus, type ScanProgress, type DiscoveryProgress } from "@/lib/moment-presentation";

export function MomentScanStatus({progress, discovery, loading, unavailable}: {
  progress?:ScanProgress;discovery?:DiscoveryProgress;loading:boolean;unavailable:boolean
}) {
  const status=discoveryStatus(progress,loading,unavailable);
  if (discovery && !loading && !unavailable) {
    const {phase,scanned,imported,target}=discovery;
    const checking=phase==="recent" || phase==="adaptive" || phase==="history";
    const count=phase==="recent" ? (progress?.scanned ?? 0) : scanned;
    const max=Math.max(target,count,1);
    return <div className="moment-scan-status" role="status">
      <span>{phase==="waiting" ? "Getting your recent games…"
        : phase==="recent" ? `Checking recent games · ${count} of ${max}`
        : phase==="adaptive" ? `Looking further back · ${count} of ${max} games checked`
        : phase==="history" ? `Checking older games in the background · ${count} of up to ${max}`
        : phase==="retrying" ? "Game discovery will retry automatically. You can still pick any move."
        : phase==="paused" ? `${scanned} games checked · background discovery paused`
        : `${scanned} games checked${imported===0 ? " · no completed games found" : ""}`}</span>
      {checking && <progress aria-label="Games checked" value={count} max={max}/>}
      {phase==="waiting" && <progress aria-label="Getting recent games"/>}
    </div>;
  }
  return <div className="moment-scan-status" role="status">
    <span>{status==="loading" ? "Loading recent game highlights…"
      : status==="unavailable" ? "Highlights temporarily unavailable. You can still pick any move."
      : status==="waiting" ? "Waiting for recent games to be checked…"
      : status==="scanning" ? `Checking recent games · ${progress!.scanned} of ${progress!.total}`
      : `${progress!.total} recent games checked`}</span>
    {status==="scanning" && <progress aria-label="Recent games checked" value={progress!.scanned} max={progress!.total}/>}
    {(status==="loading"||status==="waiting")&&<progress aria-label="Getting recent games"/>}
  </div>;
}

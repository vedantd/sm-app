import { discoveryStatus, type ScanProgress } from "@/lib/moment-presentation";

export function MomentScanStatus({progress, loading, unavailable}: {progress?:ScanProgress;loading:boolean;unavailable:boolean}) {
  const status=discoveryStatus(progress,loading,unavailable);
  return <div className="moment-scan-status" role="status">
    <span>{status==="loading" ? "Loading recent game highlights…"
      : status==="unavailable" ? "Highlights temporarily unavailable. You can still pick any move."
      : status==="waiting" ? "Waiting for recent games to be checked…"
      : status==="scanning" ? `Checking recent games · ${progress!.scanned} of ${progress!.total}`
      : `${progress!.total} recent games checked`}</span>
    {status==="scanning" && <progress aria-label="Recent games checked" value={progress!.scanned} max={progress!.total}/>}
  </div>;
}

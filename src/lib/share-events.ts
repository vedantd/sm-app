"use client";
import { isSource } from "./share-links";

/**
 * Count a public-link funnel step. Opens are counted once per link per browser; sign-in starts each time.
 * Fire-and-forget: a failed count never blocks the visitor.
 */
export function trackShare(share: string, kind: "open" | "signin", source?: string | null) {
  if (process.env.NEXT_PUBLIC_SAMEMOVE_V1 !== "1") return;
  if (kind === "open") {
    const seen = "samemove-opened:" + share;
    try {
      if (localStorage.getItem(seen)) return;
      localStorage.setItem(seen, "1");
    } catch {}
  }
  void fetch("/api/v1/shares/" + share + "/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, source: isSource(source) ? source : "" }),
    keepalive: true,
  }).catch(() => {});
}

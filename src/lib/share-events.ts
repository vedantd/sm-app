"use client";
import { isSource } from "./share-links";

/**
 * Count a public-link funnel step. Opens are best-effort per link/browser;
 * picks are best-effort per link/tab; sign-in starts are event counts.
 * Fire-and-forget: a failed count never blocks the visitor.
 */
export function trackShare(share: string, kind: "open" | "pick" | "signin", source?: string | null) {
  if (process.env.NEXT_PUBLIC_SAMEMOVE_V1 !== "1") return;
  if (kind === "open") {
    const seen = "samemove-opened:" + share;
    try {
      if (localStorage.getItem(seen)) return;
      localStorage.setItem(seen, "1");
    } catch {}
  }
  if (kind === "pick") {
    const seen = "samemove-picked:" + share;
    try {
      if (sessionStorage.getItem(seen)) return;
      sessionStorage.setItem(seen, "1");
    } catch {}
  }
  void fetch("/api/v1/shares/" + share + "/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, source: kind === "open" && isSource(source) ? source : "" }),
    keepalive: true,
  }).catch(() => {});
}

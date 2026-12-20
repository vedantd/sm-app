import { cache } from "react";

export type ProfilePreview = {
  handle: string;
  positions: number;
  movesReceived: number;
  followers: number;
  top?: { question: string; fen: string; sideToMove: "w" | "b" };
};

/** The anonymous view of a public profile, fetched server-side without cookies. Private, unknown and blocked profiles return undefined. */
export const profilePreview = cache(async (handle: string): Promise<ProfilePreview | undefined> => {
  const origin = process.env.SAMEMOVE_API_ORIGIN,
    secret = process.env.SAMEMOVE_BFF_SECRET;
  if (!origin || !secret || !/^[A-Za-z0-9_]{3,18}$/.test(handle)) return;
  try {
    const r = await fetch(origin + "/api/v1/public/profiles/" + handle.toLowerCase() + "?order=popular&offset=0", {
      headers: { "x-samemove-bff": secret },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 300 },
    });
    if (!r.ok) return;
    const p = await r.json();
    if (!p?.enabled || typeof p.handle !== "string" || !p.stats) return;
    const first = Array.isArray(p.items) ? p.items[0] : undefined;
    return {
      handle: p.handle,
      positions: Number(p.stats.positions) || 0,
      movesReceived: Number(p.stats.movesReceived) || 0,
      followers: Number(p.stats.followers) || 0,
      top: typeof first?.fen === "string" ? { question: String(first.question ?? ""), fen: first.fen, sideToMove: first.sideToMove } : undefined,
    };
  } catch {
    return;
  }
});

export const plural = (n: number, word: string) => n.toLocaleString("en-US") + " " + word + (n === 1 ? "" : "s");

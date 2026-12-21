import { cache } from "react";

export type SharePreview =
  | {
      status: "open";
      creator: string;
      question: string;
      fen: string;
      sideToMove: "w" | "b";
      moveNumber: number;
      challengeMode?: "move" | "engine";
    }
  | { status: "closed"; creator?: string };

/** The public preview of a link share, fetched server-side without cookies: only what anyone with the link sees. */
export const sharePreview = cache(async (id: string): Promise<SharePreview | undefined> => {
  const origin = process.env.SAMEMOVE_API_ORIGIN,
    secret = process.env.SAMEMOVE_BFF_SECRET;
  if (!origin || !secret || !/^[0-9a-fA-F-]{36}$/.test(id)) return;
  try {
    const r = await fetch(origin + "/api/v1/shares/" + id, {
      headers: { "x-samemove-bff": secret },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 60 },
    });
    if (r.status === 410) {
      const body = (await r.json().catch(() => ({}))) as { detail?: { creator?: unknown } };
      const creator = body.detail?.creator;
      return { status: "closed", creator: typeof creator === "string" ? creator : undefined };
    }
    if (r.status === 404) return { status: "closed" };
    if (!r.ok) return;
    const p = await r.json();
    return typeof p.fen === "string" && typeof p.creator === "string"
      ? { status: "open", creator: p.creator, question: p.question, fen: p.fen, sideToMove: p.sideToMove, moveNumber: p.moveNumber, challengeMode: p.challengeMode === "engine" ? "engine" : "move" }
      : undefined;
  } catch {
    return;
  }
});

export const sideName = (side: "w" | "b") => (side === "w" ? "White" : "Black");

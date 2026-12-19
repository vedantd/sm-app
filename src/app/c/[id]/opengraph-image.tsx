import { ImageResponse } from "next/og";
import { boardSvg } from "@/lib/board-svg";

export const alt = "SameMove · What would you play?";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 300;

type Preview = {
  creator: string;
  question: string;
  fen: string;
  sideToMove: "w" | "b";
  moveNumber: number;
};

/** The public preview of a link share, without cookies: only what anyone with the link sees. */
async function preview(id: string): Promise<Preview | undefined> {
  const origin = process.env.SAMEMOVE_API_ORIGIN,
    secret = process.env.SAMEMOVE_BFF_SECRET;
  if (!origin || !secret || !/^[0-9a-fA-F-]{36}$/.test(id)) return;
  try {
    const r = await fetch(origin + "/api/v1/shares/" + id, {
      headers: { "x-samemove-bff": secret },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 300 },
    });
    if (!r.ok) return;
    const p = (await r.json()) as Preview;
    return typeof p.fen === "string" ? p : undefined;
  } catch {
    return;
  }
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await preview(id);
  if (!p)
    return new ImageResponse(
      <div
        style={{
          display: "flex",
          height: "100%",
          width: "100%",
          background: "#C8FF3D",
          color: "#0B0B0B",
          justifyContent: "center",
          alignItems: "center",
          fontSize: 105,
          fontWeight: 700,
          letterSpacing: -5,
        }}
      >
        What would you play?
      </div>,
      size,
    );
  const board = "data:image/svg+xml;utf8," + encodeURIComponent(boardSvg(p.fen, p.sideToMove));
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        height: "100%",
        width: "100%",
        background: "#C8FF3D",
        color: "#0B0B0B",
        padding: 40,
        gap: 48,
        alignItems: "center",
      }}
    >
      <img src={board} width={550} height={550} alt="" />
      <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 24 }}>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>
          @{p.creator.slice(0, 24)} sent you a position
        </div>
        <div style={{ display: "flex", fontSize: 64, fontWeight: 800, letterSpacing: -2, lineHeight: 1.05 }}>
          {p.question.slice(0, 80)}
        </div>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 700 }}>
          {(p.sideToMove === "w" ? "White" : "Black") + " to move · Move " + p.moveNumber}
        </div>
        <div
          style={{
            display: "flex",
            alignSelf: "flex-start",
            background: "#B7A2FF",
            border: "4px solid #0B0B0B",
            padding: "12px 30px",
            fontSize: 32,
            transform: "rotate(-3deg)",
          }}
        >
          One move. No takebacks.
        </div>
      </div>
    </div>,
    size,
  );
}

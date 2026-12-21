/* eslint-disable @next/next/no-img-element -- ImageResponse renders to PNG; next/image does not apply. */
import { ImageResponse } from "next/og";
import { boardSvg } from "@/lib/board-svg";
import { plural, profilePreview } from "@/lib/profile-preview";
import { sharePreview, sideName } from "@/lib/share-preview";

const lime = "#C8FF3D",
  ink = "#0B0B0B",
  violet = "#B7A2FF",
  cream = "#FFF8E7";

function message(size: { width: number; height: number }, title: string, line: string) {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        background: lime,
        color: ink,
        justifyContent: "center",
        alignItems: "center",
        gap: 24,
        padding: 60,
        textAlign: "center",
      }}
    >
      <div style={{ display: "flex", fontSize: 96, fontWeight: 800, letterSpacing: -4 }}>{title}</div>
      <div style={{ display: "flex", fontSize: 38, fontWeight: 700 }}>{line}</div>
    </div>,
    size,
  );
}

/** The 1200x630 link preview for /c/[id], used by Open Graph and X cards. */
export async function inviteCard(id: string, size: { width: number; height: number }) {
  const p = await sharePreview(id);
  if (p?.status === "closed")
    return message(size, "This position is closed.", "Make your own on SameMove. One move. No takebacks.");
  if (!p) return message(size, "What would you play?", "One move. No takebacks.");
  const board = "data:image/svg+xml;utf8," + encodeURIComponent(boardSvg(p.fen, p.sideToMove));
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        height: "100%",
        width: "100%",
        background: lime,
        color: ink,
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
          {sideName(p.sideToMove) + " to move · Move " + p.moveNumber}
        </div>
        <div
          style={{
            display: "flex",
            alignSelf: "flex-start",
            background: violet,
            border: "4px solid " + ink,
            padding: "12px 30px",
            fontSize: 32,
            transform: "rotate(-3deg)",
          }}
        >
          {p.challengeMode === "engine" ? "Prove your idea." : "One move. No takebacks."}
        </div>
      </div>
    </div>,
    size,
  );
}

/** The 1200x630 link preview for /u/[handle]. Anything but a public profile gets the generic card. */
export async function profileCard(handle: string, size: { width: number; height: number }) {
  const p = await profilePreview(handle);
  if (!p) return message(size, "What would you play?", "One move. No takebacks.");
  const board = p.top && "data:image/svg+xml;utf8," + encodeURIComponent(boardSvg(p.top.fen, p.top.sideToMove));
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        height: "100%",
        width: "100%",
        background: lime,
        color: ink,
        padding: 40,
        gap: 48,
        alignItems: "center",
      }}
    >
      {board && <img src={board} width={550} height={550} alt="" />}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 24, alignItems: board ? "flex-start" : "center" }}>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>Public profile on SameMove</div>
        <div
          style={{
            display: "flex",
            fontSize: Math.min(board ? 72 : 110, Math.floor((board ? 900 : 1800) / (p.handle.length + 1))),
            fontWeight: 800,
            letterSpacing: -2,
            lineHeight: 1.05,
          }}
        >
          @{p.handle}
        </div>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>
          {plural(p.positions, "position") + " · " + plural(p.movesReceived, "move") + " received"}
        </div>
        <div
          style={{
            display: "flex",
            background: violet,
            border: "4px solid " + ink,
            padding: "12px 30px",
            fontSize: 32,
            transform: "rotate(-3deg)",
          }}
        >
          Follow and play their positions
        </div>
      </div>
    </div>,
    size,
  );
}

/** A 1080x1920 portrait card for Instagram, Snapchat and WhatsApp stories. */
export async function storyCard(id: string, host: string) {
  const size = { width: 1080, height: 1920 };
  const p = await sharePreview(id);
  if (p?.status !== "open") return message(size, "What would you play?", "One move. No takebacks.");
  const board = "data:image/svg+xml;utf8," + encodeURIComponent(boardSvg(p.fen, p.sideToMove));
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        background: lime,
        color: ink,
        padding: "150px 70px 120px",
        alignItems: "center",
        gap: 44,
      }}
    >
      <div
        style={{
          display: "flex",
          background: cream,
          border: "5px solid " + ink,
          borderRadius: 999,
          padding: "14px 36px",
          fontSize: 40,
          fontWeight: 800,
        }}
      >
        @{p.creator.slice(0, 22)} sent you a position
      </div>
      <div style={{ display: "flex", fontSize: 120, fontWeight: 800, letterSpacing: -5, transform: "rotate(-3deg)" }}>
        Your move.
      </div>
      <img src={board} width={900} height={900} alt="" style={{ border: "6px solid " + ink, borderRadius: 24 }} />
      <div style={{ display: "flex", fontSize: 56, fontWeight: 800, textAlign: "center", lineHeight: 1.1 }}>
        {p.question.slice(0, 80)}
      </div>
      <div style={{ display: "flex", fontSize: 38, fontWeight: 700 }}>
        {sideName(p.sideToMove) + " to move · " + host}
      </div>
      <div
        style={{
          display: "flex",
          marginTop: "auto",
          background: violet,
          border: "5px solid " + ink,
          padding: "16px 40px",
          fontSize: 44,
          fontWeight: 800,
          transform: "rotate(-3deg)",
        }}
      >
        {p.challengeMode === "engine" ? "Prove your idea." : "One move. No takebacks."}
      </div>
    </div>,
    size,
  );
}

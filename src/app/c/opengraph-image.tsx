import { ImageResponse } from "next/og";
export const alt = "SameMove · What would you play?";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export default function Image() {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        height: "100%",
        width: "100%",
        background: "#C8FF3D",
        color: "#0B0B0B",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div
        style={{
          display: "flex",
          padding: "12px 36px",
          borderRadius: 80,
          background: "#0B0B0B",
          color: "#FFF8E7",
          fontSize: 44,
        }}
      >
        SameMove
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 105,
          letterSpacing: -5,
          fontWeight: 700,
          margin: "55px 0",
        }}
      >
        What would you play?
      </div>
      <div
        style={{
          display: "flex",
          background: "#B7A2FF",
          border: "4px solid #0B0B0B",
          padding: "16px 42px",
          fontSize: 44,
          transform: "rotate(-3deg)",
        }}
      >
        One move. No engine. No retries.
      </div>
    </div>,
    size,
  );
}

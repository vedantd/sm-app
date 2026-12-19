import { ImageResponse } from "next/og";
import { Rook } from "@/components/Rook";

/** The lime rook on cream, used for the browser, home-screen and PWA icons. */
export function appIcon(px: number) {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        background: "#FFF8E7",
      }}
    >
      <Rook size={Math.round(px * 0.78)} />
    </div>,
    { width: px, height: px },
  );
}

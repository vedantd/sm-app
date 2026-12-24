import { ImageResponse } from "next/og";
import { Rook } from "@/components/Rook";
import { boardSvg } from "@/lib/board-svg";

export const alt = "SameMove — Find your best moves. Challenge your friends.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  // The same Gold Coins Game position used on the landing page, before Qg3.
  const fen = "5rk1/pp4pp/4p3/2R3Q1/3n4/2q4r/P1P2PPP/5RK1 b - - 1 23";
  const board = "data:image/svg+xml;utf8," + encodeURIComponent(boardSvg(fen, "b"));
  return new ImageResponse(
    <div style={{ display:"flex", width:"100%", height:"100%", background:"#FFF8E7", color:"#0B0B0B", alignItems:"center", padding:48, gap:44 }}>
      <div style={{ display:"flex", flexDirection:"column", flex:1, gap:30 }}>
        <div style={{ display:"flex", alignItems:"center", gap:14, fontSize:42, fontWeight:800 }}><Rook size={70}/>SameMove</div>
        <div style={{ display:"flex", flexDirection:"column", fontSize:70, fontWeight:800, letterSpacing:-3, lineHeight:1.02 }}>
          <div>Find your</div><div>best moves.</div>
        </div>
        <div style={{ display:"flex", fontWeight:700, fontSize:33 }}>Challenge your friends.</div>
        <div style={{ display:"flex", alignSelf:"flex-start", background:"#C8FF3D", border:"3px solid #0B0B0B", padding:"12px 22px", fontWeight:700, fontSize:23 }}>samemove.io</div>
      </div>
      <img src={board} width={512} height={512} alt=""/>
    </div>,size);
}

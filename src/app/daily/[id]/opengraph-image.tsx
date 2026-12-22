/* eslint-disable @next/next/no-img-element -- server image response */
import { ImageResponse } from "next/og";
import { dailyPreview } from "@/lib/daily-preview";
import { boardSvg } from "@/lib/board-svg";
export const alt="A SameMove community chess position. No spoilers.";
export const size={width:1200,height:630};
export const contentType="image/png";
export const revalidate=60;
export default async function Image({params}:{params:Promise<{id:string}>}){
  const p=await dailyPreview((await params).id);
  const board=p?"data:image/svg+xml;utf8,"+encodeURIComponent(boardSvg(p.fen,p.sideToMove)):undefined;
  return new ImageResponse(
    <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:44,width:"100%",height:"100%",padding:40,background:"#C8FF3D",color:"#141414"}}>
      {board&&<img src={board} width={550} height={550} alt=""/>}
      <div style={{display:"flex",flexDirection:"column",gap:22,flex:1}}>
        <div style={{display:"flex",fontSize:36,fontWeight:700}}>SameMove{p?.dailyNumber?" #"+p.dailyNumber:""}</div>
        <div style={{display:"flex",fontSize:72,fontWeight:800,lineHeight:1.05}}>What would you play?</div>
        {p&&<div style={{display:"flex",fontSize:32,fontWeight:700}}>{p.sideToMove==="w"?"White":"Black"} to move</div>}
        <div style={{display:"flex",fontSize:30,fontWeight:700,background:"#e7ddff",border:"3px solid #141414",padding:14}}>One move. Compare with the community.</div>
      </div>
    </div>,size);
}

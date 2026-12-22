import { cache } from "react";

/** Always anonymous, explicit public fields only; never forwards session cookies. */
export const dailyPreview=cache(async(id:string)=>{
  const origin=process.env.SAMEMOVE_API_ORIGIN,secret=process.env.SAMEMOVE_BFF_SECRET;
  if(!origin||!secret||!/^[A-Za-z0-9]{5}$/.test(id))return;
  try{
    const r=await fetch(origin+"/api/v1/public/puzzles/"+id,{headers:{"x-samemove-bff":secret},signal:AbortSignal.timeout(4000),next:{revalidate:60}});
    if(!r.ok)return;
    const p=await r.json();
    if(typeof p.fen!=="string"||!["w","b"].includes(p.sideToMove))return;
    return {fen:p.fen as string,sideToMove:p.sideToMove as "w"|"b",dailyNumber:typeof p.dailyNumber==="number"?p.dailyNumber as number:undefined};
  }catch{return;}
});

import type { Metadata } from "next";
import PuzzlePlayer from "./PuzzlePlayer";
import { dailyPreview } from "@/lib/daily-preview";

type Props = { params: Promise<{id:string}> };
export async function generateMetadata({params}:Props):Promise<Metadata> {
  const {id}=await params;
  const p=await dailyPreview(id);
  const title=p?.dailyNumber?"SameMove #"+p.dailyNumber+" · Daily position":"SameMove · Community position";
  const description=p?(p.sideToMove==="w"?"White":"Black")+" to move. One move, then compare with the community.":"What would you play?";
  return {title,description,robots:{index:false,follow:false},openGraph:{title,description,url:"/daily/"+id,type:"website",siteName:"SameMove"},twitter:{card:"summary_large_image",title,description}};
}
export default function Page({params}:Props){return <PuzzlePlayer params={params}/>;}

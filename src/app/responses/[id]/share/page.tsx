import { PositionShare } from "@/components/PositionShare";

export default async function Page({params}:{params:Promise<{id:string}>}) {
  return <PositionShare token={(await params).id} reshare />;
}

"use client";
import { use } from "react";
import { PositionShare } from "@/components/PositionShare";

export default function SharePage({searchParams}:{searchParams:Promise<{token?:string;legacy?:string}>}) {
  const {token,legacy}=use(searchParams);
  return <PositionShare token={token} legacy={legacy==="1"}/>;
}

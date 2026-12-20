"use client";
import { use } from "react";
import { PositionShare } from "@/components/PositionShare";

export default function SharePage({searchParams}:{searchParams:Promise<{token?:string}>}) {
  const {token}=use(searchParams);
  return <PositionShare token={token}/>;
}

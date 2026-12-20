"use client";

import { use } from "react";
import { PositionInvitation } from "@/components/PositionInvitation";

// Keep push notifications, older bookmarks and OAuth return URLs working.
export default function PlayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PositionInvitation key={id} id={id} />;
}

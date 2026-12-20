"use client";
import { use } from "react";
import { ChatInbox } from "@/components/social/ChatInbox";

export default function Page({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ position?: string; reply?: string }>;
}) {
  const { id } = use(params);
  const { position, reply } = use(searchParams);
  return <ChatInbox selectedId={id} initialPosition={typeof position === "string" ? position : undefined} openReply={reply === "1"} />;
}

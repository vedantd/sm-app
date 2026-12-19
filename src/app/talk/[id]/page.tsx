"use client";
import { use, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";
import { buildConversations, threadChatHref } from "@/lib/conversations";

/** Discussions now live inside the chat; old links land on the position. */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const app = useApp();
  const router = useRouter();
  const target = useMemo(
    () => threadChatHref(buildConversations(app), id) ?? "/inbox",
    [app, id],
  );
  useEffect(() => router.replace(target), [router, target]);
  return (
    <p role="status" className="m-auto p-6 font-semibold">
      Opening chat…
    </p>
  );
}

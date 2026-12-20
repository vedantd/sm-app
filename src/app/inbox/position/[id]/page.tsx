import type { Metadata } from "next";
import { PositionInvitation } from "@/components/PositionInvitation";

export const metadata: Metadata = { title: "Your move", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{id: string}> }) {
  const {id} = await params;
  return <PositionInvitation key={id} id={id} privatePreview />;
}
